import { transaction } from '../db/pool.js';
import type { Db } from '../db/pool.js';

const MINUTE = 60_000;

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
  return transaction(db, async (client) => {
    await client.query(
      'insert into login_throttle (login, failures, updated_at) values ($1, 0, $2) on conflict do nothing',
      [login, now],
    );
    const { rows } = await client.query<{ failures: number; locked_until: Date | null }>(
      'select failures, locked_until from login_throttle where login = $1 for update',
      [login],
    );
    const row = rows[0]!;
    if (row.locked_until && row.locked_until > now) {
      return Math.ceil((row.locked_until.getTime() - now.getTime()) / 1000);
    }
    const failures = row.failures + 1;
    const minutes = lockMinutes(failures);
    await client.query(
      'update login_throttle set failures = $2, locked_until = $3, updated_at = $4 where login = $1',
      [login, failures, minutes ? new Date(now.getTime() + minutes * MINUTE) : null, now],
    );
    return null;
  });
}

export async function clearAttempts(db: Db, login: string): Promise<void> {
  await db.query('delete from login_throttle where login = $1', [login]);
}
