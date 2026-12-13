import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requestSchema, responseSchema } from '../../contract.js';
import type { Contract } from '../../contract.js';
import { transaction } from '../../db/pool.js';
import type { Db } from '../../db/pool.js';
import { uuidv7 } from '../../db/uuid.js';
import { canSeeList, canWriteList, FAVORITE_FIELDS, ITEM_FIELDS, LIST_FIELDS } from '../../permissions/lists.js';
import type { ListKind } from '../../permissions/lists.js';
import { applyChange } from '../../sync/apply.js';
import type { EntityChange } from '../../sync/apply.js';
import { FAVORITE_COLUMNS, ITEM_COLUMNS, LIST_COLUMNS, toFavorite, toItem, toList } from '../../sync/read.js';
import type { SyncRow } from '../../sync/read.js';

interface Options {
  db: Db;
  now: () => Date;
  contract: Contract;
}

type Params = Record<string, string>;
type Fields = EntityChange['fields'];

const UUID = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const STATUS = { invalid: 400, forbidden: 403, deleted: 409 } as const;

const params = (...names: string[]) => ({
  type: 'object',
  required: names,
  properties: Object.fromEntries(names.map((name) => [name, { type: 'string', pattern: UUID }])),
});

// `quantity` é só do app anterior (ADR 0045): a web nunca recebe.
const ITEM_JSON = ITEM_FIELDS.filter((field) => field !== 'quantity');
const FAVORITE_JSON = FAVORITE_FIELDS.filter((field) => field !== 'quantity');

/** As duas coisas que moram numa lista, com a mesma forma de rota. */
const CHILDREN = [
  {
    path: 'items',
    param: 'item_id',
    entity: 'list_item',
    columns: ITEM_COLUMNS,
    toJson: (row: SyncRow): object => toItem(row, ITEM_JSON),
    order: 'checked, list_item.checked_at, position, id',
  },
  {
    path: 'favorites',
    param: 'favorite_id',
    entity: 'list_favorite',
    columns: FAVORITE_COLUMNS,
    toJson: (row: SyncRow): object => toFavorite(row, FAVORITE_JSON),
    order: 'use_count desc, text_key, id',
  },
] as const;

