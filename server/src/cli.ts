import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { AccountError, createAdmin, normalizeLogin, resetPassword } from './auth/accounts.js';
import type { HashParams } from './auth/password.js';
import { migrate } from './db/migrate.js';
import { createDb } from './db/pool.js';
import type { Db } from './db/pool.js';

const USAGE = `Uso:
  create-admin --login <login> --name "<nome>"
  reset-password --user <login>`;

export async function runCli(
  argv: string[],
  { db, print, hashParams }: { db: Db; print: (line: string) => void; hashParams?: HashParams },
): Promise<void> {
  const [command, ...args] = argv;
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
    await runCli(process.argv.slice(2), { db, print: (line) => console.log(line) });
  } catch (error) {
    console.error(error instanceof AccountError ? error.message : error);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
}
