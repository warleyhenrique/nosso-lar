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

type Actor = Pick<Me, 'role' | 'user_id' | 'person_id'>;
export interface HealthPerson {
  id: string;
  guardian_user_ids: string[];
}

/** O adulto vê a própria saúde; o responsável, a da pessoa pela qual responde. A criança, nenhuma. */
export const canSeeHealth = (actor: Actor, person: HealthPerson): boolean =>
  actor.role !== 'child' && (actor.person_id === person.id || person.guardian_user_ids.includes(actor.user_id));

/** Qualquer adulto vê a ficha de todos; a criança com login, nenhuma. */
export const canSeeEmergencyCard = (actor: Pick<Me, 'role'>): boolean => actor.role !== 'child';

/** As pessoas, entre `people`, cuja saúde o usuário vê. */
export const visiblePersonIds = (actor: Actor, people: HealthPerson[]): string[] =>
  people.filter((person) => canSeeHealth(actor, person)).map((person) => person.id);

// Os ids da ficha e do perfil são UUIDv5 da pessoa (docs/03-modelo-de-dados.md): dois responsáveis
// que a criam sem rede caem no mesmo registro.
const NAMESPACE = Buffer.from('0e5a2c4e3d7b4f1a9c1d6b2f8a7e5d31', 'hex');

export function healthId(kind: 'emergency_card' | 'health_profile', personId: string): string {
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
