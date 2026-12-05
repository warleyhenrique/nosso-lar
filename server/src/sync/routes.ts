import type { components } from '@lar/contract/types';
import type { FastifyInstance } from 'fastify';
import { requestSchema, responseSchema } from '../contract.js';
import type { Contract } from '../contract.js';
import { transaction } from '../db/pool.js';
import type { Db } from '../db/pool.js';
import { visiblePersonFields } from '../permissions/people.js';
import { applyPersonChange, lockSync } from './apply.js';
import type { PersonChange } from './apply.js';
import { PERSON_COLUMNS } from './read.js';
import type { PersonRow } from './read.js';

type PushRequest = components['schemas']['SyncPushRequest'];
type Change = components['schemas']['SyncChangeOut'];
type Result = components['schemas']['SyncResult'];
type Incoming = components['schemas']['SyncChangeIn'];

interface Options {
  db: Db;
  now: () => Date;
  contract: Contract;
}

const MAX_BATCH = 200;
const PAGE = 500;
/** Quanto tempo o servidor lembra um `change_id` aceito. */
const MEMORY = 30 * 24 * 60 * 60_000;
// 200 pessoas com as notas cheias passam do limite padrão de 1 MB.
const BODY_LIMIT = 4 * 1024 * 1024;

const number = { type: 'string', pattern: '^[0-9]{1,15}$' } as const;

export async function syncRoutes(app: FastifyInstance, { db, now, contract }: Options) {
  app.post<{ Body: PushRequest }>(
    '/sync/push',
    {
      bodyLimit: BODY_LIMIT,
      schema: {
        body: requestSchema(contract, '/sync/push', 'post'),
        response: { 200: responseSchema(contract, '/sync/push', 'post') },
      },
      preHandler: app.requireActor({ deviceOnly: true }),
    },
    async (request, reply) => {
      const { changes } = request.body;
      if (changes.length > MAX_BATCH) return reply.code(413).send({ error: 'too_large' });
      const { me, deviceId } = request.actor!;
      // Os campos de cada mudança são conferidos um a um: uma ruim não derruba o lote.
      const validFields = request.compileValidationSchema(
        requestSchema(contract, '/people/{person_id}', 'patch'),
      );

      let wrote = false;
      const apply = (change: Change) =>
        transaction(db, async (client): Promise<Result> => {
          const id = change.change_id;
          // A fila vem antes da consulta: dois reenvios ao mesmo tempo não gravam duas vezes.
          await lockSync(client);
          const known = await client.query<{ user_id: string; result: Result }>(
            'select user_id, result from applied_change where change_id = $1',
            [id],
          );
          const before = known.rows[0];
          if (before) {
            return before.user_id === me.user_id
              ? before.result
              : { change_id: id, status: 'rejected', reason: 'invalid' };
          }
          const fieldsOk =
            change.op === 'delete' ? Object.keys(change.fields).length === 0 : validFields(change.fields);
          if (!fieldsOk) return { change_id: id, status: 'rejected', reason: 'invalid' };

          const time = now();
          const outcome = await applyPersonChange(
            client,
            { userId: me.user_id, role: me.role, deviceId },
            {
              entityId: change.entity_id,
              op: change.op,
              fields: change.fields as PersonChange['fields'],
              baseVersions: change.base_versions,
            },
            time,
          );
          if (outcome.status === 'rejected') {
            return { change_id: id, status: 'rejected', reason: outcome.reason };
          }
          for (const conflict of outcome.conflicts) {
            // Sem valores: o log não guarda dado da família.
            request.log.info(
              { entity: change.entity, entity_id: change.entity_id, ...conflict },
              'conflito no sync',
            );
          }
          const result: Result = { change_id: id, status: 'accepted', versions: outcome.versions };
          await client.query(
            'insert into applied_change (change_id, user_id, device_id, result, at) values ($1, $2, $3, $4, $5)',
            [id, me.user_id, deviceId, JSON.stringify(result), time],
          );
          wrote = true;
          return result;
        });

      const results: Result[] = [];
      try {
        for (const change of changes) results.push(await apply(change));
      } finally {
        // Depois dos commits, para o pull de quem acordar já enxergar tudo, mesmo que o lote falhe
        // no meio. Reenvio não avisa de novo.
        if (wrote) app.notifier?.changed(deviceId);
      }
      await db.query('delete from applied_change where at < $1', [new Date(now().getTime() - MEMORY)]);
      return { results };
    },
  );

  app.get<{ Querystring: { after: string; limit?: string } }>(
    '/sync/changes',
    {
      schema: {
        // Na URL tudo chega como texto, e o servidor não converte sozinho.
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['after'],
          properties: { after: number, limit: number },
        },
        response: { 200: responseSchema(contract, '/sync/changes', 'get') },
      },
      preHandler: app.requireActor({ deviceOnly: true }),
    },
    async (request, reply) => {
      const after = Number(request.query.after);
      const limit = Number(request.query.limit ?? PAGE);
      if (limit < 1 || limit > PAGE) return reply.code(400).send({ error: 'invalid_request' });
      const visible: readonly string[] = visiblePersonFields(request.actor!.me);

      // Um a mais só para saber se há outra página.
      const log = await db.query<{ seq: string; entity_id: string; fields: string[] }>(
        'select seq, entity_id, fields from change_log where seq > $1 order by seq limit $2',
        [after, limit + 1],
      );
      const entries = log.rows.slice(0, limit);
      const people = await db.query<PersonRow>(
        `select ${PERSON_COLUMNS} from person where id = any($1::uuid[])`,
        [entries.map((entry) => entry.entity_id)],
      );
      const byId = new Map(people.rows.map((row) => [row.id, row]));

      const changes = entries.flatMap((entry): Incoming[] => {
        const person = byId.get(entry.entity_id)!;
        const base = { seq: Number(entry.seq), entity: 'person' as const, entity_id: person.id };
        if (person.deleted_at) {
          const deletedAt = person.deleted_at.toISOString();
          return [{ ...base, op: 'delete', fields: {}, versions: {}, deleted_at: deletedAt }];
        }
        const names = entry.fields.filter((field) => visible.includes(field)) as (keyof PersonRow)[];
        if (!names.length) return [];
        const fields = Object.fromEntries(names.map((field) => [field, person[field]]));
        const versions = Object.fromEntries(names.map((field) => [field, person.versions[field]!]));
        return [{ ...base, op: 'upsert', fields, versions } as Incoming];
      });

      return {
        changes,
        next_cursor: entries.length ? Number(entries.at(-1)!.seq) : after,
        has_more: log.rows.length > limit,
        server_time: now().toISOString(),
      };
    },
  );
}
