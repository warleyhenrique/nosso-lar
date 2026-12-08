import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { ApkError } from './app-release/apk.js';
import { MAX_APK_SIZE, publishApk } from './app-release/publish.js';
import { AccountError, createAdmin, normalizeLogin, resetPassword } from './auth/accounts.js';
import type { HashParams } from './auth/password.js';
import { migrate } from './db/migrate.js';
import { createDb } from './db/pool.js';
import type { Db } from './db/pool.js';

const USAGE = `Uso:
  create-admin --login <login> --name "<nome>"
  reset-password --user <login>
  publish-apk <arquivo | ->`;

/** O contêiner não enxerga os arquivos do servidor: o APK vem pela entrada padrão. */
async function readAll(input: AsyncIterable<Buffer>): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of input) {
    size += chunk.length;
    if (size > MAX_APK_SIZE) throw new ApkError('O APK passa de 200 MB.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function runCli(
  argv: string[],
  {
    db,
    print,
    hashParams,
    filesDir,
    certSha256,
    stdin = process.stdin,
  }: {
    db: Db;
    print: (line: string) => void;
    hashParams?: HashParams;
    filesDir?: string;
    /** Trocados nos testes. */
    certSha256?: string;
    stdin?: AsyncIterable<Buffer>;
  },
): Promise<void> {
  const [command, ...args] = argv;
  if (command === 'publish-apk' && args.length === 1) {
    if (!filesDir) throw new AccountError('Falta a variável LAR_FILES_DIR.');
    const apk = args[0] === '-' ? await readAll(stdin) : await readFile(args[0]!);
    const info = await publishApk(db, filesDir, apk, { ...(certSha256 && { certSha256 }) });
    print(`Publicada a versão ${info.versionName} (${info.versionCode}).`);
    return;
  }
  const { values } = parseArgs({
    args,
    options: { login: { type: 'string' }, name: { type: 'string' }, user: { type: 'string' } },
  });

  let password: string;
  if (command === 'create-admin' && values.login && values.name) {
    password = await createAdmin(db, { login: values.login, name: values.name }, hashParams);
    print('Admin criado.');
  } else if (command === 'reset-password' && values.user) {
    password = await resetPassword(db, normalizeLogin(values.user), hashParams);
    print('Senha redefinida. As sessões web dessa pessoa foram encerradas.');
  } else {
    throw new AccountError(USAGE);
  }
  print(`Senha temporária (aparece só agora): ${password}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Falta a variável DATABASE_URL.');
  const db = createDb(url);
  try {
    await migrate(db);
    await runCli(process.argv.slice(2), {
      db,
      print: (line) => console.log(line),
      ...(process.env.LAR_FILES_DIR && { filesDir: process.env.LAR_FILES_DIR }),
    });
  } catch (error) {
    console.error(error instanceof AccountError || error instanceof ApkError ? error.message : error);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
}
