// Arquivos dos documentos (F1.6b): critérios 1, 5, 6, 7 e 9 de docs/modulos/documentos.md, as linhas
// "Documentos e seus arquivos", "Manter offline" e "Histórico de acesso" de docs/02-permissoes.md, os
// cenários 32 a 41 de docs/05-sync.md no lado da casa e a limpeza dos arquivos.
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { uuidv7 } from '../src/db/uuid.js';
import { discardFiles, sweep } from '../src/files/cleanup.js';
import { makeThumbnail } from '../src/files/thumbs.js';
import type { Thumbnailer } from '../src/files/thumbs.js';
import { createTestDb } from './helpers/db.js';
import { addPerson, addUser, seedDocumentTypes, TYPES } from './helpers/family.js';
import { NOW, openHouse } from './helpers/house.js';
import { jpeg, pdf, sha256 } from './helpers/images.js';
import type { SyncClient } from './helpers/sync-client.js';

type Headers = Record<string, string>;
type Json = Record<string, unknown> & { id: string };
type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'HEAD';

const HOUR = 60 * 60_000;
/** Miniatura de mentira: diferente para cada arquivo. */
const fakeThumbnail: Thumbnailer = async (content) => Buffer.from(`miniatura de ${sha256(content)}`);

let database: Awaited<ReturnType<typeof createTestDb>>;
let house: Awaited<ReturnType<typeof openHouse>>;
let web: Headers;
let brunoWeb: Headers;
let ana: SyncClient;
let bruno: SyncClient;
let anaAuth: Headers;
let brunoAuth: Headers;
let people: { ana: string; bruno: string; davi: string; helena: string };

beforeAll(async () => {
  database = await createTestDb();
  await migrate(database.db);
});
afterAll(async () => {
  await house.app.close();
  await database.drop();
});
beforeEach(async () => {
  await house?.app.close();
  house = await openHouse(database.db, { thumbnail: fakeThumbnail });
  await seedDocumentTypes(database.db);
  web = await house.web('ana');
  brunoWeb = await house.web('bruno');
  const first = await house.phone(house.ana);
  const second = await house.phone(house.bruno);
  [ana, anaAuth, bruno, brunoAuth] = [first.client, first.auth, second.client, second.auth];
  people = {
    ana: await personOf(house.ana),
    bruno: await personOf(house.bruno),
    davi: await addPerson(database.db, { name: 'Davi Souza', guardian_user_ids: [house.ana, house.bruno] }),
    helena: await addPerson(database.db, { name: 'Helena Prado', guardian_user_ids: [house.ana] }),
  };
});

const personOf = async (userId: string) =>
  (await database.db.query('select person_id from "user" where id = $1', [userId])).rows[0].person_id as string;

const call = (method: Method, url: string, payload?: object, headers = web) =>
  house.app.inject({ method, url: `/api/v1${url}`, headers, ...(payload && { payload }) });

const create = async (url: string, payload: object, headers = web) => {
  const response = await call('POST', url, payload, headers);
  expect(response.statusCode, response.body).toBe(201);
  return response.json() as Json;
};

const upload = async (content: Buffer, headers = web) => {
  const hash = sha256(content);
  const response = await house.app.inject({
    method: 'PUT',
    url: `/api/v1/blobs/${hash}`,
    headers: { ...headers, 'x-requested-with': 'lar', 'content-type': 'application/octet-stream' },
    payload: content,
  });
  return { hash, status: response.statusCode, body: response.body };
};

const document = (personId = people.ana, headers = web) =>
  create('/documents', { person_ids: [personId], type_id: TYPES.cnh }, headers);

/** Documento com um arquivo, pela web. */
const withFile = async (content = pdf(), personId = people.ana) => {
  const owner = await document(personId);
  const { hash } = await upload(content);
  const attached = await create('/attachments', {
    owner_kind: 'document',
    owner_id: owner.id,
    blob_id: hash,
    name: 'cnh-ana.pdf',
  });
  return { document: owner, attachment: attached, hash };
};

const file = (id: string, headers = web, query = '') => call('GET', `/attachments/${id}/file${query}`, undefined, headers);
const thumb = (id: string, headers = web, query = '') =>
  call('GET', `/attachments/${id}/thumb${query}`, undefined, headers);

