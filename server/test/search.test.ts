// Busca em tudo (F1.8d): critérios de docs/modulos/busca.md e a linha "Busca em tudo" de
// docs/02-permissoes.md. A regra de ouro: só devolve o que a listagem do módulo devolve.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { createTestDb } from './helpers/db.js';
import { addUser, seedDocumentTypes, seedTags, TYPES } from './helpers/family.js';
import { openHouse } from './helpers/house.js';

type Headers = Record<string, string>;
type Json = Record<string, unknown> & { id: string };
interface Hit {
  kind: string;
  id: string;
  title: string;
  detail?: string;
  list_id?: string;
}

let database: Awaited<ReturnType<typeof createTestDb>>;
let house: Awaited<ReturnType<typeof openHouse>>;
let ana: Headers;
let bruno: Headers;
let clara: Headers;

beforeAll(async () => {
  database = await createTestDb();
  await migrate(database.db);
});
afterAll(async () => {
  await house.app.close();
  await database.drop();
});

const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object, headers = ana) =>
  house.app.inject({
    method,
    url: `/api/v1${url}`,
    headers,
    ...(payload && { payload }),
  });

const create = async (url: string, payload: object, headers = ana) => {
  const response = await call('POST', url, payload, headers);
  expect(response.statusCode, response.body).toBe(201);
  return response.json() as Json;
};

const search = async (q: string, headers = ana) => {
  const response = await call('POST', '/search', { q }, headers);
  expect(response.statusCode, response.body).toBe(200);
  return response.json() as Hit[];
};
const titles = async (q: string, headers = ana) => (await search(q, headers)).map((hit) => hit.title);

const personOf = async (userId: string) =>
  (await database.db.query('select person_id from "user" where id = $1', [userId])).rows[0].person_id as string;

let ids: {
  bag: string;
  dog: string;
  market: string;
  gifts: string;
  helena: string;
  anaPerson: string;
};

/** A família de exemplo (docs/familia-de-exemplo.md): a Clara é criança e só entra pelo celular. */
beforeEach(async () => {
  await house?.app.close();
  house = await openHouse(database.db);
  await seedTags(database.db);
  await seedDocumentTypes(database.db);
  ana = await house.web('ana');
  bruno = await house.web('bruno');
  const claraId = await addUser(database.db, 'clara');
  const phone = await house.phone(claraId);
  await database.db.query(`update "user" set role = 'child' where id = $1`, [claraId]);
  clara = { ...phone.auth, 'x-requested-with': 'lar' };
  const claraPerson = await personOf(claraId);
  const anaPerson = await personOf(house.ana);

  const davi = await create('/people', {
    name: 'Davi Souza',
    nickname: 'Davi',
  });
  const kids = await create('/groups', {
    name: 'filhos',
    member_person_ids: [claraPerson, davi.id],
  });
  const helena = await create('/people', {
    name: 'Helena Lima',
    kinship: 'avó materna',
    phone: '11 98888-7777',
  });
  const bag = await create('/tasks', {
    title: 'Arrumar a mochila',
    assignee_person_id: claraPerson,
  });
  const dog = await create('/tasks', {
    title: 'Dar comida ao cachorro',
    assignee_group_id: kids.id,
  });
  await create('/tasks', {
    title: 'Levar o lixo reciclável',
    assignee_person_id: await personOf(house.bruno),
  });
  await create('/tasks', { title: 'Renovar a CNH', due_date: '2027-07-15' });

  const market = await create('/lists', {
    name: 'Mercado',
    kind: 'shopping',
    icon: 'cart',
  });
  const gifts = await create('/lists', {
    name: 'Presentes',
    kind: 'other',
    icon: 'gift',
  });
  await create(`/lists/${market.id}/items`, { text: 'Leite' });
  await create(`/lists/${gifts.id}/items`, { text: 'Presente da Vó Helena' });
  await create(`/lists/${market.id}/favorites`, { text: 'Ovos' });

  await create('/events', {
    title: 'Reunião de pais',
    starts_at: '2027-06-15T19:00:00-03:00',
    ends_at: '2027-06-15T20:00:00-03:00',
  });
  await create('/documents', {
    person_ids: [anaPerson],
    type_id: TYPES.cnh,
    expires_on: '2027-07-20',
    number: 'FZ123456',
  });
  await create('/reminders', {
    title: 'Natação: levar touca',
    origin: 'manual',
    recipient_user_ids: [house.ana, house.bruno],
    fires_at: '2027-06-09T16:00:00-03:00',
    timezone: 'America/Sao_Paulo',
  });
  await create(
    '/reminders',
    {
      title: 'Tirar a roupa da máquina',
      origin: 'manual',
      recipient_user_ids: [house.bruno],
      fires_at: '2027-06-09T21:00:00-03:00',
      timezone: 'America/Sao_Paulo',
    },
    bruno,
  );
  ids = {
    bag: bag.id,
    dog: dog.id,
    market: market.id,
    gifts: gifts.id,
    helena: helena.id,
    anaPerson,
  };
});

