import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { apkPath, latestRelease } from '../../app-release/publish.js';
import { responseSchema } from '../../contract.js';
import type { Contract } from '../../contract.js';
import type { Db } from '../../db/pool.js';
import { canGetApp } from '../../permissions/app-release.js';

interface Options {
  db: Db;
  contract: Contract;
}

export async function appReleaseRoutes(app: FastifyInstance, { db, contract }: Options) {
  const allowed = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!canGetApp(request.actor!.me)) return reply.code(403).send({ error: 'forbidden' });
  };
  // Um app recusado por ser antigo ainda precisa baixar o novo.
  const preHandler = [app.requireActor({ allowOutdated: true }), allowed];
  const notFound = (reply: FastifyReply) => reply.code(404).send({ error: 'not_found' });

  app.get(
    '/app/release',
    { schema: { response: { 200: responseSchema(contract, '/app/release', 'get') } }, preHandler },
    async (_request, reply) => (await latestRelease(db)) ?? notFound(reply),
  );

  app.get('/app/latest.apk', { preHandler }, async (_request, reply) => {
    const release = await latestRelease(db);
    if (!release) return notFound(reply);
    const path = apkPath(app.files.directory, release.sha256);
    const file = await stat(path).catch(() => null);
    if (!file) return notFound(reply);
    return reply
      .header('content-type', 'application/vnd.android.package-archive')
      .header('content-length', file.size)
      .header('content-disposition', `attachment; filename="nosso-lar-${release.version_code}.apk"`)
      .send(createReadStream(path));
  });
}
