import { createHash } from 'node:crypto';
import { transaction } from '../db/pool.js';
import type { Db } from '../db/pool.js';

const MINUTE = 60_000;

const keyOf = (login: string): string => createHash('sha256').update(login).digest('hex');

/** 5 erros: 1 min. Cada novo bloco de 5 dobra, até 1 h (docs/06-seguranca.md). */
export function lockMinutes(failures: number): number {
  return failures % 5 === 0 ? Math.min(60, 2 ** (failures / 5 - 1)) : 0;
}

/**
 * Reserva uma tentativa antes de conferir a senha, já contando como erro, para que pedidos
 * simultâneos não passem do limite. Devolve os segundos de espera, ou null se pode tentar.
 * Quem acerta chama clearAttempts.
 */
export async function takeAttempt(db: Db, login: string, now: Date): Promise<number | null> {
  const key = keyOf(login);
  return transaction(db, async (client) => {
    await client.query(
      'insert into login_throttle (login_hash, failures, updated_at) values ($1, 0, $2) on conflict do nothing',
      [key, now],
    );
    const { rows } = await client.query<{ failures: number; locked_until: Date | null }>(
      'select failures, locked_until from login_throttle where login_hash = $1 for update',
      [key],
    );
    const row = rows[0]!;
    if (row.locked_until && row.locked_until > now) {
      return Math.ceil((row.locked_until.getTime() - now.getTime()) / 1000);
    }
    const failures = row.failures + 1;
    const minutes = lockMinutes(failures);
    await client.query(
      'update login_throttle set failures = $2, locked_until = $3, updated_at = $4 where login_hash = $1',
      [key, failures, minutes ? new Date(now.getTime() + minutes * MINUTE) : null, now],
    );
    return null;
  });
}

export async function clearAttempts(db: Pick<Db, 'query'>, login: string): Promise<void> {
  await db.query('delete from login_throttle where login_hash = $1', [keyOf(login)]);
}