const stored = async (hash: string) => (await house.app.files.read(hash)) !== null;
const blob = async (hash: string) =>
  (await database.db.query('select * from blob where sha256 = $1', [hash])).rows[0] as
    | { thumb_sha256: string | null; mime: string; width: number | null }
    | undefined;
const later = (hours: number) => sweep(database.db, house.app.files, new Date(NOW + hours * HOUR));
const history = async () =>
  (await database.db.query('select * from access_log order by at, id')).rows as Array<Record<string, unknown>>;

const childPhone = async () => {
  const userId = await addUser(database.db, 'clara');
  const phone = await house.phone(userId);
  await database.db.query(`update "user" set role = 'child' where id = $1`, [userId]);
  return { ...phone, userId };
};

const attachFields = (ownerId: string, blobId: string) => ({
  owner_kind: 'document',
  owner_id: ownerId,
  blob_id: blobId,
  name: 'rg.pdf',
});

describe('envio e tipo', () => {
  it('guarda PDF sem largura nem altura', async () => {
    const first = await upload(pdf());
    expect([first.status, (await upload(pdf())).status]).toEqual([201, 200]);
    expect(await blob(first.hash)).toMatchObject({ mime: 'application/pdf', width: null });
  });

  it('o tipo sai do conteúdo, e PDF grande demais é recusado', async () => {
    expect((await upload(Buffer.from('MZ programa chamado contrato.pdf'))).body).toContain('unsupported_type');
    const big = Buffer.concat([pdf(), Buffer.alloc(20 * 1024 * 1024)]);
    expect((await upload(big)).status).toBe(413);
  });

  it('PDF não serve de foto de perfil', async () => {
    const { hash } = await upload(pdf());
    const response = await call('PATCH', `/people/${people.ana}`, { photo_sha256: hash });
    expect(response.statusCode).toBe(400);
  });
});

describe('anexo', () => {
  it('a casa preenche tipo, tamanho e posição', async () => {
    const { document: owner, attachment } = await withFile();
    expect(attachment).toMatchObject({ mime: 'application/pdf', size: pdf().length, position: 0 });
    const second = await upload(pdf(2));
    expect(await create('/attachments', attachFields(owner.id, second.hash))).toMatchObject({ position: 1 });
  });

  it('recusa arquivo que a casa não tem, documento que não existe e mudança de dono', async () => {
    const { document: owner, attachment, hash } = await withFile();
    const other = await document(people.bruno);
    const unknown = sha256(pdf(9));
    expect((await call('POST', '/attachments', attachFields(owner.id, unknown))).statusCode).toBe(400);
    expect((await call('POST', '/attachments', attachFields(uuidv7(), hash))).statusCode).toBe(400);
    expect((await call('PATCH', `/attachments/${attachment.id}`, { owner_id: other.id })).statusCode).toBe(400);
    expect((await call('PATCH', `/attachments/${attachment.id}`, { mime: 'image/png' })).statusCode).toBe(400);
    expect((await call('PATCH', `/attachments/${attachment.id}`, { previous_blob_id: hash })).statusCode).toBe(400);
  });

  it('Bruno cria offline o documento de Davi com foto; chega à Ana e à web (critério 1, cenário 32)', async () => {
    const photo = jpeg({ width: 1200, height: 800 });
    const owner = bruno.create({ person_ids: [people.davi], type_id: TYPES.cnh, number: '12.345' }, 'document');
    const attached = bruno.create(attachFields(owner, sha256(photo)), 'attachment');
    await upload(photo, brunoAuth);
    expect((await bruno.sync()).map((result) => result.status)).toEqual(['accepted', 'accepted']);
    await ana.sync();
    expect(ana.rows.get(attached)!.values).toMatchObject({ owner_id: owner, mime: 'image/jpeg', size: photo.length });
    expect((await call('GET', `/attachments?owner_id=${owner}`)).json()).toMatchObject([{ id: attached }]);
    expect((await file(attached, anaAuth)).rawPayload).toEqual(photo);
  });

  it('o anexo cujo arquivo não chegou é recusado; os dados do documento ficam (cenário 33)', async () => {
    const owner = ana.create({ person_ids: [people.ana], type_id: TYPES.cnh }, 'document');
    ana.create(attachFields(owner, sha256(pdf(5))), 'attachment');
    expect((await ana.sync()).map((result) => result.status)).toEqual(['accepted', 'rejected']);
  });

  it('mais de 24 h entre o arquivo e o anexo: o HEAD renova o prazo (cenário 34)', async () => {
    const { hash } = await upload(pdf());
    house.clock.now = NOW + 30 * HOUR;
    expect((await call('HEAD', `/blobs/${hash}`, undefined, anaAuth)).statusCode).toBe(200);
    await later(31);
    expect(await stored(hash)).toBe(true);
    // A sessão web expirou nessas 31 h.
    web = await house.web('ana');
    const owner = await document();
    await create('/attachments', attachFields(owner.id, hash));
  });

  it('apagado o documento, o anexo que esperava recebe `deleted` (cenário 40)', async () => {
    const owner = await document();
    await ana.sync();
    const { hash } = await upload(pdf());
    ana.create(attachFields(owner.id, hash), 'attachment');
    await call('DELETE', `/documents/${owner.id}`);
    expect((await ana.sync()).map((result) => result.reason)).toEqual(['deleted']);
  });
});

