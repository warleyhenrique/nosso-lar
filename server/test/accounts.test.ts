import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { checkPolicy, DEFAULT_HASH_PARAMS, hashPassword, needsRehash, verifyPassword } from '../src/auth/password.js';
import { temporaryPassword } from '../src/auth/temp-password.js';
import { takeAttempt } from '../src/auth/throttle.js';
import { runCli } from '../src/cli.js';
import { migrate } from '../src/db/migrate.js';
import { uuidv7 } from '../src/db/uuid.js';
import { createTestDb, FAST_HASH } from './helpers/db.js';

describe('senhas', () => {
  it('guarda Argon2id no formato PHC com 64 MB, 2 passadas e paralelismo 1', async () => {
    const hash = await hashPassword('janela-verde-42', DEFAULT_HASH_PARAMS);
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=65536,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/);
    expect(await verifyPassword('janela-verde-42', hash)).toBe(true);
    expect(await verifyPassword('janela-verde-43', hash)).toBe(false);
    expect(needsRehash(hash)).toBe(false);
    expect(needsRehash(hash, FAST_HASH)).toBe(true);
  });

  it('trata como iguais as duas formas Unicode do mesmo acento', async () => {
    const hash = await hashPassword('coração-valente'.normalize('NFD'), FAST_HASH);
    expect(await verifyPassword('coração-valente'.normalize('NFC'), hash)).toBe(true);
  });

  it('recusa senha curta, longa, comum ou com o login', () => {
    expect(checkPolicy('a'.repeat(9), 'ana')).toBe('too_short');
    expect(checkPolicy('a'.repeat(257), 'ana')).toBe('too_long');
    expect(checkPolicy('1234567890', 'ana')).toBe('too_common');
    expect(checkPolicy('BRASIL1234', 'ana')).toBe('too_common');
    expect(checkPolicy('casa-da-Ana-2027', 'ana')).toBe('too_common');
    expect(checkPolicy('janela-verde-42', 'ana')).toBeNull();
  });

  it('a senha temporária passa na própria regra', () => {
    const password = temporaryPassword();
    expect(password).toMatch(/^[a-km-np-z2-9]{4}-[a-km-np-z2-9]{4}-[a-km-np-z2-9]{4}$/);
    expect(checkPolicy(password, 'ana')).toBeNull();
  });

  it('gera UUID v7 em ordem de tempo', () => {
    expect(uuidv7()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(uuidv7(1_000) < uuidv7(2_000)).toBe(true);
  });
});

describe('migrações e CLI', () => {
  let database: Awaited<ReturnType<typeof createTestDb>>;
  let lines: string[];

  const cli = (...argv: string[]) =>
    runCli(argv, { db: database.db, hashParams: FAST_HASH, print: (line) => lines.push(line) });
  const shownPassword = () => lines.at(-1)!.split(': ')[1]!;
  const user = async () => (await database.db.query('select * from "user" where login = $1', ['ana'])).rows[0];

  beforeAll(async () => {
    database = await createTestDb();
  });
  afterAll(() => database.drop());
  beforeEach(() => {
    lines = [];
  });

  it('rodam uma vez só, mesmo chamadas ao mesmo tempo', async () => {
    const [first, second] = await Promise.all([migrate(database.db), migrate(database.db)]);
    expect([...first, ...second]).toEqual([
      '0001_auth.sql',
      '0002_device.sql',
      '0003_sync.sql',
      '0004_push.sql',
      '0005_family.sql',
      '0006_blob.sql',
      '0007_lists.sql',
      '0008_tasks.sql',
      '0009_task_recurrence.sql',
      '0010_agenda.sql',
      '0011_reminders.sql',
      '0012_documents.sql',
      '0013_attachments.sql',
      '0014_app_release.sql',
      '0015_document_people.sql',
      '0016_health.sql',
      '0017_appointments_exams.sql',
      '0018_vaccinations.sql',
      '0019_medications.sql',
      '0020_task_source.sql',
      '0021_list_quantity.sql',
    ]);
    expect(await migrate(database.db)).toEqual([]);
  });

  it('create-admin recusa login inválido', async () => {
    await expect(cli('create-admin', '--login', 'Ana Souza', '--name', 'Ana Souza')).rejects.toThrow(/Login inválido/);
  });

  it('create-admin cria pessoa e admin com troca obrigatória e recusa o segundo', async () => {
    await cli('create-admin', '--login', 'ana', '--name', 'Ana Souza');
    const ana = await user();
    expect(ana).toMatchObject({ role: 'admin', active: true, must_change_password: true });
    expect(await verifyPassword(shownPassword(), ana.password_hash)).toBe(true);
    expect(lines.join('\n').split(shownPassword())).toHaveLength(2);

    await expect(cli('create-admin', '--login', 'bruno', '--name', 'Bruno Souza')).rejects.toThrow(/Já existe um admin/);
    expect((await database.db.query('select count(*)::int as n from person')).rows[0].n).toBe(1);
  });

  it('reset-password gera senha nova, encerra as sessões e zera a espera', async () => {
    const before = await user();
    await database.db.query('update "user" set must_change_password = false');
    await database.db.query(
      `insert into web_session (id, token_hash, user_id, created_at, last_seen_at, remember)
       values ($1, '\\x00', $2, now(), now(), true)`,
      [uuidv7(), before.id],
    );
    for (let i = 0; i < 5; i++) await takeAttempt(database.db, 'ana', new Date());

    await cli('reset-password', '--user', 'ANA');

    const after = await user();
    expect(after.must_change_password).toBe(true);
    expect(await verifyPassword(shownPassword(), after.password_hash)).toBe(true);
    expect((await database.db.query('select 1 from web_session')).rowCount).toBe(0);
    expect((await database.db.query('select 1 from login_throttle')).rowCount).toBe(0);
  });

  it('reset-password avisa quando o login não existe', async () => {
    await expect(cli('reset-password', '--user', 'ninguem')).rejects.toThrow(/Não existe usuário/);
  });
});
