// Remédios e doses (F2.4): critérios de docs/modulos/saude.md que são do servidor, a "Regra da
// saúde" de docs/02-permissoes.md e os cenários sem rede de docs/05-sync.md.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { uuidv7 } from '../src/db/uuid.js';
import { occurrences, zonedInstant } from '../src/modules/health/medication-schedule.js';
import { healthId } from '../src/permissions/health.js';
import { runMedicationHouse } from '../src/sync/apply.js';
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
let p: { ana: string; bruno: string; davi: string; helena: string };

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
  const person = async (userId: string) =>
    (await database.db.query('select person_id from "user" where id = $1', [userId])).rows[0].person_id as string;
  const davi = await addPerson(database.db, {
    name: 'Davi Souza',
    birth_date: '2022-11-05',
    guardian_user_ids: [house.ana, house.bruno],
  });
  const helena = await addPerson(database.db, { name: 'Helena Souza', birth_date: '1950-01-01' });
  p = { ana: await person(house.ana), bruno: await person(house.bruno), davi, helena };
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
const call = (method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: object, headers = ana) =>
  house.app.inject({ method, url: `/api/v1${url}`, headers, ...(payload && { payload }) });
const ok = async (method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, payload?: object, headers = ana) => {
  const response = await call(method, url, payload, headers);
  expect(response.statusCode, response.body).toBeLessThan(300);
  return response.json() as Json;
};
/** Depois de adiantar o relógio, a sessão da web venceu. */
const relogin = async () => {
  ana = await house.web('ana');
  await unlock(ana);
};
const amoxicillin = (personId = p.davi) => ({
  person_id: personId,
  name: 'Amoxicilina',
  dose: '5 ml',
  times: ['07:00', '15:00', '23:00'],
  starts_on: '2027-06-08',
  ends_on: '2027-06-15',
});
const create = (fields: object = amoxicillin(), headers = ana) => ok('POST', '/medications', fields, headers);
const reminderOf = async (medicationId: string) =>
  (
    await database.db.query(
      `select id, recipient_user_ids, origin, linked_kind, subject_person_id, lead_minutes, followup_minutes, deleted_at
       from reminder where linked_id = $1 or id = $2`,
      [medicationId, healthId('medication_reminder', medicationId)],
    )
  ).rows[0] as Json;
const doses = async (medicationId: string) =>
  (await ok('GET', `/medications/${medicationId}/doses`)) as unknown as Json[];
const cardOf = async (personId: string, headers = ana) =>
  ok('GET', `/people/${personId}/emergency-card`, undefined, headers);
const house5min = (at: string) => {
  house.clock.now = Date.parse(at);
  return runMedicationHouse(database.db, new Date(at));
};
const AT_15 = '2027-06-10T18:00:00.000Z';
const rows = (client: SyncClient, id: string) => client.rows.get(id)?.values;

describe('horários calculados', () => {
  const schedule = { times: ['15:00'], starts_on: '2027-06-08', ends_on: '2027-06-10', ended_at: null };
  const all = (extra: object = {}) =>
    occurrences(
      { ...schedule, ...extra },
      'America/Sao_Paulo',
      new Date('2027-06-01T00:00:00Z'),
      new Date('2027-06-30T00:00:00Z'),
    ).map((one) => one.toISOString());

  it('só entre o começo e o fim, na hora da casa', () => {
    expect(all()).toEqual(['2027-06-08T18:00:00.000Z', '2027-06-09T18:00:00.000Z', AT_15]);
    expect(zonedInstant('2027-06-10', '23:00', 'America/Sao_Paulo').toISOString()).toBe('2027-06-11T02:00:00.000Z');
  });
  it('encerrado, nada depois (critério 8)', () => {
    expect(all({ ended_at: new Date('2027-06-09T19:00:00Z') })).toHaveLength(2);
  });
});

