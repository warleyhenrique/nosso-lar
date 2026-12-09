import type { Me } from '../auth/session.js';
import type { Db } from '../db/pool.js';
import { canSeeDocuments } from './documents.js';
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
  document_id: string;
  person_ids: string[];
}

/** O arquivo de um anexo (o atual ou a versão anterior), se quem pede vê o documento. */
export async function visibleAttachment(
  db: Db,
  actor: Actor,
  id: string,
  version: 'current' | 'previous',
): Promise<AttachmentFile | null> {
  if (!canSeeDocuments(actor)) return null;
  const column = version === 'previous' ? 'a.previous_blob_id' : 'a.blob_id';
  const { rows } = await db.query<AttachmentFile>(
    `select b.sha256, b.mime, b.thumb_sha256, d.id as document_id, d.person_ids from attachment a
     join document d on d.id = a.owner_id and d.deleted_at is null
     join blob b on b.sha256 = ${column}
     where a.id = $1 and a.deleted_at is null`,
    [id],
  );
  return rows[0] ?? null;
}
