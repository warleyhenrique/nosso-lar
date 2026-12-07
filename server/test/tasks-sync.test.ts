// Tarefas no sync: critério 7 de docs/modulos/tarefas.md e cenários de docs/05-sync.md.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { createTestDb } from './helpers/db.js';
import { addPerson, addUser, seedTags, TAGS } from './helpers/family.js';
import { openHouse } from './helpers/house.js';
import type { SyncClient } from './helpers/sync-client.js';

let database: Awaited<ReturnType<typeof createTestDb>>;
let house: Awaited<ReturnType<typeof openHouse>>;
let ana: SyncClient;
let bruno: SyncClient;
let school: string;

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
  await seedTags(database.db);
  ana = (await house.phone(house.ana)).client;
  bruno = (await house.phone(house.bruno)).client;
  school = ana.create({ title: 'Assinar a agenda escolar', due_date: '2027-06-11', tag_ids: [TAGS.school] }, 'task');
  expect((await ana.sync()).map((result) => result.status)).toEqual(['accepted']);
  await bruno.sync();
});

const mark = (client: SyncClient, id: string, done: boolean) =>
  client.change(id, { done_at: done ? '2020-01-01T00:00:00.000Z' : null, done_by: done ? house.ana : null }, 'task');

const reasons = async (client: SyncClient) => (await client.sync()).map((result) => result.reason);

const childClient = async () => {
  const userId = await addUser(database.db, 'clara');
  const { client } = await house.phone(userId);
  await database.db.query(`update "user" set role = 'child' where id = $1`, [userId]);
  const { rows } = await database.db.query('select person_id from "user" where id = $1', [userId]);
  return { client, personId: rows[0].person_id as string };
};

describe('tarefas no sync', () => {
  it('o celular recebe as etiquetas de fábrica e a tarefa inteira', () => {
    expect(bruno.rows.get(TAGS.school)!.values).toMatchObject({ name: 'escola', builtin: true });
    expect(bruno.rows.get(school)!.values).toMatchObject({
      title: 'Assinar a agenda escolar',
      due_date: '2027-06-11',
      tag_ids: [TAGS.school],
    });
  });

  it.each(['quem marcou primeiro', 'quem renomeou primeiro'])(
    'critério 7: feita e com o título novo (%s)',
    async (order) => {
      mark(bruno, school, true);
      ana.change(school, { title: 'Assinar a agenda' }, 'task');
      const [first, last] = order === 'quem marcou primeiro' ? [bruno, ana] : [ana, bruno];
      await first.sync();
      await last.sync();
      await first.pull();
      for (const client of [ana, bruno]) {
        expect(client.rows.get(school)!.values).toMatchObject({
          title: 'Assinar a agenda',
          done_by: house.bruno,
          done_at: '2027-06-10T12:00:00.000Z',
        });
      }
    },
  );

  it('cenário 3: no mesmo campo vence quem chega por último', async () => {
    ana.change(school, { title: 'da Ana' }, 'task');
    bruno.change(school, { title: 'do Bruno' }, 'task');
    await bruno.sync();
    await ana.sync();
    await bruno.pull();
    expect(bruno.rows.get(school)!.values.title).toBe('da Ana');
    expect(ana.rows.get(school)!.values.title).toBe('da Ana');
  });

  it('cenário 4: apagar vence a edição feita sem rede', async () => {
    ana.remove(school, 'task');
    await ana.sync();
    bruno.change(school, { title: 'outra' }, 'task');
    expect(await reasons(bruno)).toEqual(['deleted']);
    expect(bruno.rows.has(school)).toBe(false);
  });

  it('cenário 5: reenviar o mesmo lote não duplica', async () => {
    bruno.create({ title: 'nova' }, 'task');
    const batch = [...bruno.pending];
    const first = await bruno.send(batch);
    const again = await bruno.send(batch);
    expect(again.json()).toEqual(first.json());
    expect((await database.db.query('select 1 from task')).rowCount).toBe(2);
  });

  it('pessoa de um lado e grupo do outro, sem rede: fica um só, o último', async () => {
    const davi = await addPerson(database.db, { name: 'Davi Souza' });
    const kids = ana.create({ name: 'filhos', member_person_ids: [davi] }, 'group');
    await ana.sync();
    ana.change(school, { assignee_person_id: davi, assignee_group_id: null }, 'task');
    bruno.change(school, { assignee_person_id: null, assignee_group_id: kids }, 'task');
    await ana.sync();
    await bruno.sync();
    await ana.pull();
    for (const client of [ana, bruno]) {
      expect(client.rows.get(school)!.values.assignee_group_id).toBe(kids);
      expect(client.rows.get(school)!.values.assignee_person_id).toBeNull();
    }
  });

  it('quem faz foi apagado enquanto a mudança esperava: a tarefa fica sem dono', async () => {
    const davi = await addPerson(database.db, { name: 'Davi Souza' });
    ana.remove(davi, 'person');
    await ana.sync();
    bruno.change(school, { assignee_person_id: davi, assignee_group_id: null }, 'task');
    expect(await reasons(bruno)).toEqual([undefined]);
    expect(bruno.rows.get(school)!.values.assignee_person_id).toBeNull();
  });

  it('a data tirada de um lado recusa a hora posta do outro', async () => {
    ana.change(school, { due_date: null }, 'task');
    await ana.sync();
    bruno.change(school, { due_time: '10:00' }, 'task');
    expect(await reasons(bruno)).toEqual(['invalid']);
  });

  it('desmarcar sem rede e mandar no dia seguinte é recusado', async () => {
    mark(bruno, school, true);
    await bruno.sync();
    house.clock.now += 24 * 60 * 60_000;
    mark(bruno, school, false);
    expect(await reasons(bruno)).toEqual(['invalid']);
  });
});