describe('casos que travariam ou perderiam algo', () => {
  it('posição grande demais é recusada, sem erro 500', async () => {
    const { attachment } = await withFile();
    ana.change(attachment.id, { position: 3_000_000_000 }, 'attachment');
    expect((await ana.sync()).map((result) => result.reason)).toEqual(['invalid']);
  });

  it('tirar um anexo e pôr o mesmo arquivo em outro: recusa, e o reenvio do arquivo resolve', async () => {
    const { attachment, hash } = await withFile();
    const other = await document(people.bruno);
    await ana.sync();
    ana.remove(attachment.id, 'attachment');
    const moved = ana.create(attachFields(other.id, hash), 'attachment');
    const batch = ana.pending;
    expect((await ana.send(batch)).json().results.map((result: { status: string }) => result.status)).toEqual([
      'accepted',
      'rejected',
    ]);
    await upload(pdf(), anaAuth);
    // A mudança recusada não é lembrada: o mesmo `change_id` vale agora.
    expect((await ana.send([batch[1]!])).json().results[0].status).toBe('accepted');
    expect((await file(moved)).statusCode).toBe(200);
  });

  it('apagar a versão anterior sem ter visto a troca do outro não apaga nada', async () => {
    const { attachment, hash: original } = await withFile();
    await call('PATCH', `/attachments/${attachment.id}`, { blob_id: (await upload(pdf(2))).hash });
    await bruno.sync();
    // Ana troca de novo: a anterior agora é o arquivo 2, que Bruno viu como atual.
    await call('PATCH', `/attachments/${attachment.id}`, { blob_id: (await upload(pdf(3))).hash });
    bruno.change(attachment.id, { previous_blob_id: null }, 'attachment');
    expect((await bruno.sync()).map((result) => result.reason)).toEqual(['invalid']);
    expect([await stored(original), await stored(sha256(pdf(2)))]).toEqual([false, true]);
    // Vista a troca, apaga.
    bruno.change(attachment.id, { previous_blob_id: null }, 'attachment');
    expect((await bruno.sync()).map((result) => result.status)).toEqual(['accepted']);
    expect(await stored(sha256(pdf(2)))).toBe(false);
  });

  it('trocar e apagar a anterior sem ver o resultado da troca não apaga o arquivo trocado', async () => {
    const { attachment, hash: original } = await withFile();
    await ana.sync();
    const next = (await upload(pdf(2), anaAuth)).hash;
    ana.change(attachment.id, { blob_id: next }, 'attachment');
    // O celular ainda mostra como anterior o que havia antes da troca: não o que a casa apagaria.
    ana.change(attachment.id, { previous_blob_id: null }, 'attachment');
    expect((await ana.sync()).map((result) => result.status)).toEqual(['accepted', 'rejected']);
    expect(await stored(original)).toBe(true);
  });

  it('tirar um arquivo apaga o atual, a versão anterior e a miniatura', async () => {
    const { attachment, hash: first } = await withFile();
    const second = (await upload(pdf(2))).hash;
    await call('PATCH', `/attachments/${attachment.id}`, { blob_id: second });
    await thumb(attachment.id);
    const miniature = (await blob(second))!.thumb_sha256!;
    expect((await call('DELETE', `/attachments/${attachment.id}`)).statusCode).toBe(204);
    expect([await stored(first), await stored(second), await stored(miniature)]).toEqual([false, false, false]);
  });

  it('a miniatura sai mesmo quando o arquivo fica por ser foto de perfil', async () => {
    const { hash } = await upload(jpeg());
    await call('PATCH', `/people/${people.ana}`, { photo_sha256: hash });
    const owner = await document();
    const attached = await create('/attachments', attachFields(owner.id, hash));
    await thumb(attached.id);
    const miniature = (await blob(hash))!.thumb_sha256!;
    await call('DELETE', `/attachments/${attached.id}`);
    expect([await stored(hash), await stored(miniature)]).toEqual([true, false]);
    expect((await blob(hash))!.thumb_sha256).toBeNull();
  });
});

