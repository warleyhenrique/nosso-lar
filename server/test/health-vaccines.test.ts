// Vacinas (F2.3): critérios 1 a 8 de docs/modulos/saude.md, a "Regra da saúde" de
// docs/02-permissoes.md e o calendário embutido (ADR 0042).
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { calendarTable, dueDate, inCalendarAge, VACCINATION_CALENDAR } from '../src/modules/health/vaccination-calendar.js';
import { reconcileAllVaccinations } from '../src/sync/apply.js';
import { createTestDb } from './helpers/db.js';
import { addPerson, PASSWORD, seedDocumentTypes } from './helpers/family.js';
import { openHouse } from './helpers/house.js';
import { pdf, sha256 } from './helpers/images.js';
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
let p: { ana: string; bruno: string; davi: string; clara: string; helena: string };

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
  await seedDocumentTypes(database.db);
  const person = async (userId: string) =>
    (await database.db.query('select person_id from "user" where id = $1', [userId])).rows[0].person_id as string;
  // `addPerson` usa o relógio de verdade; a carga diária acerta com o da casa de teste.
  const davi = await addPerson(database.db, {
    name: 'Davi Souza',
    birth_date: '2022-11-05',
    guardian_user_ids: [house.ana, house.bruno],
  });
  const clara = await addPerson(database.db, {
    name: 'Clara Souza',
    birth_date: '2017-07-21',
    guardian_user_ids: [house.ana, house.bruno],
  });
  const helena = await addPerson(database.db, { name: 'Helena Souza', birth_date: '1950-01-01', guardian_user_ids: [house.ana] });
  p = { ana: await person(house.ana), bruno: await person(house.bruno), davi, clara, helena };
  await reconcileAllVaccinations(database.db, new Date(house.clock.now));
  ana = await house.web('ana');
  bruno = await house.web('bruno');
  await unlock(ana);
  await unlock(bruno);
  anaPhone = (await house.phone(house.ana)).client;
  brunoPhone = (await house.phone(house.bruno)).client;
});

const unlock = async (headers: Headers) => {
  const response = await house.app.inject({
    method: 'POST',
    url: '/api/v1/session/health-unlock',
    headers,
    payload: { password: PASSWORD },
  });
  expect(response.statusCode, response.body).toBe(204);
};
const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object, headers = ana) =>
  house.app.inject({ method, url: `/api/v1${url}`, headers, ...(payload && { payload }) });
const ok = async (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object, headers = ana) => {
  const response = await call(method, url, payload, headers);
  expect(response.statusCode, response.body).toBeLessThan(300);
  return response.json() as Json;
};
const card = async (personId: string, headers = ana) =>
  (await ok('GET', `/people/${personId}/vaccinations`, undefined, headers)) as unknown as Json[];
const events = async (headers = ana) => (await ok('GET', '/events', undefined, headers)) as unknown as Json[];
const vaccineEvents = async (personId: string) =>
  (await events()).filter((event) => event.source_kind === 'vaccination' && event.health_person_id === personId);
const dose = async (personId: string, key: string) => (await card(personId)).find((one) => one.calendar_key === key)!;
const apply = async (personId: string, key: string, on: string) =>
  ok('PATCH', `/vaccinations/${(await dose(personId, key)).id}`, { applied_on: on });
const reminders = async (doseId: string) =>
  (
    await database.db.query(
      `select recipient_user_ids, origin, linked_kind from reminder where linked_id = $1 and deleted_at is null`,
      [doseId],
    )
  ).rows;
const logSize = async () => Number((await database.db.query('select count(*) from change_log')).rows[0].count);

