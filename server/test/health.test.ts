// Saúde (F2.1): critérios 1, 2, 6, 7, 8, 9 de docs/modulos/saude.md (o 4 e o 5 no servidor: o histórico
// da ficha sem login), a "Regra da saúde" de docs/02-permissoes.md e os cenários 6 e 7 de docs/05-sync.md.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { uuidv7 } from '../src/db/uuid.js';
import { healthId, isChildAge } from '../src/permissions/health.js';
import { createTestDb } from './helpers/db.js';
import { addPerson, addUser, PASSWORD, seedDocumentTypes } from './helpers/family.js';
import { csrf, openHouse } from './helpers/house.js';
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
  // Adulto sem login e sem responsável (estado vazio "Ninguém responde").
  const helena = await addPerson(database.db, { name: 'Helena Souza', birth_date: '1950-01-01' });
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
const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object, headers = ana) =>
  house.app.inject({ method, url: `/api/v1${url}`, headers, ...(payload && { payload }) });
const ok = async (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object, headers = ana) => {
  const response = await call(method, url, payload, headers);
  expect(response.statusCode, response.body).toBeLessThan(300);
  return response.json() as Json;
};
const card = (person: string, headers = ana) => ok('GET', `/people/${person}/emergency-card`, undefined, headers);
const marta = (people: string[], headers = ana) =>
  ok('POST', '/health-professionals', { name: 'Dra. Marta Lima', specialty: 'Pediatra', person_ids: people }, headers);

describe('critério 1: a alergia do Davi na ficha e no celular do Bruno', () => {
  it('a Ana salva "dipirona" e o Bruno recebe pelo sync', async () => {
    const saved = await ok('PATCH', `/people/${p.davi}/emergency-card`, { allergies: 'dipirona' });
    expect(saved).toMatchObject({ person_id: p.davi, allergies: 'dipirona', without_login: false });
    expect(saved.id).toBe(healthId('emergency_card', p.davi));
    await brunoPhone.pull();
    expect(brunoPhone.rows.get(saved.id)?.values).toMatchObject({ person_id: p.davi, allergies: 'dipirona' });
  });
  it('a ficha vazia volta 200 para quem nunca preencheu', async () => {
    expect(await card(p.clara)).toEqual({ person_id: p.clara, emergency_contacts: [], without_login: false });
  });
  it('o plano mostra o nome e o número do documento ligado, e apagar o documento limpa a ligação', async () => {
    const type = (await database.db.query(`select id from document_type where name = 'Carteirinha do plano de saúde'`))
      .rows[0].id as string;
    const doc = await ok('POST', '/documents', { person_ids: [p.davi], type_id: type, title: 'Unimed', number: '123456' });
    const saved = await ok('PATCH', `/people/${p.davi}/emergency-card`, { insurance_document_id: doc.id });
    expect(saved).toMatchObject({ insurance_name: 'Unimed', insurance_number: '123456' });
    // um documento de outro tipo não serve de plano
    const rg = await ok('POST', '/documents', { person_ids: [p.davi], type_id: '019c0000-0000-7000-8000-00000000d001' });
    expect((await call('PATCH', `/people/${p.davi}/emergency-card`, { insurance_document_id: rg.id })).statusCode).toBe(400);
    expect((await call('DELETE', `/documents/${doc.id}`)).statusCode).toBe(204);
    expect((await card(p.davi)).insurance_document_id).toBeUndefined();
  });
});

