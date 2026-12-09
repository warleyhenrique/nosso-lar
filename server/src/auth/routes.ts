import type { components } from '@lar/contract/types';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { requestSchema, responseSchema } from '../contract.js';
import type { Contract } from '../contract.js';
import { transaction } from '../db/pool.js';
import type { Db } from '../db/pool.js';
import { normalizeLogin } from './accounts.js';
import { checkPassword } from './credentials.js';
import { checkPolicy, hashPassword, needsRehash, verifyPassword } from './password.js';
import type { HashParams } from './password.js';
import { clearCookie, closeSession, openSession, toMe } from './session.js';
import { clearAttempts, takeAttempt } from './throttle.js';

type LoginRequest = components['schemas']['LoginRequest'];
type ChangePasswordRequest = components['schemas']['ChangePasswordRequest'];

interface Options {
  db: Db;
  now: () => Date;
  hashParams: HashParams;
  contract: Contract;
}

export const tooMany = (reply: FastifyReply, seconds: number) =>
  reply
    .code(429)
    .header('Retry-After', seconds)
    .send({ error: 'too_many_attempts', retry_after_seconds: seconds });

export async function authRoutes(app: FastifyInstance, { db, now, hashParams, contract }: Options) {
  // Usado quando o login não existe, para a resposta demorar o mesmo tanto.
  const dummyHash = await hashPassword('login que nao existe', hashParams);

  app.post<{ Body: LoginRequest }>(
    '/session',
    {
      schema: {
        body: requestSchema(contract, '/session', 'post'),
        response: { 200: responseSchema(contract, '/session', 'post') },
      },
    },
    async (request, reply) => {
      const { password, remember } = request.body;
      const login = normalizeLogin(request.body.login);
      const result = await checkPassword(db, now(), { login }, password, dummyHash);
      if ('wait' in result) return tooMany(reply, result.wait);
      const { user } = result;
      if (!user) return reply.code(401).send({ error: 'invalid_credentials' });
      if (user.role === 'child') return reply.code(403).send({ error: 'web_not_allowed' });

      const rehashed = needsRehash(user.password_hash, hashParams)
        ? await hashPassword(password, hashParams)
        : null;
      await closeSession(db, request);
      // Trava o usuário: um reset-password no meio do caminho não pode deixar sessão aberta.
      const opened = await transaction(db, async (client) => {
        const current = await client.query(
          'select 1 from "user" where id = $1 and password_hash = $2 and active for update',
          [user.user_id, user.password_hash],
        );
        if (!current.rowCount) return false;
        if (rehashed) {
          await client.query('update "user" set password_hash = $2 where id = $1', [user.user_id, rehashed]);
        }
        await openSession(client, reply, user.user_id, remember, now());
        return true;
      });
      if (!opened) return reply.code(401).send({ error: 'invalid_credentials' });
      return toMe(user);
    },
  );

  // Abrir a saúde na web pede a senha de novo (docs/06-seguranca.md). Mesmo contador de erros do login.
  app.post<{ Body: components['schemas']['HealthUnlockRequest'] }>(
    '/session/health-unlock',
    {
      schema: { body: requestSchema(contract, '/session/health-unlock', 'post') },
      preHandler: app.requireSession(),
    },
    async (request, reply) => {
      const { user_id: userId } = request.session!.me;
      const result = await checkPassword(db, now(), { userId }, request.body.password, dummyHash);
      if ('wait' in result) return tooMany(reply, result.wait);
      if (!result.user) return reply.code(401).send({ error: 'invalid_credentials' });
      await db.query('update web_session set health_unlocked_at = $2 where id = $1', [request.session!.id, now()]);
      return reply.code(204).send();
    },
  );

  app.get(
    '/session',
    {
      schema: { response: { 200: responseSchema(contract, '/session', 'get') } },
      preHandler: app.requireSession({ allowTemporaryPassword: true }),
    },
    async (request) => request.session!.me,
  );

  app.delete('/session', async (request, reply) => {
    await closeSession(db, request);
    clearCookie(reply);
    return reply.code(204).send();
  });

  app.post<{ Body: ChangePasswordRequest }>(
    '/me/password',
    {
      schema: { body: requestSchema(contract, '/me/password', 'post') },
      preHandler: app.requireSession({ allowTemporaryPassword: true }),
    },
    async (request, reply) => {
      const { id: sessionId, me } = request.session!;
      const { current_password: current, new_password: next } = request.body;
      const { rows } = await db.query<{ password_hash: string }>(
        'select password_hash from "user" where id = $1',
        [me.user_id],
      );
      const stored = rows[0]!.password_hash;

      if (!me.must_change_password) {
        if (!current) return reply.code(401).send({ error: 'invalid_credentials' });
        const wait = await takeAttempt(db, me.login, now());
        if (wait !== null) return tooMany(reply, wait);
        if (!(await verifyPassword(current, stored))) {
          return reply.code(401).send({ error: 'invalid_credentials' });
        }
        await clearAttempts(db, me.login);
      }

      const problem = checkPolicy(next, me.login);
      if (problem) return reply.code(400).send({ error: problem });
      if (await verifyPassword(next, stored)) return reply.code(400).send({ error: 'same_as_current' });

      // Se a senha mudou no meio do caminho (reset-password), nada é gravado.
      const updated = await db.query(
        `update "user" set password_hash = $3, must_change_password = false, updated_at = $4
         where id = $1 and password_hash = $2`,
        [me.user_id, stored, await hashPassword(next, hashParams), now()],
      );
      if (!updated.rowCount) return reply.code(401).send({ error: 'unauthenticated' });
      await db.query('delete from web_session where user_id = $1 and id <> $2', [me.user_id, sessionId]);
      return reply.code(204).send();
    },
  );
}
