import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';

// src/ e dist/ ficam na mesma profundidade, então o caminho vale para os dois.
export const WEB_ROOT = fileURLToPath(new URL('../../web/dist', import.meta.url));

/** Serve o build da web em `/` (docs/04-arquitetura.md). Sem build, só a API responde. */
export async function serveWeb(app: FastifyInstance, root: string): Promise<void> {
  const built = existsSync(root);
  if (built) await app.register(fastifyStatic, { root });
  app.setNotFoundHandler((request, reply) => {
    if (built && request.method === 'GET' && !request.url.startsWith('/api')) {
      return reply.sendFile('index.html');
    }
    return reply.code(404).send({ error: 'not_found' });
  });
}
