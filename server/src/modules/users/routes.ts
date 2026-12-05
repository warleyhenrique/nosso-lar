import type { components } from '@lar/contract/types';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  AccessError,
  createUser,
  LOGIN_PATTERN,
  normalizeLogin,
  resetPasswordOf,
  updateUser,
} from '../../auth/accounts.js';
import type { HashParams } from '../../auth/password.js';
import { requestSchema, responseSchema } from '../../contract.js';
import type { Contract } from '../../contract.js';
import type { Db } from '../../db/pool.js';
import { canManageUsers, USER_FIELDS, visibleUserFields } from '../../permissions/users.js';
import { toUser, USER_COPY_COLUMNS } from '../../sync/read.js';
import type { UserCopyRow } from '../../sync/read.js';

type UserCreate = components['schemas']['UserCreate'];
type UserFields = components['schemas']['UserFields'];

interface Options {
  db: Db;
  now: () => Date;
  hashParams: HashParams;
  contract: Contract;
}

const UUID = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const params = {
  type: 'object',
  required: ['user_id'],
  properties: { user_id: { type: 'string', pattern: UUID } },
};

const refuse = (reply: FastifyReply, error: unknown) => {
  if (!(error instanceof AccessError)) throw error;
  return reply.code(error.code === 'not_found' ? 404 : 409).send({ error: error.code });
};

export async function userRoutes(app: FastifyInstance, { db, now, hashParams, contract }: Options) {
  const adminOnly = async (request: FastifyRequest, reply: FastifyReply) => {
    // Antes de qualquer consulta, para não contar a quem não pode o que existe.
    if (!canManageUsers(request.actor!.me)) return reply.code(403).send({ error: 'forbidden' });
  };

  const read = async (id: string) => {
    const { rows } = await db.query<UserCopyRow>(`select ${USER_COPY_COLUMNS} from "user" where id = $1`, [
      id,
    ]);
    return toUser(rows[0]!, USER_FIELDS);
  };

  /** `null`: o aviso vai a todos, inclusive ao celular de quem pediu. */
  const changed = () => app.notifier?.changed(null);

  app.get(
    '/users',
    {
      schema: { response: { 200: responseSchema(contract, '/users', 'get') } },
      preHandler: app.requireActor(),
    },
    async (request) => {
      const visible = visibleUserFields(request.actor!.me);
      const { rows } = await db.query<UserCopyRow>(
        `select ${USER_COPY_COLUMNS} from "user" order by created_at, id`,
      );
      return rows.map((row) => toUser(row, visible));
    },
  );

  app.post<{ Body: UserCreate }>(
    '/users',
    {
      schema: { body: requestSchema(contract, '/users', 'post') },
      preHandler: [app.requireActor(), adminOnly],
    },
    async (request, reply) => {
      const { person_id: personId, role } = request.body;
      const login = normalizeLogin(request.body.login);
      if (!LOGIN_PATTERN.test(login)) return reply.code(400).send({ error: 'invalid_request' });
      try {
        const { userId, password } = await createUser(db, { personId, login, role }, now(), hashParams);
        changed();
        return reply.code(201).send({ user: await read(userId), temporary_password: password });
      } catch (error) {
        return refuse(reply, error);
      }
    },
  );

  app.patch<{ Params: { user_id: string }; Body: UserFields }>(
    '/users/:user_id',
    {
      schema: { params, body: requestSchema(contract, '/users/{user_id}', 'patch') },
      preHandler: [app.requireActor(), adminOnly],
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError) {
        return request.validationError.validationContext === 'params'
          ? reply.code(404).send({ error: 'not_found' })
          : reply.code(400).send({ error: 'invalid_request' });
      }
      const id = request.params.user_id.toLowerCase();
      // Ninguém se tranca para fora: outro admin desativa.
      if (id === request.actor!.me.user_id && request.body.active === false) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      try {
        await updateUser(db, id, request.body, now());
      } catch (error) {
        return refuse(reply, error);
      }
      changed();
      return read(id);
    },
  );

  app.post<{ Params: { user_id: string } }>(
    '/users/:user_id/password',
    {
      schema: { params },
      preHandler: [app.requireActor(), adminOnly],
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError) return reply.code(404).send({ error: 'not_found' });
      const id = request.params.user_id.toLowerCase();
      // A própria senha se troca em /me/password, informando a atual.
      if (id === request.actor!.me.user_id) return reply.code(403).send({ error: 'forbidden' });
      try {
        return { temporary_password: await resetPasswordOf(db, { userId: id }, hashParams) };
      } catch (error) {
        return refuse(reply, error);
      }
    },
  );
}
