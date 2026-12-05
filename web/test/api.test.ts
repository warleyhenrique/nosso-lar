import { describe, expect, it } from 'vitest';
import { getHello } from '../src/api';
import type { Hello } from '../src/api';

describe('getHello', () => {
  it('chama /api/v1/hello e devolve a casa', async () => {
    const hello: Hello = {
      home_name: 'Casa Souza',
      users: [{ user_id: '019c0000-0000-7000-8000-000000000001', name: 'Ana', initial: 'A', color: 'person.1', role: 'admin' }],
    };
    let requested = '';

    const result = await getHello({
      baseUrl: 'http://casa.test/api/v1',
      fetch: async (request) => {
        requested = request.url;
        return Response.json(hello);
      },
    });

    expect(requested).toBe('http://casa.test/api/v1/hello');
    expect(result).toEqual(hello);
  });
});
