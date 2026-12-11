import { createHash } from 'node:crypto';
import type { Me } from '../auth/session.js';

// "Regra da saúde" de docs/02-permissoes.md. A função única é `canSeeHealth`: o que ela não libera
// não chega ao celular nem à web (docs/05-sync.md).
export const EMERGENCY_CARD_FIELDS = [
  'person_id',
  'blood_type',
  'allergies',
  'conditions',
  'insurance_document_id',
  'emergency_contacts',
  'without_login',
] as const;
export type EmergencyCardField = (typeof EMERGENCY_CARD_FIELDS)[number];

export const HEALTH_PROFILE_FIELDS = ['person_id', 'diet_restrictions'] as const;
export type HealthProfileField = (typeof HEALTH_PROFILE_FIELDS)[number];

export const HEALTH_PROFESSIONAL_FIELDS = ['name', 'specialty', 'phone', 'location', 'person_ids'] as const;
export type HealthProfessionalField = (typeof HEALTH_PROFESSIONAL_FIELDS)[number];

export const APPOINTMENT_FIELDS = [
  'person_id',
  'professional_id',
  'starts_at',
  'reason',
  'notes',
  'follow_up_of_id',
] as const;
export type AppointmentField = (typeof APPOINTMENT_FIELDS)[number];

export const EXAM_FIELDS = [
  'person_id',
  'name',
  'status',
  'requested_by_professional_id',
  'appointment_id',
  'scheduled_at',
  'requested_on',
  'lab',
] as const;
export type ExamField = (typeof EXAM_FIELDS)[number];

export const EXAM_STATUSES = ['requested', 'scheduled', 'done', 'result_received'] as const;
/** Consulta e exame ocupam 60 minutos na agenda: a consulta não tem fim (docs/modulos/saude.md). */
export const HEALTH_EVENT_MINUTES = 60;

/** O que o outro adulto vê de um evento de saúde: só quando, e de quem (docs/02-permissoes.md). */
export const MASKED_EVENT_FIELDS = [
  'title',
  'all_day',
  'starts_at',
  'ends_at',
  'start_date',
  'end_date',
  'timezone',
  'participant_ids',
  'health_person_id',
] as const;

export const maskedTitle = (person: { name: string; nickname: string | null }): string =>
  `Compromisso · ${person.nickname || person.name}`;

type Actor = Pick<Me, 'role' | 'user_id' | 'person_id'>;
export interface HealthPerson {
  id: string;
  guardian_user_ids: string[];
}

/** O adulto vê a própria saúde; o responsável, a da pessoa pela qual responde. A criança, nenhuma. */
export const canSeeHealth = (actor: Actor, person: HealthPerson): boolean =>
  actor.role !== 'child' && (actor.person_id === person.id || person.guardian_user_ids.includes(actor.user_id));

/** A criança com login vê completo só o evento de saúde dela; os demais, pela regra da saúde. */
export const canSeeHealthEvent = (actor: Actor, person: HealthPerson): boolean =>
  canSeeHealth(actor, person) || (actor.role === 'child' && actor.person_id === person.id);

/** Qualquer adulto vê a ficha de todos; a criança com login, nenhuma. */
export const canSeeEmergencyCard = (actor: Pick<Me, 'role'>): boolean => actor.role !== 'child';

/** As pessoas, entre `people`, cuja saúde o usuário vê. */
export const visiblePersonIds = (actor: Actor, people: HealthPerson[]): string[] =>
  people.filter((person) => canSeeHealth(actor, person)).map((person) => person.id);

// Os ids da ficha e do perfil são UUIDv5 da pessoa (docs/03-modelo-de-dados.md): dois responsáveis
// que a criam sem rede caem no mesmo registro. O do lembrete de remédio é UUIDv5 do remédio.
const NAMESPACE = Buffer.from('0e5a2c4e3d7b4f1a9c1d6b2f8a7e5d31', 'hex');

export function healthId(kind: 'emergency_card' | 'health_profile' | 'medication_reminder', personId: string): string {
  const hash = createHash('sha1').update(NAMESPACE).update(`${kind}:${personId.toLowerCase()}`).digest();
  hash[6] = (hash[6]! & 0x0f) | 0x50;
  hash[8] = (hash[8]! & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Menor de 18 anos hoje (em `America/Sao_Paulo`). Sem data de nascimento, não é criança. */
export function isChildAge(birthDate: string | null | undefined, today: Date): boolean {
  if (!birthDate) return false;
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(today).split('-');
  const [ty, tm, td] = parts.map(Number) as [number, number, number];
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age -= 1;
  return age < 18;
}

export const BLOOD_TYPES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'unknown'] as const;
export const MAX_EMERGENCY_CONTACTS = 5;
export const HEALTH_UNLOCK_MINUTES = 15;

/** O que o cliente grava numa dose de vacina. `due_on` e `calendar_key` são só da casa. */
export const VACCINATION_FIELDS = [
  'person_id',
  'vaccine',
  'dose_label',
  'applied_on',
  'place',
  'lot',
  'next_due_on',
] as const;
export type VaccinationField = (typeof VACCINATION_FIELDS)[number];

/** `ended_at` é o "Encerrar". */
export const MEDICATION_FIELDS = [
  'person_id',
  'name',
  'dose',
  'times',
  'as_needed',
  'min_interval_hours',
  'starts_on',
  'ends_on',
  'continuous',
  'prescribed_by_id',
  'ended_at',
] as const;
export type MedicationField = (typeof MEDICATION_FIELDS)[number];

/** Só acréscimo. `by_user_id` é a casa que grava. */
export const DOSE_FIELDS = ['medication_id', 'scheduled_at', 'status', 'by_user_id', 'at'] as const;
export type DoseField = (typeof DOSE_FIELDS)[number];

/** Reforço da dose, em minutos (docs/07-lembretes.md). */
export const FOLLOWUP_MINUTES = 30;
