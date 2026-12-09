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
    'GET /api/v1/people': json([]),
    'GET /api/v1/groups': json([]),
    'GET /api/v1/users': json([]),
    'GET /api/v1/lists': json([]),
    'GET /api/v1/events': json([]),
    'GET /api/v1/event-exceptions': json([]),
    // O Hoje, que é a tela de entrada, junta todos os módulos.
    'GET /api/v1/tasks': json([]),
    'GET /api/v1/task-completions': json([]),
    'GET /api/v1/reminders': json([]),
    'GET /api/v1/reminder-acks': json([]),
    'GET /api/v1/documents': json([]),
    'GET /api/v1/document-types': json([]),
    'GET /api/v1/server/status': json({ alerts: [] }),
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
  window.history.replaceState(null, '', '/');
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

    expect(await screen.findByText('Conectado à casa')).toBeTruthy();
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

  it('depois de salvar, entra nas Listas', async () => {
    routes['POST /api/v1/me/password'] = empty();
    render(<App />);
    await enter();
    await screen.findByText('Crie sua senha');
    routes['GET /api/v1/session'] = json(ana);
    type('Nova senha', 'telhado-azul-77');
    type('Repetir a nova senha', 'telhado-azul-77');
    press('Salvar senha');
    expect(await screen.findByText('Conectado à casa')).toBeTruthy();
  });
});

describe('sessão parada', () => {
  beforeEach(() => {
    routes['GET /api/v1/session'] = json(ana);
  });

  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it('não pergunta nada antes de 15 minutos e depois volta para Entrar', async () => {
    render(<App />);
    await screen.findByText('Conectado à casa');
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
    await screen.findByText('Conectado à casa');
    await wait(10 * MINUTE);
    localStorage.setItem('lar.lastCall', String(Date.now()));
    await wait(10 * MINUTE);
    expect(sessionCalls()).toBe(1);
  });

  it('sai quando outra aba vê a sessão fechar', async () => {
    render(<App />);
    await screen.findByText('Conectado à casa');
    // A tela aparece antes de o App começar a ouvir as outras abas: espera os efeitos rodarem.
    await wait(0);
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
    await screen.findByText('Conectado à casa');
    await wait(31 * MINUTE);
    expect(screen.getByText('Conectado à casa')).toBeTruthy();
  });
});

describe('Família > Celulares', () => {
  const phone = (id: string, name: string, person: string) => ({
    id,
    name,
    user_id: '019c0000-0000-7000-8000-000000000001',
    person_name: person,
    initial: person[0]!,
    color: 'person.1',
    paired_at: '2027-06-10T12:00:00.000Z',
    last_seen_at: '2027-06-10T12:00:00.000Z',
    app_version: '0.4.0',
    push: false,
    current: false,
  });
  const mine = phone('019c0000-0000-7000-8000-0000000000a1', 'Celular da Ana', 'Ana');
  const other = phone('019c0000-0000-7000-8000-0000000000b1', 'Celular do Bruno', 'Bruno');

  const open = async (me: Me, devices: object[]) => {
    routes['GET /api/v1/session'] = json(me);
    routes['GET /api/v1/devices'] = json(devices);
    routes['GET /api/v1/people'] = json([{ id: me.person_id, name: me.name }]);
    routes['GET /api/v1/users'] = json([{ id: me.user_id, person_id: me.person_id, active: true }]);
    render(<App />);
    await screen.findByText('Conectado à casa');
    fireEvent.click(screen.getByRole('link', { name: 'Família' }));
  };

  it.each([
    ['desconecta', () => new Response(null, { status: 204 })],
    ['recarrega quando já não existe', () => Response.json({ error: 'not_found' }, { status: 404 })],
  ])('pede confirmação, %s e atualiza a lista', async (_label, answer) => {
    await open(ana, [mine, other]);
    await screen.findByText('Celular do Bruno');
    routes[`DELETE /api/v1/devices/${other.id}`] = answer;
    fireEvent.click(screen.getAllByRole('button', { name: 'Desconectar' })[1]!);
    expect(screen.getByText('Desconectar o Celular do Bruno?')).toBeTruthy();
    routes['GET /api/v1/devices'] = json([mine]);
    const buttons = screen.getAllByRole('button', { name: 'Desconectar' });
    await act(async () => {
      fireEvent.click(buttons[buttons.length - 1]!);
    });
    await screen.findByText('Celular da Ana');
    expect(screen.queryByText('Celular do Bruno')).toBeNull();
    expect(calls.find((c) => c.method === 'DELETE')!.headers.get('x-requested-with')).toBe('lar');
  });

  it('membro sem celular nenhum: a tela explica o que fazer', async () => {
    await open({ ...ana, role: 'member', name: 'Bruno' }, []);
    expect(await screen.findByText(/Nenhum celular conectado ainda/)).toBeTruthy();
    expect(screen.getByText('Celulares')).toBeTruthy();
  });
});