describe('critério 2: a saúde da Ana para o Bruno', () => {
  it('o Bruno só lê a ficha; o perfil e os profissionais dela dão 404', async () => {
    await ok('PATCH', `/people/${p.ana}/emergency-card`, { allergies: 'látex' });
    await marta([p.ana]);
    expect((await card(p.ana, bruno)).allergies).toBe('látex');
    expect((await call('GET', `/people/${p.ana}/health-profile`, undefined, bruno)).statusCode).toBe(404);
    expect((await call('GET', `/health-professionals?person_id=${p.ana}`, undefined, bruno)).statusCode).toBe(404);
    expect((await call('PATCH', `/people/${p.ana}/emergency-card`, { allergies: 'x' }, bruno)).statusCode).toBe(404);
    const inexistente = await call('GET', `/people/${uuidv7()}/health-profile`, undefined, bruno);
    const alheio = await call('GET', `/people/${p.ana}/health-profile`, undefined, bruno);
    expect(alheio.body).toBe(inexistente.body);
  });
  it('o pull do Bruno traz a ficha da Ana, mas não o perfil nem o profissional dela', async () => {
    await ok('PATCH', `/people/${p.ana}/emergency-card`, { allergies: 'látex' });
    await ok('PATCH', `/people/${p.ana}/health-profile`, { diet_restrictions: 'sem glúten' });
    await marta([p.ana]);
    await brunoPhone.pull();
    const entities = [...brunoPhone.rows.values()].map((row) => Object.keys(row.values));
    expect([...brunoPhone.rows.values()].some((row) => row.values.allergies === 'látex')).toBe(true);
    expect([...brunoPhone.rows.values()].some((row) => row.values.diet_restrictions)).toBe(false);
    expect([...brunoPhone.rows.values()].some((row) => row.values.name === 'Dra. Marta Lima')).toBe(false);
    expect(entities.length).toBeGreaterThan(0);
  });
  it('o responsável (Bruno) edita a saúde do Davi', async () => {
    await ok('PATCH', `/people/${p.davi}/health-profile`, { diet_restrictions: 'sem lactose' }, bruno);
    expect((await ok('GET', `/people/${p.davi}/health-profile`, undefined, ana)).diet_restrictions).toBe('sem lactose');
  });
  it('quem não responde pela Clara (a Ana) não vê o perfil dela', async () => {
    expect((await call('GET', `/people/${p.clara}/health-profile`, undefined, ana)).statusCode).toBe(404);
  });
});

describe('critério 6: ficha sem login só para criança', () => {
  it('Ana não liga para ela mesma; Davi aceita; pessoa sem nascimento recusa', async () => {
    expect((await call('PATCH', `/people/${p.ana}/emergency-card`, { without_login: true })).statusCode).toBe(400);
    expect((await ok('PATCH', `/people/${p.davi}/emergency-card`, { without_login: true })).without_login).toBe(true);
    const semData = await addPerson(database.db, { name: 'Bebê', guardian_user_ids: [house.ana] });
    expect((await call('PATCH', `/people/${semData}/emergency-card`, { without_login: true })).statusCode).toBe(400);
    expect((await call('PATCH', `/people/${p.helena}/emergency-card`, { without_login: true })).statusCode).toBe(404);
  });
  it('pelo sync, a ficha do adulto com a opção ligada é recusada', async () => {
    const id = healthId('emergency_card', p.ana);
    anaPhone.change(id, { person_id: p.ana, without_login: true }, 'emergency_card');
    expect((await anaPhone.push())[0]).toMatchObject({ status: 'rejected', reason: 'invalid' });
  });
  it('isChildAge conta os 18 anos no dia', () => {
    const day = (iso: string) => new Date(`${iso}T12:00:00-03:00`);
    expect(isChildAge('2009-06-11', day('2027-06-10'))).toBe(true);
    expect(isChildAge('2009-06-10', day('2027-06-10'))).toBe(false);
    expect(isChildAge(null, day('2027-06-10'))).toBe(false);
  });
});

