import type { Me } from '../auth/session.js';

// Linhas "Listas de compras", "Outras listas" e "Favoritos" de docs/02-permissoes.md.
// O pedido de criança (escrever o próprio item) entra na F1.2b; até lá a criança só lê.
export const LIST_FIELDS = ['name', 'kind', 'icon', 'position', 'archived'] as const;
export const ITEM_FIELDS = [
  'list_id',
  'text',
  'quantity',
  'checked',
  'checked_by',
  'checked_at',
  'requested_by_person_id',
  'position',
] as const;
export const FAVORITE_FIELDS = ['list_id', 'text', 'quantity', 'use_count'] as const;

export type ListKind = 'shopping' | 'other';

type Actor = Pick<Me, 'role'>;

/** Vale para a lista e para o que está nela. */
export const canSeeList = (actor: Actor, kind: ListKind): boolean => actor.role !== 'child' || kind === 'shopping';

export const canWriteList = (actor: Actor): boolean => actor.role !== 'child';
