// Consultas e exames (F2.2): critérios 1 a 9 de docs/modulos/saude.md, a "Regra da saúde" de
// docs/02-permissoes.md e o cenário 8 de docs/05-sync.md (compromisso mascarado).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { createTestDb } from './helpers/db.js';
import { addPerson, addUser, PASSWORD, seedDocumentTypes } from './helpers/family.js';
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
  const davi = await addPerson(database.db, {
    name: 'Davi Souza',
    birth_date: '2020-03-15',
    guardian_user_ids: [house.ana, house.bruno],
  });
  const clara = await addPerson(database.db, {
    name: 'Clara Souza',
    birth_date: '2017-08-01',
    guardian_user_ids: [house.bruno],
  });
  const helena = await addPerson(database.db, { name: 'Helena Souza', birth_date: '1950-01-01', guardian_user_ids: [house.ana] });
  p = { ana: await person(house.ana), bruno: await person(house.bruno), davi, clara, helena };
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
const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT', url: string, payload?: object, headers = ana) =>
  house.app.inject({ method, url: `/api/v1${url}`, headers, ...(payload && { payload }) });
const ok = async (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object, headers = ana) => {
  const response = await call(method, url, payload, headers);
  expect(response.statusCode, response.body).toBeLessThan(300);
  return response.json() as Json;
};
const events = async (headers = ana) => (await ok('GET', '/events', undefined, headers)) as Json[];
// O evento mascarado não diz de onde veio: acha-se pelo id que a Ana (que vê tudo) enxerga.
const eventOf = async (_kind: 'appointment' | 'exam', id: string, headers = ana) => {
  const source = (await events(ana)).find((event) => event.source_id === id);
  return (await events(headers)).find((event) => event.id === source?.id) as Json;
};

const IN_FUTURE = '2027-06-22T14:00:00-03:00';
const pediatra = async () =>
  ok('POST', '/health-professionals', { name: 'Dra. Marta Lima', specialty: 'Pediatra', location: 'Clínica Sol', person_ids: [p.davi] });
const consulta = (personId: string, extra: object = {}, headers = ana) =>
  ok('POST', '/appointments', { person_id: personId, starts_at: IN_FUTURE, reason: 'dor de cabeça', notes: 'trazer exames', ...extra }, headers);
const hemograma = (extra: object = {}) =>
  ok('POST', '/exams', { person_id: p.ana, name: 'hemograma', status: 'scheduled', scheduled_at: '2027-06-18T07:00:00-03:00', lab: 'Lab Central', ...extra });

const upload = async (content: Buffer) => {
  const hash = sha256(content);
  const response = await house.app.inject({
    method: 'PUT',
    url: `/api/v1/blobs/${hash}`,
    headers: { ...ana, 'x-requested-with': 'lar', 'content-type': 'application/octet-stream' },
    payload: content,
  });
  expect(response.statusCode, response.body).toBeLessThan(300);
  return hash;
};
const resultFile = async (examId: string) => {
  const hash = await upload(pdf());
  return ok('POST', '/attachments', { owner_kind: 'exam', owner_id: examId, blob_id: hash, name: 'hemograma.pdf' });
};

