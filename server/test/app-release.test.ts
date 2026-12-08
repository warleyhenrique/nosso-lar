import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readApk } from '../src/app-release/apk.js';
import { publishApk } from '../src/app-release/publish.js';
import { runCli } from '../src/cli.js';
import { migrate } from '../src/db/migrate.js';
import { sweep } from '../src/files/cleanup.js';
import { buildApk, TEST_CERT_SHA256 } from './helpers/apk.js';
import { createTestDb } from './helpers/db.js';
import { addUser } from './helpers/family.js';
import { csrf, NOW, openHouse } from './helpers/house.js';

const test = { certSha256: TEST_CERT_SHA256 };
const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');

describe('leitura do APK', () => {
  it.each([2, 3] as const)('assinatura v%i: pacote, versão e certificado', (scheme) => {
    expect(readApk(buildApk({ scheme, versionCode: 321 }))).toEqual({
      packageName: 'br.app.quintaldigital.nossolar',
      versionCode: 321,
      versionName: '0.14.0-teste',
      certSha256: TEST_CERT_SHA256,
    });
  });

  it('lê o manifesto com os textos em UTF-8', () => {
    expect(readApk(buildApk({ utf8: true })).versionName).toBe('0.14.0-teste');
  });

  it('recusa o que não é APK, o sem assinatura e o mexido depois de assinado', () => {
    expect(() => readApk(Buffer.from('isto não é um APK'))).toThrow('não é um APK');
    const apk = buildApk();
    const unsigned = Buffer.from(apk);
    unsigned.write('x', unsigned.indexOf('APK Sig Block 42'));
    expect(() => readApk(unsigned)).toThrow('não tem a assinatura');
    const changed = Buffer.from(apk);
    changed[40] = changed[40]! ^ 1;
    expect(() => readApk(changed)).toThrow('não é o que foi assinado');
  });

  it('recusa id repetido no bloco de assinatura e o v3.1', () => {
    expect(() => readApk(buildApk({ extraBlock: 0xf05368c0 }))).toThrow('id repetido');
    expect(() => readApk(buildApk({ extraBlock: 0x1b93ad61 }))).toThrow('v3.1');
    expect(readApk(buildApk({ extraBlock: 0x42726577 })).versionCode).toBe(200);
  });

  it('um byte trocado em qualquer lugar nunca passa com outra versão', () => {
    const apk = buildApk();
    const good = JSON.stringify(readApk(apk));
    for (let at = 0; at < apk.length; at += 7) {
      const changed = Buffer.from(apk);
      changed[at] = changed[at]! ^ 0xff;
      try {
        // Sobra o que a assinatura não cobre (o próprio bloco), e aí nada pode mudar.
        expect(JSON.stringify(readApk(changed))).toBe(good);
      } catch (error) {
        expect((error as Error).constructor.name).toBe('ApkError');
      }
    }
  });
});