describe('versão anterior (critério 6)', () => {
  it('trocar guarda a atual; trocar de novo deixa só a imediatamente anterior', async () => {
    const { attachment, hash: first } = await withFile();
    const second = (await upload(pdf(2))).hash;
    const third = (await upload(pdf(3))).hash;

    const once = await call('PATCH', `/attachments/${attachment.id}`, { blob_id: second });
    expect(once.json()).toMatchObject({ blob_id: second, previous_blob_id: first });
    expect(once.json().replaced_at).toBe(new Date(NOW).toISOString());
    expect((await file(attachment.id, web, '?version=previous')).rawPayload).toEqual(pdf());

    const twice = await call('PATCH', `/attachments/${attachment.id}`, { blob_id: third });
    expect(twice.json()).toMatchObject({ blob_id: third, previous_blob_id: second });
    expect([await stored(first), await blob(first)]).toEqual([false, undefined]);
  });

  it('apagar a versão anterior tira o arquivo', async () => {
    const { attachment, hash: first } = await withFile();
    await call('PATCH', `/attachments/${attachment.id}`, { blob_id: (await upload(pdf(2))).hash });
    const response = await call('PATCH', `/attachments/${attachment.id}`, { previous_blob_id: null });
    expect(response.json()).not.toHaveProperty('previous_blob_id');
    expect(response.json()).not.toHaveProperty('replaced_at');
    expect(await stored(first)).toBe(false);
    expect((await file(attachment.id, web, '?version=previous')).statusCode).toBe(404);
  });

  it('voltar para o arquivo anterior troca os dois de lugar, sem perder nenhum', async () => {
    const { attachment, hash: first } = await withFile();
    const second = (await upload(pdf(2))).hash;
    await call('PATCH', `/attachments/${attachment.id}`, { blob_id: second });
    const back = await call('PATCH', `/attachments/${attachment.id}`, { blob_id: first });
    expect(back.json()).toMatchObject({ blob_id: first, previous_blob_id: second });
    expect([await stored(first), await stored(second)]).toEqual([true, true]);
  });

  it('duas trocas sem rede: fica a última e a anterior é a primeira (cenário 38)', async () => {
    const { attachment, hash: original } = await withFile();
    await ana.sync();
    await bruno.sync();
    const fromAna = (await upload(pdf(2), anaAuth)).hash;
    const fromBruno = (await upload(pdf(3), brunoAuth)).hash;
    ana.change(attachment.id, { blob_id: fromAna }, 'attachment');
    bruno.change(attachment.id, { blob_id: fromBruno }, 'attachment');
    await ana.sync();
    await bruno.sync();
    await ana.sync();
    for (const client of [ana, bruno]) {
      expect(client.rows.get(attachment.id)!.values).toMatchObject({ blob_id: fromBruno, previous_blob_id: fromAna });
    }
    expect(await stored(original)).toBe(false);
  });
});

