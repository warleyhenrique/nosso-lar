import type { components } from '@lar/contract/types';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { healthLock } from '../../auth/health-lock.js';
import { requestSchema, responseSchema } from '../../contract.js';
import type { Contract } from '../../contract.js';
import { transaction } from '../../db/pool.js';
import type { Db } from '../../db/pool.js';
import { uuidv7 } from '../../db/uuid.js';
import { canSeeHealth, healthId } from '../../permissions/health.js';
import type { HealthPerson } from '../../permissions/health.js';
import { applyChange } from '../../sync/apply.js';
import type { ApplyResult, Audience, EntityChange } from '../../sync/apply.js';
import { homeDate } from '../../sync/tasks.js';

interface Options {
  db: Db;
  now: () => Date;
  contract: Contract;
}

type Fields = EntityChange['fields'];
type Medication = components['schemas']['Medication'];
type Dose = components['schemas']['Dose'];
type Rejected = Extract<ApplyResult, { status: 'rejected' }>;

const UUID = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const DAY = '^[12][0-9]{3}-[0-9]{2}-[0-9]{2}$';
const HISTORY_DAYS = 30;
// Na saúde, o que o usuário não pode ver responde como o que não existe (docs/06-seguranca.md).
const STATUS = { invalid: 400, forbidden: 404, deleted: 409 } as const;

