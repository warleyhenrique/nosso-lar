// Repetição de tarefas: docs/modulos/tarefas.md (critérios 1, 2, 3 e 7), a linha "Tarefas" de
// 02-permissoes.md e o cenário 15 de 05-sync.md. A casa não calcula ocorrências.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { createTestDb } from './helpers/db.js';
import { addUser, seedTags } from './helpers/family.js';
import { openHouse } from './helpers/house.js';
import type { SyncClient } from './helpers/sync-client.js';

type Headers = Record<string, string>;
type Json = Record<string, unknown> & { id: string };

const THURSDAYS = { freq: 'weekly', interval: 1, byweekday: ['th'] };
const DAILY = { freq: 'daily', interval: 1 };

let database: Awaited<ReturnType<typeof createTestDb>>;
let house: Awaited<ReturnType<typeof openHouse>>;
let web: Headers;
let ana: SyncClient;
let bruno: SyncClient;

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
  web = await house.web('ana');
  ana = (await house.phone(house.ana)).client;
  bruno = (await house.phone(house.bruno)).client;
});

const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object, headers = web) =>
  house.app.inject({ method, url: `/api/v1${url}`, headers, ...(payload && { payload }) });

const create = async (url: string, payload: object) => {
  const response = await call('POST', url, payload);
  expect(response.statusCode, response.body).toBe(201);
  return response.json() as Json;
};

const trash = (fields: object = {}) =>
  create('/tasks', { title: 'Levar o lixo reciclável', due_date: '2027-06-10', recurrence: THURSDAYS, ...fields });

const completions = async (headers = web) => (await call('GET', '/task-completions', undefined, headers)).json() as Json[];

const tomorrow = async () => {
  house.clock.now = Date.parse('2027-06-11T09:00:00-03:00');
  web = await house.web('ana');
};

const complete = (client: SyncClient, taskId: string, date = '2027-06-10', skipped = false) =>
  client.create({ task_id: taskId, occurrence_date: date, skipped }, 'task_completion');

const reasons = async (client: SyncClient) => (await client.sync()).map((result) => result.reason);

/** A criança não entra na web: é um celular pareado antes de o papel virar criança. */
const childPhone = async () => {
  const userId = await addUser(database.db, 'clara');
  const phone = await house.phone(userId);
  await database.db.query(`update "user" set role = 'child' where id = $1`, [userId]);
  const { rows } = await database.db.query('select person_id from "user" where id = $1', [userId]);
  return { ...phone, userId, personId: rows[0].person_id as string };
};

describe('regra de repetição', () => {
  it('é guardada sem chaves vazias e com os dias na ordem da semana', async () => {
    const recurrence = { freq: 'weekly', interval: 2, byweekday: ['fr', 'mo'], until: null, count: null };
    const task = await trash({ recurrence });
    expect(task.recurrence).toEqual({ freq: 'weekly', interval: 2, byweekday: ['mo', 'fr'] });
  });

  it.each([
    ['sem prazo', { title: 'x', recurrence: DAILY }],
    ['dias fora da semanal', { title: 'x', due_date: '2027-06-10', recurrence: { ...DAILY, byweekday: ['mo'] } }],
    ['data final e vezes', { title: 'x', due_date: '2027-06-10', recurrence: { ...DAILY, until: '2027-07-01', count: 3 } }],
    ['data final antes do prazo', { title: 'x', due_date: '2027-06-10', recurrence: { ...DAILY, until: '2027-06-09' } }],
    ['intervalo zero', { title: 'x', due_date: '2027-06-10', recurrence: { freq: 'daily', interval: 0 } }],
    ['campo desconhecido', { title: 'x', due_date: '2027-06-10', recurrence: { ...DAILY, extra: 1 } }],
  ])('é recusada: %s', async (_label, payload) => {
    expect((await call('POST', '/tasks', payload)).statusCode).toBe(400);
  });

  it('anular o prazo anula a repetição, e `null` a tira', async () => {
    const task = await trash();
    const cleared = await call('PATCH', `/tasks/${task.id}`, { due_date: null });
    expect(cleared.json()).not.toHaveProperty('recurrence');
    const other = await trash();
    const removed = await call('PATCH', `/tasks/${other.id}`, { recurrence: null });
    expect(removed.json()).toMatchObject({ due_date: '2027-06-10' });
    expect(removed.json()).not.toHaveProperty('recurrence');
  });

  it('tarefa com repetição não é marcada nela mesma (o app antigo tenta)', async () => {
    const task = await trash();
    expect((await call('PATCH', `/tasks/${task.id}`, { done_at: '2027-06-10T09:00:00.000Z' })).statusCode).toBe(400);
  });

  it('pôr repetição numa tarefa feita há dias a reabre', async () => {
    const task = await create('/tasks', { title: 'x', due_date: '2027-06-10' });
    await call('PATCH', `/tasks/${task.id}`, { done_at: '2027-06-10T09:00:00.000Z' });
    await tomorrow();
    const response = await call('PATCH', `/tasks/${task.id}`, { due_date: '2027-06-11', recurrence: DAILY });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).not.toHaveProperty('done_at');
    expect(response.json()).not.toHaveProperty('done_by');
  });
});

