import { createHash } from 'node:crypto';
import { Writable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { resetPassword } from '../src/auth/accounts.js';
import { migrate } from '../src/db/migrate.js';
import { uuidv7 } from '../src/db/uuid.js';
import { createTestDb, FAST_HASH } from './helpers/db.js';
import { addUser, PASSWORD } from './helpers/family.js';

const MINUTE = 60_000;
const csrf = { 'x-requested-with': 'lar' };
const NOBODY = '019c0000-0000-7000-8000-00000000dead';

let database: Awaited<ReturnType<typeof createTestDb>>;
let app: FastifyInstance;
let clock: number;
let log: string;
let ana: string;
let bruno: string;

beforeAll(async () => {
  database = await createTestDb();
  await migrate(database.db);
});
afterAll(() => database.drop());

beforeEach(async () => {
  await database.db.query('truncate person, "user", web_session, login_throttle, device, device_token, change_log, applied_change cascade');
  clock = Date.parse('2027-06-10T09:00:00-03:00');
  log = '';
  const stream = new Writable({
    write(chunk, _encoding, done) {
      log += String(chunk);
      done();
    },
  });
  app = await buildApp({
    homeName: 'Casa Souza',
    db: database.db,
    hashParams: FAST_HASH,
    now: () => new Date(clock),
    logger: { stream },
  });
  ana = await addUser(database.db, 'ana');
  bruno = await addUser(database.db, 'bruno', { role: 'member' });
});
afterEach(() => app.close());

const pairCall = (userId: string, password = PASSWORD, name = 'Celular de teste') =>
  app.inject({
    method: 'POST',
    url: '/api/v1/devices',
    headers: csrf,
    payload: { user_id: userId, password, device_name: name, app_version: '0.4.0 (1)' },
  });
const pair = async (userId: string, name?: string) => {
  const response = await pairCall(userId, PASSWORD, name);
  expect(response.statusCode).toBe(201);
  const { device_id: id, token } = response.json();
  return { id: id as string, token: token as string, auth: { authorization: `Bearer ${token}` } };
};
const webLogin = async (login: string) => {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/session',
    headers: csrf,
    payload: { login, password: PASSWORD, remember: false },
  });
  const cookie = response.cookies[0]!;
  return { cookie: `${cookie.name}=${cookie.value}` };
};
type Headers = Record<string, string>;
const list = (headers: Headers) => app.inject({ method: 'GET', url: '/api/v1/devices', headers });
const current = (headers: Headers) => app.inject({ method: 'GET', url: '/api/v1/devices/current', headers });
const revoke = (id: string, headers: Headers) =>
  app.inject({ method: 'DELETE', url: `/api/v1/devices/${id}`, headers: { ...csrf, ...headers } });
const names = async (headers: Headers) => (await list(headers)).json().map((d: { name: string }) => d.name);

describe('parear', () => {
  it('devolve um token que funciona, e o banco guarda só o hash', async () => {
    const response = await pairCall(ana, PASSWORD, 'Celular da Ana');
    expect(response.statusCode).toBe(201);
    const { token, device_id: id, me } = response.json();
    expect(me).toMatchObject({ user_id: ana, login: 'ana', role: 'admin' });

    const { rows } = await database.db.query('select token_hash from device_token');
    expect(rows[0].token_hash).toEqual(createHash('sha256').update(token).digest());

    const mine = await current({ authorization: `Bearer ${token}` });
    expect(mine.statusCode).toBe(200);
    expect(mine.json().device).toMatchObject({ id, name: 'Celular da Ana', current: true, app_version: '0.4.0 (1)' });
  });

  it('o log não guarda senha nem token', async () => {
    const phone = await pair(ana);
    await current(phone.auth);
    expect(log).toContain('/api/v1/devices/current');
    expect(log).not.toContain(PASSWORD);
    expect(log).not.toContain(phone.token);
  });

  it('responde igual para senha errada, id desconhecido e usuário desativado', async () => {
    const clara = await addUser(database.db, 'clara', { role: 'child', active: false });
    for (const response of [await pairCall(ana, 'errada-errada'), await pairCall(NOBODY), await pairCall(clara)]) {
      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({ error: 'invalid_credentials' });
    }
  });

  it.each([['o usuário', () => ana], ['quem não existe', () => NOBODY]])(
    'depois de 5 erros, faz %s esperar',
    async (_label, id) => {
      for (let i = 0; i < 5; i++) expect((await pairCall(id(), 'errada-errada')).statusCode).toBe(401);
      const blocked = await pairCall(id());
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json()).toEqual({ error: 'too_many_attempts', retry_after_seconds: 60 });
    },
  );

  it('divide o contador com o login da web', async () => {
    for (let i = 0; i < 5; i++) await pairCall(ana, 'errada-errada');
    const web = await app.inject({
      method: 'POST',
      url: '/api/v1/session',
      headers: csrf,
      payload: { login: 'ana', password: PASSWORD, remember: false },
    });
    expect(web.statusCode).toBe(429);
  });

  it('com a senha temporária, manda trocar no site', async () => {
    await database.db.query('update "user" set must_change_password = true where id = $1', [ana]);
    const response = await pairCall(ana);
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ error: 'password_change_required' });
    expect((await database.db.query('select 1 from device')).rowCount).toBe(0);
  });

  it('recusa corpo fora do contrato e chamada sem o cabeçalho contra CSRF', async () => {
    expect((await pairCall('nao-e-um-id')).statusCode).toBe(400);
    expect((await pairCall(ana, PASSWORD, ' ')).statusCode).toBe(400);
    const noHeader = await app.inject({ method: 'POST', url: '/api/v1/devices', payload: {} });
    expect(noHeader.statusCode).toBe(403);
  });
});