describe('critérios 1 e 2: a consulta da Ana na agenda', () => {
  it('Bruno vê só "Compromisso · Ana", sem local, notas nem etiqueta; Ana vê completo', async () => {
    const visit = await consulta(p.ana);
    const full = await eventOf('appointment', visit.id, ana);
    expect(full).toMatchObject({ title: 'Consulta', source_kind: 'appointment', health_person_id: p.ana });
    expect(full.notes).toBeUndefined();
    const masked = await eventOf('appointment', visit.id, bruno);
    expect(masked).toMatchObject({ id: full.id, title: 'Compromisso · Ana', starts_at: full.starts_at, ends_at: full.ends_at });
    for (const field of ['location', 'notes', 'tag_ids', 'source_kind', 'source_id']) expect(masked[field]).toBeUndefined();
    expect(JSON.stringify(masked)).not.toMatch(/dor de cabeça|trazer exames/);
    // o motivo e as anotações nunca vão para o evento
    expect(JSON.stringify(full)).not.toMatch(/dor de cabeça|trazer exames/);
  });
  it('o celular do Bruno recebe o evento mascarado; o da Ana, o completo', async () => {
    const visit = await consulta(p.ana, {}, ana);
    await brunoPhone.pull();
    await anaPhone.pull();
    const id = (await eventOf('appointment', visit.id, ana)).id as string;
    expect(brunoPhone.rows.get(id)?.values).toMatchObject({ title: 'Compromisso · Ana' });
    expect(brunoPhone.rows.get(id)?.values.tag_ids ?? []).toEqual([]);
    expect(brunoPhone.rows.get(id)?.values.location ?? null).toBeNull();
    expect(JSON.stringify([...brunoPhone.rows.values()])).not.toMatch(/dor de cabeça|trazer exames/);
    expect(anaPhone.rows.get(id)?.values).toMatchObject({ title: 'Consulta', health_person_id: p.ana });
    // Bruno não recebe a consulta em si
    expect(brunoPhone.rows.get(visit.id)).toBeUndefined();
    expect(anaPhone.rows.get(visit.id)?.values).toMatchObject({ reason: 'dor de cabeça' });
  });
});

describe('critério 3: a consulta do Davi aparece completa para os dois responsáveis', () => {
  it('Ana e Bruno veem "Consulta · Dra. Marta Lima" com o local da clínica', async () => {
    const doctor = await pediatra();
    const visit = await consulta(p.davi, { professional_id: doctor.id, starts_at: '2027-06-18T09:30:00-03:00' }, ana);
    for (const headers of [ana, bruno]) {
      expect(await eventOf('appointment', visit.id, headers)).toMatchObject({
        title: 'Consulta · Dra. Marta Lima',
        location: 'Clínica Sol',
      });
    }
  });
  it('quem não responde pelo Davi vê mascarado (Clara tem só o Bruno como responsável)', async () => {
    const visit = await consulta(p.clara, {}, bruno);
    const own = (await events(bruno)).find((event) => event.source_id === visit.id);
    expect(own?.title).toBe('Consulta');
    expect((await events(ana)).find((event) => event.id === own?.id)?.title).toBe('Compromisso · Clara Souza');
  });
});

describe('critério 4: mudar a hora muda o evento no mesmo id', () => {
  it('Ana muda para 15:00 e o evento acompanha', async () => {
    const visit = await consulta(p.ana);
    const before = await eventOf('appointment', visit.id);
    await ok('PATCH', `/appointments/${visit.id}`, { starts_at: '2027-06-22T15:00:00-03:00' });
    const after = await eventOf('appointment', visit.id);
    expect(after.id).toBe(before.id);
    expect(after.starts_at).toBe('2027-06-22T18:00:00.000Z');
    expect(after.ends_at).toBe('2027-06-22T19:00:00.000Z');
  });
});

describe('critério 5: apagar a consulta apaga o evento e o lembrete', () => {
  it('o evento sai da agenda e o Bruno recebe a exclusão', async () => {
    const visit = await consulta(p.ana);
    await brunoPhone.pull();
    const id = (await eventOf('appointment', visit.id)).id as string;
    expect(brunoPhone.rows.has(id)).toBe(true);
    expect((await call('DELETE', `/appointments/${visit.id}`)).statusCode).toBe(204);
    expect(await eventOf('appointment', visit.id)).toBeUndefined();
    await brunoPhone.pull();
    expect(brunoPhone.rows.has(id)).toBe(false);
    expect((await call('GET', `/appointments/${visit.id}`)).statusCode).toBe(404);
  });
  it('o lembrete do evento some junto', async () => {
    const visit = await consulta(p.ana);
    const event = await eventOf('appointment', visit.id);
    await ok('POST', '/reminders', {
      origin: 'event',
      linked_kind: 'event',
      linked_id: event.id,
      lead_minutes: 30,
      recipient_user_ids: [house.ana],
    });
    await call('DELETE', `/appointments/${visit.id}`);
    const left = await database.db.query('select 1 from reminder where linked_id = $1 and deleted_at is null', [event.id]);
    expect(left.rowCount).toBe(0);
  });
});

