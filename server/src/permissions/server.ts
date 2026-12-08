import type { Me } from '../auth/session.js';

// Linha "Ajustes do servidor" da matriz de docs/02-permissoes.md: backup e disco, só o admin.
export const canSeeServerStatus = (actor: Pick<Me, 'role'>): boolean => actor.role === 'admin';
