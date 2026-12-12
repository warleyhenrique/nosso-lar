// Tarefa criada a partir de um aviso de saúde (F2.5): critérios 3 e 4 de docs/modulos/saude.md,
// a linha do link em docs/02-permissoes.md e os cenários 48 a 51 de docs/05-sync.md.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { updateUser } from '../src/auth/accounts.js';
import { migrate } from '../src/db/migrate.js';
import { createTestDb } from './helpers/db.js';
import { addPerson, addUser, PASSWORD } from './helpers/family.js';
import { openHouse } from './helpers/house.js';
import type { SyncClient } from './helpers/sync-client.js';

type Headers = Record<string, string>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

let database: Awaited<ReturnType<typeof createTestDb>>;
let house: Awaited<ReturnType<typeof openHouse>>;
let ana: Headers;
let bruno: Headers;
let anaPhone: SyncClient;
let brunoPhone: SyncClient;
let p: { ana: string; davi: string; helena: string };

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
  const davi = await addPerson(database.db, {
    name: 'Davi Souza',
    birth_date: '2020-03-15',
    guardian_user_ids: [house.ana, house.bruno],
  });
  const helena = await addPerson(database.db, {
    name: 'Helena Souza',
    birth_date: '1950-01-01',
    guardian_user_ids: [house.ana],
  });
  const own = await database.db.query('select person_id from "user" where id = $1', [house.ana]);
  p = { ana: own.rows[0].person_id as string, davi, helena };
  ana = await house.web('ana');
  bruno = await house.web('bruno');
  for (const headers of [ana, bruno]) await ok('POST', '/session/health-unlock', { password: PASSWORD }, headers);
  anaPhone = (await house.phone(house.ana)).client;
  brunoPhone = (await house.phone(house.bruno)).client;
});

const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object, headers = ana) =>
  house.app.inject({ method, url: `/api/v1${url}`, headers, ...(payload && { payload }) });
const ok = async (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object, headers = ana) => {
  const response = await call(method, url, payload, headers);
  expect(response.statusCode, response.body).toBeLessThan(300);
  return (response.body ? response.json() : {}) as Json;
};

const exam = (personId: string, headers = ana) =>
  ok('POST', '/exams', { person_id: personId, name: 'hemograma', status: 'requested' }, headers);
const task = (source: { source_kind: string; source_id: string }, title = 'Marcar consulta', headers = ana) =>
  ok('POST', '/tasks', { title, ...source }, headers);
const listed = async (id: string, headers = ana) =>
  ((await ok('GET', '/tasks', undefined, headers)) as unknown as Json[]).find((one) => one.id === id)!;
const link = (values: Json | undefined) => [values?.source_kind ?? null, values?.source_id ?? null];

describe('critério 3: a tarefa nasce ligada ao aviso', () => {
  it('Ana cria da vacina do Davi e os dois responsáveis recebem o link', async () => {
    const dose = await ok('POST', '/vaccinations', { person_id: p.davi, vaccine: 'Gripe', applied_on: '2027-05-01' });
    const created = await task({ source_kind: 'vaccination', source_id: dose.id }, 'Dar a dose de Gripe de Davi');
    expect(link(created)).toEqual(['vaccination', dose.id]);
    expect(link(await listed(created.id, bruno))).toEqual(['vaccination', dose.id]);
    await brunoPhone.pull();
    expect(link(brunoPhone.rows.get(created.id)?.values)).toEqual(['vaccination', dose.id]);
  });
});

describe('critério 4 e a permissão: quem não vê a saúde não recebe o link', () => {
  it('a tarefa do exame da Ana chega ao Bruno com o título e sem o link', async () => {
    const own = await exam(p.ana);
    const created = await task({ source_kind: 'exam', source_id: own.id });
    expect(link(created)).toEqual(['exam', own.id]);
    const seen = await listed(created.id, bruno);
    expect(seen.title).toBe('Marcar consulta');
    expect(link(seen)).toEqual([null, null]);
    await brunoPhone.pull();
    expect(brunoPhone.rows.get(created.id)?.values.title).toBe('Marcar consulta');
    expect(link(brunoPhone.rows.get(created.id)?.values)).toEqual([null, null]);
    expect(JSON.stringify([...brunoPhone.rows.values()])).not.toContain(own.id);
    const patched = await ok('PATCH', `/tasks/${created.id}`, { title: 'Marcar o médico' }, bruno);
    expect(link(patched)).toEqual([null, null]);
    expect(link(await listed(created.id))).toEqual(['exam', own.id]);
  });

  it('Bruno com o id do exame da Ana, ou um id que não existe, cria igual e sem link', async () => {
    const own = await exam(p.ana);
    for (const source_id of [own.id as string, randomUUID()]) {
      const created = await task({ source_kind: 'exam', source_id }, 'Marcar consulta', bruno);
      expect(link(created)).toEqual([null, null]);
      expect(link(await listed(created.id))).toEqual([null, null]);
    }
  });

  it('o link não muda depois, e vai em par', async () => {
    const own = await exam(p.ana);
    const created = await task({ source_kind: 'exam', source_id: own.id });
    const changed = await call('PATCH', `/tasks/${created.id}`, { source_kind: null, source_id: null });
    expect(changed.statusCode).toBe(400);
    expect((await call('POST', '/tasks', { title: 'x', source_kind: 'exam' })).statusCode).toBe(400);
  });

  it('a criança com login não recebe o link', async () => {
    const dose = await ok('POST', '/vaccinations', { person_id: p.davi, vaccine: 'Gripe', applied_on: '2027-05-01' });
    const userId = await addUser(database.db, 'kid');
    const { client } = await house.phone(userId);
    await database.db.query(`update "user" set role = 'child' where id = $1`, [userId]);
    const { rows } = await database.db.query('select person_id from "user" where id = $1', [userId]);
    const created = await ok('POST', '/tasks', {
      title: 'Tomar a vacina',
      assignee_person_id: rows[0].person_id,
      source_kind: 'vaccination',
      source_id: dose.id,
    });
    await client.pull();
    expect(client.rows.get(created.id)?.values.title).toBe('Tomar a vacina');
    expect(link(client.rows.get(created.id)?.values)).toEqual([null, null]);
  });
});