describe('o que cada um acha', () => {
  it('critério 2 a 5: acento, caixa, item de lista e várias palavras', async () => {
    expect(await titles('reuniao')).toEqual(['Reunião de pais']);
    expect(await titles('MOCHILA')).toEqual(['Arrumar a mochila']);
    const [leite] = await search('leite');
    expect(leite).toMatchObject({
      kind: 'list_item',
      title: 'Leite',
      detail: 'em Mercado',
      list_id: ids.market,
    });
    expect(await titles('cnh ana')).toEqual(['CNH']);
    expect(await titles('cnh')).toEqual(expect.arrayContaining(['Renovar a CNH', 'CNH']));
  });

  it('critério 6: o lembrete só aparece para quem criou ou é avisado', async () => {
    expect(await titles('roupa', bruno)).toEqual(['Tirar a roupa da máquina']);
    expect(await titles('roupa', ana)).toEqual([]);
    expect(await titles('touca', ana)).toEqual(['Natação: levar touca']);
    expect(await titles('touca', bruno)).toEqual(['Natação: levar touca']);
    expect(await titles('touca', clara)).toEqual([]);
  });

  it('critério 8: o número do documento não casa nem aparece (por título, tipo e pessoa acha)', async () => {
    expect(await search('FZ123456', bruno)).toEqual([]);
    const hits = await search('cnh ana', bruno);
    expect(hits).toHaveLength(1);
    expect(JSON.stringify(hits)).not.toContain('FZ123456');
  });

  it('documento de duas pessoas aparece uma vez, com os dois nomes, e acha por qualquer uma', async () => {
    const { rows } = await database.db.query(`select id from person where name ilike 'Bruno%'`);
    const bruno = rows[0].id as string;
    const anaId = (await call('GET', '/documents')).json()[0].person_ids[0] as string;
    await create('/documents', { person_ids: [anaId, bruno], type_id: TYPES.rg, title: 'Certidão de casamento' });
    const hits = await search('casamento');
    expect(hits).toHaveLength(1);
    expect(hits[0]!.detail).toMatch(/^RG · .+ e .+/);
    expect(await search('casamento bruno')).toHaveLength(1);
  });

  it('critério 9: a criança só acha o que a listagem dela mostra', async () => {
    expect(await titles('mochila', clara)).toEqual(['Arrumar a mochila']);
    expect(await titles('cachorro', clara)).toEqual(['Dar comida ao cachorro']);
    expect(await titles('lixo', clara)).toEqual([]);
    expect(await titles('presente', clara)).toEqual([]);
    expect(await titles('leite', clara)).toEqual(['Leite']);
    expect(await titles('rg', clara)).toEqual([]);
    expect(await titles('cnh', clara)).toEqual([]);
    expect(await titles('reuniao', clara)).toEqual(['Reunião de pais']);
    expect(await titles('avó materna', clara)).toEqual([]);
    expect(await titles('11 98888', clara)).toEqual([]);
    expect(await search('helena', clara)).toEqual([expect.objectContaining({ kind: 'person', title: 'Helena Lima' })]);
    expect((await search('helena', clara))[0]).not.toHaveProperty('detail');
  });

  it('os adultos acham por parentesco e acham a lista de presentes', async () => {
    expect(await search('avó materna', bruno)).toEqual([
      expect.objectContaining({
        kind: 'person',
        title: 'Helena Lima',
        detail: 'avó materna',
      }),
    ]);
    expect((await titles('presente', ana)).sort()).toEqual(['Presente da Vó Helena', 'Presentes']);
  });

  it('não busca por telefone, login, grupo, etiqueta nem favorito', async () => {
    expect(await search('98888')).toEqual([]);
    expect(await search('clara')).toEqual([expect.objectContaining({ kind: 'person' })]);
    expect(await search('filhos')).toEqual([]);
    expect(await search('escola')).toEqual([]);
    expect(await search('ovos')).toEqual([]);
  });

  it('critério 10: apagado não aparece', async () => {
    expect(await titles('mochila')).toHaveLength(1);
    expect((await call('DELETE', `/tasks/${ids.bag}`)).statusCode).toBe(204);
    expect(await titles('mochila')).toEqual([]);
  });

  it('lista arquivada aparece como Arquivada', async () => {
    expect((await call('PATCH', `/lists/${ids.market}`, { archived: true })).statusCode).toBe(200);
    expect(await search('mercado')).toEqual([expect.objectContaining({ kind: 'list', detail: 'Arquivada' })]);
  });

  it('mostra até 5 por módulo, e o corte vem depois do filtro de permissão', async () => {
    for (let i = 0; i < 6; i += 1) await create('/tasks', { title: `Xadrez ${i}` });
    await create('/tasks', {
      title: 'Xadrez da Clara',
      assignee_person_id: await personOf((await claraUser())!),
    });
    expect((await search('xadrez')).filter((hit) => hit.kind === 'task')).toHaveLength(5);
    expect(await titles('xadrez', clara)).toEqual(['Xadrez da Clara']);
  });

  it('põe antes o que começa pelo termo', async () => {
    await create('/tasks', { title: 'Comprar pilha' });
    await create('/tasks', { title: 'Pilha do relógio' });
    await create('/tasks', { title: 'Trocar a pilha', notes: 'pilha' });
    expect(await titles('pilha')).toEqual(['Pilha do relógio', 'Comprar pilha', 'Trocar a pilha']);
  });
});

