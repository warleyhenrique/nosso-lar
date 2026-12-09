// Regras puras da Saúde na web (F2.1, docs/modulos/saude.md). Espelham o servidor, que decide de verdade.
import type { EmergencyCard, EmergencyCardFields, EmergencyContact, Person } from './api';
import { ageOn, yearsOn } from './dates';
import { shownName } from './people';

export const MAX_CONTACTS = 5;

export const BLOOD_TYPES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'unknown'] as const;
export type BloodType = (typeof BLOOD_TYPES)[number];

export const bloodText = (type: BloodType | undefined): string =>
  type === undefined ? '—' : type === 'unknown' ? 'Não sei' : type.replace('-', '−');

/** Texto da alergia: vazio não é "sem alergias", o dado pode só não ter sido preenchido. */
export const allergiesText = (card: Pick<EmergencyCard, 'allergies'>): string =>
  card.allergies || 'Nenhuma alergia registrada.';
export const conditionsText = (card: Pick<EmergencyCard, 'conditions'>): string =>
  card.conditions || 'Nenhuma condição registrada.';

export const NO_INSURANCE = 'Sem plano ligado. Guarde a carteirinha em Documentos e escolha aqui.';
export const LOCKED = 'Confirme sua senha para abrir a saúde.';
export const emptyProfile = (name: string) =>
  `Nada guardado da saúde de ${name} ainda. Comece pelas alergias e pelo plano.`;
export const noGuardian = (name: string) => `Ninguém responde pela saúde de ${name}. Peça a um admin para definir em Família.`;

/** Menor de 18 anos hoje. Sem data de nascimento, não é criança (e a ficha sem login não liga). */
export const isChildAge = (birthDate: string | undefined, today: Date): boolean =>
  Boolean(birthDate) && yearsOn(birthDate!, today) < 18;

export const ageLine = (person: Person, today: Date): string => (person.birth_date ? ageOn(person.birth_date, today) : '—');

/** Uma linha do contato: o nome da pessoa da família, ou o nome e o telefone digitados. */
export function contactText(contact: EmergencyContact, people: Person[]): string {
  if ('person_id' in contact) {
    const person = people.find((one) => one.id === contact.person_id);
    return [person ? shownName(person) : 'Pessoa da família', person?.phone].filter(Boolean).join(' · ');
  }
  return `${contact.name} · ${contact.phone}`;
}

export interface CardDraft {
  blood: BloodType | '';
  allergies: string;
  conditions: string;
  insuranceDocumentId: string;
  contacts: { kind: 'person' | 'typed'; personId: string; name: string; phone: string }[];
  withoutLogin: boolean;
}

export function draftOf(card: EmergencyCard): CardDraft {
  return {
    blood: card.blood_type ?? '',
    allergies: card.allergies ?? '',
    conditions: card.conditions ?? '',
    insuranceDocumentId: card.insurance_document_id ?? '',
    contacts: card.emergency_contacts.map((contact) =>
      'person_id' in contact
        ? { kind: 'person', personId: contact.person_id, name: '', phone: '' }
        : { kind: 'typed', personId: '', name: contact.name, phone: contact.phone },
    ),
    withoutLogin: card.without_login,
  };
}

/** Os contatos prontos para gravar: vazios saem; nome sem telefone (ou o contrário) é erro. */
export function contactsOf(draft: CardDraft): EmergencyContact[] | 'incomplete' | 'too_many' {
  const out: EmergencyContact[] = [];
  for (const row of draft.contacts) {
    if (row.kind === 'person') {
      if (row.personId) out.push({ person_id: row.personId });
      continue;
    }
    const name = row.name.trim();
    const phone = row.phone.trim();
    if (!name && !phone) continue;
    if (!name || !phone) return 'incomplete';
    out.push({ name, phone });
  }
  return out.length > MAX_CONTACTS ? 'too_many' : out;
}

/** O que mudou na ficha, só os campos diferentes (o servidor só muda o que vem). */
export function cardChanges(before: CardDraft, after: CardDraft): EmergencyCardFields | 'incomplete' | 'too_many' {
  const changes: EmergencyCardFields = {};
  if (before.blood !== after.blood) changes.blood_type = after.blood || null;
  if (before.allergies !== after.allergies) changes.allergies = after.allergies.trim() || null;
  if (before.conditions !== after.conditions) changes.conditions = after.conditions.trim() || null;
  if (before.insuranceDocumentId !== after.insuranceDocumentId) {
    changes.insurance_document_id = after.insuranceDocumentId || null;
  }
  if (before.withoutLogin !== after.withoutLogin) changes.without_login = after.withoutLogin;
  const next = contactsOf(after);
  if (typeof next === 'string') return next;
  if (JSON.stringify(next) !== JSON.stringify(contactsOf(before))) changes.emergency_contacts = next;
  return changes;
}

export const CONTACT_PROBLEM = {
  incomplete: 'Preencha o nome e o telefone do contato, ou deixe os dois vazios.',
  too_many: `Use no máximo ${MAX_CONTACTS} contatos.`,
} as const;

/** "Atualizada em 10/06/2027", a data da ficha impressa. */
export const updatedText = (card: Pick<EmergencyCard, 'updated_at'>): string =>
  card.updated_at ? `Atualizada em ${new Date(card.updated_at).toLocaleDateString('pt-BR')}` : 'Ficha ainda não preenchida';
