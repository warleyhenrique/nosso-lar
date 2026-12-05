/* global fetch, process, console */
// Roda dentro do contêiner da API, no CI: prova que a imagem tem o CLI, as migrações,
// a lista de senhas e o site.
import assert from 'node:assert/strict';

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

console.log('Login, troca de senha e site funcionando.');
