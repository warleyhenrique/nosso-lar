import type pg from 'pg';
import type { Db } from '../db/pool.js';
import type { Assignee, Mine } from '../permissions/tasks.js';

/** A pessoa do usuário e os grupos dela, para a regra de quem vê a tarefa. */
export async function mineOf(db: Db | pg.PoolClient, userId: string): Promise<Mine> {
  const { rows } = await db.query<{ person_id: string; group_ids: string[] }>(
    `select u.person_id, array(
       select g.id from "group" g where u.person_id = any(g.member_person_ids) and g.deleted_at is null
     ) as group_ids from "user" u where u.id = $1`,
    [userId],
  );
  return { personId: rows[0]!.person_id, groupIds: rows[0]!.group_ids };
}

export async function assigneeOf(client: pg.PoolClient, taskId: string): Promise<Assignee | undefined> {
  const { rows } = await client.query<Assignee>(
    'select assignee_person_id, assignee_group_id from task where id = $1',
    [taskId],
  );
  return rows[0];
}

/** Os usuários criança que veem a tarefa agora, para o push. */
export async function childrenOf(client: pg.PoolClient, taskId: string): Promise<string[]> {
  const { rows } = await client.query<{ id: string }>(
    `select u.id from task t join "user" u on u.role = 'child' and u.active and (
       u.person_id = t.assignee_person_id or exists (
         select 1 from "group" g where g.id = t.assignee_group_id and u.person_id = any(g.member_person_ids)))
     where t.id = $1`,
    [taskId],
  );
  return rows.map((row) => row.id);
}

/** A data na casa (docs/03-modelo-de-dados.md). */
export const homeDate = (instant: Date): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(instant);
