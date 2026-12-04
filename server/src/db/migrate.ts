import { readdir, readFile } from 'node:fs/promises';
import type { Db } from './pool.js';

const directory = new URL('./migrations/', import.meta.url);
// Número qualquer, só precisa ser o mesmo para a API e o CLI.
const LOCK = 727_001;

/** Roda as migrações que faltam, só para frente. Devolve os nomes das que rodaram. */
export async function migrate(db: Db): Promise<string[]> {
  const files = (await readdir(directory)).filter((file) => file.endsWith('.sql')).sort();
  const client = await db.connect();
  const applied: string[] = [];
  try {
    await client.query('select pg_advisory_lock($1)', [LOCK]);
    await client.query(
      'create table if not exists schema_migration (name text primary key, applied_at timestamptz not null default now())',
    );
    const done = new Set(
      (await client.query<{ name: string }>('select name from schema_migration')).rows.map((row) => row.name),
    );
    for (const file of files.filter((name) => !done.has(name))) {
      const sql = await readFile(new URL(file, directory), 'utf8');
      try {
        await client.query('begin');
        await client.query(sql);
        await client.query('insert into schema_migration (name) values ($1)', [file]);
        await client.query('commit');
      } catch (error) {
        await client.query('rollback');
        throw error;
      }
      applied.push(file);
    }
    return applied;
  } finally {
    await client.query('select pg_advisory_unlock($1)', [LOCK]);
    client.release();
  }
}
