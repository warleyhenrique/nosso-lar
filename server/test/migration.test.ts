import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTestDb } from './helpers/db.js';

const sql = (name: string) => readFile(new URL(`../src/db/migrations/${name}`, import.meta.url), 'utf8');

let database: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  database = await createTestDb();
});
let extra: Awaited<ReturnType<typeof createTestDb>> | undefined;
afterAll(async () => {
  await extra?.drop();
  await database.drop();
});

it('quem já tinha usuário antes da F1.1 chega aos celulares já pareados', async () => {
  const { db } = await createTestDb().then((other) => {
    extra = other;
    return other;
  });
  for (const name of ['0001_auth.sql', '0002_device.sql', '0003_sync.sql', '0004_push.sql']) {
    await db.query(await sql(name));
  }
  await db.query(
    `insert into person (id, name, created_at, updated_at)
     values ('019c0000-0000-7000-8000-000000000001', 'Ana Souza', now(), now())`,
  );
  await db.query(
    `insert into "user" (id, person_id, login, password_hash, role, created_at, updated_at)
     values ('019c0000-0000-7000-8000-00000000000a', '019c0000-0000-7000-8000-000000000001', 'ana', 'x',
             'admin', now(), now())`,
  );

  await db.query(await sql('0005_family.sql'));
  // A 0006 (foto) roda sobre um banco com gente, e ninguém ganha foto.
  await db.query(await sql('0006_blob.sql'));
  expect((await db.query('select photo_sha256 from person')).rows).toEqual([{ photo_sha256: null }]);

  // A 0007 (listas) roda sobre o mesmo banco: a "Mercado" nasce no registro de mudanças.
  await db.query(await sql('0007_lists.sql'));
  const market = await db.query('select id, name, kind, versions from list');
  expect(market.rows).toMatchObject([{ name: 'Mercado', kind: 'shopping' }]);
  const logged = await db.query("select seq::int as seq, entity_id, fields from change_log where entity = 'list'");
  expect(logged.rows).toHaveLength(1);
  expect(logged.rows[0].entity_id).toBe(market.rows[0].id);
  expect(market.rows[0].versions).toEqual(
    Object.fromEntries(logged.rows[0].fields.map((field: string) => [field, logged.rows[0].seq])),
  );

  const log = await db.query("select seq::int as seq, fields from change_log where entity = 'user'");
  expect(log.rows).toHaveLength(1);
  const { seq, fields } = log.rows[0];
  const user = await db.query('select versions from "user"');
  expect(user.rows[0].versions).toEqual(Object.fromEntries(fields.map((field: string) => [field, seq])));
});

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

it('a 0010 (agenda) roda sobre as etiquetas de fábrica e compara o nome sem acento', async () => {
  const other = await createTestDb();
  try {
    for (const name of ['0001_auth.sql', '0002_device.sql', '0003_sync.sql', '0004_push.sql', '0005_family.sql',
      '0006_blob.sql', '0007_lists.sql', '0008_tasks.sql', '0009_task_recurrence.sql', '0010_agenda.sql']) {
      await other.db.query(await sql(name));
    }
    const { rows } = await other.db.query('select name_key from tag order by name_key');
    expect(rows.map((row) => row.name_key)).toEqual(['casa', 'escola', 'saude', 'trabalho']);
  } finally {
    await other.drop();
  }
});
