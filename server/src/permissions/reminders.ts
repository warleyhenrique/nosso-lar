import type { Me } from '../auth/session.js';

// Linha "Lembretes" de docs/02-permissoes.md. Vê quem criou e quem é avisado, qualquer que seja o
// papel. O adulto muda e apaga o que vê; a criança cria só para si e marca.
export const REMINDER_FIELDS = [
  'title',
  'subject_person_id',
  'recipient_user_ids',
  'origin',
  'linked_kind',
  'linked_id',
  'fires_at',
  'time_of_day',
  'start_date',
  'recurrence',
  'lead_minutes',
  'timezone',
  'active',
  // Só a casa grava (o reforço da dose).
  'followup_minutes',
] as const;
export type ReminderField = (typeof REMINDER_FIELDS)[number];

export const ACK_FIELDS = ['reminder_id', 'occurrence_at', 'action', 'user_id', 'at'] as const;
export type AckField = (typeof ACK_FIELDS)[number];

export interface Audienced {
  created_by: string | null;
  recipient_user_ids: readonly string[];
}

export const canSeeReminder = (userId: string | null, reminder: Audienced): boolean =>
  userId !== null && (reminder.created_by === userId || reminder.recipient_user_ids.includes(userId));

export interface ReminderChange {
  exists: boolean;
  /** Quem grava vê o lembrete que já existe. */
  visible: boolean;
  /** Os avisados que o cliente mandou. */
  recipients?: readonly string[];
}

export function canWriteReminder(
  actor: { role: Me['role']; userId: string | null },
  change: ReminderChange,
): boolean {
  if (change.exists) return actor.role !== 'child' && change.visible;
  if (actor.role !== 'child') return true;
  const recipients = change.recipients ?? [];
  return recipients.length === 1 && recipients[0]!.toLowerCase() === actor.userId;
}
