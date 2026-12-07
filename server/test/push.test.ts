// F0.6: endereço de push, cifra e quem é avisado (docs/05-sync.md, docs/06-seguranca.md).
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { parsePushEndpoint } from '../src/push/endpoint.js';
import { encrypt } from '../src/push/webpush.js';
import { createTestDb } from './helpers/db.js';
import { addUser } from './helpers/family.js';
import { csrf, openHouse } from './helpers/house.js';

const ORIGIN = 'https://push.casa.example.test';
const HELENA = { name: 'Helena Prado', lives_here: false };
const b64 = (value: string) => Buffer.from(value, 'base64url');

/** O que o distribuidor entrega ao app, e a decifragem que o conector faz. */
function subscriber(topic: string) {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const secret = randomBytes(16);
  const registration = {
    endpoint: `${ORIGIN}/${topic}?up=1`,
    key: ecdh.getPublicKey().toString('base64url'),
    auth: secret.toString('base64url'),
  };
  const read = (body: Buffer) => {
    const salt = body.subarray(0, 16);
    const server = body.subarray(21, 21 + body[20]!);
    const sealed = body.subarray(21 + server.length);
    const derive = (ikm: Buffer, with_: Buffer, info: Buffer, size: number) =>
      Buffer.from(hkdfSync('sha256', ikm, with_, info, size));
    const info = Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), server]);
    const ikm = derive(ecdh.computeSecret(server), secret, info, 32);
    const decipher = createDecipheriv(
      'aes-128-gcm',
      derive(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16),
      derive(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12),
    );
    decipher.setAuthTag(sealed.subarray(-16));
    const plain = Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()]);
    return plain.subarray(0, -1).toString();
  };
  return { registration, topic, read };
}

