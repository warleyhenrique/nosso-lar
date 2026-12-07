// Linhas "Agenda: eventos" e "Etiquetas" de docs/02-permissoes.md e regras de modulos/agenda.md.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { createTestDb } from './helpers/db.js';
import { addPerson, addUser, seedTags, TAGS } from './helpers/family.js';
import { openHouse } from './helpers/house.js';
import type { SyncClient } from './helpers/sync-client.js';

let database: Awaited<ReturnType<typeof createTestDb>>;
let house: Awaited<ReturnType<typeof openHouse>>;
let ana: Record<string, string>;
let bruno: Record<string, string>;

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
  ana = await house.web('ana');
  bruno = await house.web('bruno');
});

const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, headers = ana, payload?: object) =>
  house.app.inject({ method, url: `/api/v1${url}`, headers, ...(payload && { payload }) });

const create = async (url: string, payload: object, headers = ana) => {
  const response = await call('POST', url, headers, payload);
  expect(response.statusCode, response.body).toBe(201);
  return response.json() as Record<string, unknown> & { id: string };
};

const list = async (url: string, headers = ana) =>
  (await call('GET', url, headers)).json() as Array<Record<string, unknown> & { id: string }>;

const childPhone = async () => {
  const userId = await addUser(database.db, 'clara');
  const phone = await house.phone(userId);
  await database.db.query(`update "user" set role = 'child' where id = $1`, [userId]);
  const { rows } = await database.db.query('select person_id from "user" where id = $1', [userId]);
  return { ...phone, userId, personId: rows[0].person_id as string };
};

const reasons = async (client: SyncClient) => (await client.push()).map((result) => result.reason);

const meeting = {
  title: 'Reunião de pais',
  starts_at: '2027-06-15T19:00:00-03:00',
  ends_at: '2027-06-15T20:00:00-03:00',
};
const swim = {
  title: 'Natação da Clara',
  starts_at: '2027-06-09T17:00:00-03:00',
  ends_at: '2027-06-09T18:00:00-03:00',
  recurrence: { freq: 'weekly', interval: 1, byweekday: ['we', 'fr'], until: '2027-12-18' },
};

describe('permissões da agenda', () => {
  it.each(['admin', 'member'])('eventos: %s vê, cria, edita e apaga evento e exceção', async (role) => {
    const headers = role === 'admin' ? ana : bruno;
    const event = await create('/events', swim, headers);
    expect((await list('/events', headers)).map((item) => item.id)).toEqual([event.id]);
    expect((await call('PATCH', `/events/${event.id}`, headers, { location: 'Clube' })).statusCode).toBe(200);
    const exception = await create(
      '/event-exceptions',
      { event_id: event.id, occurrence_date: '2027-06-11', cancelled: true },
      headers,
    );
    expect((await call('PATCH', `/event-exceptions/${exception.id}`, headers, { cancelled: false })).statusCode).toBe(200);
    expect((await call('DELETE', `/event-exceptions/${exception.id}`, headers)).statusCode).toBe(204);
    expect((await call('DELETE', `/events/${event.id}`, headers)).statusCode).toBe(204);
    expect(await list('/events', headers)).toEqual([]);
  });

  it('eventos: a criança vê todos, cria, e muda ou apaga só o que criou', async () => {
    const other = await create('/events', swim);
    const child = await childPhone();
    await child.client.pull();
    expect(child.client.rows.get(other.id)!.values.title).toBe(swim.title);
    const own = child.client.create(meeting, 'event');
    expect(await reasons(child.client)).toEqual([undefined]);
    child.client.change(own, { title: 'Festa' }, 'event');
    child.client.change(other.id, { title: 'x' }, 'event');
    child.client.create({ event_id: other.id, occurrence_date: '2027-06-11', cancelled: true }, 'event_exception');
    child.client.remove(other.id, 'event');
    child.client.remove(own, 'event');
    expect(await reasons(child.client)).toEqual([undefined, 'forbidden', 'forbidden', 'forbidden', undefined]);
  });

  it.each(['admin', 'member'])('etiquetas: %s cria, renomeia, muda a cor e apaga', async (role) => {
    const headers = role === 'admin' ? ana : bruno;
    const tag = await create('/tags', { name: 'Natação', color: 'pastel-sky' }, headers);
    expect(tag).toMatchObject({ name: 'natação', color: 'pastel-sky', builtin: false });
    const changed = await call('PATCH', `/tags/${tag.id}`, headers, { name: 'piscina', color: 'pastel-butter' });
    expect(changed.json()).toMatchObject({ name: 'piscina', color: 'pastel-butter' });
    expect((await call('DELETE', `/tags/${tag.id}`, headers)).statusCode).toBe(204);
  });

  it('etiquetas: a criança vê e não grava', async () => {
    const child = await childPhone();
    await child.client.pull();
    expect(child.client.rows.get(TAGS.home)!.values.name).toBe('casa');
    child.client.create({ name: 'viagem', color: 'pastel-sky' }, 'tag');
    child.client.remove(TAGS.home, 'tag');
    expect(await reasons(child.client)).toEqual(['forbidden', 'forbidden']);
  });

  it('"escola" e "saúde" não se renomeiam nem se apagam, mas mudam de cor', async () => {
    expect((await call('PATCH', `/tags/${TAGS.school}`, ana, { name: 'colégio' })).statusCode).toBe(400);
    expect((await call('DELETE', `/tags/${TAGS.school}`, ana)).statusCode).toBe(400);
    expect((await call('PATCH', `/tags/${TAGS.school}`, ana, { color: 'pastel-sky' })).statusCode).toBe(200);
  });

  it('o nome é único sem contar acento nem caixa', async () => {
    expect((await call('POST', '/tags', ana, { name: 'SAUDE', color: 'pastel-sky' })).statusCode).toBe(400);
  });
});