describe('conclusões', () => {
  it('critério 1: marcar grava quem e quando, na data da ocorrência', async () => {
    const task = await trash();
    const done = await create('/task-completions', { task_id: task.id, occurrence_date: '2027-06-10' });
    expect(done).toMatchObject({ skipped: false, done_by: house.ana, done_at: '2027-06-10T12:00:00.000Z' });
    await bruno.sync();
    expect(bruno.rows.get(done.id)!.values).toMatchObject({ task_id: task.id, occurrence_date: '2027-06-10' });
  });

  it('critério 2: no dia seguinte, pular tira a de ontem sem marcar como feita', async () => {
    const task = await trash();
    await tomorrow();
    const skipped = await create('/task-completions', {
      task_id: task.id,
      occurrence_date: '2027-06-10',
      skipped: true,
    });
    expect(skipped).toMatchObject({ skipped: true, occurrence_date: '2027-06-10' });
  });

  it('critério 3: a do grupo, marcada por Ana, fica feita por Ana', async () => {
    const davi = await create('/people', { name: 'Davi Souza' });
    const kids = await create('/groups', { name: 'filhos', member_person_ids: [davi.id] });
    const dog = await create('/tasks', {
      title: 'Dar comida ao cachorro',
      assignee_group_id: kids.id,
      due_date: '2027-06-10',
      recurrence: DAILY,
    });
    await create('/task-completions', { task_id: dog.id, occurrence_date: '2027-06-10' });
    expect(await completions()).toMatchObject([{ done_by: house.ana }]);
  });

  it('uma por data: a segunda é recusada, e depois de desmarcar a data volta a valer', async () => {
    const task = await trash();
    const body = { task_id: task.id, occurrence_date: '2027-06-10' };
    const first = await create('/task-completions', body);
    expect((await call('POST', '/task-completions', body)).statusCode).toBe(400);
    expect((await call('DELETE', `/task-completions/${first.id}`)).statusCode).toBe(204);
    await create('/task-completions', body);
    expect(await completions()).toHaveLength(1);
  });

  it('cenário 15: os dois marcam sem rede a mesma ocorrência e fica uma só', async () => {
    const task = await trash();
    await ana.sync();
    await bruno.sync();
    const first = complete(bruno, task.id);
    const second = complete(ana, task.id);
    expect(await reasons(bruno)).toEqual([undefined]);
    expect(await reasons(ana)).toEqual(['invalid']);
    // O app descarta a recusada sem aviso (docs/05-sync.md).
    ana.rows.delete(second);
    await bruno.sync();
    expect(await completions()).toMatchObject([{ id: first, done_by: house.bruno }]);
    expect(ana.rows.get(first)!.values).toMatchObject({ done_by: house.bruno });
  });

  it('critério 7: um marca e o outro muda o título, e ficam as duas mudanças', async () => {
    const task = await trash();
    await ana.sync();
    await bruno.sync();
    const done = complete(bruno, task.id);
    ana.change(task.id, { title: 'Levar o lixo' }, 'task');
    await bruno.sync();
    await ana.sync();
    await bruno.pull();
    for (const client of [ana, bruno]) {
      expect(client.rows.get(task.id)!.values).toMatchObject({ title: 'Levar o lixo' });
      expect(client.rows.get(done)!.values).toMatchObject({ done_by: house.bruno });
    }
  });

  it('é só acréscimo: mudar uma que existe é recusado', async () => {
    const task = await trash();
    await ana.sync();
    const done = complete(ana, task.id);
    await ana.sync();
    ana.change(done, { skipped: true }, 'task_completion');
    expect(await reasons(ana)).toEqual(['invalid']);
  });

  it('desmarcar (e desfazer o pulo) só no mesmo dia', async () => {
    const task = await trash();
    const done = await create('/task-completions', { task_id: task.id, occurrence_date: '2027-06-10', skipped: true });
    await tomorrow();
    expect((await call('DELETE', `/task-completions/${done.id}`)).statusCode).toBe(400);
  });

  it('sem tarefa que repete não há conclusão; tarefa apagada responde 409', async () => {
    const once = await create('/tasks', { title: 'x', due_date: '2027-06-10' });
    const body = { occurrence_date: '2027-06-10' };
    expect((await call('POST', '/task-completions', { ...body, task_id: once.id })).statusCode).toBe(400);
    expect((await call('POST', '/task-completions', { ...body, task_id: house.ana })).statusCode).toBe(400);
    const task = await trash();
    await call('DELETE', `/tasks/${task.id}`);
    expect((await call('POST', '/task-completions', { ...body, task_id: task.id })).statusCode).toBe(409);
  });

  it('apagar a tarefa apaga as conclusões, que guardam só a tarefa e a data', async () => {
    const task = await trash();
    const done = await create('/task-completions', { task_id: task.id, occurrence_date: '2027-06-10' });
    await bruno.sync();
    expect((await call('DELETE', `/tasks/${task.id}`)).statusCode).toBe(204);
    await bruno.sync();
    expect(bruno.rows.has(done.id)).toBe(false);
    expect(await completions()).toEqual([]);
    const { rows } = await database.db.query('select * from task_completion where id = $1', [done.id]);
    expect(rows[0]).toMatchObject({ task_id: task.id, done_by: null, done_at: null });
    expect(rows[0].deleted_at).not.toBeNull();
  });
});

