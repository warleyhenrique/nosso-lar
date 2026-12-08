import type { Me } from '../auth/session.js';

// Linhas "Tipos de documento" e "Documentos e seus arquivos" de docs/02-permissoes.md. A criança
// não vê nenhum dos dois.
export const DOCUMENT_TYPE_FIELDS = ['name', 'notice_days', 'builtin'] as const;
export type DocumentTypeField = (typeof DOCUMENT_TYPE_FIELDS)[number];

export const DOCUMENT_FIELDS = [
  'person_id',
  'type_id',
  'title',
  'number',
  'issued_on',
  'expires_on',
  'notice_days',
  'notes',
] as const;
export type DocumentField = (typeof DOCUMENT_FIELDS)[number];

type Actor = Pick<Me, 'role'>;

export const canSeeDocuments = (actor: Actor): boolean => actor.role !== 'child';
export const canWriteDocuments = (actor: Actor): boolean => actor.role !== 'child';
export const canDeleteDocumentType = (actor: Actor): boolean => actor.role === 'admin';

/** Para onde vai o documento cujo tipo foi apagado enquanto a mudança esperava. */
export const OTHER_DOCUMENT_TYPE = '019c0000-0000-7000-8000-00000000d008';