describe('limpeza dos arquivos', () => {
  it('depois de 25 h ficam o atual, a versão anterior e a miniatura; o sem uso sai', async () => {
    const { attachment, hash: first } = await withFile();
    const second = (await upload(pdf(2))).hash;
    await call('PATCH', `/attachments/${attachment.id}`, { blob_id: second });
    expect((await thumb(attachment.id)).statusCode).toBe(200);
    const unused = (await upload(pdf(3))).hash;
    const miniature = (await blob(second))!.thumb_sha256!;

    await later(25);

    expect([await stored(first), await stored(second), await stored(miniature)]).toEqual([true, true, true]);
    expect(await blob(first)).toBeDefined();
    expect([await stored(unused), await blob(unused)]).toEqual([false, undefined]);
  });

  it('apagar o documento tira os arquivos na hora, com a miniatura e o lembrete (critério 7, cenário 39)', async () => {
    const owner = await create('/documents', { person_ids: [people.bruno], type_id: TYPES.cnh, expires_on: '2027-07-20' });
    const first = (await upload(pdf())).hash;
    const attachment = await create('/attachments', attachFields(owner.id, first));
    const second = (await upload(pdf(2))).hash;
    await call('PATCH', `/attachments/${attachment.id}`, { blob_id: second });
    await thumb(attachment.id);
    const miniature = (await blob(second))!.thumb_sha256!;
    await create('/keep-offline', { attachment_id: attachment.id });
    await ana.sync();
    await bruno.sync();

    expect((await call('DELETE', `/documents/${owner.id}`)).statusCode).toBe(204);

    expect([await stored(first), await stored(second), await stored(miniature)]).toEqual([false, false, false]);
    expect((await database.db.query('select 1 from blob')).rowCount).toBe(0);
    await ana.sync();
    await bruno.sync();
    expect([ana.rows.has(attachment.id), bruno.rows.has(attachment.id), ana.rows.has(owner.id)]).toEqual([
      false,
      false,
      false,
    ]);
    const alive = await database.db.query(
      `select 1 from keep_offline where deleted_at is null
       union all select 1 from reminder where deleted_at is null`,
    );
    expect(alive.rowCount).toBe(0);
  });

  it('apagar o documento pelo celular também tira o arquivo do disco', async () => {
    const { document: owner, hash } = await withFile();
    await ana.sync();
    ana.remove(owner.id, 'document');
    await ana.sync();
    expect(await stored(hash)).toBe(false);
  });

  it('apagar a pessoa leva os arquivos dos documentos dela', async () => {
    const { hash } = await withFile(pdf(), people.davi);
    expect((await call('DELETE', `/people/${people.davi}`)).statusCode).toBe(204);
    expect(await stored(hash)).toBe(false);
  });

  it('o mesmo arquivo em dois documentos é um só, e apagar um mantém o outro (critério 9, cenário 41)', async () => {
    const one = await withFile(pdf(), people.ana);
    const two = await withFile(pdf(), people.bruno);
    expect((await database.db.query('select 1 from blob')).rowCount).toBe(1);
    await thumb(one.attachment.id);
    const miniature = (await blob(one.hash))!.thumb_sha256!;
    await call('DELETE', `/documents/${one.document.id}`);
    expect([await stored(one.hash), await stored(miniature)]).toEqual([true, true]);
    expect((await file(two.attachment.id)).statusCode).toBe(200);
  });

  it('a foto de perfil que também é anexo não sai ao tirar a foto', async () => {
    const photo = jpeg();
    const { hash } = await upload(photo);
    await call('PATCH', `/people/${people.ana}`, { photo_sha256: hash });
    const owner = await document();
    await create('/attachments', attachFields(owner.id, hash));
    await call('PATCH', `/people/${people.ana}`, { photo_sha256: null });
    await later(25);
    expect(await stored(hash)).toBe(true);
  });

  it('discardFiles não apaga a miniatura de um arquivo vivo', async () => {
    const { attachment, hash } = await withFile();
    await thumb(attachment.id);
    const miniature = (await blob(hash))!.thumb_sha256!;
    await discardFiles(database.db, house.app.files, [miniature, hash], house.app.log);
    expect([await stored(hash), await stored(miniature)]).toEqual([true, true]);
  });

  it('o histórico com mais de 2 anos sai', async () => {
    const { attachment } = await withFile();
    await file(attachment.id);
    await later(24 * 700);
    expect(await history()).toHaveLength(1);
    await later(24 * 740);
    expect(await history()).toHaveLength(0);
  });
});

