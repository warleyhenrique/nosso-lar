import { createHash } from 'node:crypto';
import { mkdir, open, readdir, rename, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { transaction } from '../db/pool.js';
import type { Db } from '../db/pool.js';
import { ApkError, readApk } from './apk.js';
import type { ApkInfo } from './apk.js';
import { APP_PACKAGE, RELEASE_CERT_SHA256 } from './signer.js';

export const MAX_APK_SIZE = 200 * 1024 * 1024;

export interface Release {
  version_code: number;
  version_name: string;
  sha256: string;
  size_bytes: number;
  published_at: Date;
}

/**
 * Fora da organização por hash do `FileStore`: a limpeza apaga o que não está em `blob`.
 * Entra no backup junto com o resto da pasta de arquivos.
 */
export const apkPath = (filesDir: string, sha256: string): string => join(filesDir, 'app', `${sha256}.apk`);

export async function latestRelease(db: Pick<Db, 'query'>): Promise<Release | null> {
  const { rows } = await db.query<{
    version_code: string;
    version_name: string;
    sha256: string;
    size_bytes: string;
    published_at: Date;
  }>(
    `select version_code, version_name, sha256, size_bytes, published_at
     from app_release order by version_code desc limit 1`,
  );
  const row = rows[0];
  return row
    ? { ...row, version_code: Number(row.version_code), size_bytes: Number(row.size_bytes) }
    : null;
}

/** Confere o APK, guarda o arquivo e registra a versão. O anterior sai do disco. */
export async function publishApk(
  db: Db,
  filesDir: string,
  apk: Buffer,
  { certSha256 = RELEASE_CERT_SHA256, now = new Date() } = {},
): Promise<ApkInfo> {
  if (apk.length > MAX_APK_SIZE) throw new ApkError('O APK passa de 200 MB.');
  const info = readApk(apk);
  if (info.certSha256 !== certSha256) throw new ApkError('O APK não foi assinado com a chave do Nosso Lar.');
  if (info.packageName !== APP_PACKAGE) throw new ApkError(`O APK é de outro app (${info.packageName}).`);

  const sha256 = createHash('sha256').update(apk).digest('hex');
  const folder = join(filesDir, 'app');
  await transaction(db, async (client) => {
    // Duas publicações ao mesmo tempo não se atravessam.
    await client.query('lock table app_release in exclusive mode');
    const current = await latestRelease(client);
    // O mesmo APK de novo só serve para repor um arquivo que sumiu (uma restauração, por exemplo).
    const missing =
      current?.sha256 === sha256 && !(await stat(apkPath(filesDir, sha256)).catch(() => null));
    if (current && info.versionCode <= current.version_code && !missing) {
      throw new ApkError(
        `A versão ${info.versionCode} não é mais nova que a publicada (${current.version_code}).`,
      );
    }
    await mkdir(folder, { recursive: true });
    const temporary = join(folder, `${sha256}.tmp`);
    const file = await open(temporary, 'w', 0o600);
    try {
      await file.writeFile(apk);
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, apkPath(filesDir, sha256));
    if (!missing) {
      await client.query(
        `insert into app_release (version_code, version_name, sha256, size_bytes, cert_sha256, published_at)
         values ($1, $2, $3, $4, $5, $6)`,
        [info.versionCode, info.versionName, sha256, apk.length, info.certSha256, now],
      );
    }
  });
  await dropOld(db, filesDir);
  return info;
}

/**
 * Só depois de gravado: até aqui o anterior ainda era o que os celulares baixavam. Com a mesma
 * trava, para não apagar o de uma publicação que veio logo atrás. Falhar aqui não desfaz nada.
 */
async function dropOld(db: Db, filesDir: string): Promise<void> {
  const folder = join(filesDir, 'app');
  try {
    await transaction(db, async (client) => {
      await client.query('lock table app_release in exclusive mode');
      const keep = `${(await latestRelease(client))?.sha256}.apk`;
      for (const name of await readdir(folder)) {
        if (name !== keep) await unlink(join(folder, name));
      }
    });
  } catch (error) {
    console.warn(`Não deu para apagar o APK anterior (${(error as NodeJS.ErrnoException).code}).`);
  }
}
