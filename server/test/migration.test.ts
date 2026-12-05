import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTestDb } from './helpers/db.js';

const sql = (name: string) => readFile(new URL(`../src/db/migrations/${name}`, import.meta.url), 'utf8');

let database: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  database = await createTestDb();
});
afterAll(() => database.drop());

it('quem já existia antes do sync entra no registro de mudanças, com versões', async () => {
  const { db } = database;
  await db.query(await sql('0001_auth.sql'));
  await db.query(await sql('0002_device.sql'));
  await db.query(
    `insert into person (id, name, color, created_at, updated_at) values
       ('019c0000-0000-7000-8000-000000000001', 'Ana Souza', 'person.1', now(), now()),
       ('019c0000-0000-7000-8000-000000000002', 'Bruno Souza', 'person.2', now(), now())`,
  );

  await db.query(await sql('0003_sync.sql'));

  const log = await db.query('select seq::int as seq, entity_id, op from change_log order by seq');
  expect(log.rows.map((row) => row.op)).toEqual(['upsert', 'upsert']);
  const people = await db.query('select id, versions from person order by name');
  for (const person of people.rows) {
    const { seq } = log.rows.find((row) => row.entity_id === person.id);
    expect(person.versions).toEqual({ name: seq, nickname: seq, color: seq, lives_here: seq });
  }
});