describe('o lembrete do remédio', () => {
  it('critério 1: nasce com os dois responsáveis, reforço de 30 min, e chega aos dois celulares', async () => {
    const medication = await create();
    const reminder = await reminderOf(medication.id);
    expect(reminder).toMatchObject({ origin: 'medication', linked_kind: 'medication', subject_person_id: p.davi });
    expect(reminder.recipient_user_ids.sort()).toEqual([house.ana, house.bruno].sort());
    expect(reminder.followup_minutes).toBe(30);
    expect(reminder.id).toBe(healthId('medication_reminder', medication.id));
    for (const phone of [anaPhone, brunoPhone]) {
      await phone.pull();
      expect(rows(phone, medication.id)).toMatchObject({ name: 'Amoxicilina', times: ['07:00', '15:00', '23:00'] });
      expect(rows(phone, reminder.id)).toMatchObject({ origin: 'medication', followup_minutes: 30 });
    }
  });

  it('critério 6: o remédio da Ana só avisa a Ana, e o Bruno não o vê', async () => {
    const medication = await create(amoxicillin(p.ana));
    const reminder = await reminderOf(medication.id);
    expect(reminder.recipient_user_ids).toEqual([house.ana]);
    await brunoPhone.pull();
    expect(brunoPhone.rows.has(medication.id)).toBe(false);
    expect(brunoPhone.rows.has(reminder.id)).toBe(false);
    for (const [method, url, payload] of [
      ['GET', `/medications/${medication.id}`, undefined],
      ['PATCH', `/medications/${medication.id}`, { name: 'Outro' }],
      ['DELETE', `/medications/${medication.id}`, undefined],
      ['GET', `/medications/${medication.id}/doses`, undefined],
      ['GET', `/people/${p.ana}/medications`, undefined],
      ['POST', `/medications/${medication.id}/end`, undefined],
      ['PUT', `/medications/${medication.id}/recipients`, { recipient_user_ids: [house.bruno] }],
      ['POST', '/medications', amoxicillin(p.ana)],
    ] as const) {
      expect((await call(method, url, payload, bruno)).statusCode, `${method} ${url}`).toBe(404);
    }
    expect((await call('POST', '/doses', { medication_id: medication.id, status: 'taken' }, bruno)).statusCode).toBe(404);
    brunoPhone.create({ medication_id: medication.id, status: 'taken' }, 'dose');
    expect(await brunoPhone.push()).toMatchObject([{ status: 'rejected', reason: 'forbidden' }]);
  });

  it('o outro adulto não entra como avisado do remédio de um adulto (ADR 0019)', async () => {
    const medication = await create(amoxicillin(p.ana));
    const url = `/medications/${medication.id}/recipients`;
    expect((await call('PUT', url, { recipient_user_ids: [house.ana, house.bruno] })).statusCode).toBe(400);
  });

  it('quem saiu dos avisados continua vendo e pode voltar', async () => {
    const medication = await create();
    const url = `/medications/${medication.id}/recipients`;
    await ok('PUT', url, { recipient_user_ids: [house.ana] });
    await brunoPhone.pull();
    const reminder = await reminderOf(medication.id);
    expect(rows(brunoPhone, reminder.id)).toBeDefined();
    await ok('PUT', url, { recipient_user_ids: [house.ana, house.bruno] }, bruno);
    expect((await reminderOf(medication.id)).recipient_user_ids).toHaveLength(2);
  });

  it('pelo celular, o remédio sobe antes e o lembrete criado sem rede só acerta os avisados', async () => {
    const id = anaPhone.create(amoxicillin(), 'medication');
    anaPhone.change(
      healthId('medication_reminder', id),
      { origin: 'medication', linked_kind: 'medication', linked_id: id, lead_minutes: 0, recipient_user_ids: [house.ana] },
      'reminder',
    );
    expect((await anaPhone.sync()).map((result) => result.status)).toEqual(['accepted', 'accepted']);
    expect((await reminderOf(id)).recipient_user_ids).toEqual([house.ana]);
  });

  it('não se pausa, não muda de fuso e a rota genérica de lembretes não o muda', async () => {
    const medication = await create();
    const reminder = await reminderOf(medication.id);
    await anaPhone.pull();
    anaPhone.change(reminder.id, { active: false, timezone: 'Europe/Lisbon' }, 'reminder');
    expect(await anaPhone.push()).toMatchObject([{ status: 'accepted' }]);
    const stored = await database.db.query('select active, timezone from reminder where id = $1', [reminder.id]);
    expect(stored.rows[0]).toEqual({ active: true, timezone: 'America/Sao_Paulo' });
    expect((await call('PATCH', `/reminders/${reminder.id}`, { active: false })).statusCode).toBe(403);
    const ack = { reminder_id: reminder.id, occurrence_at: AT_15, action: 'done' };
    expect((await call('POST', '/reminder-acks', ack)).statusCode).toBe(403);
  });

  it('o desativado fica nos avisados para voltar ao ser reativado', async () => {
    const medication = await create();
    await database.db.query('update "user" set active = false where id = $1', [house.bruno]);
    await house5min('2027-06-10T09:05:00-03:00');
    expect((await reminderOf(medication.id)).recipient_user_ids).toHaveLength(2);
  });

  it('não se apaga o lembrete sozinho', async () => {
    const medication = await create();
    await anaPhone.pull();
    anaPhone.remove(healthId('medication_reminder', medication.id), 'reminder');
    expect(await anaPhone.push()).toMatchObject([{ status: 'rejected', reason: 'forbidden' }]);
  });

  it('o responsável que sai perde remédio, doses e lembrete; o que volta recebe tudo', async () => {
    const medication = await create();
    await ok('POST', '/doses', { medication_id: medication.id, status: 'taken' });
    const reminder = await reminderOf(medication.id);
    await brunoPhone.pull();
    expect(brunoPhone.rows.has(medication.id)).toBe(true);
    await ok('PATCH', `/people/${p.davi}`, { guardian_user_ids: [house.ana] });
    expect((await reminderOf(medication.id)).recipient_user_ids).toEqual([house.ana]);
    await brunoPhone.pull();
    expect(brunoPhone.rows.has(medication.id)).toBe(false);
    expect(brunoPhone.rows.has(reminder.id)).toBe(false);
    await ok('PATCH', `/people/${p.davi}`, { guardian_user_ids: [house.ana, house.bruno] });
    expect((await reminderOf(medication.id)).recipient_user_ids).toHaveLength(2);
    await brunoPhone.pull();
    expect(rows(brunoPhone, medication.id)).toMatchObject({ name: 'Amoxicilina' });
    expect([...brunoPhone.rows.values()].filter((row) => row.values.medication_id === medication.id)).toHaveLength(1);
  });
});

