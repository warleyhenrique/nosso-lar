import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requestSchema, responseSchema } from '../../contract.js';
import type { Contract } from '../../contract.js';
import { transaction } from '../../db/pool.js';
import type { Db } from '../../db/pool.js';
import { uuidv7 } from '../../db/uuid.js';
import { TAG_FIELDS } from '../../permissions/tags.js';
import { canSeeHealth } from '../../permissions/health.js';
import type { HealthPerson } from '../../permissions/health.js';
import {
  canManageTasks,
  canSeeTask,
  COMPLETION_FIELDS,
  TASK_FIELDS,
  TASK_SOURCE_FIELDS,
} from '../../permissions/tasks.js';
import type { Assignee } from '../../permissions/tasks.js';
import type { Me } from '../../auth/session.js';
import { applyChange } from '../../sync/apply.js';
import type { EntityChange } from '../../sync/apply.js';
import {
  COMPLETION_COLUMNS,
  TAG_COLUMNS,
  TASK_COLUMNS,
  toCompletion,
  toTag,
  toTask,
} from '../../sync/read.js';
import type { SyncRow } from '../../sync/read.js';
import { mineOf } from '../../sync/tasks.js';

interface Options {
  db: Db;
  now: () => Date;
  contract: Contract;
}

type Params = { task_id: string };
type Fields = EntityChange['fields'];

const UUID = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const STATUS = { invalid: 400, forbidden: 403, deleted: 409 } as const;
const params = { type: 'object', required: ['task_id'], properties: { task_id: { type: 'string', pattern: UUID } } };

