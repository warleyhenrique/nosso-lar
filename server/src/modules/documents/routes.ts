import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requestSchema, responseSchema } from '../../contract.js';
import type { Contract } from '../../contract.js';
import { transaction } from '../../db/pool.js';
import type { Db } from '../../db/pool.js';
import { discardFiles } from '../../files/cleanup.js';
import { uuidv7 } from '../../db/uuid.js';
import { canSeeDocuments, DOCUMENT_FIELDS, DOCUMENT_TYPE_FIELDS } from '../../permissions/documents.js';
import { applyChange } from '../../sync/apply.js';
import type { EntityChange } from '../../sync/apply.js';
import { DOCUMENT_COLUMNS, DOCUMENT_TYPE_COLUMNS, toDocument, toDocumentType } from '../../sync/read.js';
import type { SyncRow } from '../../sync/read.js';

interface Options {
  db: Db;
  now: () => Date;
  contract: Contract;
}

type Fields = EntityChange['fields'];
type Params = { id: string };

const UUID = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const STATUS = { invalid: 400, forbidden: 403, deleted: 409 } as const;

/** Rotas da web para documentos e tipos. Gravam pela mesma função do envio. */
export async function documentRoutes(app: FastifyInstance, { db, now, contract }: Options) {
  const notFound = (reply: FastifyReply) => reply.code(404).send({ error: 'not_found' });
  const params = { type: 'object', required: ['id'], properties: { id: { type: 'string', pattern: UUID } } };

  const write = async (request: FastifyRequest, change: EntityChange) => {
    const { user_id: userId, role } = request.session!.me;
    const writer = { userId, role, deviceId: null };
    const result = await transaction(db, (client) => applyChange(client, writer, change, now()));
    if (result.status === 'accepted') {
      app.notifier?.changed(null, result.audience);
      await discardFiles(db, app.files, result.removedBlobs, request.log);
    }
    return result;
  };

  /** Listar, criar, editar e apagar de uma coleção. `path` e `param` são os do contrato. */
  const collection = (
    path: '/document-types' | '/documents',
    param: string,
    entity: 'document_type' | 'document',
    columns: string,
    order: string,
    toBody: (row: SyncRow) => unknown,
  ) => {
    const read = async (id: string) => {
      const { rows } = await db.query<SyncRow>(`select ${columns} from ${entity} where id = $1`, [id]);
      return toBody(rows[0]!);
    };
    // Sem este teste, o PATCH de um id desconhecido criaria o item. O apagado responde `deleted`.
    // Para quem não vê documentos, o que existe responde como o que não existe.
    const known = async (request: FastifyRequest, id: string) =>
      canSeeDocuments(request.actor?.me ?? request.session!.me) &&
      Boolean((await db.query(`select 1 from ${entity} where id = $1`, [id])).rowCount);

    app.get(
      path,
      { schema: { response: { 200: responseSchema(contract, path, 'get') } }, preHandler: app.requireActor() },
      async (request) => {
        if (!canSeeDocuments(request.actor!.me)) return [];
        const { rows } = await db.query<SyncRow>(
          `select ${columns} from ${entity} where deleted_at is null order by ${order}, id`,
        );
        return rows.map(toBody);
      },
    );

    app.post<{ Body: Fields }>(
      path,
      { schema: { body: requestSchema(contract, path, 'post') }, preHandler: app.requireSession() },
      async (request, reply) => {
        const id = uuidv7();
        const result = await write(request, { entity, entityId: id, op: 'upsert', fields: request.body });
        if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
        return reply.code(201).send(await read(id));
      },
    );

    app.patch<{ Params: Params; Body: Fields }>(
      `${path}/:id`,
      {
        schema: { params, body: requestSchema(contract, `${path}/{${param}}`, 'patch') },
        preHandler: app.requireSession(),
        attachValidation: true,
      },
      async (request, reply) => {
        if (request.validationError) {
          return request.validationError.validationContext === 'params'
            ? notFound(reply)
            : reply.code(400).send({ error: 'invalid_request' });
        }
        const { id } = request.params;
        if (!(await known(request, id))) return notFound(reply);
        const result = await write(request, { entity, entityId: id, op: 'upsert', fields: request.body });
        if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
        return read(id);
      },
    );

    app.delete<{ Params: Params }>(
      `${path}/:id`,
      { schema: { params }, preHandler: app.requireSession(), attachValidation: true },
      async (request, reply) => {
        if (request.validationError) return notFound(reply);
        const { id } = request.params;
        if (!(await known(request, id))) return notFound(reply);
        const result = await write(request, { entity, entityId: id, op: 'delete', fields: {} });
        if (result.status === 'rejected') return reply.code(STATUS[result.reason]).send({ error: result.reason });
        return reply.code(204).send();
      },
    );
  };

  collection('/document-types', 'type_id', 'document_type', DOCUMENT_TYPE_COLUMNS, 'name_key', (row) =>
    toDocumentType(row, DOCUMENT_TYPE_FIELDS),
  );
  // Por validade, como a tabela da web; sem validade, no fim.
  collection('/documents', 'document_id', 'document', DOCUMENT_COLUMNS, 'document.expires_on nulls last', (row) =>
    toDocument(row, DOCUMENT_FIELDS),
  );

  app.get<{ Params: Params }>(
    '/documents/:id',
    {
      schema: { params, response: { 200: responseSchema(contract, '/documents/{document_id}', 'get') } },
      preHandler: app.requireActor(),
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError || !canSeeDocuments(request.actor!.me)) return notFound(reply);
      const { rows } = await db.query<SyncRow>(
        `select ${DOCUMENT_COLUMNS} from document where id = $1 and deleted_at is null`,
        [request.params.id],
      );
      return rows[0] ? toDocument(rows[0], DOCUMENT_FIELDS) : notFound(reply);
    },
  );
}
