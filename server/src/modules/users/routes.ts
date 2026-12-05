import type { FastifyInstance } from 'fastify';
import { responseSchema } from '../../contract.js';
import type { Contract } from '../../contract.js';
import type { Db } from '../../db/pool.js';
import { visibleUserFields } from '../../permissions/users.js';
import { toUser, USER_COPY_COLUMNS } from '../../sync/read.js';
import type { UserCopyRow } from '../../sync/read.js';

/** Só leitura nesta fatia: criar, mudar e desativar entram na F1.1b. */
export async function userRoutes(app: FastifyInstance, { db, contract }: { db: Db; contract: Contract }) {
  app.get(
    '/users',
    {
      schema: { response: { 200: responseSchema(contract, '/users', 'get') } },
      preHandler: app.requireActor(),
    },
    async (request) => {
      const visible = visibleUserFields(request.actor!.me);
      const { rows } = await db.query<UserCopyRow>(
        `select ${USER_COPY_COLUMNS} from "user" order by created_at, id`,
      );
      return rows.map((row) => toUser(row, visible));
    },
  );
}