const iso = (column: string) => `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** Uma recusa desfaz o que a transação já tinha gravado. */
class Refused extends Error {
  constructor(readonly reason: Rejected['reason']) {
    super(reason);
  }
}

/** Remédios e doses (docs/modulos/saude.md, F2.4). Gravam pela mesma função do envio. */
export async function medicationRoutes(app: FastifyInstance, { db, now, contract }: Options) {
  const lock = healthLock(db, now);
  const notFound = (reply: FastifyReply) => reply.code(404).send({ error: 'not_found' });
  const badRequest = (reply: FastifyReply) => reply.code(400).send({ error: 'invalid_request' });
  const badBody = (request: FastifyRequest) =>
    (request.validationError as { validationContext?: string } | undefined)?.validationContext === 'body';
  const guard = (kind: 'actor' | 'session') => [kind === 'actor' ? app.requireActor() : app.requireSession(), lock];
  const idParams = { type: 'object', required: ['id'], properties: { id: { type: 'string', pattern: UUID } } };

  const meOf = (request: FastifyRequest) => (request.actor?.me ?? request.session!.me)!;

  const seesPerson = async (request: FastifyRequest, personId: string): Promise<boolean> => {
    const { rows } = await db.query<HealthPerson>(
      'select id, guardian_user_ids from person where id = $1 and deleted_at is null',
      [personId.toLowerCase()],
    );
    return Boolean(rows[0]) && canSeeHealth(meOf(request), rows[0]!);
  };

  /** A pessoa do remédio (ou da dose), se está vivo. */
  const personOfMedication = async (id: string) =>
    (
      await db.query<{ person_id: string }>('select person_id from medication where id = $1 and deleted_at is null', [id])
    ).rows[0]?.person_id;
  const personOfDose = async (id: string) =>
    (
      await db.query<{ person_id: string }>(
        `select m.person_id from dose d join medication m on m.id = d.medication_id
         where d.id = $1 and d.deleted_at is null`,
        [id],
      )
    ).rows[0]?.person_id;

  /** Grava numa transação só; uma recusa desfaz tudo. */
  const write = async (
    request: FastifyRequest,
    changes: (client: pg.PoolClient, apply: (change: EntityChange) => Promise<void>) => Promise<void>,
  ): Promise<Rejected['reason'] | null> => {
    const me = meOf(request);
    const writer = { userId: me.user_id, role: me.role, deviceId: null };
    const audiences: Audience[] = [];
    try {
      await transaction(db, (client) =>
        changes(client, async (change) => {
          const result = await applyChange(client, writer, change, now());
          if (result.status === 'rejected') throw new Refused(result.reason);
          audiences.push(result.audience);
        }),
      );
    } catch (error) {
      if (error instanceof Refused) return error.reason;
      throw error;
    }
    app.notifier?.changed(null, ...audiences);
    return null;
  };
  const refuse = (reply: FastifyReply, reason: Rejected['reason']) => reply.code(STATUS[reason]).send({ error: reason });

  const readMedications = async (where: string, value: string): Promise<Medication[]> => {
    const { rows } = await db.query<Record<string, unknown>>(
      `select m.id, m.person_id, m.name, m.dose, m.times, m.as_needed, m.min_interval_hours,
         m.starts_on::text as starts_on, m.ends_on::text as ends_on, m.continuous, m.prescribed_by_id,
         ${iso('m.ended_at')} as ended_at,
         (select r.recipient_user_ids from reminder r where r.linked_id = m.id and r.origin = 'medication'
           and r.deleted_at is null) as recipient_user_ids
       from medication m where m.deleted_at is null and ${where}
       order by m.ended_at is not null or coalesce(m.ends_on < $2::date, false), lower(m.name), m.id`,
      [value, homeDate(now())],
    );
    return rows.map(
      (row) => Object.fromEntries(Object.entries(row).filter(([, field]) => field !== null)) as unknown as Medication,
    );
  };
  const readMedication = async (id: string) => (await readMedications('m.id = $1', id))[0]!;

  const readDoses = async (where: string, values: unknown[]): Promise<Dose[]> => {
    const { rows } = await db.query<Record<string, string | null>>(
      `select d.id, d.medication_id, ${iso('d.scheduled_at')} as scheduled_at, d.status, d.by_user_id,
         ${iso('d.at')} as at from dose d where d.deleted_at is null and ${where}
       order by coalesce(d.scheduled_at, d.at) desc, d.at desc, d.id`,
      values,
    );
    return rows.map(
      (row) => Object.fromEntries(Object.entries(row).filter(([, field]) => field !== null)) as unknown as Dose,
    );
  };

  app.get<{ Params: { person_id: string } }>(
    '/people/:person_id/medications',
    {
      schema: {
        params: { type: 'object', required: ['person_id'], properties: { person_id: { type: 'string', pattern: UUID } } },
        response: { 200: responseSchema(contract, '/people/{person_id}/medications', 'get') },
      },
      attachValidation: true,
      preHandler: guard('actor'),
    },
    async (request, reply) => {
      if (request.validationError || !(await seesPerson(request, request.params.person_id))) return notFound(reply);
      return readMedications('m.person_id = $1', request.params.person_id.toLowerCase());
    },
  );

  app.post<{ Body: components['schemas']['MedicationCreate'] }>(
    '/medications',
    { schema: { body: requestSchema(contract, '/medications', 'post') }, preHandler: guard('session') },
    async (request, reply) => {
      const id = uuidv7();
      const { recipient_user_ids: recipients, ...body } = request.body;
      const fields = {
        times: [],
        as_needed: false,
        continuous: false,
        starts_on: homeDate(now()),
        ...body,
      } as Fields;
      const reason = await write(request, async (_client, apply) => {
        await apply({ entity: 'medication', entityId: id, op: 'upsert', fields });
        if (recipients) {
          await apply({
            entity: 'reminder',
            entityId: healthId('medication_reminder', id),
            op: 'upsert',
            fields: { recipient_user_ids: recipients },
          });
        }
      });
      if (reason) return refuse(reply, reason);
      return reply.code(201).send(await readMedication(id));
    },
  );

  app.get<{ Params: { id: string } }>(
    '/medications/:id',
    {
      schema: { params: idParams, response: { 200: responseSchema(contract, '/medications/{medication_id}', 'get') } },
      attachValidation: true,
      preHandler: guard('actor'),
    },
    async (request, reply) => {
      const id = request.params.id.toLowerCase();
      const personId = request.validationError ? undefined : await personOfMedication(id);
      if (!personId || !(await seesPerson(request, personId))) return notFound(reply);
      return readMedication(id);
    },
  );

  /** Para quem muda: o remédio vivo de uma pessoa cuja saúde se vê; senão, 404. */
  const target = async (request: FastifyRequest<{ Params: { id: string } }>) => {
    if (request.validationError && !badBody(request)) return null;
    const id = request.params.id.toLowerCase();
    const personId = await personOfMedication(id);
    return personId && (await seesPerson(request, personId)) ? id : null;
  };

  app.patch<{ Params: { id: string }; Body: Fields }>(
    '/medications/:id',
    {
      schema: {
        params: idParams,
        body: requestSchema(contract, '/medications/{medication_id}', 'patch'),
        response: { 200: responseSchema(contract, '/medications/{medication_id}', 'patch') },
      },
      attachValidation: true,
      preHandler: guard('session'),
    },
    async (request, reply) => {
      if (badBody(request)) return badRequest(reply);
      const id = await target(request);
      if (!id) return notFound(reply);
      const reason = await write(request, (_client, apply) =>
        apply({ entity: 'medication', entityId: id, op: 'upsert', fields: request.body }),
      );
      return reason ? refuse(reply, reason) : readMedication(id);
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/medications/:id',
    { schema: { params: idParams }, attachValidation: true, preHandler: guard('session') },
    async (request, reply) => {
      const id = await target(request);
      if (!id) return notFound(reply);
      const reason = await write(request, (_client, apply) =>
        apply({ entity: 'medication', entityId: id, op: 'delete', fields: {} }),
      );
      return reason ? refuse(reply, reason) : reply.code(204).send();
    },
  );

  app.post<{ Params: { id: string } }>(
    '/medications/:id/end',
    {
      schema: {
        params: idParams,
        response: { 200: responseSchema(contract, '/medications/{medication_id}/end', 'post') },
      },
      attachValidation: true,
      preHandler: guard('session'),
    },
    async (request, reply) => {
      const id = await target(request);
      if (!id) return notFound(reply);
      const current = await readMedication(id);
      if (current.ended_at) return badRequest(reply);
      const today = homeDate(now());
      // O que já tinha acabado fica com o fim que tinha.
      const last = current.ends_on && current.ends_on < today ? current.ends_on : today;
      const fields = {
        ended_at: now().toISOString(),
        ends_on: current.starts_on > last ? current.starts_on : last,
        continuous: false,
      };
      const reason = await write(request, (_client, apply) =>
        apply({ entity: 'medication', entityId: id, op: 'upsert', fields }),
      );
      return reason ? refuse(reply, reason) : readMedication(id);
    },
  );

  app.put<{ Params: { id: string }; Body: components['schemas']['MedicationRecipients'] }>(
    '/medications/:id/recipients',
    {
      schema: {
        params: idParams,
        body: requestSchema(contract, '/medications/{medication_id}/recipients', 'put'),
        response: { 200: responseSchema(contract, '/medications/{medication_id}/recipients', 'put') },
      },
      attachValidation: true,
      preHandler: guard('session'),
    },
    async (request, reply) => {
      if (badBody(request)) return badRequest(reply);
      const id = await target(request);
      if (!id) return notFound(reply);
      const reason = await write(request, (_client, apply) =>
        apply({
          entity: 'reminder',
          entityId: healthId('medication_reminder', id),
          op: 'upsert',
          fields: { recipient_user_ids: request.body.recipient_user_ids },
        }),
      );
      return reason ? refuse(reply, reason) : readMedication(id);
    },
  );

  app.get<{ Params: { id: string }; Querystring: { from?: string; to?: string; renew?: string } }>(
    '/medications/:id/doses',
    {
      schema: {
        params: idParams,
        querystring: {
          type: 'object',
          properties: {
            from: { type: 'string', pattern: DAY },
            to: { type: 'string', pattern: DAY },
            renew: { type: 'string' },
          },
        },
        response: { 200: responseSchema(contract, '/medications/{medication_id}/doses', 'get') },
      },
      attachValidation: true,
      preHandler: guard('actor'),
    },
    async (request, reply) => {
      const id = request.params.id.toLowerCase();
      const context = (request.validationError as { validationContext?: string } | undefined)?.validationContext;
      if (context === 'params') return notFound(reply);
      const personId = await personOfMedication(id);
      if (!personId || !(await seesPerson(request, personId))) return notFound(reply);
      const real = (day: string | undefined) =>
        day === undefined || new Date(`${day}T12:00:00Z`).toJSON()?.slice(0, 10) === day;
      if (context || !real(request.query.from) || !real(request.query.to)) return badRequest(reply);
      const to = request.query.to ?? homeDate(now());
      const from =
        request.query.from ??
        new Date(Date.parse(`${to}T12:00:00Z`) - HISTORY_DAYS * 24 * 60 * 60_000).toISOString().slice(0, 10);
      return readDoses(
        `d.medication_id = $1
         and (coalesce(d.scheduled_at, d.at) at time zone 'America/Sao_Paulo')::date between $2::date and $3::date`,
        [id, from, to],
      );
    },
  );

  app.post<{ Body: components['schemas']['DoseCreate'] }>(
    '/doses',
    { schema: { body: requestSchema(contract, '/doses', 'post') }, preHandler: guard('session') },
    async (request, reply) => {
      const medicationId = request.body.medication_id.toLowerCase();
      // `urn:uuid:...` passa no contrato e não no Postgres: o `applyChange` responde "inválido".
      if (!/^urn:/i.test(medicationId)) {
        const personId = await personOfMedication(medicationId);
        if (!personId || !(await seesPerson(request, personId))) return notFound(reply);
      }
      const id = uuidv7();
      const scheduled = request.body.scheduled_at;
      const reason = await write(request, async (client, apply) => {
        await apply({ entity: 'dose', entityId: id, op: 'upsert', fields: request.body as Fields });
        // "Tomei" com horário deixa a ocorrência feita. "Não tomou" já a fecha pela própria dose, e uma
        // marca `done` faria o outro celular dizer "Tomado".
        if (!scheduled || request.body.status !== 'taken') return;
        const reminderId = healthId('medication_reminder', medicationId);
        const alive = await client.query('select 1 from reminder where id = $1 and deleted_at is null', [reminderId]);
        if (!alive.rowCount) return;
        await apply({
          entity: 'reminder_ack',
          entityId: uuidv7(),
          op: 'upsert',
          fields: { reminder_id: reminderId, occurrence_at: scheduled, action: 'done' },
        });
      });
      if (reason) return refuse(reply, reason);
      return reply.code(201).send((await readDoses('d.id = $1', [id]))[0]);
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/doses/:id',
    { schema: { params: idParams }, attachValidation: true, preHandler: guard('session') },
    async (request, reply) => {
      const id = request.params.id.toLowerCase();
      const personId = request.validationError ? undefined : await personOfDose(id);
      if (!personId || !(await seesPerson(request, personId))) return notFound(reply);
      const reason = await write(request, (_client, apply) =>
        apply({ entity: 'dose', entityId: id, op: 'delete', fields: {} }),
      );
      return reason ? refuse(reply, reason) : reply.code(204).send();
    },
  );
}