describe('permissões que faltam na matriz', () => {
  it('a criança com login não recebe nada no celular', async () => {
    const medication = await create();
    const clara = await addUser(database.db, 'clara', { role: 'child' });
    const phone = (await house.phone(clara)).client;
    await phone.pull();
    expect(phone.rows.has(medication.id)).toBe(false);
  });
  it('pessoa sem responsável: ninguém vê; com a Ana, ela vê', async () => {
    expect((await call('POST', '/medications', amoxicillin(p.helena))).statusCode).toBe(404);
    await ok('PATCH', `/people/${p.helena}`, { guardian_user_ids: [house.ana] });
    expect((await create(amoxicillin(p.helena))).person_id).toBe(p.helena);
  });
  it('a trava da saúde vale na web', async () => {
    const medication = await create();
    const locked = await house.web('ana');
    expect((await call('GET', `/medications/${medication.id}`, undefined, locked)).statusCode).toBe(403);
  });
});

describe('a forma do remédio', () => {
  it.each([
    ['sem horário e sem "se precisar"', { times: [] }],
    ['"se precisar" com horário', { as_needed: true }],
    ['intervalo sem "se precisar"', { min_interval_hours: 6 }],
    ['fim e uso contínuo juntos', { continuous: true }],
    ['sem fim nem uso contínuo', { ends_on: undefined }],
    ['fim antes do começo', { ends_on: '2027-06-01' }],
  ])('recusa %s', async (_name, change) => {
    expect((await call('POST', '/medications', { ...amoxicillin(), ...change })).statusCode).toBe(400);
  });
  it('aceita fim no mesmo dia e "se precisar" com intervalo', async () => {
    await create({ ...amoxicillin(), ends_on: '2027-06-08' });
    await create({ person_id: p.davi, name: 'Dipirona', as_needed: true, min_interval_hours: 6, continuous: true });
  });
});

