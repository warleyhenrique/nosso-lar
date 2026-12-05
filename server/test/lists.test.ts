// Listas, itens e a matriz de permissões (docs/modulos/listas.md e 02-permissoes.md).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { textKey } from '../src/modules/lists/text.js';
import { createTestDb } from './helpers/db.js';
import { addUser } from './helpers/family.js';
import { openHouse } from './helpers/house.js';

let database: Awaited<ReturnType<typeof createTestDb>>;
let house: Awaited<ReturnType<typeof openHouse>>;
type Headers = Record<string, string>;
type Json = Record<string, unknown> & { id: string };
let ana: Headers;
let bruno: Headers;

beforeAll(async () => {
  database = await createTestDb();
  await migrate(database.db);
});
afterAll(async () => {
  await house.app.close();
  await database.drop();
});
beforeEach(async () => {
  await house?.app.close();
  house = await openHouse(database.db);
  ana = await house.web('ana');
  bruno = await house.web('bruno');
});

const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, headers: Headers, payload?: object) =>
  house.app.inject({ method, url: `/api/v1${url}`, headers, ...(payload && { payload }) });

const create = async (url: string, payload: object, headers = ana) => {
  const response = await call('POST', url, headers, payload);
  expect(response.statusCode).toBe(201);
  return response.json() as Json;
};

const get = async (url: string, headers = ana) => (await call('GET', url, headers)).json() as Json[];

/** A criança não entra na web: é um celular pareado antes de o papel virar criança. */
const childPhone = async () => {
  const userId = await addUser(database.db, 'clara');
  const phone = await house.phone(userId);
  await database.db.query(`update "user" set role = 'child' where id = $1`, [userId]);
  return phone;
};

/** Mercado e Farmácia (compras) e Presentes (outra), como na família de exemplo. */
const sample = async () => {
  const market = await create('/lists', { name: 'Mercado', kind: 'shopping', icon: 'cart' });
  const pharmacy = await create('/lists', { name: 'Farmácia', kind: 'shopping', icon: 'pill' });
  const gifts = await create('/lists', { name: 'Presentes', kind: 'other', icon: 'gift' });
  const milk = await create(`/lists/${market.id}/items`, { text: 'Leite', quantity: '2' });
  const gift = await create(`/lists/${gifts.id}/items`, { text: 'Presente da Vó Helena' });
  const eggs = await create(`/lists/${market.id}/favorites`, { text: 'Ovos' });
  return { market, pharmacy, gifts, milk, gift, eggs };
};

describe('o texto comparado', () => {
  it.each([
    ['Leite', 'leite'],
    [' leite ', 'leite'],
    ['LEITE', 'leite'],
    ['Pão', 'pao'],
    ['Café  solúvel', 'cafe soluvel'],
  ])('%s', (raw, key) => expect(textKey(raw)).toBe(key));
});

describe('admin e member', () => {
  it.each(['ana', 'bruno'])('%s cria, vê, edita e apaga lista, item e favorito', async (who) => {
    const headers = who === 'ana' ? ana : bruno;
    for (const kind of ['shopping', 'other']) {
      const list = await create('/lists', { name: kind, kind }, headers);
      expect(list).toMatchObject({ icon: 'list', archived: false });
      const items = `/lists/${list.id}/items`;
      const item = await create(items, { text: 'pão' }, headers);
      expect(item).toMatchObject({ list_id: list.id, checked: false });
      const marked = await call('PATCH', `${items}/${item.id}`, headers, { checked: true });
      expect(marked.json()).toMatchObject({
        checked: true,
        checked_by: who === 'ana' ? house.ana : house.bruno,
        checked_at: '2027-06-10T12:00:00.000Z',
      });
      const unmarked = await call('PATCH', `${items}/${item.id}`, headers, { checked: false });
      expect(unmarked.json()).not.toHaveProperty('checked_by');
      expect((await call('DELETE', `${items}/${item.id}`, headers)).statusCode).toBe(204);
      expect(await get(items, headers)).toEqual([]);

      const renamed = await call('PATCH', `/lists/${list.id}`, headers, { name: 'x', archived: true });
      expect(renamed.json()).toMatchObject({ name: 'x', archived: true, kind });
      expect((await call('DELETE', `/lists/${list.id}`, headers)).statusCode).toBe(204);
    }
    const shop = await create('/lists', { name: 'Mercado', kind: 'shopping' }, headers);
    const favorites = `/lists/${shop.id}/favorites`;
    const favorite = await create(favorites, { text: 'café' }, headers);
    expect(favorite).toMatchObject({ use_count: 0 });
    const patched = await call('PATCH', `${favorites}/${favorite.id}`, headers, { quantity: '500 g' });
    expect(patched.json()).toMatchObject({ quantity: '500 g' });
    expect((await call('DELETE', `${favorites}/${favorite.id}`, headers)).statusCode).toBe(204);
  });
});

