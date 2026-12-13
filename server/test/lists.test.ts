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
const childPhone = async (login = 'clara') => {
  const userId = await addUser(database.db, login);
  const phone = await house.phone(userId);
  await database.db.query(`update "user" set role = 'child' where id = $1`, [userId]);
  return phone;
};

/** Mercado e Farmácia (compras) e Presentes (outra), como na família de exemplo. */
const sample = async () => {
  const market = await create('/lists', { name: 'Mercado', kind: 'shopping', icon: 'cart' });
  const pharmacy = await create('/lists', { name: 'Farmácia', kind: 'shopping', icon: 'pill' });
  const gifts = await create('/lists', { name: 'Presentes', kind: 'other', icon: 'gift' });
  const milk = await create(`/lists/${market.id}/items`, { text: 'Leite 2' });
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

// Uma célula da matriz de docs/02-permissoes.md por teste.
const adultCrud = async (headers: Headers, userId: string, kind: 'shopping' | 'other') => {
  const list = await create('/lists', { name: kind, kind }, headers);
  expect(list).toMatchObject({ icon: 'list', archived: false });
  expect((await get('/lists', headers)).map((row) => row.id)).toContain(list.id);
  const items = `/lists/${list.id}/items`;
  const item = await create(items, { text: 'pão' }, headers);
  expect(item).toMatchObject({ list_id: list.id, checked: false });
  expect(item).not.toHaveProperty('requested_by_person_id');
  const marked = await call('PATCH', `${items}/${item.id}`, headers, { checked: true });
  expect(marked.json()).toMatchObject({ checked: true, checked_by: userId, checked_at: '2027-06-10T12:00:00.000Z' });
  const unmarked = await call('PATCH', `${items}/${item.id}`, headers, { checked: false });
  expect(unmarked.json()).not.toHaveProperty('checked_by');
  expect((await call('DELETE', `${items}/${item.id}`, headers)).statusCode).toBe(204);
  expect(await get(items, headers)).toEqual([]);

  const renamed = await call('PATCH', `/lists/${list.id}`, headers, { name: 'x', archived: true });
  expect(renamed.json()).toMatchObject({ name: 'x', archived: true, kind });
  expect((await call('DELETE', `/lists/${list.id}`, headers)).statusCode).toBe(204);
};

const adultFavorites = async (headers: Headers) => {
  const shop = await create('/lists', { name: 'Mercado', kind: 'shopping' }, headers);
  const favorites = `/lists/${shop.id}/favorites`;
  const favorite = await create(favorites, { text: 'café' }, headers);
  expect(favorite).toMatchObject({ use_count: 0 });
  expect(await get(favorites, headers)).toHaveLength(1);
  // Só o app anterior à F1.9b manda a quantidade: vai para o fim do texto, e a web nunca a recebe.
  const patched = (await call('PATCH', `${favorites}/${favorite.id}`, headers, { quantity: '500 g' })).json();
  expect(patched).toMatchObject({ text: 'café 500 g' });
  expect(patched).not.toHaveProperty('quantity');
  expect((await call('DELETE', `${favorites}/${favorite.id}`, headers)).statusCode).toBe(204);
};

/** O que a casa respondeu a cada mudança da fila. `undefined` é aceito. */
const reasons = async (phone: Awaited<ReturnType<typeof childPhone>>) =>
  (await phone.client.push()).map((result) => result.reason);

const requestedBy = async (id: string) =>
  (await database.db.query('select requested_by_person_id from list_item where id = $1', [id])).rows[0]
    .requested_by_person_id;

const claraPerson = async () =>
  (await database.db.query(`select person_id from "user" where login = 'clara'`)).rows[0].person_id as string;

describe('matriz de permissões', () => {
  it('admin: listas de compras, vê, cria, edita e apaga', () => adultCrud(ana, house.ana, 'shopping'));
  it('member: listas de compras, vê, cria, edita e apaga', () => adultCrud(bruno, house.bruno, 'shopping'));
  it('admin: outras listas, vê, cria, edita e apaga', () => adultCrud(ana, house.ana, 'other'));
  it('member: outras listas, vê, cria, edita e apaga', () => adultCrud(bruno, house.bruno, 'other'));
  it('admin: favoritos, vê, cria, edita e apaga', () => adultFavorites(ana));
  it('member: favoritos, vê, cria, edita e apaga', () => adultFavorites(bruno));

  it('criança: listas de compras, vê e pede; só mexe nos próprios pedidos e não marca', async () => {
    const { market, milk } = await sample();
    const child = await childPhone();
    await child.client.pull();
    expect(child.client.rows.has(milk.id)).toBe(true);

    const yogurt = child.client.create({ list_id: market.id, text: 'iogurte', checked: false }, 'list_item');
    expect(await reasons(child)).toEqual([undefined]);
    child.client.change(yogurt, { text: 'iogurte de morango', quantity: '2' }, 'list_item');
    expect(await reasons(child)).toEqual([undefined]);

    child.client.change(yogurt, { checked: true }, 'list_item');
    child.client.change(yogurt, { position: 0 }, 'list_item');
    child.client.change(milk.id, { checked: true }, 'list_item');
    child.client.change(milk.id, { text: 'refrigerante' }, 'list_item');
    child.client.remove(milk.id, 'list_item');
    child.client.create({ list_id: market.id, text: 'suco', checked: true }, 'list_item');
    child.client.create({ name: 'Minha', kind: 'shopping' }, 'list');
    child.client.change(market.id, { name: 'outro' }, 'list');
    child.client.remove(market.id, 'list');
    expect(await reasons(child)).toEqual(Array(9).fill('forbidden'));

    child.client.remove(yogurt, 'list_item');
    expect(await reasons(child)).toEqual([undefined]);
  });

  it('criança: outras listas, nada', async () => {
    const { gifts, gift } = await sample();
    const child = await childPhone();
    expect((await get('/lists', child.auth)).map((list) => list.name)).not.toContain('Presentes');
    expect((await call('GET', `/lists/${gifts.id}/items`, child.auth)).statusCode).toBe(404);
    child.client.create({ name: 'Segredos', kind: 'other' }, 'list');
    child.client.change(gifts.id, { name: 'x' }, 'list');
    child.client.remove(gifts.id, 'list');
    child.client.create({ list_id: gifts.id, text: 'bicicleta' }, 'list_item');
    child.client.change(gift.id, { text: 'x' }, 'list_item');
    child.client.remove(gift.id, 'list_item');
    expect(await reasons(child)).toEqual(Array(6).fill('forbidden'));
  });

  it('criança: favoritos, só vê os das listas de compras', async () => {
    const { market, gifts, eggs } = await sample();
    const child = await childPhone();
    expect(await get(`/lists/${market.id}/favorites`, child.auth)).toHaveLength(1);
    expect((await call('GET', `/lists/${gifts.id}/favorites`, child.auth)).statusCode).toBe(404);
    child.client.create({ list_id: market.id, text: 'chocolate' }, 'list_favorite');
    child.client.change(eggs.id, { text: 'chocolate' }, 'list_favorite');
    child.client.remove(eggs.id, 'list_favorite');
    expect(await reasons(child)).toEqual(Array(3).fill('forbidden'));
  });
});

describe('pedido de criança', () => {
  it('critério 5: recebe só Mercado e Farmácia, o iogurte sai como pedido da Clara e marcar é recusado', async () => {
    const { market, milk } = await sample();
    const child = await childPhone();
    expect((await get('/lists', child.auth)).map((list) => list.name)).toEqual(['Mercado', 'Farmácia']);
    await child.client.pull();
    const yogurt = child.client.create({ list_id: market.id, text: 'iogurte', checked: false }, 'list_item');
    child.client.change(milk.id, { checked: true }, 'list_item');
    expect(await reasons(child)).toEqual([undefined, 'forbidden']);
    expect(await requestedBy(yogurt)).toBe(await claraPerson());
    await child.client.pull();
    expect(child.client.rows.get(yogurt)!.values.requested_by_person_id).toBe(await claraPerson());
  });

  it('o pedido apagado por um adulto volta como apagado para quem o editava sem rede', async () => {
    const { market } = await sample();
    const child = await childPhone();
    const yogurt = child.client.create({ list_id: market.id, text: 'iogurte' }, 'list_item');
    await child.client.sync();
    expect((await call('DELETE', `/lists/${market.id}/items/${yogurt}`, ana)).statusCode).toBe(204);
    child.client.change(yogurt, { quantity: '2' }, 'list_item');
    expect(await reasons(child)).toEqual(['deleted']);
  });

  it('apagada a pessoa que pediu, o item fica sem o "pedido por"', async () => {
    const { market } = await sample();
    const child = await childPhone();
    const yogurt = child.client.create({ list_id: market.id, text: 'iogurte' }, 'list_item');
    await child.client.sync();
    const person = await claraPerson();
    const adult = (await house.phone(house.ana)).client;
    await adult.pull();
    expect(adult.rows.get(yogurt)!.values.requested_by_person_id).toBe(person);

    await database.db.query(`update "user" set active = false where login = 'clara'`);
    expect((await call('DELETE', `/people/${person}`, ana)).statusCode).toBe(204);
    expect(await requestedBy(yogurt)).toBeNull();
    await adult.pull();
    expect(adult.rows.get(yogurt)!.values.requested_by_person_id).toBeNull();
  });
});

describe('o que mais vale para o pedido', () => {
  it('já pego por um adulto, continua dela para editar e apagar; o de outra criança, não', async () => {
    const { market } = await sample();
    const child = await childPhone();
    const other = await childPhone('davi');
    const yogurt = child.client.create({ list_id: market.id, text: 'iogurte' }, 'list_item');
    await child.client.sync();
    await call('PATCH', `/lists/${market.id}/items/${yogurt}`, ana, { checked: true });

    await other.client.pull();
    other.client.change(yogurt, { text: 'suco' }, 'list_item');
    other.client.remove(yogurt, 'list_item');
    expect(await reasons(other)).toEqual(['forbidden', 'forbidden']);

    child.client.change(yogurt, { quantity: '2' }, 'list_item');
    child.client.remove(yogurt, 'list_item');
    expect(await reasons(child)).toEqual([undefined, undefined]);
  });

  it('entra no fim, mesmo que o celular mande outra ordem', async () => {
    const { market, milk } = await sample();
    const child = await childPhone();
    const yogurt = child.client.create({ list_id: market.id, text: 'iogurte', position: -5 }, 'list_item');
    await child.client.sync();
    expect(child.client.rows.get(yogurt)!.values.position).toBeGreaterThan(milk.position as number);
  });
});

describe('criança', () => {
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

  it('critério 3: os favoritos vêm por uso', async () => {
    const { market, milk, eggs } = await sample();
    const favorites = `/lists/${market.id}/favorites`;
    await create(favorites, { text: 'café' });
    // O item é "Leite 2": conta para o favorito de mesmo texto.
    await create(favorites, { text: 'leite 2' });
    await call('PATCH', `/lists/${market.id}/items/${milk.id}`, ana, { checked: true });
    const rows = await get(favorites);
    expect(rows.map((row) => row.text)).toEqual(['leite 2', 'café', 'Ovos']);
    expect(rows[2]!.id).toBe(eggs.id);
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
