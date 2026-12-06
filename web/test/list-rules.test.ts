import { describe, expect, it } from 'vitest';
import type { ListFavorite, ListItem } from '../src/api';
import {
  findOpenDuplicate,
  missingFavorites,
  orderChecked,
  orderOpen,
  positionAt,
  sumQuantity,
  textKey,
} from '../src/list-rules';

const item = (id: string, fields: Partial<ListItem> = {}): ListItem => ({
  id,
  list_id: 'mercado',
  text: id,
  checked: false,
  position: 0,
  ...fields,
});

describe('regras das listas', () => {
  // Os mesmos exemplos do servidor e do app.
  it.each([
    ['Leite', 'leite'],
    [' leite ', 'leite'],
    ['LEITE', 'leite'],
    ['Pão', 'pao'],
    ['Café  solúvel', 'cafe soluvel'],
  ])('compara %s', (raw, key) => expect(textKey(raw)).toBe(key));

  it.each([
    ['2', '', '3'],
    [undefined, undefined, '2'],
    ['2', '3', '5'],
    ['2 kg', '1 KG', '3 kg'],
    ['1 kg', '2', '1 kg + 2'],
    ['pacote grande', '', 'pacote grande + 1'],
  ])('soma %s com %s', (a, b, total) => expect(sumQuantity(a, b)).toBe(total));

  it('só um item aberto é repetido', () => {
    expect(findOpenDuplicate([item('leite')], 'Leite')?.id).toBe('leite');
    expect(findOpenDuplicate([item('leite', { checked: true })], 'Leite')).toBeUndefined();
  });

  it('abertos pela ordem manual, pegos pela hora', () => {
    const items = [
      item('b', { position: 2 }),
      item('a', { position: 1 }),
      item('d', { checked: true, checked_at: '2027-06-10T12:00:02.000Z' }),
      item('c', { checked: true, checked_at: '2027-06-10T12:00:01.000Z' }),
    ];
    expect(orderOpen(items).map((entry) => entry.id)).toEqual(['a', 'b']);
    expect(orderChecked(items).map((entry) => entry.id)).toEqual(['c', 'd']);
  });

  it('arrastar muda só a ordem do item levado', () => {
    const open = [item('a', { position: 0 }), item('b', { position: 1 }), item('c', { position: 2 })];
    expect(positionAt(open, 'c', 0)).toBe(-1);
    expect(positionAt(open, 'c', 1)).toBe(0.5);
    expect(positionAt(open, 'a', 2)).toBe(3);
  });
});

describe('sempre compramos', () => {
  const favorite = (text: string, uses = 0): ListFavorite => ({ id: text, list_id: 'mercado', text, use_count: uses });

  // O mesmo exemplo do app (ListRulesTest).
  it('mostra os que não estão abertos, por uso', () => {
    const favorites = [favorite('leite', 9), favorite('pão', 5), favorite('ovos', 1), favorite('café', 3)];
    const items = [item('1', { text: 'Leite' }), item('2', { text: 'pão' }), item('3', { text: 'café', checked: true })];
    expect(missingFavorites(favorites, items).map((found) => found.text)).toEqual(['café', 'ovos']);
  });
});