describe('publicar e baixar', () => {
  let database: Awaited<ReturnType<typeof createTestDb>>;
  let filesDir: string;
  let house: Awaited<ReturnType<typeof openHouse>>;

  beforeAll(async () => {
    database = await createTestDb();
    await migrate(database.db);
  });
  afterAll(async () => {
    await database.drop();
  });
  beforeEach(async () => {
    if (filesDir) await rm(filesDir, { recursive: true, force: true });
    filesDir = await mkdtemp(join(tmpdir(), 'lar-apk-'));
    house = await openHouse(database.db, { filesDir });
  });

  const publish = (apk: Buffer) => publishApk(database.db, filesDir, apk, { ...test, now: new Date(NOW) });
  const get = (url: string, headers: Record<string, string> = {}) =>
    house.app.inject({ method: 'GET', url: `/api/v1${url}`, headers });
  const stored = () => readdir(join(filesDir, 'app')).catch(() => []);

  it('o comando lê o APK da entrada padrão e diz o que publicou', async () => {
    const lines: string[] = [];
    await runCli(['publish-apk', '-'], {
      db: database.db,
      print: (line) => lines.push(line),
      filesDir,
      ...test,
      stdin: Readable.from([buildApk()]),
    });
    expect(lines).toEqual(['Publicada a versão 0.14.0-teste (200).']);
  });

  it('sem a chave da casa, ou de outro app, não publica', async () => {
    await expect(publishApk(database.db, filesDir, buildApk())).rejects.toThrow('chave do Nosso Lar');
    await expect(publish(buildApk({ packageName: 'com.outro' }))).rejects.toThrow('outro app');
    expect(await stored()).toEqual([]);
  });

  it('só publica uma versão maior, e guarda só o arquivo dela', async () => {
    await publish(buildApk({ versionCode: 200 }));
    await expect(publish(buildApk({ versionCode: 200 }))).rejects.toThrow('não é mais nova');
    await expect(publish(buildApk({ versionCode: 199 }))).rejects.toThrow('não é mais nova');
    const next = buildApk({ versionCode: 201 });
    await publish(next);
    expect(await stored()).toEqual([`${sha256(next)}.apk`]);
  });

  it('com o arquivo perdido, publicar o mesmo APK o repõe', async () => {
    const apk = buildApk();
    await publish(apk);
    await rm(join(filesDir, 'app'), { recursive: true });
    await publish(apk);
    expect(await stored()).toEqual([`${sha256(apk)}.apk`]);
  });

  // Linha "Publicar versão nova do app" de docs/02-permissoes.md: não há rota, só o CLI.
  it.each(['admin', 'member', 'child'])('%s não publica pela API', async (role) => {
    const userId = await addUser(database.db, 'clara', { role });
    const { auth } = await house.phone(userId);
    for (const url of ['/app/release', '/app/latest.apk']) {
      for (const method of ['POST', 'PUT'] as const) {
        const response = await house.app.inject({
          method,
          url: `/api/v1${url}`,
          headers: { ...auth, ...csrf },
        });
        expect(response.statusCode).toBe(404);
      }
    }
  });

  it('a limpeza de arquivos não apaga o APK', async () => {
    await publish(buildApk());
    await sweep(database.db, house.app.files, new Date(NOW));
    expect(await stored()).toHaveLength(1);
  });

  it('antes da primeira publicação não há o que baixar', async () => {
    const ana = await house.web('ana');
    expect((await get('/app/release', ana)).statusCode).toBe(404);
    expect((await get('/app/latest.apk', ana)).statusCode).toBe(404);
  });

  // Linha "Ver e baixar a versão do app" de docs/02-permissoes.md.
  it.each(['admin', 'member', 'child'])('%s vê e baixa', async (role) => {
    const apk = buildApk();
    await publish(apk);
    const userId = await addUser(database.db, 'clara', { role });
    const who: Record<string, string>[] = [(await house.phone(userId)).auth];
    // Criança não entra na web (ADR 0017).
    if (role !== 'child') who.push(await house.web('clara'));
    for (const headers of who) {
      expect((await get('/app/release', headers)).json()).toEqual({
        version_code: 200,
        version_name: '0.14.0-teste',
        sha256: sha256(apk),
        size_bytes: apk.length,
        published_at: new Date(NOW).toISOString(),
      });
      const file = await get('/app/latest.apk', headers);
      expect(file.statusCode).toBe(200);
      expect(file.headers['content-type']).toBe('application/vnd.android.package-archive');
      expect(file.rawPayload.equals(apk)).toBe(true);
    }
  });

  it('sem entrar, ou com o celular desconectado, nada', async () => {
    await publish(buildApk());
    for (const url of ['/app/release', '/app/latest.apk']) {
      expect((await get(url)).statusCode).toBe(401);
    }
    const { auth } = await house.phone(house.bruno);
    await database.db.query('update device set revoked_at = now()');
    expect((await get('/app/latest.apk', auth)).statusCode).toBe(401);
  });

  // Cenário 43 de docs/05-sync.md.
  it('app antigo demais: o sync responde 426 e o download continua', async () => {
    await house.app.close();
    house = await openHouse(database.db, { filesDir, minAppVersion: 150 });
    await publish(buildApk());
    const { auth } = await house.phone(house.bruno);
    const old = { ...auth, 'x-lar-app-version': '0.13.0-abc (149)' };
    const pull = await get('/sync/changes?after=0', old);
    expect(pull.statusCode).toBe(426);
    expect(pull.json()).toEqual({ error: 'app_outdated' });
    const push = await house.app.inject({
      method: 'POST',
      url: '/api/v1/sync/push',
      headers: { ...old, ...csrf },
      payload: { changes: [] },
    });
    expect(push.statusCode).toBe(426);
    expect((await get('/app/release', old)).statusCode).toBe(200);
    expect((await get('/app/latest.apk', old)).statusCode).toBe(200);
    // Na versão mínima, sem número legível e na web, passa.
    expect((await get('/sync/changes?after=0', { ...auth, 'x-lar-app-version': 'x (150)' })).statusCode).toBe(200);
    expect((await get('/sync/changes?after=0', { ...auth, 'x-lar-app-version': 'local' })).statusCode).toBe(200);
    const web = { ...(await house.web('ana')), 'x-lar-app-version': 'x (1)' };
    expect((await get('/devices', web)).statusCode).toBe(200);
  });
});
