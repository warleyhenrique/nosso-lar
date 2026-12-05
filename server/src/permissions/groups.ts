import type { Me } from '../auth/session.js';

// Linha "Grupos" da matriz de docs/02-permissoes.md. Todos os papéis veem.
export const GROUP_FIELDS = ['name', 'color', 'member_person_ids'] as const;
export type GroupField = (typeof GROUP_FIELDS)[number];

export const canWriteGroup = (actor: Pick<Me, 'role'>): boolean => actor.role !== 'child';
