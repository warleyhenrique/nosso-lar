import type { Me } from '../auth/session.js';

// Linha "Usuários" da matriz de docs/02-permissoes.md: logins e papéis, só o admin.
export const USER_FIELDS = ['person_id', 'login', 'role', 'active'] as const;
export type UserField = (typeof USER_FIELDS)[number];

export const canManageUsers = (actor: Pick<Me, 'role'>): boolean => actor.role === 'admin';

/** Os outros recebem o bastante para mostrar o nome de um responsável. */
const OTHERS_FIELDS: readonly UserField[] = ['person_id', 'active'];

export const visibleUserFields = (actor: Pick<Me, 'role'>): readonly UserField[] =>
  actor.role === 'admin' ? USER_FIELDS : OTHERS_FIELDS;
