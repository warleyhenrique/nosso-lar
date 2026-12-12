import { readdir, readFile } from 'node:fs/promises';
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

it('a 0013 roda sobre um banco com foto de perfil, que continua valendo', async () => {
  const other = await createTestDb();
  try {
    const names = (await readdir(new URL('../src/db/migrations/', import.meta.url))).sort();
    for (const name of names.filter((name) => name < '0013')) await other.db.query(await sql(name));
    await other.db.query(
      `insert into blob (sha256, mime, size, width, height, has_metadata, created_at)
       values ($1, 'image/jpeg', 10, 512, 512, false, now())`,
      ['a'.repeat(64)],
    );
    await other.db.query(await sql('0013_attachments.sql'));
    expect((await other.db.query('select mime, width from blob')).rows).toEqual([{ mime: 'image/jpeg', width: 512 }]);
    // O PDF não tem medidas; a foto continua precisando delas.
    const insert = (mime: string, sha: string) =>
      other.db.query('insert into blob (sha256, mime, size, has_metadata, created_at) values ($1, $2, 1, false, now())', [
        sha.repeat(64),
        mime,
      ]);
    await insert('application/pdf', 'b');
    await expect(insert('image/png', 'c')).rejects.toThrow();
  } finally {
    await other.drop();
  }
});

it('a 0015 passa a pessoa de cada documento para a lista e leva o campo aos celulares', async () => {
  const other = await createTestDb();
  try {
    const names = (await readdir(new URL('../src/db/migrations/', import.meta.url))).sort();
    for (const name of names.filter((name) => name < '0015')) await other.db.query(await sql(name));
    const person = '019c0000-0000-7000-8000-000000000001';
    const user = '019c0000-0000-7000-8000-000000000002';
    const alive = '019c0000-0000-7000-8000-0000000000a1';
    const gone = '019c0000-0000-7000-8000-0000000000a2';
    const type = '019c0000-0000-7000-8000-00000000d002';
    await other.db.query(
      `insert into person (id, name, created_at, updated_at) values ($1, 'Ana Souza', now(), now())`,
      [person],
    );
    await other.db.query(
      `insert into "user" (id, person_id, login, password_hash, role, created_at, updated_at)
       values ($1, $2, 'ana', 'x', 'admin', now(), now())`,
      [user, person],
    );
    await other.db.query(
      `insert into document (id, person_id, type_id, versions, created_at, updated_at)
       values ($1, $2, $3, '{"person_id": 1}', now(), now())`,
      [alive, person, type],
    );
    await other.db.query(`insert into document (id, versions, created_at, updated_at, deleted_at)
       values ($1, '{}', now(), now(), now())`, [gone]);
    await other.db.query(
      `insert into change_log (entity, entity_id, op, fields, at) values ('document', $1, 'upsert', array['person_id'], now())`,
      [alive],
    );
    await other.db.query(
      `insert into access_log (id, user_id, kind, item_id, owner_id, person_id, version, action, at, received_at)
       values ($1, $2, 'document_file', $1, $3, $4, 'current', 'opened', now(), now())`,
      ['019c0000-0000-7000-8000-0000000000b1', user, alive, person],
    );
    await other.db.query(await sql('0015_document_people.sql'));

    const documents = (await other.db.query('select id, person_ids, versions from document order by id')).rows;
    expect(documents[0]).toMatchObject({ id: alive, person_ids: [person] });
    expect(documents[0].versions).toHaveProperty('person_ids');
    expect(documents[0].versions).not.toHaveProperty('person_id');
    // A marca de exclusão fica sem conteúdo.
    expect(documents[1]).toMatchObject({ id: gone, person_ids: [] });
    const log = (await other.db.query(`select fields from change_log where entity = 'document'`)).rows;
    expect(log.length).toBeGreaterThan(0);
    expect(log.every((row) => row.fields.length === 1 && row.fields[0] === 'person_ids')).toBe(true);
    expect((await other.db.query('select person_ids from access_log')).rows).toEqual([{ person_ids: [person] }]);
    // Documento vivo sem pessoa não passa mais.
    await expect(
      other.db.query(`insert into document (id, type_id, versions, created_at, updated_at)
         values ('019c0000-0000-7000-8000-0000000000a3', $1, '{}', now(), now())`, [type]),
    ).rejects.toThrow();
  } finally {
    await other.drop();
  }
});

it('a 0020 só acrescenta o aviso de origem: a tarefa antiga continua como estava', async () => {
  const other = await createTestDb();
  try {
    const names = (await readdir(new URL('../src/db/migrations/', import.meta.url))).sort();
    for (const name of names.filter((name) => name < '0020')) await other.db.query(await sql(name));
    const id = '019c0000-0000-7000-8000-0000000000c1';
    await other.db.query(
      `insert into task (id, title, versions, created_at, updated_at) values ($1, 'Levar o lixo', '{"title": 1}', now(), now())`,
      [id],
    );
    await other.db.query(await sql('0020_task_source.sql'));
    const { rows } = await other.db.query('select title, versions, source_kind, source_id, health_person_id from task');
    expect(rows).toEqual([
      { title: 'Levar o lixo', versions: { title: 1 }, source_kind: null, source_id: null, health_person_id: null },
    ]);
    // Um sem o outro não passa.
    await expect(other.db.query(`update task set source_kind = 'exam'`)).rejects.toThrow();
  } finally {
    await other.drop();
  }
});
