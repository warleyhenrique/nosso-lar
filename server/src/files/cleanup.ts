import type { FastifyBaseLogger } from 'fastify';
import { transaction } from '../db/pool.js';
import type { Db } from '../db/pool.js';
import { lockSync, UNUSED_BLOB } from '../sync/apply.js';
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
        // A miniatura de um arquivo vivo também fica.
        const kept = await client.query('select 1 from blob where sha256 = $1 or thumb_sha256 = $1', [sha256]);
        if (!kept.rowCount) await files.remove(sha256);
      }
    });
  } catch (error) {
    log.warn({ code: (error as NodeJS.ErrnoException).code }, 'não deu para apagar um arquivo');
  }
}

/** Blobs que ninguém usa há mais de 24 h, arquivos sem registro e o histórico de mais de 2 anos. */
export async function sweep(db: Db, files: FileStore, now: Date): Promise<void> {
  const limit = now.getTime() - UNUSED_FOR;
  await transaction(db, async (client) => {
    await lockSync(client);
    await client.query(`delete from blob b where b.created_at < $1 and ${UNUSED_BLOB}`, [new Date(limit)]);
    const oldest = new Date(now);
    oldest.setUTCFullYear(oldest.getUTCFullYear() - 2);
    await client.query('delete from access_log where received_at < $1', [oldest]);
    const { rows } = await client.query<{ sha256: string }>(
      `select sha256 from blob union all select thumb_sha256 from blob where thumb_sha256 is not null`,
    );
    const known = new Set(rows.map((row) => row.sha256));
    // A idade do temporário vem do disco, então se compara com o relógio de verdade.
    for (const sha256 of await files.list(Date.now() - UNUSED_FOR)) {
      if (!known.has(sha256)) await files.remove(sha256);
    }
  });
}
