import { createHash } from 'node:crypto';
import type { components } from '@lar/contract/types';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requestSchema, responseSchema } from '../../contract.js';
import type { Contract } from '../../contract.js';
import { transaction } from '../../db/pool.js';
import type { Db } from '../../db/pool.js';
import { uuidv7 } from '../../db/uuid.js';
import { discardFiles } from '../../files/cleanup.js';
import type { Thumbnailer } from '../../files/thumbs.js';
import {
  ATTACHMENT_FIELDS,
  canSeeAccessLog,
  canSeeDocuments,
  KEEP_OFFLINE_FIELDS,
} from '../../permissions/documents.js';
import { visibleAttachment } from '../../permissions/files.js';
import type { AttachmentFile } from '../../permissions/files.js';
import { applyChange, lockSync } from '../../sync/apply.js';
import type { EntityChange } from '../../sync/apply.js';
import { ATTACHMENT_COLUMNS, KEEP_OFFLINE_COLUMNS, toAttachment, toKeepOffline } from '../../sync/read.js';
import type { SyncRow } from '../../sync/read.js';

interface Options {
  db: Db;
  now: () => Date;
  contract: Contract;
  thumbnail: Thumbnailer;
}

type Fields = EntityChange['fields'];
type Version = 'current' | 'previous';
type Params = { id: string };
type Upload = components['schemas']['AccessLogUpload'];

const UUID = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const STATUS = { invalid: 400, forbidden: 403, deleted: 409 } as const;
/** Quantas aberturas "Quem abriu" mostra. */
const HISTORY = 200;

const id = { type: 'string', pattern: UUID } as const;
const params = { type: 'object', required: ['id'], properties: { id } } as const;
const version = { type: 'string', enum: ['current', 'previous'] } as const;