describe('matriz de permissões: conclusões', () => {
  it.each([
    ['admin', () => ana],
    ['member', () => bruno],
  ])('%s: marca, pula e desmarca', async (_role, client) => {
    const task = await trash();
    await client().sync();
    const done = complete(client(), task.id);
    complete(client(), task.id, '2027-06-17', true);
    expect(await reasons(client())).toEqual([undefined, undefined]);
    client().remove(done, 'task_completion');
    expect(await reasons(client())).toEqual([undefined]);
  });

  it('criança: marca a dela, não pula, e desmarca só o que ela marcou', async () => {
    const child = await childPhone();
    const mine = await trash({ assignee_person_id: child.personId });
    const other = await trash({ title: 'de outro' });
    const byAna = await create('/task-completions', { task_id: mine.id, occurrence_date: '2027-06-03' });
    await child.client.sync();

    const done = complete(child.client, mine.id);
    expect(await reasons(child.client)).toEqual([undefined]);
    complete(child.client, mine.id, '2027-06-17', true);
    expect(await reasons(child.client)).toEqual(['forbidden']);
    complete(child.client, other.id);
    expect(await reasons(child.client)).toEqual(['forbidden']);
    child.client.remove(byAna.id, 'task_completion');
    expect(await reasons(child.client)).toEqual(['forbidden']);
    child.client.remove(done, 'task_completion');
    expect(await reasons(child.client)).toEqual([undefined]);
  });

  it('criança: só recebe as conclusões das tarefas que vê, e as antigas quando a tarefa passa a ser dela', async () => {
    const child = await childPhone();
    const task = await trash();
    const done = await create('/task-completions', { task_id: task.id, occurrence_date: '2027-06-10' });
    await child.client.sync();
    expect(child.client.rows.has(done.id)).toBe(false);
    const list = await call('GET', '/task-completions', undefined, child.auth);
    expect(list.json()).toEqual([]);

    await call('PATCH', `/tasks/${task.id}`, { assignee_person_id: child.personId });
    await child.client.sync();
    expect(child.client.rows.get(done.id)!.values).toMatchObject({ occurrence_date: '2027-06-10', task_id: task.id });
  });

  it('criança: perde a tarefa e deixa de receber; a marca de exclusão da conclusão chega', async () => {
    const child = await childPhone();
    const task = await trash({ assignee_person_id: child.personId });
    const first = await create('/task-completions', { task_id: task.id, occurrence_date: '2027-06-10' });
    await child.client.sync();
    expect(child.client.rows.has(first.id)).toBe(true);
    await call('DELETE', `/task-completions/${first.id}`);
    await child.client.sync();
    expect(child.client.rows.has(first.id)).toBe(false);

    await call('PATCH', `/tasks/${task.id}`, { assignee_person_id: null, assignee_group_id: null });
    const later = await create('/task-completions', { task_id: task.id, occurrence_date: '2027-06-17' });
    await child.client.sync();
    expect(child.client.rows.has(task.id)).toBe(false);
    expect(child.client.rows.has(later.id)).toBe(false);
  });

  it('criança: ao entrar no grupo da tarefa, recebe as conclusões antigas', async () => {
    const child = await childPhone();
    const kids = await create('/groups', { name: 'filhos', member_person_ids: [] });
    const task = await trash({ assignee_group_id: kids.id });
    const done = await create('/task-completions', { task_id: task.id, occurrence_date: '2027-06-10' });
    await child.client.sync();
    expect(child.client.rows.has(done.id)).toBe(false);
    await call('PATCH', `/groups/${kids.id}`, { member_person_ids: [child.personId] });
    await child.client.sync();
    expect(child.client.rows.has(done.id)).toBe(true);
  });
});
