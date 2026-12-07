// Tarefas pelas rotas e a matriz de permissões (docs/modulos/tarefas.md e 02-permissoes.md).
import { createECDH, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { createTestDb } from './helpers/db.js';
import { addUser, seedTags, TAGS } from './helpers/family.js';
import { csrf, openHouse } from './helpers/house.js';

type Headers = Record<string, string>;
type Json = Record<string, unknown> & { id: string };

const ORIGIN = 'https://push.casa.example.test';
let database: Awaited<ReturnType<typeof createTestDb>>;
let house: Awaited<ReturnType<typeof openHouse>>;
let ana: Headers;
let bruno: Headers;
let sent: string[];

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
  sent = [];
  house = await openHouse(database.db, {
    push: {
      origin: ORIGIN,
      windowMs: 0,
      send: async (topic) => {
        sent.push(topic);
        return 200;
      },
    },
  });
  await seedTags(database.db);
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
const titles = async (headers = ana) => (await get('/tasks', headers)).map((task) => task.title);

/** A criança não entra na web: é um celular pareado antes de o papel virar criança. */
const childPhone = async () => {
  const userId = await addUser(database.db, 'clara');
  const phone = await house.phone(userId);
  await database.db.query(`update "user" set role = 'child' where id = $1`, [userId]);
  const { rows } = await database.db.query('select person_id from "user" where id = $1', [userId]);
  return { ...phone, userId, personId: rows[0].person_id as string };
};
type Child = Awaited<ReturnType<typeof childPhone>>;

const brunoPerson = async () =>
  (await database.db.query('select person_id from "user" where id = $1', [house.bruno])).rows[0].person_id as string;

/** As tarefas da família de exemplo (docs/familia-de-exemplo.md), sem a repetição. */
const sample = async (child: Child) => {
  const davi = await create('/people', { name: 'Davi Souza', nickname: 'Davi' });
  const kids = await create('/groups', { name: 'filhos', member_person_ids: [child.personId, davi.id] });
  const bag = await create('/tasks', {
    title: 'Arrumar a mochila',
    assignee_person_id: child.personId,
    tag_ids: [TAGS.school],
  });
  const dog = await create('/tasks', { title: 'Dar comida ao cachorro', assignee_group_id: kids.id });
  const trash = await create('/tasks', {
    title: 'Levar o lixo reciclável',
    assignee_person_id: await brunoPerson(),
    due_date: '2027-06-10',
    tag_ids: [TAGS.home],
  });
  const license = await create('/tasks', { title: 'Renovar a CNH', due_date: '2027-07-15' });
  return { davi, kids, bag, dog, trash, license };
};

const adultCrud = async (headers: Headers, userId: string) => {
  const task = await create('/tasks', { title: 'Assinar a agenda escolar', due_date: '2027-06-11' }, headers);
  expect(task).toEqual({ id: task.id, title: 'Assinar a agenda escolar', due_date: '2027-06-11' });
  expect(await titles(headers)).toEqual(['Assinar a agenda escolar']);

  const changed = await call('PATCH', `/tasks/${task.id}`, headers, {
    title: 'Assinar a agenda',
    due_time: '09:30',
    notes: 'na mochila',
  });
  expect(changed.json()).toMatchObject({ title: 'Assinar a agenda', due_time: '09:30', notes: 'na mochila' });

  const marked = await call('PATCH', `/tasks/${task.id}`, headers, { done_at: '2020-01-01T00:00:00.000Z' });
  expect(marked.json()).toMatchObject({ done_by: userId, done_at: '2027-06-10T12:00:00.000Z' });
  const unmarked = await call('PATCH', `/tasks/${task.id}`, headers, { done_at: null });
  expect(unmarked.json()).not.toHaveProperty('done_by');

  expect((await call('DELETE', `/tasks/${task.id}`, headers)).statusCode).toBe(204);
  expect(await titles(headers)).toEqual([]);
};

const reasons = async (child: Child) => (await child.client.push()).map((result) => result.reason);
const columns = async (id: string) => (await database.db.query('select * from task where id = $1', [id])).rows[0];

describe('matriz de permissões', () => {
  it('admin: tarefas, vê, cria, edita e apaga', () => adultCrud(ana, house.ana));
  it('member: tarefas, vê, cria, edita e apaga', () => adultCrud(bruno, house.bruno));

  it('critério 8: a criança recebe só as dela e as do grupo dela', async () => {
    const child = await childPhone();
    const { trash } = await sample(child);
    expect(await titles(child.auth)).toEqual(['Arrumar a mochila', 'Dar comida ao cachorro']);

    await child.client.pull();
    const seen = [...child.client.rows.values()].map((row) => row.values.title).filter(Boolean);
    expect(seen.sort()).toEqual(['Arrumar a mochila', 'Dar comida ao cachorro']);
    expect(child.client.rows.has(trash.id)).toBe(false);
  });

  it('critério 8: a API recusa a criança criar tarefa', async () => {
    const child = await childPhone();
    child.client.create({ title: 'ver desenho', assignee_person_id: child.personId }, 'task');
    expect(await reasons(child)).toEqual(['forbidden']);
    expect((await database.db.query('select 1 from task')).rowCount).toBe(0);
  });

  it('criança: não edita nem apaga, nem a própria', async () => {
    const child = await childPhone();
    const { bag, trash } = await sample(child);
    await child.client.pull();
    child.client.change(bag.id, { title: 'brincar' }, 'task');
    child.client.change(bag.id, { done_at: '2027-06-10T09:00:00.000Z', title: 'brincar' }, 'task');
    child.client.change(trash.id, { done_at: '2027-06-10T09:00:00.000Z' }, 'task');
    child.client.remove(bag.id, 'task');
    expect(await reasons(child)).toEqual(Array(4).fill('forbidden'));
    expect((await columns(bag.id)).title).toBe('Arrumar a mochila');
  });

  it('criança: marca a dela e a do grupo, e desmarca só o que ela marcou', async () => {
    const child = await childPhone();
    const { bag, dog } = await sample(child);
    await child.client.pull();
    child.client.change(bag.id, { done_at: '2027-06-10T09:00:00.000Z' }, 'task');
    expect(await reasons(child)).toEqual([undefined]);
    expect((await columns(bag.id)).done_by).toBe(child.userId);
    child.client.change(bag.id, { done_at: null }, 'task');
    expect(await reasons(child)).toEqual([undefined]);

    expect((await call('PATCH', `/tasks/${dog.id}`, ana, { done_at: '2027-06-10T09:00:00.000Z' })).statusCode).toBe(200);
    // Marcar de novo não troca quem fez, e por isso também não abre caminho para desmarcar.
    child.client.change(dog.id, { done_at: '2027-06-10T09:00:00.000Z' }, 'task');
    child.client.change(dog.id, { done_at: null }, 'task');
    expect(await reasons(child)).toEqual([undefined, 'forbidden']);
    expect((await columns(dog.id)).done_by).toBe(house.ana);
  });

  it('a tarefa que a criança não vê não vem na lista', async () => {
    const child = await childPhone();
    const { trash } = await sample(child);
    expect((await get('/tasks', child.auth)).map((task) => task.id)).not.toContain(trash.id);
  });

  it.each(['admin', 'member', 'child'])('etiquetas: %s vê as quatro de fábrica', async (role) => {
    const headers = role === 'admin' ? ana : role === 'member' ? bruno : (await childPhone()).auth;
    const tags = await get('/tags', headers);
    expect(tags.map((tag) => tag.name)).toEqual(['casa', 'escola', 'saúde', 'trabalho']);
    expect(tags[1]).toMatchObject({ color: 'pastel-peach', builtin: true });
  });

  it('etiquetas: até a F1.4 ninguém grava', async () => {
    const phone = await house.phone(house.ana);
    phone.client.create({ name: 'viagem' }, 'tag');
    phone.client.change(TAGS.home, { name: 'lar' }, 'tag');
    expect((await phone.client.push()).map((result) => result.reason)).toEqual(['forbidden', 'forbidden']);
  });
});

describe('regras da tarefa', () => {
  it('critério 3 (sem repetição): a do grupo, marcada por Ana, fica feita por Ana', async () => {
    const child = await childPhone();
    const { dog } = await sample(child);
    await call('PATCH', `/tasks/${dog.id}`, ana, { done_at: '2027-06-10T09:00:00.000Z' });
    await child.client.pull();
    expect(child.client.rows.get(dog.id)!.values.done_by).toBe(house.ana);
  });

  it('quem faz é uma pessoa ou um grupo: um anula o outro, e os dois juntos não entram', async () => {
    const child = await childPhone();
    const { kids, bag } = await sample(child);
    const moved = await call('PATCH', `/tasks/${bag.id}`, ana, { assignee_group_id: kids.id });
    expect(moved.json()).toMatchObject({ assignee_group_id: kids.id });
    expect(moved.json()).not.toHaveProperty('assignee_person_id');
    const both = { assignee_group_id: kids.id, assignee_person_id: child.personId };
    expect((await call('PATCH', `/tasks/${bag.id}`, ana, both)).statusCode).toBe(400);
    expect((await call('POST', '/tasks', ana, { title: 'x', ...both })).statusCode).toBe(400);
    expect((await call('PATCH', `/tasks/${bag.id}`, ana, { assignee_person_id: TAGS.home })).statusCode).toBe(400);
  });

  it('a hora só existe com a data', async () => {
    expect((await call('POST', '/tasks', ana, { title: 'x', due_time: '10:00' })).statusCode).toBe(400);
    const task = await create('/tasks', { title: 'x', due_date: '2027-06-11', due_time: '10:00' });
    const cleared = await call('PATCH', `/tasks/${task.id}`, ana, { due_date: null });
    expect(cleared.json()).toEqual({ id: task.id, title: 'x' });
  });

  it('etiqueta que não existe sai, e o resto entra', async () => {
    const task = await create('/tasks', { title: 'x', tag_ids: [TAGS.home, '019c0000-0000-7000-8000-00000000ffff'] });
    expect(task.tag_ids).toEqual([TAGS.home]);
  });

  it('etiqueta repetida em maiúsculas entra uma vez só', async () => {
    const task = await create('/tasks', { title: 'x', tag_ids: [TAGS.home, TAGS.home.toUpperCase()] });
    expect(task.tag_ids).toEqual([TAGS.home]);
  });

  it('um id em formato `urn:uuid:` é recusado, sem erro 500', async () => {
    for (const prefix of ['urn:uuid:', 'URN:UUID:']) {
      const response = await call('POST', '/tasks', ana, { title: 'x', tag_ids: [prefix + TAGS.home] });
      expect(response.statusCode).toBe(400);
    }
  });

  it('desmarcar só no mesmo dia, no fuso da casa', async () => {
    const task = await create('/tasks', { title: 'x' });
    await call('PATCH', `/tasks/${task.id}`, ana, { done_at: '2027-06-10T09:00:00.000Z' });
    // 23:59 em São Paulo ainda é o mesmo dia, embora já seja 11/06 em UTC.
    house.clock.now = Date.parse('2027-06-10T23:59:00-03:00');
    expect((await call('PATCH', `/tasks/${task.id}`, await house.web('ana'), { done_at: null })).statusCode).toBe(200);
    await call('PATCH', `/tasks/${task.id}`, await house.web('ana'), { done_at: '2027-06-10T09:00:00.000Z' });
    house.clock.now = Date.parse('2027-06-11T00:01:00-03:00');
    expect((await call('PATCH', `/tasks/${task.id}`, await house.web('ana'), { done_at: null })).statusCode).toBe(400);
  });

  it('apagar o grupo deixa as tarefas sem dono; apagar a pessoa leva as tarefas dela', async () => {
    const child = await childPhone();
    const { davi, kids, dog } = await sample(child);
    const brush = await create('/tasks', { title: 'Escovar os dentes', assignee_person_id: davi.id });

    expect((await call('DELETE', `/groups/${kids.id}`, ana)).statusCode).toBe(204);
    expect((await get('/tasks')).find((task) => task.id === dog.id)).not.toHaveProperty('assignee_group_id');
    expect((await call('DELETE', `/people/${davi.id}`, ana)).statusCode).toBe(204);
    expect(await titles()).not.toContain('Escovar os dentes');
    expect(await columns(brush.id)).toMatchObject({ title: '', assignee_person_id: null });
    expect((await columns(brush.id)).deleted_at).not.toBeNull();
  });

  it('apagada: editar responde 409, e um id desconhecido, 404', async () => {
    const task = await create('/tasks', { title: 'x' });
    await call('DELETE', `/tasks/${task.id}`, ana);
    expect((await call('PATCH', `/tasks/${task.id}`, ana, { title: 'y' })).statusCode).toBe(409);
    expect((await call('PATCH', `/tasks/${TAGS.home}`, ana, { title: 'y' })).statusCode).toBe(404);
    expect((await call('PATCH', '/tasks/nada', ana, { title: 'y' })).statusCode).toBe(404);
  });
});

describe('push', () => {
  const register = async (auth: Headers, topic: string) => {
    const key = createECDH('prime256v1');
    key.generateKeys();
    const response = await house.app.inject({
      method: 'PUT',
      url: '/api/v1/devices/current/push',
      headers: { ...csrf, ...auth },
      payload: {
        endpoint: `${ORIGIN}/${topic}`,
        key: key.getPublicKey().toString('base64url'),
        auth: randomBytes(16).toString('base64url'),
      },
    });
    expect(response.statusCode).toBeLessThan(300);
  };

  const woken = async (change: () => Promise<unknown>) => {
    await house.app.notifier!.idle();
    await new Promise((resolve) => setTimeout(resolve, 20));
    sent.length = 0;
    await change();
    await house.app.notifier!.idle();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await house.app.notifier!.idle();
    return sent;
  };

  it('só acorda o celular de criança quando a tarefa é, ou era, dela', async () => {
    const child = await childPhone();
    const { bag, trash } = await sample(child);
    await register(child.auth, 'upclara');

    expect(await woken(() => call('PATCH', `/tasks/${trash.id}`, ana, { title: 'lixo' }))).toEqual([]);
    expect(await woken(() => call('PATCH', `/tasks/${bag.id}`, ana, { title: 'mochila' }))).toEqual(['upclara']);
    const moved = { assignee_person_id: await brunoPerson() };
    expect(await woken(() => call('PATCH', `/tasks/${bag.id}`, ana, moved))).toEqual(['upclara']);
  });
});