describe('doses', () => {
  it('"Tomei" grava a dose e a marca, e o outro celular recebe as duas (critério 2)', async () => {
    const medication = await create();
    const reminder = await reminderOf(medication.id);
    house.clock.now = Date.parse('2027-06-10T15:12:00-03:00');
    anaPhone.create({ medication_id: medication.id, status: 'taken', scheduled_at: AT_15, at: '2027-06-10T18:12:00.000Z' }, 'dose');
    await anaPhone.pull();
    anaPhone.create({ reminder_id: reminder.id, occurrence_at: AT_15, action: 'done' }, 'reminder_ack');
    expect((await anaPhone.push()).map((result) => result.status)).toEqual(['accepted', 'accepted']);
    await brunoPhone.pull();
    const received = [...brunoPhone.rows.values()].map((row) => row.values);
    expect(received).toContainEqual(expect.objectContaining({ status: 'taken', by_user_id: house.ana, at: '2027-06-10T18:12:00.000Z' }));
    expect(received).toContainEqual(expect.objectContaining({ reminder_id: reminder.id, action: 'done' }));
  });

  it('critério 5: dois "Tomei" na mesma dose ficam os dois', async () => {
    const medication = await create();
    for (const phone of [anaPhone, brunoPhone]) {
      phone.create({ medication_id: medication.id, status: 'taken', scheduled_at: AT_15 }, 'dose');
      expect(await phone.push()).toMatchObject([{ status: 'accepted' }]);
    }
    expect(await doses(medication.id)).toHaveLength(2);
  });

  it('pela web, "Tomei" também fecha a ocorrência', async () => {
    const medication = await create();
    await ok('POST', '/doses', { medication_id: medication.id, status: 'taken', scheduled_at: AT_15 }, bruno);
    const acks = await database.db.query('select action, user_id from reminder_ack where deleted_at is null');
    expect(acks.rows).toEqual([{ action: 'done', user_id: house.bruno }]);
  });

  it('"Não tomou" pela web não grava marca de feito', async () => {
    const medication = await create();
    await ok('POST', '/doses', { medication_id: medication.id, status: 'skipped', scheduled_at: AT_15 });
    const acks = await database.db.query('select count(*) from reminder_ack where deleted_at is null');
    expect(acks.rows[0].count).toBe('0');
  });

  it('data inválida no histórico é 400', async () => {
    const medication = await create();
    for (const query of ['to=abc', 'from=2027-13-01', 'to=2027-02-30']) {
      expect((await call('GET', `/medications/${medication.id}/doses?${query}`)).statusCode, query).toBe(400);
    }
  });

  it('a hora é a do celular, nunca no futuro; e não se muda depois', async () => {
    const medication = await create();
    const late = anaPhone.create({ medication_id: medication.id, status: 'taken', at: '2027-06-10T11:00:00.000Z' }, 'dose');
    const future = anaPhone.create({ medication_id: medication.id, status: 'taken', at: '2030-01-01T00:00:00.000Z' }, 'dose');
    await anaPhone.sync();
    expect(rows(anaPhone, late)).toMatchObject({ at: '2027-06-10T11:00:00.000Z' });
    expect(rows(anaPhone, future)).toMatchObject({ at: new Date(house.clock.now).toISOString() });
    anaPhone.change(late, { medication_id: medication.id, status: 'skipped', scheduled_at: AT_15 }, 'dose');
    expect(await anaPhone.push()).toMatchObject([{ status: 'rejected' }]);
  });

  it('"Não tomou" pede o horário, e `missed` o celular não grava', async () => {
    const medication = await create();
    anaPhone.create({ medication_id: medication.id, status: 'skipped' }, 'dose');
    anaPhone.create({ medication_id: medication.id, status: 'missed', scheduled_at: AT_15 }, 'dose');
    expect((await anaPhone.push()).map((result) => result.status)).toEqual(['rejected', 'rejected']);
  });
});

describe('dose esquecida', () => {
  it('critério 3: 30 min sem registro, a casa grava uma vez só e acorda quem vê', async () => {
    const medication = await create();
    await database.db.query(`update medication set created_at = '2027-06-10T12:00:00Z'`);
    await database.db.query(`update change_log set at = '2027-06-10T12:00:00Z' where entity = 'medication'`);
    await house5min('2027-06-10T15:29:00-03:00');
    await relogin();
    expect(await doses(medication.id)).toEqual([]);
    const audience = await house5min('2027-06-10T15:30:00-03:00');
    expect(audience).toEqual({ only: [house.ana, house.bruno].sort() });
    await house5min('2027-06-10T15:35:00-03:00');
    await relogin();
    const found = await doses(medication.id);
    expect(found).toMatchObject([{ status: 'missed', scheduled_at: AT_15 }]);
    expect(found[0]!.by_user_id).toBeUndefined();
  });
  it('com "Tomei" não há esquecida', async () => {
    const medication = await create();
    await database.db.query(`update medication set created_at = '2027-06-10T12:00:00Z'`);
    await database.db.query(`update change_log set at = '2027-06-10T12:00:00Z' where entity = 'medication'`);
    anaPhone.create({ medication_id: medication.id, status: 'taken', scheduled_at: AT_15 }, 'dose');
    await anaPhone.push();
    await house5min('2027-06-10T16:00:00-03:00');
    await relogin();
    expect((await doses(medication.id)).map((dose) => dose.status)).toEqual(['taken']);
  });
  it('o horário de antes de o remédio existir não é esquecido', async () => {
    const medication = await create();
    await database.db.query(`update medication set created_at = '2027-06-10T19:00:00Z'`);
    await house5min('2027-06-10T16:10:00-03:00');
    await relogin();
    expect(await doses(medication.id)).toEqual([]);
  });
});