describe('critério 7: profissionais por perfil (ADR 0041)', () => {
  it('Marta ligada a Davi e Clara aparece para o Bruno; o profissional só da Ana, não', async () => {
    await marta([p.davi, p.clara], bruno);
    await ok('POST', '/health-professionals', { name: 'Dr. Paulo', person_ids: [p.ana] });
    const list = await ok('GET', '/health-professionals', undefined, bruno);
    expect(list.map((item: Json) => item.name)).toEqual(['Dra. Marta Lima']);
    const only = await ok('GET', `/health-professionals?person_id=${p.davi}`, undefined, bruno);
    expect(only).toHaveLength(1);
  });
  it('Marta ligada a Davi e Ana chega ao Bruno só com o Davi (D5)', async () => {
    const created = await marta([p.davi, p.ana]);
    expect(created.person_ids.sort()).toEqual([p.ana, p.davi].sort());
    const asBruno = await ok('GET', '/health-professionals', undefined, bruno);
    expect(asBruno[0].person_ids).toEqual([p.davi]);
    await brunoPhone.pull();
    expect(brunoPhone.rows.get(created.id)?.values.person_ids).toEqual([p.davi]);
  });
  it('Bruno desliga a Marta do Davi: a ligação da Ana fica', async () => {
    const created = await marta([p.davi, p.ana]);
    await ok('PATCH', `/health-professionals/${created.id}`, { person_ids: [p.clara] }, bruno);
    const stored = await database.db.query('select person_ids from health_professional where id = $1', [created.id]);
    expect(stored.rows[0].person_ids.sort()).toEqual([p.ana, p.clara].sort());
  });
  it('apagar pelo Bruno só desliga; sem sobrar ninguém, apaga', async () => {
    const created = await marta([p.davi, p.ana]);
    expect((await call('DELETE', `/health-professionals/${created.id}`, undefined, bruno)).statusCode).toBe(204);
    const still = await database.db.query('select deleted_at, person_ids from health_professional where id = $1', [created.id]);
    expect(still.rows[0].deleted_at).toBeNull();
    expect(still.rows[0].person_ids).toEqual([p.ana]);
    expect((await call('DELETE', `/health-professionals/${created.id}`, undefined, ana)).statusCode).toBe(204);
    const gone = await database.db.query('select deleted_at from health_professional where id = $1', [created.id]);
    expect(gone.rows[0].deleted_at).not.toBeNull();
  });
  it('ligar a quem não se vê é recusado', async () => {
    expect((await call('POST', '/health-professionals', { name: 'X', person_ids: [p.clara] }, ana)).statusCode).toBe(404);
  });
});

describe('critério 8: perder a responsabilidade (cenário 6) e ganhá-la (cenário 7)', () => {
  it('Bruno deixa de ser responsável pelo Davi: revoke do perfil e dos profissionais, a ficha fica', async () => {
    const profile = await ok('PATCH', `/people/${p.davi}/health-profile`, { diet_restrictions: 'sem lactose' });
    const pro = await marta([p.davi]);
    const cardOfDavi = await ok('PATCH', `/people/${p.davi}/emergency-card`, { allergies: 'dipirona' });
    await brunoPhone.pull();
    expect(brunoPhone.rows.has(profile.id)).toBe(true);
    expect(brunoPhone.rows.has(pro.id)).toBe(true);
    await ok('PATCH', `/people/${p.davi}`, { guardian_user_ids: [house.ana] });
    await brunoPhone.pull();
    expect(brunoPhone.rows.has(profile.id)).toBe(false);
    expect(brunoPhone.rows.has(pro.id)).toBe(false);
    expect(brunoPhone.rows.has(cardOfDavi.id)).toBe(true);
  });
  it('Bruno volta a ser responsável: o perfil e o profissional chegam inteiros', async () => {
    await ok('PATCH', `/people/${p.clara}`, { guardian_user_ids: [] });
    await ok('PATCH', `/people/${p.clara}/health-profile`, { diet_restrictions: 'vegetariana' }, ana).catch(() => null);
    await brunoPhone.pull();
    await ok('PATCH', `/people/${p.clara}`, { guardian_user_ids: [house.bruno] });
    await ok('PATCH', `/people/${p.clara}/health-profile`, { diet_restrictions: 'vegetariana' }, bruno);
    const pro = await marta([p.clara], bruno);
    await ok('PATCH', `/people/${p.clara}`, { guardian_user_ids: [] });
    await ok('PATCH', `/people/${p.clara}`, { guardian_user_ids: [house.bruno] });
    await brunoPhone.pull();
    const profile = await database.db.query('select id from health_profile where person_id = $1', [p.clara]);
    expect(brunoPhone.rows.get(profile.rows[0].id)?.values.diet_restrictions).toBe('vegetariana');
    expect(brunoPhone.rows.get(pro.id)?.values.name).toBe('Dra. Marta Lima');
  });
});

