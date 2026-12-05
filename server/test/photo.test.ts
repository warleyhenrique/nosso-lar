import { existsSync } from 'node:fs';
import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/db/migrate.js';
import { sweep } from '../src/files/cleanup.js';
import { createTestDb } from './helpers/db.js';
import { addPerson, addUser } from './helpers/family.js';
import { jpeg, png, sha256 } from './helpers/images.js';
import { csrf, NOW, openHouse } from './helpers/house.js';

// Envio de arquivos e foto de perfil (ADR 0037, docs/05-sync.md, docs/02-permissoes.md).
let database: Awaited<ReturnType<typeof createTestDb>>;
let house: Awaited<ReturnType<typeof openHouse>>;
let directory: string;
type Headers = Record<string, string>;
let ana: Headers;
let bruno: Headers;
let davi: string;
let helena: string;

const HOUR = 60 * 60_000;

beforeAll(async () => {
  database = await createTestDb();
  await migrate(database.db);
});
afterAll(async () => {
  await house.app.close();
  await rm(directory, { recursive: true, force: true });
  await database.drop();
});

beforeEach(async () => {
  await house?.app.close();
  if (directory) await rm(directory, { recursive: true, force: true });
  directory = await mkdtemp(join(tmpdir(), 'lar-fotos-'));
  house = await openHouse(database.db, { filesDir: directory });
  ana = await house.web('ana');
  bruno = await house.web('bruno');
  davi = await addPerson(database.db, { name: 'Davi Souza' });
  helena = await addPerson(database.db, { name: 'Helena Prado', lives_here: false });
});

const onDisk = (hash: string) => existsSync(join(directory, hash.slice(0, 2), hash));
const stored = async (hash: string) =>
  Boolean((await database.db.query('select 1 from blob where sha256 = $1', [hash])).rowCount);

const put = (content: Buffer, headers: Headers = ana, hash = sha256(content)) =>
  house.app.inject({
    method: 'PUT',
    url: `/api/v1/blobs/${hash}`,
    headers: { ...headers, 'content-type': 'application/octet-stream' },
    payload: content,
  });
const head = (hash: string, headers: Headers = ana) =>
  house.app.inject({ method: 'HEAD', url: `/api/v1/blobs/${hash}`, headers });
const get = (hash: string, headers: Headers = ana) =>
  house.app.inject({ method: 'GET', url: `/api/v1/blobs/${hash}`, headers });
const setPhoto = (personId: string, hash: string | null, headers: Headers = ana) =>
  house.app.inject({
    method: 'PATCH',
    url: `/api/v1/people/${personId}`,
    headers,
    payload: { photo_sha256: hash },
  });

const upload = async (content: Buffer) => {
  expect((await put(content)).statusCode).toBe(201);
  return sha256(content);
};

/** A criança não entra na web: é um celular pareado antes de o papel virar criança. */
const childPhone = async () => {
  const userId = await addUser(database.db, 'clara');
  const phone = await house.phone(userId);
  await database.db.query(`update "user" set role = 'child' where id = $1`, [userId]);
  return phone;
};

describe('envio de arquivo', () => {
  it('guarda uma vez só: 201 e depois 200', async () => {
    const photo = jpeg();
    const hash = await upload(photo);
    expect((await put(photo, bruno)).statusCode).toBe(200);
    expect(onDisk(hash)).toBe(true);
    const { rows } = await database.db.query('select mime, width, height from blob');
    expect(rows).toEqual([{ mime: 'image/jpeg', width: 512, height: 512 }]);
  });

  it('aceita PNG', async () => {
    expect((await put(png())).statusCode).toBe(201);
  });

  it('recusa hash que não bate e conteúdo que não é imagem, qualquer que seja o nome', async () => {
    const wrong = await put(jpeg(), ana, sha256(jpeg({ tag: 1 })));
    expect([wrong.statusCode, wrong.json()]).toEqual([400, { error: 'hash_mismatch' }]);
    for (const content of [Buffer.from('%PDF-1.7 documento'), Buffer.from('só texto')]) {
      const response = await put(content);
      expect([response.statusCode, response.json()]).toEqual([400, { error: 'unsupported_type' }]);
    }
  });

  it('recusa acima de 20 MB', async () => {
    const response = await put(Buffer.alloc(20 * 1024 * 1024 + 1));
    expect([response.statusCode, response.json()]).toEqual([413, { error: 'too_large' }]);
  });

  it('exige entrar, o cabeçalho contra CSRF e papel de adulto', async () => {
    const photo = jpeg();
    expect((await put(photo, csrf)).statusCode).toBe(401);
    expect((await put(photo, { cookie: ana.cookie! })).statusCode).toBe(403);
    const child = await childPhone();
    const headers = { ...child.auth, ...csrf };
    expect((await put(photo, headers)).statusCode).toBe(403);
    expect((await head(sha256(photo), headers)).statusCode).toBe(403);
    expect(await stored(sha256(photo))).toBe(false);
  });

  it('diz se já tem, e um sha torto é 404', async () => {
    const hash = sha256(jpeg());
    expect((await head(hash)).statusCode).toBe(404);
    await upload(jpeg());
    expect((await head(hash)).statusCode).toBe(200);
    expect((await get('abc')).statusCode).toBe(404);
    expect((await head('abc')).statusCode).toBe(404);
  });
});