describe('critério 6: o hemograma agendado da Ana', () => {
  it('Bruno vê só "Compromisso · Ana"', async () => {
    const exam = await hemograma();
    expect((await eventOf('exam', exam.id, ana)).title).toBe('Exame · hemograma');
    expect((await eventOf('exam', exam.id, bruno)).title).toBe('Compromisso · Ana');
  });
});

describe('critério 7: o resultado do exame e o "Quem abriu"', () => {
  it('a Ana abre o arquivo e aparece no histórico; o Bruno recebe 404 em tudo', async () => {
    const exam = await hemograma();
    const attachment = await resultFile(exam.id);
    expect((await call('GET', `/attachments/${attachment.id}/file`)).statusCode).toBe(200);
    const log = (await ok('GET', `/exams/${exam.id}/access-log`)) as Json[];
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ user_id: house.ana, action: 'opened', attachment_name: 'hemograma.pdf' });
    const stored = await database.db.query(`select kind, owner_id from access_log`);
    expect(stored.rows[0]).toMatchObject({ kind: 'exam_file', owner_id: exam.id });
    expect((await call('GET', `/attachments/${attachment.id}/file`, undefined, bruno)).statusCode).toBe(404);
    expect((await call('GET', `/attachments/${attachment.id}/thumb`, undefined, bruno)).statusCode).toBe(404);
    expect((await call('GET', `/exams/${exam.id}/access-log`, undefined, bruno)).statusCode).toBe(404);
    expect((await call('GET', `/exams/${exam.id}`, undefined, bruno)).statusCode).toBe(404);
    expect((await ok('GET', '/attachments', undefined, bruno)) as Json[]).toEqual([]);
    expect((await call('DELETE', `/attachments/${attachment.id}`, undefined, bruno)).statusCode).toBe(404);
  });
  it('o arquivo do exame não chega ao celular do Bruno, mas chega ao da Ana', async () => {
    const exam = await hemograma();
    const attachment = await resultFile(exam.id);
    await brunoPhone.pull();
    await anaPhone.pull();
    expect(brunoPhone.rows.get(attachment.id)).toBeUndefined();
    expect(brunoPhone.rows.get(exam.id)).toBeUndefined();
    expect(anaPhone.rows.get(attachment.id)?.values).toMatchObject({ owner_kind: 'exam', name: 'hemograma.pdf' });
  });
  it('o admin não vê o resultado do exame de outro adulto (ADR 0019)', async () => {
    const exam = await ok('POST', '/exams', { person_id: p.bruno, name: 'glicemia', status: 'requested' }, bruno);
    const attachment = await ok('POST', '/attachments', {
      owner_kind: 'exam',
      owner_id: exam.id,
      blob_id: await upload(pdf()),
      name: 'glicemia.pdf',
    }, bruno);
    expect((await call('GET', `/attachments/${attachment.id}/file`, undefined, ana)).statusCode).toBe(404);
  });
  it('a trava da saúde vale para o arquivo na web', async () => {
    const exam = await hemograma();
    const attachment = await resultFile(exam.id);
    await database.db.query('update web_session set health_unlocked_at = null');
    expect((await call('GET', `/attachments/${attachment.id}/file`)).statusCode).toBe(403);
    expect((await call('GET', `/exams/${exam.id}/access-log`)).statusCode).toBe(403);
    // a agenda não trava
    expect((await call('GET', '/events')).statusCode).toBe(200);
  });
});

