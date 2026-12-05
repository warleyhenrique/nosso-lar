// Protocolo do sync, linha "Pessoas" da matriz e rotas da web.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAdmin } from '../src/auth/accounts.js';
import { migrate } from '../src/db/migrate.js';
import { transaction } from '../src/db/pool.js';
import { uuidv7 } from '../src/db/uuid.js';
import { applyPersonChange } from '../src/sync/apply.js';
import { createTestDb, FAST_HASH } from './helpers/db.js';
import { addPerson, addUser } from './helpers/family.js';
import { csrf, openHouse } from './helpers/house.js';

const HELENA = {
  name: 'Helena Prado',
  nickname: 'Vó Helena',
  birth_date: '1959-01-30',
  kinship: 'avó materna',
  phone: '11 92222-2222',
  lives_here: false,
  color: 'person.5',
  notes: 'mora longe',
};

let database: Awaited<ReturnType<typeof createTestDb>>;
let house: Awaited<ReturnType<typeof openHouse>>;

beforeAll(async () => {
  database = await createTestDb();
  await migrate(database.db);
});
afterAll(() => database.drop());
beforeEach(async () => {
  house = await openHouse(database.db);
});
afterEach(() => house.app.close());

const post = (headers: Record<string, string>, payload: object) =>
  house.app.inject({ method: 'POST', url: '/api/v1/people', headers, payload });
const patch = (headers: Record<string, string>, id: string, payload: object) =>
  house.app.inject({ method: 'PATCH', url: `/api/v1/people/${id}`, headers, payload });
const remove = (entityId: string) => ({
  change_id: uuidv7(),
  entity: 'person' as const,
  entity_id: entityId,
  op: 'delete' as const,
  fields: {},
  base_versions: {},
});
const child = async () => house.phone(await addUser(database.db, 'clara', { role: 'child' }));