describe('o pull da criança', () => {
  it('perde a tarefa que passa para outro e ganha a que passa para ela, inteira', async () => {
    const clara = await childClient();
    await clara.client.pull();
    expect(clara.client.rows.has(school)).toBe(false);

    ana.change(school, { assignee_person_id: clara.personId, assignee_group_id: null }, 'task');
    await ana.sync();
    await clara.client.pull();
    expect(clara.client.rows.get(school)!.values).toMatchObject({
      title: 'Assinar a agenda escolar',
      due_date: '2027-06-11',
      tag_ids: [TAGS.school],
    });

    const davi = await addPerson(database.db, { name: 'Davi Souza' });
    ana.change(school, { assignee_person_id: davi, assignee_group_id: null }, 'task');
    await ana.sync();
    const page = await clara.client.page();
    const revoke = page.changes.find((change) => change.entity_id === school)!;
    expect(revoke).toMatchObject({ op: 'revoke', fields: {}, versions: {} });
    await clara.client.pull();
    expect(clara.client.rows.has(school)).toBe(false);
  });

  it('entra no grupo e recebe a tarefa; sai e a perde', async () => {
    const clara = await childClient();
    const kids = ana.create({ name: 'filhos' }, 'group');
    const dog = ana.create({ title: 'Dar comida ao cachorro', assignee_group_id: kids }, 'task');
    await ana.sync();
    await clara.client.pull();
    expect(clara.client.rows.has(dog)).toBe(false);

    ana.change(kids, { member_person_ids: [clara.personId] }, 'group');
    await ana.sync();
    await clara.client.pull();
    expect(clara.client.rows.get(dog)!.values.title).toBe('Dar comida ao cachorro');

    ana.change(kids, { member_person_ids: [] }, 'group');
    await ana.sync();
    await clara.client.pull();
    expect(clara.client.rows.has(dog)).toBe(false);
  });

  it('o grupo apagado tira a tarefa, e o que ela marcou sem rede é recusado', async () => {
    const clara = await childClient();
    const kids = ana.create({ name: 'filhos', member_person_ids: [clara.personId] }, 'group');
    const dog = ana.create({ title: 'Dar comida ao cachorro', assignee_group_id: kids }, 'task');
    await ana.sync();
    await clara.client.pull();
    expect(clara.client.rows.get(TAGS.school)!.values.name).toBe('escola');
    expect(clara.client.rows.has(dog)).toBe(true);

    ana.remove(kids, 'group');
    await ana.sync();
    mark(clara.client, dog, true);
    expect(await reasons(clara.client)).toEqual(['forbidden']);
    expect(clara.client.rows.has(dog)).toBe(false);
  });

  it('o adulto não recebe as entradas de `grant`', async () => {
    const kids = ana.create({ name: 'filhos' }, 'group');
    const dog = ana.create({ title: 'Dar comida ao cachorro', assignee_group_id: kids }, 'task');
    await ana.sync();
    await bruno.pull();
    ana.change(kids, { member_person_ids: [] }, 'group');
    await ana.sync();
    const page = await bruno.page();
    expect(page.changes.map((change) => change.entity_id)).not.toContain(dog);
  });

  it('a tarefa apagada some, mesmo tendo mudado de dono antes de ela sincronizar', async () => {
    const clara = await childClient();
    ana.change(school, { assignee_person_id: clara.personId, assignee_group_id: null }, 'task');
    await ana.sync();
    await clara.client.pull();
    ana.remove(school, 'task');
    await ana.sync();
    await clara.client.pull();
    expect(clara.client.rows.has(school)).toBe(false);
  });
});