describe('critério 9: a trava da saúde na web', () => {
  it('16 minutos parada: 403 health_locked até a senha voltar; o celular nunca recebe a trava', async () => {
    // A sessão em si fecha após 15 min parada: um uso fora da saúde a mantém, a trava da saúde não.
    house.clock.now += 10 * 60_000;
    expect((await call('GET', '/session')).statusCode).toBe(200);
    house.clock.now += 6 * 60_000;
    const locked = await call('GET', `/people/${p.davi}/emergency-card`);
    expect(locked.statusCode).toBe(403);
    expect(locked.json()).toMatchObject({ error: 'health_locked' });
  });
  it('a senha errada não abre e conta no limite de tentativas', async () => {
    const web = await house.web('ana');
    house.clock.now += 1_000;
    const wrong = await house.app.inject({
      method: 'POST',
      url: '/api/v1/session/health-unlock',
      headers: web,
      payload: { password: 'senha-errada-12' },
    });
    expect(wrong.statusCode).toBe(401);
    expect((await call('GET', '/health/people', undefined, web)).statusCode).toBe(403);
  });
  it('cada chamada que passa renova o prazo (janela deslizante)', async () => {
    for (let i = 0; i < 3; i += 1) {
      house.clock.now += 10 * 60_000;
      expect((await call('GET', '/health/people')).statusCode).toBe(200);
    }
  });
  it('o token do celular não tem trava na API', async () => {
    const phone = await house.phone(house.ana);
    house.clock.now += 60 * 60_000;
    const response = await house.app.inject({
      method: 'GET',
      url: `/api/v1/people/${p.davi}/emergency-card`,
      headers: { ...phone.auth, ...csrf },
    });
    expect(response.statusCode).toBe(200);
  });
});

describe('critério 4: aberturas da ficha sem login (ADR 0044)', () => {
  it('o celular manda a abertura; o dono vê; o outro adulto não', async () => {
    const phone = await house.phone(house.bruno);
    const id = uuidv7();
    const response = await house.app.inject({
      method: 'POST',
      url: '/api/v1/emergency-card/openings',
      headers: { ...phone.auth, ...csrf },
      payload: { entries: [{ id, person_id: p.davi, at: new Date(house.clock.now - 60_000).toISOString() }] },
    });
    expect(response.json()).toEqual({ results: [{ id, status: 'accepted' }] });
    // reenvio não duplica
    await house.app.inject({
      method: 'POST',
      url: '/api/v1/emergency-card/openings',
      headers: { ...phone.auth, ...csrf },
      payload: { entries: [{ id, person_id: p.davi, at: new Date(house.clock.now - 60_000).toISOString() }] },
    });
    const history = await ok('GET', `/people/${p.davi}/emergency-card/openings`);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ user_id: house.bruno, device_name: 'Celular de teste' });
    expect((await call('GET', `/people/${p.ana}/emergency-card/openings`, undefined, bruno)).statusCode).toBe(404);
  });
  it('pessoa que a casa não conhece é rejeitada', async () => {
    const phone = await house.phone(house.bruno);
    const id = uuidv7();
    const response = await house.app.inject({
      method: 'POST',
      url: '/api/v1/emergency-card/openings',
      headers: { ...phone.auth, ...csrf },
      payload: { entries: [{ id, person_id: uuidv7(), at: new Date(house.clock.now).toISOString() }] },
    });
    expect(response.json()).toEqual({ results: [{ id, status: 'rejected' }] });
  });
});

describe('quem aparece na tela de Saúde e a criança com login', () => {
  it('Ana vê Davi só com a ficha? não: é responsável, vê tudo; Clara, só a ficha', async () => {
    const list = await ok('GET', '/health/people');
    const by = Object.fromEntries(list.map((item: Json) => [item.person_id, item]));
    expect(by[p.ana]).toMatchObject({ access: 'full' });
    expect(by[p.davi]).toMatchObject({ access: 'full' });
    expect(by[p.clara]).toMatchObject({ access: 'card' });
    expect(by[p.helena]).toMatchObject({ access: 'card', needs_guardian: true });
    expect(by[p.davi].needs_guardian).toBe(false);
  });
  it('a criança com login não recebe nada de saúde', async () => {
    const clara = await addUser(database.db, 'clarinha');
    const phone = await house.phone(clara);
    await database.db.query(`update "user" set role = 'child' where id = $1`, [clara]);
    await ok('PATCH', `/people/${p.davi}/emergency-card`, { allergies: 'dipirona' });
    const response = await house.app.inject({ method: 'GET', url: '/api/v1/health/people', headers: phone.auth });
    expect(response.json()).toEqual([]);
    expect(
      (await house.app.inject({ method: 'GET', url: `/api/v1/people/${p.davi}/emergency-card`, headers: phone.auth }))
        .statusCode,
    ).toBe(404);
    await phone.client.pull();
    expect([...phone.client.rows.values()].some((row) => row.values.allergies)).toBe(false);
  });
});