describe('cenários de sync', () => {
  it('cenário 48: quem passa a ser responsável recebe o link; quem deixa de ser, apaga', async () => {
    const own = await exam(p.helena);
    const created = await task({ source_kind: 'exam', source_id: own.id });
    await brunoPhone.pull();
    expect(link(brunoPhone.rows.get(created.id)?.values)).toEqual([null, null]);
    await ok('PATCH', `/people/${p.helena}`, { guardian_user_ids: [house.ana, house.bruno] });
    await brunoPhone.pull();
    expect(link(brunoPhone.rows.get(created.id)?.values)).toEqual(['exam', own.id]);
    await ok('PATCH', `/people/${p.helena}`, { guardian_user_ids: [house.ana] });
    await brunoPhone.pull();
    expect(link(brunoPhone.rows.get(created.id)?.values)).toEqual([null, null]);
    expect(brunoPhone.rows.get(created.id)?.values.title).toBe('Marcar consulta');
  });

  it('cenário 51: quem vira criança apaga o link; quem volta a ser adulto recebe de novo', async () => {
    const own = await exam(p.davi);
    const bruno = (await database.db.query('select person_id from "user" where id = $1', [house.bruno])).rows[0];
    const created = await ok('POST', '/tasks', {
      title: 'Agendar hemograma de Davi',
      assignee_person_id: bruno.person_id,
      source_kind: 'exam',
      source_id: own.id,
    });
    await brunoPhone.pull();
    expect(link(brunoPhone.rows.get(created.id)?.values)).toEqual(['exam', own.id]);
    await updateUser(database.db, house.bruno, { role: 'child' }, new Date(house.clock.now));
    await brunoPhone.pull();
    expect(brunoPhone.rows.get(created.id)?.values.title).toBe('Agendar hemograma de Davi');
    expect(link(brunoPhone.rows.get(created.id)?.values)).toEqual([null, null]);
    await updateUser(database.db, house.bruno, { role: 'member' }, new Date(house.clock.now));
    await brunoPhone.pull();
    expect(link(brunoPhone.rows.get(created.id)?.values)).toEqual(['exam', own.id]);
  });

  it('cenário 49: criada sem rede com o link, entra; se o item sumiu na espera, entra sem ele', async () => {
    const kept = await exam(p.davi);
    const gone = await exam(p.davi);
    await anaPhone.pull();
    const first = anaPhone.create({ title: 'Agendar hemograma de Davi', source_kind: 'exam', source_id: kept.id }, 'task');
    const second = anaPhone.create({ title: 'Outra', source_kind: 'exam', source_id: gone.id }, 'task');
    expect((await call('DELETE', `/exams/${gone.id}`)).statusCode).toBe(204);
    expect((await anaPhone.sync()).map((one) => one.status)).toEqual(['accepted', 'accepted']);
    expect(link(anaPhone.rows.get(first)?.values)).toEqual(['exam', kept.id]);
    expect(link(anaPhone.rows.get(second)?.values)).toEqual([null, null]);
  });

  it('cenário 50: apagar a pessoa tira o link e deixa a tarefa', async () => {
    const own = await exam(p.helena);
    const created = await task({ source_kind: 'exam', source_id: own.id });
    await anaPhone.pull();
    expect((await call('DELETE', `/people/${p.helena}`)).statusCode).toBe(204);
    await anaPhone.pull();
    expect(anaPhone.rows.get(created.id)?.values.title).toBe('Marcar consulta');
    expect(link(anaPhone.rows.get(created.id)?.values)).toEqual([null, null]);
    expect(link(await listed(created.id))).toEqual([null, null]);
  });
});
