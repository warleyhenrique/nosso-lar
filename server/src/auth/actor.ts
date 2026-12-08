import type { FastifyReply, FastifyRequest } from 'fastify';
import { MIN_APP_VERSION_CODE } from '../app-release/signer.js';
import type { Db } from '../db/pool.js';
import { hashToken, sessionGuard, toMe, USER_COLUMNS } from './session.js';
import type { Me, UserRow } from './session.js';

/** Quem está chamando: um celular (token) ou o site (sessão web). */
export interface Actor {
  me: Me;
  deviceId: string | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    actor: Actor | null;
  }
}

const SEEN_EVERY = 60 * 60_000;

/**
 * preHandler das rotas que o app e a web usam. Com o cabeçalho Authorization, vale só o token.
 * Com `deviceOnly`, a sessão web não serve. Um app antigo demais recebe 426, menos nas rotas com
 * `allowOutdated` (as que entregam a versão nova).
 */
export function actorGuard(db: Db, now: () => Date, minAppVersion = MIN_APP_VERSION_CODE) {
  const web = sessionGuard(db, now)();

  return ({ deviceOnly = false, allowOutdated = false } = {}) =>
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { authorization } = request.headers;
      if (authorization === undefined) {
        if (deviceOnly) return reply.code(401).send({ error: 'unauthenticated' });
        await web(request, reply);
        if (reply.sent) return reply;
        request.actor = { me: request.session!.me, deviceId: null };
        return;
      }

      const token = /^Bearer ([A-Za-z0-9_-]+)$/.exec(authorization)?.[1];
      if (!token) return reply.code(401).send({ error: 'unauthenticated' });
      const { rows } = await db.query<
        UserRow & { device_id: string; revoked_at: Date | null; last_seen_at: Date; app_version: string | null }
      >(
        `select d.id as device_id, d.revoked_at, d.last_seen_at, d.app_version, ${USER_COLUMNS}
         from device_token t
         join device d on d.id = t.device_id
         join "user" u on u.id = d.user_id
         join person p on p.id = u.person_id
         where t.token_hash = $1`,
        [hashToken(token)],
      );
      const row = rows[0];
      if (!row) return reply.code(401).send({ error: 'unauthenticated' });
      if (row.revoked_at || !row.active || row.deleted_at) {
        return reply.code(401).send({ error: 'device_revoked' });
      }

      const time = now();
      const header = request.headers['x-lar-app-version'];
      const version = typeof header === 'string' && header ? header.slice(0, 40) : row.app_version;
      if (time.getTime() - row.last_seen_at.getTime() >= SEEN_EVERY || version !== row.app_version) {
        await db.query('update device set last_seen_at = $2, app_version = $3 where id = $1', [
          row.device_id,
          time,
          version,
        ]);
      }
      // "nome (número)". Sem um número legível, passa (docs/05-sync.md).
      const code = typeof header === 'string' ? /\((\d+)\)$/.exec(header)?.[1] : undefined;
      if (!allowOutdated && code !== undefined && Number(code) < minAppVersion) {
        return reply.code(426).send({ error: 'app_outdated' });
      }
      request.actor = { me: toMe(row), deviceId: row.device_id };
    };
}
