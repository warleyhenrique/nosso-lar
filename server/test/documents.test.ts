// Documentos (F1.6a): critérios 2, 7 sem arquivo e 8 de docs/modulos/documentos.md, o 5 de
// lembretes, as linhas "Tipos de documento" e "Documentos" de docs/02-permissoes.md e os cenários
// 28, 29 e 31 de docs/05-sync.md.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { createTestDb } from './helpers/db.js';
import { addPerson, addUser, seedDocumentTypes, TYPES } from './helpers/family.js';
import { openHouse } from './helpers/house.js';
import type { SyncClient } from './helpers/sync-client.js';

type Headers = Record<string, string>;
type Json = Record<string, unknown> & { id: string };

let database: Awaited<ReturnType<typeof createTestDb>>;
let house: Awaited<ReturnType<typeof openHouse>>;
let web: Headers;
let ana: SyncClient;
let bruno: SyncClient;
let people: { ana: string; bruno: string };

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
  web = await house.web('ana');
  ana = (await house.phone(house.ana)).client;
  bruno = (await house.phone(house.bruno)).client;
  people = { ana: await personOf(house.ana), bruno: await personOf(house.bruno) };
});

const personOf = async (userId: string) =>
  (await database.db.query('select person_id from "user" where id = $1', [userId])).rows[0].person_id as string;

const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object, headers = web) =>
  house.app.inject({ method, url: `/api/v1${url}`, headers, ...(payload && { payload }) });

const create = async (url: string, payload: object, headers = web) => {
  const response = await call('POST', url, payload, headers);
  expect(response.statusCode, response.body).toBe(201);
  return response.json() as Json;
};

const listed = async (url: string, headers = web) => (await call('GET', url, undefined, headers)).json() as Json[];

const cnh = (personId = people.ana, fields: object = {}) =>
  create('/documents', { person_id: personId, type_id: TYPES.cnh, expires_on: '2027-07-20', ...fields });

const reminders = async () =>
  (
    await database.db.query(
      `select * from reminder where origin = 'expiry' and deleted_at is null order by created_at, id`,
    )
  ).rows;

const childPhone = async () => {
  const userId = await addUser(database.db, 'clara');
  const phone = await house.phone(userId);
  await database.db.query(`update "user" set role = 'child' where id = $1`, [userId]);
  return { ...phone, userId, personId: await personOf(userId) };
};

const reasons = async (client: SyncClient) => (await client.sync()).map((result) => result.reason);

describe('lembrete de validade', () => {
  it('a CNH da Ana avisa só a Ana, sem hora nem antecedência gravadas (critério 2)', async () => {
    const document = await cnh();
    expect(await reminders()).toMatchObject([
      {
        origin: 'expiry',
        linked_kind: 'document',
        linked_id: document.id,
        subject_person_id: people.ana,
        recipient_user_ids: [house.ana],
        lead_minutes: null,
        fires_at: null,
        created_by: null,
        active: true,
      },
    ]);
  });

  it('chega ao celular da avisada, e Bruno não o vê (critério 5 de lembretes)', async () => {
    const document = await cnh();
    await ana.sync();
    await bruno.sync();
    const [reminder] = await reminders();
    expect(ana.rows.get(reminder.id)?.values).toMatchObject({ origin: 'expiry', linked_id: document.id });
    expect(bruno.rows.has(reminder.id)).toBe(false);
    expect(bruno.rows.get(document.id)?.values).toMatchObject({ expires_on: '2027-07-20' });
    expect(await listed('/reminders', await house.web('bruno'))).toEqual([]);
  });

  it('de criança avisa os responsáveis; sem responsável, quem gravou', async () => {
    const davi = await addPerson(database.db, { name: 'Davi Souza', guardian_user_ids: [house.ana, house.bruno] });
    const paulo = await addPerson(database.db, { name: 'Paulo Souza' });
    await cnh(davi, { type_id: TYPES.rg });
    await cnh(paulo, { type_id: TYPES.rg });
    const [first, second] = await reminders();
    expect([...first.recipient_user_ids].sort()).toEqual([house.ana, house.bruno].sort());
    expect(second.recipient_user_ids).toEqual([house.ana]);
  });

  it('só nasce com validade, e fica quando ela sai', async () => {
    const document = await cnh(people.ana, { expires_on: null });
    expect(await reminders()).toEqual([]);
    await call('PATCH', `/documents/${document.id}`, { expires_on: '2027-09-01' });
    const [reminder] = await reminders();
    await call('PATCH', `/documents/${document.id}`, { expires_on: null });
    expect(await reminders()).toMatchObject([{ id: reminder.id, active: true }]);
  });

  it('avisados mudados ficam; só se refazem quando o documento muda de pessoa', async () => {
    const document = await cnh();
    const [reminder] = await reminders();
    const changed = await call('PATCH', `/reminders/${reminder.id}`, { recipient_user_ids: [house.ana, house.bruno] });
    expect(changed.statusCode, changed.body).toBe(200);
    await call('PATCH', `/documents/${document.id}`, { expires_on: '2028-01-01' });
    expect((await reminders())[0].recipient_user_ids).toHaveLength(2);

    await ana.sync();
    await call('PATCH', `/documents/${document.id}`, { person_id: people.bruno });
    expect(await reminders()).toMatchObject([
      { id: reminder.id, subject_person_id: people.bruno, recipient_user_ids: [house.bruno] },
    ]);
    await ana.sync();
    expect(ana.rows.has(reminder.id)).toBe(false);
    await bruno.sync();
    expect(bruno.rows.get(reminder.id)?.values).toMatchObject({ linked_id: document.id });
  });

  it('o cliente só muda avisados e pausa: não cria, não apaga, não põe antecedência', async () => {
    const document = await cnh();
    const [reminder] = await reminders();
    expect((await call('PATCH', `/reminders/${reminder.id}`, { active: false })).statusCode).toBe(200);
    expect((await call('PATCH', `/reminders/${reminder.id}`, { lead_minutes: 0 })).statusCode).toBe(403);
    expect((await call('DELETE', `/reminders/${reminder.id}`)).statusCode).toBe(403);
    ana.create(
      { origin: 'expiry', linked_kind: 'document', linked_id: document.id, recipient_user_ids: [house.ana] },
      'reminder',
    );
    expect(await reasons(ana)).toEqual(['forbidden']);
  });

  it('criança não entra nos avisados', async () => {
    const child = await childPhone();
    await cnh();
    const [reminder] = await reminders();
    const response = await call('PATCH', `/reminders/${reminder.id}`, { recipient_user_ids: [child.userId] });
    expect(response.statusCode).toBe(400);
  });
});

