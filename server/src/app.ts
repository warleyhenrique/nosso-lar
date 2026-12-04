import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { loadContract, responseSchema } from './contract.js';
import { helloRoutes } from './modules/hello/routes.js';

export interface AppOptions {
  homeName: string;
  logger?: boolean;
}

export async function buildApp({ homeName, logger = false }: AppOptions): Promise<FastifyInstance> {
  const contract = await loadContract();
  const app = Fastify({ logger });

  await app.register(helloRoutes, {
    prefix: '/api/v1',
    homeName,
    schema: responseSchema(contract, '/hello', 'get'),
  });

  return app;
}
