import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '../db/pool.js';
import { HEALTH_UNLOCK_MINUTES } from '../permissions/health.js';

/**
 * A trava da saúde na web (docs/06-seguranca.md): `403 health_locked` se a senha não foi confirmada
 * nos últimos 15 minutos. Cada chamada que passa renova o prazo. O celular nunca recebe a trava: a
 * dele é local (PIN ou digital). Vem depois do `requireActor` ou do `requireSession`.
 *
 * `?renew=false` é a leitura que a tela faz sozinha (os avisos de vacina no Hoje e em Lembretes):
 * obedece à trava e não renova o prazo, porque ninguém mexeu na saúde.
 */
export function healthLock(db: Db, now: () => Date) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (request.actor?.deviceId) return;
    const session = request.session;
    if (!session) return;
    const time = now();
    const { rows } = await db.query<{ health_unlocked_at: Date | null }>(
      'select health_unlocked_at from web_session where id = $1',
      [session.id],
    );
    const at = rows[0]?.health_unlocked_at;
    if (!at || time.getTime() - at.getTime() > HEALTH_UNLOCK_MINUTES * 60_000) {
      return reply.code(403).send({ error: 'health_locked' });
    }
    if ((request.query as { renew?: string }).renew === 'false') return;
    await db.query('update web_session set health_unlocked_at = $2 where id = $1', [session.id, time]);
  };
}
