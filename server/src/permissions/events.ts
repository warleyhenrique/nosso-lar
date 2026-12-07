import type { Me } from '../auth/session.js';

// Linha "Agenda: eventos" de docs/02-permissoes.md. Todos veem todos; a criança cria, e muda ou
// apaga só os que ela criou. A exceção segue o evento.
export const EVENT_FIELDS = [
  'title',
  'all_day',
  'starts_at',
  'ends_at',
  'start_date',
  'end_date',
  'timezone',
  'location',
  'notes',
  'participant_ids',
  'group_ids',
  'tag_ids',
  'recurrence',
] as const;
export type EventField = (typeof EVENT_FIELDS)[number];

export const EXCEPTION_FIELDS = [
  'event_id',
  'occurrence_date',
  'cancelled',
  'title',
  'starts_at',
  'ends_at',
  'start_date',
  'end_date',
  'location',
  'notes',
] as const;
export type ExceptionField = (typeof EXCEPTION_FIELDS)[number];

export const canWriteEvent = (actor: Pick<Me, 'role'>, event: { createdByActor: boolean }): boolean =>
  actor.role !== 'child' || event.createdByActor;
