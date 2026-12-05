import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { transaction } from '../db/pool.js';
import type { Db } from '../db/pool.js';
import { canUploadBlob, visibleBlob } from '../permissions/files.js';
import { lockSync } from '../sync/apply.js';
import { inspect } from './inspect.js';

interface Options {
  db: Db;
  now: () => Date;
}

const MAX_SIZE = 20 * 1024 * 1024;
const URL = '/blobs/:sha256';
type Params = { Params: { sha256: string } };

const params = {
  type: 'object',
  required: ['sha256'],
  properties: { sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' } },
} as const;

export async function fileRoutes(app: FastifyInstance, { db, now }: Options) {
  // Só dentro deste plugin: os bytes chegam crus.
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_request, body, done) =>
    done(null, body),
  );

  const uploader = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!canUploadBlob(request.actor!.me)) return reply.code(403).send({ error: 'forbidden' });
  };
  const route = {
    schema: { params },
    attachValidation: true,
    // Antes de ler o corpo: quem não entrou não manda 20 MB para a memória da casa.
    onRequest: [app.requireActor(), uploader],
  };
  const notFound = (reply: FastifyReply) => reply.code(404).send({ error: 'not_found' });

  app.head<Params>(URL, route, async (request, reply) => {
    if (request.validationError) return notFound(reply);
    // Renova o prazo: quem perguntou vai usar o blob agora, e a limpeza não pode tirá-lo.
    const found = await db.query('update blob set created_at = $2 where sha256 = $1', [
      request.params.sha256,
      now(),
    ]);
    return found.rowCount ? reply.code(200).send() : notFound(reply);
  });

  app.put<Params & { Body: Buffer }>(URL, { ...route, bodyLimit: MAX_SIZE }, async (request, reply) => {
    if (request.validationError) return notFound(reply);
    const { sha256 } = request.params;
    const content = request.body;
    if (!Buffer.isBuffer(content)) return reply.code(400).send({ error: 'invalid_request' });
    if (createHash('sha256').update(content).digest('hex') !== sha256) {
      return reply.code(400).send({ error: 'hash_mismatch' });
    }
    const image = inspect(content);
    if (!image) return reply.code(400).send({ error: 'unsupported_type' });

    const place = await app.files.stage(sha256, content);
    const created = await transaction(db, async (client) => {
      // A mesma trava da limpeza e do envio: o arquivo e o registro aparecem juntos.
      await lockSync(client);
      await place();
      const { rows } = await client.query<{ created: boolean }>(
        `insert into blob (sha256, mime, size, width, height, has_metadata, created_at, created_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8)
         on conflict (sha256) do update set created_at = excluded.created_at
         returning (xmax = 0) as created`,
        [
          sha256,
          image.mime,
          content.length,
          image.width,
          image.height,
          image.hasMetadata,
          now(),
          request.actor!.me.user_id,
        ],
      );
      return rows[0]!.created;
    });
    return reply.code(created ? 201 : 200).send();
  });

  app.get<Params>(
    URL,
    {
      schema: { params },
      attachValidation: true,
      exposeHeadRoute: false,
      onRequest: app.requireActor(),
    },
    async (request, reply) => {
      if (request.validationError) return notFound(reply);
      const { sha256 } = request.params;
      const mime = await visibleBlob(db, request.actor!.me, sha256);
      const content = mime && (await app.files.read(sha256));
      if (!content) return notFound(reply);
      return reply.type(mime).send(content);
    },
  );
}