describe('matriz: pessoas', () => {
  it.each(['ana', 'bruno'])('%s vê, cria e edita pela web e pelo sync, com todos os campos', async (login) => {
    const web = await house.web(login);
    const created = await post(web, HELENA);
    expect(created.statusCode).toBe(201);
    const { id } = created.json();
    expect((await patch(web, id, { phone: null, kinship: 'avó' })).json()).toMatchObject({ kinship: 'avó' });
    expect((await house.people(web)).find((p) => p.id === id)).not.toHaveProperty('phone');

    const { client } = await house.phone(login === 'ana' ? house.ana : house.bruno);
    await client.sync();
    client.change(id, { phone: HELENA.phone });
    expect((await client.sync())[0]!.status).toBe('accepted');
    expect(client.person(id)).toEqual({ ...HELENA, kinship: 'avó' });
  });

  it('só o admin apaga: o membro recebe forbidden', async () => {
    const id = await addPerson(database.db, HELENA);
    const member = (await house.phone(house.bruno)).client;
    expect((await member.send([remove(id)])).json().results[0]).toMatchObject({ reason: 'forbidden' });

    const admin = (await house.phone(house.ana)).client;
    await member.sync();
    expect((await admin.send([remove(id)])).json().results[0].status).toBe('accepted');
    await member.sync();
    expect(member.person(id)).toBeUndefined();
  });

  it('apagar limpa o conteúdo, e a edição que chega depois é rejeitada com deleted', async () => {
    const id = await addPerson(database.db, HELENA);
    const admin = (await house.phone(house.ana)).client;
    await admin.send([remove(id)]);

    const { rows } = await database.db.query('select * from person where id = $1', [id]);
    expect(rows[0]).toMatchObject({ name: '', nickname: null, phone: null, notes: null, birth_date: null });
    expect(rows[0].deleted_by).toBe(house.ana);
    admin.change(id, { nickname: 'Lena' });
    expect((await admin.push())[0]).toMatchObject({ status: 'rejected', reason: 'deleted' });
    const web = await house.web('ana');
    expect((await patch(web, id, { nickname: 'Lena' })).statusCode).toBe(409);
    expect((await house.people(web)).map((p) => p.id)).not.toContain(id);

    const other = (await house.phone(house.bruno)).client;
    const entries = (await other.page()).changes.filter((c) => c.entity_id === id);
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) expect(entry).toMatchObject({ op: 'delete', fields: {}, versions: {} });
  });

  it('não apaga a pessoa de um usuário ativo', async () => {
    const admin = (await house.phone(house.ana)).client;
    const { rows } = await database.db.query('select person_id from "user" where id = $1', [house.bruno]);
    const response = await admin.send([remove(rows[0].person_id)]);
    expect(response.json().results[0]).toMatchObject({ reason: 'invalid' });
  });

  it('criança vê só nome, apelido, nascimento e cor, pela rota e pelo sync', async () => {
    const id = await addPerson(database.db, HELENA);
    const phone = await child();
    const { name, nickname, birth_date, color } = HELENA;
    const visible = { name, nickname, birth_date, color };

    expect((await house.people(phone.auth)).find((p) => p.id === id)).toEqual({ id, ...visible });
    await phone.client.sync();
    expect(phone.client.person(id)).toEqual(visible);
  });

  it('criança não cria nem edita, e o cursor avança mesmo quando nada é visível', async () => {
    const id = await addPerson(database.db, HELENA);
    const phone = await child();
    await phone.client.sync();
    phone.client.change(id, { nickname: 'Lena' });
    expect((await phone.client.push())[0]).toMatchObject({ reason: 'forbidden' });
    phone.client.create({ name: 'Davi Souza' });
    expect((await phone.client.push())[0]).toMatchObject({ reason: 'forbidden' });
    expect((await phone.client.send([remove(id)])).json().results[0]).toMatchObject({ reason: 'forbidden' });

    await patch(await house.web('ana'), id, { phone: '11 93333-3333' });
    const before = phone.client.cursor;
    const page = await phone.client.page();
    expect(page.changes).toEqual([]);
    expect(page.next_cursor).toBeGreaterThan(before);
  });

  it('o sync é só de celular pareado, e a escrita da web exige o cabeçalho contra CSRF', async () => {
    const web = await house.web('ana');
    const push = await house.app.inject({
      method: 'POST',
      url: '/api/v1/sync/push',
      headers: web,
      payload: { changes: [] },
    });
    const pull = await house.app.inject({ method: 'GET', url: '/api/v1/sync/changes?after=0', headers: web });
    expect([push.statusCode, pull.statusCode]).toEqual([401, 401]);

    expect((await post({ cookie: web.cookie }, HELENA)).json()).toEqual({ error: 'csrf' });
    expect((await post(csrf, HELENA)).statusCode).toBe(401);
    const phone = await house.phone(house.ana);
    expect((await post({ ...csrf, ...phone.auth }, HELENA)).statusCode).toBe(401);
  });
});

describe('rotas da web', () => {
  it('recusam corpo fora do contrato e id desconhecido', async () => {
    const web = await house.web('ana');
    const bad = [
      {},
      { name: ' ' },
      { name: 'x'.repeat(121) },
      { ...HELENA, birth_date: '2027-02-30' },
      { ...HELENA, color: 'azul' },
      { ...HELENA, created_at: '2027-01-01T00:00:00Z' },
    ];
    for (const body of bad) expect((await post(web, body)).statusCode, JSON.stringify(body)).toBe(400);
    expect((await patch(web, uuidv7(), { nickname: 'x' })).statusCode).toBe(404);
    expect((await patch(web, 'nao-e-um-id', { nickname: 'x' })).statusCode).toBe(404);
    const id = await addPerson(database.db, HELENA);
    expect((await patch(web, id, {})).statusCode).toBe(400);
    expect((await patch(web, id, { name: null })).statusCode).toBe(400);
  });

  it('pessoa criada na web aparece no pull do celular', async () => {
    const { client } = await house.phone(house.bruno);
    await client.sync();
    const { id } = (await post(await house.web('ana'), HELENA)).json();
    await client.sync();
    expect(client.person(id)).toEqual(HELENA);
  });

  it('o log não guarda dados da pessoa', async () => {
    const { client } = await house.phone(house.ana);
    client.create(HELENA);
    await client.sync();
    expect(house.log.text).toContain('/api/v1/sync/push');
    for (const value of [HELENA.phone, HELENA.notes, HELENA.name]) expect(house.log.text).not.toContain(value);
  });
});

