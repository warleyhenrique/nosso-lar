import type { components } from '@lar/contract/types';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { healthLock } from '../../auth/health-lock.js';
import { requestSchema, responseSchema } from '../../contract.js';
import type { Contract } from '../../contract.js';
import { transaction } from '../../db/pool.js';
import type { Db } from '../../db/pool.js';
import { uuidv7 } from '../../db/uuid.js';
import {
  canSeeEmergencyCard,
  canSeeHealth,
  healthId,
} from '../../permissions/health.js';
import type { HealthPerson } from '../../permissions/health.js';
import { applyChange } from '../../sync/apply.js';
import type { EntityChange } from '../../sync/apply.js';

interface Options {
  db: Db;
  now: () => Date;
  contract: Contract;
}

type Fields = EntityChange['fields'];
type Card = components['schemas']['EmergencyCard'];
type Professional = components['schemas']['HealthProfessional'];

const UUID = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const HISTORY = 200;
// Na saúde, o que o usuário não pode ver responde como o que não existe (docs/06-seguranca.md).
const STATUS = { invalid: 400, forbidden: 404, deleted: 409 } as const;

/** Rotas da saúde: ficha de emergência, perfil e profissionais. Gravam pela mesma função do envio. */
export async function healthRoutes(app: FastifyInstance, { db, now, contract }: Options) {
  const lock = healthLock(db, now);
  const notFound = (reply: FastifyReply) => reply.code(404).send({ error: 'not_found' });
  // Corpo fora do contrato é 400; o resto do que não bate (id, pessoa) responde como inexistente.
  const badBody = (request: FastifyRequest) => (request.validationError as { validationContext?: string } | undefined)?.validationContext === 'body';
  const badRequest = (reply: FastifyReply) => reply.code(400).send({ error: 'invalid_request' });
  const personParams = {
    type: 'object',
    required: ['person_id'],
    properties: { person_id: { type: 'string', pattern: UUID } },
  };
  const professionalParams = {
    type: 'object',
    required: ['id'],
    properties: { id: { type: 'string', pattern: UUID } },
  };

  const people = async (): Promise<HealthPerson[]> =>
    (await db.query<HealthPerson>('select id, guardian_user_ids from person where deleted_at is null')).rows;
  const personOf = async (id: string) => (await people()).find((person) => person.id === id.toLowerCase());

  const write = async (request: FastifyRequest, change: EntityChange) => {
    const me = (request.actor?.me ?? request.session!.me)!;
    const writer = { userId: me.user_id, role: me.role, deviceId: null };
    const result = await transaction(db, (client) => applyChange(client, writer, change, now()));
    if (result.status === 'accepted') app.notifier?.changed(null, result.audience);
    return result;
  };

  const readCard = async (personId: string): Promise<Card> => {
    const { rows } = await db.query<{
      id: string;
      blood_type: string | null;
      allergies: string | null;
      conditions: string | null;
      insurance_document_id: string | null;
      emergency_contacts: Card['emergency_contacts'];
      without_login: boolean;
      updated_at: Date;
      insurance_title: string | null;
      insurance_number: string | null;
      medications: NonNullable<Card['medications']>;
    }>(
      `select c.id, c.blood_type, c.allergies, c.conditions, c.insurance_document_id, c.emergency_contacts,
         c.without_login, c.medications, c.updated_at, d.title as insurance_title, d.number as insurance_number
       from emergency_card c left join document d on d.id = c.insurance_document_id and d.deleted_at is null
       where c.person_id = $1 and c.deleted_at is null`,
      [personId],
    );
    const row = rows[0];
    if (!row) return { person_id: personId, emergency_contacts: [], without_login: false };
    return {
      id: row.id,
      person_id: personId,
      ...(row.blood_type && { blood_type: row.blood_type as Card['blood_type'] }),
      ...(row.allergies && { allergies: row.allergies }),
      ...(row.conditions && { conditions: row.conditions }),
      ...(row.insurance_document_id && {
        insurance_document_id: row.insurance_document_id,
        insurance_name: row.insurance_title ?? 'Plano de saúde',
        ...(row.insurance_number && { insurance_number: row.insurance_number }),
      }),
      emergency_contacts: row.emergency_contacts,
      without_login: row.without_login,
      ...(row.medications.length && { medications: row.medications }),
      updated_at: row.updated_at.toISOString(),
    };
  };

  const readProfile = async (personId: string) => {
    const { rows } = await db.query<{ id: string; diet_restrictions: string | null }>(
      'select id, diet_restrictions from health_profile where person_id = $1 and deleted_at is null',
      [personId],
    );
    const row = rows[0];
    return {
      ...(row && { id: row.id }),
      person_id: personId,
      ...(row?.diet_restrictions && { diet_restrictions: row.diet_restrictions }),
    };
  };

  const readProfessional = async (id: string, request: FastifyRequest): Promise<Professional | null> => {
    const me = (request.actor?.me ?? request.session!.me)!;
    const { rows } = await db.query<{
      id: string;
      name: string;
      specialty: string | null;
      phone: string | null;
      location: string | null;
      person_ids: string[];
    }>(
      'select id, name, specialty, phone, location, person_ids from health_professional where id = $1 and deleted_at is null',
      [id],
    );
    const row = rows[0];
    if (!row) return null;
    const all = await people();
    const seen = row.person_ids.filter((personId) => {
      const person = all.find((candidate) => candidate.id === personId);
      return person && canSeeHealth(me, person);
    });
    if (!seen.length) return null;
    return {
      id: row.id,
      name: row.name,
      ...(row.specialty && { specialty: row.specialty }),
      ...(row.phone && { phone: row.phone }),
      ...(row.location && { location: row.location }),
      person_ids: seen,
    };
  };

  const guard = (kind: 'actor' | 'session') => [
    kind === 'actor' ? app.requireActor() : app.requireSession(),
    lock,
  ];

  // --- Quem aparece na tela de Saúde -----------------------------------------------------------
  app.get(
    '/health/people',
    { schema: { response: { 200: responseSchema(contract, '/health/people', 'get') } }, preHandler: guard('actor') },
    async (request) => {
      const { me } = request.actor!;
      if (!canSeeEmergencyCard(me)) return [];
      const owners = new Set(
        (
          await db.query<{ person_id: string }>(
            `select person_id from "user" where active and role in ('admin', 'member')`,
          )
        ).rows.map((row) => row.person_id),
      );
      return (await people()).map((person) => {
        const full = canSeeHealth(me, person);
        return {
          person_id: person.id,
          access: full ? ('full' as const) : ('card' as const),
          needs_guardian: !owners.has(person.id) && !person.guardian_user_ids.length,
        };
      });
    },
  );

  // --- Ficha de emergência ---------------------------------------------------------------------
  app.get<{ Params: { person_id: string } }>(
    '/people/:person_id/emergency-card',
    {
      schema: {
        params: personParams,
        response: { 200: responseSchema(contract, '/people/{person_id}/emergency-card', 'get') },
      },
      attachValidation: true,
      preHandler: guard('actor'),
    },
    async (request, reply) => {
      const { me } = request.actor!;
      if (request.validationError || !canSeeEmergencyCard(me) || !(await personOf(request.params.person_id))) {
        return notFound(reply);
      }
      return readCard(request.params.person_id.toLowerCase());
    },
  );

  app.patch<{ Params: { person_id: string }; Body: Fields }>(
    '/people/:person_id/emergency-card',
    {
      schema: {
        params: personParams,
        body: requestSchema(contract, '/people/{person_id}/emergency-card', 'patch'),
        response: { 200: responseSchema(contract, '/people/{person_id}/emergency-card', 'patch') },
      },
      attachValidation: true,
      preHandler: guard('session'),
    },
    async (request, reply) => {
      if (badBody(request)) return badRequest(reply);
      const me = request.session!.me;
      const person = request.validationError ? undefined : await personOf(request.params.person_id);
      if (!person || !canSeeHealth(me, person)) return notFound(reply);
      const personId = person.id;
      const body = request.body as Fields;
      if (body.person_id !== undefined && String(body.person_id).toLowerCase() !== personId) {
        return reply.code(400).send({ error: 'invalid' });
      }
      const result = await write(request, {
        entity: 'emergency_card',
        entityId: healthId('emergency_card', personId),
        op: 'upsert',
        fields: { ...body, person_id: personId },
      });
      if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
      return readCard(personId);
    },
  );

  // Quem abriu a ficha sem login (o dono e os responsáveis veem).
  app.get<{ Params: { person_id: string } }>(
    '/people/:person_id/emergency-card/openings',
    {
      schema: {
        params: personParams,
        response: { 200: responseSchema(contract, '/people/{person_id}/emergency-card/openings', 'get') },
      },
      attachValidation: true,
      preHandler: guard('actor'),
    },
    async (request, reply) => {
      const { me } = request.actor!;
      const person = request.validationError ? undefined : await personOf(request.params.person_id);
      if (!person || !canSeeHealth(me, person)) return notFound(reply);
      const { rows } = await db.query<{ user_id: string; device_name: string | null; at: Date }>(
        `select l.user_id, d.name as device_name, l.at from access_log l
         left join device d on d.id = l.device_id
         where l.kind = 'emergency_card' and l.owner_id = $1 order by l.at desc, l.id desc limit $2`,
        [person.id, HISTORY],
      );
      return rows.map((row) => ({
        user_id: row.user_id,
        ...(row.device_name && { device_name: row.device_name }),
        at: row.at.toISOString(),
      }));
    },
  );

  // As aberturas da ficha sem login que o celular fez, mesmo sem rede na hora (ADR 0044).
  app.post<{ Body: components['schemas']['EmergencyOpeningUpload'] }>(
    '/emergency-card/openings',
    {
      schema: {
        body: requestSchema(contract, '/emergency-card/openings', 'post'),
        response: { 200: responseSchema(contract, '/emergency-card/openings', 'post') },
      },
      preHandler: app.requireActor({ deviceOnly: true }),
    },
    async (request, reply) => {
      const { me, deviceId } = request.actor!;
      if (!canSeeEmergencyCard(me)) return reply.code(403).send({ error: 'forbidden' });
      const results: components['schemas']['AccessLogResult']['results'] = [];
      const known = new Set((await people()).map((person) => person.id));
      for (const entry of request.body.entries) {
        const told = new Date(entry.at);
        // O contrato aceita `urn:uuid:...` e segundo 60, que o banco não aceita.
        if (
          [entry.id, entry.person_id].some((value) => /^urn:/i.test(value)) ||
          !(told.getUTCFullYear() >= 2000) ||
          !known.has(entry.person_id.toLowerCase())
        ) {
          results.push({ id: entry.id, status: 'rejected' });
          continue;
        }
        const other = await db.query('select 1 from access_log where id = $1 and user_id <> $2', [entry.id, me.user_id]);
        if (other.rowCount) {
          results.push({ id: entry.id, status: 'rejected' });
          continue;
        }
        // Hora no futuro é relógio errado: vale a da casa.
        const at = told > now() ? now() : told;
        const person = entry.person_id.toLowerCase();
        await db.query(
          `insert into access_log (id, user_id, device_id, kind, item_id, owner_id, person_ids, version, action, at,
             received_at)
           values ($1, $2, $3, 'emergency_card', $4, $4, $5, null, 'opened', $6, $7) on conflict (id) do nothing`,
          [entry.id, me.user_id, deviceId, person, [person], at, now()],
        );
        results.push({ id: entry.id, status: 'accepted' });
      }
      return { results };
    },
  );

  // --- Perfil de saúde -------------------------------------------------------------------------
  app.get<{ Params: { person_id: string } }>(
    '/people/:person_id/health-profile',
    {
      schema: {
        params: personParams,
        response: { 200: responseSchema(contract, '/people/{person_id}/health-profile', 'get') },
      },
      attachValidation: true,
      preHandler: guard('actor'),
    },
    async (request, reply) => {
      const { me } = request.actor!;
      const person = request.validationError ? undefined : await personOf(request.params.person_id);
      if (!person || !canSeeHealth(me, person)) return notFound(reply);
      return readProfile(person.id);
    },
  );

  app.patch<{ Params: { person_id: string }; Body: Fields }>(
    '/people/:person_id/health-profile',
    {
      schema: {
        params: personParams,
        body: requestSchema(contract, '/people/{person_id}/health-profile', 'patch'),
        response: { 200: responseSchema(contract, '/people/{person_id}/health-profile', 'patch') },
      },
      attachValidation: true,
      preHandler: guard('session'),
    },
    async (request, reply) => {
      if (badBody(request)) return badRequest(reply);
      const me = request.session!.me;
      const person = request.validationError ? undefined : await personOf(request.params.person_id);
      if (!person || !canSeeHealth(me, person)) return notFound(reply);
      const body = request.body as Fields;
      if (body.person_id !== undefined && String(body.person_id).toLowerCase() !== person.id) {
        return reply.code(400).send({ error: 'invalid' });
      }
      const result = await write(request, {
        entity: 'health_profile',
        entityId: healthId('health_profile', person.id),
        op: 'upsert',
        fields: { ...body, person_id: person.id },
      });
      if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
      return readProfile(person.id);
    },
  );

  // --- Profissionais de saúde (ADR 0041) -------------------------------------------------------
  app.get<{ Querystring: { person_id?: string } }>(
    '/health-professionals',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { person_id: { type: 'string', pattern: UUID } },
        },
        response: { 200: responseSchema(contract, '/health-professionals', 'get') },
      },
      attachValidation: true,
      preHandler: guard('actor'),
    },
    async (request, reply) => {
      const { me } = request.actor!;
      if (request.validationError || !canSeeEmergencyCard(me)) return notFound(reply);
      const asked = request.query.person_id?.toLowerCase();
      if (asked) {
        const person = await personOf(asked);
        if (!person || !canSeeHealth(me, person)) return notFound(reply);
      }
      const { rows } = await db.query<{ id: string }>(
        `select id from health_professional where deleted_at is null
         ${asked ? 'and $1::uuid = any(person_ids)' : ''} order by lower(name), id`,
        asked ? [asked] : [],
      );
      const out: Professional[] = [];
      for (const { id } of rows) {
        const professional = await readProfessional(id, request);
        if (professional) out.push(professional);
      }
      return out;
    },
  );

  app.post<{ Body: Fields }>(
    '/health-professionals',
    {
      schema: {
        body: requestSchema(contract, '/health-professionals', 'post'),
      },
      preHandler: guard('session'),
    },
    async (request, reply) => {
      const id = uuidv7();
      const result = await write(request, { entity: 'health_professional', entityId: id, op: 'upsert', fields: request.body });
      if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
      return reply.code(201).send(await readProfessional(id, request));
    },
  );

  const known = async (request: FastifyRequest, id: string) => (await readProfessional(id, request)) !== null;

  app.patch<{ Params: { id: string }; Body: Fields }>(
    '/health-professionals/:id',
    {
      schema: {
        params: professionalParams,
        body: requestSchema(contract, '/health-professionals/{professional_id}', 'patch'),
        response: { 200: responseSchema(contract, '/health-professionals/{professional_id}', 'patch') },
      },
      attachValidation: true,
      preHandler: guard('session'),
    },
    async (request, reply) => {
      if (badBody(request)) return badRequest(reply);
      if (request.validationError || !(await known(request, request.params.id))) return notFound(reply);
      const result = await write(request, {
        entity: 'health_professional',
        entityId: request.params.id.toLowerCase(),
        op: 'upsert',
        fields: request.body,
      });
      if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
      return readProfessional(request.params.id.toLowerCase(), request);
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/health-professionals/:id',
    { schema: { params: professionalParams }, attachValidation: true, preHandler: guard('session') },
    async (request, reply) => {
      if (request.validationError || !(await known(request, request.params.id))) return notFound(reply);
      // Em uso por uma consulta ou exame de quem o usuário vê: não se apaga. Só olha as pessoas que ele vê
      // (o resto não é dele; o sync só as desliga).
      const me = request.session!.me;
      const all = await people();
      const seenIds = all.filter((person) => canSeeHealth(me, person)).map((person) => person.id);
      const used = await db.query<{ id: string }>(
        `select id from appointment where professional_id = $1 and deleted_at is null and person_id = any($2::uuid[])
         union select id from exam where requested_by_professional_id = $1 and deleted_at is null
           and person_id = any($2::uuid[])`,
        [request.params.id.toLowerCase(), seenIds],
      );
      if (used.rowCount) return reply.code(409).send({ error: 'in_use' });
      const result = await write(request, {
        entity: 'health_professional',
        entityId: request.params.id.toLowerCase(),
        op: 'delete',
        fields: {},
      });
      if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
      return reply.code(204).send();
    },
  );
}
