import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { createTestDb } from './helpers/db.js';
import { addPerson, addUser, PASSWORD } from './helpers/family.js';
import { csrf, openHouse } from './helpers/house.js';

// Acesso: usuários, papéis, desativar e redefinir senha (docs/modulos/familia-e-pessoas.md).
let database: Awaited<ReturnType<typeof createTestDb>>;
let house: Awaited<ReturnType<typeof openHouse>>;
type Headers = Record<string, string>;
let ana: Headers;
let bruno: Headers;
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
  helena = await addPerson(database.db, { name: 'Helena Prado', lives_here: false });
});

const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, headers: Headers, payload?: object) =>
  house.app.inject({ method, url: `/api/v1${url}`, headers, ...(payload && { payload }) });

const give = (login = 'helena', role = 'member', headers = ana) =>
  call('POST', '/users', headers, { person_id: helena, login, role });

const login = (name: string, password: string) =>
  call('POST', '/session', csrf, { login: name, password, remember: false });

const userCopy = (phone: Awaited<ReturnType<typeof house.phone>>, id: string) => {
  const values = phone.client.rows.get(id)!.values;
  return { login: values.login ?? null, role: values.role ?? null, active: values.active };
};

describe('dar acesso', () => {
  it('critério 3: senha temporária que Helena precisa trocar', async () => {
    const response = await give(' Helena ');
    expect(response.statusCode).toBe(201);
    const { user, temporary_password: password } = response.json();
    expect(user).toMatchObject({ person_id: helena, login: 'helena', role: 'member', active: true });

    const entered = await login('helena', password);
    expect(entered.json()).toMatchObject({ must_change_password: true });
    const pairing = await call('POST', '/devices', csrf, {
      user_id: user.id,
      password,
      device_name: 'Celular da Helena',
      app_version: '0.8.0',
    });
    expect(pairing.json()).toEqual({ error: 'password_change_required' });
  });

  it('chega ao celular de outro sem login nem papel', async () => {
    const phone = await house.phone(house.bruno);
    const { user } = (await give()).json();
    await phone.client.pull();
    expect(userCopy(phone, user.id)).toEqual({ login: null, role: null, active: true });
  });

  it('recusa login repetido, segundo acesso, pessoa que não existe, login inválido e criança', async () => {
    expect((await give('Bruno')).json()).toEqual({ error: 'login_taken' });
    expect((await give('ab')).statusCode).toBe(400);
    expect((await give('helena', 'child')).statusCode).toBe(400);
    const nobody = { person_id: '01890000-0000-7000-8000-000000000000', login: 'zeca', role: 'member' };
    expect((await call('POST', '/users', ana, nobody)).statusCode).toBe(404);
    expect((await give()).statusCode).toBe(201);
    expect((await give('outra')).json()).toEqual({ error: 'already_has_access' });
  });

  it('quem mora fora tem acesso, mas não aparece em "Quem está usando?"', async () => {
    await give();
    const users = (await call('GET', '/hello', csrf)).json().users as { name: string }[];
    expect(users.map((user) => user.name)).toEqual(['Ana', 'Bruno']);
  });
});

describe('só o admin', () => {
  it('critério 2: membro não cria, não muda, não desativa nem redefine', async () => {
    expect((await give('helena', 'member', bruno)).statusCode).toBe(403);
    for (const id of [house.ana, '01890000-0000-7000-8000-000000000000']) {
      expect((await call('PATCH', `/users/${id}`, bruno, { role: 'member' })).statusCode).toBe(403);
      expect((await call('PATCH', `/users/${id}`, bruno, { active: false })).statusCode).toBe(403);
      expect((await call('POST', `/users/${id}/password`, bruno)).statusCode).toBe(403);
    }
  });

  it('a criança também não', async () => {
    const userId = await addUser(database.db, 'clara');
    const phone = await house.phone(userId);
    await database.db.query(`update "user" set role = 'child' where id = $1`, [userId]);
    const headers = { ...csrf, ...phone.auth };
    expect((await give('helena', 'member', headers)).statusCode).toBe(403);
    expect((await call('PATCH', `/users/${house.bruno}`, headers, { active: false })).statusCode).toBe(403);
    expect((await call('POST', `/users/${house.bruno}/password`, headers)).statusCode).toBe(403);
  });

  it('o celular do admin faz tudo', async () => {
    const phone = await house.phone(house.ana);
    const headers = { ...csrf, ...phone.auth };
    const { user } = (await give('helena', 'member', headers)).json();
    expect((await call('PATCH', `/users/${user.id}`, headers, { role: 'admin' })).statusCode).toBe(200);
    expect((await call('POST', `/users/${user.id}/password`, headers)).statusCode).toBe(200);
  });

  it('id que não existe é 404', async () => {
    for (const id of ['01890000-0000-7000-8000-000000000000', 'nada']) {
      expect((await call('PATCH', `/users/${id}`, ana, { active: false })).statusCode).toBe(404);
      expect((await call('POST', `/users/${id}/password`, ana)).statusCode).toBe(404);
    }
  });
});