describe('cifra do push', () => {
  it('reproduz o exemplo do apêndice A da RFC 8291', () => {
    const body = encrypt(
      b64('V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24'),
      'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
      'BTBZMqHH6r4Tts7J_aSIgg',
      { salt: b64('DGv6ra1nlYgDCS1FRnbzlw'), privateKey: b64('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw') },
    );
    expect(body.toString('base64url')).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6Tlz' +
        'AC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });
});

describe('endereço de push (SSRF)', () => {
  it.each([`${ORIGIN}/upAb_-12?up=1`, `${ORIGIN}/upAb_-12`, `${ORIGIN}:443/upAb_-12`])('aceita %s', (raw) => {
    expect(parsePushEndpoint(raw, ORIGIN)).toBe(`${ORIGIN}/upAb_-12`);
  });

  it.each([
    'http://push.casa.example.test/upabc',
    'https://ntfy.sh/upabc',
    'https://push.casa.example.test.evil.test/upabc',
    'https://push.casa.example.test:8443/upabc',
    'https://eu@push.casa.example.test/upabc',
    'https://127.0.0.1/upabc',
    `${ORIGIN}/upabc#x`,
    `${ORIGIN}/upabc?up=2`,
    `${ORIGIN}/v1/health`,
    `${ORIGIN}/up`,
    `${ORIGIN}/up${'a'.repeat(63)}`,
    `${ORIGIN}/upa%2Fb`,
    `${ORIGIN}/v1/../upabc`,
    `${ORIGIN}/upabc `,
    'nada',
  ])('recusa %s', (raw) => {
    expect(parsePushEndpoint(raw, ORIGIN)).toBeNull();
  });
});

let database: Awaited<ReturnType<typeof createTestDb>>;
let house: Awaited<ReturnType<typeof openHouse>>;
let sent: { topic: string; body: Buffer }[];
let answer: () => Promise<number>;
const WINDOW = 300;

beforeAll(async () => {
  database = await createTestDb();
  await migrate(database.db);
});
afterAll(() => database.drop());
beforeEach(async () => {
  sent = [];
  answer = async () => 200;
  house = await openHouse(database.db, {
    push: {
      origin: ORIGIN,
      windowMs: WINDOW,
      send: (topic, body) => {
        sent.push({ topic, body });
        return answer();
      },
    },
  });
});
afterEach(() => house.app.close());

const register = (auth: Record<string, string>, payload: object) =>
  house.app.inject({
    method: 'PUT',
    url: '/api/v1/devices/current/push',
    headers: { ...csrf, ...auth },
    payload,
  });

/** Um celular pareado que já informou o endereço. */
async function phone(userId: string, topic: string) {
  const paired = await house.phone(userId);
  const sub = subscriber(topic);
  expect((await register(paired.auth, sub.registration)).statusCode).toBe(204);
  return { ...paired, ...sub };
}

const devices = async (headers: Record<string, string>) =>
  (await house.app.inject({ method: 'GET', url: '/api/v1/devices', headers })).json() as {
    id: string;
    push: boolean;
  }[];

const createOnWeb = async (name = 'Helena Prado') =>
  house.app.inject({
    method: 'POST',
    url: '/api/v1/people',
    headers: await house.web('ana'),
    payload: { ...HELENA, name },
  });

const settle = () => house.app.notifier!.idle();
const topics = () => sent.map((item) => item.topic).sort();

describe('registro do endereço', () => {
  it('guarda, mostra na lista e esquece', async () => {
    const ana = await phone(house.ana, 'upana');
    expect((await devices(ana.auth))[0]!.push).toBe(true);

    const gone = await house.app.inject({
      method: 'DELETE',
      url: '/api/v1/devices/current/push',
      headers: { ...csrf, ...ana.auth },
    });

    expect(gone.statusCode).toBe(204);
    expect((await devices(ana.auth))[0]!.push).toBe(false);
    expect(house.log.text).not.toContain('upana');
  });

  it('recusa endereço de fora e chave que não cifra', async () => {
    const ana = await house.phone(house.ana);
    const { registration } = subscriber('upana');

    const outside = await register(ana.auth, { ...registration, endpoint: 'https://ntfy.sh/upana' });
    const broken = await register(ana.auth, { ...registration, key: 'A'.repeat(87) });

    expect(outside.json()).toEqual({ error: 'push_endpoint_not_allowed' });
    expect(broken.json()).toEqual({ error: 'invalid_request' });
  });

  it('não vale com a sessão web', async () => {
    const response = await register(await house.web('ana'), subscriber('upana').registration);
    expect(response.statusCode).toBe(401);
  });

  it('celular de usuário desativado não registra nem apaga', async () => {
    const ana = await house.phone(house.ana);
    await database.db.query('update "user" set active = false where id = $1', [house.ana]);

    const put = await register(ana.auth, subscriber('upana').registration);
    const gone = await house.app.inject({
      method: 'DELETE',
      url: '/api/v1/devices/current/push',
      headers: { ...csrf, ...ana.auth },
    });

    expect([put.statusCode, gone.statusCode]).toEqual([401, 401]);
  });

  it('casa sem push configurado recusa o endereço', async () => {
    await house.app.close();
    house = await openHouse(database.db);
    const ana = await house.phone(house.ana);

    const response = await register(ana.auth, subscriber('upana').registration);

    expect(response.json()).toEqual({ error: 'push_endpoint_not_allowed' });
  });

  it('desconectar o celular apaga o endereço', async () => {
    const ana = await phone(house.ana, 'upana');
    const [device] = await devices(ana.auth);

    await house.app.inject({
      method: 'DELETE',
      url: `/api/v1/devices/${device!.id}`,
      headers: await house.web('ana'),
    });

    const { rows } = await database.db.query('select push_endpoint, push_key, push_auth from device');
    expect(rows).toEqual([{ push_endpoint: null, push_key: null, push_auth: null }]);
  });
});

describe('quem é avisado', () => {
  it('uma gravação pela web avisa todos os celulares, sem carregar dado', async () => {
    const ana = await phone(house.ana, 'upana');
    await phone(house.bruno, 'upbruno');

    expect((await createOnWeb()).statusCode).toBe(201);
    await settle();

    expect(topics()).toEqual(['upana', 'upbruno']);
    expect(ana.read(sent.find((item) => item.topic === 'upana')!.body)).toBe('1');
    expect(house.log.text).toContain('push enviado');
    expect(house.log.text).not.toContain('upana');
  });

  it('o envio de um celular avisa os outros, não o próprio, e o outro puxa a pessoa', async () => {
    const ana = await phone(house.ana, 'upana');
    const bruno = await phone(house.bruno, 'upbruno');
    await bruno.client.sync();
    const id = ana.client.create(HELENA);

    await ana.client.sync();
    await settle();
    expect(topics()).toEqual(['upbruno']);

    await bruno.client.sync();
    expect(bruno.client.person(id)).toMatchObject({ name: 'Helena Prado' });
  });

  it('reenvio e lote todo rejeitado não avisam', async () => {
    const ana = await phone(house.ana, 'upana');
    await phone(house.bruno, 'upbruno');
    ana.client.create(HELENA);
    await ana.client.send();
    await settle();
    sent.length = 0;
    await new Promise((resolve) => setTimeout(resolve, WINDOW));

    await ana.client.send();
    ana.client.pending = [];
    ana.client.create({ name: '' });
    await ana.client.push();
    await settle();

    expect(sent).toEqual([]);
  });

  it('mudança em lista que não é de compras não acorda celular de criança', async () => {
    await phone(house.ana, 'upana');
    await phone(house.bruno, 'upbruno');
    // A criança não entra na web: é um celular pareado antes de o papel virar criança.
    await database.db.query(`update "user" set role = 'child' where id = $1`, [house.bruno]);
    const headers = await house.web('ana');
    const create = async (url: string, payload: object) => {
      const response = await house.app.inject({ method: 'POST', url: `/api/v1${url}`, headers, payload });
      expect(response.statusCode).toBe(201);
      await settle();
      return (response.json() as { id: string }).id;
    };

    const gifts = await create('/lists', { name: 'Presentes', kind: 'other' });
    await create(`/lists/${gifts}/items`, { text: 'Presente da Vó Helena' });
    await new Promise((resolve) => setTimeout(resolve, WINDOW * 2));
    expect(topics()).not.toContain('upbruno');
    expect(topics()).toContain('upana');

    await create('/lists', { name: 'Farmácia', kind: 'shopping' });
    await vi.waitFor(() => expect(topics()).toContain('upbruno'), { timeout: WINDOW * 4 });
  });

  it('não avisa usuário desativado', async () => {
    await phone(house.ana, 'upana');
    await phone(house.bruno, 'upbruno');
    await database.db.query('update "user" set active = false where id = $1', [house.bruno]);

    await createOnWeb();
    await settle();

    expect(topics()).toEqual(['upana']);
  });

  it('junta a rajada e ainda avisa depois da última gravação', async () => {
    await phone(house.ana, 'upana');
    const web = await house.web('ana');

    for (let i = 0; i < 5; i += 1) {
      await house.app.inject({
        method: 'POST',
        url: '/api/v1/people',
        headers: web,
        payload: { name: `Pessoa ${i}` },
      });
      await settle();
    }
    const during = sent.length;
    await vi.waitFor(() => expect(sent.length).toBeGreaterThan(during), { timeout: WINDOW * 4 });

    expect(during).toBeLessThan(5);
  });
});

describe('falhas', () => {
  it('410 do ntfy faz a casa esquecer o endereço', async () => {
    const ana = await phone(house.ana, 'upana');
    answer = async () => 410;

    await createOnWeb();
    await settle();

    expect((await devices(ana.auth))[0]!.push).toBe(false);
  });

  it('ntfy fora do ar não derruba a gravação nem leva o endereço ao log', async () => {
    const ana = await phone(house.ana, 'upana');
    answer = async () => {
      throw new TypeError(`não alcancei ${ORIGIN}/upana`);
    };

    expect((await createOnWeb()).statusCode).toBe(201);
    await settle();

    expect(house.log.text).toContain('push falhou');
    expect(house.log.text).not.toContain('upana');
    expect((await devices(ana.auth))[0]!.push).toBe(true);
  });
});

describe('lembretes: só quem vê é acordado', () => {
  const AT = '2027-06-11T19:30:00.000Z';
  const quiet = async () => {
    await settle();
    await new Promise((resolve) => setTimeout(resolve, WINDOW));
    await settle();
    sent.length = 0;
  };

  async function threePhones() {
    const ana = await phone(house.ana, 'upana');
    const bruno = await phone(house.bruno, 'upbruno');
    await phone(await addUser(database.db, 'helena', { role: 'member' }), 'uphelena');
    const id = ana.client.create(
      { title: 'Levar touca', origin: 'manual', recipient_user_ids: [house.ana, house.bruno], fires_at: AT },
      'reminder',
    );
    await quiet();
    await ana.client.sync();
    await settle();
    return { ana, bruno, id };
  }

  it('criar acorda os avisados; o "Feito" acorda o outro, não quem marcou', async () => {
    const { ana, id } = await threePhones();
    expect(topics()).toEqual(['upbruno']);
    await quiet();
    ana.client.create({ reminder_id: id, occurrence_at: AT, action: 'done' }, 'reminder_ack');
    await ana.client.sync();
    await settle();
    expect(topics()).toEqual(['upbruno']);
  });

  it('"Dispensar" não acorda mais ninguém, e quem sai dos avisados é acordado', async () => {
    const { ana, bruno, id } = await threePhones();
    await bruno.client.sync();
    await quiet();
    bruno.client.create({ reminder_id: id, occurrence_at: AT, action: 'dismissed' }, 'reminder_ack');
    await bruno.client.sync();
    await settle();
    expect(topics()).toEqual([]);
    ana.client.change(id, { recipient_user_ids: [house.ana] }, 'reminder');
    await ana.client.sync();
    await settle();
    expect(topics()).toEqual(['upbruno']);
  });
});
