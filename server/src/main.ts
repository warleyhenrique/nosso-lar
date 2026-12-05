import { buildApp } from './app.js';
import { migrate } from './db/migrate.js';
import { createDb } from './db/pool.js';
import { ntfySender } from './push/ntfy.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('Falta a variável DATABASE_URL.');

const db = createDb(url);
const applied = await migrate(db);
const { LAR_PUSH_ORIGIN: origin, NTFY_URL: ntfy, NTFY_PUBLISH_TOKEN: token } = process.env;
const push = origin && ntfy && token ? { origin, send: ntfySender(ntfy, token) } : undefined;
const app = await buildApp({
  homeName: process.env.LAR_HOME_NAME ?? 'Nosso Lar',
  db,
  logger: true,
  ...(push && { push }),
});
if (!push) app.log.warn('push desligado: faltam LAR_PUSH_ORIGIN, NTFY_URL ou NTFY_PUBLISH_TOKEN');
app.log.info({ applied }, 'migrações em dia');
await app.listen({
  host: process.env.HOST ?? '127.0.0.1',
  port: Number(process.env.PORT ?? 3000),
});