describe('apagar (critério 7, sem arquivo)', () => {
  it('some o conteúdo, o lembrete e a linha nos dois celulares', async () => {
    const document = await cnh(people.bruno, { number: '01234567890', notes: 'na gaveta' });
    const [reminder] = await reminders();
    await ana.sync();
    await bruno.sync();
    expect((await call('DELETE', `/documents/${document.id}`)).statusCode).toBe(204);
    const { rows } = await database.db.query('select * from document where id = $1', [document.id]);
    expect(rows[0]).toMatchObject({ person_id: null, type_id: null, number: null, notes: null, expires_on: null });
    expect(await reminders()).toEqual([]);
    await ana.sync();
    await bruno.sync();
    expect(ana.rows.has(document.id)).toBe(false);
    expect(bruno.rows.has(document.id)).toBe(false);
    expect(bruno.rows.has(reminder.id)).toBe(false);
  });

  it('apagar o único avisado refaz os avisados, em vez de perder o aviso', async () => {
    const paulo = await addUser(database.db, 'paulo', { role: 'member' });
    const davi = await addPerson(database.db, { name: 'Davi Souza', guardian_user_ids: [paulo] });
    await cnh(davi, { type_id: TYPES.rg });
    const [before] = await reminders();
    expect(before.recipient_user_ids).toEqual([paulo]);
    const person = await personOf(paulo);
    await database.db.query('update "user" set active = false where id = $1', [paulo]);
    expect((await call('DELETE', `/people/${person}`)).statusCode).toBe(204);
    expect(await reminders()).toMatchObject([{ id: before.id, recipient_user_ids: [house.ana] }]);
  });

  it('apagar a pessoa apaga os documentos dela', async () => {
    const paulo = await addPerson(database.db, { name: 'Paulo Souza' });
    const document = await cnh(paulo);
    expect((await call('DELETE', `/people/${paulo}`)).statusCode).toBe(204);
    expect(await listed('/documents')).toEqual([]);
    expect(await reminders()).toEqual([]);
    expect((await call('GET', `/documents/${document.id}`)).statusCode).toBe(404);
  });
});

