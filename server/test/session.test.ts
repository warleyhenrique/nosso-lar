import { createHash } from 'node:crypto';
import { Writable } from 'node:stream';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { lockMinutes } from '../src/auth/throttle.js';
import { migrate } from '../src/db/migrate.js';
import { createTestDb, FAST_HASH } from './helpers/db.js';
import { addUser, PASSWORD } from './helpers/family.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const csrf = { 'x-requested-with': 'lar' };

let database: Awaited<ReturnType<typeof createTestDb>>;
let app: FastifyInstance;
let clock: number;
let log: string;

beforeAll(async () => {
  database = await createTestDb();
  await migrate(database.db);
});
afterAll(() => database.drop());

beforeEach(async () => {
  await database.db.query('truncate person, "user", web_session, login_throttle cascade');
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
  // Uma rota qualquer que exige sessão, para testar o que vale para todas.
  app.get('/api/v1/teste', { preHandler: app.requireSession() }, async () => ({ ok: true }));
});
afterEach(() => app.close());

const cookieOf = (response: LightMyRequestResponse) => {
  const found = response.cookies.find((cookie) => cookie.name === '__Host-lar_session')!;
  return `${found.name}=${found.value}`;
};
const login = (name = 'ana', password = PASSWORD, remember = false) =>
  app.inject({ method: 'POST', url: '/api/v1/session', headers: csrf, payload: { login: name, password, remember } });
const get = (url: string, cookie: string) => app.inject({ method: 'GET', url, headers: { cookie } });
const changePassword = (cookie: string, payload: object) =>
  app.inject({ method: 'POST', url: '/api/v1/me/password', headers: { ...csrf, cookie }, payload });

describe('entrar', () => {
  it('abre a sessão com cookie protegido e guarda só o hash', async () => {
    await addUser(database.db, 'ana');
    const response = await login(' Ana ');

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ login: 'ana', name: 'Ana', role: 'admin', must_change_password: false });
    const cookie = String(response.headers['set-cookie']);
    for (const part of ['__Host-lar_session=', 'HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) {
      expect(cookie).toContain(part);
    }
    expect(cookie).not.toContain('Max-Age');
    const token = response.cookies[0]!.value;
    const { rows } = await database.db.query('select token_hash from web_session');
    expect(rows[0].token_hash).toEqual(createHash('sha256').update(token).digest());
  });

  it('com "lembrar", o cookie vale 30 dias', async () => {
    await addUser(database.db, 'ana');
    expect(String((await login('ana', PASSWORD, true)).headers['set-cookie'])).toContain('Max-Age=2592000');
  });

  it('responde igual para login inexistente, senha errada e usuário desativado', async () => {
    await addUser(database.db, 'ana');
    await addUser(database.db, 'bruno', { role: 'member', active: false });
    for (const response of [await login('ninguem'), await login('ana', 'errada-errada'), await login('bruno')]) {
      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({ error: 'invalid_credentials' });
      expect(response.headers['set-cookie']).toBeUndefined();
    }
  });

  it('criança não entra na web', async () => {
    await addUser(database.db, 'clara', { role: 'child' });
    const response = await login('clara');
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ error: 'web_not_allowed' });
  });

  it('recusa corpo fora do contrato', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/session',
      headers: csrf,
      payload: { login: 'ana', password: PASSWORD, remember: 'sim' },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'invalid_request' });
  });

  it('refaz o hash quando os parâmetros mudaram', async () => {
    await addUser(database.db, 'ana');
    const other = await buildApp({ homeName: 'x', db: database.db, hashParams: { ...FAST_HASH, passes: 2 } });
    await other.inject({
      method: 'POST',
      url: '/api/v1/session',
      headers: csrf,
      payload: { login: 'ana', password: PASSWORD, remember: false },
    });
    await other.close();
    const { rows } = await database.db.query('select password_hash from "user"');
    expect(rows[0].password_hash).toContain('t=2');
  });
});

