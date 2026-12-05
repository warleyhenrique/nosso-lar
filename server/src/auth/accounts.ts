import { transaction } from '../db/pool.js';
import type { Db } from '../db/pool.js';
import { uuidv7 } from '../db/uuid.js';
import { hashPassword } from './password.js';
import type { HashParams } from './password.js';
import { temporaryPassword } from './temp-password.js';
import { clearAttempts } from './throttle.js';

/** Erro que o CLI mostra como está, sem pilha. */
export class AccountError extends Error {}

export const normalizeLogin = (login: string): string => login.trim().toLowerCase();

export async function createAdmin(
  db: Db,
  { login, name }: { login: string; name: string },
  hashParams?: HashParams,
): Promise<string> {
  if (!/^[a-z0-9.]{3,64}$/.test(login)) {
    throw new AccountError('Login inválido: use de 3 a 64 letras minúsculas, números ou ponto.');
  }
  if (!name.trim()) throw new AccountError('Informe o nome.');
  const password = temporaryPassword();
  const hash = await hashPassword(password, hashParams);

  await transaction(db, async (client) => {
    // Duas execuções ao mesmo tempo não podem criar dois primeiros admins.
    await client.query('lock table "user" in exclusive mode');
    const admins = await client.query(`select 1 from "user" where role = 'admin' and active`);
    if (admins.rowCount) throw new AccountError('Já existe um admin. Nada foi criado.');
    const taken = await client.query('select 1 from "user" where login = $1', [login]);
    if (taken.rowCount) throw new AccountError('Esse login já está em uso.');

    const personId = uuidv7();
    const now = new Date();
    await client.query(
      `insert into person (id, name, color, lives_here, created_at, updated_at)
       values ($1, $2, 'person.1', true, $3, $3)`,
      [personId, name.trim(), now],
    );
    await client.query(
      `insert into "user" (id, person_id, login, password_hash, role, created_at, updated_at)
       values ($1, $2, $3, $4, 'admin', $5, $5)`,
      [uuidv7(), personId, login, hash, now],
    );
  });
  return password;
}

/** Senha temporária nova, sessões web encerradas e espera zerada. */
export async function resetPassword(db: Db, login: string, hashParams?: HashParams): Promise<string> {
  const password = temporaryPassword();
  const hash = await hashPassword(password, hashParams);
  await transaction(db, async (client) => {
    const updated = await client.query<{ id: string }>(
      `update "user" set password_hash = $2, must_change_password = true, updated_at = now()
       where login = $1 returning id`,
      [login, hash],
    );
    const user = updated.rows[0];
    if (!user) throw new AccountError('Não existe usuário com esse login.');
    await client.query('delete from web_session where user_id = $1', [user.id]);
    await clearAttempts(client, login);
  });
  return password;
}