/** Anexos, "manter offline" e histórico de acesso (docs/modulos/documentos.md). */
export async function attachmentRoutes(app: FastifyInstance, { db, now, contract, thumbnail }: Options) {
  const notFound = (reply: FastifyReply) => reply.code(404).send({ error: 'not_found' });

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
  const refuse = (reply: FastifyReply, reason: keyof typeof STATUS) =>
    reply.code(STATUS[reason]).send({ error: reason });

  const attachment = async (attachmentId: string) => {
    const { rows } = await db.query<SyncRow>(`select ${ATTACHMENT_COLUMNS} from attachment where id = $1`, [
      attachmentId,
    ]);
    return toAttachment(rows[0]!, ATTACHMENT_FIELDS);
  };
  // Como nos documentos: o apagado responde `deleted`; o que a criança não vê, 404.
  const known = async (request: FastifyRequest, attachmentId: string) =>
    canSeeDocuments(request.session!.me) &&
    Boolean((await db.query('select 1 from attachment where id = $1', [attachmentId])).rowCount);

  app.get<{ Querystring: { owner_id?: string } }>(
    '/attachments',
    {
      schema: {
        querystring: { type: 'object', additionalProperties: false, properties: { owner_id: id } },
        response: { 200: responseSchema(contract, '/attachments', 'get') },
      },
      preHandler: app.requireActor(),
    },
    async (request) => {
      if (!canSeeDocuments(request.actor!.me)) return [];
      const { rows } = await db.query<SyncRow>(
        `select ${ATTACHMENT_COLUMNS} from attachment
         where deleted_at is null and ($1::uuid is null or owner_id = $1) order by owner_id, position, id`,
        [request.query.owner_id ?? null],
      );
      return rows.map((row) => toAttachment(row, ATTACHMENT_FIELDS));
    },
  );

  app.post<{ Body: Fields }>(
    '/attachments',
    { schema: { body: requestSchema(contract, '/attachments', 'post') }, preHandler: app.requireSession() },
    async (request, reply) => {
      const entityId = uuidv7();
      const result = await write(request, { entity: 'attachment', entityId, op: 'upsert', fields: request.body });
      if (result.status === 'rejected') return refuse(reply, result.reason);
      return reply.code(201).send(await attachment(entityId));
    },
  );

  app.patch<{ Params: Params; Body: Fields }>(
    '/attachments/:id',
    {
      schema: { params, body: requestSchema(contract, '/attachments/{attachment_id}', 'patch') },
      preHandler: app.requireSession(),
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError) {
        return request.validationError.validationContext === 'params'
          ? notFound(reply)
          : reply.code(400).send({ error: 'invalid_request' });
      }
      const entityId = request.params.id;
      if (!(await known(request, entityId))) return notFound(reply);
      const result = await write(request, { entity: 'attachment', entityId, op: 'upsert', fields: request.body });
      if (result.status === 'rejected') return refuse(reply, result.reason);
      return attachment(entityId);
    },
  );

  app.delete<{ Params: Params }>(
    '/attachments/:id',
    { schema: { params }, preHandler: app.requireSession(), attachValidation: true },
    async (request, reply) => {
      const entityId = request.params.id;
      if (request.validationError || !(await known(request, entityId))) return notFound(reply);
      const result = await write(request, { entity: 'attachment', entityId, op: 'delete', fields: {} });
      if (result.status === 'rejected') return refuse(reply, result.reason);
      return reply.code(204).send();
    },
  );

  const record = (
    entry: { id: string; userId: string; deviceId: string | null; itemId: string; version: Version; at: Date },
    action: 'opened' | 'downloaded',
    where: { documentId: string | null; personIds: string[] | null },
  ) =>
    db.query(
      `insert into access_log (id, user_id, device_id, kind, item_id, owner_id, person_ids, version, action, at,
         received_at)
       values ($1, $2, $3, 'document_file', $4, $5, $6, $7, $8, $9, $10) on conflict (id) do nothing`,
      [
        entry.id,
        entry.userId,
        entry.deviceId,
        entry.itemId,
        where.documentId,
        where.personIds,
        entry.version,
        action,
        entry.at,
        now(),
      ],
    );

  app.get<{ Params: Params; Querystring: { version?: Version; purpose?: 'open' | 'keep_offline' } }>(
    '/attachments/:id/file',
    {
      schema: {
        params,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { version, purpose: { type: 'string', enum: ['open', 'keep_offline'] } },
        },
      },
      attachValidation: true,
      // Um HEAD automático contaria como abertura.
      exposeHeadRoute: false,
      preHandler: app.requireActor(),
    },
    async (request, reply) => {
      if (request.validationError) return notFound(reply);
      const { me, deviceId } = request.actor!;
      const asked = request.query.version ?? 'current';
      const file = await visibleAttachment(db, me, request.params.id, asked);
      const content = file && (await app.files.read(file.sha256));
      if (!content) return notFound(reply);
      // A web não guarda offline: por ela é sempre abrir.
      const keeping = deviceId !== null && request.query.purpose === 'keep_offline';
      // O registro vem antes dos bytes: sem registrar, não sai.
      await record(
        { id: uuidv7(), userId: me.user_id, deviceId, itemId: request.params.id, version: asked, at: now() },
        keeping ? 'downloaded' : 'opened',
        { documentId: file.document_id, personIds: file.person_ids },
      );
      // `attachment`: aberto direto no navegador, baixa em vez de rodar na origem da casa.
      return reply.header('Content-Disposition', 'attachment').type(file.mime).send(content);
    },
  );

  /** Desenha na primeira vez que alguém pede, e guarda junto dos arquivos. */
  const miniature = async (file: AttachmentFile): Promise<Buffer | null> => {
    const stored = file.thumb_sha256 && (await app.files.read(file.thumb_sha256));
    if (stored) return stored;
    const original = await app.files.read(file.sha256);
    const drawn = original && (await thumbnail(original, file.mime));
    if (!drawn) return null;
    const name = createHash('sha256').update(drawn).digest('hex');
    const place = await app.files.stage(name, drawn);
    await transaction(db, async (client) => {
      // A mesma trava da limpeza. Se o arquivo saiu enquanto desenhava, nada é guardado.
      await lockSync(client);
      const kept = await client.query('update blob set thumb_sha256 = $2 where sha256 = $1', [file.sha256, name]);
      await place();
      if (kept.rowCount) return;
      const used = await client.query('select 1 from blob where sha256 = $1 or thumb_sha256 = $1', [name]);
      if (!used.rowCount) await app.files.remove(name);
    });
    return drawn;
  };

  app.get<{ Params: Params; Querystring: { version?: Version } }>(
    '/attachments/:id/thumb',
    {
      schema: { params, querystring: { type: 'object', additionalProperties: false, properties: { version } } },
      attachValidation: true,
      exposeHeadRoute: false,
      preHandler: app.requireActor(),
    },
    async (request, reply) => {
      if (request.validationError) return notFound(reply);
      const file = await visibleAttachment(db, request.actor!.me, request.params.id, request.query.version ?? 'current');
      const content = file && (await miniature(file));
      return content ? reply.type('image/jpeg').send(content) : notFound(reply);
    },
  );

  app.get(
    '/keep-offline',
    { schema: { response: { 200: responseSchema(contract, '/keep-offline', 'get') } }, preHandler: app.requireActor() },
    async (request) => {
      const { me } = request.actor!;
      if (!canSeeDocuments(me)) return [];
      const { rows } = await db.query<SyncRow>(
        `select ${KEEP_OFFLINE_COLUMNS} from keep_offline where user_id = $1 and deleted_at is null order by id`,
        [me.user_id],
      );
      return rows.map((row) => toKeepOffline(row, KEEP_OFFLINE_FIELDS));
    },
  );

  app.post<{ Body: Fields }>(
    '/keep-offline',
    { schema: { body: requestSchema(contract, '/keep-offline', 'post') }, preHandler: app.requireSession() },
    async (request, reply) => {
      const entityId = uuidv7();
      const result = await write(request, { entity: 'keep_offline', entityId, op: 'upsert', fields: request.body });
      if (result.status === 'rejected') return refuse(reply, result.reason);
      const { rows } = await db.query<SyncRow>(`select ${KEEP_OFFLINE_COLUMNS} from keep_offline where id = $1`, [
        entityId,
      ]);
      return reply.code(201).send(toKeepOffline(rows[0]!, KEEP_OFFLINE_FIELDS));
    },
  );

  app.delete<{ Params: Params }>(
    '/keep-offline/:id',
    { schema: { params }, preHandler: app.requireSession(), attachValidation: true },
    async (request, reply) => {
      if (request.validationError) return notFound(reply);
      const entityId = request.params.id;
      // A marca de outra pessoa responde como se não existisse.
      const own = await db.query('select 1 from keep_offline where id = $1 and user_id = $2', [
        entityId,
        request.session!.me.user_id,
      ]);
      if (!own.rowCount) return notFound(reply);
      const result = await write(request, { entity: 'keep_offline', entityId, op: 'delete', fields: {} });
      if (result.status === 'rejected') return refuse(reply, result.reason);
      return reply.code(204).send();
    },
  );

  app.get<{ Params: Params }>(
    '/documents/:id/access-log',
    {
      schema: { params, response: { 200: responseSchema(contract, '/documents/{document_id}/access-log', 'get') } },
      attachValidation: true,
      preHandler: app.requireActor(),
    },
    async (request, reply) => {
      if (request.validationError) return notFound(reply);
      const { me } = request.actor!;
      const owner = await db.query<{ id: string; guardian_user_ids: string[] }>(
        `select p.id, p.guardian_user_ids from document d join person p on p.id = any(d.person_ids)
         where d.id = $1 and d.deleted_at is null`,
        [request.params.id],
      );
      if (!owner.rows.length || !canSeeAccessLog(me, owner.rows)) return notFound(reply);
      const { rows } = await db.query<{
        user_id: string;
        device_name: string | null;
        action: string;
        version: string;
        attachment_name: string | null;
        at: Date;
      }>(
        `select l.user_id, d.name as device_name, l.action, l.version, a.name as attachment_name, l.at
         from access_log l
         left join device d on d.id = l.device_id
         left join attachment a on a.id = l.item_id
         where l.owner_id = $1 order by l.at desc, l.id desc limit $2`,
        [request.params.id, HISTORY],
      );
      return rows.map(({ device_name: device, attachment_name: name, at, ...row }) => ({
        ...row,
        ...(device !== null && { device_name: device }),
        ...(name !== null && { attachment_name: name }),
        at: at.toISOString(),
      }));
    },
  );

  // As aberturas que o celular fez no arquivo que já tinha (docs/05-sync.md).
  app.post<{ Body: Upload }>(
    '/access-log',
    {
      schema: {
        body: requestSchema(contract, '/access-log', 'post'),
        response: { 200: responseSchema(contract, '/access-log', 'post') },
      },
      preHandler: app.requireActor({ deviceOnly: true }),
    },
    async (request, reply) => {
      const { me, deviceId } = request.actor!;
      if (!canSeeDocuments(me)) return reply.code(403).send({ error: 'forbidden' });
      const results: components['schemas']['AccessLogResult']['results'] = [];
      for (const entry of request.body.entries) {
        const told = new Date(entry.at);
        // O contrato aceita `urn:uuid:...` e segundo 60, que o banco não aceita: seria um erro 500
        // e o celular repetiria o lote para sempre.
        if ([entry.id, entry.attachment_id].some((value) => /^urn:/i.test(value)) || !(told.getUTCFullYear() >= 2000)) {
          results.push({ id: entry.id, status: 'rejected' });
          continue;
        }
        // O anexo apagado depois da abertura ainda conta; o que a casa nunca viu, não.
        const { rows } = await db.query<{ document_id: string | null; person_ids: string[] | null }>(
          `select d.id as document_id, d.person_ids from attachment a
           left join document d on d.id = a.owner_id where a.id = $1`,
          [entry.attachment_id],
        );
        const other = await db.query('select 1 from access_log where id = $1 and user_id <> $2', [entry.id, me.user_id]);
        if (!rows[0] || other.rowCount) {
          results.push({ id: entry.id, status: 'rejected' });
          continue;
        }
        // Hora no futuro é relógio errado: vale a da casa.
        const at = told > now() ? now() : told;
        await record(
          { id: entry.id, userId: me.user_id, deviceId, itemId: entry.attachment_id, version: entry.version, at },
          'opened',
          { documentId: rows[0].document_id, personIds: rows[0].person_ids },
        );
        results.push({ id: entry.id, status: 'accepted' });
      }
      return { results };
    },
  );
}