/** Rotas da web. Gravam pela mesma função do envio, para a mudança chegar aos celulares. */
export async function taskRoutes(app: FastifyInstance, { db, now, contract }: Options) {
  const notFound = (reply: FastifyReply) => reply.code(404).send({ error: 'not_found' });

  const write = async (request: FastifyRequest, change: EntityChange) => {
    const { user_id: userId, role } = request.session!.me;
    const writer = { userId, role, deviceId: null };
    const result = await transaction(db, (client) => applyChange(client, writer, change, now()));
    if (result.status === 'accepted') app.notifier?.changed(null, result.audience);
    return result;
  };

  type TaskRow = SyncRow & Assignee & { health_person_id: string | null };

  /** O link com o aviso de saúde só vai a quem vê a saúde da pessoa (docs/02-permissoes.md). */
  const present = async (me: Me, rows: TaskRow[]) => {
    const linked = rows.flatMap((row) => (row.health_person_id ? [row.health_person_id] : []));
    const people =
      me.role === 'child' || !linked.length
        ? []
        : (await db.query<HealthPerson>('select id, guardian_user_ids from person where id = any($1::uuid[])', [linked]))
            .rows;
    const seen = new Set(people.filter((person) => canSeeHealth(me, person)).map((person) => person.id));
    return rows.map((row) =>
      toTask(row, seen.has(row.health_person_id ?? '') ? [...TASK_FIELDS, ...TASK_SOURCE_FIELDS] : TASK_FIELDS),
    );
  };

  const read = async (me: Me, id: string) => {
    const { rows } = await db.query<TaskRow>(`select ${TASK_COLUMNS} from task where id = $1`, [id]);
    return (await present(me, rows))[0]!;
  };

  /** A tarefa, se existe e quem pede pode vê-la (apagada também, para a resposta ser `deleted`). */
  const known = async (request: FastifyRequest, id: string) => {
    const { me } = request.session!;
    const { rows } = await db.query<Assignee>('select assignee_person_id, assignee_group_id from task where id = $1', [
      id,
    ]);
    const task = rows[0];
    if (!task) return false;
    // O que não se pode ver responde como o que não existe (docs/02-permissoes.md).
    return me.role !== 'child' || canSeeTask(me, task, await mineOf(db, me.user_id));
  };

  app.get(
    '/tags',
    { schema: { response: { 200: responseSchema(contract, '/tags', 'get') } }, preHandler: app.requireActor() },
    async () => {
      const { rows } = await db.query<SyncRow>(
        `select ${TAG_COLUMNS} from tag where deleted_at is null order by name, id`,
      );
      return rows.map((row) => toTag(row, TAG_FIELDS));
    },
  );

  app.get(
    '/tasks',
    { schema: { response: { 200: responseSchema(contract, '/tasks', 'get') } }, preHandler: app.requireActor() },
    async (request) => {
      const { me } = request.actor!;
      const mine = me.role === 'child' ? await mineOf(db, me.user_id) : null;
      const { rows } = await db.query<TaskRow>(
        `select ${TASK_COLUMNS} from task where deleted_at is null
         order by task.due_date nulls last, task.due_time nulls last, lower(title), id`,
      );
      return present(
        me,
        rows.filter((row) => !mine || canSeeTask(me, row, mine)),
      );
    },
  );

  app.get(
    '/task-completions',
    {
      schema: { response: { 200: responseSchema(contract, '/task-completions', 'get') } },
      preHandler: app.requireActor(),
    },
    async (request) => {
      const { me } = request.actor!;
      const mine = me.role === 'child' ? await mineOf(db, me.user_id) : null;
      const { rows } = await db.query<SyncRow & Assignee>(
        `select ${COMPLETION_COLUMNS} from task_completion where deleted_at is null
         order by task_completion.occurrence_date, id`,
      );
      return rows
        .filter((row) => !mine || canSeeTask(me, row, mine))
        .map((row) => toCompletion(row, COMPLETION_FIELDS));
    },
  );

  app.post<{ Body: Fields }>(
    '/task-completions',
    { schema: { body: requestSchema(contract, '/task-completions', 'post') }, preHandler: app.requireSession() },
    async (request, reply) => {
      const id = uuidv7();
      const change = { entity: 'task_completion', entityId: id, op: 'upsert', fields: request.body } as const;
      const result = await write(request, change);
      if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
      const { rows } = await db.query<SyncRow>(`select ${COMPLETION_COLUMNS} from task_completion where id = $1`, [id]);
      return reply.code(201).send(toCompletion(rows[0]!, COMPLETION_FIELDS));
    },
  );

  app.delete<{ Params: { completion_id: string } }>(
    '/task-completions/:completion_id',
    {
      schema: {
        params: {
          type: 'object',
          required: ['completion_id'],
          properties: { completion_id: { type: 'string', pattern: UUID } },
        },
      },
      preHandler: app.requireSession(),
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError) return notFound(reply);
      const id = request.params.completion_id;
      // A criança não entra na web: quem chega aqui vê todas.
      if (!(await db.query('select 1 from task_completion where id = $1', [id])).rowCount) return notFound(reply);
      const result = await write(request, { entity: 'task_completion', entityId: id, op: 'delete', fields: {} });
      if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
      return reply.code(204).send();
    },
  );

  app.post<{ Body: Fields }>(
    '/tasks',
    { schema: { body: requestSchema(contract, '/tasks', 'post') }, preHandler: app.requireSession() },
    async (request, reply) => {
      const id = uuidv7();
      const result = await write(request, { entity: 'task', entityId: id, op: 'upsert', fields: request.body });
      if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
      return reply.code(201).send(await read(request.session!.me, id));
    },
  );

  app.patch<{ Params: Params; Body: Fields }>(
    '/tasks/:task_id',
    {
      schema: { params, body: requestSchema(contract, '/tasks/{task_id}', 'patch') },
      preHandler: app.requireSession(),
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError) {
        return request.validationError.validationContext === 'params'
          ? notFound(reply)
          : reply.code(400).send({ error: 'invalid_request' });
      }
      const id = request.params.task_id;
      // Sem este teste, o PATCH de um id desconhecido criaria a tarefa.
      if (!(await known(request, id))) return notFound(reply);
      const result = await write(request, { entity: 'task', entityId: id, op: 'upsert', fields: request.body });
      if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
      return read(request.session!.me, id);
    },
  );

  app.delete<{ Params: Params }>(
    '/tasks/:task_id',
    { schema: { params }, preHandler: app.requireSession(), attachValidation: true },
    async (request, reply) => {
      if (request.validationError) return notFound(reply);
      const id = request.params.task_id;
      if (!(await known(request, id))) return notFound(reply);
      if (!canManageTasks(request.session!.me)) return reply.code(403).send({ error: 'forbidden' });
      const result = await write(request, { entity: 'task', entityId: id, op: 'delete', fields: {} });
      if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
      return reply.code(204).send();
    },
  );
}
