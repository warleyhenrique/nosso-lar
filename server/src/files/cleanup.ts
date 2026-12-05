import type { FastifyBaseLogger } from 'fastify';
import { transaction } from '../db/pool.js';
import type { Db } from '../db/pool.js';
import { lockSync } from '../sync/apply.js';
import type { FileStore } from './store.js';

/** Quanto tempo vive um blob enviado que nada usou. */
const UNUSED_FOR = 24 * 60 * 60_000;

/**
 * Apaga do disco os arquivos que ficaram sem registro. Com a mesma trava do envio, para não tirar
 * um que acabou de voltar. Uma falha aqui não desfaz a gravação: a limpeza tenta de novo.
 */
export async function discardFiles(
  db: Db,
  files: FileStore,
  hashes: readonly string[],
  log: FastifyBaseLogger,
): Promise<void> {
  if (!hashes.length) return;
  try {
    await transaction(db, async (client) => {
      await lockSync(client);
      for (const sha256 of hashes) {
        const kept = await client.query('select 1 from blob where sha256 = $1', [sha256]);
        if (!kept.rowCount) await files.remove(sha256);
      }
    });
  } catch (error) {
    log.warn({ code: (error as NodeJS.ErrnoException).code }, 'não deu para apagar um arquivo');
  }
}

/** Blobs que ninguém usa há mais de 24 h, e arquivos sem registro. */
export async function sweep(db: Db, files: FileStore, now: Date): Promise<void> {
  const limit = now.getTime() - UNUSED_FOR;
  await transaction(db, async (client) => {
    await lockSync(client);
    await client.query(
      `delete from blob b where b.created_at < $1
       and not exists (select 1 from person p where p.photo_sha256 = b.sha256)`,
      [new Date(limit)],
    );
    const { rows } = await client.query<{ sha256: string }>('select sha256 from blob');
    const known = new Set(rows.map((row) => row.sha256));
    // A idade do temporário vem do disco, então se compara com o relógio de verdade.
    for (const sha256 of await files.list(Date.now() - UNUSED_FOR)) {
      if (!known.has(sha256)) await files.remove(sha256);
    }
  });
}
