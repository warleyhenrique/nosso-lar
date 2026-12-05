import { randomBytes } from 'node:crypto';
import type { components } from '@lar/contract/types';
import type { FastifyInstance } from 'fastify';
import { checkPassword } from '../../auth/credentials.js';
import { hashPassword, needsRehash } from '../../auth/password.js';
import type { HashParams } from '../../auth/password.js';
import { shownName } from '../../auth/person.js';
import { hashToken, toMe } from '../../auth/session.js';
import { tooMany } from '../../auth/routes.js';
import { requestSchema, responseSchema } from '../../contract.js';
import type { Contract } from '../../contract.js';
import { transaction } from '../../db/pool.js';
import type { Db } from '../../db/pool.js';
import { uuidv7 } from '../../db/uuid.js';
import { canSeeDevice } from '../../permissions/devices.js';
import { parsePushEndpoint } from '../../push/endpoint.js';
import { validKeys } from '../../push/webpush.js';

type PairRequest = components['schemas']['PairRequest'];
type Device = components['schemas']['Device'];
type PushRegistration = components['schemas']['PushRegistration'];

interface Options {
  db: Db;
  now: () => Date;
  hashParams: HashParams;
  contract: Contract;
  /** Ausente quando a casa não tem ntfy configurado. */
  pushOrigin: string | undefined;
}

interface DeviceRow {
  id: string;
  user_id: string;
  device_name: string;
  paired_at: Date;
  last_seen_at: Date;
  app_version: string | null;
  name: string;
  nickname: string | null;
  color: string | null;
  push: boolean;
}

const SELECT_DEVICES = `select d.id, d.user_id, d.name as device_name, d.paired_at, d.last_seen_at,
  d.app_version, d.push_endpoint is not null as push, p.name, p.nickname, p.color
  from device d join "user" u on u.id = d.user_id join person p on p.id = u.person_id
  where d.revoked_at is null and u.active and p.deleted_at is null`;

function toDevice(row: DeviceRow, current: string | null): Device {
  const person = shownName(row);
  return {
    id: row.id,
    name: row.device_name,
    user_id: row.user_id,
    person_name: person.name,
    initial: person.initial,
    color: person.color,
    paired_at: row.paired_at.toISOString(),
    last_seen_at: row.last_seen_at.toISOString(),
    ...(row.app_version === null ? {} : { app_version: row.app_version }),
    current: row.id === current,
    push: row.push,
  };
}

const FORGET_PUSH = 'push_endpoint = null, push_key = null, push_auth = null';

const idParams = {
  type: 'object',
  required: ['device_id'],
  properties: {
    device_id: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' },
  },
} as const;

export async function deviceRoutes(
  app: FastifyInstance,
  { db, now, hashParams, contract, pushOrigin }: Options,
) {
  const dummyHash = await hashPassword('usuario que nao existe', hashParams);

  app.post<{ Body: PairRequest }>(
    '/devices',
    { schema: { body: requestSchema(contract, '/devices', 'post') } },
    async (request, reply) => {
      const { user_id: userId, password, device_name: name, app_version: version } = request.body;
      const result = await checkPassword(db, now(), { userId }, password, dummyHash);
      if ('wait' in result) return tooMany(reply, result.wait);
      const { user } = result;
      if (!user) return reply.code(401).send({ error: 'invalid_credentials' });
      if (user.must_change_password) return reply.code(403).send({ error: 'password_change_required' });

      const rehashed = needsRehash(user.password_hash, hashParams)
        ? await hashPassword(password, hashParams)
        : null;
      const deviceId = uuidv7();
      const token = randomBytes(32).toString('base64url');
      const paired = await transaction(db, async (client) => {
        // Como no login: um reset-password no meio do caminho não pode deixar celular pareado.
        const current = await client.query(
          'select 1 from "user" where id = $1 and password_hash = $2 and active for update',
          [user.user_id, user.password_hash],
        );
        if (!current.rowCount) return false;
        if (rehashed) {
          await client.query('update "user" set password_hash = $2 where id = $1', [user.user_id, rehashed]);
        }
        const time = now();
        await client.query(
          `insert into device (id, user_id, name, paired_at, last_seen_at, app_version)
           values ($1, $2, $3, $4, $4, $5)`,
          [deviceId, user.user_id, name, time, version],
        );
        await client.query('insert into device_token (device_id, token_hash, created_at) values ($1, $2, $3)', [
          deviceId,
          hashToken(token),
          time,
        ]);
        return true;
      });
      if (!paired) return reply.code(401).send({ error: 'invalid_credentials' });
      return reply.code(201).send({ device_id: deviceId, token, me: toMe(user) });
    },
  );

  app.get(
    '/devices',
    {
      schema: { response: { 200: responseSchema(contract, '/devices', 'get') } },
      preHandler: app.requireActor(),
    },
    async (request) => {
      const { me, deviceId } = request.actor!;
      const { rows } = await db.query<DeviceRow>(`${SELECT_DEVICES} order by u.created_at, u.id, d.paired_at, d.id`);
      return rows.filter((row) => canSeeDevice(me, row)).map((row) => toDevice(row, deviceId));
    },
  );

  app.get<{ Reply: unknown }>(
    '/devices/current',
    {
      schema: { response: { 200: responseSchema(contract, '/devices/current', 'get') } },
      preHandler: app.requireActor({ deviceOnly: true }),
    },
    async (request, reply) => {
      const { me, deviceId } = request.actor!;
      const { rows } = await db.query<DeviceRow>(`${SELECT_DEVICES} and d.id = $1`, [deviceId]);
      // Desconectado entre a guarda e aqui.
      if (!rows[0]) return reply.code(401).send({ error: 'device_revoked' });
      return { device: toDevice(rows[0], deviceId), me };
    },
  );

  app.put<{ Body: PushRegistration }>(
    '/devices/current/push',
    {
      schema: { body: requestSchema(contract, '/devices/current/push', 'put') },
      preHandler: app.requireActor({ deviceOnly: true }),
    },
    async (request, reply) => {
      const { key, auth } = request.body;
      const endpoint = pushOrigin && parsePushEndpoint(request.body.endpoint, pushOrigin);
      if (!endpoint) return reply.code(400).send({ error: 'push_endpoint_not_allowed' });
      if (!validKeys(key, auth)) return reply.code(400).send({ error: 'invalid_request' });
      await db.query('update device set push_endpoint = $2, push_key = $3, push_auth = $4 where id = $1', [
        request.actor!.deviceId,
        endpoint,
        key,
        auth,
      ]);
      return reply.code(204).send();
    },
  );

  app.delete(
    '/devices/current/push',
    { preHandler: app.requireActor({ deviceOnly: true }) },
    async (request, reply) => {
      await db.query(`update device set ${FORGET_PUSH} where id = $1`, [request.actor!.deviceId]);
      return reply.code(204).send();
    },
  );

  app.delete<{ Params: { device_id: string } }>(
    '/devices/:device_id',
    {
      schema: { params: idParams },
      preHandler: app.requireActor(),
      // Um id que não é um id é igual a um celular que não existe.
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError) return reply.code(404).send({ error: 'not_found' });
      const id = request.params.device_id;
      const { rows } = await db.query<{ user_id: string }>('select user_id from device where id = $1', [id]);
      if (!rows[0] || !canSeeDevice(request.actor!.me, rows[0])) {
        return reply.code(404).send({ error: 'not_found' });
      }
      await db.query(
        `update device set revoked_at = coalesce(revoked_at, $2), ${FORGET_PUSH} where id = $1`,
        [id, now()],
      );
      return reply.code(204).send();
    },
  );
}