describe('quem vê e quem troca a foto (docs/02-permissoes.md)', () => {
  it('blob que ninguém usa não se baixa, nem por quem enviou', async () => {
    const hash = await upload(jpeg());
    expect((await get(hash)).statusCode).toBe(404);
  });

  it('admin, membro e criança baixam a foto, pela web e pelo celular', async () => {
    const photo = jpeg();
    const hash = await upload(photo);
    expect((await setPhoto(davi, hash)).statusCode).toBe(200);
    const phone = await house.phone(house.bruno);
    const child = await childPhone();
    for (const headers of [ana, bruno, phone.auth, child.auth]) {
      const response = await get(hash, headers);
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toBe('image/jpeg');
      expect(response.rawPayload.equals(photo)).toBe(true);
    }
    expect((await get(hash, {})).statusCode).toBe(401);
  });

  it('o membro troca a foto de qualquer um, inclusive da admin', async () => {
    const hash = await upload(jpeg());
    const anaPerson = (await database.db.query('select person_id from "user" where id = $1', [house.ana]))
      .rows[0].person_id as string;
    expect((await setPhoto(anaPerson, hash, bruno)).statusCode).toBe(200);
  });

  it('a criança não troca foto, mas recebe a dos outros no pull', async () => {
    const hash = await upload(jpeg());
    await setPhoto(davi, hash);
    const child = await childPhone();
    child.client.change(davi, { photo_sha256: null });
    expect(await child.client.push()).toMatchObject([{ status: 'rejected', reason: 'forbidden' }]);
    await child.client.pull();
    expect(child.client.person(davi)?.photo_sha256).toBe(hash);
  });

  it('quem cadastra já pode mandar a foto junto', async () => {
    const hash = await upload(jpeg());
    const response = await house.app.inject({
      method: 'POST',
      url: '/api/v1/people',
      headers: bruno,
      payload: { name: 'Clara Souza', photo_sha256: hash },
    });
    expect([response.statusCode, (response.json() as { photo_sha256: string }).photo_sha256]).toEqual([201, hash]);
  });
});

describe('o que serve de foto', () => {
  it.each([
    ['que a casa não tem', null],
    ['que não é quadrada', jpeg({ height: 400 })],
    ['maior que 512 px', jpeg({ width: 513, height: 513 })],
    ['com EXIF', jpeg({ extra: [0xe1] })],
    ['com IPTC', jpeg({ extra: [0xed] })],
    ['PNG com texto', png({ extra: ['iTXt'] })],
  ])('recusa foto %s, sem erro 500', async (_name, content) => {
    const hash = content ? await upload(content) : sha256(jpeg({ tag: 9 }));
    const web = await setPhoto(davi, hash);
    expect([web.statusCode, web.json()]).toEqual([400, { error: 'invalid' }]);
    const phone = await house.phone(house.ana);
    phone.client.change(davi, { photo_sha256: hash });
    expect(await phone.client.push()).toMatchObject([{ status: 'rejected', reason: 'invalid' }]);
  });

  it('aceita o perfil de cor (APP2)', async () => {
    const hash = await upload(jpeg({ extra: [0xe2] }));
    expect((await setPhoto(davi, hash)).statusCode).toBe(200);
  });
});

