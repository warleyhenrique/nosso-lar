import type { components } from '@lar/contract/types';
import type {
  AttachmentField,
  DocumentField,
  DocumentTypeField,
  KeepOfflineField,
} from '../permissions/documents.js';
import type { EventField, ExceptionField } from '../permissions/events.js';
import type { GroupField } from '../permissions/groups.js';
import type { FAVORITE_FIELDS, ITEM_FIELDS, LIST_FIELDS } from '../permissions/lists.js';
import type { PersonField } from '../permissions/people.js';
import type { AckField, ReminderField } from '../permissions/reminders.js';
import type { TagField } from '../permissions/tags.js';
import type { CompletionField, TaskField, TaskSourceField } from '../permissions/tasks.js';
import type { UserField } from '../permissions/users.js';

export interface SyncRow {
  id: string;
  versions: Record<string, number>;
  deleted_at: Date | null;
}

export interface PersonRow extends SyncRow {
  name: string;
  nickname: string | null;
  birth_date: string | null;
  kinship: string | null;
  phone: string | null;
  lives_here: boolean;
  color: string | null;
  notes: string | null;
  guardian_user_ids: string[];
  photo_sha256: string | null;
}

export interface GroupRow extends SyncRow {
  name: string;
  color: string | null;
  member_person_ids: string[];
}

export interface UserCopyRow extends SyncRow {
  person_id: string;
  login: string;
  role: components['schemas']['Role'];
  active: boolean;
}

/** A data sai como texto `AAAA-MM-DD`: nunca vira instante (docs/03-modelo-de-dados.md). */
export const PERSON_COLUMNS = `id, name, nickname, birth_date::text as birth_date, kinship, phone,
  lives_here, color, notes, guardian_user_ids, photo_sha256, versions, deleted_at`;
export const GROUP_COLUMNS = 'id, name, color, member_person_ids, versions, deleted_at';
/** Usuário não é apagado: é desativado. Nunca selecione a senha aqui. */
export const USER_COPY_COLUMNS = 'id, person_id, login, role, active, versions, null::timestamptz as deleted_at';

export const LIST_COLUMNS = 'id, name, kind, icon, position, archived, versions, deleted_at';
/** O tipo da lista, só para decidir quem vê. Nunca sai na resposta. */
const listKind = (table: string) => `(select kind from list where list.id = ${table}.list_id) as list_kind`;
export const ITEM_COLUMNS = `id, list_id, text, quantity, checked, checked_by,
  to_char(checked_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as checked_at,
  requested_by_person_id, position, versions, deleted_at, ${listKind('list_item')}`;
export const FAVORITE_COLUMNS = `id, list_id, text, quantity, use_count, versions, deleted_at,
  ${listKind('list_favorite')}`;

export const TAG_COLUMNS = 'id, name, color, builtin, versions, deleted_at';
export const TASK_COLUMNS = `id, title, notes, assignee_person_id, assignee_group_id, due_date::text as due_date,
  to_char(due_time, 'HH24:MI') as due_time, tag_ids,
  to_char(done_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as done_at, done_by, recurrence,
  source_kind, source_id, health_person_id, versions, deleted_at`;
/** Quem faz a tarefa, só para decidir quem vê. Nunca sai na resposta. */
const taskAssignee = (column: string) =>
  `(select ${column} from task where task.id = task_completion.task_id) as ${column}`;
export const COMPLETION_COLUMNS = `id, task_id, occurrence_date::text as occurrence_date, skipped,
  to_char(done_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as done_at, done_by, versions, deleted_at,
  ${taskAssignee('assignee_person_id')}, ${taskAssignee('assignee_group_id')}`;

/** Instante como o contrato manda: UTC com milissegundos. */
const instant = (column: string) =>
  `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as ${column}`;
const dates = 'start_date::text as start_date, end_date::text as end_date';
export const EVENT_COLUMNS = `id, title, all_day, ${instant('starts_at')}, ${instant('ends_at')}, ${dates}, timezone,
  location, notes, participant_ids, group_ids, tag_ids, recurrence, health_person_id, source_kind, source_id,
  versions, deleted_at`;
export const EXCEPTION_COLUMNS = `id, event_id, occurrence_date::text as occurrence_date, cancelled, title,
  ${instant('starts_at')}, ${instant('ends_at')}, ${dates}, location, notes, versions, deleted_at`;

