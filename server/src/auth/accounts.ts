import { transaction } from '../db/pool.js';
import type { Db } from '../db/pool.js';
import { uuidv7 } from '../db/uuid.js';
import { applyPersonChange, lockSync, recordUser } from '../sync/apply.js';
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
    // Antes da trava da tabela, para não travar junto com um push em andamento.
    await lockSync(client);
    // Duas execuções ao mesmo tempo não podem criar dois primeiros admins.
    await client.query('lock table "user" in exclusive mode');
    const admins = await client.query(`select 1 from "user" where role = 'admin' and active`);
    if (admins.rowCount) throw new AccountError('Já existe um admin. Nada foi criado.');
    const taken = await client.query('select 1 from "user" where login = $1', [login]);
    if (taken.rowCount) throw new AccountError('Esse login já está em uso.');

    const personId = uuidv7();
    const now = new Date();
    // Pelo mesmo caminho do sync, para a pessoa chegar aos celulares.
    const person = await applyPersonChange(
      client,
      { userId: null, role: 'admin', deviceId: null },
      { entityId: personId, op: 'upsert', fields: { name: name.trim(), color: 'person.1' } },
      now,
    );
    if (person.status !== 'accepted') throw new AccountError('Não deu para cadastrar a pessoa.');
    const userId = uuidv7();
    await client.query(
      `insert into "user" (id, person_id, login, password_hash, role, created_at, updated_at)
       values ($1, $2, $3, $4, 'admin', $5, $5)`,
      [userId, personId, login, hash, now],
    );
    await recordUser(client, userId, now);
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
