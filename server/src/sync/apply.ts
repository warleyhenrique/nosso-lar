import { isDeepStrictEqual } from 'node:util';
import type pg from 'pg';
import type { Me } from '../auth/session.js';
import { uuidv7 } from '../db/uuid.js';
import { textKey } from '../modules/lists/text.js';
import { occurrences } from '../modules/health/medication-schedule.js';
import { dueDate, inCalendarAge, VACCINATION_CALENDAR } from '../modules/health/vaccination-calendar.js';
import {
  ATTACHMENT_FIELDS,
  canDeleteDocumentType,
  canWriteDocuments,
  DOCUMENT_FIELDS,
  DOCUMENT_TYPE_FIELDS,
  KEEP_OFFLINE_FIELDS,
  OTHER_DOCUMENT_TYPE,
} from '../permissions/documents.js';
import { canWriteEvent, EVENT_FIELDS, EXCEPTION_FIELDS } from '../permissions/events.js';
import {
  APPOINTMENT_FIELDS,
  VACCINATION_FIELDS,
  canSeeHealth,
  EMERGENCY_CARD_FIELDS,
  EXAM_FIELDS,
  EXAM_STATUSES,
  HEALTH_EVENT_MINUTES,
  healthId,
  DOSE_FIELDS,
  FOLLOWUP_MINUTES,
  MEDICATION_FIELDS,
  HEALTH_PROFESSIONAL_FIELDS,
  HEALTH_PROFILE_FIELDS,
  isChildAge,
  MAX_EMERGENCY_CONTACTS,
} from '../permissions/health.js';
import type { HealthPerson } from '../permissions/health.js';
import { canWriteGroup, GROUP_FIELDS } from '../permissions/groups.js';
import {
  canDeleteItem,
  canWriteItem,
  canWriteList,
  FAVORITE_FIELDS,
  ITEM_FIELDS,
  LIST_FIELDS,
} from '../permissions/lists.js';
import type { ListKind } from '../permissions/lists.js';
import { canCreateOrEditPerson, canDeletePerson, canEditGuardians, PERSON_FIELDS } from '../permissions/people.js';
import type { PersonField } from '../permissions/people.js';
import { ACK_FIELDS, canSeeReminder, canWriteReminder, REMINDER_FIELDS } from '../permissions/reminders.js';
import type { Audienced } from '../permissions/reminders.js';
import { canWriteTags, FIXED_TAGS, TAG_FIELDS } from '../permissions/tags.js';
import {
  canManageTasks,
  canMarkTask,
  canSeeTask,
  canWriteCompletion,
  COMPLETION_FIELDS,
  TASK_FIELDS,
  TASK_SOURCE_FIELDS,
} from '../permissions/tasks.js';
import { USER_FIELDS } from '../permissions/users.js';
import { assigneeOf, childrenOf, homeDate, mineOf } from './tasks.js';

// Número qualquer, diferente do usado nas migrações.
const SYNC_LOCK = 727_002;

/**
 * Quem grava no registro de mudanças entra em fila até o fim da transação. Assim a ordem do
 * `seq` é a ordem em que as mudanças ficam visíveis, e um pull nunca pula uma.
 */
export async function lockSync(client: pg.PoolClient): Promise<void> {
  await client.query('select pg_advisory_xact_lock($1)', [SYNC_LOCK]);
}

export interface Writer {
  /** Nulo só no CLI, que age como admin. */
  userId: string | null;
  role: Me['role'];
  /** Nulo na web e no CLI. */
  deviceId: string | null;
  /** Preenchido pelo `applyChange`: os arquivos que a gravação deixou de usar. */
  released?: Set<string>;
}

/** A regra de repetição (docs/03-modelo-de-dados.md). */
export interface Recurrence {
  freq: 'daily' | 'weekly' | 'monthly' | 'yearly';
  interval: number;
  byweekday?: string[];
  until?: string | null;
  count?: number | null;
}

/** Contato de emergência: uma pessoa da família ou um nome e telefone digitados. */
export type EmergencyContact = { person_id: string } | { name: string; phone: string };

type Value = string | number | boolean | string[] | Recurrence | EmergencyContact[] | null;
type Values = Record<string, Value | undefined>;

/** O que se grava por sync ou pela web. Usuário não está aqui: só muda por rota própria. */
export type EntityName =
  | 'person'
  | 'group'
  | 'list'
  | 'list_item'
  | 'list_favorite'
  | 'tag'
  | 'task'
  | 'task_completion'
  | 'event'
  | 'event_exception'
  | 'reminder'
  | 'reminder_ack'
  | 'document_type'
  | 'document'
  | 'attachment'
  | 'keep_offline'
  | 'emergency_card'
  | 'health_profile'
  | 'health_professional'
  | 'appointment'
  | 'exam'
  | 'vaccination'
  | 'medication'
  | 'dose';

/**
 * Quem pode ver o que mudou, para o push. Uma lista são os adultos mais esses usuários criança;
 * `only`, só esses usuários.
 */
export type Audience = 'all' | 'adults' | string[] | { only: string[] };

export interface EntityChange {
  entity: EntityName;
  entityId: string;
  op: 'upsert' | 'delete';
  /** Já conferido contra o esquema `...Fields` da entidade no contrato. */
  fields: Values;
  baseVersions?: Record<string, unknown>;
}

export interface PersonChange {
  entityId: string;
  op: 'upsert' | 'delete';
  fields: Partial<Record<PersonField, Value>>;
  baseVersions?: Record<string, unknown>;
}

export type Rejection = 'invalid' | 'forbidden' | 'deleted';

export type ApplyResult =
  | {
      status: 'accepted';
      versions: Record<string, number>;
      /** Campos que alguém mudou depois da versão que o celular conhecia. Só para o log. */
      conflicts: { field: string; base: number; current: number }[];
      /** Blobs que ficaram sem uso: apagar do disco depois do commit (`discardFiles`). */
      removedBlobs: string[];
      audience: Audience;
    }
  | { status: 'rejected'; reason: Rejection };

const rejected = (reason: Rejection): ApplyResult => ({ status: 'rejected', reason });

interface Spec {
  /** Já entre aspas quando o nome é reservado. */
  table: string;
  fields: readonly string[];
  canWrite(writer: Writer, values: Values): boolean;
  canDelete(writer: Writer): boolean;
  /** Permissão que depende do que está no banco. `values` vem como o cliente mandou. */
  authorize?(client: pg.PoolClient, writer: Writer, entityId: string, change: Authorization): Promise<boolean>;
  /** Campos que não podem ser apagados com `null`. */
  required: readonly string[];
  /** Campos sem os quais não se cria. */
  creation: readonly string[];
  /** Campos que o cliente só pode mandar como `null`: o valor quem grava é a casa. */
  onlyNull?: readonly string[];
  /** Antes de limpar a linha apagada: o que ainda é preciso ler dela. */
  beforeErase?(client: pg.PoolClient, writer: Writer, entityId: string): Promise<void>;
  defaults(client: pg.PoolClient, values: Values, writer: Writer): Promise<void>;
  /**
   * Tira o que deixou de existir enquanto a mudança esperava, ou troca o que só a casa grava.
   * Devolve os campos ajustados.
   */
  prune(client: pg.PoolClient, values: Values, writer: Writer, now: Date, entityId: string): Promise<string[]>;
  /** Regras que dependem do banco. `false` recusa como `invalid`; `deleted`, como apagado. */
  check(
    client: pg.PoolClient,
    entityId: string,
    values: Values,
    now: Date,
    writer: Writer,
  ): Promise<boolean | 'deleted'>;
  /** Colunas calculadas, que não sincronizam. */
  derived?(values: Values): Record<string, string>;
  canBeDeleted(client: pg.PoolClient, entityId: string, now: Date): Promise<boolean>;
  /** O `set` que apaga o conteúdo de verdade e deixa só a marca (ADR 0028). */
  blank: string;
  afterDelete(client: pg.PoolClient, writer: Writer, entityId: string, now: Date): Promise<void>;
}

interface Authorization {
  op: 'upsert' | 'delete';
  exists: boolean;
  values: Values;
}

/** Todos os ids existem e batem com a condição. Sem repetidos, mesmo mudando maiúsculas. */
async function allMatch(client: pg.PoolClient, sql: string, ids: string[], ...rest: string[]) {
  if (new Set(ids.map((id) => id.toLowerCase())).size !== ids.length) return false;
  const { rowCount } = await client.query(sql, [ids, ...rest]);
  return rowCount === ids.length;
}


// ---------------------------------------------------------------------------------------------
// Saúde (F2.1): ficha de emergência, perfil e profissionais (docs/modulos/saude.md, ADR 0019/0044).

/** As pessoas vivas, com os responsáveis: a entrada de `canSeeHealth`. */
async function healthPeople(client: pg.PoolClient): Promise<HealthPerson[]> {
  const { rows } = await client.query<HealthPerson>(
    'select id, guardian_user_ids from person where deleted_at is null',
  );
  return rows;
}

/** Quem grava, como `canSeeHealth` pede. O CLI (sem usuário) age como admin e vê tudo. */
async function healthActor(client: pg.PoolClient, writer: Writer) {
  if (!writer.userId) return null;
  const { rows } = await client.query<{ person_id: string }>('select person_id from "user" where id = $1', [
    writer.userId,
  ]);
  return { role: writer.role, user_id: writer.userId, person_id: rows[0]?.person_id ?? '' };
}

/** Os ids de pessoa cuja saúde o escritor vê, entre `ids` (ou entre todas, sem `ids`). */
async function seenPeople(client: pg.PoolClient, writer: Writer, ids?: string[]): Promise<Set<string>> {
  const people = (await healthPeople(client)).filter((person) => !ids || ids.includes(person.id));
  const actor = await healthActor(client, writer);
  if (!actor) return new Set(people.map((person) => person.id));
  return new Set(people.filter((person) => canSeeHealth(actor, person)).map((person) => person.id));
}

/** De quem é a saúde do aviso de origem de uma tarefa. `null`: não existe ou quem grava não a vê. */
async function sourcePerson(client: pg.PoolClient, writer: Writer, kind: string, id: string): Promise<string | null> {
  if (writer.role === 'child' || (kind !== 'vaccination' && kind !== 'exam')) return null;
  const { rows } = await client.query<{ person_id: string }>(
    `select person_id from ${kind} where id = $1 and deleted_at is null`,
    [id],
  );
  const personId = rows[0]?.person_id;
  return personId && (await seenPeople(client, writer, [personId])).has(personId) ? personId : null;
}

/** Os usuários adultos que veem a saúde de alguma das pessoas: o dono e os responsáveis. */
async function healthAudience(client: pg.PoolClient, personIds: string[]): Promise<string[]> {
  if (!personIds.length) return [];
  const { rows } = await client.query<{ id: string }>(
    `select u.id from "user" u where u.active and u.role in ('admin', 'member')
       and (u.person_id = any($1::uuid[])
         or u.id in (select unnest(guardian_user_ids) from person where id = any($1::uuid[])))
     order by u.id`,
    [personIds],
  );
  return rows.map((row) => row.id);
}

async function storedPeople(client: pg.PoolClient, table: string, entityId: string): Promise<string[]> {
  const { rows } = await client.query<{ person_ids?: string[]; person_id?: string }>(
    `select ${table === 'health_professional' ? 'person_ids' : 'person_id'} from ${table} where id = $1`,
    [entityId],
  );
  const row = rows[0];
  if (!row) return [];
  return row.person_ids ?? (row.person_id ? [row.person_id] : []);
}

const LIMIT_CONTACT_TEXT = 120;
const LIMIT_PHONE = 40;

/** Os contatos como a casa guarda: até 5, cada um com uma pessoa viva ou com nome e telefone. */
async function validContacts(client: pg.PoolClient, contacts: EmergencyContact[], selfId: string): Promise<boolean> {
  if (contacts.length > MAX_EMERGENCY_CONTACTS) return false;
  const people: string[] = [];
  for (const contact of contacts) {
    if ('person_id' in contact) {
      if (contact.person_id.toLowerCase() === selfId.toLowerCase()) return false;
      people.push(contact.person_id);
    } else if (
      !contact.name.trim() ||
      contact.name.length > LIMIT_CONTACT_TEXT ||
      !contact.phone.trim() ||
      contact.phone.length > LIMIT_PHONE
    ) {
      return false;
    }
  }
  if (!people.length) return true;
  return allMatch(client, 'select 1 from person where id = any($1::uuid[]) and deleted_at is null', people);
}

/** A ficha e o perfil de uma pessoa: o `id` é o da pessoa, a pessoa existe e não muda. */
async function checkHealthRow(
  client: pg.PoolClient,
  kind: 'emergency_card' | 'health_profile',
  entityId: string,
  values: Values,
): Promise<{ personId: string } | null> {
  const stored = (await storedPeople(client, kind, entityId))[0];
  const sent = typeof values.person_id === 'string' ? values.person_id.toLowerCase() : undefined;
  const personId = stored ?? sent;
  if (!personId) return null;
  if (sent && stored && sent !== stored) return null;
  if (healthId(kind, personId) !== entityId.toLowerCase()) return null;
  const alive = await client.query('select 1 from person where id = $1 and deleted_at is null', [personId]);
  return alive.rowCount ? { personId } : null;
}

/** O responsável mudou: cada celular refaz o que vê da saúde da pessoa (`grant`, docs/05-sync.md). */
async function grantHealth(client: pg.PoolClient, writer: Writer, personId: string, now: Date): Promise<void> {
  const profile = await client.query<{ id: string }>(
    'select id from health_profile where person_id = $1 and deleted_at is null',
    [personId],
  );
  for (const { id } of profile.rows) await record(client, writer, 'health_profile', id, 'grant', [], now);
  const professionals = await client.query<{ id: string }>(
    'select id from health_professional where $1::uuid = any(person_ids) and deleted_at is null order by id',
    [personId],
  );
  for (const { id } of professionals.rows) await record(client, writer, 'health_professional', id, 'grant', [], now);
  await grantVisits(client, writer, personId, now);
}

/** Consultas, exames, os anexos deles e os eventos de saúde da pessoa: cada celular refaz o que vê. */
async function grantVisits(client: pg.PoolClient, writer: Writer, personId: string, now: Date): Promise<void> {
  const { rows } = await client.query<{
    entity: 'appointment' | 'exam' | 'vaccination' | 'event' | 'attachment' | 'task';
    id: string;
  }>(
    `select 'appointment' as entity, id from appointment where person_id = $1 and deleted_at is null
     union all select 'task', id from task where health_person_id = $1 and deleted_at is null
     union all select 'exam', id from exam where person_id = $1 and deleted_at is null
     union all select 'vaccination', id from vaccination where person_id = $1 and deleted_at is null
     union all select 'event', id from event where health_person_id = $1 and deleted_at is null
     union all select 'attachment', a.id from attachment a
       where a.deleted_at is null and ((a.owner_kind = 'appointment' and a.owner_id in
         (select id from appointment where person_id = $1))
         or (a.owner_kind = 'exam' and a.owner_id in (select id from exam where person_id = $1))
         or (a.owner_kind = 'vaccination' and a.owner_id in (select id from vaccination where person_id = $1)))
     order by 1, 2`,
    [personId],
  );
  for (const { entity, id } of rows) await record(client, writer, entity, id, 'grant', [], now);
  await grantMedications(client, writer, personId, now);
}

/** Remédios, doses, lembretes e marcas, da pessoa ou de todas. O remédio vai antes. */
async function grantMedications(
  client: pg.PoolClient,
  writer: Pick<Writer, 'userId' | 'deviceId'>,
  personId: string | null,
  now: Date,
): Promise<void> {
  const { rows } = await client.query<{ entity: 'medication' | 'dose' | 'reminder'; id: string }>(
    `with m as (select id from medication where deleted_at is null and ($1::uuid is null or person_id = $1))
     select entity, id from (
       select 1 as rank, 'medication' as entity, id from m
       union all select 2, 'dose', id from dose where deleted_at is null and medication_id in (select id from m)
       union all select 3, 'reminder', id from reminder
         where deleted_at is null and origin = 'medication' and linked_id in (select id from m)) all_of
     order by rank, id`,
    [personId],
  );
  for (const { entity, id } of rows) {
    await record(client, writer, entity, id, 'grant', [], now);
    if (entity === 'reminder') await grantAcks(client, writer, id, now);
  }
}

/** A pessoa foi apagada: some a ficha, o perfil e a ligação dos profissionais, e saiu dos contatos. */
async function forgetHealth(client: pg.PoolClient, writer: Writer, personId: string, now: Date): Promise<void> {
  const own = await client.query<{ id: string; kind: 'emergency_card' | 'health_profile' }>(
    `select id, 'emergency_card' as kind from emergency_card where person_id = $1 and deleted_at is null
     union all select id, 'health_profile' from health_profile where person_id = $1 and deleted_at is null`,
    [personId],
  );
  for (const { id, kind } of own.rows) await erase(client, writer, kind, id, now);
  const visits = await client.query<{ id: string; kind: 'appointment' | 'exam' }>(
    `select id, 'exam' as kind from exam where person_id = $1 and deleted_at is null
     union all select id, 'appointment' from appointment where person_id = $1 and deleted_at is null order by 2, 1`,
    [personId],
  );
  for (const { id, kind } of visits.rows) await erase(client, writer, kind, id, now);
  const doses = await client.query<{ id: string }>(
    'select id from vaccination where person_id = $1 and deleted_at is null order by id',
    [personId],
  );
  for (const { id } of doses.rows) await erase(client, writer, 'vaccination', id, now);
  const medications = await client.query<{ id: string }>(
    'select id from medication where person_id = $1 and deleted_at is null order by id',
    [personId],
  );
  for (const { id } of medications.rows) await erase(client, writer, 'medication', id, now);
  // A tarefa criada de um aviso fica; perde o link com o que sumiu.
  const linked = await client.query<{ id: string }>(
    'select id from task where health_person_id = $1 and deleted_at is null order by id',
    [personId],
  );
  for (const { id } of linked.rows) {
    const seq = await record(client, writer, 'task', id, 'upsert', ['source_kind', 'source_id'], now);
    await client.query(
      `update task set source_kind = null, source_id = null, health_person_id = null,
         versions = versions || jsonb_build_object('source_kind', $2::bigint, 'source_id', $2::bigint), updated_at = $3
       where id = $1`,
      [id, seq, now],
    );
  }
  const professionals = await client.query<{ id: string; alone: boolean }>(
    `select id, cardinality(person_ids) = 1 as alone from health_professional
     where $1::uuid = any(person_ids) and deleted_at is null order by id`,
    [personId],
  );
  for (const { id, alone } of professionals.rows) {
    if (alone) await erase(client, writer, 'health_professional', id, now);
    else await removeFrom(client, writer, 'health_professional', 'person_ids', id, personId, now);
  }
  const cards = await client.query<{ id: string }>(
    `select id from emergency_card where deleted_at is null
     and emergency_contacts @> jsonb_build_array(jsonb_build_object('person_id', $1::text)) order by id`,
    [personId],
  );
  for (const { id } of cards.rows) {
    const seq = await record(client, writer, 'emergency_card', id, 'upsert', ['emergency_contacts'], now);
    await client.query(
      `update emergency_card set emergency_contacts = (
         select coalesce(jsonb_agg(c), '[]'::jsonb) from jsonb_array_elements(emergency_contacts) c
         where c->>'person_id' is distinct from $2),
         versions = versions || jsonb_build_object('emergency_contacts', $3::bigint), updated_at = $4
       where id = $1`,
      [id, personId, seq, now],
    );
  }
}

/**
 * A ficha sem login é só de criança sem usuário adulto. Mudou a data de nascimento, ou a pessoa ganhou
 * acesso: se deixou de valer, a opção desliga e a cópia do celular some no próximo sync.
 */
