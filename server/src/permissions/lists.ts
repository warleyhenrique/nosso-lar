import type { Me } from '../auth/session.js';

// Linhas "Listas de compras", "Outras listas" e "Favoritos" de docs/02-permissoes.md.
// A criança pede itens em lista de compras e só mexe nos próprios pedidos (ADR 0007).
// `quantity` fica só para o app anterior à F1.9b: a casa junta ao texto e grava nula (ADR 0045).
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

/** Listas e favoritos. Os itens têm regra própria, por causa do pedido. */
export const canWriteList = (actor: Actor): boolean => actor.role !== 'child';

export interface ItemTarget {
  kind: ListKind;
  /** O item é um pedido de quem está gravando. */
  ownRequest: boolean;
}

type ItemValues = Partial<Record<(typeof ITEM_FIELDS)[number], unknown>>;

const REQUEST_FIELDS: readonly string[] = ['text', 'quantity'];

/** A criança cria o item sem marcar, e no próprio pedido muda só o texto (e a quantidade, no app anterior). */
export function canWriteItem(actor: Actor, target: ItemTarget, creating: boolean, values: ItemValues): boolean {
  if (actor.role !== 'child') return true;
  if (target.kind !== 'shopping') return false;
  if (creating) return !values.checked && values.checked_by == null && values.checked_at == null;
  const sent = Object.entries(values).filter(([, value]) => value !== undefined);
  return target.ownRequest && sent.every(([field]) => REQUEST_FIELDS.includes(field));
}

export const canDeleteItem = (actor: Actor, target: ItemTarget): boolean =>
  actor.role !== 'child' || (target.kind === 'shopping' && target.ownRequest);
