import type { components } from '@lar/contract/types';
import type { FastifyInstance } from 'fastify';
import { requestSchema, responseSchema } from '../../contract.js';
import type { Contract } from '../../contract.js';
import { transaction } from '../../db/pool.js';
import type { Db } from '../../db/pool.js';
import { uuidv7 } from '../../db/uuid.js';
import { canWriteGroup, GROUP_FIELDS } from '../../permissions/groups.js';
import { applyChange } from '../../sync/apply.js';
import type { EntityChange } from '../../sync/apply.js';
import { GROUP_COLUMNS, toGroup } from '../../sync/read.js';
import type { GroupRow } from '../../sync/read.js';

type GroupCreate = components['schemas']['GroupCreate'];
type GroupFields = components['schemas']['GroupFields'];
type Role = components['schemas']['Role'];

interface Options {
  db: Db;
  now: () => Date;
  contract: Contract;
}

const UUID = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const STATUS = { invalid: 400, forbidden: 403, deleted: 409 } as const;
const params = {
  type: 'object',
  required: ['group_id'],
  properties: { group_id: { type: 'string', pattern: UUID } },
};

/** Rotas da web. Gravam pela mesma função do envio, para a mudança chegar aos celulares. */
export async function groupRoutes(app: FastifyInstance, { db, now, contract }: Options) {
  const write = async (userId: string, role: Role, change: Omit<EntityChange, 'entity'>) => {
    const result = await transaction(db, (client) =>
      applyChange(client, { userId, role, deviceId: null }, { ...change, entity: 'group' }, now()),
    );
    if (result.status === 'accepted') app.notifier?.changed(null);
    return result;
  };

  const read = async (id: string) => {
    const { rows } = await db.query<GroupRow>(`select ${GROUP_COLUMNS} from "group" where id = $1`, [id]);
    return toGroup(rows[0]!, GROUP_FIELDS);
  };

  /** Sem este teste, o PATCH de um id desconhecido criaria o grupo. */
  const exists = async (id: string) =>
    Boolean((await db.query('select 1 from "group" where id = $1', [id])).rowCount);

  app.get(
    '/groups',
    {
      schema: { response: { 200: responseSchema(contract, '/groups', 'get') } },
      preHandler: app.requireActor(),
    },
    async () => {
      const { rows } = await db.query<GroupRow>(
        `select ${GROUP_COLUMNS} from "group" where deleted_at is null order by lower(name), id`,
      );
      return rows.map((row) => toGroup(row, GROUP_FIELDS));
    },
  );

  app.post<{ Body: GroupCreate }>(
    '/groups',
    {
      schema: { body: requestSchema(contract, '/groups', 'post') },
      preHandler: app.requireSession(),
    },
    async (request, reply) => {
      const { user_id: userId, role } = request.session!.me;
      const id = uuidv7();
      const fields = { member_person_ids: [], ...request.body };
      const result = await write(userId, role, { entityId: id, op: 'upsert', fields });
      if (result.status === 'rejected') {
        return reply.code(STATUS[result.reason]).send({ error: result.reason });
      }
      return reply.code(201).send(await read(id));
    },
  );

  app.patch<{ Params: { group_id: string }; Body: GroupFields }>(
    '/groups/:group_id',
    {
      schema: { params, body: requestSchema(contract, '/groups/{group_id}', 'patch') },
      preHandler: app.requireSession(),
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError) {
        return request.validationError.validationContext === 'params'
          ? reply.code(404).send({ error: 'not_found' })
          : reply.code(400).send({ error: 'invalid_request' });
      }
      const { user_id: userId, role } = request.session!.me;
      const id = request.params.group_id;
      if (!(await exists(id))) return reply.code(404).send({ error: 'not_found' });
      const result = await write(userId, role, { entityId: id, op: 'upsert', fields: request.body });
      if (result.status === 'rejected') {
        return reply.code(STATUS[result.reason]).send({ error: result.reason });
      }
      return read(id);
    },
  );

  app.delete<{ Params: { group_id: string } }>(
    '/groups/:group_id',
    { schema: { params }, preHandler: app.requireSession(), attachValidation: true },
    async (request, reply) => {
      if (request.validationError) return reply.code(404).send({ error: 'not_found' });
      const { user_id: userId, role } = request.session!.me;
      if (!canWriteGroup({ role })) return reply.code(403).send({ error: 'forbidden' });
      if (!(await exists(request.params.group_id))) return reply.code(404).send({ error: 'not_found' });
      const result = await write(userId, role, { entityId: request.params.group_id, op: 'delete', fields: {} });
      if (result.status === 'rejected') {
        return reply.code(STATUS[result.reason]).send({ error: result.reason });
      }
      return reply.code(204).send();
    },
  );
}
