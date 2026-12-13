// Listas no sync: critérios 1 e 4 de docs/modulos/listas.md e cenários de docs/05-sync.md.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { createTestDb } from './helpers/db.js';
import { openHouse } from './helpers/house.js';
import type { SyncClient } from './helpers/sync-client.js';

let database: Awaited<ReturnType<typeof createTestDb>>;
let house: Awaited<ReturnType<typeof openHouse>>;
let ana: SyncClient;
let bruno: SyncClient;
let market: string;
let milk: string;
let bread: string;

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
  ana = (await house.phone(house.ana)).client;
  bruno = (await house.phone(house.bruno)).client;
  market = ana.create({ name: 'Mercado', kind: 'shopping' }, 'list');
  milk = ana.create({ list_id: market, text: 'leite', checked: false, position: 0 }, 'list_item');
  bread = ana.create({ list_id: market, text: 'pão', checked: false, position: 1 }, 'list_item');
  expect((await ana.sync()).map((result) => result.status)).toEqual(Array(3).fill('accepted'));
  await bruno.sync();
});

/** Como o celular manda: o valor local de quem marcou vai junto, e a casa o ignora. */
const mark = (client: SyncClient, id: string, checked: boolean) =>
  client.change(
    id,
    { checked, checked_by: checked ? house.ana : null, checked_at: checked ? '2020-01-01T00:00:00.000Z' : null },
    'list_item',
  );

const state = (client: SyncClient, id: string) => {
  const { checked, checked_by: by, checked_at: at } = client.rows.get(id)!.values;
  return { checked, by, at };
};