describe('criança', () => {
  it('critério 5: vê só as listas de compras, com itens e favoritos', async () => {
    const { market, gifts } = await sample();
    const child = await childPhone();
    expect((await get('/lists', child.auth)).map((list) => list.name)).toEqual(['Mercado', 'Farmácia']);
    expect(await get(`/lists/${market.id}/items`, child.auth)).toHaveLength(1);
    expect(await get(`/lists/${market.id}/favorites`, child.auth)).toHaveLength(1);
    expect((await call('GET', `/lists/${gifts.id}/items`, child.auth)).statusCode).toBe(404);
    expect((await call('GET', `/lists/${gifts.id}/favorites`, child.auth)).statusCode).toBe(404);
  });

  it('o sync não manda a ela outra lista, nem os itens, nem as marcas de exclusão', async () => {
    const { market, gifts, gift, milk } = await sample();
    const child = await childPhone();
    await child.client.pull();
    expect(child.client.rows.has(market.id)).toBe(true);
    expect(child.client.rows.has(milk.id)).toBe(true);
    expect(child.client.rows.has(gifts.id)).toBe(false);
    expect(child.client.rows.has(gift.id)).toBe(false);

    const before = child.client.cursor;
    expect((await call('DELETE', `/lists/${gifts.id}`, ana)).statusCode).toBe(204);
    const page = await child.client.page();
    expect(page.changes).toEqual([]);
    expect(page.next_cursor).toBeGreaterThan(before);
  });

  it('não grava lista, item nem favorito (o pedido entra na F1.2b)', async () => {
    const { market, milk, eggs } = await sample();
    const child = await childPhone();
    await child.client.pull();
    child.client.create({ name: 'Minha', kind: 'shopping' }, 'list');
    child.client.change(market.id, { name: 'outro' }, 'list');
    child.client.change(milk.id, { checked: true }, 'list_item');
    child.client.change(eggs.id, { text: 'chocolate' }, 'list_favorite');
    child.client.remove(milk.id, 'list_item');
    const results = await child.client.push();
    expect(results.map((result) => result.reason)).toEqual(Array(5).fill('forbidden'));
  });
});

describe('regras', () => {
  it('recusa mudar o tipo da lista e a lista de um item', async () => {
    const { market, pharmacy, milk } = await sample();
    expect((await call('PATCH', `/lists/${market.id}`, ana, { kind: 'other' })).statusCode).toBe(400);
    const moved = await call('PATCH', `/lists/${market.id}/items/${milk.id}`, ana, { list_id: pharmacy.id });
    expect(moved.statusCode).toBe(400);
  });

  it('recusa favorito repetido ou fora de lista de compras', async () => {
    const { market, gifts } = await sample();
    expect((await call('POST', `/lists/${market.id}/favorites`, ana, { text: ' OVOS ' })).statusCode).toBe(400);
    expect((await call('POST', `/lists/${gifts.id}/favorites`, ana, { text: 'meia' })).statusCode).toBe(400);
  });

  it('o endereço de uma lista não muda item de outra', async () => {
    const { pharmacy, milk } = await sample();
    const url = `/lists/${pharmacy.id}/items/${milk.id}`;
    expect((await call('PATCH', url, ana, { checked: true })).statusCode).toBe(404);
    expect((await call('DELETE', url, ana)).statusCode).toBe(404);
  });

  it('item novo entra no fim', async () => {
    const { market, milk } = await sample();
    const bread = await create(`/lists/${market.id}/items`, { text: 'pão' });
    expect(bread.position).toBeGreaterThan(milk.position as number);
  });

  it('apagar a lista apaga itens e favoritos, sem deixar o conteúdo', async () => {
    const { market, milk, eggs } = await sample();
    expect((await call('DELETE', `/lists/${market.id}`, ana)).statusCode).toBe(204);
    const { rows } = await database.db.query(
      `select text, text_key, deleted_at is not null as gone from list_item where id = $1
       union all select text, text_key, deleted_at is not null from list_favorite where id = $2`,
      [milk.id, eggs.id],
    );
    expect(rows).toEqual(Array(2).fill({ text: '', text_key: '', gone: true }));
    expect((await call('POST', `/lists/${market.id}/items`, ana, { text: 'pão' })).statusCode).toBe(409);
    expect((await call('GET', `/lists/${market.id}/items`, ana)).statusCode).toBe(404);
  });
});
