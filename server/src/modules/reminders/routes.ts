import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requestSchema, responseSchema } from '../../contract.js';
import type { Contract } from '../../contract.js';
import { transaction } from '../../db/pool.js';
import type { Db } from '../../db/pool.js';
import { uuidv7 } from '../../db/uuid.js';
import { ACK_FIELDS, REMINDER_FIELDS } from '../../permissions/reminders.js';
import { applyChange } from '../../sync/apply.js';
import type { EntityChange } from '../../sync/apply.js';
import { ACK_COLUMNS, REMINDER_COLUMNS, toAck, toReminder } from '../../sync/read.js';
import type { SyncRow } from '../../sync/read.js';

interface Options {
  db: Db;
  now: () => Date;
  contract: Contract;
}

type Fields = EntityChange['fields'];
type Params = { id: string };

const UUID = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const STATUS = { invalid: 400, forbidden: 403, deleted: 409 } as const;
/** O lembrete é de quem criou e dos avisados (docs/02-permissoes.md). */
const SEEN = '(reminder.created_by = $1 or $1::uuid = any(reminder.recipient_user_ids))';

/** Rotas da web para os lembretes. Gravam pela mesma função do envio. */
export async function reminderRoutes(app: FastifyInstance, { db, now, contract }: Options) {
  const notFound = (reply: FastifyReply) => reply.code(404).send({ error: 'not_found' });
  const params = { type: 'object', required: ['id'], properties: { id: { type: 'string', pattern: UUID } } };

  const write = async (request: FastifyRequest, change: EntityChange) => {
    const { user_id: userId, role } = request.session!.me;
    const writer = { userId, role, deviceId: null };
    const result = await transaction(db, (client) => applyChange(client, writer, change, now()));
    if (result.status === 'accepted') app.notifier?.changed(null, result.audience);
    return result;
  };

  // O que não se vê responde como o que não existe.
  const seen = async (userId: string, id: string) =>
    Boolean((await db.query(`select 1 from reminder where ${SEEN} and id = $2`, [userId, id])).rowCount);

  const medication = async (id: string) =>
    Boolean((await db.query(`select 1 from reminder where id = $1 and origin = 'medication'`, [id])).rowCount);

  const read = async (id: string) => {
    const { rows } = await db.query<SyncRow>(`select ${REMINDER_COLUMNS} from reminder where id = $1`, [id]);
    return toReminder(rows[0]!, REMINDER_FIELDS);
  };

  app.get(
    '/reminders',
    { schema: { response: { 200: responseSchema(contract, '/reminders', 'get') } }, preHandler: app.requireActor() },
    async (request) => {
      const { rows } = await db.query<SyncRow>(
        `select ${REMINDER_COLUMNS} from reminder where deleted_at is null and ${SEEN} order by created_at, id`,
        [request.actor!.me.user_id],
      );
      return rows.map((row) => toReminder(row, REMINDER_FIELDS));
    },
  );

  app.post<{ Body: Fields }>(
    '/reminders',
    { schema: { body: requestSchema(contract, '/reminders', 'post') }, preHandler: app.requireSession() },
    async (request, reply) => {
      const id = uuidv7();
      const result = await write(request, { entity: 'reminder', entityId: id, op: 'upsert', fields: request.body });
      if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
      return reply.code(201).send(await read(id));
    },
  );

  app.patch<{ Params: Params; Body: Fields }>(
    '/reminders/:id',
    {
      schema: { params, body: requestSchema(contract, '/reminders/{reminder_id}', 'patch') },
      preHandler: app.requireSession(),
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError) {
        return request.validationError.validationContext === 'params'
          ? notFound(reply)
          : reply.code(400).send({ error: 'invalid_request' });
      }
      const { id } = request.params;
      if (!(await seen(request.session!.me.user_id, id))) return notFound(reply);
      // Dado de saúde: os avisados do de remédio mudam na rota do remédio, que pede a trava.
      if (await medication(id)) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const result = await write(request, { entity: 'reminder', entityId: id, op: 'upsert', fields: request.body });
      if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
      return read(id);
    },
  );

  app.delete<{ Params: Params }>(
    '/reminders/:id',
    { schema: { params }, preHandler: app.requireSession(), attachValidation: true },
    async (request, reply) => {
      if (request.validationError) return notFound(reply);
      const { id } = request.params;
      if (!(await seen(request.session!.me.user_id, id))) return notFound(reply);
      const result = await write(request, { entity: 'reminder', entityId: id, op: 'delete', fields: {} });
      if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
      return reply.code(204).send();
    },
  );

  app.get(
    '/reminder-acks',
    {
      schema: { response: { 200: responseSchema(contract, '/reminder-acks', 'get') } },
      preHandler: app.requireActor(),
    },
    async (request) => {
      const { rows } = await db.query<SyncRow>(
        `select ${ACK_COLUMNS} from reminder_ack
         where deleted_at is null and (action = 'done' or user_id = $1)
           and reminder_id in (select id from reminder where deleted_at is null and ${SEEN})
         order by reminder_ack.occurrence_at, id`,
        [request.actor!.me.user_id],
      );
      return rows.map((row) => toAck(row, ACK_FIELDS));
    },
  );

  app.post<{ Body: Fields }>(
    '/reminder-acks',
    { schema: { body: requestSchema(contract, '/reminder-acks', 'post') }, preHandler: app.requireSession() },
    async (request, reply) => {
      const reminderId = request.body.reminder_id;
      // `urn:uuid:...` passa no contrato e não no Postgres: o `applyChange` responde "inválido".
      const asks = typeof reminderId === 'string' && !/^urn:/i.test(reminderId);
      if (asks && !(await seen(request.session!.me.user_id, reminderId))) {
        return notFound(reply);
      }
      // A dose se marca em `/doses`, que grava a dose e a marca e pede a trava da saúde.
      if (asks && (await medication(reminderId))) return reply.code(403).send({ error: 'forbidden' });
      const id = uuidv7();
      const result = await write(request, { entity: 'reminder_ack', entityId: id, op: 'upsert', fields: request.body });
      if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
      const { rows } = await db.query<SyncRow>(`select ${ACK_COLUMNS} from reminder_ack where id = $1`, [id]);
      return reply.code(201).send(toAck(rows[0]!, ACK_FIELDS));
    },
  );
}