describe('listas no sync', () => {
  it('critério 1: Bruno marca sem sinal e Ana vê depois, com quem marcou dito pela casa', async () => {
    mark(bruno, milk, true);
    mark(bruno, bread, true);
    await ana.pull();
    expect(ana.rows.get(milk)!.values.checked).toBe(false);

    await bruno.sync();
    await ana.pull();
    const expected = { checked: true, by: house.bruno, at: '2027-06-10T12:00:00.000Z' };
    for (const client of [ana, bruno]) {
      expect(state(client, milk)).toEqual(expected);
      expect(state(client, bread)).toEqual(expected);
    }
  });

  it.each(['ana primeiro', 'bruno primeiro'])('critério 4: vence quem chega por último (%s)', async (order) => {
    mark(ana, milk, true);
    await ana.sync();
    await bruno.pull();
    mark(ana, milk, true);
    mark(bruno, milk, false);
    const [first, last] = order === 'ana primeiro' ? [ana, bruno] : [bruno, ana];
    await first.sync();
    await last.sync();
    await first.pull();

    const checked = last === ana;
    for (const client of [ana, bruno]) {
      expect(client.rows.get(milk)!.values.checked).toBe(checked);
      expect(client.rows.get(milk)!.values.checked_by).toBe(checked ? house.ana : null);
    }
  });

  it('cenário 3: campos diferentes do mesmo item ficam os dois', async () => {
    mark(bruno, milk, true);
    ana.change(milk, { text: 'leite integral' }, 'list_item');
    await bruno.sync();
    await ana.sync();
    await bruno.pull();
    for (const client of [ana, bruno]) {
      expect(client.rows.get(milk)!.values).toMatchObject({ checked: true, text: 'leite integral' });
    }
  });

  it('cenário 4: apagar vence a edição que chega depois', async () => {
    ana.remove(milk, 'list_item');
    mark(bruno, milk, true);
    await ana.sync();
    const [result] = await bruno.sync();
    expect(result).toMatchObject({ status: 'rejected', reason: 'deleted' });
    expect(bruno.rows.has(milk)).toBe(false);
  });

  it('item novo numa lista apagada enquanto o celular estava sem rede volta como apagado', async () => {
    const eggs = bruno.create({ list_id: market, text: 'ovos' }, 'list_item');
    ana.remove(market, 'list');
    await ana.sync();
    const [result] = await bruno.sync();
    expect(result).toMatchObject({ status: 'rejected', reason: 'deleted' });
    for (const id of [market, milk, bread, eggs]) expect(bruno.rows.has(id)).toBe(false);
  });

  it('quem marcou não se grava sem marcar', async () => {
    bruno.change(milk, { checked_by: house.ana }, 'list_item');
    expect((await bruno.push())[0]).toMatchObject({ status: 'rejected', reason: 'invalid' });
  });

  describe('uso do favorito (ADR 0038)', () => {
    let favorite: string;
    beforeEach(async () => {
      favorite = ana.create({ list_id: market, text: 'Leite' }, 'list_favorite');
      await ana.sync();
      await bruno.sync();
    });

    const uses = async (client: SyncClient) => {
      await client.pull();
      return client.rows.get(favorite)!.values.use_count;
    };

    it('a casa soma ao marcar, e o uso chega pelo pull aos outros celulares', async () => {
      mark(bruno, milk, true);
      await bruno.sync();
      expect(await uses(ana)).toBe(1);
      expect(await uses(bruno)).toBe(1);
    });

    it('reenvio da mesma mudança não soma duas vezes', async () => {
      mark(bruno, milk, true);
      const changes = [...bruno.pending];
      await bruno.send(changes);
      await bruno.send(changes);
      expect(await uses(ana)).toBe(1);
    });

    it('dois celulares marcam o mesmo item sem rede: soma uma vez', async () => {
      mark(ana, milk, true);
      mark(bruno, milk, true);
      await ana.sync();
      await bruno.sync();
      expect(await uses(ana)).toBe(1);
    });

    it('desmarcar não diminui, e marcar de novo soma', async () => {
      for (const checked of [true, false]) {
        mark(bruno, milk, checked);
        await bruno.sync();
      }
      expect(await uses(ana)).toBe(1);
      mark(bruno, milk, true);
      await bruno.sync();
      expect(await uses(ana)).toBe(2);
    });

    it('marcar pela web soma igual, e vale o texto novo', async () => {
      const response = await house.app.inject({
        method: 'PATCH',
        url: `/api/v1/lists/${market}/items/${bread}`,
        headers: await house.web('ana'),
        payload: { text: 'leite', checked: true },
      });
      expect(response.statusCode).toBe(200);
      expect(await uses(ana)).toBe(1);
    });

    it('sem favorito de mesmo texto, marcar não cria nem soma', async () => {
      mark(bruno, bread, true);
      await bruno.sync();
      expect(await uses(ana)).toBe(0);
      const { rows } = await database.db.query('select 1 from list_favorite where list_id = $1', [market]);
      expect(rows).toHaveLength(1);
    });
  });

  describe('app anterior à F1.9b, que ainda manda a quantidade (ADR 0045)', () => {
    it('a quantidade vai para o fim do texto, e o próprio celular fica com o texto da casa', async () => {
      const eggs = bruno.create({ list_id: market, text: 'ovos', quantity: '12', checked: false }, 'list_item');
      const [result] = await bruno.sync();
      expect(result).toMatchObject({ status: 'accepted' });
      expect(result!.versions).not.toHaveProperty('text');
      expect(result!.versions).not.toHaveProperty('quantity');
      await ana.pull();
      for (const client of [ana, bruno]) {
        expect(client.rows.get(eggs)!.values).toMatchObject({ text: 'ovos 12', quantity: null });
      }
      const { rows } = await database.db.query('select text, text_key, quantity from list_item where id = $1', [eggs]);
      expect(rows).toEqual([{ text: 'ovos 12', text_key: 'ovos 12', quantity: null }]);
    });

    it('só a quantidade mudou: vai para o fim do texto que a casa tem', async () => {
      bruno.change(milk, { quantity: '2 L' }, 'list_item');
      await bruno.sync();
      await ana.pull();
      for (const client of [ana, bruno]) {
        expect(client.rows.get(milk)!.values).toMatchObject({ text: 'leite 2 L', quantity: null });
      }
    });

    it('quantidade vazia não muda o texto', async () => {
      bruno.change(milk, { text: 'leite integral', quantity: null }, 'list_item');
      expect(await bruno.sync()).toMatchObject([{ status: 'accepted' }]);
      await ana.pull();
      expect(ana.rows.get(milk)!.values).toMatchObject({ text: 'leite integral', quantity: null });
    });

    it('no favorito também', async () => {
      const coffee = bruno.create({ list_id: market, text: 'café', quantity: '500 g' }, 'list_favorite');
      await bruno.sync();
      await ana.pull();
      expect(ana.rows.get(coffee)!.values).toMatchObject({ text: 'café 500 g', quantity: null });
    });
  });

  it('ninguém grava o uso do favorito nem o pedido', async () => {
    bruno.change(milk, { requested_by_person_id: milk }, 'list_item');
    bruno.create({ list_id: market, text: 'café', use_count: 9 }, 'list_favorite');
    expect((await bruno.push()).map((result) => result.reason)).toEqual(['invalid', 'invalid']);
  });
});
