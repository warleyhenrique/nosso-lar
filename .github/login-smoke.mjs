/* global fetch, process, console */
// Roda dentro do contêiner da API, no CI: prova que a imagem tem o CLI, as migrações,
// a lista de senhas e o site.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';

const base = 'http://127.0.0.1:3000';
const headers = { 'x-requested-with': 'lar', 'content-type': 'application/json' };

const login = await fetch(`${base}/api/v1/session`, {
  method: 'POST',
  headers,
  body: JSON.stringify({ login: 'ana', password: process.env.SENHA_TEMPORARIA, remember: false }),
});
assert.equal(login.status, 200);
const cookie = login.headers.getSetCookie()[0].split(';')[0];

const change = await fetch(`${base}/api/v1/me/password`, {
  method: 'POST',
  headers: { ...headers, cookie },
  body: JSON.stringify({ new_password: 'telhado-azul-77' }),
});
assert.equal(change.status, 204);

const me = await (await fetch(`${base}/api/v1/session`, { headers: { cookie } })).json();
assert.equal(me.must_change_password, false);

const page = await fetch(`${base}/`);
const html = await page.text();
assert.equal(page.status, 200);
assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
const script = /src="(\/assets\/[^"]+\.js)"/.exec(html)[1];
assert.equal((await fetch(`${base}${script}`)).status, 200);

// Enviar uma foto, dá-la a uma pessoa e baixar: prova a pasta de arquivos na imagem.
// Um JPEG só com os cabeçalhos: 512 x 512, sem metadados.
const photo = Buffer.from('ffd8ffc0000b080200020001011100ffda0008010100003f0000ffd9', 'hex');
const sha = createHash('sha256').update(photo).digest('hex');
const upload = await fetch(`${base}/api/v1/blobs/${sha}`, {
  method: 'PUT',
  headers: { ...headers, 'content-type': 'application/octet-stream', cookie },
  body: photo,
});
assert.equal(upload.status, 201);
const person = await fetch(`${base}/api/v1/people`, {
  method: 'POST',
  headers: { ...headers, cookie },
  body: JSON.stringify({ name: 'Davi Souza', photo_sha256: sha }),
});
assert.equal(person.status, 201);
const got = await fetch(`${base}/api/v1/blobs/${sha}`, { headers: { cookie } });
assert.equal(got.status, 200);
assert.ok(photo.equals(Buffer.from(await got.arrayBuffer())));

// Parear, usar o token e desconectar pela web: prova a migração dos celulares na imagem.
const pair = await fetch(`${base}/api/v1/devices`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    user_id: me.user_id,
    password: 'telhado-azul-77',
    device_name: 'Celular do CI',
    app_version: 'ci',
  }),
});
assert.equal(pair.status, 201);
const { device_id: deviceId, token } = await pair.json();
const auth = { authorization: `Bearer ${token}` };
assert.equal((await fetch(`${base}/api/v1/devices/current`, { headers: auth })).status, 200);
const revoke = await fetch(`${base}/api/v1/devices/${deviceId}`, {
  method: 'DELETE',
  // Sem content-type: não há corpo.
  headers: { 'x-requested-with': 'lar', cookie },
});
assert.equal(revoke.status, 204);
const after = await fetch(`${base}/api/v1/devices/current`, { headers: auth });
assert.equal(after.status, 401);
assert.equal((await after.json()).error, 'device_revoked');

console.log('Login, troca de senha, site, foto e pareamento funcionando.');
