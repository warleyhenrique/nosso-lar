// Lembretes: a linha "Lembretes" de docs/02-permissoes.md, o pull de cada papel e os cenários
// 22 a 27 de docs/05-sync.md. A casa não calcula ocorrências.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { createTestDb } from './helpers/db.js';
import { addUser, seedTags } from './helpers/family.js';
import { openHouse } from './helpers/house.js';
import type { SyncClient } from './helpers/sync-client.js';

type Headers = Record<string, string>;
type Json = Record<string, unknown> & { id: string };

const AT = '2027-06-11T19:30:00.000Z';
const WEEKLY = { freq: 'weekly', interval: 1, byweekday: ['we', 'fr'] };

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

const create = async (url: string, payload: object, headers = web) => {
  const response = await call('POST', url, payload, headers);
  expect(response.statusCode, response.body).toBe(201);
  return response.json() as Json;
};

const manual = (recipients: string[], fields: object = {}) => ({
  title: 'Natação: levar touca',
  origin: 'manual',
  recipient_user_ids: recipients,
  fires_at: AT,
  ...fields,
});

const linked = (origin: 'event' | 'task', itemId: string, recipients: string[], lead = 0) => ({
  origin,
  linked_kind: origin,
  linked_id: itemId,
  lead_minutes: lead,
  recipient_user_ids: recipients,
});

const meeting = () =>
  create('/events', {
    title: 'Reunião de pais',
    starts_at: '2027-06-15T22:00:00.000Z',
    ends_at: '2027-06-15T23:00:00.000Z',
  });

const ack = (client: SyncClient, reminderId: string, action: 'done' | 'dismissed' = 'done') =>
  client.create({ reminder_id: reminderId, occurrence_at: AT, action }, 'reminder_ack');

const reasons = async (client: SyncClient) => (await client.sync()).map((result) => result.reason);

const listed = async (url: string, headers = web) => (await call('GET', url, undefined, headers)).json() as Json[];

/** A criança não entra na web: é um celular pareado antes de o papel virar criança. */
const childPhone = async () => {
  const userId = await addUser(database.db, 'clara');
  const phone = await house.phone(userId);
  await database.db.query(`update "user" set role = 'child' where id = $1`, [userId]);
  const { rows } = await database.db.query('select person_id from "user" where id = $1', [userId]);
  return { ...phone, userId, personId: rows[0].person_id as string };
};

describe('quem vê e quem muda', () => {
  it('admin cria com outro avisado: os dois veem', async () => {
    const { id } = await create('/reminders', manual([house.ana, house.bruno]));
    const headers = await house.web('bruno');
    expect((await listed('/reminders', headers)).map((row) => row.id)).toEqual([id]);
    await bruno.pull();
    expect(bruno.rows.get(id)!.values).toMatchObject({ title: 'Natação: levar touca', active: true });
  });

  it('critério 5 (em parte): quem não criou nem é avisado não vê, nem sendo admin', async () => {
    const headers = await house.web('bruno');
    const { id } = await create('/reminders', manual([house.bruno]), headers);
    expect(await listed('/reminders')).toEqual([]);
    expect((await call('PATCH', `/reminders/${id}`, { title: 'outro' })).statusCode).toBe(404);
    expect((await call('DELETE', `/reminders/${id}`)).statusCode).toBe(404);
    expect(
      (await call('POST', '/reminder-acks', { reminder_id: id, occurrence_at: AT, action: 'done' })).statusCode,
    ).toBe(404);
    await ana.pull();
    expect(ana.rows.has(id)).toBe(false);
    // Pelo envio do celular também não.
    ana.change(id, { title: 'da Ana' }, 'reminder');
    ack(ana, id);
    expect(await reasons(ana)).toEqual(['forbidden', 'forbidden']);
  });

  it('o avisado, que não criou, muda e apaga', async () => {
    const { id } = await create('/reminders', manual([house.ana, house.bruno]));
    const headers = await house.web('bruno');
    expect((await call('PATCH', `/reminders/${id}`, { active: false }, headers)).statusCode).toBe(200);
    expect((await call('DELETE', `/reminders/${id}`, undefined, headers)).statusCode).toBe(204);
    expect(await listed('/reminders')).toEqual([]);
  });

  it('criança cria só para si, vê os dela, marca e não muda nem apaga', async () => {
    const clara = await childPhone();
    const mine = (await create('/reminders', manual([clara.userId]))).id;
    const other = (await create('/reminders', manual([house.ana]))).id;
    await clara.client.pull();
    expect(clara.client.rows.has(mine)).toBe(true);
    expect(clara.client.rows.has(other)).toBe(false);

    const own = clara.client.create(manual([clara.userId]), 'reminder');
    clara.client.create(manual([house.ana]), 'reminder');
    clara.client.create(manual([clara.userId, house.ana]), 'reminder');
    clara.client.change(mine, { title: 'outro' }, 'reminder');
    clara.client.remove(mine, 'reminder');
    ack(clara.client, mine);
    ack(clara.client, other);
    expect(await reasons(clara.client)).toEqual([
      undefined,
      'forbidden',
      'forbidden',
      'forbidden',
      'forbidden',
      undefined,
      'forbidden',
    ]);
    expect(clara.client.rows.has(own)).toBe(true);
  });

  it('criança não é avisada de tarefa que não é dela', async () => {
    const clara = await childPhone();
    const task = await create('/tasks', { title: 'Assinar a agenda', due_date: '2027-06-11' });
    const response = await call('POST', '/reminders', linked('task', task.id, [clara.userId]));
    expect(response.statusCode).toBe(400);
    await call('PATCH', `/tasks/${task.id}`, { assignee_person_id: clara.personId, assignee_group_id: null });
    expect((await call('POST', '/reminders', linked('task', task.id, [clara.userId]))).statusCode).toBe(201);
  });
});

