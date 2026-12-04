import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { createDb } from '../src/db/pool.js';

describe('web servida pela API', () => {
  const db = createDb('postgres://sem-uso@127.0.0.1:1/nada');
  let root: string;
  let app: FastifyInstance;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'lar-web-'));
    await writeFile(join(root, 'index.html'), '<title>Nosso Lar</title>');
    app = await buildApp({ homeName: 'x', db, webRoot: root });
  });
  afterAll(async () => {
    await app.close();
    await db.end();
    await rm(root, { recursive: true, force: true });
  });

  it.each(['/', '/qualquer/caminho'])('responde a página em %s, com os cabeçalhos', async (url) => {
    const response = await app.inject({ method: 'GET', url });
    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('Nosso Lar');
    expect(response.headers['content-security-policy']).toContain("default-src 'self'");
  });

  it('rota de API que não existe continua sendo 404', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/v1/nada' });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'not_found' });
  });
});
