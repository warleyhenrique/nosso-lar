// Regras de docs/modulos/listas.md. As mesmas, com os mesmos exemplos de teste, em
// server/src/modules/lists/text.ts e no app (lists/ListRules.kt).
import type { ListFavorite, ListItem } from './api';

export const textKey = (text: string): string =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');

/** O item aberto com o mesmo texto, se houver. */
export const findOpenDuplicate = (items: readonly ListItem[], text: string): ListItem | undefined =>
  items.find((item) => !item.checked && textKey(item.text) === textKey(text));

const QUANTITY = /^(\d{1,6})(?:\s+(.+))?$/;
const MAX_QUANTITY = 40;

/** Sem quantidade vale 1. Inteiros da mesma unidade somam; o resto fica junto. */
export function sumQuantity(first: string | undefined, second: string | undefined): string {
  const a = first?.trim() || '1';
  const b = second?.trim() || '1';
  const left = QUANTITY.exec(a);
  const right = QUANTITY.exec(b);
  if (left && right && textKey(left[2] ?? '') === textKey(right[2] ?? '')) {
    const total = String(Number(left[1]) + Number(right[1]));
    return left[2] ? `${total} ${left[2]}` : total;
  }
  return `${a} + ${b}`.slice(0, MAX_QUANTITY).trim();
}

/** Os abertos pela ordem manual. */
export const orderOpen = (items: readonly ListItem[]): ListItem[] =>
  items.filter((item) => !item.checked).sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));

/** Os pegos pela hora de marcação. */
export const orderChecked = (items: readonly ListItem[]): ListItem[] =>
  items
    .filter((item) => item.checked)
    .sort((a, b) => (a.checked_at ?? '').localeCompare(b.checked_at ?? '') || a.id.localeCompare(b.id));

/**
 * A ordem nova de um item que vai para o lugar `to` entre os abertos: um número entre os vizinhos,
 * para só ele mudar.
 */
export function positionAt(open: readonly ListItem[], id: string, to: number): number {
  const others = open.filter((item) => item.id !== id);
  const before = others[to - 1]?.position;
  const after = others[to]?.position;
  if (before === undefined) return after === undefined ? 0 : after - 1;
  return after === undefined ? before + 1 : (before + after) / 2;
}

/** O favorito de mesmo texto, se houver. */
export const favoriteOf = (favorites: readonly ListFavorite[], text: string): ListFavorite | undefined =>
  favorites.find((favorite) => textKey(favorite.text) === textKey(text));

/** "Sempre compramos": os favoritos que não estão abertos na lista, por uso. */
export const missingFavorites = (favorites: readonly ListFavorite[], items: readonly ListItem[]): ListFavorite[] =>
  favorites
    .filter((favorite) => !findOpenDuplicate(items, favorite.text))
    .sort(
      (a, b) =>
        b.use_count - a.use_count || textKey(a.text).localeCompare(textKey(b.text)) || a.id.localeCompare(b.id),
    );
