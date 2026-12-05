import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { createTestDb } from './helpers/db.js';
import { addPerson, addUser } from './helpers/family.js';
import { openHouse } from './helpers/house.js';
import type { SyncClient } from './helpers/sync-client.js';

// Grupos, responsáveis, usuários (leitura) e apagar pessoa (docs/modulos/familia-e-pessoas.md).
let database: Awaited<ReturnType<typeof createTestDb>>;
let house: Awaited<ReturnType<typeof openHouse>>;
type Headers = Record<string, string>;
let ana: Headers;
let bruno: Headers;
let clara: string;
let davi: string;
let helena: string;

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
  ana = await house.web('ana');
  bruno = await house.web('bruno');
  clara = await addPerson(database.db, { name: 'Clara Souza', birth_date: '2017-07-21' });
  davi = await addPerson(database.db, { name: 'Davi Souza' });
  helena = await addPerson(database.db, { name: 'Helena Prado', lives_here: false });
});

const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, headers: Headers, payload?: object) =>
  house.app.inject({ method, url: `/api/v1${url}`, headers, ...(payload && { payload }) });

const createGroup = async (name: string, members: string[], headers = ana) => {
  const response = await call('POST', '/groups', headers, { name, member_person_ids: members });
  expect(response.statusCode).toBe(201);
  return (response.json() as { id: string }).id;
};

/** Mudança numa entidade que não é pessoa: o celular de teste cria como pessoa. */
const change = (client: SyncClient, entity: 'group' | 'user', id: string, fields: Record<string, unknown>) => {
  client.change(id, fields);
  client.pending.at(-1)!.entity = entity;
};

/** A criança não entra na web: é um celular pareado antes de o papel virar criança. */
const childPhone = async () => {
  const userId = await addUser(database.db, 'clarinha');
  const phone = await house.phone(userId);
  await database.db.query(`update "user" set role = 'child' where id = $1`, [userId]);
  return phone;
};

const personOf = async (userId: string) => {
  const { rows } = await database.db.query<{ person_id: string }>(
    'select person_id from "user" where id = $1',
    [userId],
  );
  return rows[0]!.person_id;
};

describe('grupos', () => {
  it.each(['ana', 'bruno'])('%s cria, edita e apaga', async (who) => {
    const headers = who === 'ana' ? ana : bruno;
    const id = await createGroup('filhos', [clara], headers);
    const patched = await call('PATCH', `/groups/${id}`, headers, { member_person_ids: [clara, davi] });
    expect(patched.json()).toMatchObject({ name: 'filhos', member_person_ids: [clara, davi] });
    expect((await call('DELETE', `/groups/${id}`, headers)).statusCode).toBe(204);
    expect((await call('GET', '/groups', headers)).json()).toEqual([]);
    expect((await call('PATCH', `/groups/${id}`, headers, { name: 'x' })).statusCode).toBe(409);
  });

  it('a criança vê, mas o que ela manda é recusado', async () => {
    const id = await createGroup('filhos', [clara]);
    const child = await childPhone();
    await child.client.pull();
    expect(child.client.rows.get(id)!.values.name).toBe('filhos');
    change(child.client, 'group', id, { name: 'outro' });
    expect((await child.client.push())[0]).toMatchObject({ status: 'rejected', reason: 'forbidden' });
  });

  it('recusa membro que não existe e grupo desconhecido', async () => {
    const nobody = '01890000-0000-7000-8000-000000000000';
    const response = await call('POST', '/groups', ana, { name: 'x', member_person_ids: [nobody] });
    expect(response.statusCode).toBe(400);
    expect((await call('PATCH', `/groups/${nobody}`, ana, { name: 'x' })).statusCode).toBe(404);
    expect((await call('DELETE', `/groups/${nobody}`, ana)).statusCode).toBe(404);
  });

  it('dois celulares sem rede mudam os membros: fica o último', async () => {
    const a = await house.phone(house.ana);
    const b = await house.phone(house.bruno);
    const id = await createGroup('filhos', []);
    await a.client.pull();
    await b.client.pull();
    change(a.client, 'group', id, { member_person_ids: [clara] });
    change(b.client, 'group', id, { member_person_ids: [davi] });
    await a.client.sync();
    await b.client.sync();
    await a.client.pull();
    expect(a.client.rows.get(id)!.values.member_person_ids).toEqual([davi]);
    expect(b.client.rows.get(id)!.values.member_person_ids).toEqual([davi]);
  });

  it('apagar vence editar', async () => {
    const id = await createGroup('filhos', []);
    const phone = await house.phone(house.bruno);
    await phone.client.pull();
    await call('DELETE', `/groups/${id}`, ana);
    change(phone.client, 'group', id, { name: 'crianças' });
    expect((await phone.client.push())[0]).toMatchObject({ status: 'rejected', reason: 'deleted' });
  });
});