describe('critério 8: voltar o exame para "Pedido" apaga o evento', () => {
  it('sai de agendado e o evento some; volta e nasce outro', async () => {
    const exam = await hemograma();
    const first = await eventOf('exam', exam.id);
    await ok('PATCH', `/exams/${exam.id}`, { status: 'requested', scheduled_at: null });
    expect(await eventOf('exam', exam.id)).toBeUndefined();
    await ok('PATCH', `/exams/${exam.id}`, { status: 'scheduled', scheduled_at: '2027-06-19T07:00:00-03:00' });
    const second = await eventOf('exam', exam.id);
    expect(second.id).not.toBe(first.id);
  });
  it('agendado sem data é recusado; "feito" também tira o evento', async () => {
    expect((await call('POST', '/exams', { person_id: p.ana, name: 'x', status: 'scheduled' })).statusCode).toBe(400);
    const exam = await hemograma();
    await ok('PATCH', `/exams/${exam.id}`, { status: 'done' });
    expect(await eventOf('exam', exam.id)).toBeUndefined();
  });
  it('o pedido ganha "requested_on" de hoje', async () => {
    const exam = await ok('POST', '/exams', { person_id: p.ana, name: 'raio-x', status: 'requested' });
    expect(exam.requested_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('critério 9: as consultas de uma criança, para os dois responsáveis', () => {
  it('Ana e Bruno listam todas as do Davi; quem não responde recebe 404', async () => {
    await consulta(p.davi, {}, ana);
    await consulta(p.davi, { starts_at: '2027-09-01T10:00:00-03:00' }, bruno);
    for (const headers of [ana, bruno]) expect((await ok('GET', `/people/${p.davi}/appointments`, undefined, headers)) as Json[]).toHaveLength(2);
    await anaPhone.pull();
    await brunoPhone.pull();
    const count = (phone: SyncClient) => [...phone.rows.values()].filter((row) => row.values.reason === 'dor de cabeça').length;
    expect([count(anaPhone), count(brunoPhone)]).toEqual([2, 2]);
    expect((await call('GET', `/people/${p.clara}/appointments`, undefined, ana)).statusCode).toBe(404);
  });
});

describe('busca', () => {
  it('o Bruno busca pelo médico da Ana e só acha o compromisso mascarado; a Ana acha o título real', async () => {
    const doctor = await ok('POST', '/health-professionals', { name: 'Dra. Marta Lima', location: 'Clínica Sol', person_ids: [p.ana] });
    await consulta(p.ana, { professional_id: doctor.id });
    const search = async (q: string, headers: Headers) =>
      (await ok('POST', '/search', { q }, headers)).results?.filter((r: Json) => r.kind === 'event') ?? (await ok('POST', '/search', { q }, headers));
    const titles = async (q: string, headers: Headers) => JSON.stringify(await search(q, headers));
    expect(await titles('marta', bruno)).not.toMatch(/Marta|Clínica/);
    expect(await titles('clinica', bruno)).not.toMatch(/Marta|Clínica/);
    expect(await titles('compromisso', bruno)).toMatch(/Compromisso · Ana/);
    expect(await titles('marta', ana)).toMatch(/Consulta · Dra. Marta Lima/);
  });
});

describe('permissões', () => {
  it('o outro adulto não cria nem lista a consulta de quem não vê', async () => {
    expect((await call('POST', '/appointments', { person_id: p.ana, starts_at: IN_FUTURE }, bruno)).statusCode).toBe(404);
    expect((await call('GET', `/people/${p.ana}/exams`, undefined, bruno)).statusCode).toBe(404);
  });
  it('o evento de saúde não se edita nem se apaga pela agenda; nem o lembrete do Bruno nele', async () => {
    const visit = await consulta(p.ana);
    const event = await eventOf('appointment', visit.id);
    expect((await call('PATCH', `/events/${event.id}`, { title: 'outra' }, ana)).statusCode).toBe(403);
    expect((await call('DELETE', `/events/${event.id}`, undefined, ana)).statusCode).toBe(403);
    expect((await call('PATCH', `/events/${event.id}`, { title: 'outra' }, bruno)).statusCode).toBe(403);
  });
  it('a lista de anexos de Documentos não traz arquivo de saúde nem pede a trava', async () => {
    const exam = await ok('POST', '/exams', { person_id: p.ana, name: 'hemograma', status: 'requested' });
    await resultFile(exam.id);
    const all = await call('GET', '/attachments');
    expect(all.statusCode, all.body).toBe(200);
    expect((all.json() as Json[]).some((row) => row.owner_kind === 'exam')).toBe(false);
    const own = await call('GET', `/attachments?owner_id=${exam.id}`);
    expect(own.statusCode).toBe(200);
    expect((own.json() as Json[]).length).toBe(1);
  });
  it('só quem vê a saúde avisa, e só quem vê é avisado, no evento da consulta', async () => {
    const visit = await consulta(p.ana);
    const event = await eventOf('appointment', visit.id);
    const body = (recipient: string) => ({
      origin: 'event',
      linked_kind: 'event',
      linked_id: event.id,
      lead_minutes: 30,
      recipient_user_ids: [recipient],
    });
    expect((await call('POST', '/reminders', body(house.ana), bruno)).statusCode).toBeGreaterThanOrEqual(400);
    expect((await call('POST', '/reminders', body(house.bruno), ana)).statusCode).toBeGreaterThanOrEqual(400);
    expect((await call('POST', '/reminders', body(house.ana), ana)).statusCode).toBe(201);
  });
  it('o profissional em uso por uma consulta não se apaga', async () => {
    const doctor = await pediatra();
    await consulta(p.davi, { professional_id: doctor.id });
    expect((await call('DELETE', `/health-professionals/${doctor.id}`)).statusCode).toBe(409);
  });
  it('a consulta recusa profissional de outra pessoa e a criança com login não vê a saúde', async () => {
    const doctor = await ok('POST', '/health-professionals', { name: 'Dr. Paulo', person_ids: [p.ana] });
    expect((await call('POST', '/appointments', { person_id: p.davi, starts_at: IN_FUTURE, professional_id: doctor.id })).statusCode).toBe(400);
    const kid = await addUser(database.db, 'kid');
    const phone = await house.phone(kid);
    await database.db.query(`update "user" set role = 'child', person_id = $2 where id = $1`, [kid, p.davi]);
    await consulta(p.davi);
    await phone.client.pull();
    // a criança vê o próprio evento completo
    const own = [...phone.client.rows.values()].find((row) => row.values.source_kind === 'appointment');
    expect(own?.values.title).toBe('Consulta');
    expect([...phone.client.rows.values()].some((row) => row.values.reason)).toBe(false);
  });
  it('quando o Bruno deixa de ser responsável do Davi, o evento vira mascarado e o resto some', async () => {
    const visit = await consulta(p.davi, { notes: 'segredo' });
    await resultFile((await ok('POST', '/exams', { person_id: p.davi, name: 'urina', status: 'requested' })).id);
    await brunoPhone.pull();
    const id = (await eventOf('appointment', visit.id)).id as string;
    expect(brunoPhone.rows.get(id)?.values.title).toBe('Consulta');
    expect(brunoPhone.rows.get(visit.id)?.values.reason).toBe('dor de cabeça');
    await ok('PATCH', `/people/${p.davi}`, { guardian_user_ids: [house.ana] });
    await brunoPhone.pull();
    expect(brunoPhone.rows.get(id)?.values.title).toBe('Compromisso · Davi Souza');
    expect(brunoPhone.rows.get(id)?.values.location ?? null).toBeNull();
    expect(brunoPhone.rows.has(visit.id)).toBe(false);
  });
  it('mudar o apelido da pessoa muda o título mascarado', async () => {
    const visit = await consulta(p.ana);
    await brunoPhone.pull();
    const id = (await eventOf('appointment', visit.id)).id as string;
    await ok('PATCH', `/people/${p.ana}`, { nickname: 'Aninha' });
    await brunoPhone.pull();
    expect(brunoPhone.rows.get(id)?.values.title).toBe('Compromisso · Aninha');
  });
  it('apagar a pessoa leva as consultas, exames e arquivos', async () => {
    const exam = await ok('POST', '/exams', { person_id: p.helena, name: 'densitometria', status: 'requested' });
    const visit = await consulta(p.helena);
    await resultFile(exam.id);
    expect((await call('DELETE', `/people/${p.helena}`)).statusCode).toBe(204);
    const left = await database.db.query(
      `select (select count(*) from appointment where id = $1 and deleted_at is null)
            + (select count(*) from exam where id = $2 and deleted_at is null)
            + (select count(*) from attachment where owner_id = $2 and deleted_at is null) as n`,
      [visit.id, exam.id],
    );
    expect(Number(left.rows[0].n)).toBe(0);
  });
});
