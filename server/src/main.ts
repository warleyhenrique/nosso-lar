import { buildApp } from './app.js';
import { migrate } from './db/migrate.js';
import { createDb } from './db/pool.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('Falta a variável DATABASE_URL.');

const db = createDb(url);
const applied = await migrate(db);
const app = await buildApp({ homeName: process.env.LAR_HOME_NAME ?? 'Nosso Lar', db, logger: true });
app.log.info({ applied }, 'migrações em dia');
await app.listen({
  host: process.env.HOST ?? '127.0.0.1',
  port: Number(process.env.PORT ?? 3000),
});