export async function dropWithoutLogin(
  client: pg.PoolClient,
  writer: Pick<Writer, 'userId' | 'deviceId'>,
  personId: string,
  now: Date,
): Promise<void> {
  const { rows } = await client.query<{ id: string; birth_date: string | null; adult: boolean }>(
    `select c.id, p.birth_date::text as birth_date,
       exists (select 1 from "user" u where u.person_id = p.id and u.role in ('admin', 'member')) as adult
     from emergency_card c join person p on p.id = c.person_id
     where c.person_id = $1 and c.deleted_at is null and c.without_login`,
    [personId],
  );
  const row = rows[0];
  if (!row || (!row.adult && isChildAge(row.birth_date, now))) return;
  const seq = await record(client, writer, 'emergency_card', row.id, 'upsert', ['without_login'], now);
  await client.query(
    `update emergency_card set without_login = false,
       versions = versions || jsonb_build_object('without_login', $2::bigint), updated_at = $3 where id = $1`,
    [row.id, seq, now],
  );
}

/** Quem vira adulto ou criança muda o que vê da saúde: cada cadastro volta a ser decidido (`grant`). */
export async function grantAllHealth(client: pg.PoolClient, now: Date): Promise<void> {
  await lockSync(client);
  const none = { userId: null, deviceId: null };
  const { rows } = await client.query<{
    entity:
      | 'emergency_card'
      | 'health_profile'
      | 'health_professional'
      | 'appointment'
      | 'exam'
      | 'vaccination'
      | 'event'
      | 'task';
    id: string;
  }>(
    `select 'emergency_card' as entity, id from emergency_card where deleted_at is null
     union all select 'health_profile', id from health_profile where deleted_at is null
     union all select 'health_professional', id from health_professional where deleted_at is null
     union all select 'appointment', id from appointment where deleted_at is null
     union all select 'exam', id from exam where deleted_at is null
     union all select 'vaccination', id from vaccination where deleted_at is null
     union all select 'event', id from event where health_person_id is not null and deleted_at is null
     union all select 'task', id from task where health_person_id is not null and deleted_at is null`,
  );
  for (const { entity, id } of rows) await record(client, none, entity, id, 'grant', [], now);
  const files = await client.query<{ id: string }>(
    `select id from attachment where deleted_at is null and owner_kind in ('appointment', 'exam', 'vaccination') order by id`,
  );
  for (const { id } of files.rows) await record(client, none, 'attachment', id, 'grant', [], now);
  await syncAllMedications(client, { ...none, role: 'admin' } as Writer, now);
  await grantMedications(client, none, null, now);
}

/** O documento do plano foi apagado: a ficha deixa de apontar para ele. */
async function forgetInsurance(client: pg.PoolClient, writer: Writer, documentId: string, now: Date): Promise<void> {
  const { rows } = await client.query<{ id: string }>(
    'select id from emergency_card where insurance_document_id = $1 and deleted_at is null order by id',
    [documentId],
  );
  for (const { id } of rows) {
    const seq = await record(client, writer, 'emergency_card', id, 'upsert', ['insurance_document_id'], now);
    await client.query(
      `update emergency_card set insurance_document_id = null,
         versions = versions || jsonb_build_object('insurance_document_id', $2::bigint), updated_at = $3
       where id = $1`,
      [id, seq, now],
    );
  }
}

/** Quem escreve a ficha e o perfil: vê a saúde da pessoa (a da linha, ou a enviada ao criar). */
async function authorizeHealthRow(
  client: pg.PoolClient,
  writer: Writer,
  kind: 'emergency_card' | 'health_profile',
  entityId: string,
  change: Authorization,
): Promise<boolean> {
  const stored = (await storedPeople(client, kind, entityId))[0];
  const sent = change.values.person_id;
  const personId = stored ?? (typeof sent === 'string' ? sent.toLowerCase() : undefined);
  if (!personId) return true; // sem pessoa, o `check` recusa
  return (await seenPeople(client, writer, [personId])).has(personId);
}

const HEALTH_TEXT = { allergies: 2000, conditions: 2000, diet_restrictions: 2000 } as const;
const textsFit = (values: Values) =>
  Object.entries(HEALTH_TEXT).every(([field, max]) => {
    const value = values[field];
    return value === undefined || value === null || (typeof value === 'string' && value.length <= max);
  });

const LIMIT_REASON = 200;
const LIMIT_NOTES = 4000;
const LIMIT_EXAM_NAME = 120;

/** A pessoa de uma consulta ou exame: fixa depois de criada, e viva. */
async function checkVisitPerson(
  client: pg.PoolClient,
  table: 'appointment' | 'exam' | 'vaccination' | 'medication',
  entityId: string,
  values: Values,
): Promise<string | null> {
  const stored = (await storedPeople(client, table, entityId))[0];
  const sent = typeof values.person_id === 'string' ? values.person_id.toLowerCase() : undefined;
  const personId = stored ?? sent;
  if (!personId || (stored && sent && stored !== sent)) return null;
  const alive = await client.query('select 1 from person where id = $1 and deleted_at is null', [personId]);
  return alive.rowCount ? personId : null;
}

/** O profissional existe, está vivo e é da pessoa (ADR 0041). */
async function professionalOf(client: pg.PoolClient, professionalId: unknown, personId: string): Promise<boolean> {
  if (professionalId === undefined || professionalId === null) return true;
  const { rowCount } = await client.query(
    'select 1 from health_professional where id = $1 and deleted_at is null and $2::uuid = any(person_ids)',
    [professionalId, personId],
  );
  return rowCount === 1;
}

async function authorizeVisit(
  client: pg.PoolClient,
  writer: Writer,
  table: 'appointment' | 'exam' | 'vaccination' | 'medication',
  entityId: string,
  change: Authorization,
): Promise<boolean> {
  const stored = (await storedPeople(client, table, entityId))[0];
  const sent = change.values.person_id;
  const personId = stored ?? (typeof sent === 'string' ? sent.toLowerCase() : undefined);
  if (!personId) return true; // sem pessoa, o `check` recusa
  return (await seenPeople(client, writer, [personId])).has(personId);
}

/** Apaga o evento derivado e solta o vínculo; os lembretes dele vão junto. */
async function dropHealthEvent(
  client: pg.PoolClient,
  writer: Writer,
  table: 'appointment' | 'exam' | 'vaccination',
  id: string,
  eventId: string,
  now: Date,
): Promise<void> {
  await erase(client, writer, 'event', eventId, now);
  await client.query(`update ${table} set event_id = null where id = $1`, [id]);
}

const HEALTH_TAG_ID = '019c0000-0000-7000-8000-00000000e002';

/**
 * O evento da agenda de uma consulta ou exame agendado (docs/modulos/saude.md). É da casa: o
 * cliente não o grava. O título nunca leva o motivo nem as anotações. Chamar depois de gravar a
 * consulta ou o exame, e quando o profissional muda de nome ou de local.
 */
async function syncHealthEvent(
  client: pg.PoolClient,
  writer: Writer,
  kind: 'appointment' | 'exam',
  id: string,
  now: Date,
): Promise<void> {
  const { rows } = await client.query<{
    person_id: string;
    at: Date | null;
    event_id: string | null;
    label: string | null;
    place: string | null;
    active: boolean;
  }>(
    kind === 'appointment'
      ? `select a.person_id, a.starts_at as at, a.event_id, p.name as label, p.location as place, true as active
         from appointment a left join health_professional p on p.id = a.professional_id where a.id = $1`
      : `select e.person_id, e.scheduled_at as at, e.event_id, e.name as label, e.lab as place,
           e.status = 'scheduled' as active from exam e where e.id = $1`,
    [id],
  );
  const row = rows[0];
  if (!row) return;
  // A consulta só ganha evento se ainda é futura; o que já tem evento o mantém, mesmo no passado.
  const wanted = Boolean(row.at) && row.active && (kind === 'exam' || Boolean(row.event_id) || row.at! > now);
  if (!wanted) {
    if (row.event_id) await dropHealthEvent(client, writer, kind, id, row.event_id, now);
    return;
  }
  const start = row.at!;
  const end = new Date(start.getTime() + HEALTH_EVENT_MINUTES * 60_000);
  const title = kind === 'appointment' ? (row.label ? `Consulta · ${row.label}` : 'Consulta') : `Exame · ${row.label}`;
  if (!row.event_id) {
    const eventId = uuidv7();
    const columns = [
      'title', 'all_day', 'starts_at', 'ends_at', 'timezone', 'location', 'participant_ids', 'group_ids',
      'tag_ids', 'health_person_id', 'source_kind', 'source_id',
    ];
    const seq = await record(client, writer, 'event', eventId, 'upsert', columns, now);
    await client.query(
      `insert into event (id, versions, created_at, updated_at, title, all_day, starts_at, ends_at, timezone,
         location, participant_ids, group_ids, tag_ids, health_person_id, source_kind, source_id)
       values ($1, $2::jsonb, $3, $3, $4, false, $5, $6, $7, $8, $9, '{}', $10, $11, $12, $13)`,
      [
        eventId,
        JSON.stringify(Object.fromEntries(columns.map((column) => [column, seq]))),
        now,
        title,
        start,
        end,
        HOME_TIMEZONE,
        row.place,
        [row.person_id],
        [HEALTH_TAG_ID],
        row.person_id,
        kind,
        id,
      ],
    );
    await client.query(`update ${kind} set event_id = $2 where id = $1`, [id, eventId]);
    return;
  }
  const current = await client.query<{ title: string; starts_at: Date; ends_at: Date; location: string | null }>(
    'select title, starts_at, ends_at, location from event where id = $1',
    [row.event_id],
  );
  const event = current.rows[0]!;
  const next: Record<string, unknown> = { title, starts_at: start, ends_at: end, location: row.place };
  const changed = Object.keys(next).filter((field) => {
    const before = event[field as keyof typeof event];
    const after = next[field];
    return before instanceof Date ? before.getTime() !== (after as Date).getTime() : before !== after;
  });
  if (!changed.length) return;
  const seq = await record(client, writer, 'event', row.event_id, 'upsert', changed, now);
  const sets = changed.map((field, i) => `${field} = $${i + 4}`).join(', ');
  await client.query(
    `update event set ${sets}, versions = versions || $2::jsonb, updated_at = $3 where id = $1`,
    [row.event_id, JSON.stringify(Object.fromEntries(changed.map((field) => [field, seq]))), now,
      ...changed.map((field) => next[field])],
  );
}

const visitSpecs: Pick<Record<EntityName, Spec>, 'appointment' | 'exam'> = {
  appointment: {
    table: 'appointment',
    fields: APPOINTMENT_FIELDS,
    canWrite: (writer) => writer.role !== 'child',
    canDelete: (writer) => writer.role !== 'child',
    authorize: (client, writer, entityId, change) => authorizeVisit(client, writer, 'appointment', entityId, change),
    required: ['person_id', 'starts_at'],
    creation: ['person_id', 'starts_at'],
    defaults: async () => {},
    prune: async (client, values) => {
      // A consulta de origem que sumiu enquanto a mudança esperava: o vínculo cai.
      if (typeof values.follow_up_of_id !== 'string') return [];
      const gone = await client.query('select 1 from appointment where id = $1 and deleted_at is not null', [
        values.follow_up_of_id,
      ]);
      if (!gone.rowCount) return [];
      values.follow_up_of_id = null;
      return ['follow_up_of_id'];
    },
    check: async (client, entityId, values) => {
      const personId = await checkVisitPerson(client, 'appointment', entityId, values);
      if (!personId) return false;
      for (const [field, max] of [['reason', LIMIT_REASON], ['notes', LIMIT_NOTES]] as const) {
        const value = values[field];
        if (typeof value === 'string' && value.length > max) return false;
      }
      if (!(await professionalOf(client, values.professional_id, personId))) return false;
      if (typeof values.follow_up_of_id === 'string') {
        if (values.follow_up_of_id.toLowerCase() === entityId.toLowerCase()) return false;
        const origin = await client.query(
          'select 1 from appointment where id = $1 and deleted_at is null and person_id = $2',
          [values.follow_up_of_id, personId],
        );
        if (!origin.rowCount) return false;
      }
      return true;
    },
    canBeDeleted: async () => true,
    // O evento fica ligado na marca: `afterDelete` o lê.
    blank: `person_id = null, professional_id = null, starts_at = null, reason = null, notes = null,
      follow_up_of_id = null`,
    afterDelete: async (client, writer, entityId, now) => {
      const { rows } = await client.query<{ event_id: string | null }>('select event_id from appointment where id = $1', [
        entityId,
      ]);
      if (rows[0]?.event_id) await dropHealthEvent(client, writer, 'appointment', entityId, rows[0].event_id, now);
      const files = await client.query<{ id: string }>(
        `select id from attachment where owner_id = $1 and deleted_at is null order by id`,
        [entityId],
      );
      for (const { id } of files.rows) await erase(client, writer, 'attachment', id, now);
      const exams = await client.query<{ id: string }>(
        'select id from exam where appointment_id = $1 and deleted_at is null order by id',
        [entityId],
      );
      for (const { id } of exams.rows) await unlink(client, writer, 'exam', 'appointment_id', id, now);
      const next = await client.query<{ id: string }>(
        'select id from appointment where follow_up_of_id = $1 and deleted_at is null order by id',
        [entityId],
      );
      for (const { id } of next.rows) await unlink(client, writer, 'appointment', 'follow_up_of_id', id, now);
    },
  },
  exam: {
    table: 'exam',
    fields: EXAM_FIELDS,
    canWrite: (writer) => writer.role !== 'child',
    canDelete: (writer) => writer.role !== 'child',
    authorize: (client, writer, entityId, change) => authorizeVisit(client, writer, 'exam', entityId, change),
    required: ['person_id', 'name', 'status'],
    creation: ['person_id', 'name', 'status'],
    defaults: async (_client, values) => {
      values.requested_on ??= homeDate(new Date());
    },
    prune: async (client, values) => {
      if (typeof values.appointment_id !== 'string') return [];
      const gone = await client.query('select 1 from appointment where id = $1 and deleted_at is not null', [
        values.appointment_id,
      ]);
      if (!gone.rowCount) return [];
      values.appointment_id = null;
      return ['appointment_id'];
    },
    check: async (client, entityId, values) => {
      const personId = await checkVisitPerson(client, 'exam', entityId, values);
      if (!personId) return false;
      const name = values.name;
      if (typeof name === 'string' && (!name.trim() || name.length > LIMIT_EXAM_NAME)) return false;
      if (typeof values.lab === 'string' && values.lab.length > LIMIT_EXAM_NAME) return false;
      if (values.status !== undefined && !(EXAM_STATUSES as readonly unknown[]).includes(values.status)) return false;
      const { rows } = await client.query<{ status: string; scheduled_at: Date | null }>(
        'select status, scheduled_at from exam where id = $1',
        [entityId],
      );
      const status = values.status ?? rows[0]?.status;
      const at = values.scheduled_at === undefined ? rows[0]?.scheduled_at : values.scheduled_at;
      if (status === 'scheduled' && !at) return false;
      if (!(await professionalOf(client, values.requested_by_professional_id, personId))) return false;
      if (typeof values.appointment_id === 'string') {
        const origin = await client.query(
          'select 1 from appointment where id = $1 and deleted_at is null and person_id = $2',
          [values.appointment_id, personId],
        );
        if (!origin.rowCount) return false;
      }
      return true;
    },
    canBeDeleted: async () => true,
    blank: `person_id = null, name = null, status = null, requested_by_professional_id = null,
      appointment_id = null, scheduled_at = null, requested_on = null, lab = null`,
    afterDelete: async (client, writer, entityId, now) => {
      const { rows } = await client.query<{ event_id: string | null }>('select event_id from exam where id = $1', [
        entityId,
      ]);
      if (rows[0]?.event_id) await dropHealthEvent(client, writer, 'exam', entityId, rows[0].event_id, now);
      const files = await client.query<{ id: string }>(
        `select id from attachment where owner_id = $1 and deleted_at is null order by id`,
        [entityId],
      );
      for (const { id } of files.rows) await erase(client, writer, 'attachment', id, now);
    },
  },
};

/** Tira o vínculo de uma coluna, registrando a mudança para chegar aos celulares. */
async function unlink(
  client: pg.PoolClient,
  writer: Writer,
  entity: 'appointment' | 'exam',
  column: 'appointment_id' | 'follow_up_of_id',
  rowId: string,
  now: Date,
): Promise<void> {
  const seq = await record(client, writer, entity, rowId, 'upsert', [column], now);
  await client.query(
    `update ${entity} set ${column} = null,
       versions = versions || jsonb_build_object('${column}', $2::bigint), updated_at = $3 where id = $1`,
    [rowId, seq, now],
  );
}

// ---------------------------------------------------------------------------------------------
// Vacinas (F2.3, ADR 0042). A casa cria as doses esperadas, o evento da próxima e o aviso de cada
// dose pendente; o cliente só registra a aplicação e as doses avulsas.

const LIMIT_VACCINE = 80;
const LIMIT_DOSE_LABEL = 40;
const LIMIT_PLACE = 120;
const LIMIT_LOT = 60;

interface DoseRow {
  id: string;
  vaccine: string;
  dose_label: string | null;
  calendar_key: string | null;
  applied_on: string | null;
  due_on: string | null;
  next_due_on: string | null;
  event_id: string | null;
}

async function dosesOf(client: pg.PoolClient, personId: string): Promise<DoseRow[]> {
  const { rows } = await client.query<DoseRow>(
    `select id, vaccine, dose_label, calendar_key, applied_on::text as applied_on, due_on::text as due_on,
       next_due_on::text as next_due_on, event_id
     from vaccination where person_id = $1 and deleted_at is null order by coalesce(due_on, applied_on), id`,
    [personId],
  );
  return rows;
}

/**
 * A data que a dose ainda espera: a esperada, sem aplicação; ou a próxima de uma avulsa, enquanto não
 * há outra aplicação mais nova da mesma vacina (a gripe de todo ano não fica atrasada para sempre).
 */
function pendingDate(dose: DoseRow, all: DoseRow[]): string | null {
  if (dose.calendar_key) return dose.applied_on ? null : dose.due_on;
  if (!dose.next_due_on) return null;
  const vaccine = dose.vaccine.toLowerCase();
  const newer = all.some(
    (other) => other.vaccine.toLowerCase() === vaccine && other.applied_on && other.applied_on > dose.applied_on!,
  );
  return newer ? null : dose.next_due_on;
}

type HouseEntity = 'vaccination' | 'event' | 'reminder' | 'dose' | 'emergency_card';

/** Grava o que é da casa, registrando para chegar aos celulares. Sem `created_by`. */
async function houseInsert(
  client: pg.PoolClient,
  writer: Writer,
  entity: HouseEntity,
  id: string,
  values: Record<string, unknown>,
  now: Date,
): Promise<void> {
  const columns = Object.keys(values);
  const seq = await record(client, writer, entity, id, 'upsert', columns, now);
  const versions = JSON.stringify(Object.fromEntries(columns.map((column) => [column, seq])));
  await client.query(
    `insert into ${entity} (id, versions, created_at, updated_at, ${columns.join(', ')})
     values ($1, $2::jsonb, $3, $3, ${columns.map((_, i) => `$${i + 4}`).join(', ')})`,
    [id, versions, now, ...Object.values(values)],
  );
}

async function houseUpdate(
  client: pg.PoolClient,
  writer: Writer,
  entity: HouseEntity,
  id: string,
  values: Record<string, unknown>,
  now: Date,
): Promise<void> {
  const columns = Object.keys(values);
  const seq = await record(client, writer, entity, id, 'upsert', columns, now);
  const versions = JSON.stringify(Object.fromEntries(columns.map((column) => [column, seq])));
  const sets = columns.map((column, i) => `${column} = $${i + 4}`).join(', ');
  await client.query(
    `update ${entity} set ${sets}, versions = versions || $2::jsonb, updated_at = $3 where id = $1`,
    [id, versions, now, ...Object.values(values)],
  );
}