describe('matriz: celulares pareados de todos', () => {
  let phoneOfAna: Awaited<ReturnType<typeof pair>>;
  let phoneOfBruno: Awaited<ReturnType<typeof pair>>;

  beforeEach(async () => {
    phoneOfAna = await pair(ana, 'Celular da Ana');
    clock += MINUTE;
    phoneOfBruno = await pair(bruno, 'Celular do Bruno');
  });

  it('admin vê todos', async () => {
    expect(await names(await webLogin('ana'))).toEqual(['Celular da Ana', 'Celular do Bruno']);
  });

  it('admin desconecta o de outra pessoa, que passa a receber device_revoked', async () => {
    const web = await webLogin('ana');
    expect((await revoke(phoneOfBruno.id, web)).statusCode).toBe(204);
    expect((await revoke(phoneOfBruno.id, web)).statusCode).toBe(204);
    const after = await current(phoneOfBruno.auth);
    expect(after.statusCode).toBe(401);
    expect(after.json()).toEqual({ error: 'device_revoked' });
    expect(await names(web)).toEqual(['Celular da Ana']);
  });

  it('membro vê só os próprios, pela web e pelo app', async () => {
    expect(await names(await webLogin('bruno'))).toEqual(['Celular do Bruno']);
    expect(await names(phoneOfBruno.auth)).toEqual(['Celular do Bruno']);
  });

  it('membro não desconecta o de outra pessoa', async () => {
    const refused = await revoke(phoneOfAna.id, await webLogin('bruno'));
    expect(refused.statusCode).toBe(404);
    expect(refused.json()).toEqual({ error: 'not_found' });
    expect((await current(phoneOfAna.auth)).statusCode).toBe(200);
  });

  it('membro desconecta o próprio ("Sair deste celular")', async () => {
    expect((await revoke(phoneOfBruno.id, phoneOfBruno.auth)).statusCode).toBe(204);
    expect((await current(phoneOfBruno.auth)).json()).toEqual({ error: 'device_revoked' });
  });

  it('criança vê e desconecta só o próprio', async () => {
    const clara = await addUser(database.db, 'clara', { role: 'child' });
    const phoneOfClara = await pair(clara, 'Celular da Clara');
    expect(await names(phoneOfClara.auth)).toEqual(['Celular da Clara']);
    expect((await revoke(phoneOfAna.id, phoneOfClara.auth)).statusCode).toBe(404);
    expect((await revoke(phoneOfClara.id, phoneOfClara.auth)).statusCode).toBe(204);
  });

  it('id que não existe ou malformado é 404', async () => {
    const web = await webLogin('ana');
    for (const id of [uuidv7(), 'nao-e-um-id']) {
      const response = await revoke(id, web);
      expect(response.statusCode, id).toBe(404);
      expect(response.json()).toEqual({ error: 'not_found' });
    }
  });
});

describe('token do celular', () => {
  it('desconhecido é unauthenticated; sem nada também', async () => {
    for (const headers of [{ authorization: 'Bearer inventado' }, { authorization: 'Basic x' }, {}]) {
      const response = await current(headers as Headers);
      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({ error: 'unauthenticated' });
    }
    expect((await current(await webLogin('ana'))).statusCode).toBe(401);
  });

  it('com o cabeçalho Authorization, o cookie é ignorado', async () => {
    const web = await webLogin('ana');
    expect((await list({ ...web, authorization: 'Bearer inventado' })).statusCode).toBe(401);
  });

  it('usuário desativado ou pessoa apagada recebe device_revoked', async () => {
    const phone = await pair(bruno);
    await database.db.query('update "user" set active = false where id = $1', [bruno]);
    expect((await current(phone.auth)).json()).toEqual({ error: 'device_revoked' });
    expect(await names(await webLogin('ana'))).toEqual([]);
    await database.db.query('update "user" set active = true where id = $1', [bruno]);
    await database.db.query('update person set deleted_at = now()');
    expect((await current(phone.auth)).json()).toEqual({ error: 'device_revoked' });
  });

  it('continua depois de reset-password', async () => {
    const phone = await pair(ana);
    await resetPassword(database.db, 'ana', FAST_HASH);
    expect((await current(phone.auth)).statusCode).toBe(200);
  });

  it('o último acesso anda no máximo uma vez por hora; a versão, quando muda', async () => {
    const phone = await pair(ana);
    const first = new Date(clock).toISOString();
    clock += 59 * MINUTE;
    expect((await current(phone.auth)).json().device.last_seen_at).toBe(first);
    clock += MINUTE;
    expect((await current(phone.auth)).json().device.last_seen_at).toBe(new Date(clock).toISOString());
    clock += MINUTE;
    const updated = await current({ ...phone.auth, 'x-lar-app-version': '0.4.0 (2)' });
    expect(updated.json().device).toMatchObject({ app_version: '0.4.0 (2)', last_seen_at: new Date(clock).toISOString() });
  });
});