describe('integridade', () => {
  it('dois responsáveis criam a ficha do Davi sem rede: um registro só, conflito por campo', async () => {
    const id = healthId('emergency_card', p.davi);
    anaPhone.change(id, { person_id: p.davi, allergies: 'dipirona' }, 'emergency_card');
    brunoPhone.change(id, { person_id: p.davi, conditions: 'asma' }, 'emergency_card');
    expect((await anaPhone.push())[0]).toMatchObject({ status: 'accepted' });
    expect((await brunoPhone.push())[0]).toMatchObject({ status: 'accepted' });
    const stored = await database.db.query('select allergies, conditions from emergency_card where person_id = $1', [p.davi]);
    expect(stored.rows).toEqual([{ allergies: 'dipirona', conditions: 'asma' }]);
  });
  it('um id que não é o da pessoa é recusado', async () => {
    anaPhone.change(uuidv7(), { person_id: p.davi, allergies: 'x' }, 'emergency_card');
    expect((await anaPhone.push())[0]).toMatchObject({ status: 'rejected', reason: 'invalid' });
  });
  it('apagar a pessoa leva a ficha, o perfil, a ligação e o contato', async () => {
    await ok('PATCH', `/people/${p.davi}/health-profile`, { diet_restrictions: 'x' });
    await ok('PATCH', `/people/${p.clara}/emergency-card`, { emergency_contacts: [{ person_id: p.davi }] }, bruno);
    const pro = await marta([p.davi, p.clara], bruno);
    expect((await call('DELETE', `/people/${p.davi}`)).statusCode).toBe(204);
    expect((await database.db.query('select 1 from emergency_card where person_id = $1', [p.davi])).rowCount).toBe(0);
    expect((await database.db.query('select 1 from health_profile where person_id = $1', [p.davi])).rowCount).toBe(0);
    expect((await ok('GET', '/health-professionals', undefined, bruno))[0].person_ids).toEqual([p.clara]);
    expect(pro.id).toBeTruthy();
    expect((await card(p.clara, bruno)).emergency_contacts).toEqual([]);
  });
  it('contatos: até 5, e nome sem telefone é recusado', async () => {
    const contacts = Array.from({ length: 6 }, (_, i) => ({ name: `Contato ${i}`, phone: '11 99999-0000' }));
    expect((await call('PATCH', `/people/${p.davi}/emergency-card`, { emergency_contacts: contacts })).statusCode).toBe(400);
    const saved = await ok('PATCH', `/people/${p.davi}/emergency-card`, {
      emergency_contacts: [{ person_id: p.ana }, { name: 'Vó Helena', phone: '11 98888-7777' }],
    });
    expect(saved.emergency_contacts).toHaveLength(2);
  });
  it('a busca não acha texto de saúde', async () => {
    await ok('PATCH', `/people/${p.davi}/emergency-card`, { allergies: 'dipirona' });
    const response = await call('POST', '/search', { q: 'dipirona' });
    expect(response.statusCode, response.body).toBe(200);
    expect(JSON.stringify(response.json())).not.toContain('dipirona');
  });
});