/** O evento de dia todo da próxima dose de uma vacina. */
async function syncVaccineEvent(
  client: pg.PoolClient,
  writer: Writer,
  personId: string,
  dose: DoseRow,
  date: string,
  now: Date,
): Promise<void> {
  const next = { title: `Vacina · ${dose.vaccine}`, start_date: date, end_date: date };
  if (!dose.event_id) {
    const eventId = uuidv7();
    await houseInsert(
      client,
      writer,
      'event',
      eventId,
      {
        ...next,
        all_day: true,
        timezone: HOME_TIMEZONE,
        participant_ids: [personId],
        group_ids: [],
        tag_ids: [HEALTH_TAG_ID],
        health_person_id: personId,
        source_kind: 'vaccination',
        source_id: dose.id,
      },
      now,
    );
    await client.query('update vaccination set event_id = $2 where id = $1', [dose.id, eventId]);
    return;
  }
  const { rows } = await client.query<typeof next>(
    'select title, start_date::text as start_date, end_date::text as end_date from event where id = $1',
    [dose.event_id],
  );
  const changed = Object.entries(next).filter(([field, value]) => rows[0]![field as keyof typeof next] !== value);
  if (changed.length) await houseUpdate(client, writer, 'event', dose.event_id, Object.fromEntries(changed), now);
}

/**
 * Um aviso por dose pendente, para o dono ou os responsáveis. Quem foi tirado do aviso continua de
 * fora, até os responsáveis mudarem (`moved`). Data já passada não ganha aviso novo.
 */
async function syncVaccineReminder(
  client: pg.PoolClient,
  writer: Writer,
  personId: string,
  doseId: string,
  date: string | null,
  allowed: string[],
  moved: boolean,
  now: Date,
): Promise<void> {
  const { rows } = await client.query<{ id: string; recipient_user_ids: string[] }>(
    `select id, recipient_user_ids from reminder where linked_id = $1 and origin = 'expiry' and deleted_at is null`,
    [doseId],
  );
  const current = rows[0];
  if (!date || !allowed.length) {
    if (current) await erase(client, writer, 'reminder', current.id, now);
    return;
  }
  if (!current) {
    if (date < homeDate(now)) return;
    await houseInsert(
      client,
      writer,
      'reminder',
      uuidv7(),
      {
        origin: 'expiry',
        linked_kind: 'vaccination',
        linked_id: doseId,
        subject_person_id: personId,
        recipient_user_ids: allowed,
        timezone: HOME_TIMEZONE,
        active: true,
      },
      now,
    );
    return;
  }
  // Quem deixou de poder sai; quem tinha sido tirado só volta se os responsáveis mudarem.
  const kept = current.recipient_user_ids.filter((id) => allowed.includes(id));
  const next = moved || !kept.length ? allowed : kept;
  if ([...next].sort().join() === [...current.recipient_user_ids].sort().join()) return;
  await houseUpdate(client, writer, 'reminder', current.id, { recipient_user_ids: next }, now);
  await grantAcks(client, writer, current.id, now);
}

/** Acerta o evento de cada vacina e o aviso de cada dose da pessoa. Idempotente. */
async function syncVaccineSchedule(
  client: pg.PoolClient,
  writer: Writer,
  personId: string,
  now: Date,
  moved = false,
): Promise<void> {
  const doses = await dosesOf(client, personId);
  const today = homeDate(now);
  const allowed = await expiryRecipients(client, { ...writer, userId: null }, [personId]);
  const vaccines = new Map<string, DoseRow[]>();
  for (const dose of doses) {
    const key = dose.vaccine.toLowerCase();
    vaccines.set(key, [...(vaccines.get(key) ?? []), dose]);
  }
  for (const group of vaccines.values()) {
    const pending = group
      .flatMap((dose) => {
        const date = pendingDate(dose, doses);
        return date ? [{ dose, date }] : [];
      })
      .sort((a, b) => a.date.localeCompare(b.date));
    // A dose que passou da data mantém o evento dela (e os lembretes) até ser registrada; fora isso,
    // vale a próxima de hoje em diante.
    const overdue = pending.find((one) => one.dose.event_id && one.date < today);
    const target = overdue ?? pending.find((one) => one.date >= today);
    for (const dose of group) {
      if (dose.event_id && dose.id !== target?.dose.id) {
        await dropHealthEvent(client, writer, 'vaccination', dose.id, dose.event_id, now);
      }
    }
    if (target) await syncVaccineEvent(client, writer, personId, target.dose, target.date, now);
  }
  for (const dose of doses) {
    const date = pendingDate(dose, doses);
    await syncVaccineReminder(client, writer, personId, dose.id, date, allowed, moved, now);
  }
}

/** As doses esperadas da pessoa seguem o nascimento e o calendário; as aplicadas nunca mudam. */
async function reconcileVaccinations(
  client: pg.PoolClient,
  writer: Writer,
  personId: string,
  now: Date,
  moved = false,
): Promise<void> {
  const { rows } = await client.query<{ birth_date: string | null }>(
    'select birth_date::text as birth_date from person where id = $1 and deleted_at is null',
    [personId],
  );
  if (!rows[0]) return;
  const birth = rows[0].birth_date;
  const wanted = new Map(
    birth && inCalendarAge(birth, homeDate(now))
      ? VACCINATION_CALENDAR.doses.map((one) => [
          one.key,
          { vaccine: one.vaccine, dose_label: one.label, due_on: dueDate(birth, one.months) },
        ])
      : [],
  );
  for (const dose of await dosesOf(client, personId)) {
    if (!dose.calendar_key) continue;
    const want = wanted.get(dose.calendar_key);
    wanted.delete(dose.calendar_key);
    if (dose.applied_on) continue;
    if (!want) {
      // Com local, lote ou comprovante guardado (aplicação desfeita), a dose fica: apagar os levaria.
      const written = await client.query(
        `select 1 from vaccination where id = $1 and (place is not null or lot is not null)
         union all select 1 from attachment where owner_id = $1 and deleted_at is null`,
        [dose.id],
      );
      if (!written.rowCount) await erase(client, writer, 'vaccination', dose.id, now);
      continue;
    }
    const changed = Object.entries(want).filter(([field, value]) => dose[field as keyof typeof want] !== value);
    if (changed.length) await houseUpdate(client, writer, 'vaccination', dose.id, Object.fromEntries(changed), now);
  }
  for (const [key, want] of wanted) {
    const values = { person_id: personId, calendar_key: key, ...want };
    await houseInsert(client, writer, 'vaccination', uuidv7(), values, now);
  }
  await syncVaccineSchedule(client, writer, personId, now, moved);
}

/**
 * Ao subir e uma vez por dia: pessoas que já estavam na casa, versão nova do calendário e quem passou
 * dos 19 anos. Diz se gravou algo, para avisar os celulares.
 */
export async function reconcileAllVaccinations(db: pg.Pool, now: Date): Promise<boolean> {
  const { rows } = await db.query<{ id: string }>('select id from person where deleted_at is null order by id');
  let changed = false;
  // O erro de uma pessoa não deixa as outras sem as doses.
  let failure: unknown;
  for (const { id } of rows) {
    const client = await db.connect();
    try {
      await client.query('begin');
      await lockSync(client);
      const last = async () => (await client.query<{ seq: string }>('select max(seq) as seq from change_log')).rows[0]!.seq;
      const before = await last();
      const house: Writer = { userId: null, role: 'admin', deviceId: null, released: new Set() };
      await reconcileVaccinations(client, house, id, now);
      changed ||= before !== (await last());
      await client.query('commit');
    } catch (error) {
      await client.query('rollback');
      failure ??= error;
    } finally {
      client.release();
    }
  }
  if (failure) throw failure;
  return changed;
}

const vaccinationSpec: Spec = {
  table: 'vaccination',
  fields: VACCINATION_FIELDS,
  canWrite: (writer) => writer.role !== 'child',
  canDelete: (writer) => writer.role !== 'child',
  authorize: (client, writer, entityId, change) => authorizeVisit(client, writer, 'vaccination', entityId, change),
  required: ['person_id', 'vaccine'],
  creation: ['person_id', 'vaccine', 'applied_on'],
  defaults: async () => {},
  prune: async () => [],
  check: async (client, entityId, values, now) => {
    if (!(await checkVisitPerson(client, 'vaccination', entityId, values))) return false;
    for (const [field, max] of [
      ['vaccine', LIMIT_VACCINE],
      ['dose_label', LIMIT_DOSE_LABEL],
      ['place', LIMIT_PLACE],
      ['lot', LIMIT_LOT],
    ] as const) {
      const value = values[field];
      if (typeof value === 'string' && value.length > max) return false;
    }
    if (typeof values.vaccine === 'string' && !values.vaccine.trim()) return false;
    const { rows } = await client.query<{
      calendar_key: string | null;
      applied_on: string | null;
      next_due_on: string | null;
    }>(
      `select calendar_key, applied_on::text as applied_on, next_due_on::text as next_due_on
       from vaccination where id = $1`,
      [entityId],
    );
    const row = rows[0];
    // O nome e o rótulo da dose do calendário são da casa.
    if (row?.calendar_key) {
      if (values.vaccine !== undefined || values.dose_label !== undefined) return false;
      if (typeof values.next_due_on === 'string') return false;
    }
    const applied = values.applied_on === undefined ? row?.applied_on : values.applied_on;
    if (!row?.calendar_key && !applied) return false;
    if (typeof values.applied_on === 'string' && values.applied_on > homeDate(now)) return false;
    const next = values.next_due_on === undefined ? row?.next_due_on : values.next_due_on;
    return !next || String(next) > String(applied);
  },
  // A dose do calendário não se apaga: a casa a traria de volta.
  canBeDeleted: async (client, entityId) => {
    const own = await client.query('select 1 from vaccination where id = $1 and calendar_key is null', [entityId]);
    return own.rowCount === 1;
  },
  blank: `person_id = null, vaccine = null, dose_label = null, applied_on = null, due_on = null,
    calendar_key = null, place = null, lot = null, next_due_on = null`,
  afterDelete: async (client, writer, entityId, now) => {
    const { rows } = await client.query<{ event_id: string | null }>('select event_id from vaccination where id = $1', [
      entityId,
    ]);
    if (rows[0]?.event_id) await dropHealthEvent(client, writer, 'vaccination', entityId, rows[0].event_id, now);
    const files = await client.query<{ id: string }>(
      'select id from attachment where owner_id = $1 and deleted_at is null order by id',
      [entityId],
    );
    for (const { id } of files.rows) await erase(client, writer, 'attachment', id, now);
    await eraseRemindersOf(client, writer, entityId, now);
  },
};

const healthSpecs: Pick<Record<EntityName, Spec>, 'emergency_card' | 'health_profile' | 'health_professional'> = {
  emergency_card: {
    table: 'emergency_card',
    fields: EMERGENCY_CARD_FIELDS,
    canWrite: (writer) => writer.role !== 'child',
    // Só `forgetHealth` apaga: o id é fixo por pessoa, e uma ficha apagada não se recria.
    canDelete: () => false,
    authorize: (client, writer, entityId, change) => authorizeHealthRow(client, writer, 'emergency_card', entityId, change),
    required: ['person_id', 'emergency_contacts', 'without_login'],
    creation: ['person_id'],
    defaults: async () => {},
    // Uma pessoa apagada enquanto a mudança esperava sai dos contatos, e o resto vale.
    prune: async (client, values) => {
      const sent = values.emergency_contacts as EmergencyContact[] | undefined;
      if (!sent) return [];
      // Sempre em minúsculas: `forgetHealth` procura o contato assim.
      const contacts = sent.map((contact) =>
        'person_id' in contact ? { person_id: contact.person_id.toLowerCase() } : contact,
      );
      values.emergency_contacts = contacts;
      const ids = contacts.flatMap((contact) => ('person_id' in contact ? [contact.person_id] : []));
      if (!ids.length) return [];
      const { rows } = await client.query<{ id: string }>(
        'select id from person where id = any($1::uuid[]) and deleted_at is not null',
        [ids],
      );
      if (!rows.length) return [];
      const gone = new Set(rows.map((row) => row.id));
      values.emergency_contacts = contacts.filter(
        (contact) => !('person_id' in contact) || !gone.has(contact.person_id.toLowerCase()),
      );
      return ['emergency_contacts'];
    },
    check: async (client, entityId, values, now) => {
      const found = await checkHealthRow(client, 'emergency_card', entityId, values);
      if (!found) return false;
      if (!textsFit(values)) return false;
      if (typeof values.insurance_document_id === 'string') {
        const document = await client.query(
          `select 1 from document d join document_type t on t.id = d.type_id
           where d.id = $1 and d.deleted_at is null and t.name = 'Carteirinha do plano de saúde'`,
          [values.insurance_document_id],
        );
        if (!document.rowCount) return false;
      }
      if (values.emergency_contacts !== undefined) {
        if (!Array.isArray(values.emergency_contacts)) return false;
        if (!(await validContacts(client, values.emergency_contacts as EmergencyContact[], found.personId))) return false;
      }
      // Só criança, com data de nascimento, e sem usuário adulto (docs/02-permissoes.md).
      if (values.without_login === true) {
        const { rows } = await client.query<{ birth_date: string | null; adult: boolean }>(
          `select birth_date::text as birth_date,
             exists (select 1 from "user" u where u.person_id = person.id and u.role in ('admin', 'member')) as adult
           from person where id = $1`,
          [found.personId],
        );
        if (!rows[0] || rows[0].adult || !isChildAge(rows[0].birth_date, now)) return false;
      }
      return true;
    },
    canBeDeleted: async () => true,
    blank: `person_id = null, blood_type = null, allergies = null, conditions = null, insurance_document_id = null,
      emergency_contacts = '[]', without_login = false`,
    afterDelete: async () => {},
  },
  health_profile: {
    table: 'health_profile',
    fields: HEALTH_PROFILE_FIELDS,
    canWrite: (writer) => writer.role !== 'child',
    canDelete: () => false,
    authorize: (client, writer, entityId, change) => authorizeHealthRow(client, writer, 'health_profile', entityId, change),
    required: ['person_id'],
    creation: ['person_id'],
    defaults: async () => {},
    prune: async () => [],
    check: async (client, entityId, values) =>
      Boolean(await checkHealthRow(client, 'health_profile', entityId, values)) && textsFit(values),
    canBeDeleted: async () => true,
    blank: 'person_id = null, diet_restrictions = null',
    afterDelete: async () => {},
  },
  health_professional: {
    table: 'health_professional',
    fields: HEALTH_PROFESSIONAL_FIELDS,
    canWrite: (writer) => writer.role !== 'child',
    canDelete: (writer) => writer.role !== 'child',
    // Precisa ver a saúde de ao menos uma pessoa ligada, e só mexe nas ligações que vê (ADR 0041).
    authorize: async (client, writer, entityId, change) => {
      const stored = await storedPeople(client, 'health_professional', entityId);
      const sent = (change.values.person_ids as string[] | undefined)?.map((id) => id.toLowerCase());
      const seen = await seenPeople(client, writer);
      if (change.op === 'delete') return stored.some((id) => seen.has(id));
      if (!change.exists) return Boolean(sent?.length) && sent!.every((id) => seen.has(id));
      if (!stored.some((id) => seen.has(id))) return false;
      if (!sent) return true;
      const moved = [...sent.filter((id) => !stored.includes(id)), ...stored.filter((id) => !sent.includes(id))];
      // Uma ligação que ele não vê não é dele: fica como está (o `prune` a devolve).
      const hidden = stored.filter((id) => !seen.has(id));
      return moved.filter((id) => !hidden.includes(id)).every((id) => seen.has(id));
    },
    required: ['name', 'person_ids'],
    creation: ['name', 'person_ids'],
    defaults: async () => {},
    // As ligações que quem grava não vê voltam para a lista; uma pessoa apagada sai dela.
    prune: async (client, values, writer, _now, entityId) => {
      const sent = values.person_ids as string[] | undefined;
      if (!sent) return [];
      const stored = await storedPeople(client, 'health_professional', entityId);
      const seen = await seenPeople(client, writer);
      const hidden = stored.filter((id) => !seen.has(id));
      const { rows } = await client.query<{ id: string }>(
        'select id from person where id = any($1::uuid[]) and deleted_at is not null',
        [sent],
      );
      const gone = new Set(rows.map((row) => row.id));
      const next = [...new Set([...sent.map((id) => id.toLowerCase()).filter((id) => !gone.has(id)), ...hidden])];
      const same = next.length === sent.length && next.every((id) => sent.map((x) => x.toLowerCase()).includes(id));
      values.person_ids = next;
      return same ? [] : ['person_ids'];
    },
    check: async (client, entityId, values) => {
      for (const [field, max] of [['name', 120], ['specialty', 80], ['phone', LIMIT_PHONE], ['location', 200]] as const) {
        const value = values[field];
        if (typeof value === 'string' && (value.length > max || (field === 'name' && !value.trim()))) return false;
      }
      const people = values.person_ids as string[] | undefined;
      if (!people) return true;
      if (!people.length) return false;
      return allMatch(client, 'select 1 from person where id = any($1::uuid[]) and deleted_at is null', people);
    },
    // Em uso por uma consulta ou exame: só se desliga da pessoa (ADR 0041).
    canBeDeleted: async (client, entityId) => {
      const used = await client.query(
        `select 1 from appointment where professional_id = $1 and deleted_at is null
         union all select 1 from exam where requested_by_professional_id = $1 and deleted_at is null`,
        [entityId],
      );
      return !used.rowCount;
    },
    blank: `name = null, specialty = null, phone = null, location = null, person_ids = '{}'`,
    afterDelete: async () => {},
  },
};

// ---------------------------------------------------------------------------------------------
// Remédios e doses (F2.4, docs/modulos/saude.md e docs/07-lembretes.md).

const LIMIT_MEDICATION_NAME = 60;
const LIMIT_DOSE_TEXT = 60;

interface MedicationRow {
  name: string;
  times: string[];
  as_needed: boolean;
  min_interval_hours: number | null;
  starts_on: string;
  ends_on: string | null;
  continuous: boolean;
  ended_at: Date | null;
  prescribed_by_id: string | null;
}

/** Quem pode ser avisado: o usuário adulto da pessoa; sem ele, os responsáveis (ADR 0019). */
const medicationRecipients = (client: pg.PoolClient, writer: Writer, personId: string) =>
  expiryRecipients(client, { ...writer, userId: null }, [personId]);

/**
 * Um lembrete por remédio, enquanto o remédio existe. Quem deixou de poder sai dos avisados; com os
 * responsáveis mudados (`moved`), voltam todos os que podem.
 */
async function syncMedicationReminders(
  client: pg.PoolClient,
  writer: Writer,
  personId: string,
  now: Date,
  moved = false,
): Promise<boolean> {
  const medications = await client.query<{ id: string }>(
    'select id from medication where person_id = $1 and deleted_at is null order by id',
    [personId],
  );
  if (!medications.rows.length) return false;
  const allowed = await medicationRecipients(client, writer, personId);
  let changed = false;
  for (const { id: medicationId } of medications.rows) {
    const id = healthId('medication_reminder', medicationId);
    const { rows } = await client.query<{ recipient_user_ids: string[]; deleted_at: Date | null }>(
      'select recipient_user_ids, deleted_at from reminder where id = $1',
      [id],
    );
    const current = rows[0];
    if (!current) {
      if (!allowed.length) continue;
      await houseInsert(
        client,
        writer,
        'reminder',
        id,
        {
          origin: 'medication',
          linked_kind: 'medication',
          linked_id: medicationId,
          subject_person_id: personId,
          recipient_user_ids: allowed,
          lead_minutes: 0,
          followup_minutes: FOLLOWUP_MINUTES,
          timezone: HOME_TIMEZONE,
          active: true,
        },
        now,
      );
      changed = true;
      continue;
    }
    if (current.deleted_at) continue;
    // Quem está desativado e ainda responde pela pessoa fica, para voltar a ser avisado ao reativar.
    const paused = await client.query<{ id: string }>(
      `select u.id from "user" u join person p on p.id = $1
       where not u.active and u.id = any($2::uuid[]) and u.role in ('admin', 'member')
         and (u.person_id = p.id or u.id = any(p.guardian_user_ids))`,
      [personId, current.recipient_user_ids],
    );
    const inactive = new Set(paused.rows.map((row) => row.id));
    const kept = current.recipient_user_ids.filter((user) => allowed.includes(user) || inactive.has(user));
    const next = moved
      ? allowed
      : kept.some((user) => allowed.includes(user))
        ? kept
        : [...new Set([...allowed, ...kept])];
    if ([...next].sort().join() === [...current.recipient_user_ids].sort().join()) continue;
    await houseUpdate(client, writer, 'reminder', id, { recipient_user_ids: next }, now);
    await grantAcks(client, writer, id, now);
    changed = true;
  }
  return changed;
}

