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
