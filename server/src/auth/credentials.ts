import type { Db } from '../db/pool.js';
import { USER_COLUMNS } from './session.js';
import type { UserRow } from './session.js';
import { verifyPassword } from './password.js';
import { clearAttempts, takeAttempt } from './throttle.js';

export type Credentials = { user: UserRow } | { wait: number } | { user: null };

/**
 * Confere a senha para o login da web e para o pareamento: mesmo contador de tentativas e mesma
 * resposta para quem não existe, está desativado ou errou. `where` escolhe como achar o usuário.
 */
export async function checkPassword(
  db: Db,
  now: Date,
  where: { login: string } | { userId: string },
  password: string,
  dummyHash: string,
): Promise<Credentials> {
  const [column, value] = 'login' in where ? ['u.login', where.login] : ['u.id', where.userId];
  const { rows } = await db.query<UserRow>(
    `select ${USER_COLUMNS} from "user" u join person p on p.id = u.person_id where ${column} = $1`,
    [value],
  );
  const user = rows[0];
  // Sem usuário, o contador é do próprio texto pedido: o bloqueio vale para quem não existe.
  const key = user?.login ?? ('login' in where ? where.login : `id:${where.userId.toLowerCase()}`);
  const wait = await takeAttempt(db, key, now);
  if (wait !== null) return { wait };

  const matches = await verifyPassword(password, user?.password_hash ?? dummyHash);
  if (!user || !matches || !user.active || user.deleted_at) return { user: null };
  await clearAttempts(db, key);
  return { user };
}
