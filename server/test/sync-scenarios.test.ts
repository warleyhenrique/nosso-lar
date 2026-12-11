// Cenários de docs/05-sync.md, com dois celulares simulados contra a API.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { uuidv7 } from '../src/db/uuid.js';
import { createTestDb } from './helpers/db.js';
import { addPerson } from './helpers/family.js';
import { NOW, openHouse } from './helpers/house.js';

const HOUR = 60 * 60_000;
const HELENA = { name: 'Helena Prado', nickname: 'Vó Helena', birth_date: '1959-01-30', lives_here: false };
const DAVI = { name: 'Davi Souza', birth_date: '2022-11-05', kinship: 'filho' };
const CLARA = { name: 'Clara Souza', birth_date: '2017-07-21', kinship: 'filha' };

let database: Awaited<ReturnType<typeof createTestDb>>;
let house: Awaited<ReturnType<typeof openHouse>>;

beforeAll(async () => {
  database = await createTestDb();
  await migrate(database.db);
});
afterAll(() => database.drop());
beforeEach(async () => {
  house = await openHouse(database.db);
});
afterEach(() => house.app.close());

// Sem o que a casa deriva do nascimento de uma criança: doses de vacina, eventos e avisos (F2.3).
const logSize = async () =>
  Number(
    (await database.db.query("select count(*) from change_log where entity not in ('vaccination', 'event', 'reminder')"))
      .rows[0].count,
  );
const idOf = async (name: string) =>
  (await database.db.query('select id from person where name = $1', [name])).rows[0].id as string;
const phones = async (clockA?: () => number, clockB?: () => number) => ({
  a: (await house.phone(house.ana, clockA)).client,
  b: (await house.phone(house.bruno, clockB)).client,
});

describe('critério da F0', () => {
  it('Ana cadastra uma pessoa no app offline e ela aparece na web depois do sync', async () => {
    const { client } = await house.phone(house.ana);
    await client.sync();
    const id = client.create(HELENA);
    const web = await house.web('ana');
    expect((await house.people(web)).map((p) => p.id)).not.toContain(id);

    await client.sync();

    expect(await house.people(web)).toContainEqual({ id, ...HELENA });
  });
});

describe('cenário 1: offline e volta', () => {
  it('tudo o que A fez sem rede chega ao servidor e a B', async () => {
    const { a, b } = await phones();
    await a.sync();
    await b.sync();
    const before = await logSize();
    const bruno = await idOf('Bruno Souza');

    const created = [a.create(HELENA), a.create(DAVI), a.create(CLARA)];
    a.change(bruno, { nickname: 'Bru' });
    a.change(bruno, { phone: '11 90000-0000' });

    const results = await a.sync();
    await b.sync();

    expect(results.map((r) => r.status)).toEqual(Array(5).fill('accepted'));
    expect((await logSize()) - before).toBe(5);
    for (const id of [...created, bruno]) expect(b.person(id)).toEqual(a.person(id));
    expect(b.person(bruno)).toMatchObject({ nickname: 'Bru', phone: '11 90000-0000' });
    const names = (await house.people(await house.web('ana'))).map((p) => p.name);
    expect(names).toEqual(expect.arrayContaining(['Helena Prado', 'Davi Souza', 'Clara Souza']));
  });
});