describe('forma', () => {
  it.each([
    ['manual sem título', { title: undefined }],
    ['manual sem hora nenhuma', { fires_at: undefined }],
    ['repetido sem data base', { fires_at: undefined, time_of_day: '16:30', recurrence: WEEKLY }],
    ['manual com antecedência', { lead_minutes: 10 }],
    ['de evento com título', { origin: 'event', linked_kind: 'event', linked_id: crypto.randomUUID() }],
  ])('recusa %s', async (_name, fields) => {
    const response = await call('POST', '/reminders', manual([house.ana], fields));
    expect(response.statusCode).toBe(400);
  });

  it('trocar de uma vez para repetido limpa a hora antiga, e o contrário também', async () => {
    const { id } = await create('/reminders', manual([house.ana]));
    const repeated = await call('PATCH', `/reminders/${id}`, {
      time_of_day: '16:30',
      start_date: '2027-06-09',
      recurrence: WEEKLY,
    });
    expect(repeated.json()).toMatchObject({ time_of_day: '16:30', recurrence: WEEKLY });
    expect(repeated.json()).not.toHaveProperty('fires_at');
    const once = await call('PATCH', `/reminders/${id}`, { fires_at: AT });
    expect(once.json()).toMatchObject({ fires_at: AT });
    expect(once.json()).not.toHaveProperty('recurrence');
  });

  it('a origem não muda e o avisado precisa existir', async () => {
    const { id } = await create('/reminders', manual([house.ana]));
    expect((await call('PATCH', `/reminders/${id}`, { origin: 'task' })).statusCode).toBe(400);
    expect((await call('PATCH', `/reminders/${id}`, { recipient_user_ids: [crypto.randomUUID()] })).statusCode).toBe(
      400,
    );
  });

  it('instante que o banco recusaria é "inválido", não erro do servidor', async () => {
    for (const when of ['0000-01-01T00:00:00Z', '2027-06-10T20:00:00+23:00']) {
      expect((await call('POST', '/reminders', manual([house.ana], { fires_at: when }))).statusCode).toBe(400);
      ana.create(manual([house.ana], { fires_at: when }), 'reminder');
      expect(await reasons(ana)).toEqual(['invalid']);
    }
  });

  it('marca com o id em formato urn é "inválido"', async () => {
    const { id } = await create('/reminders', manual([house.ana]));
    const mark = { reminder_id: `urn:uuid:${id}`, occurrence_at: AT, action: 'done' };
    expect((await call('POST', '/reminder-acks', mark)).statusCode).toBe(400);
  });

  it('quem criou sai na resposta e no pull, para o cliente achar o lembrete dele', async () => {
    const { id, created_by } = await create('/reminders', manual([house.ana, house.bruno]));
    expect(created_by).toBe(house.ana);
    await bruno.pull();
    expect(bruno.rows.get(id)!.values.created_by).toBe(house.ana);
  });

  it('o horário passado entra: quem criou sem rede sincroniza depois', async () => {
    ana.create(manual([house.ana], { fires_at: '2027-06-01T12:00:00.000Z' }), 'reminder');
    expect(await reasons(ana)).toEqual([undefined]);
  });
});

