import { readFile } from 'node:fs/promises';
import { hashPassword } from '../../src/auth/password.js';
import { transaction } from '../../src/db/pool.js';
import type { Db } from '../../src/db/pool.js';
import { uuidv7 } from '../../src/db/uuid.js';
import { applyPersonChange, recordUser } from '../../src/sync/apply.js';
import type { PersonChange } from '../../src/sync/apply.js';
import { FAST_HASH } from './db.js';

export const PASSWORD = 'janela-verde-42';

/** Pessoa da família de exemplo, pelo mesmo caminho de gravação da API. */
export async function addPerson(db: Db, fields: PersonChange['fields'], id = uuidv7()): Promise<string> {
  const writer = { userId: null, role: 'admin', deviceId: null } as const;
  await transaction(db, (client) =>
    applyPersonChange(client, writer, { entityId: id, op: 'upsert', fields }, new Date()),
  );
  return id;
}

/** Usuário da família de exemplo (docs/familia-de-exemplo.md), direto no banco. */
export async function addUser(
  db: Db,
  login: string,
  { role = 'admin', active = true, mustChange = false } = {},
): Promise<string> {
  const personId = uuidv7();
  const userId = uuidv7();
  const nickname = login[0]!.toUpperCase() + login.slice(1);
  await addPerson(db, { name: `${nickname} Souza`, nickname, color: 'person.1' }, personId);
  await db.query(
    `insert into "user" (id, person_id, login, password_hash, role, active, must_change_password, created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, now(), now())`,
    [userId, personId, login, await hashPassword(PASSWORD, FAST_HASH), role, active, mustChange],
  );
  await transaction(db, (client) => recordUser(client, userId, new Date()));
  return userId;
}

/** As etiquetas de fábrica, que o `truncate` da casa de teste leva. Roda o mesmo SQL da migração. */
export async function seedTags(db: Db): Promise<void> {
  const sql = await readFile(new URL('../../src/db/migrations/0008_tasks.sql', import.meta.url), 'utf8');
  await db.query(sql.slice(sql.indexOf('-- As etiquetas de fábrica')));
}

/** Os tipos de documento de fábrica, que o `truncate` da casa de teste leva. */
export async function seedDocumentTypes(db: Db): Promise<void> {
  const sql = await readFile(new URL('../../src/db/migrations/0012_documents.sql', import.meta.url), 'utf8');
  await db.query(sql.slice(sql.indexOf('-- Os tipos de fábrica')));
}

export const TYPES = {
  rg: '019c0000-0000-7000-8000-00000000d001',
  cnh: '019c0000-0000-7000-8000-00000000d003',
  other: '019c0000-0000-7000-8000-00000000d008',
} as const;

export const TAGS = {
  school: '019c0000-0000-7000-8000-00000000e001',
  home: '019c0000-0000-7000-8000-00000000e003',
} as const;