describe('encerrar e apagar', () => {
  it('critério 8: encerrar grava o instante e guarda o histórico', async () => {
    const medication = await create({ ...amoxicillin(), ends_on: undefined, continuous: true });
    await ok('POST', '/doses', { medication_id: medication.id, status: 'taken' });
    const ended = await ok('POST', `/medications/${medication.id}/end`);
    expect(ended).toMatchObject({
      ended_at: new Date(house.clock.now).toISOString(),
      ends_on: '2027-06-10',
      continuous: false,
    });
    expect(await doses(medication.id)).toHaveLength(1);
    expect((await cardOf(p.davi)).medications).toBeUndefined();
  });
  it('o "Encerrar" do celular manda só o instante, e vale o dia dele', async () => {
    const medication = await create({ ...amoxicillin(), ends_on: undefined, continuous: true });
    await anaPhone.pull();
    anaPhone.change(medication.id, { ended_at: '2027-06-09T20:00:00.000Z' }, 'medication');
    expect(await anaPhone.push()).toMatchObject([{ status: 'accepted' }]);
    expect(await ok('GET', `/medications/${medication.id}`)).toMatchObject({ ends_on: '2027-06-09', continuous: false });
    anaPhone.change(medication.id, { ended_at: '2027-06-10T11:00:00.000Z' }, 'medication');
    await anaPhone.push();
    expect(await ok('GET', `/medications/${medication.id}`)).toMatchObject({ ended_at: '2027-06-09T20:00:00.000Z' });
  });
  it('encerrar um remédio vencido não estende o fim', async () => {
    const medication = await create({ ...amoxicillin(), starts_on: '2027-06-01', ends_on: '2027-06-05' });
    expect(await ok('POST', `/medications/${medication.id}/end`)).toMatchObject({ ends_on: '2027-06-05' });
  });
  it('apagar leva o lembrete, as marcas e as doses; o "Tomei" que esperava é recusado', async () => {
    const medication = await create();
    await ok('POST', '/doses', { medication_id: medication.id, status: 'taken', scheduled_at: AT_15 });
    await brunoPhone.pull();
    brunoPhone.create({ medication_id: medication.id, status: 'taken' }, 'dose');
    expect((await call('DELETE', `/medications/${medication.id}`)).statusCode).toBe(204);
    expect(await brunoPhone.push()).toMatchObject([{ status: 'rejected', reason: 'deleted' }]);
    const left = await database.db.query(
      `select (select count(*) from dose where deleted_at is null) as doses,
         (select count(*) from reminder where deleted_at is null and origin = 'medication') as reminders,
         (select count(*) from reminder_ack where deleted_at is null) as acks`,
    );
    expect(left.rows[0]).toEqual({ doses: '0', reminders: '0', acks: '0' });
    await brunoPhone.pull();
    expect(brunoPhone.rows.has(medication.id)).toBe(false);
  });
  it('apagar a pessoa apaga os remédios dela', async () => {
    await create();
    expect((await call('DELETE', `/people/${p.davi}`)).statusCode).toBe(204);
    const left = await database.db.query('select count(*) from medication where deleted_at is null');
    expect(left.rows[0].count).toBe('0');
  });
});

describe('ficha de emergência (critério 9)', () => {
  it('o Davi mostra nome e dose; o encerrado e o futuro ficam de fora', async () => {
    await create();
    await create({ ...amoxicillin(), name: 'Vitamina D', dose: undefined, starts_on: '2027-07-01', ends_on: '2027-08-01' });
    expect((await cardOf(p.davi)).medications).toEqual([{ name: 'Amoxicilina', dose: '5 ml' }]);
  });
  it('o Bruno recebe da ficha da Ana só nome e dose, também no celular', async () => {
    await create(amoxicillin(p.ana));
    const card = await cardOf(p.ana, bruno);
    expect(card.medications).toEqual([{ name: 'Amoxicilina', dose: '5 ml' }]);
    await brunoPhone.pull();
    const received = rows(brunoPhone, healthId('emergency_card', p.ana))!;
    expect(Object.keys((received.medications as Json[])[0]!).sort()).toEqual(['dose', 'name']);
  });
  it('na virada do dia o remédio vencido sai da ficha', async () => {
    await create();
    await house5min('2027-06-16T00:05:00-03:00');
    await relogin();
    expect((await cardOf(p.davi)).medications).toBeUndefined();
  });
});

it('o id de um remédio não serve para outra coisa', async () => {
  const id = uuidv7();
  anaPhone.change(id, amoxicillin(), 'medication');
  anaPhone.change(id, { name: 'Compras', kind: 'shopping' }, 'list');
  expect((await anaPhone.push()).map((result) => result.status)).toEqual(['accepted', 'rejected']);
});
