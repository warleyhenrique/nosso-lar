import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requestSchema, responseSchema } from '../../contract.js';
import type { Contract } from '../../contract.js';
import { transaction } from '../../db/pool.js';
import type { Db } from '../../db/pool.js';
import { uuidv7 } from '../../db/uuid.js';
import { EVENT_FIELDS, EXCEPTION_FIELDS } from '../../permissions/events.js';
import { canSeeHealthEvent, MASKED_EVENT_FIELDS, maskedTitle } from '../../permissions/health.js';
import type { HealthPerson } from '../../permissions/health.js';
import { TAG_FIELDS } from '../../permissions/tags.js';
import { applyChange } from '../../sync/apply.js';
import type { EntityChange } from '../../sync/apply.js';
import {
  EVENT_COLUMNS,
  EXCEPTION_COLUMNS,
  TAG_COLUMNS,
  toEvent,
  toException,
  toTag,
} from '../../sync/read.js';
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

/** Rotas da web para eventos, exceções e etiquetas. Gravam pela mesma função do envio. */
export async function eventRoutes(app: FastifyInstance, { db, now, contract }: Options) {
  const notFound = (reply: FastifyReply) => reply.code(404).send({ error: 'not_found' });

  const write = async (request: FastifyRequest, change: EntityChange) => {
    const { user_id: userId, role } = request.session!.me;
    const writer = { userId, role, deviceId: null };
    const result = await transaction(db, (client) => applyChange(client, writer, change, now()));
    if (result.status === 'accepted') app.notifier?.changed(null, result.audience);
    return result;
  };

  /** Criar, editar e apagar de uma coleção. `path` e `param` são os do contrato. */
  const writable = (
    path: string,
    param: string,
    entity: 'tag' | 'event' | 'event_exception',
    columns: string,
    toBody: (row: SyncRow) => unknown,
  ) => {
    const read = async (id: string) => {
      const { rows } = await db.query<SyncRow>(`select ${columns} from ${entity} where id = $1`, [id]);
      return toBody(rows[0]!);
    };
    const params = { type: 'object', required: ['id'], properties: { id: { type: 'string', pattern: UUID } } };
    // Sem este teste, o PATCH de um id desconhecido criaria o item. O apagado responde `deleted`.
    const known = async (id: string) => Boolean((await db.query(`select 1 from ${entity} where id = $1`, [id])).rowCount);

    app.post<{ Body: Fields }>(
      path,
      { schema: { body: requestSchema(contract, path, 'post') }, preHandler: app.requireSession() },
      async (request, reply) => {
        const id = uuidv7();
        const result = await write(request, { entity, entityId: id, op: 'upsert', fields: request.body });
        if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
        return reply.code(201).send(await read(id));
      },
    );

    app.patch<{ Params: Params; Body: Fields }>(
      `${path}/:id`,
      {
        schema: { params, body: requestSchema(contract, `${path}/{${param}}`, 'patch') },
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
        if (!(await known(id))) return notFound(reply);
        const result = await write(request, { entity, entityId: id, op: 'upsert', fields: request.body });
        if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
        return read(id);
      },
    );

    app.delete<{ Params: Params }>(
      `${path}/:id`,
      { schema: { params }, preHandler: app.requireSession(), attachValidation: true },
      async (request, reply) => {
        if (request.validationError) return notFound(reply);
        const { id } = request.params;
        if (!(await known(id))) return notFound(reply);
        const result = await write(request, { entity, entityId: id, op: 'delete', fields: {} });
        if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
        return reply.code(204).send();
      },
    );
  };

  writable('/tags', 'tag_id', 'tag', TAG_COLUMNS, (row) => toTag(row, TAG_FIELDS));
  // Os três últimos são só de leitura: quem os grava é a casa.
  const EVENT_READ = [...EVENT_FIELDS, 'health_person_id', 'source_kind', 'source_id'] as unknown as typeof EVENT_FIELDS;
  writable('/events', 'event_id', 'event', EVENT_COLUMNS, (row) => toEvent(row, EVENT_READ));
  writable('/event-exceptions', 'exception_id', 'event_exception', EXCEPTION_COLUMNS, (row) =>
    toException(row, EXCEPTION_FIELDS),
  );

  app.get(
    '/events',
    { schema: { response: { 200: responseSchema(contract, '/events', 'get') } }, preHandler: app.requireActor() },
    async (request) => {
      const { me } = request.actor!;
      const { rows } = await db.query<SyncRow>(
        `select ${EVENT_COLUMNS} from event where deleted_at is null
         order by coalesce(event.start_date::timestamptz, event.starts_at), lower(title), id`,
      );
      const people = new Map(
        (
          await db.query<HealthPerson & { name: string; nickname: string | null }>(
            'select id, guardian_user_ids, name, nickname from person',
          )
        ).rows.map((person) => [person.id, person]),
      );
      // Evento de saúde: quem não vê a saúde da pessoa recebe só quando e de quem (docs/02-permissoes.md).
      return rows.map((row) => {
        const personId = (row as SyncRow & { health_person_id?: string | null }).health_person_id;
        const person = personId ? people.get(personId) : undefined;
        if (!person || canSeeHealthEvent(me, person)) return toEvent(row, EVENT_READ);
        const masked = toEvent(row, MASKED_EVENT_FIELDS as unknown as typeof EVENT_FIELDS);
        return { ...masked, title: maskedTitle(person) };
      });
    },
  );

  app.get(
    '/event-exceptions',
    {
      schema: { response: { 200: responseSchema(contract, '/event-exceptions', 'get') } },
      preHandler: app.requireActor(),
    },
    async () => {
      const { rows } = await db.query<SyncRow>(
        `select ${EXCEPTION_COLUMNS} from event_exception where deleted_at is null
         order by event_exception.occurrence_date, id`,
      );
      return rows.map((row) => toException(row, EXCEPTION_FIELDS));
    },
  );
}
