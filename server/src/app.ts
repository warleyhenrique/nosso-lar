import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
import { fileRoutes } from './files/routes.js';
import { FileStore } from './files/store.js';
import { makeThumbnail } from './files/thumbs.js';
import type { Thumbnailer } from './files/thumbs.js';
import { secure } from './http/security.js';
import { appReleaseRoutes } from './modules/app-release/routes.js';
import { attachmentRoutes } from './modules/attachments/routes.js';
import { deviceRoutes } from './modules/devices/routes.js';
import { documentRoutes } from './modules/documents/routes.js';
import { groupRoutes } from './modules/groups/routes.js';
import { helloRoutes } from './modules/hello/routes.js';
import { listRoutes } from './modules/lists/routes.js';
import { peopleRoutes } from './modules/people/routes.js';
import { eventRoutes } from './modules/events/routes.js';
import { healthRoutes } from './modules/health/routes.js';
import { visitRoutes } from './modules/health/visits.js';
import { medicationRoutes } from './modules/health/medications.js';
import { searchRoutes } from './modules/search/routes.js';
import { reminderRoutes } from './modules/reminders/routes.js';
import { serverStatusRoutes } from './modules/server-status/routes.js';
import { taskRoutes } from './modules/tasks/routes.js';
import { userRoutes } from './modules/users/routes.js';
import { Notifier } from './push/notifier.js';
import type { PushOptions } from './push/notifier.js';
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
  /** Sem isto, a casa não aceita endereço de push nem avisa ninguém. */
  push?: PushOptions;
  /** A pasta de arquivos. Sem isto (nos testes), uma temporária que some ao fechar. */
  filesDir?: string;
  /** Quem desenha as miniaturas. Trocado nos testes. */
  thumbnail?: Thumbnailer;
  /** A pasta com a situação do backup (docs/08-operacao.md). */
  statusDir?: string;
  /** A menor versão do app que o sync aceita. Trocada nos testes. */
  minAppVersion?: number;
}

declare module 'fastify' {
  interface FastifyInstance {
    requireSession: ReturnType<typeof sessionGuard>;
    requireActor: ReturnType<typeof actorGuard>;
    notifier: Notifier | null;
    files: FileStore;
  }
}

export async function buildApp({
  homeName,
  db,
  logger = false,
  now = () => new Date(),
  hashParams = DEFAULT_HASH_PARAMS,
  webRoot = WEB_ROOT,
  push,
  filesDir,
  thumbnail = makeThumbnail,
  statusDir,
  minAppVersion,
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
  app.decorate('requireActor', actorGuard(db, now, minAppVersion));
  const notifier = push ? new Notifier(db, push, app.log) : null;
  app.decorate('notifier', notifier);
  app.addHook('onClose', async () => notifier?.close());
  const directory = filesDir ?? (await mkdtemp(join(tmpdir(), 'lar-files-')));
  const files = new FileStore(directory);
  await files.assertWritable();
  app.decorate('files', files);
  if (!filesDir) app.addHook('onClose', async () => rm(directory, { recursive: true, force: true }));

  await app.register(helloRoutes, {
    prefix: '/api/v1',
    db,
    homeName,
    schema: responseSchema(contract, '/hello', 'get'),
  });
  await app.register(authRoutes, { prefix: '/api/v1', db, now, hashParams, contract });
  await app.register(deviceRoutes, {
    prefix: '/api/v1',
    db,
    now,
    hashParams,
    contract,
    pushOrigin: push?.origin,
  });
  await app.register(peopleRoutes, { prefix: '/api/v1', db, now, contract });
  await app.register(groupRoutes, { prefix: '/api/v1', db, now, contract });
  await app.register(listRoutes, { prefix: '/api/v1', db, now, contract });
  await app.register(taskRoutes, { prefix: '/api/v1', db, now, contract });
  await app.register(eventRoutes, { prefix: '/api/v1', db, now, contract });
  await app.register(reminderRoutes, { prefix: '/api/v1', db, now, contract });
  await app.register(documentRoutes, { prefix: '/api/v1', db, now, contract });
  await app.register(attachmentRoutes, { prefix: '/api/v1', db, now, contract, thumbnail });
  await app.register(healthRoutes, { prefix: '/api/v1', db, now, contract });
  await app.register(visitRoutes, { prefix: '/api/v1', db, now, contract });
  await app.register(medicationRoutes, { prefix: '/api/v1', db, now, contract });
  await app.register(searchRoutes, { prefix: '/api/v1', db, now, contract });
  await app.register(userRoutes, { prefix: '/api/v1', db, now, hashParams, contract });
  await app.register(syncRoutes, { prefix: '/api/v1', db, now, contract });
  await app.register(serverStatusRoutes, { prefix: '/api/v1', now, contract, statusDir });
  await app.register(appReleaseRoutes, { prefix: '/api/v1', db, contract });
  await app.register(fileRoutes, { prefix: '/api/v1', db, now });
  await serveWeb(app, webRoot);

  return app;
}
