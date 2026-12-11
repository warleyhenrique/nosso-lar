import type { components } from '@lar/contract/types';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { healthLock } from '../../auth/health-lock.js';
import { requestSchema, responseSchema } from '../../contract.js';
import type { Contract } from '../../contract.js';
import { transaction } from '../../db/pool.js';
import type { Db } from '../../db/pool.js';
import { uuidv7 } from '../../db/uuid.js';
import { canSeeHealth } from '../../permissions/health.js';
import type { HealthPerson } from '../../permissions/health.js';
import { applyChange } from '../../sync/apply.js';
import type { EntityChange } from '../../sync/apply.js';

interface Options {
  db: Db;
  now: () => Date;
  contract: Contract;
}

type Fields = EntityChange['fields'];
type Appointment = components['schemas']['Appointment'];
type Exam = components['schemas']['Exam'];
type Vaccination = components['schemas']['Vaccination'];
type Kind = 'appointment' | 'exam' | 'vaccination';

const UUID = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const HISTORY = 200;
// Na saúde, o que o usuário não pode ver responde como o que não existe (docs/06-seguranca.md).
const STATUS = { invalid: 400, forbidden: 404, deleted: 409 } as const;

const ISO = `to_char(%s at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const iso = (column: string) => ISO.replace('%s', column);

/** Consultas, exames e vacinas da pessoa (docs/modulos/saude.md, F2.2 e F2.3). Gravam pela mesma função do envio. */
export async function visitRoutes(app: FastifyInstance, { db, now, contract }: Options) {
  const lock = healthLock(db, now);
  const notFound = (reply: FastifyReply) => reply.code(404).send({ error: 'not_found' });
  const badBody = (request: FastifyRequest) =>
    (request.validationError as { validationContext?: string } | undefined)?.validationContext === 'body';
  const guard = (kind: 'actor' | 'session') => [
    kind === 'actor' ? app.requireActor() : app.requireSession(),
    lock,
  ];
  const idParams = { type: 'object', required: ['id'], properties: { id: { type: 'string', pattern: UUID } } };
  const personParams = {
    type: 'object',
    required: ['person_id'],
    properties: { person_id: { type: 'string', pattern: UUID } },
  };

  const personOf = async (id: string): Promise<HealthPerson | undefined> =>
    (
      await db.query<HealthPerson>('select id, guardian_user_ids from person where id = $1 and deleted_at is null', [
        id.toLowerCase(),
      ])
    ).rows[0];

  const write = async (request: FastifyRequest, change: EntityChange) => {
    const me = (request.actor?.me ?? request.session!.me)!;
    const writer = { userId: me.user_id, role: me.role, deviceId: null };
    const result = await transaction(db, (client) => applyChange(client, writer, change, now()));
    if (result.status === 'accepted') app.notifier?.changed(null, result.audience);
    return result;
  };

  const readAppointment = async (id: string): Promise<Appointment> => {
    const { rows } = await db.query<Record<string, string | null>>(
      `select id, person_id, professional_id, ${iso('starts_at')} as starts_at, reason, notes, follow_up_of_id,
         event_id from appointment where id = $1`,
      [id],
    );
    return withoutNulls(rows[0]!) as unknown as Appointment;
  };
  const readExam = async (id: string): Promise<Exam> => {
    const { rows } = await db.query<Record<string, string | null>>(
      `select id, person_id, name, status, requested_by_professional_id, appointment_id,
         ${iso('scheduled_at')} as scheduled_at, requested_on::text as requested_on, lab, event_id
       from exam where id = $1`,
      [id],
    );
    return withoutNulls(rows[0]!) as unknown as Exam;
  };
  const readVaccination = async (id: string): Promise<Vaccination> => {
    const { rows } = await db.query<Record<string, string | null>>(
      `select id, person_id, vaccine, dose_label, applied_on::text as applied_on, due_on::text as due_on,
         calendar_key, place, lot, next_due_on::text as next_due_on, event_id from vaccination where id = $1`,
      [id],
    );
    return withoutNulls(rows[0]!) as unknown as Vaccination;
  };
  const readers = { appointment: readAppointment, exam: readExam, vaccination: readVaccination };
  const read = (kind: Kind, id: string) => readers[kind](id);

  /** O registro, se existe, está vivo e quem pede vê a saúde da pessoa dele. */
  const visible = async (request: FastifyRequest, kind: Kind, id: string): Promise<boolean> => {
    const me = (request.actor?.me ?? request.session!.me)!;
    const { rows } = await db.query<{ person_id: string }>(
      `select person_id from ${kind} where id = $1 and deleted_at is null`,
      [id],
    );
    const person = rows[0] && (await personOf(rows[0].person_id));
    return Boolean(person) && canSeeHealth(me, person!);
  };

  const collection = (kind: Kind, plural: string, param: string) => {
    app.get<{ Params: { person_id: string } }>(
      `/people/:person_id/${plural}`,
      {
        schema: {
          params: personParams,
          response: { 200: responseSchema(contract, `/people/{person_id}/${plural}`, 'get') },
        },
        attachValidation: true,
        preHandler: guard('actor'),
      },
      async (request, reply) => {
        const { me } = request.actor!;
        const person = request.validationError ? undefined : await personOf(request.params.person_id);
        if (!person || !canSeeHealth(me, person)) return notFound(reply);
        const order = {
          appointment: 'starts_at desc, id',
          exam: 'coalesce(scheduled_at, requested_on::timestamptz) desc nulls last, id',
          vaccination: 'coalesce(applied_on, due_on, next_due_on), vaccine, id',
        }[kind];
        const { rows } = await db.query<{ id: string }>(
          `select id from ${kind} where person_id = $1 and deleted_at is null order by ${order}`,
          [person.id],
        );
        return Promise.all(rows.map((row) => read(kind, row.id)));
      },
    );

    app.post<{ Body: Fields }>(
      `/${plural}`,
      { schema: { body: requestSchema(contract, `/${plural}`, 'post') }, preHandler: guard('session') },
      async (request, reply) => {
        const id = uuidv7();
        const result = await write(request, { entity: kind, entityId: id, op: 'upsert', fields: request.body });
        if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
        return reply.code(201).send(await read(kind, id));
      },
    );

    app.get<{ Params: { id: string } }>(
      `/${plural}/:id`,
      {
        schema: { params: idParams, response: { 200: responseSchema(contract, `/${plural}/{${param}}`, 'get') } },
        attachValidation: true,
        preHandler: guard('actor'),
      },
      async (request, reply) => {
        const id = request.params.id.toLowerCase();
        if (request.validationError || !(await visible(request, kind, id))) return notFound(reply);
        return read(kind, id);
      },
    );

    app.patch<{ Params: { id: string }; Body: Fields }>(
      `/${plural}/:id`,
      {
        schema: {
          params: idParams,
          body: requestSchema(contract, `/${plural}/{${param}}`, 'patch'),
          response: { 200: responseSchema(contract, `/${plural}/{${param}}`, 'patch') },
        },
        attachValidation: true,
        preHandler: guard('session'),
      },
      async (request, reply) => {
        if (badBody(request)) return reply.code(400).send({ error: 'invalid_request' });
        const id = request.params.id.toLowerCase();
        if (request.validationError || !(await visible(request, kind, id))) return notFound(reply);
        const result = await write(request, { entity: kind, entityId: id, op: 'upsert', fields: request.body });
        if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
        return read(kind, id);
      },
    );

    app.delete<{ Params: { id: string } }>(
      `/${plural}/:id`,
      { schema: { params: idParams }, attachValidation: true, preHandler: guard('session') },
      async (request, reply) => {
        const id = request.params.id.toLowerCase();
        if (request.validationError || !(await visible(request, kind, id))) return notFound(reply);
        const result = await write(request, { entity: kind, entityId: id, op: 'delete', fields: {} });
        if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
        return reply.code(204).send();
      },
    );
  };

  collection('appointment', 'appointments', 'appointment_id');
  collection('exam', 'exams', 'exam_id');
  collection('vaccination', 'vaccinations', 'vaccination_id');

  // Quem abriu os resultados do exame: o dono e os responsáveis, nunca o admin de outro adulto (ADR 0019).
  app.get<{ Params: { id: string } }>(
    '/exams/:id/access-log',
    {
      schema: { params: idParams, response: { 200: responseSchema(contract, '/exams/{exam_id}/access-log', 'get') } },
      attachValidation: true,
      preHandler: guard('actor'),
    },
    async (request, reply) => {
      const id = request.params.id.toLowerCase();
      if (request.validationError || !(await visible(request, 'exam', id))) return notFound(reply);
      const { rows } = await db.query<{
        user_id: string;
        device_name: string | null;
        action: string;
        version: string;
        attachment_name: string | null;
        at: Date;
      }>(
        `select l.user_id, d.name as device_name, l.action, l.version, a.name as attachment_name, l.at
         from access_log l
         left join device d on d.id = l.device_id
         left join attachment a on a.id = l.item_id
         where l.kind = 'exam_file' and l.owner_id = $1 order by l.at desc, l.id desc limit $2`,
        [id, HISTORY],
      );
      return rows.map(({ device_name: device, attachment_name: name, at, ...row }) => ({
        ...row,
        ...(device !== null && { device_name: device }),
        ...(name !== null && { attachment_name: name }),
        at: at.toISOString(),
      }));
    },
  );
}

/** O contrato omite o campo sem valor. */
function withoutNulls(row: Record<string, string | null>): Record<string, string> {
  return Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null)) as Record<string, string>;
}