describe('espera por tentativas', () => {
  it('dobra a cada 5 erros, até 1 hora', () => {
    expect([4, 5, 10, 15, 20, 25, 30, 35, 40].map(lockMinutes)).toEqual([0, 1, 2, 4, 8, 16, 32, 60, 60]);
  });

  it.each(['ana', 'ninguem'])('depois de 5 erros com %s, recusa por 1 minuto sem conferir', async (name) => {
    await addUser(database.db, 'ana');
    for (let i = 0; i < 5; i++) expect((await login(name, 'errada-errada')).statusCode).toBe(401);

    const blocked = await login(name);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toEqual({ error: 'too_many_attempts', retry_after_seconds: 60 });
    expect(blocked.headers['retry-after']).toBe('60');

    clock += MINUTE + 1000;
    expect((await login(name)).statusCode).toBe(name === 'ana' ? 200 : 401);
  });

  it('pedidos ao mesmo tempo não passam do limite', async () => {
    await addUser(database.db, 'ana');
    const responses = await Promise.all(Array.from({ length: 12 }, () => login('ana', 'errada-errada')));
    expect(responses.filter((response) => response.statusCode === 401)).toHaveLength(5);
    expect(responses.filter((response) => response.statusCode === 429)).toHaveLength(7);
  });

  it('não guarda o texto digitado no campo login', async () => {
    await login('senha-no-campo-errado', 'errada-errada');
    const { rows } = await database.db.query('select login_hash from login_throttle');
    expect(rows[0].login_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('um acerto zera a contagem', async () => {
    await addUser(database.db, 'ana');
    for (let i = 0; i < 4; i++) await login('ana', 'errada-errada');
    expect((await login()).statusCode).toBe(200);
    for (let i = 0; i < 4; i++) await login('ana', 'errada-errada');
    expect((await login()).statusCode).toBe(200);
  });
});

describe('sessão', () => {
  beforeEach(async () => {
    await addUser(database.db, 'ana');
  });

  it('sobrevive a 14 minutos parada e fecha com 16', async () => {
    const cookie = cookieOf(await login());
    clock += 14 * MINUTE;
    expect((await get('/api/v1/session', cookie)).statusCode).toBe(200);
    clock += 14 * MINUTE; // o uso anterior renovou o prazo
    expect((await get('/api/v1/session', cookie)).statusCode).toBe(200);
    clock += 16 * MINUTE;
    const closed = await get('/api/v1/session', cookie);
    expect(closed.statusCode).toBe(401);
    expect(closed.json()).toEqual({ error: 'session_expired' });
    expect((await database.db.query('select 1 from web_session')).rowCount).toBe(0);
  });

  it('em uso, fecha mesmo assim 12 horas depois de aberta', async () => {
    const cookie = cookieOf(await login());
    for (let i = 0; i < 71; i++) {
      clock += 10 * MINUTE;
      expect((await get('/api/v1/session', cookie)).statusCode).toBe(200);
    }
    clock += 10 * MINUTE;
    expect((await get('/api/v1/session', cookie)).json()).toEqual({ error: 'session_expired' });
  });

  it('lembrada, não fecha por ficar parada, mas fecha em 30 dias', async () => {
    const cookie = cookieOf(await login('ana', PASSWORD, true));
    clock += 29 * DAY;
    expect((await get('/api/v1/session', cookie)).statusCode).toBe(200);
    clock += DAY;
    expect((await get('/api/v1/session', cookie)).statusCode).toBe(401);
  });

  it('sair apaga a sessão no servidor', async () => {
    const cookie = cookieOf(await login());
    const out = await app.inject({ method: 'DELETE', url: '/api/v1/session', headers: { ...csrf, cookie } });
    expect(out.statusCode).toBe(204);
    expect((await get('/api/v1/session', cookie)).statusCode).toBe(401);
  });

  it('usuário desativado perde a sessão', async () => {
    const cookie = cookieOf(await login());
    await database.db.query('update "user" set active = false');
    expect((await get('/api/v1/session', cookie)).statusCode).toBe(401);
  });

  it('sem cookie, ou com um inventado, responde 401', async () => {
    expect((await get('/api/v1/teste', '')).statusCode).toBe(401);
    expect((await get('/api/v1/teste', '__Host-lar_session=inventado')).statusCode).toBe(401);
  });
});

describe('senha temporária', () => {
  it('só deixa ver a sessão e trocar a senha; depois libera e derruba as outras', async () => {
    await addUser(database.db, 'ana', { mustChange: true });
    const cookie = cookieOf(await login());
    const other = cookieOf(await login());

    const blocked = await get('/api/v1/teste', cookie);
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json()).toEqual({ error: 'password_change_required' });
    expect((await get('/api/v1/session', cookie)).json().must_change_password).toBe(true);

    for (const [newPassword, error] of [
      ['curta-123', 'too_short'],
      ['1234567890', 'too_common'],
      [PASSWORD, 'same_as_current'],
    ]) {
      const refused = await changePassword(cookie, { new_password: newPassword });
      expect(refused.statusCode).toBe(400);
      expect(refused.json()).toEqual({ error });
    }

    expect((await changePassword(cookie, { new_password: 'telhado-azul-77' })).statusCode).toBe(204);
    expect((await get('/api/v1/teste', cookie)).statusCode).toBe(200);
    expect((await get('/api/v1/session', other)).statusCode).toBe(401);
    expect((await login()).statusCode).toBe(401);
    expect((await login('ana', 'telhado-azul-77')).statusCode).toBe(200);
  });

  it('fora da troca obrigatória, pede a senha atual', async () => {
    await addUser(database.db, 'ana');
    const cookie = cookieOf(await login());
    const without = await changePassword(cookie, { new_password: 'telhado-azul-77' });
    expect(without.statusCode).toBe(401);
    expect(without.json()).toEqual({ error: 'invalid_credentials' });
    const right = await changePassword(cookie, { current_password: PASSWORD, new_password: 'telhado-azul-77' });
    expect(right.statusCode).toBe(204);
  });
});

describe('proteções', () => {
  it('sem X-Requested-With, nada que muda dados passa', async () => {
    for (const [method, url] of [
      ['POST', '/api/v1/session'],
      ['DELETE', '/api/v1/session'],
      ['POST', '/api/v1/me/password'],
      ['POST', '/%61pi/v1/session'],
    ] as const) {
      const response = await app.inject({ method, url, payload: {} });
      expect(response.statusCode, `${method} ${url}`).toBe(403);
      expect(response.json()).toEqual({ error: 'csrf' });
    }
  });

  it('manda os cabeçalhos de segurança', async () => {
    const { headers } = await app.inject({ method: 'GET', url: '/api/v1/hello' });
    expect(headers['content-security-policy']).toContain("script-src 'self'");
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['referrer-policy']).toBe('no-referrer');
    expect(headers['cache-control']).toBe('no-store');
  });

  it('o log não guarda senha nem cookie', async () => {
    await addUser(database.db, 'ana');
    const response = await login();
    await get('/api/v1/session', cookieOf(response));
    expect(log).toContain('/api/v1/session');
    expect(log).not.toContain(PASSWORD);
    expect(log).not.toContain(response.cookies[0]!.value);
  });
});