describe('permissões', () => {
  it('a criança recebe lista vazia, 404 pelo id e nada no pull (critério 8)', async () => {
    const document = await cnh();
    const child = await childPhone();
    expect(await listed('/documents', child.auth)).toEqual([]);
    expect(await listed('/document-types', child.auth)).toEqual([]);
    expect((await call('GET', `/documents/${document.id}`, undefined, child.auth)).statusCode).toBe(404);
    await child.client.sync();
    expect(child.client.rows.has(document.id)).toBe(false);
    expect(child.client.rows.has(TYPES.rg)).toBe(false);
    child.client.create({ person_id: child.personId, type_id: TYPES.rg }, 'document');
    child.client.create({ name: 'gibi' }, 'document_type');
    expect(await reasons(child.client)).toEqual(['forbidden', 'forbidden']);
  });

  it('o membro cria, vê, muda e apaga documentos de qualquer adulto', async () => {
    const headers = await house.web('bruno');
    const document = await create('/documents', { person_id: people.ana, type_id: TYPES.rg }, headers);
    expect((await call('GET', `/documents/${document.id}`, undefined, headers)).statusCode).toBe(200);
    const changed = await call('PATCH', `/documents/${document.id}`, { number: '1' }, headers);
    expect(changed.statusCode).toBe(200);
    expect((await call('DELETE', `/documents/${document.id}`, undefined, headers)).statusCode).toBe(204);
  });

  it('o membro cria e muda tipos, mas só o admin apaga', async () => {
    const headers = await house.web('bruno');
    const type = await create('/document-types', { name: 'Contrato de aluguel' }, headers);
    expect(type).toMatchObject({ notice_days: 30, builtin: false });
    const changed = await call('PATCH', `/document-types/${type.id}`, { notice_days: 90 }, headers);
    expect(changed.statusCode).toBe(200);
    expect((await call('DELETE', `/document-types/${type.id}`, undefined, headers)).statusCode).toBe(403);
    expect((await call('DELETE', `/document-types/${type.id}`)).statusCode).toBe(204);
  });

  it('tipo de fábrica não se apaga nem se renomeia, e o usado não se apaga', async () => {
    expect((await call('DELETE', `/document-types/${TYPES.rg}`)).statusCode).toBe(400);
    expect((await call('PATCH', `/document-types/${TYPES.rg}`, { name: 'Identidade' })).statusCode).toBe(400);
    expect((await call('PATCH', `/document-types/${TYPES.rg}`, { notice_days: 45 })).statusCode).toBe(200);
    const type = await create('/document-types', { name: 'Contrato' });
    await cnh(people.ana, { type_id: type.id });
    expect((await call('DELETE', `/document-types/${type.id}`)).statusCode).toBe(400);
    expect((await call('POST', '/document-types', { name: 'cóntrato' })).statusCode).toBe(400);
  });
});

describe('sync', () => {
  it('os tipos de fábrica chegam ao celular', async () => {
    await ana.sync();
    expect(ana.rows.get(TYPES.cnh)?.values).toMatchObject({ name: 'CNH', notice_days: 60, builtin: true });
  });

  it('tipo apagado enquanto a criação esperava: vira "Outro" (cenário 28)', async () => {
    const type = await create('/document-types', { name: 'Contrato' });
    await bruno.sync();
    await call('DELETE', `/document-types/${type.id}`);
    const id = bruno.create({ person_id: people.bruno, type_id: type.id }, 'document');
    expect(await reasons(bruno)).toEqual([undefined]);
    expect(bruno.rows.get(id)?.values.type_id).toBe(TYPES.other);
  });

  it('dois tipos com o mesmo nome: fica um (cenário 29)', async () => {
    ana.create({ name: 'Contrato' }, 'document_type');
    bruno.create({ name: 'contrato' }, 'document_type');
    expect(await reasons(ana)).toEqual([undefined]);
    expect(await reasons(bruno)).toEqual(['invalid']);
  });

  it('apagar vence editar, e o lembrete some junto (cenário 31)', async () => {
    const document = await cnh();
    const [reminder] = await reminders();
    await ana.sync();
    await bruno.sync();
    expect(ana.rows.has(reminder.id)).toBe(true);
    await call('DELETE', `/documents/${document.id}`);
    bruno.change(document.id, { number: '9' }, 'document');
    expect(await reasons(bruno)).toEqual(['deleted']);
    expect(bruno.rows.has(document.id)).toBe(false);
    await ana.sync();
    expect(ana.rows.has(document.id)).toBe(false);
    expect(ana.rows.has(reminder.id)).toBe(false);
  });

  it('tipo recusado por nome repetido: o documento dele entra como "Outro"', async () => {
    await create('/document-types', { name: 'Contrato' });
    const type = bruno.create({ name: 'contrato' }, 'document_type');
    const id = bruno.create({ person_id: people.bruno, type_id: type }, 'document');
    expect(await reasons(bruno)).toEqual(['invalid', undefined]);
    expect(bruno.rows.get(id)?.values.type_id).toBe(TYPES.other);
  });

  it('só `builtin` num tipo é recusado, sem travar a fila', async () => {
    bruno.change(TYPES.rg, { builtin: false }, 'document_type');
    expect(await reasons(bruno)).toEqual(['invalid']);
  });

  it('documento criado no celular sem rede ganha o lembrete no primeiro sync', async () => {
    const id = bruno.create({ person_id: people.bruno, type_id: TYPES.rg, expires_on: '2027-08-01' }, 'document');
    await bruno.sync();
    expect(await reminders()).toMatchObject([{ linked_id: id, recipient_user_ids: [house.bruno] }]);
  });
});
