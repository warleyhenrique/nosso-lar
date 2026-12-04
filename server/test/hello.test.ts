import { Ajv } from 'ajv';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadContract, responseSchema } from '../src/contract.js';

describe('GET /api/v1/hello', () => {
  it('responde o nome da casa e ninguém com usuário, como o contrato diz', async () => {
    const app = await buildApp({ homeName: 'Casa Souza' });
    const response = await app.inject({ method: 'GET', url: '/api/v1/hello' });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ home_name: 'Casa Souza', users: [] });

    const schema = responseSchema(await loadContract(), '/hello', 'get');
    const validate = new Ajv({ strict: false }).compile(schema);
    expect(validate(response.json()), JSON.stringify(validate.errors)).toBe(true);
  });
});
