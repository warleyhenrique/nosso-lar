// Eventos no sync: critério 8 de modulos/agenda.md e cenários de docs/05-sync.md.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { createTestDb } from './helpers/db.js';
import { addPerson, seedTags, TAGS } from './helpers/family.js';
import { openHouse } from './helpers/house.js';
import type { SyncClient } from './helpers/sync-client.js';

let database: Awaited<ReturnType<typeof createTestDb>>;
let house: Awaited<ReturnType<typeof openHouse>>;
let ana: SyncClient;
let bruno: SyncClient;
let swim: string;

beforeAll(async () => {
  database = await createTestDb();
  await migrate(database.db);
});
afterAll(async () => {
  await house.app.close();
  await database.drop();
});

const event = (title: string, extra: object = {}) => ({
  title,
  all_day: false,
  starts_at: '2027-06-09T20:00:00.000Z',
  ends_at: '2027-06-09T21:00:00.000Z',
  ...extra,
});

beforeEach(async () => {
  await house?.app.close();
  house = await openHouse(database.db);
  await seedTags(database.db);
  ana = (await house.phone(house.ana)).client;
  bruno = (await house.phone(house.bruno)).client;
  swim = ana.create(event('Natação', { recurrence: { freq: 'weekly', interval: 1 } }), 'event');
  expect((await ana.sync()).map((result) => result.status)).toEqual(['accepted']);
  await bruno.sync();
});

const reasons = async (client: SyncClient) => (await client.sync()).map((result) => result.reason);

const cancel = (client: SyncClient) =>
  client.create({ event_id: swim, occurrence_date: '2027-06-16', cancelled: true }, 'event_exception');

describe('eventos no sync', () => {
  it('cenário 1 e critério 8: o que os dois fizeram sem rede aparece nos dois', async () => {
    const lunch = bruno.create(event('Almoço'), 'event');
    ana.change(swim, { location: 'Clube' }, 'event');
    await bruno.sync();
    await ana.sync();
    await bruno.pull();
    for (const client of [ana, bruno]) {
      expect(client.rows.get(lunch)!.values.title).toBe('Almoço');
      expect(client.rows.get(swim)!.values).toMatchObject({ title: 'Natação', location: 'Clube' });
    }
  });

  it('cenário 3: no mesmo campo vence quem chega por último', async () => {
    ana.change(swim, { title: 'da Ana' }, 'event');
    bruno.change(swim, { title: 'do Bruno' }, 'event');
    await bruno.sync();
    await ana.sync();
    await bruno.pull();
    expect(bruno.rows.get(swim)!.values.title).toBe('da Ana');
  });

  it('cenário 4: apagar vence a edição e a exceção feitas sem rede', async () => {
    ana.remove(swim, 'event');
    await ana.sync();
    bruno.change(swim, { title: 'outra' }, 'event');
    cancel(bruno);
    expect(await reasons(bruno)).toEqual(['deleted', 'deleted']);
  });

  it('cenário 5: reenviar o mesmo lote não duplica', async () => {
    cancel(ana);
    ana.create(event('Almoço'), 'event');
    const first = (await ana.send()).json();
    expect((await ana.send()).json()).toEqual(first);
    const { rows } = await database.db.query('select count(*)::int as n from event');
    expect(rows[0].n).toBe(2);
  });

  it('cenário 16: na mesma data vale a primeira exceção', async () => {
    const first = cancel(ana);
    bruno.create({ event_id: swim, occurrence_date: '2027-06-16', title: 'Natação livre' }, 'event_exception');
    await ana.sync();
    expect(await reasons(bruno)).toEqual(['invalid']);
    expect(bruno.rows.get(first)!.values.cancelled).toBe(true);
  });

  it('cenário 17: dividir a série contra mudar o título dela', async () => {
    const created = ana.create(
      event('Natação', { starts_at: '2027-06-16T20:30:00.000Z', ends_at: '2027-06-16T21:30:00.000Z' }),
      'event',
    );
    ana.change(swim, { recurrence: { freq: 'weekly', interval: 1, until: '2027-06-15' } }, 'event');
    bruno.change(swim, { title: 'Natação da Clara' }, 'event');
    await bruno.sync();
    await ana.sync();
    await bruno.sync();
    for (const phone of [ana, bruno]) {
      expect(phone.rows.get(swim)!.values.title).toBe('Natação da Clara');
      expect(phone.rows.get(created)!.values.title).toBe('Natação');
    }
  });

  it('cenário 18: duas etiquetas de mesmo nome, fica uma', async () => {
    ana.create({ name: 'natação', color: 'pastel-sky' }, 'tag');
    bruno.create({ name: 'Natacao', color: 'pastel-sage' }, 'tag');
    await ana.sync();
    expect(await reasons(bruno)).toEqual(['invalid']);
  });

  it('a etiqueta da família chega com `builtin` falso', async () => {
    const tag = ana.create({ name: 'viagem', color: 'pastel-sky' }, 'tag');
    await ana.sync();
    await bruno.pull();
    expect(bruno.rows.get(tag)!.values).toMatchObject({ name: 'viagem', builtin: false });
  });

  it('cenários 19 e 20: etiqueta e participante apagados saem, e o resto entra', async () => {
    const tag = ana.create({ name: 'viagem', color: 'pastel-sky' }, 'tag');
    await ana.sync();
    await bruno.pull();
    const clara = await addPerson(database.db, { name: 'Clara Souza' });
    ana.remove(tag, 'tag');
    await ana.sync();
    const web = await house.web('ana');
    await house.app.inject({ method: 'DELETE', url: `/api/v1/people/${clara}`, headers: web });
    bruno.change(swim, { title: 'Hidro', tag_ids: [tag, TAGS.school], participant_ids: [clara] }, 'event');
    expect(await reasons(bruno)).toEqual([undefined]);
    expect(bruno.rows.get(swim)!.values).toMatchObject({ title: 'Hidro', tag_ids: [TAGS.school], participant_ids: [] });
  });
});