describe('sync', () => {
  it('cenário 22: os dois "Feito" ficam e chegam aos dois', async () => {
    const { id } = await create('/reminders', manual([house.ana, house.bruno]));
    await ana.pull();
    await bruno.pull();
    const first = ack(ana, id);
    const second = ack(bruno, id);
    expect(await reasons(ana)).toEqual([undefined]);
    expect(await reasons(bruno)).toEqual([undefined]);
    await ana.pull();
    for (const client of [ana, bruno]) {
      expect(client.rows.get(first)!.values.user_id).toBe(house.ana);
      expect(client.rows.get(second)!.values.user_id).toBe(house.bruno);
    }
  });

  it('cenário 23: quem sai dos avisados recebe revoke; quem entra recebe tudo, com as marcas', async () => {
    const { id } = await create('/reminders', manual([house.ana, house.bruno]));
    await bruno.pull();
    await call('PATCH', `/reminders/${id}`, { recipient_user_ids: [house.ana] });
    await bruno.pull();
    expect(bruno.rows.has(id)).toBe(false);

    const done = (await create('/reminder-acks', { reminder_id: id, occurrence_at: AT, action: 'done' })).id;
    await bruno.pull();
    expect(bruno.rows.has(done)).toBe(false);
    await call('PATCH', `/reminders/${id}`, { recipient_user_ids: [house.ana, house.bruno] });
    await bruno.pull();
    expect(bruno.rows.get(id)!.values).toMatchObject({ title: 'Natação: levar touca', fires_at: AT });
    expect(bruno.rows.get(done)!.values.action).toBe('done');
  });

  it('cenário 24: "Dispensar" é pessoal', async () => {
    const { id } = await create('/reminders', manual([house.ana, house.bruno]));
    await bruno.pull();
    const dismissed = ack(bruno, id, 'dismissed');
    await bruno.sync();
    await ana.pull();
    expect(ana.rows.has(dismissed)).toBe(false);
    expect(await listed('/reminder-acks')).toEqual([]);
    const headers = await house.web('bruno');
    expect((await listed('/reminder-acks', headers)).map((row) => row.id)).toEqual([dismissed]);
  });

  it('cenário 25: um aviso por item e por quem criou', async () => {
    const event = await meeting();
    await create('/reminders', linked('event', event.id, [house.ana], 30));
    ana.create(linked('event', event.id, [house.ana, house.bruno], 60), 'reminder');
    expect(await reasons(ana)).toEqual(['invalid']);
    // O de outra pessoa é outro aviso.
    bruno.create(linked('event', event.id, [house.bruno], 60), 'reminder');
    expect(await reasons(bruno)).toEqual([undefined]);
  });

  it('cenário 26: o item apagado enquanto o lembrete esperava', async () => {
    const event = await meeting();
    await call('DELETE', `/events/${event.id}`);
    ana.create(linked('event', event.id, [house.ana]), 'reminder');
    expect(await reasons(ana)).toEqual(['deleted']);
  });

  it('cenário 27: a marca e a conclusão da tarefa sobem juntas; a conclusão repetida é recusada', async () => {
    const task = await create('/tasks', {
      title: 'Levar o lixo',
      due_date: '2027-06-10',
      recurrence: { freq: 'weekly', interval: 1 },
    });
    const { id } = await create('/reminders', linked('task', task.id, [house.ana, house.bruno]));
    await ana.pull();
    await bruno.pull();
    for (const client of [ana, bruno]) {
      ack(client, id);
      client.create({ task_id: task.id, occurrence_date: '2027-06-10' }, 'task_completion');
    }
    expect(await reasons(ana)).toEqual([undefined, undefined]);
    expect(await reasons(bruno)).toEqual([undefined, 'invalid']);
  });

  it('reenviar o mesmo lote não duplica', async () => {
    const id = ana.create(manual([house.ana]), 'reminder');
    ack(ana, id);
    const first = (await ana.send()).json();
    expect((await ana.send()).json()).toEqual(first);
    const { rows } = await database.db.query('select count(*)::int as n from reminder_ack');
    expect(rows[0].n).toBe(1);
  });
});

describe('o que apaga junto', () => {
  const alive = async () =>
    (await database.db.query('select id from reminder where deleted_at is null')).rows.map((row) => row.id);

  it('apagar o evento ou a tarefa apaga os avisos e as marcas, sem deixar conteúdo', async () => {
    const event = await meeting();
    const task = await create('/tasks', { title: 'Assinar a agenda', due_date: '2027-06-11' });
    const first = await create('/reminders', linked('event', event.id, [house.ana], 30));
    await create('/reminders', linked('task', task.id, [house.ana]));
    await create('/reminder-acks', { reminder_id: first.id, occurrence_at: AT, action: 'done' });
    await ana.pull();
    await call('DELETE', `/events/${event.id}`);
    await call('DELETE', `/tasks/${task.id}`);
    expect(await alive()).toEqual([]);
    const { rows } = await database.db.query(
      'select recipient_user_ids, linked_id from reminder union all select array[user_id], null from reminder_ack',
    );
    expect(rows.every((row) => !row.linked_id && row.recipient_user_ids.every((id: string | null) => !id))).toBe(true);
    await ana.pull();
    expect(ana.rows.has(first.id)).toBe(false);
  });

  it('apagar uma pessoa apaga os lembretes sobre ela e a tira dos avisados', async () => {
    const userId = await addUser(database.db, 'helena', { role: 'member' });
    const { rows } = await database.db.query('select person_id from "user" where id = $1', [userId]);
    const personId = rows[0].person_id as string;
    await create('/reminders', manual([house.ana], { subject_person_id: personId }));
    await create('/reminders', manual([userId]));
    const shared = await create('/reminders', manual([house.ana, userId]));
    await database.db.query('update "user" set active = false where id = $1', [userId]);
    expect((await call('DELETE', `/people/${personId}`)).statusCode).toBe(204);
    expect(await alive()).toEqual([shared.id]);
    expect((await listed('/reminders'))[0]!.recipient_user_ids).toEqual([house.ana]);
  });
});
