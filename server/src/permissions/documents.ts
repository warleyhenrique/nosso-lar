import type { Me } from '../auth/session.js';

// Linhas "Tipos de documento" e "Documentos e seus arquivos" de docs/02-permissoes.md. A criança
// não vê nenhum dos dois.
export const DOCUMENT_TYPE_FIELDS = ['name', 'notice_days', 'builtin'] as const;
export type DocumentTypeField = (typeof DOCUMENT_TYPE_FIELDS)[number];

export const DOCUMENT_FIELDS = [
  'person_ids',
  'type_id',
  'title',
  'number',
  'issued_on',
  'expires_on',
  'notice_days',
  'notes',
] as const;
export type DocumentField = (typeof DOCUMENT_FIELDS)[number];

/** O app até a versão 250 manda e lê `person_id` (a primeira pessoa). Sai quando o app mínimo passar dele. */
export const LEGACY_DOCUMENT_PERSON_FIELD = 'person_id';

/** Os campos do anexo. `mime`, `size`, `previous_blob_id` e `replaced_at` quem grava é a casa. */
export const ATTACHMENT_FIELDS = [
  'owner_kind',
  'owner_id',
  'blob_id',
  'name',
  'position',
  'mime',
  'size',
  'previous_blob_id',
  'replaced_at',
] as const;
export type AttachmentField = (typeof ATTACHMENT_FIELDS)[number];

export const KEEP_OFFLINE_FIELDS = ['attachment_id', 'user_id'] as const;
export type KeepOfflineField = (typeof KEEP_OFFLINE_FIELDS)[number];

type Actor = Pick<Me, 'role'>;

export const canSeeDocuments = (actor: Actor): boolean => actor.role !== 'child';
export const canWriteDocuments = (actor: Actor): boolean => actor.role !== 'child';
export const canDeleteDocumentType = (actor: Actor): boolean => actor.role === 'admin';

/** "Quem abriu": o admin vê tudo; o outro adulto, se for uma das pessoas do documento ou responsável por uma. */
export const canSeeAccessLog = (
  actor: Pick<Me, 'role' | 'user_id' | 'person_id'>,
  people: { id: string; guardian_user_ids: string[] }[],
): boolean =>
  actor.role === 'admin' ||
  (actor.role === 'member' &&
    people.some((person) => person.id === actor.person_id || person.guardian_user_ids.includes(actor.user_id)));

/** Para onde vai o documento cujo tipo foi apagado enquanto a mudança esperava. */
export const OTHER_DOCUMENT_TYPE = '019c0000-0000-7000-8000-00000000d008';
