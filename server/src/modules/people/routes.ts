import type { components } from '@lar/contract/types';
import type { FastifyInstance } from 'fastify';
import { requestSchema, responseSchema } from '../../contract.js';
import type { Contract } from '../../contract.js';
import { transaction } from '../../db/pool.js';
import type { Db } from '../../db/pool.js';
import { discardFiles } from '../../files/cleanup.js';
import { uuidv7 } from '../../db/uuid.js';
import { canDeletePerson, visiblePersonFields } from '../../permissions/people.js';
import { applyPersonChange } from '../../sync/apply.js';
import type { PersonChange } from '../../sync/apply.js';
import { PERSON_COLUMNS, toPerson } from '../../sync/read.js';
import type { PersonRow } from '../../sync/read.js';

type PersonCreate = components['schemas']['PersonCreate'];
type PersonFields = components['schemas']['PersonFields'];
type Role = components['schemas']['Role'];

interface Options {
  db: Db;
  now: () => Date;
  contract: Contract;
}

const UUID = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const STATUS = { invalid: 400, forbidden: 403, deleted: 409 } as const;

/** Rotas da web. Gravam pela mesma função do envio, para a mudança chegar aos celulares. */
export async function peopleRoutes(app: FastifyInstance, { db, now, contract }: Options) {
  const write = async (userId: string, role: Role, change: PersonChange) => {
    const result = await transaction(db, (client) =>
      applyPersonChange(client, { userId, role, deviceId: null }, change, now()),
    );
    if (result.status === 'accepted') {
      app.notifier?.changed(null);
      await discardFiles(db, app.files, result.removedBlobs, app.log);
    }
    return result;
  };

  const read = async (id: string, role: Role) => {
    const { rows } = await db.query<PersonRow>(`select ${PERSON_COLUMNS} from person where id = $1`, [id]);
    return toPerson(rows[0]!, visiblePersonFields({ role }));
  };

  app.get(
    '/people',
    {
      schema: { response: { 200: responseSchema(contract, '/people', 'get') } },
      preHandler: app.requireActor(),
    },
    async (request) => {
      const visible = visiblePersonFields(request.actor!.me);
      const { rows } = await db.query<PersonRow>(
        `select ${PERSON_COLUMNS} from person where deleted_at is null order by lower(name), id`,
      );
      return rows.map((row) => toPerson(row, visible));
    },
  );

  app.post<{ Body: PersonCreate }>(
    '/people',
    {
      schema: { body: requestSchema(contract, '/people', 'post') },
      preHandler: app.requireSession(),
    },
    async (request, reply) => {
      const { user_id: userId, role } = request.session!.me;
      const id = uuidv7();
      const result = await write(userId, role, { entityId: id, op: 'upsert', fields: request.body });
      if (result.status === 'rejected') {
        return reply.code(STATUS[result.reason]).send({ error: result.reason });
      }
      return reply.code(201).send(await read(id, role));
    },
  );

  app.patch<{ Params: { person_id: string }; Body: PersonFields }>(
    '/people/:person_id',
    {
      schema: {
        params: {
          type: 'object',
          required: ['person_id'],
          properties: { person_id: { type: 'string', pattern: UUID } },
        },
        body: requestSchema(contract, '/people/{person_id}', 'patch'),
      },
      preHandler: app.requireSession(),
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError) {
        // Um id que não é um id é igual a uma pessoa que não existe.
        return request.validationError.validationContext === 'params'
          ? reply.code(404).send({ error: 'not_found' })
          : reply.code(400).send({ error: 'invalid_request' });
      }
      const { user_id: userId, role } = request.session!.me;
      const id = request.params.person_id;
      // Sem este teste, o PATCH de um id desconhecido criaria a pessoa.
      const exists = await db.query('select 1 from person where id = $1', [id]);
      if (!exists.rowCount) return reply.code(404).send({ error: 'not_found' });
      const result = await write(userId, role, { entityId: id, op: 'upsert', fields: request.body });
      if (result.status === 'rejected') {
        return reply.code(STATUS[result.reason]).send({ error: result.reason });
      }
      return read(id, role);
    },
  );

  app.delete<{ Params: { person_id: string } }>(
    '/people/:person_id',
    {
      schema: {
        params: {
          type: 'object',
          required: ['person_id'],
          properties: { person_id: { type: 'string', pattern: UUID } },
        },
      },
      preHandler: app.requireSession(),
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError) return reply.code(404).send({ error: 'not_found' });
      const { user_id: userId, role } = request.session!.me;
      // Antes das outras respostas, para não contar a quem não pode quem tem usuário.
      if (!canDeletePerson({ role })) return reply.code(403).send({ error: 'forbidden' });
      const id = request.params.person_id;
      const found = await db.query<{ active_user: boolean }>(
        `select exists (select 1 from "user" u where u.person_id = p.id and u.active) as active_user
         from person p where p.id = $1`,
        [id],
      );
      if (!found.rowCount) return reply.code(404).send({ error: 'not_found' });
      if (found.rows[0]!.active_user) return reply.code(409).send({ error: 'has_active_user' });
      const result = await write(userId, role, { entityId: id, op: 'delete', fields: {} });
      if (result.status === 'rejected') {
        return reply.code(STATUS[result.reason]).send({ error: result.reason });
      }
      return reply.code(204).send();
    },
  );
}
