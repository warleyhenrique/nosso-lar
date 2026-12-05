import { createHash, randomBytes } from 'node:crypto';
import type { components } from '@lar/contract/types';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '../db/pool.js';
import { uuidv7 } from '../db/uuid.js';
import { shownName } from './person.js';

export const COOKIE = '__Host-lar_session';

const MINUTE = 60_000;
const IDLE_LIMIT = 15 * MINUTE;
const MAX_AGE = 12 * 60 * MINUTE;
const REMEMBER_AGE = 30 * 24 * 60 * MINUTE;

const cookieOptions = { path: '/', httpOnly: true, secure: true, sameSite: 'strict' } as const;

export type Me = components['schemas']['Me'];

export interface Session {
  id: string;
  me: Me;
}

declare module 'fastify' {
  interface FastifyRequest {
    session: Session | null;
  }
}

export const hashToken = (token: string): Buffer => createHash('sha256').update(token).digest();

export interface UserRow {
  user_id: string;
  person_id: string;
  login: string;
  role: Me['role'];
  active: boolean;
  must_change_password: boolean;
  password_hash: string;
  name: string;
  nickname: string | null;
  color: string | null;
  deleted_at: Date | null;
}

export const USER_COLUMNS = `u.id as user_id, u.person_id, u.login, u.role, u.active,
  u.must_change_password, u.password_hash, p.name, p.nickname, p.color, p.deleted_at`;

export function toMe(row: UserRow): Me {
  return {
    user_id: row.user_id,
    person_id: row.person_id,
    login: row.login,
    ...shownName(row),
    role: row.role,
    must_change_password: row.must_change_password,
  };
}

export async function openSession(
  db: Pick<Db, 'query'>,
  reply: FastifyReply,
  userId: string,
  remember: boolean,
  now: Date,
): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  // Aproveita a entrada para apagar as sessões vencidas da pessoa.
  await db.query(
    `delete from web_session where user_id = $1 and (
       created_at <= $2 or (not remember and (created_at <= $3 or last_seen_at < $4)))`,
    [
      userId,
      new Date(now.getTime() - REMEMBER_AGE),
      new Date(now.getTime() - MAX_AGE),
      new Date(now.getTime() - IDLE_LIMIT),
    ],
  );
  await db.query(
    `insert into web_session (id, token_hash, user_id, created_at, last_seen_at, remember)
     values ($1, $2, $3, $4, $4, $5)`,
    [uuidv7(), hashToken(token), userId, now, remember],
  );
  reply.setCookie(COOKIE, token, {
    ...cookieOptions,
    ...(remember ? { maxAge: REMEMBER_AGE / 1000 } : {}),
  });
}

export async function closeSession(db: Db, request: FastifyRequest): Promise<void> {
  const token = request.cookies[COOKIE];
  if (token) await db.query('delete from web_session where token_hash = $1', [hashToken(token)]);
}

export function clearCookie(reply: FastifyReply): void {
  reply.clearCookie(COOKIE, cookieOptions);
}

/**
 * preHandler das rotas que precisam de sessão. Com a senha temporária, só passa quem pedir
 * `allowTemporaryPassword` (ver a própria sessão e trocar a senha).
 */
export function sessionGuard(db: Db, now: () => Date) {
  return ({ allowTemporaryPassword = false } = {}) =>
    async (request: FastifyRequest, reply: FastifyReply) => {
      const token = request.cookies[COOKIE];
      if (!token) return reply.code(401).send({ error: 'unauthenticated' });

      const { rows } = await db.query<
        UserRow & { session_id: string; created_at: Date; last_seen_at: Date; remember: boolean }
      >(
        `select s.id as session_id, s.created_at, s.last_seen_at, s.remember, ${USER_COLUMNS}
         from web_session s
         join "user" u on u.id = s.user_id
         join person p on p.id = u.person_id
         where s.token_hash = $1`,
        [hashToken(token)],
      );
      const row = rows[0];
      if (!row) {
        clearCookie(reply);
        return reply.code(401).send({ error: 'unauthenticated' });
      }

      const time = now();
      const age = time.getTime() - row.created_at.getTime();
      const idle = time.getTime() - row.last_seen_at.getTime();
      const expired = row.remember ? age >= REMEMBER_AGE : age >= MAX_AGE || idle > IDLE_LIMIT;
      const blocked = !row.active || row.deleted_at !== null || row.role === 'child';
      if (expired || blocked) {
        await db.query('delete from web_session where id = $1', [row.session_id]);
        clearCookie(reply);
        return reply.code(401).send({ error: expired ? 'session_expired' : 'unauthenticated' });
      }

      await db.query('update web_session set last_seen_at = $2 where id = $1', [row.session_id, time]);
      request.session = { id: row.session_id, me: toMe(row) };

      if (row.must_change_password && !allowTemporaryPassword) {
        return reply.code(403).send({ error: 'password_change_required' });
      }
    };
}
