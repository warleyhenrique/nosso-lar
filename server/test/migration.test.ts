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

it('a 0021 junta a quantidade ao texto sem perder nada, e o script de volta desfaz', async () => {
  const other = await createTestDb();
  try {
    const { db } = other;
    const names = (await readdir(new URL('../src/db/migrations/', import.meta.url))).sort();
    for (const name of names.filter((name) => name < '0021')) await db.query(await sql(name));
    // A "Mercado" da carga inicial, com itens e favoritos da família de exemplo.
    const market = '019c0000-0000-7000-8000-00000000d001';
    const id = (n: number) => `019c0000-0000-7000-8000-0000000021${String(n).padStart(2, '0')}`;
    const item = (n: number, text: string, quantity: string | null, deleted = false) =>
      db.query(
        `insert into list_item (id, list_id, text, text_key, quantity, created_at, updated_at, deleted_at, versions)
         values ($1, $2, $3, tag_key($3), $4, now(), now(), case when $5 then now() end, '{"text": 1}')`,
        [id(n), market, text, quantity, deleted],
      );
    const favorite = (n: number, text: string, quantity: string | null, uses: number) =>
      db.query(
        `insert into list_favorite (id, list_id, text, text_key, quantity, use_count, created_at, updated_at, versions)
         values ($1, $2, $3, tag_key($3), $4, $5, now(), now(), '{"text": 1}')`,
        [id(n), market, text, quantity, uses],
      );
    await item(1, 'Leite', '2');
    await item(2, 'Pão', null);
    await item(3, 'Café', '500 g');
    await item(4, 'Banana', '6', true);
    await favorite(11, 'Leite', '2', 3);
    await favorite(12, 'Leite 2', null, 1);
    await favorite(13, 'Ovos', '12', 5);
    await favorite(14, 'Arroz', null, 2);
    await favorite(15, 'Mel', 'pote', 0);
    await favorite(16, 'Mel pote', '2', 0);

    await db.query(await sql('0021_list_quantity.sql'));

    const items = async () =>
      (await db.query('select id, text, text_key, quantity, versions from list_item order by id')).rows;
    expect(await items()).toMatchObject([
      { text: 'Leite 2', text_key: 'leite 2', quantity: null },
      { text: 'Pão', text_key: 'pao', quantity: null, versions: { text: 1 } },
      { text: 'Café 500 g', text_key: 'cafe 500 g', quantity: null },
      // Apagado não muda.
      { text: 'Banana', quantity: '6', versions: { text: 1 } },
    ]);
    // Cada item mudado vai aos celulares, com o texto e a quantidade nula.
    const itemLog = (await db.query(
      `select seq::int as seq, entity_id, fields from change_log where entity = 'list_item' order by seq`,
    )).rows;
    expect(itemLog.map((row) => [row.entity_id, row.fields])).toEqual([
      [id(1), ['text', 'quantity']],
      [id(3), ['text', 'quantity']],
    ]);
    const [leite, , cafe] = await items();
    expect(leite.versions).toEqual({ text: itemLog[0].seq, quantity: itemLog[0].seq });
    expect(cafe.versions).toEqual({ text: itemLog[1].seq, quantity: itemLog[1].seq });

    const favorites = async () =>
      (await db.query(
        'select id, text, text_key, quantity, use_count, deleted_at is not null as deleted from list_favorite order by id',
      )).rows;
    expect(await favorites()).toMatchObject([
      // "Leite" com "2" ficaria igual a "Leite 2": foi juntado nele, com o uso somado.
      { id: id(11), text: '', deleted: true },
      { id: id(12), text: 'Leite 2', quantity: null, use_count: 4, deleted: false },
      { id: id(13), text: 'Ovos 12', text_key: 'ovos 12', quantity: null, use_count: 5 },
      { id: id(14), text: 'Arroz', use_count: 2 },
      { id: id(15), text: 'Mel pote', quantity: null },
      { id: id(16), text: 'Mel pote 2', quantity: null },
    ]);
    const favoriteLog = (await db.query(
      `select entity_id, op, fields from change_log where entity = 'list_favorite' order by entity_id`,
    )).rows;
    expect(favoriteLog).toEqual([
      { entity_id: id(11), op: 'delete', fields: [] },
      { entity_id: id(12), op: 'upsert', fields: ['use_count'] },
      { entity_id: id(13), op: 'upsert', fields: ['text', 'quantity'] },
      { entity_id: id(15), op: 'upsert', fields: ['text', 'quantity'] },
      { entity_id: id(16), op: 'upsert', fields: ['text', 'quantity'] },
    ]);
    // O de antes fica guardado.
    const backup = (await db.query(
      'select entity, id, text, text_key, quantity, use_count, merged_into from list_quantity_backup order by id',
    )).rows;
    const kept = (entity: string, n: number, text: string, key: string, quantity: string, uses: number | null) =>
      ({ entity, id: id(n), text, text_key: key, quantity, use_count: uses, merged_into: n === 11 ? id(12) : null });
    expect(backup).toEqual([
      kept('list_item', 1, 'Leite', 'leite', '2', null),
      kept('list_item', 3, 'Café', 'cafe', '500 g', null),
      kept('list_favorite', 11, 'Leite', 'leite', '2', 3),
      kept('list_favorite', 13, 'Ovos', 'ovos', '12', 5),
      kept('list_favorite', 15, 'Mel', 'mel', 'pote', 0),
      kept('list_favorite', 16, 'Mel pote', 'mel pote', '2', 0),
    ]);

    // Depois da migração, alguém muda o café e cria um favorito "Ovos".
    await db.query(`update list_item set text = 'Café pilão', text_key = 'cafe pilao' where id = $1`, [id(3)]);
    await favorite(17, 'Ovos', null, 0);

    // Como o `migrate` deixaria a casa.
    await db.query('create table schema_migration (name text primary key, applied_at timestamptz not null default now())');
    await db.query(`insert into schema_migration (name) values ('0021_list_quantity.sql')`);
    const before = (await db.query('select max(seq)::int as seq from change_log')).rows[0].seq as number;
    await db.query(await readFile(new URL('../scripts/revert-0021-list-quantity.sql', import.meta.url), 'utf8'));

    expect(await items()).toMatchObject([
      { text: 'Leite', text_key: 'leite', quantity: '2' },
      { text: 'Pão', quantity: null },
      // Mudado depois: fica como está.
      { text: 'Café pilão', quantity: null },
      { text: 'Banana', quantity: '6' },
    ]);
    expect(await favorites()).toMatchObject([
      // O juntado volta, com o uso de antes, que sai do outro.
      { id: id(11), text: 'Leite', text_key: 'leite', quantity: '2', use_count: 3, deleted: false },
      { id: id(12), text: 'Leite 2', use_count: 1, deleted: false },
      // "Ovos" já é de outro: voltar seria um repetido.
      { id: id(13), text: 'Ovos 12', quantity: null },
      { id: id(14), text: 'Arroz' },
      { id: id(15), text: 'Mel', text_key: 'mel', quantity: 'pote' },
      { id: id(16), text: 'Mel pote', text_key: 'mel pote', quantity: '2' },
      { id: id(17), text: 'Ovos', quantity: null },
    ]);
    // Só o que voltou vai aos celulares, uma mudança para cada um.
    const reverted = (await db.query(
      `select seq::int as seq, entity, entity_id, op, fields from change_log where seq > $1 order by entity, entity_id`,
      [before],
    )).rows;
    expect(reverted.map(({ entity, entity_id, op, fields }) => [entity, entity_id, op, [...fields].sort()])).toEqual([
      ['list_favorite', id(11), 'upsert', ['list_id', 'quantity', 'text', 'use_count']],
      ['list_favorite', id(12), 'upsert', ['use_count']],
      ['list_favorite', id(15), 'upsert', ['quantity', 'text']],
      ['list_favorite', id(16), 'upsert', ['quantity', 'text']],
      ['list_item', id(1), 'upsert', ['quantity', 'text']],
    ]);
    const versions = async (table: string, n: number) =>
      (await db.query(`select versions from ${table} where id = $1`, [id(n)])).rows[0].versions;
    const seqOf = (n: number) => reverted.find((row) => row.entity_id === id(n)).seq;
    expect(await versions('list_item', 1)).toEqual({ text: seqOf(1), quantity: seqOf(1) });
    expect(await versions('list_favorite', 11)).toMatchObject({
      list_id: seqOf(11), text: seqOf(11), quantity: seqOf(11), use_count: seqOf(11),
    });
    expect(await versions('list_favorite', 12)).toMatchObject({ use_count: seqOf(12) });
    expect(await versions('list_favorite', 16)).toMatchObject({ text: seqOf(16), quantity: seqOf(16) });
    expect((await db.query(`select to_regclass('list_quantity_backup') as backup`)).rows).toEqual([{ backup: null }]);
    expect((await db.query('select name from schema_migration')).rows).toEqual([]);

    // E a 0021 pode rodar de novo.
    await db.query(await sql('0021_list_quantity.sql'));
    expect((await items())[0]).toMatchObject({ text: 'Leite 2', quantity: null });
  } finally {
    await other.drop();
  }
});