describe('regras do evento', () => {
  it('sem participantes e com o fuso da casa por padrão', async () => {
    expect(await create('/events', meeting)).toEqual({
      id: expect.any(String),
      title: meeting.title,
      all_day: false,
      starts_at: '2027-06-15T22:00:00.000Z',
      ends_at: '2027-06-15T23:00:00.000Z',
      timezone: 'America/Sao_Paulo',
    });
  });

  it.each([
    ['fim antes do início', { ...meeting, ends_at: '2027-06-15T18:00:00-03:00' }],
    ['sem fim', { title: 'x', starts_at: meeting.starts_at }],
    ['dia todo com horário', { ...meeting, all_day: true }],
    ['datas invertidas', { title: 'x', all_day: true, start_date: '2027-06-15', end_date: '2027-06-14' }],
    ['fuso inexistente', { ...meeting, timezone: 'Casa/Sala' }],
    ['repetição que termina antes', { ...meeting, recurrence: { freq: 'daily', interval: 1, until: '2027-06-14' } }],
  ])('recusa %s', async (_name, body) => {
    expect((await call('POST', '/events', ana, body)).statusCode).toBe(400);
  });

  it('ao virar dia todo, o horário é anulado', async () => {
    const event = await create('/events', meeting);
    const changed = await call('PATCH', `/events/${event.id}`, ana, {
      all_day: true,
      start_date: '2027-06-15',
      end_date: '2027-06-15',
    });
    expect(changed.json()).not.toHaveProperty('starts_at');
    expect(changed.json()).toMatchObject({ all_day: true, start_date: '2027-06-15' });
  });

  it('exceção só em evento que repete, e uma por data', async () => {
    const single = await create('/events', meeting);
    const series = await create('/events', swim);
    const body = { occurrence_date: '2027-06-11', cancelled: true };
    expect((await call('POST', '/event-exceptions', ana, { event_id: single.id, ...body })).statusCode).toBe(400);
    await create('/event-exceptions', { event_id: series.id, ...body });
    expect((await call('POST', '/event-exceptions', ana, { event_id: series.id, ...body })).statusCode).toBe(400);
  });

  it('apagar o evento apaga as exceções', async () => {
    const series = await create('/events', swim);
    await create('/event-exceptions', { event_id: series.id, occurrence_date: '2027-06-11', cancelled: true });
    await call('DELETE', `/events/${series.id}`);
    expect(await list('/event-exceptions')).toEqual([]);
  });

  it('apagar a etiqueta a tira de eventos e tarefas, que ficam', async () => {
    const tag = await create('/tags', { name: 'natação', color: 'pastel-sky' });
    const event = await create('/events', { ...meeting, tag_ids: [tag.id, TAGS.school] });
    await create('/tasks', { title: 'Levar a touca', tag_ids: [tag.id] });
    await call('DELETE', `/tags/${tag.id}`);
    expect((await list('/events'))[0]).toMatchObject({ id: event.id, tag_ids: [TAGS.school] });
    expect((await list('/tasks'))[0]).not.toHaveProperty('tag_ids');
  });

  it('apagar uma pessoa a tira do evento; o que era só dela é apagado', async () => {
    const clara = await addPerson(database.db, { name: 'Clara Souza' });
    const davi = await addPerson(database.db, { name: 'Davi Souza' });
    const shared = await create('/events', { ...meeting, participant_ids: [clara, davi] });
    await create('/events', { ...swim, participant_ids: [clara] });
    expect((await call('DELETE', `/people/${clara}`)).statusCode).toBe(204);
    const events = await list('/events');
    expect(events.map((event) => event.id)).toEqual([shared.id]);
    expect(events[0]!.participant_ids).toEqual([davi]);
  });

  it('apagar o grupo o tira do evento, e as pessoas ficam', async () => {
    const clara = await addPerson(database.db, { name: 'Clara Souza' });
    const kids = await create('/groups', { name: 'filhos', member_person_ids: [clara] });
    await create('/events', { ...meeting, participant_ids: [clara], group_ids: [kids.id] });
    await call('DELETE', `/groups/${kids.id}`);
    const [event] = await list('/events');
    expect(event).toMatchObject({ participant_ids: [clara] });
    expect(event).not.toHaveProperty('group_ids');
  });
});
