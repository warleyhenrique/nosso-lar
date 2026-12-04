import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { inject } from 'vitest';
import { createDb } from '../../src/db/pool.js';

/** Parâmetros leves de Argon2, só para os testes irem rápido. */
export const FAST_HASH = { memory: 64, passes: 1, parallelism: 1 };

/** Um banco novo e vazio por arquivo de teste. */
export async function createTestDb() {
  const base = inject('databaseUrl');
  const name = `lar_test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: base });
  await admin.connect();
  await admin.query(`create database ${name}`);
  const url = new URL(base);
  url.pathname = `/${name}`;
  const db = createDb(url.href);
  return {
    db,
    async drop() {
      await db.end();
      await admin.query(`drop database ${name} with (force)`);
      await admin.end();
    },
  };
}
