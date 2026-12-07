import type { Me } from '../auth/session.js';

// Linha "Etiquetas" de docs/02-permissoes.md. Todos os papéis veem; só os adultos gravam.
export const TAG_FIELDS = ['name', 'color', 'builtin'] as const;
export type TagField = (typeof TAG_FIELDS)[number];

export const canWriteTags = (actor: Pick<Me, 'role'>): boolean => actor.role !== 'child';

/** "escola" e "saúde" não se renomeiam nem se apagam: a agenda e a saúde contam com elas. */
export const FIXED_TAGS: readonly string[] = [
  '019c0000-0000-7000-8000-00000000e001',
  '019c0000-0000-7000-8000-00000000e002',
];