describe('histórico de acesso', () => {
  it('Bruno abre pelo celular e pela web, e fica registrado quem, de onde e quando (critério 5)', async () => {
    const { document: owner, attachment } = await withFile();
    await file(attachment.id, brunoAuth);
    house.clock.now = NOW + 60_000;
    await file(attachment.id, brunoWeb);
    const entries = (await call('GET', `/documents/${owner.id}/access-log`)).json();
    expect(entries).toEqual([
      {
        user_id: house.bruno,
        action: 'opened',
        version: 'current',
        attachment_name: 'cnh-ana.pdf',
        at: new Date(NOW + 60_000).toISOString(),
      },
      {
        user_id: house.bruno,
        device_name: 'Celular de teste',
        action: 'opened',
        version: 'current',
        attachment_name: 'cnh-ana.pdf',
        at: new Date(NOW).toISOString(),
      },
    ]);
  });

  it('baixar para manter offline é "baixou"; pela web é sempre abrir; miniatura e HEAD não contam', async () => {
    const { attachment } = await withFile();
    await file(attachment.id, anaAuth, '?purpose=keep_offline');
    await file(attachment.id, web, '?purpose=keep_offline');
    await thumb(attachment.id);
    await call('HEAD', `/attachments/${attachment.id}/file`);
    expect((await history()).map((entry) => entry.action).sort()).toEqual(['downloaded', 'opened']);
  });

  it('dois documentos com o mesmo arquivo têm cada um o seu histórico', async () => {
    const one = await withFile(pdf(), people.ana);
    const two = await withFile(pdf(), people.bruno);
    await file(two.attachment.id);
    expect((await call('GET', `/documents/${one.document.id}/access-log`)).json()).toEqual([]);
    expect((await call('GET', `/documents/${two.document.id}/access-log`)).json()).toHaveLength(1);
  });

  const send = (entries: object[], headers = brunoAuth) =>
    house.app.inject({
      method: 'POST',
      url: '/api/v1/access-log',
      headers: { ...headers, 'x-requested-with': 'lar' },
      payload: { entries },
    });

  it('a abertura sem rede entra com a hora do celular, sem duplicar no reenvio (cenário 35)', async () => {
    const { attachment } = await withFile();
    const entry = { id: uuidv7(), attachment_id: attachment.id, version: 'current', at: '2027-06-09T22:00:00.000Z' };
    expect((await send([entry])).json()).toEqual({ results: [{ id: entry.id, status: 'accepted' }] });
    expect((await send([entry])).json().results[0].status).toBe('accepted');
    const rows = await history();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ user_id: house.bruno, action: 'opened' });
    expect(rows[0]!.device_id).not.toBeNull();
    expect((rows[0]!.at as Date).toISOString()).toBe(entry.at);
    expect((rows[0]!.received_at as Date).getTime()).toBe(NOW);
  });

  it('recusa id de outro e anexo desconhecido; hora no futuro vira a da casa; apagado conta', async () => {
    const { attachment } = await withFile();
    const mine = { id: uuidv7(), attachment_id: attachment.id, version: 'current', at: '2028-01-01T00:00:00.000Z' };
    await send([mine]);
    expect(((await history())[0]!.at as Date).getTime()).toBe(NOW);
    expect((await send([mine], anaAuth)).json().results[0].status).toBe('rejected');
    const unknown = { ...mine, id: uuidv7(), attachment_id: uuidv7() };
    expect((await send([unknown])).json().results[0].status).toBe('rejected');
  });

  it('a abertura de um arquivo já tirado do documento ainda aparece em "Quem abriu"', async () => {
    const { document: owner, attachment } = await withFile();
    await call('DELETE', `/attachments/${attachment.id}`);
    const entry = { id: uuidv7(), attachment_id: attachment.id, version: 'current', at: '2027-06-09T22:00:00.000Z' };
    expect((await send([entry])).json().results[0].status).toBe('accepted');
    expect((await call('GET', `/documents/${owner.id}/access-log`)).json()).toEqual([
      { user_id: house.bruno, device_name: 'Celular de teste', action: 'opened', version: 'current', at: entry.at },
    ]);
  });

  it('id `urn:` ou hora impossível é recusado, sem erro 500', async () => {
    const { attachment } = await withFile();
    const entry = { id: uuidv7(), attachment_id: attachment.id, version: 'current', at: '2027-06-09T22:00:00Z' };
    const response = await send([
      { ...entry, id: `urn:uuid:${uuidv7()}` },
      { ...entry, attachment_id: `urn:uuid:${attachment.id}` },
      { ...entry, at: '2027-06-09T23:59:60Z' },
    ]);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().results.map((result: { status: string }) => result.status)).toEqual([
      'rejected',
      'rejected',
      'rejected',
    ]);
  });

  it('a web não manda aberturas', async () => {
    const response = await send([{ id: uuidv7(), attachment_id: uuidv7(), version: 'current', at: '2027-06-09T22:00:00Z' }], web);
    expect(response.statusCode).toBe(401);
  });
});