/** A ficha leva só nome e dose dos remédios em uso: todo adulto a recebe. */
async function refreshCardMedications(
  client: pg.PoolClient,
  writer: Writer,
  personId: string,
  now: Date,
): Promise<boolean> {
  const alive = await client.query('select 1 from person where id = $1 and deleted_at is null', [personId]);
  if (!alive.rowCount) return false;
  const { rows } = await client.query<{ name: string; dose: string | null }>(
    `select name, dose from medication where person_id = $1 and deleted_at is null and ended_at is null
       and starts_on <= $2::date and (continuous or ends_on >= $2::date) order by lower(name), id`,
    [personId, homeDate(now)],
  );
  const list = rows.map(({ name, dose }) => (dose ? { name, dose } : { name }));
  const id = healthId('emergency_card', personId);
  const card = await client.query<{ medications: unknown; deleted_at: Date | null }>(
    'select medications, deleted_at from emergency_card where id = $1',
    [id],
  );
  const current = card.rows[0];
  if (current?.deleted_at) return false;
  if (!current) {
    if (!list.length) return false;
    await houseInsert(client, writer, 'emergency_card', id, { person_id: personId, medications: JSON.stringify(list) }, now);
    return true;
  }
  if (isDeepStrictEqual(current.medications, list)) return false;
  await houseUpdate(client, writer, 'emergency_card', id, { medications: JSON.stringify(list) }, now);
  return true;
}

/** Acerta os lembretes e a ficha de quem tem remédio. Idempotente. */
async function syncAllMedications(client: pg.PoolClient, writer: Writer, now: Date): Promise<boolean> {
  const { rows } = await client.query<{ person_id: string }>(
    'select distinct person_id from medication where deleted_at is null order by person_id',
  );
  let changed = false;
  for (const { person_id: personId } of rows) {
    changed = (await syncMedicationReminders(client, writer, personId, now)) || changed;
    changed = (await refreshCardMedications(client, writer, personId, now)) || changed;
  }
  return changed;
}

/** Marca "esquecida" o horário de 30 minutos atrás sem registro (docs/07-lembretes.md). */
async function markMissed(client: pg.PoolClient, writer: Writer, now: Date): Promise<Set<string>> {
  const until = new Date(now.getTime() - FOLLOWUP_MINUTES * 60_000);
  const mark = await client.query<{ ran_until: Date }>(`select ran_until from house_job where name = 'missed'`);
  // Depois de muito tempo desligado, só os dois últimos dias.
  const floor = new Date(until.getTime() - 48 * 60 * 60_000);
  const after = mark.rows[0] && mark.rows[0].ran_until > floor ? mark.rows[0].ran_until : floor;
  const people = new Set<string>();
  if (after >= until) return people;
  const { rows } = await client.query<MedicationRow & { id: string; person_id: string; since: Date }>(
    `select m.id, m.person_id, m.times, m.starts_on::text as starts_on, m.ends_on::text as ends_on, m.ended_at,
       greatest(m.created_at, (select max(l.at) from change_log l where l.entity = 'medication'
         and l.entity_id = m.id and l.fields && array['times', 'starts_on', 'as_needed'])) as since
     from medication m join person p on p.id = m.person_id and p.deleted_at is null
     where m.deleted_at is null and not m.as_needed order by m.id`,
  );
  for (const medication of rows) {
    for (const at of occurrences(medication, HOME_TIMEZONE, after, until)) {
      // O horário de antes de o remédio (ou o horário) existir não foi esquecido por ninguém.
      if (at < medication.since) continue;
      const done = await client.query(
        `select 1 from dose where medication_id = $1 and scheduled_at = $2 and deleted_at is null
         union all select 1 from reminder_ack a where a.reminder_id = $3 and a.occurrence_at = $2
           and a.action = 'done' and a.deleted_at is null`,
        [medication.id, at, healthId('medication_reminder', medication.id)],
      );
      if (done.rowCount) continue;
      await houseInsert(
        client,
        writer,
        'dose',
        uuidv7(),
        { medication_id: medication.id, scheduled_at: at, status: 'missed', at: now },
        now,
      );
      people.add(medication.person_id);
    }
  }
  await client.query(
    `insert into house_job (name, ran_until) values ('missed', $1)
     on conflict (name) do update set ran_until = excluded.ran_until`,
    [until],
  );
  return people;
}