/** `created_by` decide quem vê e sai na resposta: há um lembrete por item e por quem criou. */
export const REMINDER_COLUMNS = `id, title, subject_person_id, recipient_user_ids, origin, linked_kind, linked_id,
  ${instant('fires_at')}, to_char(time_of_day, 'HH24:MI') as time_of_day, start_date::text as start_date, recurrence,
  lead_minutes, timezone, active, followup_minutes, created_by, versions, deleted_at`;
/** Quem vê o lembrete, só para decidir quem recebe a marca. Nunca sai na resposta. */
const ofReminder = (column: string) =>
  `(select ${column} from reminder where reminder.id = reminder_ack.reminder_id) as ${column}`;
export const ACK_COLUMNS = `id, reminder_id, ${instant('occurrence_at')}, action, user_id,
  to_char(reminder_ack.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at, versions, deleted_at,
  ${ofReminder('created_by')}, ${ofReminder('recipient_user_ids')}, ${ofReminder('origin')},
  ${ofReminder('subject_person_id')}`;

export const DOCUMENT_TYPE_COLUMNS = 'id, name, notice_days, builtin, versions, deleted_at';
export const DOCUMENT_COLUMNS = `id, person_ids, type_id, title, number, issued_on::text as issued_on,
  expires_on::text as expires_on, notice_days, notes, versions, deleted_at`;

/** A pessoa dona de um anexo de saúde, só para decidir quem vê. Nunca sai na resposta. */
const healthOwner = `(case owner_kind
  when 'appointment' then (select person_id from appointment where appointment.id = attachment.owner_id)
  when 'exam' then (select person_id from exam where exam.id = attachment.owner_id)
  when 'vaccination' then (select person_id from vaccination where vaccination.id = attachment.owner_id) end)
  as health_owner_person_id`;
export const ATTACHMENT_COLUMNS = `id, owner_kind, owner_id, blob_id, name, position, mime, size, previous_blob_id,
  ${instant('replaced_at')}, versions, deleted_at, ${healthOwner}`;
/** `user_id` decide quem recebe, inclusive a marca de exclusão. */
export const KEEP_OFFLINE_COLUMNS = 'id, attachment_id, user_id, versions, deleted_at';

export const EMERGENCY_CARD_COLUMNS = `id, person_id, blood_type, allergies, conditions, insurance_document_id,
  emergency_contacts, without_login, medications, versions, deleted_at`;
export const HEALTH_PROFILE_COLUMNS = 'id, person_id, diet_restrictions, versions, deleted_at';
export const HEALTH_PROFESSIONAL_COLUMNS = 'id, name, specialty, phone, location, person_ids, versions, deleted_at';

export const APPOINTMENT_COLUMNS = `id, person_id, professional_id, ${instant('starts_at')}, reason, notes,
  follow_up_of_id, versions, deleted_at`;
export const EXAM_COLUMNS = `id, person_id, name, status, requested_by_professional_id, appointment_id,
  ${instant('scheduled_at')}, requested_on::text as requested_on, lab, versions, deleted_at`;

export const VACCINATION_COLUMNS = `id, person_id, vaccine, dose_label, applied_on::text as applied_on,
  due_on::text as due_on, calendar_key, place, lot, next_due_on::text as next_due_on, versions, deleted_at`;

export const MEDICATION_COLUMNS = `id, person_id, name, dose, times, as_needed, min_interval_hours,
  starts_on::text as starts_on, ends_on::text as ends_on, continuous, prescribed_by_id, ${instant('ended_at')},
  versions, deleted_at`;
/** A pessoa do remédio, só para decidir quem vê. Nunca sai na resposta. */
export const DOSE_COLUMNS = `id, medication_id, ${instant('scheduled_at')}, status, by_user_id,
  to_char(dose.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at, versions, deleted_at,
  (select person_id from medication where medication.id = dose.medication_id) as person_id`;

