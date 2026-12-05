import cookie from '@fastify/cookie';
import Fastify from 'fastify';
import type { FastifyInstance, FastifyServerOptions } from 'fastify';
import { actorGuard } from './auth/actor.js';
import { DEFAULT_HASH_PARAMS } from './auth/password.js';
import type { HashParams } from './auth/password.js';
import { authRoutes } from './auth/routes.js';
import { sessionGuard } from './auth/session.js';
import { loadContract, responseSchema } from './contract.js';
import type { Db } from './db/pool.js';
import { secure } from './http/security.js';
import { deviceRoutes } from './modules/devices/routes.js';
import { helloRoutes } from './modules/hello/routes.js';
import { peopleRoutes } from './modules/people/routes.js';
import { syncRoutes } from './sync/routes.js';
import { serveWeb, WEB_ROOT } from './web.js';

export interface AppOptions {
  homeName: string;
  db: Db;
  logger?: FastifyServerOptions['logger'];
  /** Relógio, trocado nos testes. */
  now?: () => Date;
  hashParams?: HashParams;
  webRoot?: string;
}

declare module 'fastify' {
  interface FastifyInstance {
    requireSession: ReturnType<typeof sessionGuard>;
    requireActor: ReturnType<typeof actorGuard>;
  }
}

export async function buildApp({
  homeName,
  db,
  logger = false,
  now = () => new Date(),
  hashParams = DEFAULT_HASH_PARAMS,
  webRoot = WEB_ROOT,
}: AppOptions): Promise<FastifyInstance> {
  const contract = await loadContract();
  const app = Fastify({
    logger,
    // Corpo fora do contrato é recusado, em vez de ajustado em silêncio.
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false } },
  });

  secure(app);
  await app.register(cookie);
  app.decorateRequest('session', null);
  app.decorate('requireSession', sessionGuard(db, now));
  app.decorateRequest('actor', null);
  app.decorate('requireActor', actorGuard(db, now));

  await app.register(helloRoutes, {
    prefix: '/api/v1',
    db,
    homeName,
    schema: responseSchema(contract, '/hello', 'get'),
  });
  await app.register(authRoutes, { prefix: '/api/v1', db, now, hashParams, contract });
  await app.register(deviceRoutes, { prefix: '/api/v1', db, now, hashParams, contract });
  await app.register(peopleRoutes, { prefix: '/api/v1', db, now, contract });
  await app.register(syncRoutes, { prefix: '/api/v1', db, now, contract });
  await serveWeb(app, webRoot);

  return app;
}