describe('permissões', () => {
  it('admin e membro anexam, veem, baixam e apagam, inclusive o do outro', async () => {
    const { attachment } = await withFile();
    for (const headers of [web, brunoWeb, anaAuth, brunoAuth]) {
      expect((await call('GET', '/attachments', undefined, headers)).json()).toHaveLength(1);
      expect((await file(attachment.id, headers)).statusCode).toBe(200);
      expect((await thumb(attachment.id, headers)).statusCode).toBe(200);
    }
    expect((await call('DELETE', `/attachments/${attachment.id}`, undefined, brunoWeb)).statusCode).toBe(204);
  });

  it('o arquivo de documento não sai pelo hash', async () => {
    const { hash } = await withFile();
    expect((await call('GET', `/blobs/${hash}`)).statusCode).toBe(404);
  });

  it('o arquivo desce como anexo para o navegador', async () => {
    const { attachment } = await withFile();
    const response = await file(attachment.id);
    expect(response.headers['content-disposition']).toBe('attachment');
    expect(response.headers['content-type']).toBe('application/pdf');
  });

  it('a criança não vê, não baixa, não envia e não recebe nada', async () => {
    const { document: owner, attachment, hash } = await withFile();
    const child = await childPhone();
    expect((await call('GET', '/attachments', undefined, child.auth)).json()).toEqual([]);
    expect((await call('GET', '/keep-offline', undefined, child.auth)).json()).toEqual([]);
    expect((await file(attachment.id, child.auth)).statusCode).toBe(404);
    expect((await thumb(attachment.id, child.auth)).statusCode).toBe(404);
    expect((await call('GET', `/documents/${owner.id}/access-log`, undefined, child.auth)).statusCode).toBe(404);
    expect((await upload(pdf(7), child.auth)).status).toBe(403);
    child.client.create(attachFields(owner.id, hash), 'attachment');
    child.client.create({ attachment_id: attachment.id }, 'keep_offline');
    const results = await child.client.sync();
    expect(results.map((result) => result.reason)).toEqual(['forbidden', 'forbidden']);
    expect((await child.client.page()).changes.map((change) => change.entity)).not.toContain('attachment');
    expect(await history()).toEqual([]);
    const opening = { id: uuidv7(), attachment_id: attachment.id, version: 'current', at: '2027-06-09T22:00:00Z' };
    const sent = await call('POST', '/access-log', { entries: [opening] }, { ...child.auth, 'x-requested-with': 'lar' });
    expect(sent.statusCode).toBe(403);
  });

  it('quem abriu: o admin vê todos; o membro, o dele e o de quem é responsável', async () => {
    const documents = {
      ana: await document(people.ana),
      bruno: await document(people.bruno),
      davi: await document(people.davi),
      helena: await document(people.helena),
    };
    const status = async (headers: Headers) =>
      Object.fromEntries(
        await Promise.all(
          Object.entries(documents).map(async ([who, { id }]) => [
            who,
            (await call('GET', `/documents/${id}/access-log`, undefined, headers)).statusCode,
          ]),
        ),
      );
    expect(await status(web)).toEqual({ ana: 200, bruno: 200, davi: 200, helena: 200 });
    expect(await status(brunoWeb)).toEqual({ ana: 404, bruno: 200, davi: 200, helena: 404 });
  });

  it('documento de várias pessoas: o membro vê se for uma delas ou responsável por uma; abrir grava a lista', async () => {
    const shared = await document(people.ana);
    await call('PATCH', `/documents/${shared.id}`, { person_ids: [people.ana, people.bruno] });
    const onlyAna = await document(people.ana);
    expect((await call('GET', `/documents/${shared.id}/access-log`, undefined, brunoWeb)).statusCode).toBe(200);
    expect((await call('GET', `/documents/${onlyAna.id}/access-log`, undefined, brunoWeb)).statusCode).toBe(404);
    // Com Davi na lista, Bruno (responsável por ele) vê o histórico.
    await call('PATCH', `/documents/${onlyAna.id}`, { person_ids: [people.ana, people.davi] });
    expect((await call('GET', `/documents/${onlyAna.id}/access-log`, undefined, brunoWeb)).statusCode).toBe(200);
  });
});