export const SYNC_SELECT = {
  medication: `select ${MEDICATION_COLUMNS} from medication`,
  dose: `select ${DOSE_COLUMNS} from dose`,
  appointment: `select ${APPOINTMENT_COLUMNS} from appointment`,
  vaccination: `select ${VACCINATION_COLUMNS} from vaccination`,
  exam: `select ${EXAM_COLUMNS} from exam`,
  emergency_card: `select ${EMERGENCY_CARD_COLUMNS} from emergency_card`,
  health_profile: `select ${HEALTH_PROFILE_COLUMNS} from health_profile`,
  health_professional: `select ${HEALTH_PROFESSIONAL_COLUMNS} from health_professional`,
  attachment: `select ${ATTACHMENT_COLUMNS} from attachment`,
  keep_offline: `select ${KEEP_OFFLINE_COLUMNS} from keep_offline`,
  document_type: `select ${DOCUMENT_TYPE_COLUMNS} from document_type`,
  document: `select ${DOCUMENT_COLUMNS} from document`,
  reminder: `select ${REMINDER_COLUMNS} from reminder`,
  reminder_ack: `select ${ACK_COLUMNS} from reminder_ack`,
  event: `select ${EVENT_COLUMNS} from event`,
  event_exception: `select ${EXCEPTION_COLUMNS} from event_exception`,
  tag: `select ${TAG_COLUMNS} from tag`,
  task: `select ${TASK_COLUMNS} from task`,
  task_completion: `select ${COMPLETION_COLUMNS} from task_completion`,
  list: `select ${LIST_COLUMNS} from list`,
  list_item: `select ${ITEM_COLUMNS} from list_item`,
  list_favorite: `select ${FAVORITE_COLUMNS} from list_favorite`,
  person: `select ${PERSON_COLUMNS} from person`,
  group: `select ${GROUP_COLUMNS} from "group"`,
  user: `select ${USER_COPY_COLUMNS} from "user"`,
} as const;

/** A linha como o papel pode ver. Campo sem valor, ou lista vazia, não vai. */
function pick<T>(row: SyncRow, visible: readonly string[]): T {
  const source = row as unknown as Record<string, unknown>;
  const empty = (value: unknown) => value === null || (Array.isArray(value) && !value.length);
  const values = visible.flatMap((field) => (empty(source[field]) ? [] : [[field, source[field]] as const]));
  return { id: row.id, ...Object.fromEntries(values) } as T;
}

export const toPerson = (row: PersonRow, visible: readonly PersonField[]) =>
  pick<components['schemas']['Person']>(row, visible);

export const toGroup = (row: GroupRow, visible: readonly GroupField[]) =>
  pick<components['schemas']['Group']>(row, visible);

export const toList = (row: SyncRow, visible: readonly (typeof LIST_FIELDS)[number][]) =>
  pick<components['schemas']['LarList']>(row, visible);

export const toItem = (row: SyncRow, visible: readonly (typeof ITEM_FIELDS)[number][]) =>
  pick<components['schemas']['ListItem']>(row, visible);

export const toFavorite = (row: SyncRow, visible: readonly (typeof FAVORITE_FIELDS)[number][]) =>
  pick<components['schemas']['ListFavorite']>(row, visible);

export const toTag = (row: SyncRow, visible: readonly TagField[]) => pick<components['schemas']['Tag']>(row, visible);

export const toTask = (row: SyncRow, visible: readonly (TaskField | TaskSourceField)[]) =>
  pick<components['schemas']['Task']>(row, visible);

export const toCompletion = (row: SyncRow, visible: readonly CompletionField[]) =>
  pick<components['schemas']['TaskCompletion']>(row, visible);

export const toEvent = (row: SyncRow, visible: readonly EventField[]) =>
  pick<components['schemas']['Event']>(row, visible);

export const toException = (row: SyncRow, visible: readonly ExceptionField[]) =>
  pick<components['schemas']['EventException']>(row, visible);

export const toReminder = (row: SyncRow, visible: readonly ReminderField[]) =>
  pick<components['schemas']['Reminder']>(row, [...visible, 'created_by']);

export const toAck = (row: SyncRow, visible: readonly AckField[]) =>
  pick<components['schemas']['ReminderAck']>(row, visible);

export const toDocumentType = (row: SyncRow, visible: readonly DocumentTypeField[]) =>
  pick<components['schemas']['DocumentType']>(row, visible);

export const toDocument = (row: SyncRow, visible: readonly DocumentField[]) =>
  pick<components['schemas']['Document']>(row, visible);

export const toAttachment = (row: SyncRow, visible: readonly AttachmentField[]) =>
  pick<components['schemas']['Attachment']>(row, visible);

export const toKeepOffline = (row: SyncRow, visible: readonly KeepOfflineField[]) =>
  pick<components['schemas']['KeepOffline']>(row, visible);

export const toUser = (row: UserCopyRow, visible: readonly UserField[]) =>
  pick<components['schemas']['User']>(row, visible);
