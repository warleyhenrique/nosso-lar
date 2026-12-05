// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '../src/api';
import { App } from '../src/App';

const MINUTE = 60_000;
const ana: Me = {
  user_id: '019c0000-0000-7000-8000-000000000001',
  person_id: '019c0000-0000-7000-8000-000000000002',
  login: 'ana',
  name: 'Ana',
  initial: 'A',
  color: 'person.1',
  role: 'admin',
  must_change_password: false,
};

type Answer = () => Response;
const json = (body: object, status = 200): Answer => () => Response.json(body, { status });
const empty = (): Answer => () => new Response(null, { status: 204 });

let routes: Record<string, Answer>;
let calls: Request[];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  calls = [];
  routes = {
    'GET /api/v1/hello': json({ home_name: 'Casa Souza', users: [] }),
    'GET /api/v1/session': json({ error: 'unauthenticated' }, 401),
  };
  vi.stubGlobal('fetch', async (request: Request) => {
    calls.push(request.clone());
    return routes[`${request.method} ${new URL(request.url).pathname}`]!();
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const sessionCalls = () => calls.filter((c) => c.method === 'GET' && c.url.endsWith('/session')).length;

async function enter() {
  await screen.findByText('Quem está entrando?');
  type('Login', 'ana');
  type('Senha', 'janela-verde-42');
  press('Entrar');
}

describe('Entrar', () => {
  it('envia login, senha e "lembrar", com o cabeçalho contra CSRF', async () => {
    routes['POST /api/v1/session'] = json(ana);
    render(<App />);
    await screen.findByText('Quem está entrando?');
    fireEvent.click(screen.getByLabelText('Lembrar neste computador por 30 dias'));
    await enter();

    expect(await screen.findByText('Olá, Ana')).toBeTruthy();
    const sent = calls.find((c) => c.method === 'POST')!;
    expect(sent.headers.get('x-requested-with')).toBe('lar');
    expect(await sent.json()).toEqual({ login: 'ana', password: 'janela-verde-42', remember: true });
  });

  it.each([
    [{ error: 'invalid_credentials' }, 401, 'Login ou senha não conferem.'],
    [{ error: 'too_many_attempts', retry_after_seconds: 120 }, 429, 'Muitas tentativas. Tente de novo em 2 min.'],
    [{ error: 'web_not_allowed' }, 403, 'Crianças entram só pelo app.'],
  ])('mostra o que fazer quando a API responde %o', async (body, status, message) => {
    routes['POST /api/v1/session'] = json(body, status);
    render(<App />);
    await enter();
    expect((await screen.findByRole('alert')).textContent).toContain(message);
  });

  it('avisa quando a casa não responde', async () => {
    routes['POST /api/v1/session'] = () => {
      throw new TypeError('sem rede');
    };
    render(<App />);
    await enter();
    expect((await screen.findByRole('alert')).textContent).toContain('Confira se a VPN está ligada.');
  });
});

describe('troca obrigatória', () => {
  beforeEach(() => {
    routes['POST /api/v1/session'] = json({ ...ana, must_change_password: true });
  });

  it('não envia senhas diferentes', async () => {
    render(<App />);
    await enter();
    await screen.findByText('Crie sua senha');
    type('Nova senha', 'telhado-azul-77');
    type('Repetir a nova senha', 'telhado-azul-78');
    press('Salvar senha');

    expect((await screen.findByRole('alert')).textContent).toContain('não estão iguais');
    expect(calls.some((c) => c.url.endsWith('/me/password'))).toBe(false);
  });

  it('depois de salvar, vai para o Início', async () => {
    routes['POST /api/v1/me/password'] = empty();
    render(<App />);
    await enter();
    await screen.findByText('Crie sua senha');
    routes['GET /api/v1/session'] = json(ana);
    type('Nova senha', 'telhado-azul-77');
    type('Repetir a nova senha', 'telhado-azul-77');
    press('Salvar senha');
    expect(await screen.findByText('Olá, Ana')).toBeTruthy();
  });
});

describe('sessão parada', () => {
  beforeEach(() => {
    routes['GET /api/v1/session'] = json(ana);
  });

  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it('não pergunta nada antes de 15 minutos e depois volta para Entrar', async () => {
    render(<App />);
    await screen.findByText('Olá, Ana');
    routes['GET /api/v1/session'] = json({ error: 'session_expired' }, 401);

    await wait(14 * MINUTE);
    expect(sessionCalls()).toBe(1);

    await wait(2 * MINUTE);
    expect(await screen.findByText('Quem está entrando?')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('Sua sessão fechou');
    expect(sessionCalls()).toBe(2);
  });

  it('espera quando outra aba usou a sessão há pouco', async () => {
    render(<App />);
    await screen.findByText('Olá, Ana');
    await wait(10 * MINUTE);
    localStorage.setItem('lar.lastCall', String(Date.now()));
    await wait(10 * MINUTE);
    expect(sessionCalls()).toBe(1);
  });

  it('sai quando outra aba vê a sessão fechar', async () => {
    render(<App />);
    await screen.findByText('Olá, Ana');
    routes['GET /api/v1/session'] = json({ error: 'unauthenticated' }, 401);
    await act(async () => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'lar.lastCall', newValue: null }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(await screen.findByText('Quem está entrando?')).toBeTruthy();
  });

  it('só resposta autenticada conta como uso', async () => {
    routes['GET /api/v1/session'] = json({ error: 'unauthenticated' }, 401);
    render(<App />);
    await screen.findByText('Quem está entrando?');
    expect(localStorage.getItem('lar.lastCall')).toBeNull();
  });

  it('sessão lembrada continua aberta', async () => {
    render(<App />);
    await screen.findByText('Olá, Ana');
    await wait(31 * MINUTE);
    expect(screen.getByText('Olá, Ana')).toBeTruthy();
  });
});