describe('calendário embutido', () => {
  it('as chaves não se repetem e ninguém passa dos 19 anos', () => {
    const keys = VACCINATION_CALENDAR.doses.map((one) => one.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(Math.max(...VACCINATION_CALENDAR.doses.map((one) => one.months))).toBeLessThan(240);
  });
  it('a tabela de docs/ é a do arquivo', async () => {
    const doc = await readFile(new URL('../../docs/modulos/saude-calendario-vacinal.md', import.meta.url), 'utf8');
    expect(doc.replace(/\r\n/g, '\n')).toContain(calendarTable());
  });
  it('a data conta do nascimento, fechando no fim do mês', () => {
    expect(dueDate('2017-07-21', 120)).toBe('2027-07-21');
    expect(dueDate('2026-12-31', 2)).toBe('2027-02-28');
    expect(dueDate('2024-02-29', 12)).toBe('2025-02-28');
    expect(dueDate('2026-03-31', 3)).toBe('2026-06-30');
  });
  it('a faixa acaba aos 20 anos', () => {
    expect(inCalendarAge('2007-06-11', '2027-06-10')).toBe(true);
    expect(inCalendarAge('2007-06-10', '2027-06-10')).toBe(false);
  });
});

describe('critério 1: a carteira da Clara', () => {
  it('tem as doses do calendário; a passada fica sem aplicação e a futura, prevista', async () => {
    const doses = await card(p.clara);
    expect(doses).toHaveLength(VACCINATION_CALENDAR.doses.length);
    expect(doses.filter((one) => one.due_on > '2027-06-10').map((one) => [one.calendar_key, one.due_on])).toEqual([
      ['dengue-1', '2027-07-21'],
      ['dengue-2', '2027-10-21'],
      ['acwy-11', '2028-07-21'],
    ]);
  });
  it('com as 12 doses da família de exemplo aplicadas, sobram as atrasadas e as futuras', async () => {
    const done = ['hepb-nascer', 'bcg', 'penta-1', 'penta-2', 'penta-3', 'vip-1', 'vip-2', 'vip-3', 'rota-1', 'rota-2', 'scr-1', 'fa-1'];
    for (const key of done) await apply(p.clara, key, (await dose(p.clara, key)).due_on);
    const pending = (await card(p.clara)).filter((one) => !one.applied_on);
    expect(pending.filter((one) => one.due_on < '2027-06-10')).toHaveLength(VACCINATION_CALENDAR.doses.length - 15);
    expect(pending.filter((one) => one.due_on > '2027-06-10')).toHaveLength(3);
  });
  it('a dose que passa da data mantém o evento e os lembretes dele até ser registrada', async () => {
    const before = (await vaccineEvents(p.clara)).find((event) => event.title === 'Vacina · Dengue')!;
    await reconcileAllVaccinations(database.db, new Date('2027-08-01T12:00:00-03:00'));
    const after = (await vaccineEvents(p.clara)).filter((event) => event.title === 'Vacina · Dengue');
    expect(after.map((event) => event.id)).toEqual([before.id]);
  });
  it('rodar de novo não grava nada', async () => {
    const before = await logSize();
    expect(await reconcileAllVaccinations(database.db, new Date(house.clock.now))).toBe(false);
    expect(await logSize()).toBe(before);
  });
});

describe('critérios 2 e 3: um evento por vacina', () => {
  it('a próxima dengue está na agenda, uma só', async () => {
    const dengue = (await vaccineEvents(p.clara)).filter((event) => event.title === 'Vacina · Dengue');
    expect(dengue).toHaveLength(1);
    expect(dengue[0]).toMatchObject({ all_day: true, start_date: '2027-07-21' });
    const titles = (await vaccineEvents(p.clara)).map((event) => event.title);
    expect(new Set(titles).size).toBe(titles.length);
  });
  it('registrada a aplicação, o evento vai para a dose seguinte', async () => {
    await apply(p.clara, 'dengue-1', '2027-06-10');
    const dengue = (await vaccineEvents(p.clara)).filter((event) => event.title === 'Vacina · Dengue');
    expect(dengue.map((event) => event.start_date)).toEqual(['2027-10-21']);
  });
});

describe('critério 4: o aviso', () => {
  it('a dose futura tem um aviso para os responsáveis; a atrasada, nenhum novo; a aplicada o perde', async () => {
    const next = await dose(p.clara, 'dengue-1');
    expect(await reminders(next.id)).toEqual([
      { origin: 'expiry', linked_kind: 'vaccination', recipient_user_ids: [house.ana, house.bruno].sort() },
    ]);
    expect(await reminders((await dose(p.clara, 'bcg')).id)).toEqual([]);
    await apply(p.clara, 'dengue-1', '2027-06-10');
    expect(await reminders(next.id)).toEqual([]);
  });
  it('quem foi tirado do aviso não volta na rodada diária', async () => {
    const next = await dose(p.clara, 'dengue-1');
    const { rows } = await database.db.query('select id from reminder where linked_id = $1', [next.id]);
    await ok('PATCH', `/reminders/${rows[0].id}`, { recipient_user_ids: [house.ana] });
    await reconcileAllVaccinations(database.db, new Date(house.clock.now));
    expect((await reminders(next.id))[0].recipient_user_ids).toEqual([house.ana]);
  });
  it('quem não vê a saúde não entra no aviso nem anexa', async () => {
    const own = await ok('POST', '/vaccinations', {
      person_id: p.ana,
      vaccine: 'Gripe',
      applied_on: '2027-05-01',
      next_due_on: '2028-05-01',
    });
    const { rows } = await database.db.query('select id from reminder where linked_id = $1', [own.id]);
    const response = await call('PATCH', `/reminders/${rows[0].id}`, { recipient_user_ids: [house.ana, house.bruno] });
    expect(response.statusCode).toBe(400);
    const attach = await call(
      'POST',
      '/attachments',
      { owner_kind: 'vaccination', owner_id: own.id, blob_id: 'a'.repeat(64), name: 'x.pdf' },
      bruno,
    );
    expect(attach.statusCode).toBe(403);
  });
  it('quem deixa de ser responsável sai do aviso', async () => {
    const next = await dose(p.clara, 'dengue-1');
    await ok('PATCH', `/people/${p.clara}`, { guardian_user_ids: [house.ana] });
    expect((await reminders(next.id))[0].recipient_user_ids).toEqual([house.ana]);
  });
});

describe('critério 5: adulto', () => {
  it('não tem doses esperadas; a avulsa com próxima dose ganha evento e aviso para ela', async () => {
    expect(await card(p.ana)).toEqual([]);
    const gripe = await ok('POST', '/vaccinations', {
      person_id: p.ana,
      vaccine: 'Gripe',
      applied_on: '2027-05-01',
      next_due_on: '2028-05-01',
    });
    expect((await vaccineEvents(p.ana)).map((event) => event.start_date)).toEqual(['2028-05-01']);
    expect((await reminders(gripe.id))[0].recipient_user_ids).toEqual([house.ana]);
    // A aplicação mais nova da mesma vacina encerra a anterior.
    await ok('POST', '/vaccinations', { person_id: p.ana, vaccine: 'Gripe', applied_on: '2027-06-01' });
    expect(await vaccineEvents(p.ana)).toEqual([]);
    expect(await reminders(gripe.id)).toEqual([]);
  });
});

describe('critério 6: mudar o nascimento', () => {
  it('recalcula só as pendentes; sem nascimento, elas somem', async () => {
    await apply(p.davi, 'bcg', '2022-11-06');
    await ok('PATCH', `/people/${p.davi}`, { birth_date: '2022-12-05' });
    expect((await dose(p.davi, 'bcg')).due_on).toBe('2022-11-05');
    expect((await dose(p.davi, 'hpv')).due_on).toBe('2031-12-05');
    await ok('PATCH', `/people/${p.davi}`, { birth_date: null });
    expect((await card(p.davi)).map((one) => one.calendar_key)).toEqual(['bcg']);
    expect(await vaccineEvents(p.davi)).toEqual([]);
  });
});

describe('o que o cliente grava', () => {
  it('a dose do calendário não se apaga nem muda de nome; aplicação futura é recusada', async () => {
    const bcg = await dose(p.davi, 'bcg');
    expect((await call('DELETE', `/vaccinations/${bcg.id}`)).statusCode).toBe(400);
    expect((await call('PATCH', `/vaccinations/${bcg.id}`, { vaccine: 'Outra' })).statusCode).toBe(400);
    expect((await call('PATCH', `/vaccinations/${bcg.id}`, { applied_on: '2027-06-11' })).statusCode).toBe(400);
    expect((await call('PATCH', `/vaccinations/${bcg.id}`, { due_on: '2027-06-11' })).statusCode).toBe(400);
  });
  it('a avulsa se apaga, com o evento e o aviso', async () => {
    const one = await ok('POST', '/vaccinations', {
      person_id: p.davi,
      vaccine: 'Dengue particular',
      applied_on: '2027-06-01',
      next_due_on: '2027-09-01',
    });
    expect((await call('DELETE', `/vaccinations/${one.id}`)).statusCode).toBe(204);
    expect((await vaccineEvents(p.davi)).filter((event) => event.title === 'Vacina · Dengue particular')).toEqual([]);
    expect(await reminders(one.id)).toEqual([]);
  });
});

describe('critério 8 e regra da saúde', () => {
  it('Bruno não vê a carteira da Helena nem a da Ana', async () => {
    for (const person of [p.helena, p.ana]) {
      expect((await call('GET', `/people/${person}/vaccinations`, undefined, bruno)).statusCode).toBe(404);
    }
    const one = await ok('POST', '/vaccinations', { person_id: p.ana, vaccine: 'Gripe', applied_on: '2027-05-01' });
    expect((await call('GET', `/vaccinations/${one.id}`, undefined, bruno)).statusCode).toBe(404);
    expect((await call('PATCH', `/vaccinations/${one.id}`, { lot: 'x' }, bruno)).statusCode).toBe(404);
    expect((await call('DELETE', `/vaccinations/${one.id}`, undefined, bruno)).statusCode).toBe(404);
    expect(
      (await call('POST', '/vaccinations', { person_id: p.ana, vaccine: 'Gripe', applied_on: '2027-05-01' }, bruno))
        .statusCode,
    ).toBe(404);
  });
  it('a leitura de fundo obedece à trava e não renova o prazo', async () => {
    const web = await house.web('ana');
    const unlock = { method: 'POST' as const, url: '/api/v1/session/health-unlock', headers: web };
    await house.app.inject({ ...unlock, payload: { password: PASSWORD } });
    house.clock.now += 10 * 60_000;
    expect((await call('GET', `/people/${p.davi}/vaccinations?renew=false`, undefined, web)).statusCode).toBe(200);
    house.clock.now += 6 * 60_000;
    expect((await call('GET', `/people/${p.davi}/vaccinations?renew=false`, undefined, web)).statusCode).toBe(403);
  });
  it('sem a senha confirmada, a web recebe 403 health_locked', async () => {
    const fresh = await house.web('ana');
    const response = await call('GET', `/people/${p.davi}/vaccinations`, undefined, fresh);
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: 'health_locked' });
  });
  it('o celular recebe só as carteiras que o usuário vê, e o evento do outro chega mascarado', async () => {
    const one = await ok('POST', '/vaccinations', {
      person_id: p.ana,
      vaccine: 'Gripe',
      applied_on: '2027-05-01',
      next_due_on: '2028-05-01',
    });
    await brunoPhone.pull();
    await anaPhone.pull();
    expect(anaPhone.rows.get(one.id)?.values).toMatchObject({ vaccine: 'Gripe' });
    expect(brunoPhone.rows.get(one.id)).toBeUndefined();
    const bcg = await dose(p.davi, 'bcg');
    expect(brunoPhone.rows.get(bcg.id)?.values).toMatchObject({ calendar_key: 'bcg', due_on: '2022-11-05' });
    const event = (await vaccineEvents(p.ana))[0]!;
    expect(brunoPhone.rows.get(event.id)?.values).toMatchObject({ title: 'Compromisso · Ana' });
    expect(JSON.stringify([...brunoPhone.rows.values()])).not.toMatch(/Gripe/);
  });
  it('quem deixa de ser responsável perde as doses no celular', async () => {
    await brunoPhone.pull();
    const bcg = await dose(p.davi, 'bcg');
    expect(brunoPhone.rows.has(bcg.id)).toBe(true);
    await ok('PATCH', `/people/${p.davi}`, { guardian_user_ids: [house.ana] });
    await brunoPhone.pull();
    expect(brunoPhone.rows.has(bcg.id)).toBe(false);
  });
  it('o comprovante segue a saúde da pessoa e não entra no "Quem abriu"', async () => {
    const one = await ok('POST', '/vaccinations', { person_id: p.ana, vaccine: 'Gripe', applied_on: '2027-05-01' });
    const content = pdf();
    const hash = sha256(content);
    const sent = await house.app.inject({
      method: 'PUT',
      url: `/api/v1/blobs/${hash}`,
      headers: { ...ana, 'x-requested-with': 'lar', 'content-type': 'application/octet-stream' },
      payload: content,
    });
    expect(sent.statusCode, sent.body).toBeLessThan(300);
    const file = await ok('POST', '/attachments', {
      owner_kind: 'vaccination',
      owner_id: one.id,
      blob_id: hash,
      name: 'carteira.pdf',
    });
    expect((await call('GET', `/attachments/${file.id}/file`, undefined, bruno)).statusCode).toBe(404);
    expect((await call('GET', `/attachments/${file.id}/file`)).statusCode).toBe(200);
    expect((await database.db.query('select count(*) from access_log')).rows[0].count).toBe('0');
  });
  it('apagar a pessoa leva doses, eventos e avisos', async () => {
    await ok('PATCH', `/people/${p.helena}`, { notes: 'x' });
    expect((await call('DELETE', `/people/${p.davi}`)).statusCode).toBe(204);
    const left = await database.db.query(
      `select (select count(*) from vaccination where person_id = $1) as doses,
         (select count(*) from event where health_person_id = $1 and deleted_at is null) as events`,
      [p.davi],
    );
    expect(left.rows[0]).toEqual({ doses: '0', events: '0' });
  });
});
