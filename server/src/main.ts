import { buildApp } from './app.js';
import { migrate } from './db/migrate.js';
import { createDb } from './db/pool.js';
import { sweep } from './files/cleanup.js';
import { ntfySender } from './push/ntfy.js';
import { reconcileAllVaccinations, runMedicationHouse } from './sync/apply.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('Falta a variável DATABASE_URL.');

const filesDir = process.env.LAR_FILES_DIR;
if (!filesDir) throw new Error('Falta a variável LAR_FILES_DIR.');

const db = createDb(url);
const applied = await migrate(db);
const { LAR_PUSH_ORIGIN: origin, NTFY_URL: ntfy, NTFY_PUBLISH_TOKEN: token } = process.env;
const push = origin && ntfy && token ? { origin, send: ntfySender(ntfy, token) } : undefined;
const app = await buildApp({
  homeName: process.env.LAR_HOME_NAME ?? 'Nosso Lar',
  db,
  logger: true,
  filesDir,
  ...(process.env.LAR_STATUS_DIR && { statusDir: process.env.LAR_STATUS_DIR }),
  ...(push && { push }),
});
if (!push) app.log.warn('push desligado: faltam LAR_PUSH_ORIGIN, NTFY_URL ou NTFY_PUBLISH_TOKEN');
app.log.info({ applied }, 'migrações em dia');
// Ao subir e de hora em hora: tira o que foi enviado e nunca usado.
const clean = () =>
  sweep(db, app.files, new Date()).catch((error: NodeJS.ErrnoException) =>
    app.log.warn({ code: error.code }, 'limpeza de arquivos falhou'),
  );
await clean();
setInterval(clean, 60 * 60_000).unref();
// Ao subir e uma vez por dia: as doses de vacina esperadas, o evento e o aviso (ADR 0042).
const vaccines = () =>
  reconcileAllVaccinations(db, new Date())
    .then((changed) => void (changed && app.notifier?.changed(null, 'all')))
    .catch((error: NodeJS.ErrnoException) => app.log.warn({ code: error.code }, 'calendário de vacinas falhou'));
await vaccines();
setInterval(vaccines, 24 * 60 * 60_000).unref();
// Ao subir e a cada 5 minutos: doses esquecidas, avisados e os remédios em uso da ficha.
const medications = () =>
  runMedicationHouse(db, new Date())
    .then((audience) => void (audience && app.notifier?.changed(null, audience)))
    .catch((error: NodeJS.ErrnoException) => app.log.warn({ code: error.code }, 'trabalho dos remédios falhou'));
await medications();
setInterval(medications, 5 * 60_000).unref();
await app.listen({
  host: process.env.HOST ?? '127.0.0.1',
  port: Number(process.env.PORT ?? 3000),
});