/** Rotas da web. Gravam pela mesma função do envio, para a mudança chegar aos celulares. */
export async function listRoutes(app: FastifyInstance, { db, now, contract }: Options) {
  const notFound = (reply: FastifyReply) => reply.code(404).send({ error: 'not_found' });

  const invalid = (request: FastifyRequest, reply: FastifyReply) =>
    request.validationError!.validationContext === 'params'
      ? notFound(reply)
      : reply.code(400).send({ error: 'invalid_request' });

  /** A lista, se existe (apagada também, para a resposta ser `deleted`). */
  const listOf = async (id: string) => {
    const { rows } = await db.query<{ kind: ListKind; deleted_at: Date | null }>(
      'select kind, deleted_at from list where id = $1',
      [id],
    );
    return rows[0];
  };

  const write = async (request: FastifyRequest, change: EntityChange) => {
    const { user_id: userId, role } = request.session!.me;
    const writer = { userId, role, deviceId: null };
    const result = await transaction(db, (client) => applyChange(client, writer, change, now()));
    if (result.status === 'accepted') app.notifier?.changed(null, result.audience);
    return result;
  };

  const read = async (table: string, columns: string, id: string) => {
    const { rows } = await db.query<SyncRow>(`select ${columns} from ${table} where id = $1`, [id]);
    return rows[0]!;
  };

  app.get(
    '/lists',
    {
      schema: { response: { 200: responseSchema(contract, '/lists', 'get') } },
      preHandler: app.requireActor(),
    },
    async (request) => {
      const { me } = request.actor!;
      const { rows } = await db.query<SyncRow & { kind: ListKind }>(
        `select ${LIST_COLUMNS} from list where deleted_at is null order by position, lower(name), id`,
      );
      return rows.filter((row) => canSeeList(me, row.kind)).map((row) => toList(row, LIST_FIELDS));
    },
  );

  app.post<{ Body: Fields }>(
    '/lists',
    { schema: { body: requestSchema(contract, '/lists', 'post') }, preHandler: app.requireSession() },
    async (request, reply) => {
      const id = uuidv7();
      const result = await write(request, { entity: 'list', entityId: id, op: 'upsert', fields: request.body });
      if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
      return reply.code(201).send(toList(await read('list', LIST_COLUMNS, id), LIST_FIELDS));
    },
  );

  app.patch<{ Params: Params; Body: Fields }>(
    '/lists/:list_id',
    {
      schema: { params: params('list_id'), body: requestSchema(contract, '/lists/{list_id}', 'patch') },
      preHandler: app.requireSession(),
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError) return invalid(request, reply);
      const id = request.params.list_id!;
      // Sem este teste, o PATCH de um id desconhecido criaria a lista.
      if (!(await listOf(id))) return notFound(reply);
      const result = await write(request, { entity: 'list', entityId: id, op: 'upsert', fields: request.body });
      if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
      return toList(await read('list', LIST_COLUMNS, id), LIST_FIELDS);
    },
  );

  app.delete<{ Params: Params }>(
    '/lists/:list_id',
    { schema: { params: params('list_id') }, preHandler: app.requireSession(), attachValidation: true },
    async (request, reply) => {
      if (request.validationError) return notFound(reply);
      if (!canWriteList(request.session!.me)) return reply.code(403).send({ error: 'forbidden' });
      const id = request.params.list_id!;
      if (!(await listOf(id))) return notFound(reply);
      const result = await write(request, { entity: 'list', entityId: id, op: 'delete', fields: {} });
      if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
      return reply.code(204).send();
    },
  );

  for (const child of CHILDREN) {
    const base = `/lists/:list_id/${child.path}`;
    const contractPath = `/lists/{list_id}/${child.path}`;

    /** Tem de ser desta lista: o endereço não muda uma coisa de outra. */
    const belongs = async ({ list_id: listId, [child.param]: id }: Params) =>
      Boolean(
        (await db.query(`select 1 from ${child.entity} where id = $1 and list_id = $2`, [id, listId])).rowCount,
      );

    app.get<{ Params: Params }>(
      base,
      {
        schema: { params: params('list_id'), response: { 200: responseSchema(contract, contractPath, 'get') } },
        preHandler: app.requireActor(),
        attachValidation: true,
      },
      async (request, reply) => {
        if (request.validationError) return notFound(reply);
        const list = await listOf(request.params.list_id!);
        // O que não se pode ver responde como o que não existe (docs/02-permissoes.md).
        if (!list || list.deleted_at || !canSeeList(request.actor!.me, list.kind)) return notFound(reply);
        const { rows } = await db.query<SyncRow>(
          `select ${child.columns} from ${child.entity}
           where list_id = $1 and deleted_at is null order by ${child.order}`,
          [request.params.list_id],
        );
        return rows.map(child.toJson);
      },
    );

    app.post<{ Params: Params; Body: Fields }>(
      base,
      {
        schema: { params: params('list_id'), body: requestSchema(contract, contractPath, 'post') },
        preHandler: app.requireSession(),
        attachValidation: true,
      },
      async (request, reply) => {
        if (request.validationError) return invalid(request, reply);
        const listId = request.params.list_id!;
        if (!(await listOf(listId))) return notFound(reply);
        const id = uuidv7();
        const fields = { ...request.body, list_id: listId };
        const result = await write(request, { entity: child.entity, entityId: id, op: 'upsert', fields });
        if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
        return reply.code(201).send(child.toJson(await read(child.entity, child.columns, id)));
      },
    );

    app.patch<{ Params: Params; Body: Fields }>(
      `${base}/:${child.param}`,
      {
        schema: {
          params: params('list_id', child.param),
          body: requestSchema(contract, `${contractPath}/{${child.param}}`, 'patch'),
        },
        preHandler: app.requireSession(),
        attachValidation: true,
      },
      async (request, reply) => {
        if (request.validationError) return invalid(request, reply);
        if (!(await belongs(request.params))) return notFound(reply);
        const id = request.params[child.param]!;
        const change = { entity: child.entity, entityId: id, op: 'upsert', fields: request.body } as const;
        const result = await write(request, change);
        if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
        return child.toJson(await read(child.entity, child.columns, id));
      },
    );

    app.delete<{ Params: Params }>(
      `${base}/:${child.param}`,
      {
        schema: { params: params('list_id', child.param) },
        preHandler: app.requireSession(),
        attachValidation: true,
      },
      async (request, reply) => {
        if (request.validationError) return notFound(reply);
        // O item é julgado no `applyChange`: a criança apaga o próprio pedido.
        if (child.entity !== 'list_item' && !canWriteList(request.session!.me)) {
          return reply.code(403).send({ error: 'forbidden' });
        }
        if (!(await belongs(request.params))) return notFound(reply);
        const id = request.params[child.param]!;
        const result = await write(request, { entity: child.entity, entityId: id, op: 'delete', fields: {} });
        if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
        return reply.code(204).send();
      },
    );
  }
}
