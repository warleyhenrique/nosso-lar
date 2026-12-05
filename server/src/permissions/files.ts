import type { Me } from '../auth/session.js';
import type { Db } from '../db/pool.js';
import { visiblePersonFields } from './people.js';

type Actor = Pick<Me, 'role'>;

export const canUploadBlob = (actor: Actor): boolean => actor.role !== 'child';

/**
 * O tipo do blob, se quem pede pode baixá-lo; senão nulo. Hoje só a foto de uma pessoa, que todo
 * papel vê. Os anexos entram aqui na F1.6.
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