describe('cenário 3: mesmo campo', () => {
  it('fica o de quem sincronizou por último, e os dois terminam iguais', async () => {
    const { a, b } = await phones();
    const davi = await addPerson(database.db, DAVI);
    await a.sync();
    await b.sync();

    a.change(davi, { nickname: 'Davizinho' });
    b.change(davi, { nickname: 'Dadá' });
    await a.sync();
    await b.sync();
    await a.sync();

    expect(a.person(davi)).toEqual(b.person(davi));
    expect(a.person(davi)!.nickname).toBe('Dadá');
    const conflict = house.log.text.split('\n').find((line) => line.includes('conflito no sync'))!;
    expect(conflict).toContain(davi);
    expect(conflict).toContain('"field":"nickname"');
    expect(conflict).not.toContain('Dadá');
  });

  it('campos diferentes: os dois ficam', async () => {
    const { a, b } = await phones();
    const davi = await addPerson(database.db, DAVI);
    await a.sync();
    await b.sync();

    a.change(davi, { kinship: 'caçula' });
    b.change(davi, { phone: '11 91111-1111' });
    await a.sync();
    await b.sync();
    await a.sync();

    expect(a.person(davi)).toEqual(b.person(davi));
    expect(a.person(davi)).toMatchObject({ kinship: 'caçula', phone: '11 91111-1111' });
    expect(house.log.text).not.toContain('conflito no sync');
  });
});

describe('cenário 5: mudança repetida', () => {
  it('o reenvio depois de a resposta se perder responde igual e não duplica nada', async () => {
    const { client } = await house.phone(house.ana);
    client.create(HELENA);
    const first = (await client.send()).json();
    const size = await logSize();

    const again = (await client.send()).json();

    expect(again).toEqual(first);
    expect(await logSize()).toBe(size);
    expect((await database.db.query(`select 1 from person where name = 'Helena Prado'`)).rowCount).toBe(1);
  });

  it('num lote com uma mudança antiga e uma nova, só a nova é gravada', async () => {
    const { client } = await house.phone(house.ana);
    client.create(HELENA);
    await client.send();
    const size = await logSize();
    client.create(DAVI);

    const results = await client.push();

    expect(results.map((r) => r.status)).toEqual(['accepted', 'accepted']);
    expect(await logSize()).toBe(size + 1);
  });

  it('dois reenvios ao mesmo tempo gravam uma vez só', async () => {
    const { client } = await house.phone(house.ana);
    client.create(HELENA);
    const size = await logSize();

    const responses = await Promise.all([client.send(), client.send(), client.send()]);

    expect(responses.map((r) => r.statusCode)).toEqual([200, 200, 200]);
    expect(new Set(responses.map((r) => r.body)).size).toBe(1);
    expect(await logSize()).toBe(size + 1);
  });

  it('o change_id de outro usuário é invalid', async () => {
    const { a, b } = await phones();
    a.create(HELENA);
    await a.send();

    const response = await b.send(a.pending);

    expect(response.json().results[0]).toMatchObject({ status: 'rejected', reason: 'invalid' });
  });
});

describe('cenário 13: relógio errado', () => {
  it('a ordem segue o servidor, não o relógio do celular', async () => {
    const { a, b } = await phones(() => NOW + 2 * HOUR, () => NOW);
    const davi = await addPerson(database.db, DAVI);
    await a.sync();
    await b.sync();

    a.change(davi, { name: 'Davi Souza Adiantado' });
    await a.sync();
    house.clock.now += 60_000;
    b.change(davi, { name: 'Davi Souza Certo' });
    await b.sync();
    await a.sync();

    expect(a.person(davi)!.name).toBe('Davi Souza Certo');
    expect(b.person(davi)!.name).toBe('Davi Souza Certo');
    const { rows } = await database.db.query('select updated_at, versions from person where id = $1', [davi]);
    expect(rows[0].updated_at).toEqual(new Date(house.clock.now));
    // Depois do nome vêm os eventos de vacina, reenviados porque o título mascarado leva o nome.
    const last = await database.db.query("select max(seq)::int as seq from change_log where entity = 'person'");
    expect(rows[0].versions.name).toBe(last.rows[0].seq);
  });

  it('o instante de criação é o do servidor, mesmo com ids do futuro', async () => {
    const { client } = await house.phone(house.ana, () => NOW + 2 * HOUR);
    const id = client.create(HELENA);
    expect(id > uuidv7(NOW + HOUR)).toBe(true);
    await client.sync();
    const { rows } = await database.db.query('select created_at from person where id = $1', [id]);
    expect(rows[0].created_at).toEqual(new Date(NOW));
  });
});