describe('protocolo', () => {
  it('uma mudança ruim é rejeitada sozinha, e o resto do lote entra', async () => {
    const { client } = await house.phone(house.ana);
    client.create({ name: ' ' });
    client.create({ name: 'Davi Souza', created_by: house.ana });
    client.create({ nickname: 'sem nome' });
    client.create({ name: 'Davi\u0000Souza' });
    client.create({ name: 'Davi Souza', birth_date: '0000-01-01' });
    client.create({ name: 'Davi Souza' });

    const results = await client.push();

    const outcomes = results.map((r) => r.reason ?? r.status);
    expect(outcomes).toEqual([...Array(5).fill('invalid'), 'accepted']);
  });

  it('lote com mais de 200 é too_large e nada entra', async () => {
    const { client } = await house.phone(house.ana);
    for (let i = 0; i < 201; i++) client.create({ name: `Pessoa ${i}` });
    const response = await client.send();
    expect(response.statusCode).toBe(413);
    expect(response.json()).toEqual({ error: 'too_large' });
    expect((await database.db.query('select 1 from person')).rowCount).toBe(2);
  });

  it('pagina sem pular nada, e recusa cursor ou limite inválidos', async () => {
    for (let i = 0; i < 5; i++) await addPerson(database.db, { name: `Pessoa ${i}` });
    const { client, auth } = await house.phone(house.ana);
    expect(await client.page(3)).toMatchObject({ next_cursor: 3, has_more: true });
    await client.pull(3);
    // 7 pessoas e os 2 usuários.
    expect(client.rows.size).toBe(9);
    expect(client.cursor).toBe(9);
    expect(await client.page()).toMatchObject({ changes: [], next_cursor: 9, has_more: false });

    for (const query of ['', 'after=-1', 'after=x', 'after=0&limit=0', 'after=0&limit=501']) {
      const url = `/api/v1/sync/changes?${query}`;
      const response = await house.app.inject({ method: 'GET', url, headers: auth });
      expect(response.statusCode, query).toBe(400);
    }
  });

  it('gravações ao mesmo tempo não deixam o pull pular uma mudança', async () => {
    const { client } = await house.phone(house.ana);
    await client.sync();
    const writer = { userId: null, role: 'admin', deviceId: null } as const;
    const writes = Array.from({ length: 20 }, (_, i) =>
      transaction(database.db, async (db) => {
        const fields = { name: `Pessoa ${i}` };
        await applyPersonChange(db, writer, { entityId: uuidv7(), op: 'upsert', fields }, new Date());
        // Quem pegou o número primeiro demora a confirmar.
        await db.query('select pg_sleep($1)', [i % 2 ? 0 : 0.02]);
      }),
    );
    const reads = (async () => {
      for (let i = 0; i < 20; i++) await client.pull();
    })();
    await Promise.all([...writes, reads]);
    await client.pull();
    expect(client.rows.size).toBe(24);
  });

  it('esquece o change_id depois de 30 dias', async () => {
    const { client } = await house.phone(house.ana);
    client.create(HELENA);
    await client.push();
    house.clock.now += 31 * 24 * 60 * 60_000;
    client.create({ name: 'Davi Souza' });
    await client.push();
    expect((await database.db.query('select 1 from applied_change')).rowCount).toBe(1);
  });

  it('o primeiro admin criado pelo CLI vem no pull', async () => {
    await database.db.query(`update "user" set role = 'member' where id = $1`, [house.ana]);
    await createAdmin(database.db, { login: 'helena', name: 'Helena Prado' }, FAST_HASH);
    const { client } = await house.phone(house.bruno);
    await client.sync();
    expect([...client.rows.values()].map((row) => row.values.name)).toContain('Helena Prado');
  });
});
