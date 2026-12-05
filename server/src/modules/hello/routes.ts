import type { components } from '@lar/contract/types';
import type { FastifyInstance } from 'fastify';
import { shownName } from '../../auth/person.js';
import type { Db } from '../../db/pool.js';

type Hello = components['schemas']['Hello'];

export async function helloRoutes(
  app: FastifyInstance,
  { db, homeName, schema }: { db: Db; homeName: string; schema: object },
): Promise<void> {
  app.get('/hello', { schema: { response: { 200: schema } } }, async (): Promise<Hello> => {
    const { rows } = await db.query<{
      user_id: string;
      name: string;
      nickname: string | null;
      color: string | null;
      role: Hello['users'][number]['role'];
    }>(
      `select u.id as user_id, p.name, p.nickname, p.color, u.role
       from "user" u join person p on p.id = u.person_id
       where u.active and p.deleted_at is null and p.lives_here
       order by u.created_at, u.id`,
    );
    return { home_name: homeName, users: rows.map((row) => ({ user_id: row.user_id, ...shownName(row), role: row.role })) };
  });
}
