import type { Me } from '../auth/session.js';
import type { Db } from '../db/pool.js';
import { canSeeDocuments } from './documents.js';
import { canSeeHealth } from './health.js';
import { visiblePersonFields } from './people.js';

type Actor = Pick<Me, 'role'>;

export const canUploadBlob = (actor: Actor): boolean => actor.role !== 'child';

/**
 * O tipo do blob, se quem pede pode baixá-lo pelo hash; senão nulo. Só a foto de uma pessoa, que
 * todo papel vê. O arquivo de documento nunca sai por aqui, só pelo anexo, que registra o acesso.
 */
export async function visibleBlob(db: Db, actor: Actor, sha256: string): Promise<string | null> {
  if (!visiblePersonFields(actor).includes('photo_sha256')) return null;
  const { rows } = await db.query<{ mime: string }>(
    `select b.mime from blob b where b.sha256 = $1
     and exists (select 1 from person p where p.photo_sha256 = b.sha256 and p.deleted_at is null)`,
    [sha256],
  );
  return rows[0]?.mime ?? null;
}

export interface AttachmentFile {
  sha256: string;
  mime: string;
  thumb_sha256: string | null;
  owner_kind: 'document' | 'appointment' | 'exam' | 'vaccination';
  owner_id: string;
  /** Só de arquivo de documento. */
  document_id: string | null;
  person_ids: string[];
}

/**
 * O arquivo de um anexo (o atual ou a versão anterior), se quem pede vê o dono: o documento, ou a
 * saúde da pessoa da consulta ou do exame.
 */
export async function visibleAttachment(
  db: Db,
  actor: Pick<Me, 'role' | 'user_id' | 'person_id'>,
  id: string,
  version: 'current' | 'previous',
): Promise<AttachmentFile | null> {
  const column = version === 'previous' ? 'a.previous_blob_id' : 'a.blob_id';
  const owner = await db.query<{ owner_kind: AttachmentFile['owner_kind']; owner_id: string }>(
    'select owner_kind, owner_id from attachment where id = $1 and deleted_at is null',
    [id],
  );
  const kind = owner.rows[0]?.owner_kind;
  if (!kind) return null;
  if (kind === 'document') {
    if (!canSeeDocuments(actor)) return null;
    const { rows } = await db.query<AttachmentFile>(
      `select b.sha256, b.mime, b.thumb_sha256, a.owner_kind, a.owner_id, d.id as document_id, d.person_ids
       from attachment a
       join document d on d.id = a.owner_id and d.deleted_at is null
       join blob b on b.sha256 = ${column}
       where a.id = $1 and a.deleted_at is null`,
      [id],
    );
    return rows[0] ?? null;
  }
  const { rows } = await db.query<AttachmentFile & { guardian_user_ids: string[] }>(
    `select b.sha256, b.mime, b.thumb_sha256, a.owner_kind, a.owner_id, null::uuid as document_id,
       array[p.id] as person_ids, p.guardian_user_ids
     from attachment a
     join ${kind} v on v.id = a.owner_id and v.deleted_at is null
     join person p on p.id = v.person_id and p.deleted_at is null
     join blob b on b.sha256 = ${column}
     where a.id = $1 and a.deleted_at is null`,
    [id],
  );
  const row = rows[0];
  if (!row || !canSeeHealth(actor, { id: row.person_ids[0]!, guardian_user_ids: row.guardian_user_ids })) return null;
  return { ...row, guardian_user_ids: undefined } as AttachmentFile;
}
