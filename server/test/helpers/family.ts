import { hashPassword } from '../../src/auth/password.js';
import type { Db } from '../../src/db/pool.js';
import { uuidv7 } from '../../src/db/uuid.js';
import { FAST_HASH } from './db.js';

export const PASSWORD = 'janela-verde-42';

/** Usuário da família de exemplo (docs/familia-de-exemplo.md), direto no banco. */
export async function addUser(
  db: Db,
  login: string,
  { role = 'admin', active = true, mustChange = false } = {},
): Promise<string> {
  const personId = uuidv7();
  const userId = uuidv7();
  const nickname = login[0]!.toUpperCase() + login.slice(1);
  await db.query(
    `insert into person (id, name, nickname, color, created_at, updated_at)
     values ($1, $2, $3, 'person.1', now(), now())`,
    [personId, `${nickname} Souza`, nickname],
  );
  await db.query(
    `insert into "user" (id, person_id, login, password_hash, role, active, must_change_password, created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, now(), now())`,
    [userId, personId, login, await hashPassword(PASSWORD, FAST_HASH), role, active, mustChange],
  );
  return userId;
}