/** O trabalho da casa: esquecidas, avisados e a ficha na virada do dia. Devolve quem acordar. */
export async function runMedicationHouse(db: pg.Pool, now: Date): Promise<Audience | null> {
  const client = await db.connect();
  try {
    await client.query('begin');
    await lockSync(client);
    const house: Writer = { userId: null, role: 'admin', deviceId: null };
    const changed = await syncAllMedications(client, house, now);
    const people = await markMissed(client, house, now);
    const audience: Audience | null = changed
      ? 'adults'
      : people.size
        ? { only: await healthAudience(client, [...people]) }
        : null;
    await client.query('commit');
    return audience;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

const medicationSpec: Spec = {
  table: 'medication',
  fields: MEDICATION_FIELDS,
  canWrite: (writer) => writer.role !== 'child',
  canDelete: (writer) => writer.role !== 'child',
  authorize: (client, writer, entityId, change) => authorizeVisit(client, writer, 'medication', entityId, change),
  required: ['person_id', 'name', 'times', 'as_needed', 'starts_on', 'continuous'],
  creation: ['person_id', 'name', 'starts_on'],
  defaults: async () => {},
  prune: async (client, values, _writer, now, entityId) => {
    const adjusted: string[] = [];
    if (Array.isArray(values.times)) {
      const sorted = [...(values.times as string[])].sort();
      if (sorted.join() !== (values.times as string[]).join()) adjusted.push('times');
      values.times = sorted;
    }
    if (typeof values.ended_at !== 'string') return adjusted;
    const { rows } = await client.query<{ starts_on: string; ends_on: string | null; ended_at: Date | null }>(
      'select starts_on::text as starts_on, ends_on::text as ends_on, ended_at from medication where id = $1',
      [entityId],
    );
    const row = rows[0];
    // Já encerrado: vale o primeiro encerramento.
    const ended = row?.ended_at;
    // Encerrar é agora ou antes: hora de um celular adiantado vira a da casa.
    const at = ended ?? new Date(Math.min(Date.parse(values.ended_at), now.getTime()));
    if (at.toISOString() !== values.ended_at) adjusted.push('ended_at');
    values.ended_at = at.toISOString();
    // O fim é o dia em que se encerrou (não o do envio), sem estender o que já acabava antes.
    const day = homeDate(at);
    const current = (values.ends_on === undefined ? row?.ends_on : values.ends_on) as string | null | undefined;
    const start = String(values.starts_on ?? row?.starts_on);
    const last = current && current < day ? current : day;
    values.ends_on = ended && row.ends_on ? row.ends_on : start > last ? start : last;
    values.continuous = false;
    adjusted.push('ends_on', 'continuous');
    return adjusted;
  },
  check: async (client, entityId, values) => {
    const personId = await checkVisitPerson(client, 'medication', entityId, values);
    if (!personId) return false;
    if (typeof values.name === 'string' && (!values.name.trim() || values.name.length > LIMIT_MEDICATION_NAME)) {
      return false;
    }
    if (typeof values.dose === 'string' && values.dose.length > LIMIT_DOSE_TEXT) return false;
    const { rows } = await client.query<MedicationRow>(
      `select name, times, as_needed, min_interval_hours, starts_on::text as starts_on, ends_on::text as ends_on,
         continuous, ended_at, prescribed_by_id from medication where id = $1`,
      [entityId],
    );
    const row = rows[0];
    const after = <K extends keyof MedicationRow>(field: K) =>
      (values[field] === undefined ? (row?.[field] ?? null) : values[field]) as MedicationRow[K] | null;
    const times = after('times') ?? [];
    if (after('as_needed')) {
      if (times.length) return false;
    } else if (!times.length || after('min_interval_hours') !== null) {
      return false;
    }
    // Um dos dois: fim ou uso contínuo.
    if (Boolean(after('continuous')) === (after('ends_on') !== null)) return false;
    // Encerrar antes do começo deixa o fim no começo; quem manda é o `ended_at`.
    const endsOn = after('ends_on');
    if (endsOn && after('ended_at') === null && endsOn < after('starts_on')!) return false;
    // O profissional já gravado pode ter sido apagado depois: reenviá-lo não é erro.
    if (row && values.prescribed_by_id === row.prescribed_by_id) return true;
    return professionalOf(client, values.prescribed_by_id, personId);
  },
  canBeDeleted: async () => true,
  blank: `person_id = null, name = null, dose = null, times = '{}', as_needed = false, min_interval_hours = null,
    starts_on = null, ends_on = null, continuous = false, prescribed_by_id = null, ended_at = null`,
  // Leva o lembrete (com as marcas) e as doses registradas (decisão de 11/12/2026).
  afterDelete: async (client, writer, entityId, now) => {
    await eraseRemindersOf(client, writer, entityId, now);
    const { rows } = await client.query<{ id: string }>(
      'select id from dose where medication_id = $1 and deleted_at is null order by id',
      [entityId],
    );
    for (const { id } of rows) await erase(client, writer, 'dose', id, now);
  },
};

async function medicationPerson(client: pg.PoolClient, medicationId: string): Promise<string | null> {
  const { rows } = await client.query<{ person_id: string | null }>('select person_id from medication where id = $1', [
    medicationId,
  ]);
  return rows[0]?.person_id ?? null;
}

async function dosePerson(client: pg.PoolClient, doseId: string): Promise<string | null> {
  const { rows } = await client.query<{ person_id: string | null }>(
    'select m.person_id from dose d join medication m on m.id = d.medication_id where d.id = $1',
    [doseId],
  );
  return rows[0]?.person_id ?? null;
}

const doseSpec: Spec = {
  table: 'dose',
  fields: DOSE_FIELDS,
  canWrite: (writer) => writer.role !== 'child',
  canDelete: (writer) => writer.role !== 'child',
  authorize: async (client, writer, entityId, { exists, values }) => {
    const sent = values.medication_id;
    const personId = exists
      ? await dosePerson(client, entityId)
      : typeof sent === 'string'
        ? await medicationPerson(client, sent)
        : null;
    // Sem pessoa (remédio apagado ou inexistente), o `check` responde.
    return !personId || (await seenPeople(client, writer, [personId])).has(personId);
  },
  required: ['medication_id', 'status'],
  creation: ['medication_id', 'status'],
  defaults: async () => {},
  // Quem registrou é a casa que diz. A hora é a real, do celular, nunca no futuro.
  prune: async (_client, values, writer, now) => {
    const adjusted = ['by_user_id'];
    values.by_user_id = writer.userId;
    if (typeof values.at !== 'string' || Date.parse(values.at) > now.getTime()) {
      values.at = now.toISOString();
      adjusted.push('at');
    }
    return adjusted;
  },
  check: async (client, entityId, values) => {
    // Só acréscimo.
    if ((await client.query('select 1 from dose where id = $1', [entityId])).rowCount) return false;
    const { rows } = await client.query<{ deleted_at: Date | null }>('select deleted_at from medication where id = $1', [
      values.medication_id,
    ]);
    if (!rows[0]) return false;
    if (rows[0].deleted_at) return 'deleted';
    if (values.status === 'missed' || (values.status === 'skipped' && !values.scheduled_at)) return false;
    return new Date(String(values.at)).getUTCFullYear() >= 2000;
  },
  canBeDeleted: async () => true,
  blank: 'medication_id = null, scheduled_at = null, status = null, by_user_id = null, at = null',
  afterDelete: async () => {},
};

/** O lembrete de remédio também é de quem vê a saúde da pessoa, para poder voltar aos avisados. */
async function reachesReminder(
  client: pg.PoolClient,
  writer: Writer,
  reminder: NonNullable<Awaited<ReturnType<typeof reminderOf>>>,
): Promise<boolean> {
  if (canSeeReminder(writer.userId, reminder)) return true;
  const personId = reminder.subject_person_id;
  if (reminder.origin !== 'medication' || !personId) return false;
  return (await seenPeople(client, writer, [personId])).has(personId);
}

const SPECS: Record<EntityName, Spec> = {
  medication: medicationSpec,
  dose: doseSpec,
  ...healthSpecs,
  ...visitSpecs,
  vaccination: vaccinationSpec,
  person: {
    table: 'person',
    fields: PERSON_FIELDS,
    canWrite: (writer, values) =>
      canCreateOrEditPerson(writer) && (values.guardian_user_ids === undefined || canEditGuardians(writer)),
    canDelete: canDeletePerson,
    required: ['name', 'lives_here', 'guardian_user_ids'],
    creation: ['name'],
    defaults: async (_client, values) => {
      values.lives_here ??= true;
    },
    prune: async () => [],
    // Quem entra como responsável é um usuário adulto ativo, e ninguém responde por si mesmo.
    // Quem já era continua valendo, mesmo desativado, para a lista poder ser editada.
    check: async (client, entityId, values) => {
      // A foto tem de já estar na casa e servir de foto de perfil (ADR 0037).
      if (typeof values.photo_sha256 === 'string') {
        const photo = await client.query(
          'select 1 from blob where sha256 = $1 and width = height and width <= 512 and not has_metadata',
          [values.photo_sha256],
        );
        if (!photo.rowCount) return false;
      }
      const ids = values.guardian_user_ids as string[] | undefined;
      if (!ids) return true;
      if (new Set(ids.map((id) => id.toLowerCase())).size !== ids.length) return false;
      const { rows } = await client.query<{ guardian_user_ids: string[] }>(
        'select guardian_user_ids from person where id = $1',
        [entityId],
      );
      const kept = new Set(rows[0]?.guardian_user_ids);
      return allMatch(
        client,
        `select 1 from "user" where id = any($1::uuid[]) and active and role in ('admin', 'member')
         and person_id <> $2`,
        ids.filter((id) => !kept.has(id.toLowerCase())),
        entityId,
      );
    },
    canBeDeleted: async (client, entityId) => {
      const user = await client.query('select 1 from "user" where person_id = $1 and active', [entityId]);
      return !user.rowCount;
    },
    blank: `name = '', nickname = null, birth_date = null, kinship = null, phone = null, color = null,
      notes = null, guardian_user_ids = '{}', photo_sha256 = null`,
    // A pessoa sai dos grupos, e cada grupo mudado chega aos celulares.
    afterDelete: async (client, writer, entityId, now) => {
      await forgetHealth(client, writer, entityId, now);
      const { rows } = await client.query<{ id: string }>(
        'select id from "group" where $1::uuid = any(member_person_ids) and deleted_at is null order by id',
        [entityId],
      );
      for (const { id } of rows) {
        const seq = await record(client, writer, 'group', id, 'upsert', ['member_person_ids'], now);
        await client.query(
          `update "group" set member_person_ids = array_remove(member_person_ids, $2::uuid),
             versions = versions || jsonb_build_object('member_person_ids', $3::bigint), updated_at = $4
           where id = $1`,
          [id, entityId, seq, now],
        );
      }
      // As tarefas dela vão junto (docs/modulos/familia-e-pessoas.md).
      const tasks = await client.query<{ id: string }>(
        'select id from task where assignee_person_id = $1 and deleted_at is null order by id',
        [entityId],
      );
      for (const { id } of tasks.rows) await erase(client, writer, 'task', id, now);
      // O documento dividido com outras pessoas fica sem ela, e o aviso passa à primeira que sobrou.
      // Tem de vir antes de `forgetInReminders`, que apagaria o aviso do documento.
      const documents = await client.query<{ id: string; alone: boolean }>(
        `select id, cardinality(person_ids) = 1 as alone from document
         where $1::uuid = any(person_ids) and deleted_at is null order by id`,
        [entityId],
      );
      for (const { id, alone } of documents.rows) {
        if (alone) {
          await erase(client, writer, 'document', id, now);
        } else {
          await removeFrom(client, writer, 'document', 'person_ids', id, entityId, now);
          await syncExpiryReminder(client, writer, id, true, now);
        }
      }
      await forgetInReminders(client, writer, entityId, now);
      // Sai dos eventos. O que era só dela é apagado: sem ninguém, viraria da família toda.
      const events = await client.query<{ id: string; alone: boolean }>(
        `select id, cardinality(participant_ids) = 1 as alone from event
         where $1::uuid = any(participant_ids) and deleted_at is null order by id`,
        [entityId],
      );
      for (const { id, alone } of events.rows) {
        if (alone) await erase(client, writer, 'event', id, now);
        else await removeFrom(client, writer, 'event', 'participant_ids', id, entityId, now);
      }
      // Os pedidos dela ficam, sem o "pedido por" (docs/modulos/listas.md).
      const requests = await client.query<{ id: string }>(
        'select id from list_item where requested_by_person_id = $1 and deleted_at is null order by id',
        [entityId],
      );
      for (const { id } of requests.rows) {
        const seq = await record(client, writer, 'list_item', id, 'upsert', ['requested_by_person_id'], now);
        await client.query(
          `update list_item set requested_by_person_id = null,
             versions = versions || jsonb_build_object('requested_by_person_id', $2::bigint), updated_at = $3
           where id = $1`,
          [id, seq, now],
        );
      }
    },
  },
  group: {
    table: '"group"',
    fields: GROUP_FIELDS,
    canWrite: canWriteGroup,
    canDelete: canWriteGroup,
    required: ['name', 'member_person_ids'],
    creation: ['name'],
    defaults: async () => {},
    // Uma pessoa apagada em outro lugar sai da lista, e o resto da mudança vale.
    prune: async (client, values) => {
      const ids = values.member_person_ids as string[] | undefined;
      if (!ids) return [];
      const { rows } = await client.query<{ id: string }>(
        'select id from person where id = any($1::uuid[]) and deleted_at is not null',
        [ids],
      );
      if (!rows.length) return [];
      const gone = new Set(rows.map((row) => row.id));
      values.member_person_ids = ids.filter((id) => !gone.has(id.toLowerCase()));
      return ['member_person_ids'];
    },
    check: async (client, _entityId, values) => {
      const ids = values.member_person_ids as string[] | undefined;
      if (!ids) return true;
      return allMatch(client, 'select 1 from person where id = any($1::uuid[]) and deleted_at is null', ids);
    },
    canBeDeleted: async () => true,
    blank: `name = '', color = null, member_person_ids = '{}'`,
    // As tarefas do grupo ficam, sem dono.
    afterDelete: async (client, writer, entityId, now) => {
      const { rows } = await client.query<{ id: string }>(
        'select id from task where assignee_group_id = $1 and deleted_at is null order by id',
        [entityId],
      );
      for (const { id } of rows) {
        const seq = await record(client, writer, 'task', id, 'upsert', ['assignee_group_id'], now);
        await client.query(
          `update task set assignee_group_id = null,
             versions = versions || jsonb_build_object('assignee_group_id', $2::bigint), updated_at = $3
           where id = $1`,
          [id, seq, now],
        );
        await grantCompletions(client, writer, id, now);
      }
      // Os eventos perdem o grupo; as pessoas continuam como participantes.
      await removeFromAll(client, writer, 'event', 'group_ids', entityId, now);
    },
  },
  list: {
    table: 'list',
    fields: LIST_FIELDS,
    canWrite: canWriteList,
    canDelete: canWriteList,
    required: LIST_FIELDS,
    creation: ['name', 'kind'],
    // O padrão do banco não entraria no registro de mudanças, e não chegaria aos celulares.
    defaults: async (client, values) => {
      values.icon ??= 'list';
      values.archived ??= false;
      if (values.position === undefined) {
        const { rows } = await client.query<{ next: number }>(
          'select coalesce(max(position) + 1, 0)::float8 as next from list where deleted_at is null',
        );
        values.position = rows[0]!.next;
      }
    },
    prune: async () => [],
    // O tipo decide quem vê a lista: não muda.
    check: async (client, entityId, values) => {
      if (values.kind === undefined) return true;
      const { rows } = await client.query<{ kind: ListKind }>('select kind from list where id = $1', [entityId]);
      return !rows[0] || rows[0].kind === values.kind;
    },
    canBeDeleted: async () => true,
    // O tipo fica, para o pull saber a quem mandar a marca de exclusão.
    blank: `name = '', icon = 'list', position = 0, archived = false`,
    // Os itens e favoritos vão junto, cada um com a própria entrada.
    afterDelete: async (client, writer, entityId, now) => {
      for (const entity of ['list_item', 'list_favorite'] as const) {
        const { rows } = await client.query<{ id: string }>(
          `select id from ${entity} where list_id = $1 and deleted_at is null order by id`,
          [entityId],
        );
        for (const { id } of rows) await erase(client, writer, entity, id, now);
      }
    },
  },
  list_item: {
    table: 'list_item',
    fields: ITEM_FIELDS,
    // Quem decide é o `authorize`: depende do tipo da lista e de quem pediu.
    canWrite: () => true,
    canDelete: () => true,
    authorize: async (client, writer, entityId, { op, exists, values }) => {
      if (writer.role !== 'child') return true;
      const { rows } = exists
        ? await client.query<{ kind: ListKind; own: boolean | null }>(
            `select l.kind, i.requested_by_person_id = u.person_id as own from list_item i
             join list l on l.id = i.list_id join "user" u on u.id = $2 where i.id = $1`,
            [entityId, writer.userId],
          )
        : await client.query<{ kind: ListKind; own: boolean | null }>(
            'select kind, false as own from list where id = $1',
            [values.list_id ?? null],
          );
      // Sem lista, quem recusa é o `check`, como `invalid`.
      if (!rows[0]) return true;
      const target = { kind: rows[0].kind, ownRequest: rows[0].own === true };
      return op === 'delete' ? canDeleteItem(writer, target) : canWriteItem(writer, target, !exists, values);
    },
    required: ['list_id', 'text', 'checked', 'position'],
    creation: ['list_id', 'text'],
    // Item novo entra no fim.
    defaults: async (client, values, writer) => {
      // O que a criança cria é um pedido, e quem diz de quem é a casa.
      if (writer.role === 'child') {
        const { rows } = await client.query<{ person_id: string }>('select person_id from "user" where id = $1', [
          writer.userId,
        ]);
        values.requested_by_person_id = rows[0]!.person_id;
      }
      values.checked ??= false;
      if (values.position === undefined) {
        const { rows } = await client.query<{ next: number }>(
          `select coalesce(max(position) + 1, 0)::float8 as next from list_item
           where list_id = $1 and deleted_at is null`,
          [values.list_id],
        );
        values.position = rows[0]!.next;
      }
    },
    // Quem marcou e quando é a casa que diz, a partir de `checked`.
    prune: async (_client, values, writer, now) => {
      if (values.checked === undefined) return [];
      values.checked_by = values.checked ? writer.userId : null;
      values.checked_at = values.checked ? now.toISOString() : null;
      return ['checked_by', 'checked_at'];
    },
    check: (client, entityId, values) => checkInList(client, 'list_item', entityId, values),
    derived: (values): Record<string, string> =>
      typeof values.text === 'string' ? { text_key: textKey(values.text) } : {},
    canBeDeleted: async () => true,
    blank: `text = '', text_key = '', quantity = null, checked = false, checked_by = null, checked_at = null,
      requested_by_person_id = null, position = 0`,
    afterDelete: async () => {},
  },
  list_favorite: {
    table: 'list_favorite',
    fields: FAVORITE_FIELDS,
    canWrite: canWriteList,
    canDelete: canWriteList,
    required: ['list_id', 'text'],
    creation: ['list_id', 'text'],
    defaults: async (_client, values) => {
      values.use_count ??= 0;
    },
    prune: async () => [],
    // Só em lista de compras, e um por texto: dois celulares podem dar a estrela sem rede.
    check: async (client, entityId, values) => {
      const found = await checkInList(client, 'list_favorite', entityId, values);
      if (found !== true) return found;
      const { rows } = await client.query<{ list_id: string; text_key: string }>(
        'select list_id, text_key from list_favorite where id = $1',
        [entityId],
      );
      const listId = rows[0]?.list_id ?? values.list_id;
      const key = typeof values.text === 'string' ? textKey(values.text) : rows[0]!.text_key;
      const clash = await client.query(
        `select 1 from list where id = $1 and kind <> 'shopping'
         union all select 1 from list_favorite
           where list_id = $1 and text_key = $2 and id <> $3 and deleted_at is null`,
        [listId, key, entityId],
      );
      return !clash.rowCount;
    },
    derived: (values): Record<string, string> =>
      typeof values.text === 'string' ? { text_key: textKey(values.text) } : {},
    canBeDeleted: async () => true,
    blank: `text = '', text_key = '', quantity = null, use_count = 0`,
    afterDelete: async () => {},
  },
  task: {
    table: 'task',
    fields: [...TASK_FIELDS, ...TASK_SOURCE_FIELDS],
    // Quem decide é o `authorize`: a criança marca as que vê.
    canWrite: () => true,
    canDelete: canManageTasks,
    authorize: async (client, writer, entityId, { exists, values }) => {
      if (writer.role !== 'child') return true;
      if (!exists) return false;
      const { rows } = await client.query<{ done: boolean; mine: boolean | null }>(
        'select done_at is not null as done, done_by = $2 as mine from task where id = $1',
        [entityId, writer.userId],
      );
      const assignee = (await assigneeOf(client, entityId))!;
      const visible = canSeeTask(writer, assignee, await mineOf(client, writer.userId!));
      return canMarkTask({ visible, done: rows[0]!.done, doneByMe: rows[0]!.mine === true }, values);
    },
    required: ['title', 'tag_ids'],
    creation: ['title'],
    defaults: async (_client, values) => {
      values.tag_ids ??= [];
    },
    prune: async (client, values, writer, now, entityId) => {
      const adjusted: string[] = [];
      const set = (field: string, value: Value) => {
        values[field] = value;
        adjusted.push(field);
      };
      // Quem faz é um só. O que chegou sozinho anula o outro.
      const { assignee_person_id: person, assignee_group_id: group } = values;
      if (person !== undefined && group === undefined) set('assignee_group_id', null);
      if (group !== undefined && person === undefined) set('assignee_person_id', null);
      // Quem foi apagado enquanto a mudança esperava deixa a tarefa sem dono.
      for (const [field, table] of [
        ['assignee_person_id', 'person'],
        ['assignee_group_id', '"group"'],
      ] as const) {
        if (typeof values[field] !== 'string') continue;
        const gone = await client.query(`select 1 from ${table} where id = $1 and deleted_at is not null`, [
          values[field],
        ]);
        if (gone.rowCount) set(field, null);
      }
      if (values.due_date === null) {
        set('due_time', null);
        set('recurrence', null);
      }
      const rule = values.recurrence as Recurrence | null | undefined;
      if (rule) {
        const kept = canonical(rule);
        // Ajustada, o celular troca a dele pela da casa no pull.
        if (!isDeepStrictEqual(kept, rule)) set('recurrence', kept);
      }
      await keepAlive(client, values, 'tag_ids', 'tag', set);
      // De quem é a saúde quem diz é a casa, nunca o cliente.
      delete values.health_person_id;
      // O link com o aviso só entra na criação (`check` recusa depois). Sem item ou sem ver a saúde
      // da pessoa, a tarefa entra sem ele: o que foi criado sem rede não se perde.
      if (values.source_kind != null && values.source_id != null) {
        const { rowCount } = await client.query('select 1 from task where id = $1', [entityId]);
        if (!rowCount) {
          const personId = await sourcePerson(client, writer, String(values.source_kind), String(values.source_id));
          if (personId) values.health_person_id = personId;
          else {
            set('source_kind', null);
            set('source_id', null);
          }
        }
      }
      // Quem marcou e quando é a casa que diz. Marcar o que já está feito não troca quem fez.
      if (values.done_at !== undefined) {
        const { rows } = await client.query<{ done_at: Date | null; done_by: string | null }>(
          'select done_at, done_by from task where id = $1',
          [entityId],
        );
        const before = rows[0]?.done_at ? rows[0] : null;
        const mark = values.done_at !== null;
        set('done_at', mark ? (before?.done_at ?? now).toISOString() : null);
        set('done_by', mark ? (before ? before.done_by : writer.userId) : null);
      }
      // Pôr repetição numa tarefa feita a reabre: cada ocorrência é marcada à parte.
      if (values.recurrence && typeof values.done_at !== 'string') {
        const { rowCount } = await client.query('select 1 from task where id = $1 and done_at is not null', [entityId]);
        if (rowCount) {
          set('done_at', null);
          set('done_by', null);
        }
      }
      return adjusted;
    },
    // As regras valem para a linha como vai ficar, não só para o que chegou.
    check: async (client, entityId, values, now) => {
      const { rows } = await client.query<{
        assignee_person_id: string | null;
        assignee_group_id: string | null;
        due_date: string | null;
        due_time: string | null;
        done_at: Date | null;
        recurrence: Recurrence | null;
      }>(
        `select assignee_person_id, assignee_group_id, due_date::text as due_date, due_time::text as due_time,
           done_at, recurrence from task where id = $1`,
        [entityId],
      );
      const row = rows[0];
      if (row && (values.source_kind !== undefined || values.source_id !== undefined)) return false;
      if ((values.source_kind == null) !== (values.source_id == null)) return false;
      const after = (field: 'assignee_person_id' | 'assignee_group_id' | 'due_date' | 'due_time') =>
        values[field] === undefined ? (row?.[field] ?? null) : values[field];
      if (after('assignee_person_id') && after('assignee_group_id')) return false;
      if (after('due_time') && !after('due_date')) return false;
      const rule = (values.recurrence === undefined ? row?.recurrence : values.recurrence) as Recurrence | null;
      // Tarefa com repetição não é marcada nela mesma, só por ocorrência.
      if (rule && typeof values.done_at === 'string') return false;
      if (rule && (values.recurrence !== undefined || values.due_date !== undefined)) {
        const due = after('due_date') as string | null;
        if (!due || !validRule(rule, due)) return false;
      }
      // Desmarcar só no mesmo dia. Pôr repetição reabre em qualquer dia.
      const unmarks = values.done_at === null && !values.recurrence;
      if (unmarks && row?.done_at && homeDate(row.done_at) !== homeDate(now)) return false;
      for (const [id, table] of [
        [values.assignee_person_id, 'person'],
        [values.assignee_group_id, '"group"'],
      ] as const) {
        if (typeof id !== 'string') continue;
        if (!(await client.query(`select 1 from ${table} where id = $1`, [id])).rowCount) return false;
      }
      return true;
    },
    derived: (values): Record<string, string> =>
      typeof values.health_person_id === 'string' ? { health_person_id: values.health_person_id } : {},
    canBeDeleted: async () => true,
    blank: `title = '', notes = null, assignee_person_id = null, assignee_group_id = null, due_date = null,
      due_time = null, tag_ids = '{}', done_at = null, done_by = null, recurrence = null,
      source_kind = null, source_id = null, health_person_id = null`,
    // As conclusões vão junto, cada uma com a própria marca.
    afterDelete: async (client, writer, entityId, now) => {
      const { rows } = await client.query<{ id: string }>(
        'select id from task_completion where task_id = $1 and deleted_at is null order by id',
        [entityId],
      );
      for (const { id } of rows) await erase(client, writer, 'task_completion', id, now);
      await eraseRemindersOf(client, writer, entityId, now);
    },
  },
  task_completion: {
    table: 'task_completion',
    fields: COMPLETION_FIELDS,
    // Quem decide é o `authorize`.
    canWrite: () => true,
    canDelete: () => true,
    authorize: async (client, writer, entityId, { op, exists, values }) => {
      if (writer.role !== 'child') return true;
      const { rows } = exists
        ? await client.query<{ task_id: string; mine: boolean | null }>(
            'select task_id, done_by = $2 as mine from task_completion where id = $1',
            [entityId, writer.userId],
          )
        : await client.query<{ task_id: string; mine: boolean | null }>(
            'select id as task_id, false as mine from task where id = $1 and deleted_at is null',
            [values.task_id ?? null],
          );
      // Sem tarefa viva, quem recusa é o `check`.
      if (!rows[0]) return true;
      const assignee = (await assigneeOf(client, rows[0].task_id))!;
      const visible = canSeeTask(writer, assignee, await mineOf(client, writer.userId!));
      const target = { visible, doneByMe: rows[0].mine === true };
      return canWriteCompletion(writer, target, { op, skipped: values.skipped });
    },
    required: ['task_id', 'occurrence_date', 'skipped'],
    creation: ['task_id', 'occurrence_date'],
    defaults: async (_client, values) => {
      values.skipped ??= false;
    },
    // Quem marcou e quando é a casa que diz.
    prune: async (_client, values, writer, now) => {
      values.done_by = writer.userId;
      values.done_at = now.toISOString();
      return ['done_by', 'done_at'];
    },
    // Só se cria, e uma por tarefa e data: quem chega depois é recusado.
    check: async (client, entityId, values) => {
      if ((await client.query('select 1 from task_completion where id = $1', [entityId])).rowCount) return false;
      const { rows } = await client.query<{ deleted_at: Date | null; recurrence: Recurrence | null }>(
        'select deleted_at, recurrence from task where id = $1',
        [values.task_id],
      );
      const task = rows[0];
      if (!task) return false;
      if (task.deleted_at) return 'deleted';
      if (!task.recurrence) return false;
      const clash = await client.query(
        'select 1 from task_completion where task_id = $1 and occurrence_date = $2 and deleted_at is null',
        [values.task_id, values.occurrence_date],
      );
      return !clash.rowCount;
    },
    // Desmarcar só no mesmo dia.
    canBeDeleted: async (client, entityId, now) => {
      const { rows } = await client.query<{ done_at: Date }>('select done_at from task_completion where id = $1', [
        entityId,
      ]);
      return homeDate(rows[0]!.done_at) === homeDate(now);
    },
    // A tarefa e a data ficam na marca.
    blank: `skipped = false, done_at = null, done_by = null`,
    afterDelete: async () => {},
  },
  tag: {
    table: 'tag',
    fields: TAG_FIELDS,
    canWrite: canWriteTags,
    canDelete: canWriteTags,
    required: ['name', 'color'],
    creation: ['name', 'color'],
    // O app trata etiqueta sem `builtin` como de fábrica: o `false` tem de chegar a ele.
    defaults: async (_client, values) => {
      values.builtin = false;
    },
    // Em minúsculas, como a casa guarda; e quem diz o que é de fábrica é a casa.
    prune: async (_client, values) => {
      delete values.builtin;
      if (typeof values.name !== 'string' || values.name === values.name.toLowerCase()) return [];
      values.name = values.name.toLowerCase();
      return ['name'];
    },
    check: async (client, entityId, values) => {
      if (typeof values.name !== 'string') return true;
      if (FIXED_TAGS.includes(entityId.toLowerCase())) {
        const same = await client.query('select 1 from tag where id = $1 and name = $2', [entityId, values.name]);
        if (!same.rowCount) return false;
      }
      const clash = await client.query(
        'select 1 from tag where name_key = tag_key($1) and id <> $2 and deleted_at is null',
        [values.name, entityId],
      );
      return !clash.rowCount;
    },
    canBeDeleted: async (_client, entityId) => !FIXED_TAGS.includes(entityId.toLowerCase()),
    blank: `name = '', color = '', builtin = false`,
    // Sai das tarefas e dos eventos, que ficam.
    afterDelete: async (client, writer, entityId, now) => {
      await removeFromAll(client, writer, 'task', 'tag_ids', entityId, now);
      await removeFromAll(client, writer, 'event', 'tag_ids', entityId, now);
    },
  },
  event: {
    table: 'event',
    fields: EVENT_FIELDS,
    // Quem decide é o `authorize`: a criança mexe só no que criou.
    canWrite: () => true,
    canDelete: () => true,
    authorize: async (client, writer, entityId, { exists }) => {
      // O evento de uma consulta ou exame é da casa (`syncHealthEvent`): ninguém o grava por aqui.
      if (exists && (await isHealthEvent(client, entityId))) return false;
      if (writer.role !== 'child' || !exists) return true;
      return canWriteEvent(writer, { createdByActor: await createdBy(client, entityId, writer) });
    },
    required: ['title', 'all_day', 'timezone', 'participant_ids', 'group_ids', 'tag_ids'],
    creation: ['title'],
    defaults: async (_client, values) => {
      values.all_day ??= false;
      values.timezone ??= HOME_TIMEZONE;
      values.participant_ids ??= [];
      values.group_ids ??= [];
      values.tag_ids ??= [];
    },
    prune: async (client, values) => {
      const adjusted: string[] = [];
      const set = (field: string, value: Value) => {
        values[field] = value;
        adjusted.push(field);
      };
      // Dia todo guarda datas; com horário, instantes. O outro par é anulado.
      if (values.all_day === true) {
        set('starts_at', null);
        set('ends_at', null);
      } else if (values.all_day === false) {
        set('start_date', null);
        set('end_date', null);
      }
      await keepAlive(client, values, 'participant_ids', 'person', set);
      await keepAlive(client, values, 'group_ids', '"group"', set);
      await keepAlive(client, values, 'tag_ids', 'tag', set);
      const rule = values.recurrence as Recurrence | null | undefined;
      if (rule) {
        const kept = canonical(rule);
        if (!isDeepStrictEqual(kept, rule)) set('recurrence', kept);
      }
      return adjusted;
    },
    // As regras valem para a linha como vai ficar.
    check: async (client, entityId, values) => {
      const { rows } = await client.query<EventTimes>(`select ${TIME_COLUMNS} from event where id = $1`, [entityId]);
      const row = rows[0];
      const after = <K extends keyof EventTimes>(field: K) =>
        (values[field] === undefined ? (row?.[field] ?? null) : values[field]) as EventTimes[K] | null;
      const zone = after('timezone') ?? HOME_TIMEZONE;
      if (!validZone(zone)) return false;
      const allDay = after('all_day') ?? false;
      const start = allDay ? after('start_date') : after('starts_at');
      const end = allDay ? after('end_date') : after('ends_at');
      if (!start || !end) return false;
      // Quem manda o par do outro tipo, sem trocar `all_day`, é recusado.
      const other = allDay ? [after('starts_at'), after('ends_at')] : [after('start_date'), after('end_date')];
      if (other.some((value) => value !== null)) return false;
      if (allDay ? String(end) < String(start) : new Date(end) <= new Date(start)) return false;
      const rule = (values.recurrence === undefined ? row?.recurrence : values.recurrence) as Recurrence | null;
      if (!rule) return true;
      return validRule(rule, allDay ? String(start) : localDate(new Date(start), zone));
    },
    canBeDeleted: async () => true,
    blank: `title = '', all_day = false, starts_at = null, ends_at = null, start_date = null, end_date = null,
      location = null, notes = null, participant_ids = '{}', group_ids = '{}', tag_ids = '{}', recurrence = null,
      health_person_id = null, source_kind = null, source_id = null`,
    // As exceções vão junto, cada uma com a própria marca.
    afterDelete: async (client, writer, entityId, now) => {
      const { rows } = await client.query<{ id: string }>(
        'select id from event_exception where event_id = $1 and deleted_at is null order by id',
        [entityId],
      );
      for (const { id } of rows) await erase(client, writer, 'event_exception', id, now);
      await eraseRemindersOf(client, writer, entityId, now);
    },
  },
  event_exception: {
    table: 'event_exception',
    fields: EXCEPTION_FIELDS,
    canWrite: () => true,
    canDelete: () => true,
    authorize: async (client, writer, entityId, { exists, values }) => {
      const parent = exists
        ? await client.query<{ event_id: string }>('select event_id from event_exception where id = $1', [entityId])
        : null;
      const parentId = parent?.rows[0]?.event_id ?? (typeof values.event_id === 'string' ? values.event_id : null);
      if (parentId && (await isHealthEvent(client, parentId))) return false;
      if (writer.role !== 'child') return true;
      const { rows } = exists
        ? await client.query<{ event_id: string }>('select event_id from event_exception where id = $1', [entityId])
        : await client.query<{ event_id: string }>(
            'select id as event_id from event where id = $1 and deleted_at is null',
            [values.event_id ?? null],
          );
      // Sem evento vivo, quem recusa é o `check`.
      if (!rows[0]) return true;
      return canWriteEvent(writer, { createdByActor: await createdBy(client, rows[0].event_id, writer) });
    },
    required: ['event_id', 'occurrence_date', 'cancelled'],
    creation: ['event_id', 'occurrence_date'],
    defaults: async (_client, values) => {
      values.cancelled ??= false;
    },
    prune: async () => [],
    // Uma por evento e data; o evento e a data não mudam.
    check: async (client, entityId, values) => {
      const { rows } = await client.query<ExceptionRow>(
        `select event_id, occurrence_date::text as occurrence_date, starts_at, ends_at,
           start_date::text as start_date, end_date::text as end_date from event_exception where id = $1`,
        [entityId],
      );
      const row = rows[0];
      const sentEvent = values.event_id as string | undefined;
      if (row && sentEvent !== undefined && sentEvent.toLowerCase() !== row.event_id) return false;
      if (row && values.occurrence_date !== undefined && values.occurrence_date !== row.occurrence_date) return false;
      const eventId = row?.event_id ?? sentEvent;
      const event = await client.query<{ deleted_at: Date | null; recurrence: Recurrence | null }>(
        'select deleted_at, recurrence from event where id = $1',
        [eventId],
      );
      if (!event.rows[0]) return false;
      if (event.rows[0].deleted_at) return 'deleted';
      // A série pode ter deixado de repetir: a exceção que já existe fica, uma nova não entra.
      if (!row && !event.rows[0].recurrence) return false;
      const after = <K extends keyof ExceptionRow>(field: K) =>
        (values[field] === undefined ? (row?.[field] ?? null) : values[field]) as ExceptionRow[K] | null;
      // O horário sobreposto vem em par.
      const [start, end] = [after('starts_at'), after('ends_at')];
      const [first, last] = [after('start_date'), after('end_date')];
      if (!start !== !end || !first !== !last) return false;
      if (start && (first || new Date(end!) <= new Date(start))) return false;
      if (first && String(last) < String(first)) return false;
      if (row) return true;
      const clash = await client.query(
        'select 1 from event_exception where event_id = $1 and occurrence_date = $2 and deleted_at is null',
        [eventId, values.occurrence_date],
      );
      return !clash.rowCount;
    },
    canBeDeleted: async () => true,
    // O evento e a data ficam na marca.
    blank: `cancelled = false, title = null, starts_at = null, ends_at = null, start_date = null, end_date = null,
      location = null, notes = null`,
    afterDelete: async () => {},
  },
  reminder: {
    table: 'reminder',
    fields: REMINDER_FIELDS,
    // Quem decide é o `authorize`: depende de quem criou e de quem é avisado.
    canWrite: () => true,
    canDelete: (writer) => writer.role !== 'child',
    authorize: async (client, writer, entityId, { op, exists, values }) => {
      const row = exists ? await reminderOf(client, entityId) : undefined;
      // O de validade é da casa: não se cria nem se apaga, e só mudam os avisados e a pausa.
      if (!row && values.origin === 'expiry') return false;
      // O de remédio vive e morre com o remédio.
      if (row?.origin === 'medication' && op === 'delete') return false;
      if (row?.origin === 'expiry') {
        const open = ['recipient_user_ids', 'active'];
        if (op === 'delete' || Object.keys(values).some((field) => !open.includes(field))) return false;
      }
      return canWriteReminder(writer, {
        exists,
        visible: row !== undefined && (await reachesReminder(client, writer, row)),
        recipients: values.recipient_user_ids as string[] | undefined,
      });
    },
    required: ['recipient_user_ids', 'origin', 'timezone', 'active'],
    creation: ['recipient_user_ids', 'origin'],
    defaults: async (_client, values) => {
      values.timezone ??= HOME_TIMEZONE;
      values.active ??= true;
    },
    prune: async (client, values, _writer, _now, entityId) => {
      const adjusted: string[] = [];
      const set = (field: string, value: Value) => {
        values[field] = value;
        adjusted.push(field);
      };
      // O reforço e a pessoa do lembrete de remédio novo são da casa.
      if (values.origin === 'medication' && typeof values.linked_id === 'string') {
        const known = await client.query('select 1 from reminder where id = $1', [entityId]);
        if (!known.rowCount) {
          set('followup_minutes', FOLLOWUP_MINUTES);
          set('subject_person_id', await medicationPerson(client, values.linked_id));
        }
      }
      // O de remédio toca sempre, com a chave no fuso da casa: celular em viagem e pausa não mudam isso.
      const medicationReminder = values.origin === 'medication' || (await reminderOf(client, entityId))?.origin === 'medication';
      if (medicationReminder) {
        if (values.timezone !== undefined && values.timezone !== HOME_TIMEZONE) set('timezone', HOME_TIMEZONE);
        if (values.active === false) set('active', true);
      }
      // Uma vez ou repetido: o que chega anula o outro.
      if (typeof values.fires_at === 'string') {
        for (const field of ['time_of_day', 'start_date', 'recurrence']) set(field, null);
      } else if (values.recurrence) {
        set('fires_at', null);
      }
      const rule = values.recurrence as Recurrence | null | undefined;
      if (rule) {
        const kept = canonical(rule);
        if (!isDeepStrictEqual(kept, rule)) set('recurrence', kept);
      }
      // O avisado que não existe mais sai da lista.
      const ids = values.recipient_user_ids as string[] | undefined;
      if (ids) {
        const { rows } = await client.query<{ id: string }>(
          `select u.id from "user" u join person p on p.id = u.person_id
           where u.id = any($1::uuid[]) and p.deleted_at is null`,
          [ids],
        );
        const alive = new Set(rows.map((row) => row.id));
        const kept = [...new Set(ids.map((id) => id.toLowerCase()))].filter((id) => alive.has(id));
        if (kept.join() !== ids.join()) set('recipient_user_ids', kept);
      }
      if (typeof values.subject_person_id === 'string') {
        const gone = await client.query('select 1 from person where id = $1 and deleted_at is not null', [
          values.subject_person_id,
        ]);
        if (gone.rowCount) set('subject_person_id', null);
      }
      return adjusted;
    },
    // As regras valem para a linha como vai ficar.
    check: async (client, entityId, values, _now, writer) => {
      const { rows } = await client.query<ReminderShape>(
        `select title, origin, linked_kind, linked_id, recipient_user_ids, fires_at, time_of_day::text as time_of_day,
           start_date::text as start_date, recurrence, lead_minutes, timezone from reminder where id = $1`,
        [entityId],
      );
      const row = rows[0];
      const after = <K extends keyof ReminderShape>(field: K) =>
        (values[field] === undefined ? (row?.[field] ?? null) : values[field]) as ReminderShape[K] | null;
      // De onde o lembrete vem não muda.
      if (row) {
        for (const field of ['origin', 'linked_kind', 'linked_id'] as const) {
          const sent = values[field];
          if (sent !== undefined && String(sent).toLowerCase() !== String(row[field])) return false;
        }
      }
      const recipients = after('recipient_user_ids') ?? [];
      if (!recipients.length) return false;
      if (!validZone(after('timezone') ?? HOME_TIMEZONE)) return false;
      if (typeof values.subject_person_id === 'string') {
        const subject = await client.query('select 1 from person where id = $1', [values.subject_person_id]);
        if (!subject.rowCount) return false;
      }
      const origin = after('origin');
      const once = after('fires_at') !== null;
      const rule = after('recurrence');
      const parts = [after('time_of_day'), after('start_date'), rule];
      if (origin === 'manual') {
        if (!after('title') || after('linked_kind') || after('linked_id') || after('lead_minutes') !== null) return false;
        if (once ? parts.some((part) => part !== null) : parts.some((part) => part === null)) return false;
        if (rule && !validRule(rule, String(after('start_date')))) return false;
      } else {
        if (after('title') !== null || once || parts.some((part) => part !== null) || !after('linked_id')) return false;
        if (origin === 'expiry') {
          const kind = after('linked_kind');
          if ((kind !== 'document' && kind !== 'vaccination') || after('lead_minutes') !== null) return false;
        } else if (after('linked_kind') !== origin || after('lead_minutes') === null) return false;
        if (origin === 'medication' && after('lead_minutes') !== 0) return false;
      }
      if (origin === 'medication') {
        const medication = await client.query<{ person_id: string | null; deleted_at: Date | null }>(
          'select person_id, deleted_at from medication where id = $1',
          [after('linked_id')],
        );
        const found = medication.rows[0];
        if (!found) return false;
        if (found.deleted_at) return 'deleted';
        if (healthId('medication_reminder', String(after('linked_id'))) !== entityId.toLowerCase()) return false;
        if (values.subject_person_id !== undefined && String(values.subject_person_id).toLowerCase() !== found.person_id) {
          return false;
        }
        const allowed = await medicationRecipients(client, writer, found.person_id!);
        const before = new Set(row?.recipient_user_ids);
        return recipients.every((id) => before.has(id) || allowed.includes(id.toLowerCase()));
      }
      // O de validade nasce na casa (`syncExpiryReminder`), nunca aqui.
      if (!row && (origin === 'event' || origin === 'task')) {
        const item = await client.query<{ deleted_at: Date | null }>(
          // `origin` aqui só pode ser um destes dois (contrato e teste acima).
          `select deleted_at from ${origin === 'event' ? 'event' : 'task'} where id = $1`,
          [after('linked_id')],
        );
        if (!item.rows[0]) return false;
        if (item.rows[0].deleted_at) return 'deleted';
        const clash = await client.query(
          'select 1 from reminder where linked_id = $1 and created_by = $2 and deleted_at is null',
          [after('linked_id'), writer.userId],
        );
        if (clash.rowCount) return false;
      }
      // Só quem entra é conferido: quem já era continua, mesmo desativado.
      const kept = new Set(row?.recipient_user_ids);
      const added = recipients.filter((id) => !kept.has(id));
      if (!added.length) return true;
      const users = await client.query<{ id: string; role: Me['role'] }>(
        'select id, role from "user" where id = any($1::uuid[]) and active',
        [added],
      );
      if (users.rowCount !== added.length) return false;
      // Evento de consulta ou exame: só quem vê a saúde da pessoa avisa e é avisado (ADR 0019).
      if (origin === 'event') {
        const owner = await client.query<{ health_person_id: string | null }>(
          'select health_person_id from event where id = $1',
          [after('linked_id')],
        );
        const personId = owner.rows[0]?.health_person_id;
        if (personId) {
          if (!(await seenPeople(client, writer, [personId])).has(personId)) return false;
          const [person] = await healthPeople(client).then((all) => all.filter((one) => one.id === personId));
          if (!person) return false;
          const seen = await client.query<{ id: string; role: Me['role']; person_id: string }>(
            'select id, role, person_id from "user" where id = any($1::uuid[])',
            [added],
          );
          const all = seen.rows.every((user) =>
            canSeeHealth({ role: user.role, user_id: user.id, person_id: user.person_id }, person),
          );
          if (!all) return false;
        }
      }
      // Aviso de vacina: só é avisado quem vê a saúde da pessoa (ADR 0019).
      if (origin === 'expiry' && after('linked_kind') === 'vaccination') {
        const { rows: seen } = await client.query<{ role: Me['role']; user_id: string; person_id: string; guardians: string[]; subject: string }>(
          `select u.role, u.id as user_id, u.person_id, p.guardian_user_ids as guardians, p.id as subject from vaccination v
           join person p on p.id = v.person_id join "user" u on u.id = any($2::uuid[]) where v.id = $1`,
          [after('linked_id'), added],
        );
        return (
          seen.length === added.length &&
          seen.every((user) => canSeeHealth(user, { id: user.subject, guardian_user_ids: user.guardians }))
        );
      }
      if (origin === 'expiry') return users.rows.every(canWriteDocuments);
      if (origin !== 'task') return true;
      // Só é avisado quem pode ver o item. Evento, todos veem na F1.
      const assignee = (await assigneeOf(client, after('linked_id')!))!;
      for (const user of users.rows) {
        if (!canSeeTask(user, assignee, await mineOf(client, user.id))) return false;
      }
      return true;
    },
    canBeDeleted: async () => true,
    // A origem fica na marca: não é conteúdo.
    blank: `title = null, subject_person_id = null, recipient_user_ids = '{}', linked_kind = null, linked_id = null,
      fires_at = null, time_of_day = null, start_date = null, recurrence = null, lead_minutes = null, active = false,
      followup_minutes = null`,
    afterDelete: async (client, writer, entityId, now) => {
      const { rows } = await client.query<{ id: string }>(
        'select id from reminder_ack where reminder_id = $1 and deleted_at is null order by id',
        [entityId],
      );
      for (const { id } of rows) await erase(client, writer, 'reminder_ack', id, now);
    },
  },
  reminder_ack: {
    table: 'reminder_ack',
    fields: ACK_FIELDS,
    canWrite: () => true,
    // Só acréscimo: sai junto com o lembrete.
    canDelete: () => false,
    authorize: async (client, writer, _entityId, { values }) => {
      const reminder = await reminderOf(client, values.reminder_id as string | undefined);
      // Sem lembrete vivo, quem recusa é o `check`.
      return !reminder || reminder.deleted_at !== null || reachesReminder(client, writer, reminder);
    },
    required: ['reminder_id', 'occurrence_at', 'action'],
    creation: ['reminder_id', 'occurrence_at', 'action'],
    defaults: async () => {},
    // Quem marcou e quando é a casa que diz.
    prune: async (_client, values, writer, now) => {
      values.user_id = writer.userId;
      values.at = now.toISOString();
      return ['user_id', 'at'];
    },
    check: async (client, entityId, values) => {
      if ((await client.query('select 1 from reminder_ack where id = $1', [entityId])).rowCount) return false;
      const reminder = await reminderOf(client, values.reminder_id as string);
      if (!reminder) return false;
      return reminder.deleted_at ? 'deleted' : true;
    },
    canBeDeleted: async () => false,
    // O lembrete e a ocorrência ficam na marca.
    blank: `user_id = null, action = null, at = null`,
    afterDelete: async () => {},
  },
  document_type: {
    table: 'document_type',
    fields: DOCUMENT_TYPE_FIELDS,
    canWrite: canWriteDocuments,
    canDelete: canDeleteDocumentType,
    required: ['name', 'notice_days'],
    creation: ['name'],
    defaults: async (_client, values) => {
      values.notice_days ??= 30;
      values.builtin = false;
    },
    // Quem diz o que é de fábrica é a casa.
    prune: async (_client, values) => {
      delete values.builtin;
      return [];
    },
    check: async (client, entityId, values) => {
      if (typeof values.name !== 'string') return true;
      // Tipo da carga inicial não se renomeia.
      const renamed = await client.query('select 1 from document_type where id = $1 and builtin and name <> $2', [
        entityId,
        values.name,
      ]);
      if (renamed.rowCount) return false;
      const clash = await client.query(
        'select 1 from document_type where name_key = tag_key($1) and id <> $2 and deleted_at is null',
        [values.name, entityId],
      );
      return !clash.rowCount;
    },
    canBeDeleted: async (client, entityId) => {
      const kept = await client.query(
        `select 1 from document_type where id = $1 and builtin
         union all select 1 from document where type_id = $1 and deleted_at is null`,
        [entityId],
      );
      return !kept.rowCount;
    },
    blank: `name = '', notice_days = 30, builtin = false`,
    afterDelete: async () => {},
  },
  document: {
    table: 'document',
    fields: DOCUMENT_FIELDS,
    canWrite: canWriteDocuments,
    canDelete: canWriteDocuments,
    required: ['person_ids', 'type_id'],
    creation: ['person_ids', 'type_id'],
    defaults: async () => {},
    // Recusar perderia o documento: o tipo apagado enquanto a mudança esperava vira "Outro".
    // No celular, o tipo criado sem rede também pode ter sido recusado, por nome repetido.
    // Uma pessoa apagada em outro lugar sai da lista, como no grupo, e o resto da mudança vale.
    prune: async (client, values, writer) => {
      const adjusted: string[] = [];
      if (typeof values.type_id === 'string') {
        const { rows } = await client.query<{ deleted_at: Date | null }>(
          'select deleted_at from document_type where id = $1',
          [values.type_id],
        );
        if (rows[0] ? rows[0].deleted_at : writer.deviceId) {
          values.type_id = OTHER_DOCUMENT_TYPE;
          adjusted.push('type_id');
        }
      }
      const people = values.person_ids as string[] | undefined;
      if (people) {
        const { rows } = await client.query<{ id: string }>(
          'select id from person where id = any($1::uuid[]) and deleted_at is not null',
          [people],
        );
        if (rows.length) {
          const gone = new Set(rows.map((row) => row.id));
          values.person_ids = people.filter((id) => !gone.has(id.toLowerCase()));
          adjusted.push('person_ids');
        }
      }
      return adjusted;
    },
    check: async (client, entityId, values) => {
      if (typeof values.type_id === 'string') {
        const type = await client.query('select 1 from document_type where id = $1', [values.type_id]);
        if (!type.rowCount) return false;
      }
      const people = values.person_ids as string[] | undefined;
      if (!people) return true;
      if (!people.length) {
        // Todas foram apagadas enquanto a mudança esperava. Novo, o documento morre com elas.
        // O que já existe continua onde está.
        const exists = await client.query('select 1 from document where id = $1', [entityId]);
        return exists.rowCount ? false : 'deleted';
      }
      return allMatch(client, 'select 1 from person where id = any($1::uuid[]) and deleted_at is null', people);
    },
    canBeDeleted: async () => true,
    blank: `person_ids = '{}', person_id = null, type_id = null, title = null, number = null, issued_on = null, expires_on = null,
      notice_days = null, notes = null`,
    // Os arquivos vão junto, cada anexo com a própria entrada.
    afterDelete: async (client, writer, entityId, now) => {
      const { rows } = await client.query<{ id: string }>(
        'select id from attachment where owner_id = $1 and deleted_at is null order by id',
        [entityId],
      );
      for (const { id } of rows) await erase(client, writer, 'attachment', id, now);
      await eraseRemindersOf(client, writer, entityId, now);
      await forgetInsurance(client, writer, entityId, now);
    },
  },
  attachment: {
    table: 'attachment',
    fields: ATTACHMENT_FIELDS,
    canWrite: canWriteDocuments,
    canDelete: canWriteDocuments,
    // O arquivo de uma consulta ou exame é da saúde da pessoa: só quem a vê o grava.
    authorize: async (client, writer, entityId, { exists, values }) => {
      const owner = exists
        ? (
            await client.query<{ owner_kind: string; owner_id: string }>(
              'select owner_kind, owner_id from attachment where id = $1',
              [entityId],
            )
          ).rows[0]
        : { owner_kind: String(values.owner_kind), owner_id: String(values.owner_id) };
      const personId = owner ? await healthOwnerPerson(client, owner.owner_kind, owner.owner_id) : null;
      return personId ? (await seenPeople(client, writer, [personId])).has(personId) : true;
    },
    required: ['owner_kind', 'owner_id', 'blob_id', 'name', 'position'],
    creation: ['owner_kind', 'owner_id', 'blob_id', 'name'],
    onlyNull: ['previous_blob_id'],
    defaults: async (client, values) => {
      if (values.position !== undefined) return;
      const { rows } = await client.query<{ next: number }>(
        'select coalesce(max(position) + 1, 0)::int as next from attachment where owner_id = $1 and deleted_at is null',
        [values.owner_id],
      );
      values.position = rows[0]!.next;
    },
    // Tipo, tamanho e versão anterior são a casa que diz. Trocar o arquivo guarda o atual.
    prune: async (client, values, writer, now, entityId) => {
      const { rows } = await client.query<{ blob_id: string; previous_blob_id: string | null }>(
        'select blob_id, previous_blob_id from attachment where id = $1',
        [entityId],
      );
      const row = rows[0];
      if (!row) delete values.previous_blob_id;
      const adjusted: string[] = [];
      if (typeof values.blob_id === 'string') {
        const blob = await client.query<{ mime: string; size: number }>('select mime, size from blob where sha256 = $1', [
          values.blob_id,
        ]);
        if (blob.rows[0]) {
          Object.assign(values, blob.rows[0]);
          adjusted.push('mime', 'size');
        }
        if (row && row.blob_id !== values.blob_id) {
          values.previous_blob_id = row.blob_id;
          values.replaced_at = now.toISOString();
          adjusted.push('previous_blob_id', 'replaced_at');
          if (row.previous_blob_id) writer.released?.add(row.previous_blob_id);
          return adjusted;
        }
      }
      // Apagar a versão anterior.
      if (row && values.previous_blob_id === null) {
        values.replaced_at = null;
        adjusted.push('replaced_at');
        if (row.previous_blob_id) writer.released?.add(row.previous_blob_id);
      }
      return adjusted;
    },
    check: async (client, entityId, values) => {
      if (typeof values.blob_id === 'string') {
        const blob = await client.query('select 1 from blob where sha256 = $1', [values.blob_id]);
        if (!blob.rowCount) return false;
      }
      const { rows } = await client.query<{ owner_kind: string; owner_id: string }>(
        'select owner_kind, owner_id from attachment where id = $1',
        [entityId],
      );
      const row = rows[0];
      // O anexo não muda de item.
      if (row) {
        const kind = values.owner_kind ?? row.owner_kind;
        const owner = values.owner_id ?? row.owner_id;
        return kind === row.owner_kind && String(owner).toLowerCase() === row.owner_id;
      }
      const table = ['appointment', 'exam', 'vaccination'].includes(String(values.owner_kind))
        ? String(values.owner_kind)
        : 'document';
      const document = await client.query<{ deleted_at: Date | null }>(`select deleted_at from ${table} where id = $1`, [
        values.owner_id,
      ]);
      if (!document.rows[0]) return false;
      return document.rows[0].deleted_at ? 'deleted' : true;
    },
    canBeDeleted: async () => true,
    // O documento fica na marca: uma abertura feita antes ainda entra no histórico dele.
    blank: `blob_id = null, name = null, position = null, mime = null, size = null, previous_blob_id = null,
      replaced_at = null`,
    beforeErase: async (client, writer, entityId) => {
      const { rows } = await client.query<{ blob_id: string; previous_blob_id: string | null }>(
        'select blob_id, previous_blob_id from attachment where id = $1',
        [entityId],
      );
      for (const sha256 of [rows[0]?.blob_id, rows[0]?.previous_blob_id]) if (sha256) writer.released?.add(sha256);
    },
    afterDelete: async (client, writer, entityId, now) => {
      const { rows } = await client.query<{ id: string }>(
        'select id from keep_offline where attachment_id = $1 and deleted_at is null order by id',
        [entityId],
      );
      for (const { id } of rows) await erase(client, writer, 'keep_offline', id, now);
    },
  },
  keep_offline: {
    table: 'keep_offline',
    fields: KEEP_OFFLINE_FIELDS,
    canWrite: canWriteDocuments,
    canDelete: canWriteDocuments,
    // Cada um mexe só na própria marca (ADR 0040), e só no arquivo que pode ver.
    authorize: async (client, writer, entityId, { exists, values }) => {
      if (!exists) {
        const attachment = (
          await client.query<{ owner_kind: string; owner_id: string }>(
            'select owner_kind, owner_id from attachment where id = $1',
            [values.attachment_id ?? null],
          )
        ).rows[0];
        const personId = attachment ? await healthOwnerPerson(client, attachment.owner_kind, attachment.owner_id) : null;
        return personId ? (await seenPeople(client, writer, [personId])).has(personId) : true;
      }
      const own = await client.query('select 1 from keep_offline where id = $1 and user_id = $2', [
        entityId,
        writer.userId,
      ]);
      return own.rowCount === 1;
    },
    required: ['attachment_id'],
    creation: ['attachment_id'],
    defaults: async () => {},
    prune: async (client, values, writer, _now, entityId) => {
      const row = await client.query('select 1 from keep_offline where id = $1', [entityId]);
      if (row.rowCount) return [];
      values.user_id = writer.userId;
      return ['user_id'];
    },
    check: async (client, entityId, values) => {
      const { rows } = await client.query<{ attachment_id: string }>(
        'select attachment_id from keep_offline where id = $1',
        [entityId],
      );
      if (rows[0]) return String(values.attachment_id).toLowerCase() === rows[0].attachment_id;
      const attachment = await client.query<{ deleted_at: Date | null }>(
        'select deleted_at from attachment where id = $1',
        [values.attachment_id],
      );
      if (!attachment.rows[0]) return false;
      if (attachment.rows[0].deleted_at) return 'deleted';
      const clash = await client.query(
        'select 1 from keep_offline where attachment_id = $1 and user_id = $2 and deleted_at is null',
        [values.attachment_id, values.user_id],
      );
      return !clash.rowCount;
    },
    canBeDeleted: async () => true,
    blank: `attachment_id = null`,
    afterDelete: async () => {},
  },
};

/**
 * Quem é avisado da validade, pessoa por pessoa: o próprio adulto; senão os responsáveis; senão
 * quem gravou. O aviso de um documento de várias pessoas vai à união deles.
 */
async function expiryRecipients(client: pg.PoolClient, writer: Writer, personIds: string[]): Promise<string[]> {
  const adults = `from "user" u where u.active and u.role in ('admin', 'member')`;
  const told = new Set<string>();
  for (const personId of personIds) {
    const own = await client.query<{ id: string }>(`select u.id ${adults} and u.person_id = $1`, [personId]);
    let ids = own.rows.map((row) => row.id);
    if (!ids.length) {
      const guardians = await client.query<{ id: string }>(
        `select u.id ${adults} and u.id in (select unnest(guardian_user_ids) from person where id = $1) order by u.id`,
        [personId],
      );
      ids = guardians.rows.map((row) => row.id);
    }
    if (!ids.length && writer.userId) ids = [writer.userId];
    for (const id of ids) told.add(id);
  }
  return [...told].sort();
}

/**
 * O lembrete de validade do documento (docs/07-lembretes.md): um por documento, sem dono, criado
 * quando ele tem validade. Os avisados só se refazem se o documento muda de pessoa. Sem validade,
 * o lembrete fica, sem toque.
 */
async function syncExpiryReminder(
  client: pg.PoolClient,
  writer: Writer,
  documentId: string,
  moved: boolean,
  now: Date,
): Promise<void> {
  const { rows } = await client.query<{ person_ids: string[]; expires_on: string | null }>(
    'select person_ids, expires_on::text as expires_on from document where id = $1',
    [documentId],
  );
  const { person_ids: personIds, expires_on: expiresOn } = rows[0]!;
  const personId = personIds[0]!;
  const current = await client.query<{ id: string }>(
    `select id from reminder where linked_id = $1 and origin = 'expiry' and deleted_at is null`,
    [documentId],
  );
  const id = current.rows[0]?.id;
  if (id ? !moved : !expiresOn) return;
  const recipients = await expiryRecipients(client, writer, personIds);
  if (!recipients.length) return;
  const values: Values = { subject_person_id: personId, recipient_user_ids: recipients };
  if (!id) {
    Object.assign(values, {
      origin: 'expiry',
      linked_kind: 'document',
      linked_id: documentId,
      timezone: HOME_TIMEZONE,
      active: true,
    });
  }
  const columns = Object.keys(values);
  const reminderId = id ?? uuidv7();
  const seq = await record(client, writer, 'reminder', reminderId, 'upsert', columns, now);
  const versions = JSON.stringify(Object.fromEntries(columns.map((column) => [column, seq])));
  const params = [reminderId, versions, now, ...Object.values(values)];
  if (id) {
    const sets = columns.map((column, i) => `${column} = $${i + 4}`).join(', ');
    await client.query(
      `update reminder set ${sets}, versions = versions || $2::jsonb, updated_at = $3 where id = $1`,
      params,
    );
    await grantAcks(client, writer, id, now);
  } else {
    const holes = columns.map((_, i) => `$${i + 4}`).join(', ');
    await client.query(
      `insert into reminder (id, versions, created_at, updated_at, ${columns.join(', ')})
       values ($1, $2::jsonb, $3, $3, ${holes})`,
      params,
    );
  }
}

interface ReminderShape {
  title: string | null;
  origin: 'manual' | 'event' | 'task' | 'expiry' | 'medication';
  linked_kind: string | null;
  linked_id: string | null;
  recipient_user_ids: string[];
  fires_at: Date | null;
  time_of_day: string | null;
  start_date: string | null;
  recurrence: Recurrence | null;
  lead_minutes: number | null;
  timezone: string;
}

async function reminderOf(client: pg.PoolClient, id: string | undefined) {
  if (!id) return undefined;
  const { rows } = await client.query<
    Audienced & { deleted_at: Date | null; origin: ReminderShape['origin']; subject_person_id: string | null }
  >(
    'select created_by, recipient_user_ids, deleted_at, origin, subject_person_id from reminder where id = $1',
    [id],
  );
  return rows[0];
}

/** Os avisos de um evento, tarefa ou documento apagados vão junto. */
async function eraseRemindersOf(client: pg.PoolClient, writer: Writer, itemId: string, now: Date): Promise<void> {
  const { rows } = await client.query<{ id: string }>(
    'select id from reminder where linked_id = $1 and deleted_at is null order by id',
    [itemId],
  );
  for (const { id } of rows) await erase(client, writer, 'reminder', id, now);
}

/** Pessoa apagada: os lembretes sobre ela somem, e ela sai dos avisados dos outros. */
async function forgetInReminders(client: pg.PoolClient, writer: Writer, personId: string, now: Date): Promise<void> {
  const about = await client.query<{ id: string }>(
    'select id from reminder where subject_person_id = $1 and deleted_at is null order by id',
    [personId],
  );
  for (const { id } of about.rows) await erase(client, writer, 'reminder', id, now);
  const { rows } = await client.query<{
    id: string;
    user_id: string;
    alone: boolean;
    document_id: string | null;
    origin: ReminderShape['origin'];
  }>(
    `select r.id, u.id as user_id, cardinality(r.recipient_user_ids) = 1 as alone, r.origin,
       case when r.linked_kind = 'document' then r.linked_id end as document_id from reminder r
     join "user" u on u.id = any(r.recipient_user_ids)
     where u.person_id = $1 and r.deleted_at is null order by r.id`,
    [personId],
  );
  for (const { id, user_id: userId, alone, document_id: documentId, origin } of rows) {
    // O de validade não fica sem ninguém: os avisados são refeitos.
    if (alone && documentId) await syncExpiryReminder(client, writer, documentId, true, now);
    else if (alone && origin !== 'medication') await erase(client, writer, 'reminder', id, now);
    else await removeFrom(client, writer, 'reminder', 'recipient_user_ids', id, userId, now);
  }
}

/** Mudaram os avisados: as marcas antigas voltam ao registro (docs/05-sync.md). */
async function grantAcks(client: pg.PoolClient, writer: Pick<Writer, 'userId' | 'deviceId'>, reminderId: string, now: Date): Promise<void> {
  const { rows } = await client.query<{ id: string }>(
    'select id from reminder_ack where reminder_id = $1 and deleted_at is null order by id',
    [reminderId],
  );
  for (const { id } of rows) await record(client, writer, 'reminder_ack', id, 'grant', [], now);
}

const HOME_TIMEZONE = 'America/Sao_Paulo';

const TIME_COLUMNS = `all_day, starts_at, ends_at, start_date::text as start_date, end_date::text as end_date,
  timezone, recurrence`;

interface EventTimes {
  all_day: boolean;
  starts_at: Date | null;
  ends_at: Date | null;
  start_date: string | null;
  end_date: string | null;
  timezone: string;
  recurrence: Recurrence | null;
}

interface ExceptionRow {
  event_id: string;
  occurrence_date: string;
  starts_at: Date | null;
  ends_at: Date | null;
  start_date: string | null;
  end_date: string | null;
}

/** Fuso conhecido pela base oficial (tzdb). */
function validZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** A data do instante no fuso: é a base da repetição. A casa não calcula ocorrências. */
const localDate = (instant: Date, timeZone: string): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(instant);

/** A pessoa dona de um arquivo de consulta ou exame; nulo se o dono é um documento. */
async function healthOwnerPerson(client: pg.PoolClient, kind: string, ownerId: string): Promise<string | null> {
  if (kind !== 'appointment' && kind !== 'exam' && kind !== 'vaccination') return null;
  const { rows } = await client.query<{ person_id: string | null }>(`select person_id from ${kind} where id = $1`, [
    ownerId,
  ]);
  return rows[0]?.person_id ?? null;
}

/** O evento nasceu de uma consulta ou exame. */
async function isHealthEvent(client: pg.PoolClient, eventId: string): Promise<boolean> {
  const { rowCount } = await client.query('select 1 from event where id = $1 and source_kind is not null', [eventId]);
  return rowCount === 1;
}

async function createdBy(client: pg.PoolClient, eventId: string, writer: Writer): Promise<boolean> {
  const { rowCount } = await client.query('select 1 from event where id = $1 and created_by = $2', [
    eventId,
    writer.userId,
  ]);
  return Boolean(rowCount);
}

/** O que não existe, ou foi apagado enquanto a mudança esperava, sai da lista de ids. */
async function keepAlive(
  client: pg.PoolClient,
  values: Values,
  field: string,
  table: 'tag' | 'person' | '"group"',
  set: (field: string, value: Value) => void,
): Promise<void> {
  const ids = values[field] as string[] | undefined;
  if (!ids?.length) return;
  const { rows } = await client.query<{ id: string }>(
    `select id from ${table} where id = any($1::uuid[]) and deleted_at is null`,
    [ids],
  );
  const alive = new Set(rows.map((row) => row.id));
  // Em minúsculas e sem repetir, como a casa guarda.
  const kept = [...new Set(ids.map((id) => id.toLowerCase()))].filter((id) => alive.has(id));
  if (kept.join() !== ids.join()) set(field, kept);
}

type ListField = 'tag_ids' | 'group_ids' | 'participant_ids' | 'recipient_user_ids' | 'person_ids';

/** Tira um id de uma lista numa linha, registrando a mudança para chegar aos celulares. */
async function removeFrom(
  client: pg.PoolClient,
  writer: Writer,
  entity: 'task' | 'event' | 'reminder' | 'document' | 'health_professional',
  field: ListField,
  rowId: string,
  gone: string,
  now: Date,
): Promise<void> {
  const seq = await record(client, writer, entity, rowId, 'upsert', [field], now);
  await client.query(
    `update ${entity} set ${field} = array_remove(${field}, $2::uuid),
       versions = versions || jsonb_build_object('${field}', $3::bigint), updated_at = $4
     where id = $1`,
    [rowId, gone, seq, now],
  );
}

async function removeFromAll(
  client: pg.PoolClient,
  writer: Writer,
  entity: 'task' | 'event',
  field: ListField,
  gone: string,
  now: Date,
): Promise<void> {
  const { rows } = await client.query<{ id: string }>(
    `select id from ${entity} where $1::uuid = any(${field}) and deleted_at is null order by id`,
    [gone],
  );
  for (const { id } of rows) await removeFrom(client, writer, entity, field, id, gone, now);
}

const WEEKDAYS = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'];

/** A regra como a casa guarda: sem chaves vazias, e os dias na ordem da semana. */
function canonical({ freq, interval, byweekday, until, count }: Recurrence): Recurrence {
  return {
    freq,
    interval,
    ...(byweekday?.length && { byweekday: WEEKDAYS.filter((day) => byweekday.includes(day)) }),
    ...(until && { until }),
    ...(count && { count }),
  };
}

const validRule = (rule: Recurrence, due: string): boolean =>
  (!rule.byweekday?.length || rule.freq === 'weekly') &&
  !(rule.until && rule.count) &&
  (!rule.until || rule.until >= due);

/**
 * Mudou quem é de um grupo: as tarefas dele voltam ao registro, para o celular de criança as
 * receber inteiras ou apagar (docs/05-sync.md).
 */
async function grantGroupTasks(client: pg.PoolClient, writer: Writer, groupId: string, now: Date): Promise<void> {
  const { rows } = await client.query<{ id: string }>(
    'select id from task where assignee_group_id = $1 and deleted_at is null order by id',
    [groupId],
  );
  for (const { id } of rows) {
    await record(client, writer, 'task', id, 'grant', [], now);
    await grantCompletions(client, writer, id, now);
  }
}

/** Mudou quem vê a tarefa: as conclusões antigas voltam ao registro (docs/05-sync.md). */
async function grantCompletions(client: pg.PoolClient, writer: Writer, taskId: string, now: Date): Promise<void> {
  const { rows } = await client.query<{ id: string }>(
    'select id from task_completion where task_id = $1 and deleted_at is null order by id',
    [taskId],
  );
  for (const { id } of rows) await record(client, writer, 'task_completion', id, 'grant', [], now);
}

/** O item e o favorito não mudam de lista, e não entram numa lista apagada. */
async function checkInList(
  client: pg.PoolClient,
  table: 'list_item' | 'list_favorite',
  entityId: string,
  values: Values,
): Promise<boolean | 'deleted'> {
  const { rows } = await client.query<{ list_id: string }>(`select list_id from ${table} where id = $1`, [entityId]);
  const current = rows[0]?.list_id;
  const sent = values.list_id as string | undefined;
  if (current) return sent === undefined || sent.toLowerCase() === current;
  const list = await client.query<{ deleted_at: Date | null }>('select deleted_at from list where id = $1', [sent]);
  if (!list.rows[0]) return false;
  return list.rows[0].deleted_at ? 'deleted' : true;
}

/** Soma 1 no favorito de mesmo texto do item. Só a casa soma (ADR 0038). */
async function countUse(client: pg.PoolClient, writer: Writer, itemId: string, now: Date): Promise<void> {
  const { rows } = await client.query<{ id: string }>(
    `select f.id from list_favorite f join list_item i on i.list_id = f.list_id and i.text_key = f.text_key
     where i.id = $1 and f.deleted_at is null`,
    [itemId],
  );
  for (const { id } of rows) {
    const seq = await record(client, writer, 'list_favorite', id, 'upsert', ['use_count'], now);
    await client.query(
      `update list_favorite set use_count = use_count + 1,
         versions = versions || jsonb_build_object('use_count', $2::bigint), updated_at = $3
       where id = $1`,
      [id, seq, now],
    );
  }
}

/** Grava a marca de exclusão e limpa o conteúdo (ADR 0028). */
async function erase(client: pg.PoolClient, writer: Writer, entity: EntityName, entityId: string, now: Date) {
  const spec = SPECS[entity];
  await record(client, writer, entity, entityId, 'delete', [], now);
  await spec.beforeErase?.(client, writer, entityId);
  await client.query(
    `update ${spec.table} set ${spec.blank}, versions = '{}', deleted_at = $2, deleted_by = $3,
       updated_at = $2 where id = $1`,
    [entityId, now, writer.userId],
  );
  await spec.afterDelete(client, writer, entityId, now);
}

/** Lista que não é de compras não chega a criança. Lembrete, só a quem o vê. */
async function audienceOf(client: pg.PoolClient, entity: EntityName, entityId: string): Promise<Audience> {
  if (entity === 'reminder') {
    const reminder = (await reminderOf(client, entityId))!;
    const creator = reminder.created_by ? [reminder.created_by] : [];
    const health =
      reminder.origin === 'medication' && reminder.subject_person_id
        ? await healthAudience(client, [reminder.subject_person_id])
        : [];
    return { only: [...new Set([...creator, ...reminder.recipient_user_ids, ...health])] };
  }
  if (entity === 'reminder_ack') {
    const { rows } = await client.query<{ reminder_id: string; user_id: string; action: string }>(
      'select reminder_id, user_id, action from reminder_ack where id = $1',
      [entityId],
    );
    // Dispensar é pessoal: acorda só os outros celulares de quem dispensou.
    if (rows[0]!.action === 'dismissed') return { only: [rows[0]!.user_id] };
    return audienceOf(client, 'reminder', rows[0]!.reminder_id);
  }
  if (['person', 'group', 'tag', 'event', 'event_exception'].includes(entity)) return 'all';
  if (entity === 'attachment') {
    const { rows } = await client.query<{ owner_kind: string; owner_id: string }>(
      'select owner_kind, owner_id from attachment where id = $1',
      [entityId],
    );
    const personId = rows[0] ? await healthOwnerPerson(client, rows[0].owner_kind, rows[0].owner_id) : null;
    return personId ? { only: await healthAudience(client, [personId]) } : 'adults';
  }
  if (entity === 'document' || entity === 'document_type') return 'adults';
  // A ficha é de todos os adultos. O perfil e os profissionais, só de quem vê a saúde da pessoa.
  if (entity === 'emergency_card') return 'adults';
  // Consulta e exame são de quem vê a saúde da pessoa; o evento que geram vai a todos, mascarado.
  if (entity === 'appointment' || entity === 'exam' || entity === 'vaccination') return 'all';
  if (entity === 'medication' || entity === 'dose') {
    const personId = await (entity === 'dose' ? dosePerson : medicationPerson)(client, entityId);
    return { only: personId ? await healthAudience(client, [personId]) : [] };
  }
  if (entity === 'health_profile' || entity === 'health_professional') {
    return { only: await healthAudience(client, await storedPeople(client, entity, entityId)) };
  }
  if (entity === 'keep_offline') {
    const { rows } = await client.query<{ user_id: string }>('select user_id from keep_offline where id = $1', [
      entityId,
    ]);
    return { only: [rows[0]!.user_id] };
  }
  if (entity === 'task') return childrenOf(client, entityId);
  if (entity === 'task_completion') {
    const { rows } = await client.query<{ task_id: string }>('select task_id from task_completion where id = $1', [
      entityId,
    ]);
    return childrenOf(client, rows[0]!.task_id);
  }
  const list = entity === 'list' ? '$1' : `(select list_id from ${entity} where id = $1)`;
  const { rows } = await client.query<{ kind: ListKind }>(`select kind from list where id = ${list}`, [entityId]);
  return rows[0]?.kind === 'other' ? 'adults' : 'all';
}

/** Condição para `delete from blob b`: nada vivo usa o arquivo (a marca de exclusão fica sem hash). */
export const UNUSED_BLOB = `not exists (select 1 from person p where p.photo_sha256 = b.sha256)
  and not exists (select 1 from attachment a where a.blob_id = b.sha256 or a.previous_blob_id = b.sha256)`;

/** Tira o registro dos blobs que ninguém mais usa e diz o que sai do disco. Chamar com `lockSync`. */
async function release(client: pg.PoolClient, hashes: Iterable<string>): Promise<string[]> {
  const removed: string[] = [];
  for (const sha256 of hashes) {
    const { rows } = await client.query<{ thumb_sha256: string | null }>(
      `delete from blob b where b.sha256 = $1 and ${UNUSED_BLOB} returning thumb_sha256`,
      [sha256],
    );
    if (rows[0]) {
      removed.push(sha256);
      if (rows[0].thumb_sha256) removed.push(rows[0].thumb_sha256);
      continue;
    }
    // O arquivo fica (é foto de perfil), mas sem anexo não há miniatura.
    const miniature = await client.query<{ thumb_sha256: string }>(
      `select thumb_sha256 from blob where sha256 = $1 and thumb_sha256 is not null
       and not exists (select 1 from attachment where blob_id = $1 or previous_blob_id = $1)`,
      [sha256],
    );
    if (!miniature.rows[0]) continue;
    await client.query('update blob set thumb_sha256 = null where sha256 = $1', [sha256]);
    removed.push(miniature.rows[0].thumb_sha256);
  }
  return removed;
}

async function record(
  client: pg.PoolClient,
  writer: Pick<Writer, 'userId' | 'deviceId'>,
  entity: EntityName | 'user',
  entityId: string,
  op: 'upsert' | 'delete' | 'grant',
  fields: string[],
  now: Date,
): Promise<number> {
  const { rows } = await client.query<{ seq: string }>(
    `insert into change_log (entity, entity_id, op, fields, user_id, device_id, at)
     values ($1, $2, $3, $4, $5, $6, $7) returning seq`,
    [entity, entityId, op, fields, writer.userId, writer.deviceId, now],
  );
  // O pg devolve bigint como texto.
  return Number(rows[0]!.seq);
}

/** Registra um usuário criado ou mudado, para a cópia dele chegar aos celulares. */
export async function recordUser(
  client: pg.PoolClient,
  userId: string,
  now: Date,
  fields: readonly string[] = USER_FIELDS,
): Promise<void> {
  await lockSync(client);
  const seq = await record(client, { userId: null, deviceId: null }, 'user', userId, 'upsert', [...fields], now);
  const versions = Object.fromEntries(fields.map((field) => [field, seq]));
  await client.query('update "user" set versions = versions || $2::jsonb where id = $1', [
    userId,
    JSON.stringify(versions),
  ]);
}

/** O único caminho de gravação do que sincroniza. Chamar dentro de uma transação. */
export async function applyChange(
  client: pg.PoolClient,
  author: Writer,
  change: EntityChange,
  now: Date,
): Promise<ApplyResult> {
  const { entity } = change;
  let { fields, baseVersions = {} } = change;
  // App até a versão 250: `person_id` vira `person_ids` (docs/05-sync.md). Antes de tudo, porque
  // `required` e `creation` olham o campo novo. Se vierem os dois, vale a lista.
  const legacy = entity === 'document' && 'person_id' in fields;
  if (legacy) {
    const { person_id: one, ...rest } = fields;
    fields = 'person_ids' in rest ? rest : { ...rest, person_ids: one === null ? null : [String(one)] };
    const { person_id: seen, ...bases } = baseVersions;
    baseVersions = 'person_ids' in bases || seen === undefined ? bases : { ...bases, person_ids: seen };
  }
  // App anterior à F1.9b: a quantidade vai para o fim do texto, e `quantity` fica nula (ADR 0045).
  const folded = await foldQuantity(client, change, fields);
  fields = folded.fields;
  const result = await applyOne(client, author, { ...change, fields, baseVersions }, now);
  if (legacy && result.status === 'accepted' && result.versions.person_ids !== undefined) {
    result.versions.person_id = result.versions.person_ids;
  }
  // O texto que o celular mandou não é o que ficou: sem versão, ele aceita o que vier pelo pull.
  if (folded.changed && result.status === 'accepted') {
    delete result.versions.text;
    delete result.versions.quantity;
  }
  return result;
}

/** O texto com a quantidade no fim, como a migração 0021 faz ("Leite" e "2" viram "Leite 2"). */
export const withQuantity = (text: string, quantity: string): string =>
  quantity.trim() ? `${text} ${quantity.trim()}` : text;

/** O app anterior à F1.9b ainda manda `quantity`: ela vai para o texto, e a coluna fica nula. */
async function foldQuantity(
  client: pg.PoolClient,
  { entity, entityId, op }: EntityChange,
  fields: EntityChange['fields'],
): Promise<{ fields: EntityChange['fields']; changed: boolean }> {
  if ((entity !== 'list_item' && entity !== 'list_favorite') || op !== 'upsert' || !('quantity' in fields)) {
    return { fields, changed: false };
  }
  const quantity = typeof fields.quantity === 'string' ? fields.quantity.trim() : '';
  if (!quantity) return { fields: { ...fields, quantity: null }, changed: false };
  let { text } = fields;
  if (typeof text !== 'string') {
    // Só a quantidade mudou: vai para o fim do texto que a casa tem. Na fila, como o `applyOne`.
    await lockSync(client);
    const { rows } = await client.query<{ text: string }>(
      `select text from ${SPECS[entity].table} where id = $1 and deleted_at is null`,
      [entityId],
    );
    text = rows[0]?.text;
  }
  // Sem texto (item novo sem texto, ou já apagado), quem responde é o `applyOne`.
  if (typeof text !== 'string' || !text) return { fields: { ...fields, quantity: null }, changed: false };
  return { fields: { ...fields, text: withQuantity(text, quantity), quantity: null }, changed: true };
}

async function applyOne(
  client: pg.PoolClient,
  author: Writer,
  { entity, entityId, op, fields, baseVersions = {} }: EntityChange,
  now: Date,
): Promise<ApplyResult> {
  const released = new Set<string>();
  const writer: Writer = { ...author, released };
  await lockSync(client);
  const spec = SPECS[entity];
  // O contrato aceita `urn:uuid:...` como UUID e o Postgres não: seria um erro 500.
  const contactIds = ((fields.emergency_contacts as EmergencyContact[] | undefined) ?? []).flatMap((contact) =>
    'person_id' in contact ? [contact.person_id] : [],
  );
  const ids = [
    ...Object.entries(fields).flatMap(([field, value]) => (/_ids?$/.test(field) ? [value].flat() : [])),
    ...contactIds,
  ];
  if ([entityId, ...ids].some((id) => /^urn:/i.test(String(id)))) return rejected('invalid');
  const allowed = op === 'delete' ? spec.canDelete(writer) : spec.canWrite(writer, fields);
  if (!allowed) return rejected('forbidden');

  const { rows } = await client.query<{ versions: Record<string, number>; deleted_at: Date | null }>(
    `select versions, deleted_at from ${spec.table} where id = $1 for update`,
    [entityId],
  );
  const row = rows[0];
  if (row?.deleted_at) return rejected('deleted');
  // A foto de antes, para sair do disco se esta mudança a deixar sem uso.
  const photo =
    entity === 'person' && row
      ? (await client.query<{ photo_sha256: string | null }>('select photo_sha256 from person where id = $1', [entityId]))
          .rows[0]?.photo_sha256
      : null;
  // Um id é de uma coisa só: o celular guarda a fila por id.
  if (!row) {
    const taken = await client.query(
      `select 1 from person where id = $1 union all select 1 from "group" where id = $1
       union all select 1 from "user" where id = $1 union all select 1 from list where id = $1
       union all select 1 from list_item where id = $1 union all select 1 from list_favorite where id = $1
       union all select 1 from tag where id = $1 union all select 1 from task where id = $1
       union all select 1 from task_completion where id = $1 union all select 1 from event where id = $1
       union all select 1 from event_exception where id = $1 union all select 1 from reminder where id = $1
       union all select 1 from reminder_ack where id = $1 union all select 1 from document_type where id = $1
       union all select 1 from document where id = $1 union all select 1 from attachment where id = $1
       union all select 1 from keep_offline where id = $1 union all select 1 from emergency_card where id = $1
       union all select 1 from health_profile where id = $1 union all select 1 from health_professional where id = $1
       union all select 1 from appointment where id = $1 union all select 1 from exam where id = $1
       union all select 1 from vaccination where id = $1 union all select 1 from medication where id = $1
       union all select 1 from dose where id = $1`,
      [entityId],
    );
    if (taken.rowCount) return rejected('invalid');
  }
  // Depois de ver se está apagado: apagar vence, e aí a resposta é `deleted`.
  const authorization = { op, exists: Boolean(row), values: fields };
  if ((row || op === 'upsert') && spec.authorize && !(await spec.authorize(client, writer, entityId, authorization))) {
    return rejected('forbidden');
  }

  // Apagar um profissional ligado a quem quem apaga não vê só o desliga das pessoas que ele vê.
  if (op === 'delete' && entity === 'health_professional' && row) {
    const stored = await storedPeople(client, entity, entityId);
    const seen = await seenPeople(client, writer);
    const hidden = stored.filter((id) => !seen.has(id));
    if (hidden.length) {
      return applyOne(client, author, { entity, entityId, op: 'upsert', fields: { person_ids: hidden }, baseVersions }, now);
    }
  }
  if (op === 'delete') {
    if (!row || !(await spec.canBeDeleted(client, entityId, now))) return rejected('invalid');
    const audience = await audienceOf(client, entity, entityId);
    const dosed = entity === 'vaccination' ? (await storedPeople(client, entity, entityId))[0] : undefined;
    const treated = entity === 'medication' ? await medicationPerson(client, entityId) : null;
    await erase(client, writer, entity, entityId, now);
    if (dosed) await syncVaccineSchedule(client, writer, dosed, now);
    // A ficha vai a todos os adultos: mudou, todos acordam.
    const card = treated ? await refreshCardMedications(client, writer, treated, now) : false;
    if (photo) released.add(photo);
    return {
      status: 'accepted',
      versions: {},
      conflicts: [],
      removedBlobs: await release(client, released),
      audience: card ? 'adults' : audience,
    };
  }

  const values: Values = { ...fields };
  if (!Object.values(values).some((value) => value !== undefined)) return rejected('invalid');
  if (spec.required.some((field) => values[field] === null)) return rejected('invalid');
  if (spec.onlyNull?.some((field) => values[field] !== undefined && values[field] !== null)) return rejected('invalid');
  if (!row && spec.creation.some((field) => !values[field])) return rejected('invalid');
  // Quem marcou só vale junto de `checked`.
  if (values.checked === undefined && (values.checked_by !== undefined || values.checked_at !== undefined)) {
    return rejected('invalid');
  }
  if (values.done_at === undefined && values.done_by !== undefined) return rejected('invalid');
  // O Postgres não guarda o caractere nulo: seria um erro 500 que trava a fila do celular.
  if (Object.values(values).some((value) => String(value).includes('\0'))) return rejected('invalid');
  // Apagar a versão anterior não tem volta: não vale se ela mudou depois do que este celular viu,
  // mesmo por uma troca dele, porque o arquivo que ele mostrava como anterior já é outro.
  if (entity === 'attachment' && row && writer.deviceId && values.previous_blob_id === null) {
    if (Number(baseVersions.previous_blob_id ?? 0) < (row.versions.previous_blob_id ?? 0)) return rejected('invalid');
  }
  const adjusted = await spec.prune(client, values, writer, now, entityId);
  const checked = await spec.check(client, entityId, values, now, writer);
  if (checked === 'deleted') return rejected('deleted');
  if (!checked) return rejected('invalid');
  // A ordem é dos adultos: o pedido entra no fim, venha o que vier.
  if (!row && entity === 'list_item' && writer.role === 'child' && values.position !== undefined) {
    delete values.position;
    adjusted.push('position');
  }
  // Depois do `check`: o padrão da ordem olha a lista.
  if (!row) await spec.defaults(client, values, writer);
  // Os nomes das colunas vêm sempre desta lista, nunca do que o cliente mandou.
  const changed = spec.fields.filter((field) => values[field] !== undefined);
  // Só veio o que quem grava é a casa (`builtin`): não há o que gravar.
  if (!changed.length) return rejected('invalid');

  const conflicts = changed.flatMap((field) => {
    const base = Number(baseVersions[field] ?? 0);
    const current = row?.versions[field] ?? 0;
    return base < current ? [{ field, base, current }] : [];
  });

  // Marcar o que já estava marcado não conta outra vez.
  const wasChecked =
    entity === 'list_item' && row
      ? (await client.query<{ checked: boolean }>('select checked from list_item where id = $1', [entityId])).rows[0]!
          .checked
      : false;

  // Quem via antes também é avisado, para o celular dele perder a tarefa.
  const sawBefore = entity === 'task' && row ? await childrenOf(client, entityId) : [];
  const toldBefore =
    entity === 'reminder' && row
      ? (await reminderOf(client, entityId))!.recipient_user_ids
      : entity === 'health_professional' && row
        ? await healthAudience(client, await storedPeople(client, entity, entityId))
        : [];
  // Mudar o documento de pessoa refaz os avisados da validade. Olhar antes de gravar.
  const movedDocument =
    entity === 'document' && row && Array.isArray(values.person_ids)
      ? (
          await client.query(
            `select 1 from document where id = $1
             and (person_ids[1] <> ($2::uuid[])[1] or not person_ids @> $2::uuid[] or not person_ids <@ $2::uuid[])`,
            [entityId, values.person_ids],
          )
        ).rowCount === 1
      : false;

  const seq = await record(client, writer, entity, entityId, 'upsert', changed, now);
  const versions = Object.fromEntries(changed.map((field) => [field, seq]));

  const derived = spec.derived?.(values) ?? {};
  const columns = [...changed, ...Object.keys(derived)];
  // O `pg` manda uma lista como lista do Postgres; `jsonb` quer o texto JSON.
  const asParam = (field: string) =>
    field === 'emergency_contacts' ? JSON.stringify(values[field]) : values[field];
  const params = [...changed.map(asParam), ...Object.values(derived)];
  if (row) {
    const sets = columns.map((column, i) => `${column} = $${i + 4}`).join(', ');
    await client.query(
      `update ${spec.table} set ${sets}, versions = versions || $2::jsonb, updated_at = $3 where id = $1`,
      [entityId, JSON.stringify(versions), now, ...params],
    );
  } else {
    const holes = columns.map((_, i) => `$${i + 5}`).join(', ');
    await client.query(
      `insert into ${spec.table} (id, versions, created_at, updated_at, created_by, ${columns.join(', ')})
       values ($1, $2::jsonb, $3, $3, $4, ${holes})`,
      [entityId, JSON.stringify(versions), now, writer.userId, ...params],
    );
  }
  // Depois de gravar: texto e marca podem vir juntos, e vale o texto novo.
  if (entity === 'list_item' && values.checked === true && !wasChecked) await countUse(client, writer, entityId, now);
  // Só a versão do que veio de fora: um padrão preenchido aqui ainda tem de chegar pelo pull.
  // Campo ajustado fica sem versão na resposta, para o celular aceitar o valor que vier pelo pull.
  const sent = Object.fromEntries(
    Object.entries(versions).filter(([field]) => field in fields && !adjusted.includes(field)),
  );
  if (entity === 'task' && row && (values.assignee_person_id !== undefined || values.assignee_group_id !== undefined)) {
    await grantCompletions(client, writer, entityId, now);
  }
  if (entity === 'group' && values.member_person_ids !== undefined) {
    await grantGroupTasks(client, writer, entityId, now);
  }
  if (entity === 'reminder' && row && values.recipient_user_ids !== undefined) {
    await grantAcks(client, writer, entityId, now);
  }
  if (entity === 'person' && row && values.guardian_user_ids !== undefined) {
    await grantHealth(client, writer, entityId, now);
  }
  if (entity === 'person' && row && values.birth_date !== undefined) {
    await dropWithoutLogin(client, writer, entityId, now);
  }
  if (entity === 'person' && (values.birth_date !== undefined || (row && values.guardian_user_ids !== undefined))) {
    await reconcileVaccinations(client, writer, entityId, now, values.guardian_user_ids !== undefined);
    await syncMedicationReminders(client, writer, entityId, now, values.guardian_user_ids !== undefined);
  }
  let cardChanged = false;
  if (entity === 'medication') {
    const personId = (await medicationPerson(client, entityId))!;
    await syncMedicationReminders(client, writer, personId, now);
    cardChanged = await refreshCardMedications(client, writer, personId, now);
  }
  if (entity === 'vaccination') {
    await syncVaccineSchedule(client, writer, (await storedPeople(client, entity, entityId))[0]!, now);
  }
  if (entity === 'document') await syncExpiryReminder(client, writer, entityId, movedDocument, now);
  if (entity === 'appointment' || entity === 'exam') await syncHealthEvent(client, writer, entity, entityId, now);
  if (entity === 'health_professional' && (values.name !== undefined || values.location !== undefined)) {
    const used = await client.query<{ id: string }>(
      'select id from appointment where professional_id = $1 and deleted_at is null and event_id is not null order by id',
      [entityId],
    );
    for (const { id } of used.rows) await syncHealthEvent(client, writer, 'appointment', id, now);
  }
  if (entity === 'person' && row && (values.name !== undefined || values.nickname !== undefined)) {
    // O título mascarado leva o nome: quem o vê assim precisa recebê-lo de novo.
    const events = await client.query<{ id: string }>(
      'select id from event where health_person_id = $1 and deleted_at is null order by id',
      [entityId],
    );
    for (const { id } of events.rows) await record(client, writer, 'event', id, 'grant', [], now);
  }
  if (photo && values.photo_sha256 !== undefined) released.add(photo);
  const removedBlobs = await release(client, released);
  let audience: Audience = cardChanged ? 'adults' : await audienceOf(client, entity, entityId);
  if (Array.isArray(audience)) audience = [...new Set([...sawBefore, ...audience])];
  else if (typeof audience === 'object') audience = { only: [...new Set([...toldBefore, ...audience.only])] };
  return { status: 'accepted', versions: sent, conflicts, removedBlobs, audience };
}

export const applyPersonChange = (client: pg.PoolClient, writer: Writer, change: PersonChange, now: Date) =>
  applyChange(client, writer, { ...change, entity: 'person' }, now);
