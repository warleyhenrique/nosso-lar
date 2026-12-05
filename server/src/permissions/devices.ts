import type { Me } from '../auth/session.js';

/** Linha "Celulares" da matriz de docs/02-permissoes.md: o admin vê e desconecta todos; os outros, os próprios. */
export function canSeeDevice(actor: Pick<Me, 'role' | 'user_id'>, device: { user_id: string }): boolean {
  return actor.role === 'admin' || device.user_id === actor.user_id;
}
