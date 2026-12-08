import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { alertsOf } from '../src/modules/server-status/rules.js';
import { createTestDb } from './helpers/db.js';
import { addUser } from './helpers/family.js';
import { NOW, openHouse } from './helpers/house.js';

/** Tudo em dia às 09:00 de 10/06/2027. */
const good = {
  finished_at: '2027-06-10T03:07:12-03:00',
  ok: true,
  dump: { ok: true },
  b2: { ok: true, size_bytes: 3_221_225_472 },
  hd: { ok: true, last_ok_at: '2027-06-10T03:07:02-03:00' },
  last_restore_test: '2027-06-01',
  disk: { data_used_pct: 41 },
};
const kinds = (change: object) => alertsOf({ ...good, ...change }, new Date(NOW)).map((alert) => alert.kind);

describe('limites dos avisos do servidor', () => {
  it('em dia não avisa nada', () => expect(kinds({})).toEqual([]));

  it('sem arquivo, ou sem a hora, não encontrou a situação', () => {
    expect(alertsOf(null, new Date(NOW))).toEqual([{ kind: 'status_missing' }]);
    expect(alertsOf({}, new Date(NOW))).toEqual([{ kind: 'status_missing' }]);
  });

  it('falha, e parado há mais de 36 h no lugar da falha', () => {
    expect(kinds({ ok: false })).toEqual(['backup_failed']);
    expect(kinds({ finished_at: '2027-06-08T21:00:00-03:00' })).toEqual([]);
    expect(alertsOf({ ...good, ok: false, finished_at: '2027-06-08T20:59:00-03:00' }, new Date(NOW))).toEqual([
      { kind: 'backup_stale', since: '2027-06-08T20:59:00-03:00' },
    ]);
  });

  it('B2 acima de 10 GB', () => {
    expect(kinds({ b2: { size_bytes: 10_000_000_000 } })).toEqual([]);
    expect(kinds({ b2: { size_bytes: 10_000_000_001 } })).toEqual(['b2_over_limit']);
  });

  it('HD sem cópia há 7 dias, ou nunca', () => {
    expect(kinds({ hd: { last_ok_at: '2027-06-04T03:00:00-03:00' } })).toEqual([]);
    expect(kinds({ hd: { last_ok_at: '2027-06-03T03:00:00-03:00' } })).toEqual(['hd_stale']);
    expect(alertsOf({ ...good, hd: { last_ok_at: '2027-06-01T03:07:02-03:00' } }, new Date(NOW))).toEqual([
      { kind: 'hd_stale', days: 9 },
    ]);
    expect(kinds({ hd: { ok: false, reason: 'hd_absent' } })).toEqual(['hd_never']);
  });

  it('disco em 80% ou mais', () => {
    expect(kinds({ disk: { data_used_pct: 79 } })).toEqual([]);
    expect(kinds({ disk: { data_used_pct: 80 } })).toEqual(['disk_high']);
  });

  it('teste de restauração há mais de 100 dias, ou nunca', () => {
    expect(kinds({ last_restore_test: '2027-03-02' })).toEqual([]);
    expect(kinds({ last_restore_test: '2027-03-01' })).toEqual(['restore_test_late']);
    expect(kinds({ last_restore_test: null })).toEqual(['restore_test_late']);
  });
});

describe('GET /server/status', () => {
  let database: Awaited<ReturnType<typeof createTestDb>>;
  let statusDir: string;
  let house: Awaited<ReturnType<typeof openHouse>>;

  beforeAll(async () => {
    database = await createTestDb();
    await migrate(database.db);
    statusDir = await mkdtemp(join(tmpdir(), 'lar-status-'));
  });
  afterAll(async () => {
    await database.drop();
    await rm(statusDir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    await rm(join(statusDir, 'status.json'), { force: true });
    house = await openHouse(database.db, { statusDir });
  });

  const save = (content: string) => writeFile(join(statusDir, 'status.json'), content);
  const get = async (headers: Record<string, string>) =>
    house.app.inject({ method: 'GET', url: '/api/v1/server/status', headers });

  // Critérios 3 e 4 de docs/modulos/hoje.md.
  it('a admin vê a falha do backup e o disco em 82%', async () => {
    await save(JSON.stringify({ ...good, ok: false, disk: { data_used_pct: 82 } }));
    const response = await get(await house.web('ana'));
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ alerts: [{ kind: 'backup_failed' }, { kind: 'disk_high', pct: 82 }] });
  });

  it('sem o arquivo, ou pela metade, diz que não encontrou', async () => {
    const ana = await house.web('ana');
    expect((await get(ana)).json()).toEqual({ alerts: [{ kind: 'status_missing' }] });
    await save('{"finished_at":');
    expect((await get(ana)).json()).toEqual({ alerts: [{ kind: 'status_missing' }] });
  });

  it('o celular da admin também recebe', async () => {
    await save(JSON.stringify(good));
    const { auth } = await house.phone(house.ana);
    expect((await get(auth)).json()).toEqual({ alerts: [] });
  });

  it('membro e criança são recusados', async () => {
    await save(JSON.stringify(good));
    await addUser(database.db, 'clara', { role: 'child' });
    expect((await get(await house.web('bruno'))).statusCode).toBe(403);
    expect((await get((await house.phone(house.bruno)).auth)).statusCode).toBe(403);
    const { auth } = await house.phone(
      (await database.db.query<{ id: string }>(`select id from "user" where login = 'clara'`)).rows[0]!.id,
    );
    expect((await get(auth)).statusCode).toBe(403);
  });

  it('sem entrar, nada', async () => {
    expect((await get({})).statusCode).toBe(401);
  });
});
