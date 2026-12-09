import type pg from 'pg';
import { transaction } from '../db/pool.js';
import type { Db } from '../db/pool.js';
import { uuidv7 } from '../db/uuid.js';
import { applyPersonChange, dropWithoutLogin, grantAllHealth, lockSync, recordUser } from '../sync/apply.js';
import { hashPassword } from './password.js';
import type { HashParams } from './password.js';
import type { Me } from './session.js';
import { temporaryPassword } from './temp-password.js';
import { clearAttempts } from './throttle.js';

type Role = Exclude<Me['role'], 'child'>;

/** Erro que o CLI mostra como está, sem pilha. */
export class AccountError extends Error {}

export const normalizeLogin = (login: string): string => login.trim().toLowerCase();

export const LOGIN_PATTERN = /^[a-z0-9.]{3,64}$/;

/** Recusa de uma ação sobre usuário, com o código que a API devolve. */
export class AccessError extends Error {
  constructor(readonly code: 'not_found' | 'login_taken' | 'already_has_access' | 'last_admin') {
    super(code);
  }
}

/** A ordem é sempre esta, para não travar junto com um push em andamento. */
async function lockUsers(client: pg.PoolClient): Promise<void> {
  await lockSync(client);
  await client.query('lock table "user" in exclusive mode');
}

export async function createUser(
  db: Db,
  { personId, login, role }: { personId: string; login: string; role: Role },
  now: Date,
  hashParams?: HashParams,
): Promise<{ userId: string; password: string }> {
  const password = temporaryPassword();
  const hash = await hashPassword(password, hashParams);
  const userId = uuidv7();
  await transaction(db, async (client) => {
    await lockUsers(client);
    const person = await client.query('select 1 from person where id = $1 and deleted_at is null', [personId]);
    if (!person.rowCount) throw new AccessError('not_found');
    const own = await client.query('select 1 from "user" where person_id = $1', [personId]);
    if (own.rowCount) throw new AccessError('already_has_access');
    const taken = await client.query('select 1 from "user" where login = $1', [login]);
    if (taken.rowCount) throw new AccessError('login_taken');
    await client.query(
      `insert into "user" (id, person_id, login, password_hash, role, created_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, $6)`,
      [userId, personId, login, hash, role, now],
    );
    await recordUser(client, userId, now);
    // Quem ganha acesso de adulto deixa de ter ficha sem login (ADR 0044).
    await dropWithoutLogin(client, { userId: null, deviceId: null }, personId, now);
  });
  return { userId, password };
}

/** Muda o papel, desativa ou reativa. A casa nunca fica sem admin. */
export async function updateUser(
  db: Db,
  userId: string,
  changes: { role?: Me['role']; active?: boolean },
  now: Date,
): Promise<void> {
  await transaction(db, async (client) => {
    await lockUsers(client);
    const { rows } = await client.query<{ role: Me['role']; active: boolean; gone: boolean; person_id: string }>(
      `select u.role, u.active, u.person_id, p.deleted_at is not null as gone
       from "user" u join person p on p.id = u.person_id where u.id = $1`,
      [userId],
    );
    const user = rows[0];
    // A pessoa apagada levou o acesso junto: não há o que reativar.
    if (!user || user.gone) throw new AccessError('not_found');
    const role = changes.role ?? user.role;
    const active = changes.active ?? user.active;
    if (role === user.role && active === user.active) return;

    if (user.role === 'admin' && user.active && (role !== 'admin' || !active)) {
      const others = await client.query(`select 1 from "user" where role = 'admin' and active and id <> $1`, [
        userId,
      ]);
      if (!others.rowCount) throw new AccessError('last_admin');
    }
    await client.query('update "user" set role = $2, active = $3, updated_at = $4 where id = $1', [
      userId,
      role,
      active,
      now,
    ]);

    if (user.active && !active) {
      await client.query(
        `update device set revoked_at = coalesce(revoked_at, $2), push_endpoint = null, push_key = null,
           push_auth = null where user_id = $1`,
        [userId, now],
      );
      await client.query('delete from web_session where user_id = $1', [userId]);
    }
    if (active !== user.active) await recordUser(client, userId, now, ['active']);
    // O papel decide quem vê login e papel: reenvia os de todos, para cada celular acertar a cópia.
    if (role !== user.role) {
      const all = await client.query<{ id: string }>('select id from "user" order by created_at, id');
      for (const { id } of all.rows) await recordUser(client, id, now, ['login', 'role']);
      // Adulto vira criança, ou o contrário: a saúde que cada celular recebe muda (docs/05-sync.md).
      if ((role === 'child') !== (user.role === 'child')) await grantAllHealth(client, now);
      await dropWithoutLogin(client, { userId: null, deviceId: null }, user.person_id, now);
    }
  });
}

/** Senha temporária nova, sessões web encerradas e espera zerada. Os celulares continuam. */
export async function resetPasswordOf(
  db: Db,
  where: { login: string } | { userId: string },
  hashParams?: HashParams,
): Promise<string> {
  const [column, value] = 'login' in where ? ['login', where.login] : ['id', where.userId];
  const password = temporaryPassword();
  const hash = await hashPassword(password, hashParams);
  await transaction(db, async (client) => {
    const updated = await client.query<{ id: string; login: string }>(
      `update "user" set password_hash = $2, must_change_password = true, updated_at = now()
       where ${column} = $1 returning id, login`,
      [value, hash],
    );
    const user = updated.rows[0];
    if (!user) throw new AccessError('not_found');
    await client.query('delete from web_session where user_id = $1', [user.id]);
    await clearAttempts(client, user.login);
  });
  return password;
}

export async function createAdmin(
  db: Db,
  { login, name }: { login: string; name: string },
  hashParams?: HashParams,
): Promise<string> {
  if (!LOGIN_PATTERN.test(login)) {
    throw new AccountError('Login inválido: use de 3 a 64 letras minúsculas, números ou ponto.');
  }
  if (!name.trim()) throw new AccountError('Informe o nome.');
  const password = temporaryPassword();
  const hash = await hashPassword(password, hashParams);

  await transaction(db, async (client) => {
    // Duas execuções ao mesmo tempo não podem criar dois primeiros admins.
    await lockUsers(client);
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

/** O mesmo, pelo CLI. */
export async function resetPassword(db: Db, login: string, hashParams?: HashParams): Promise<string> {
  try {
    return await resetPasswordOf(db, { login }, hashParams);
  } catch (error) {
    if (error instanceof AccessError) throw new AccountError('Não existe usuário com esse login.');
    throw error;
  }
}