describe('manter offline (ADR 0040)', () => {
  it('marcado pela web, chega só aos celulares de quem marcou (cenário 36)', async () => {
    const { attachment } = await withFile();
    const mark = await create('/keep-offline', { attachment_id: attachment.id });
    expect(mark).toMatchObject({ attachment_id: attachment.id, user_id: house.ana });
    await ana.sync();
    await bruno.sync();
    expect(ana.rows.get(mark.id)!.values).toMatchObject({ attachment_id: attachment.id, user_id: house.ana });
    expect(bruno.rows.has(mark.id)).toBe(false);

    expect((await call('DELETE', `/keep-offline/${mark.id}`)).statusCode).toBe(204);
    const page = await bruno.page();
    expect(page.changes.filter((change) => change.entity === 'keep_offline')).toEqual([]);
    await ana.sync();
    expect(ana.rows.has(mark.id)).toBe(false);
  });

  it('ninguém mexe na marca do outro, nem o admin', async () => {
    const { attachment } = await withFile();
    const mark = await create('/keep-offline', { attachment_id: attachment.id }, brunoWeb);
    expect((await call('GET', '/keep-offline')).json()).toEqual([]);
    expect((await call('DELETE', `/keep-offline/${mark.id}`)).statusCode).toBe(404);
    ana.remove(mark.id, 'keep_offline');
    ana.change(mark.id, { attachment_id: attachment.id }, 'keep_offline');
    expect((await ana.sync()).map((result) => result.reason)).toEqual(['forbidden', 'forbidden']);
  });

  it('duas marcas da mesma pessoa: fica uma (cenário 37)', async () => {
    const { attachment } = await withFile();
    const phone = (await house.phone(house.ana)).client;
    ana.create({ attachment_id: attachment.id }, 'keep_offline');
    phone.create({ attachment_id: attachment.id }, 'keep_offline');
    expect((await ana.sync()).map((result) => result.status)).toEqual(['accepted']);
    expect((await phone.sync()).map((result) => result.reason)).toEqual(['invalid']);
  });
});

describe('miniatura', () => {
  const draw = async (content: Buffer, mime: string) => {
    const miniature = await makeThumbnail(content, mime);
    return miniature && (await sharp(miniature).metadata());
  };

  it('a foto vira um JPG de até 400 px, sem metadados', async () => {
    const photo = await sharp({ create: { width: 1200, height: 600, channels: 3, background: '#336699' } })
      .withExif({ IFD0: { Copyright: 'lugar e hora' } })
      .jpeg()
      .toBuffer();
    const drawn = await draw(photo, 'image/jpeg');
    expect(drawn).toMatchObject({ format: 'jpeg', width: 400, height: 200 });
    expect(drawn!.exif).toBeUndefined();
  });

  const hasPdftoppm = (() => {
    try {
      execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  })();

  // No CI o pdftoppm tem de existir; no computador de casa, sem ele, o teste é pulado.
  it.skipIf(!hasPdftoppm && !process.env.CI)('o PDF vira a primeira página', async () => {
    expect(await draw(pdf(), 'application/pdf')).toMatchObject({ format: 'jpeg', height: 400 });
  });

  it('arquivo que não se desenha não é erro', async () => {
    expect(await makeThumbnail(jpeg(), 'image/jpeg')).toBeNull();
    expect(await makeThumbnail(Buffer.from('%PDF-1.4 quebrado'), 'application/pdf')).toBeNull();
  });

  it('a foto de perfil nunca ganha miniatura', async () => {
    const { hash } = await upload(jpeg());
    await call('PATCH', `/people/${people.ana}`, { photo_sha256: hash });
    expect((await blob(hash))!.thumb_sha256).toBeNull();
  });
});