describe('sync de grupo e pessoa', () => {
  it('critério 1: Ana cadastra o Tio Paulo offline e ele chega ao Bruno e à web', async () => {
    const a = await house.phone(house.ana);
    const b = await house.phone(house.bruno);
    const id = a.client.create({ name: 'Tio Paulo', lives_here: false });
    await a.client.sync();
    await b.client.pull();
    expect(b.client.rows.get(id)!.values).toMatchObject({ name: 'Tio Paulo', lives_here: false });
    expect(await house.people(bruno)).toContainEqual(expect.objectContaining({ id, lives_here: false }));
  });

  it('membro apagado em outro lugar sai da lista, e o resto da mudança vale', async () => {
    const phone = await house.phone(house.bruno);
    const id = await createGroup('filhos', []);
    await phone.client.pull();
    await call('DELETE', `/people/${helena}`, ana);
    change(phone.client, 'group', id, { name: 'crianças', member_person_ids: [helena, davi] });
    expect((await phone.client.sync())[0]).toMatchObject({ status: 'accepted' });
    expect(phone.client.rows.get(id)!.values).toMatchObject({ name: 'crianças', member_person_ids: [davi] });
  });

  it('um grupo não pode usar o id de uma pessoa', async () => {
    const phone = await house.phone(house.bruno);
    change(phone.client, 'group', davi, { name: 'x' });
    expect((await phone.client.push())[0]).toMatchObject({ status: 'rejected', reason: 'invalid' });
  });
});

describe('responsáveis', () => {
  it('critério 5 (dado): Ana tira Bruno e o celular dele recebe só Ana', async () => {
    await call('PATCH', `/people/${davi}`, ana, { guardian_user_ids: [house.ana, house.bruno] });
    const phone = await house.phone(house.bruno);
    await phone.client.pull();
    expect(phone.client.rows.get(davi)!.values.guardian_user_ids).toEqual([house.ana, house.bruno]);
    await call('PATCH', `/people/${davi}`, ana, { guardian_user_ids: [house.ana] });
    await phone.client.pull();
    expect(phone.client.rows.get(davi)!.values.guardian_user_ids).toEqual([house.ana]);
  });

  it('só o admin grava, na web e no sync', async () => {
    const web = await call('PATCH', `/people/${davi}`, bruno, { guardian_user_ids: [house.ana] });
    expect(web.statusCode).toBe(403);
    const phone = await house.phone(house.bruno);
    phone.client.change(davi, { guardian_user_ids: [house.ana] });
    expect((await phone.client.push())[0]).toMatchObject({ status: 'rejected', reason: 'forbidden' });
  });

  it('recusa usuário desativado e a própria pessoa', async () => {
    const inactive = await addUser(database.db, 'inativo', { role: 'member', active: false });
    const cases = [
      [davi, inactive],
      [await personOf(house.ana), house.ana],
      [davi, davi],
    ];
    for (const [person, guardian] of cases) {
      const response = await call('PATCH', `/people/${person}`, ana, { guardian_user_ids: [guardian] });
      expect(response.statusCode).toBe(400);
    }
  });

  it('a criança não recebe responsáveis', async () => {
    await call('PATCH', `/people/${davi}`, ana, { guardian_user_ids: [house.ana] });
    const child = await childPhone();
    await child.client.pull();
    expect(child.client.rows.get(davi)!.values).not.toHaveProperty('guardian_user_ids');
  });
});

describe('usuários: o que cada papel lê', () => {
  it('o admin vê login e papel; membro e criança, só pessoa e se está ativo', async () => {
    const seen = (await call('GET', '/users', ana)).json() as object[];
    expect(seen[0]).toMatchObject({ login: 'ana', role: 'admin', active: true });
    for (const user of (await call('GET', '/users', bruno)).json() as object[]) {
      expect(Object.keys(user).sort()).toEqual(['active', 'id', 'person_id']);
    }
    for (const phone of [await house.phone(house.bruno), await childPhone()]) {
      await phone.client.pull();
      // O campo escondido vem como `null`, para apagar o que o celular tivesse.
      const { values } = phone.client.rows.get(house.ana)!;
      expect(values).toMatchObject({ login: null, role: null, active: true });
    }
    const admin = await house.phone(house.ana);
    await admin.client.pull();
    expect(admin.client.rows.get(house.bruno)!.values).toMatchObject({ login: 'bruno', role: 'member' });
  });

  it.each(['ana', 'bruno'] as const)('usuário vindo do celular de %s é recusado', async (who) => {
    const phone = await house.phone(house[who]);
    change(phone.client, 'user', house.bruno, { role: 'admin' });
    expect((await phone.client.push())[0]).toMatchObject({ status: 'rejected', reason: 'forbidden' });
  });
});

describe('apagar pessoa', () => {
  it('critério 9: some o conteúdo, sai do grupo e o celular recebe', async () => {
    const group = await createGroup('avós', [helena, davi]);
    const phone = await house.phone(house.bruno);
    await phone.client.pull();
    expect((await call('DELETE', `/people/${helena}`, ana)).statusCode).toBe(204);
    await phone.client.pull();
    expect(phone.client.rows.has(helena)).toBe(false);
    expect(phone.client.rows.get(group)!.values.member_person_ids).toEqual([davi]);
    const { rows } = await database.db.query('select name from person where id = $1', [helena]);
    expect(rows[0]).toEqual({ name: '' });
    expect((await call('DELETE', `/people/${helena}`, ana)).statusCode).toBe(409);
  });

  it('com usuário ativo é recusado, e o membro não apaga ninguém', async () => {
    const response = await call('DELETE', `/people/${await personOf(house.bruno)}`, ana);
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: 'has_active_user' });
    expect((await call('DELETE', `/people/${helena}`, bruno)).statusCode).toBe(403);
  });
});