describe('barra lateral', () => {
  beforeEach(() => {
    routes['GET /api/v1/session'] = json(ana);
  });

  it('o início abre o Hoje, e a barra diz onde você está', async () => {
    window.history.replaceState(null, '', '/nao-existe');
    render(<App />);
    await screen.findByRole('heading', { name: /, Ana$/ });
    expect(window.location.pathname).toBe('/');
    expect(document.title).toBe('Hoje · Nosso Lar');
    expect(screen.getByRole('link', { name: 'Hoje' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Listas' }).getAttribute('aria-current')).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: 'Família' }));
    expect(screen.getByRole('link', { name: 'Família' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('heading', { name: 'Família' })).toBeTruthy();
  });

  it('Tarefas tem tela e endereço próprios', async () => {
    window.history.replaceState(null, '', '/listas');
    for (const path of ['tasks', 'task-completions', 'tags', 'people', 'groups', 'users', 'reminders'])
      routes[`GET /api/v1/${path}`] = json([]);
    render(<App />);
    await screen.findByRole('heading', { name: 'Listas' });
    fireEvent.click(screen.getByRole('link', { name: 'Tarefas' }));
    await act(() => vi.advanceTimersByTimeAsync(50));
    await act(() => vi.advanceTimersByTimeAsync(50));
    expect(window.location.pathname).toBe('/tarefas');
    expect(document.title).toBe('Tarefas · Nosso Lar');
    expect(document.title).toBe('Tarefas · Nosso Lar');
    expect(screen.getByRole('link', { name: 'Listas' }).getAttribute('aria-current')).toBeNull();
  });

  it('avisa quando a casa para de responder', async () => {
    window.history.replaceState(null, '', '/listas');
    render(<App />);
    // Só depois das listas: uma resposta atrasada delas repõe "Conectado à casa" por cima do erro.
    await screen.findByRole('heading', { name: 'Listas' });
    await screen.findByText('Conectado à casa');
    expect(screen.getByText('Ana')).toBeTruthy();
    routes['DELETE /api/v1/session'] = () => new Response(null, { status: 502 });
    press('Sair');
    expect(await screen.findByText('Sem conexão com a casa')).toBeTruthy();
    routes['DELETE /api/v1/session'] = json({ error: 'not_found' }, 404);
    press('Sair');
    expect(await screen.findByText('Conectado à casa')).toBeTruthy();
    routes['DELETE /api/v1/session'] = () => {
      throw new TypeError('sem rede');
    };
    press('Sair');
    expect(await screen.findByText('Sem conexão com a casa')).toBeTruthy();
    routes['DELETE /api/v1/session'] = empty();
    press('Sair');
    expect(await screen.findByText('Quem está entrando?')).toBeTruthy();
  });
});

describe('Busca em tudo (Ctrl K)', () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    routes['GET /api/v1/session'] = json(ana);
    routes['POST /api/v1/search'] = json([{ kind: 'task', id: '019c0000-0000-7000-8000-0000000000aa', title: 'Arrumar a mochila' }]);
  });

  it('Ctrl K abre a janela; escolher um resultado leva ao módulo e fecha a janela', async () => {
    window.history.replaceState(null, '', '/');
    render(<App />);
    await screen.findByRole('button', { name: 'Sair' });
    await act(() => vi.advanceTimersByTimeAsync(50));
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    const box = await screen.findByRole('combobox', { name: 'Buscar em tudo' });
    fireEvent.change(box, { target: { value: 'mochila' } });
    await act(() => vi.advanceTimersByTimeAsync(300));
    fireEvent.click(await screen.findByRole('option', { name: /Arrumar a mochila/ }));
    await act(() => vi.advanceTimersByTimeAsync(50));
    await act(() => vi.advanceTimersByTimeAsync(50));
    expect(window.location.pathname).toBe('/tarefas');
    expect(document.title).toBe('Tarefas · Nosso Lar');
    expect(document.querySelector<HTMLDialogElement>('dialog[aria-label="Buscar em tudo"]')!.open).toBe(false);
  });

  it('com outra janela aberta, Ctrl K não abre a busca', async () => {
    render(<App />);
    await screen.findByRole('button', { name: 'Sair' });
    await act(() => vi.advanceTimersByTimeAsync(50));
    const other = document.createElement('dialog');
    other.setAttribute('open', '');
    document.body.append(other);
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    expect(document.querySelector<HTMLDialogElement>('dialog[aria-label="Buscar em tudo"]')!.open).toBe(false);
    other.remove();
  });
});
