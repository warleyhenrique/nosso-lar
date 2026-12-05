import { Ajv } from 'ajv';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadContract, responseSchema } from '../src/contract.js';
import { migrate } from '../src/db/migrate.js';
import { createTestDb, FAST_HASH } from './helpers/db.js';
import { addUser } from './helpers/family.js';

describe('GET /api/v1/hello', () => {
  let database: Awaited<ReturnType<typeof createTestDb>>;

  beforeAll(async () => {
    database = await createTestDb();
    await migrate(database.db);
  });
  afterAll(() => database.drop());

  const hello = async () => {
    const app = await buildApp({ homeName: 'Casa Souza', db: database.db, hashParams: FAST_HASH });
    const response = await app.inject({ method: 'GET', url: '/api/v1/hello' });
    await app.close();
    return response;
  };

  it('responde o nome da casa e ninguém quando não há usuário', async () => {
    const response = await hello();
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ home_name: 'Casa Souza', users: [] });
  });

  it('um token inválido não muda a resposta', async () => {
    const app = await buildApp({ homeName: 'Casa Souza', db: database.db, hashParams: FAST_HASH });
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/hello',
      headers: { authorization: 'Bearer inventado' },
    });
    await app.close();
    expect(response.statusCode).toBe(200);
  });

  it('lista os usuários ativos, como o contrato diz', async () => {
    const ana = await addUser(database.db, 'ana');
    const bruno = await addUser(database.db, 'bruno', { role: 'member' });
    await addUser(database.db, 'clara', { role: 'child', active: false });
    const body = (await hello()).json();

    expect(body.users).toEqual([
      { user_id: ana, name: 'Ana', initial: 'A', color: 'person.1', role: 'admin' },
      { user_id: bruno, name: 'Bruno', initial: 'B', color: 'person.1', role: 'member' },
    ]);
    expect(JSON.stringify(body)).not.toContain('"login"');
    const schema = responseSchema(await loadContract(), '/hello', 'get');
    const validate = new Ajv({ strict: false }).compile(schema);
    expect(validate(body), JSON.stringify(validate.errors)).toBe(true);
  });
});