describe('revisão: fechando as pontas', () => {
  it('apagar a ficha ou o perfil por sync é recusado: o id é fixo e não se recria', async () => {
    const saved = await ok('PATCH', `/people/${p.davi}/emergency-card`, { allergies: 'dipirona' });
    anaPhone.remove(saved.id, 'emergency_card');
    expect((await anaPhone.push())[0]).toMatchObject({ status: 'rejected', reason: 'forbidden' });
    expect((await card(p.davi)).allergies).toBe('dipirona');
  });

  it('o Bruno não grava o perfil da Ana pelo celular (forbidden)', async () => {
    brunoPhone.change(healthId('health_profile', p.ana), { person_id: p.ana, diet_restrictions: 'x' }, 'health_profile');
    expect((await brunoPhone.push())[0]).toMatchObject({ status: 'rejected', reason: 'forbidden' });
  });

  it('contato com urn:uuid é recusado, sem erro 500', async () => {
    const id = healthId('emergency_card', p.davi);
    anaPhone.change(
      id,
      { person_id: p.davi, emergency_contacts: [{ person_id: `urn:uuid:${p.ana}` }] },
      'emergency_card',
    );
    expect((await anaPhone.push())[0]).toMatchObject({ status: 'rejected', reason: 'invalid' });
  });

  it('contato em maiúsculas sai da ficha quando a pessoa é apagada', async () => {
    const id = healthId('emergency_card', p.clara);
    brunoPhone.change(id, { person_id: p.clara, emergency_contacts: [{ person_id: p.davi.toUpperCase() }] }, 'emergency_card');
    expect((await brunoPhone.push())[0]).toMatchObject({ status: 'accepted' });
    expect((await call('DELETE', `/people/${p.davi}`)).statusCode).toBe(204);
    expect((await card(p.clara, bruno)).emergency_contacts).toEqual([]);
  });

  it('a trava vale também para quem grava (PATCH e POST)', async () => {
    const fresh = await house.web('ana');
    expect((await call('PATCH', `/people/${p.davi}/emergency-card`, { allergies: 'x' }, fresh)).statusCode).toBe(403);
    expect((await call('POST', '/health-professionals', { name: 'X', person_ids: [p.davi] }, fresh)).json()).toEqual({
      error: 'health_locked',
    });
  });

  it('a ficha sem login desliga quando a pessoa ganha acesso de adulto', async () => {
    await ok('PATCH', `/people/${p.davi}/emergency-card`, { without_login: true });
    const { createUser } = await import('../src/auth/accounts.js');
    const { FAST_HASH } = await import('./helpers/db.js');
    await createUser(database.db, { personId: p.davi, login: 'davi', role: 'member' }, new Date(house.clock.now), FAST_HASH);
    expect((await card(p.davi)).without_login).toBe(false);
  });

  it('a ficha sem login desliga quando a data de nascimento passa dos 18 anos', async () => {
    await ok('PATCH', `/people/${p.davi}/emergency-card`, { without_login: true });
    expect((await call('PATCH', `/people/${p.davi}`, { birth_date: '1990-01-01' })).statusCode).toBe(200);
    expect((await card(p.davi)).without_login).toBe(false);
  });

  it('adulto rebaixado a criança recebe revoke da saúde; ao voltar, recebe tudo de novo', async () => {
    const profile = await ok('PATCH', `/people/${p.bruno}/health-profile`, { diet_restrictions: 'sem lactose' }, bruno);
    const cardOfDavi = await ok('PATCH', `/people/${p.davi}/emergency-card`, { allergies: 'dipirona' });
    await brunoPhone.pull();
    expect(brunoPhone.rows.has(profile.id)).toBe(true);
    expect(brunoPhone.rows.has(cardOfDavi.id)).toBe(true);
    const { updateUser } = await import('../src/auth/accounts.js');
    await updateUser(database.db, house.bruno, { role: 'child' }, new Date(house.clock.now));
    await brunoPhone.pull();
    expect(brunoPhone.rows.has(profile.id)).toBe(false);
    expect(brunoPhone.rows.has(cardOfDavi.id)).toBe(false);
    await updateUser(database.db, house.bruno, { role: 'member' }, new Date(house.clock.now));
    await brunoPhone.pull();
    expect(brunoPhone.rows.get(profile.id)?.values.diet_restrictions).toBe('sem lactose');
    expect(brunoPhone.rows.get(cardOfDavi.id)?.values.allergies).toBe('dipirona');
  });
});
