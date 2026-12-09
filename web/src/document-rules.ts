// Documentos (docs/modulos/documentos.md). As mesmas regras do app (DocumentRules.kt).
import type { DocumentCreate, DocumentFields, DocumentType, FamilyDocument } from './api';
import { textKey } from './list-rules';

export const DEFAULT_NOTICE_DAYS = 30;
const BAD_NOTICE = 'A antecedência vai de 1 a 365 dias.';

const typeOf = (document: FamilyDocument, types: DocumentType[]) =>
  types.find((one) => one.id === document.type_id);

/** Com quantos dias de antecedência avisar: o do documento ou, se vazio, o do tipo. */
export const noticeOf = (document: FamilyDocument, types: DocumentType[]): number =>
  document.notice_days ?? typeOf(document, types)?.notice_days ?? DEFAULT_NOTICE_DAYS;

export const typeName = (document: FamilyDocument, types: DocumentType[]): string =>
  typeOf(document, types)?.name ?? 'Documento';

/** O título; sem ele, o tipo. */
export const documentName = (document: FamilyDocument, types: DocumentType[]): string =>
  document.title ?? typeName(document, types);

export const expiringText = (days: number): string =>
  days === 0 ? 'vence hoje' : days === 1 ? 'vence amanhã' : `vence em ${days} dias`;

export type Expiry = { tone: 'success' | 'warning' | 'error'; text: string };

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** A situação do chip. Sem validade, nada. */
export function expiryOf(document: FamilyDocument, types: DocumentType[], today: string): Expiry | undefined {
  if (!document.expires_on) return undefined;
  const days = daysBetween(today, document.expires_on);
  if (days < 0) return { tone: 'error', text: 'vencido' };
  if (days <= noticeOf(document, types)) return { tone: 'warning', text: expiringText(days) };
  return { tone: 'success', text: 'válido' };
}

/** O cartão "Vencendo": os vencidos e os que estão dentro do aviso, o mais urgente primeiro. */
export const expiring = (documents: FamilyDocument[], types: DocumentType[], today: string): FamilyDocument[] =>
  documents
    .filter((one) => {
      const tone = expiryOf(one, types, today)?.tone;
      return tone === 'warning' || tone === 'error';
    })
    .sort((a, b) => a.expires_on!.localeCompare(b.expires_on!));

const bare = (text: string) => textKey(text).replace(/[^\p{L}\p{N}]/gu, '');

/** Busca por tipo, título ou número; o número casa com ou sem pontos e traços. */
export function matches(document: FamilyDocument, types: DocumentType[], query: string): boolean {
  const wanted = textKey(query);
  if (!wanted) return true;
  const fields = [typeName(document, types), document.title, document.number];
  if (fields.some((field) => field && textKey(field).includes(wanted))) return true;
  const digits = bare(query);
  return !!digits && !!document.number && bare(document.number).includes(digits);
}

/** "Ana", "Ana e Bruno", "Ana, Bruno e Clara". */
export function peopleText(names: string[]): string {
  if (names.length < 2) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`;
}

export type DocumentDraft = {
  /** Na ordem da escolha: a primeira é a do aviso de validade. */
  personIds: string[];
  typeId: string;
  title: string;
  number: string;
  issuedOn: string;
  expiresOn: string;
  /** Como foi digitado; vazio vale o do tipo. */
  notice: string;
  notes: string;
};

export const emptyDraft = (personIds: string[] = []): DocumentDraft => ({
  personIds,
  typeId: '',
  title: '',
  number: '',
  issuedOn: '',
  expiresOn: '',
  notice: '',
  notes: '',
});

export const documentDraft = (document: FamilyDocument): DocumentDraft => ({
  personIds: [...document.person_ids],
  typeId: document.type_id,
  title: document.title ?? '',
  number: document.number ?? '',
  issuedOn: document.issued_on ?? '',
  expiresOn: document.expires_on ?? '',
  notice: document.notice_days ? String(document.notice_days) : '',
  notes: document.notes ?? '',
});

export function noticeDays(typed: string): number | null {
  const days = Number(typed.trim());
  return Number.isInteger(days) && days >= 1 && days <= 365 ? days : null;
}

export function documentProblem(draft: DocumentDraft): string {
  if (!draft.personIds.length) return 'Escolha de quem é.';
  if (!draft.typeId) return 'Escolha o tipo.';
  if (draft.notice.trim() && noticeDays(draft.notice) === null) return BAD_NOTICE;
  return '';
}

const fieldsOf = (draft: DocumentDraft) => ({
  person_ids: draft.personIds,
  type_id: draft.typeId,
  title: draft.title.trim() || null,
  number: draft.number.trim() || null,
  issued_on: draft.issuedOn || null,
  expires_on: draft.expiresOn || null,
  notice_days: noticeDays(draft.notice),
  notes: draft.notes.trim() || null,
});

export const documentCreate = (draft: DocumentDraft): DocumentCreate => fieldsOf(draft) as DocumentCreate;

/** Só vai o que a pessoa mudou, para não desfazer o que outro mudou enquanto o formulário estava aberto. */
export function documentChanges(before: DocumentDraft, draft: DocumentDraft): DocumentFields {
  const was = fieldsOf(before);
  return Object.fromEntries(
    Object.entries(fieldsOf(draft)).filter(
      ([field, value]) => JSON.stringify(was[field as keyof typeof was]) !== JSON.stringify(value),
    ),
  ) as DocumentFields;
}

export function typeProblem(types: DocumentType[], id: string, name: string, notice: string): string {
  if (!name.trim()) return 'Dê um nome ao tipo.';
  if (types.some((one) => one.id !== id && textKey(one.name) === textKey(name))) {
    return 'Já existe um tipo com esse nome.';
  }
  return noticeDays(notice) === null ? BAD_NOTICE : '';
}

export type SortKey = 'document' | 'person' | 'expiry';

/** A tabela ordenada pela coluna. Sem validade vai para o fim nos dois sentidos. */
export function sortDocuments(
  documents: FamilyDocument[],
  types: DocumentType[],
  whose: (document: FamilyDocument) => string,
  key: SortKey,
  descending: boolean,
): FamilyDocument[] {
  const turn = descending ? -1 : 1;
  const byName = (a: FamilyDocument, b: FamilyDocument) =>
    documentName(a, types).localeCompare(documentName(b, types), 'pt-BR');
  return [...documents].sort((a, b) => {
    if (key === 'document') return turn * byName(a, b);
    if (key === 'person') return turn * whose(a).localeCompare(whose(b), 'pt-BR') || byName(a, b);
    if (!a.expires_on || !b.expires_on) return Number(!a.expires_on) - Number(!b.expires_on) || byName(a, b);
    return turn * a.expires_on.localeCompare(b.expires_on) || byName(a, b);
  });
}

export const brDate = (iso: string): string => iso.split('-').reverse().join('/');