describe('a foto que deixa de ser usada sai de verdade', () => {
  const two = async () => [await upload(jpeg({ tag: 1 })), await upload(jpeg({ tag: 2 }))] as const;

  it('ao trocar e ao tirar', async () => {
    const [first, second] = await two();
    await setPhoto(davi, first);
    await setPhoto(davi, second);
    expect([await stored(first), onDisk(first)]).toEqual([false, false]);
    const response = await setPhoto(davi, null);
    expect(response.json()).not.toHaveProperty('photo_sha256');
    expect([await stored(second), onDisk(second)]).toEqual([false, false]);
  });

  it('mas fica se outra pessoa usa a mesma', async () => {
    const [first, second] = await two();
    await setPhoto(davi, first);
    await setPhoto(helena, first);
    await setPhoto(davi, second);
    expect([await stored(first), onDisk(first)]).toEqual([true, true]);
  });

  it('ao apagar a pessoa', async () => {
    const hash = await upload(jpeg());
    await setPhoto(helena, hash);
    const response = await house.app.inject({ method: 'DELETE', url: `/api/v1/people/${helena}`, headers: ana });
    expect(response.statusCode).toBe(204);
    expect([await stored(hash), onDisk(hash)]).toEqual([false, false]);
  });

  it('o que nunca foi usado sai depois de 24 h, e arquivo sem registro também', async () => {
    const used = await upload(jpeg({ tag: 1 }));
    const unused = await upload(jpeg({ tag: 2 }));
    await setPhoto(davi, used);
    const stray = sha256(jpeg({ tag: 3 }));
    await (await house.app.files.stage(stray, jpeg({ tag: 3 })))();
    const temporary = join(directory, used.slice(0, 2), `${used}.abc.tmp`);
    await writeFile(temporary, 'meio envio');
    const old = new Date(Date.now() - 25 * HOUR);
    await utimes(temporary, old, old);

    await sweep(database.db, house.app.files, new Date(NOW + 23 * HOUR));
    expect([await stored(unused), onDisk(unused), onDisk(stray), existsSync(temporary)]).toEqual([
      true,
      true,
      false,
      false,
    ]);
    await sweep(database.db, house.app.files, new Date(NOW + 25 * HOUR));
    expect([await stored(unused), onDisk(unused)]).toEqual([false, false]);
    expect([await stored(used), onDisk(used)]).toEqual([true, true]);
  });

  it('perguntar renova o prazo', async () => {
    const hash = await upload(jpeg());
    house.clock.now = NOW + 20 * HOUR;
    // A sessão web da Ana já venceu; o celular continua valendo.
    const phone = await house.phone(house.ana);
    expect((await head(hash, phone.auth)).statusCode).toBe(200);
    await sweep(database.db, house.app.files, new Date(NOW + 30 * HOUR));
    expect(await stored(hash)).toBe(true);
  });

  it('limpeza e envio ao mesmo tempo nunca dão erro 500', async () => {
    const hash = await upload(jpeg());
    const [response] = await Promise.all([
      setPhoto(davi, hash),
      sweep(database.db, house.app.files, new Date(NOW + 25 * HOUR)),
    ]);
    expect([200, 400]).toContain(response.statusCode);
    if (response.statusCode === 200) expect(onDisk(hash)).toBe(true);
  });
});

describe('foto no sync (docs/05-sync.md)', () => {
  const phones = async () => ({ a: await house.phone(house.ana), b: await house.phone(house.bruno) });
  const send = async (phone: Awaited<ReturnType<typeof house.phone>>, content: Buffer) => {
    const response = await put(content, { ...phone.auth, ...csrf });
    expect([200, 201]).toContain(response.statusCode);
    return sha256(content);
  };

  it('cenário 14, foto offline: sobe a imagem, depois a mudança, e o outro celular recebe', async () => {
    const { a, b } = await phones();
    a.client.change(davi, { photo_sha256: sha256(jpeg()) });
    const hash = await send(a, jpeg());
    expect(await a.client.sync()).toMatchObject([{ status: 'accepted' }]);
    await b.client.pull();
    expect(b.client.person(davi)?.photo_sha256).toBe(hash);
    expect((await get(hash, b.auth)).statusCode).toBe(200);
  });

  it('mesmo campo: fica a última, os dois terminam iguais e a outra sai', async () => {
    const { a, b } = await phones();
    const first = await send(a, jpeg({ tag: 1 }));
    const second = await send(b, jpeg({ tag: 2 }));
    a.client.change(davi, { photo_sha256: first });
    b.client.change(davi, { photo_sha256: second });
    await a.client.sync();
    await b.client.sync();
    await a.client.pull();
    expect(a.client.person(davi)?.photo_sha256).toBe(second);
    expect(b.client.person(davi)?.photo_sha256).toBe(second);
    expect([await stored(first), onDisk(first)]).toEqual([false, false]);
  });

  it('apagar contra trocar a foto: apagar vence', async () => {
    const { a, b } = await phones();
    await a.client.pull();
    await b.client.pull();
    await house.app.inject({ method: 'DELETE', url: `/api/v1/people/${helena}`, headers: ana });
    b.client.change(helena, { photo_sha256: await send(b, jpeg()) });
    expect(await b.client.push()).toMatchObject([{ status: 'rejected', reason: 'deleted' }]);
  });

  it('o app 0.8.0, que não conhece a foto, muda o nome e ela continua', async () => {
    const { a } = await phones();
    const hash = await send(a, jpeg());
    await setPhoto(davi, hash);
    a.client.change(davi, { nickname: 'Dadá' });
    await a.client.sync();
    expect((await house.people(ana)).find((person) => person.id === davi)?.photo_sha256).toBe(hash);
  });
});

describe('pasta de arquivos', () => {
  it('sem poder gravar, a API não sobe e diz o que fazer', async () => {
    // Um arquivo no lugar da pasta: falha em qualquer sistema e com qualquer usuário.
    const file = join(directory, 'nao-e-pasta');
    await writeFile(file, '');
    await expect(buildApp({ homeName: 'x', db: database.db, filesDir: file })).rejects.toThrow(
      'sudo chown 1000:1000 /srv/lar/files',
    );
  });
});
