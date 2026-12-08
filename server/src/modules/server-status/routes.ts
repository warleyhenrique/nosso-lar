import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { responseSchema } from '../../contract.js';
import type { Contract } from '../../contract.js';
import { canSeeServerStatus } from '../../permissions/server.js';
import { alertsOf } from './rules.js';

interface Options {
  now: () => Date;
  contract: Contract;
  /** A pasta onde o backup grava a situação. Sem isto, não há o que ler. */
  statusDir: string | undefined;
}

export async function serverStatusRoutes(app: FastifyInstance, { now, contract, statusDir }: Options) {
  // Lido a cada pedido: é pequeno, e o backup o troca por inteiro.
  const read = async (): Promise<unknown> => {
    if (!statusDir) return null;
    try {
      return JSON.parse(await readFile(join(statusDir, 'status.json'), 'utf8'));
    } catch (error) {
      app.log.warn({ code: (error as NodeJS.ErrnoException).code }, 'situação do backup ilegível');
      return null;
    }
  };

  const adminOnly = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!canSeeServerStatus(request.actor!.me)) return reply.code(403).send({ error: 'forbidden' });
  };

  app.get(
    '/server/status',
    {
      schema: { response: { 200: responseSchema(contract, '/server/status', 'get') } },
      preHandler: [app.requireActor(), adminOnly],
    },
    async () => ({ alerts: alertsOf(await read(), now()) }),
  );
}