const claraUser = async () =>
  (await database.db.query(`select id from "user" where login = 'clara'`)).rows[0]?.id as string | undefined;

describe('o contrato', () => {
  it.each(['a', '  a  ', ' ', '	x', 'x'.repeat(101), 'ab\u0000'])('recusa o termo %j', async (q) => {
    expect((await call('POST', '/search', { q })).statusCode).toBe(400);
  });

  it('exige sessão ou token e o cabeçalho anti-CSRF', async () => {
    const bare = await house.app.inject({
      method: 'POST',
      url: '/api/v1/search',
      headers: { 'x-requested-with': 'lar' },
      payload: { q: 'leite' },
    });
    expect(bare.statusCode).toBe(401);
    const noCsrf = { cookie: ana.cookie! };
    expect((await call('POST', '/search', { q: 'leite' }, noCsrf)).statusCode).toBe(403);
  });

  it('critério 12: o log da casa não guarda o termo', async () => {
    await search('segredinho-da-busca');
    expect(house.log.text).toContain('/api/v1/search');
    expect(house.log.text).not.toContain('segredinho');
  });

  it('critério 13: tudo o que volta está na listagem do módulo para a mesma pessoa', async () => {
    const lists: Record<string, string> = {
      task: '/tasks',
      list: '/lists',
      event: '/events',
      reminder: '/reminders',
      person: '/people',
      document: '/documents',
    };
    for (const headers of [ana, bruno, clara]) {
      for (const q of ['an', 're', 'de', 'ana', 'presente', 'cnh', 'roupa', 'helena']) {
        for (const hit of await search(q, headers)) {
          if (hit.kind === 'list_item') {
            const items = (await call('GET', `/lists/${hit.list_id}/items`, undefined, headers)).json() as Json[];
            expect(items.map((row) => row.id)).toContain(hit.id);
            continue;
          }
          const rows = (await call('GET', lists[hit.kind]!, undefined, headers)).json() as Json[];
          expect(
            rows.map((row) => row.id),
            `${hit.kind} ${hit.title}`,
          ).toContain(hit.id);
        }
      }
    }
  });
});