describe('papel', () => {
  it('critério 4: a única admin não vira membro', async () => {
    const response = await call('PATCH', `/users/${house.ana}`, ana, { role: 'member' });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: 'last_admin' });
  });

  it('dois admins se rebaixando ao mesmo tempo: sobra um', async () => {
    await call('PATCH', `/users/${house.bruno}`, ana, { role: 'admin' });
    await Promise.all([
      call('PATCH', `/users/${house.ana}`, ana, { role: 'member' }),
      call('PATCH', `/users/${house.bruno}`, bruno, { role: 'member' }),
    ]);
    const { rows } = await database.db.query(`select 1 from "user" where role = 'admin' and active`);
    expect(rows).toHaveLength(1);
  });

  it('o celular de quem muda de papel acerta logins e papéis', async () => {
    const phone = await house.phone(house.bruno);
    await phone.client.pull();
    await call('PATCH', `/users/${house.bruno}`, ana, { role: 'admin' });
    await phone.client.pull();
    expect(userCopy(phone, house.ana)).toEqual({ login: 'ana', role: 'admin', active: true });
    await call('PATCH', `/users/${house.bruno}`, ana, { role: 'member' });
    await phone.client.pull();
    expect(userCopy(phone, house.ana)).toEqual({ login: null, role: null, active: true });
    expect(userCopy(phone, house.bruno)).toEqual({ login: null, role: null, active: true });
  });
});

describe('desativar e reativar', () => {
  it('derruba celular e sessão; reativar não ressuscita o token', async () => {
    const phone = await house.phone(house.bruno);
    expect((await call('PATCH', `/users/${house.bruno}`, ana, { active: false })).statusCode).toBe(200);
    const current = () => call('GET', '/devices/current', phone.auth);
    expect((await current()).json()).toEqual({ error: 'device_revoked' });
    expect((await call('GET', '/session', bruno)).statusCode).toBe(401);
    expect((await login('bruno', PASSWORD)).statusCode).toBe(401);

    await call('PATCH', `/users/${house.bruno}`, ana, { active: true });
    expect((await current()).json()).toEqual({ error: 'device_revoked' });
    expect((await call('GET', '/session', bruno)).statusCode).toBe(401);
    expect((await login('bruno', PASSWORD)).statusCode).toBe(200);
  });

  it('o admin não desativa o próprio acesso, nem com outro admin', async () => {
    await call('PATCH', `/users/${house.bruno}`, ana, { role: 'admin' });
    expect((await call('PATCH', `/users/${house.ana}`, ana, { active: false })).statusCode).toBe(403);
  });

  it('responsável desativado não trava a edição da lista, mas não entra de novo', async () => {
    const davi = await addPerson(database.db, { name: 'Davi Souza' });
    const set = (ids: string[]) => call('PATCH', `/people/${davi}`, ana, { guardian_user_ids: ids });
    await set([house.bruno]);
    await call('PATCH', `/users/${house.bruno}`, ana, { active: false });
    expect((await set([house.bruno, house.ana])).statusCode).toBe(200);
    expect((await set([house.ana])).statusCode).toBe(200);
    expect((await set([house.ana, house.bruno])).statusCode).toBe(400);
  });

  it('quem teve a pessoa apagada não volta', async () => {
    await call('PATCH', `/users/${house.bruno}`, ana, { active: false });
    const { rows } = await database.db.query('select person_id from "user" where id = $1', [house.bruno]);
    expect((await call('DELETE', `/people/${rows[0].person_id}`, ana)).statusCode).toBe(204);
    expect((await call('PATCH', `/users/${house.bruno}`, ana, { active: true })).statusCode).toBe(404);
  });
});

describe('redefinir senha', () => {
  it('encerra a sessão web, mantém o celular e obriga a trocar', async () => {
    const phone = await house.phone(house.bruno);
    const response = await call('POST', `/users/${house.bruno}/password`, ana);
    const { temporary_password: password } = response.json();
    expect((await call('GET', '/session', bruno)).statusCode).toBe(401);
    expect((await call('GET', '/devices/current', phone.auth)).statusCode).toBe(200);
    expect((await login('bruno', password)).json()).toMatchObject({ must_change_password: true });
  });

  it('a própria senha não se redefine por aqui', async () => {
    expect((await call('POST', `/users/${house.ana}/password`, ana)).statusCode).toBe(403);
  });
});
