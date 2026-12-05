// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { List, ListItem } from '../src/api';
import { ListsScreen, UNDO_MS } from '../src/lists';

const market: List = {
  id: '019c0000-0000-7000-8000-00000000d001',
  name: 'Mercado',
  kind: 'shopping',
  icon: 'cart',
  position: 0,
  archived: false,
};
const item = (n: number, text: string, fields: Partial<ListItem> = {}): ListItem => ({
  id: `019c0000-0000-7000-8000-00000000d1${String(n).padStart(2, '0')}`,
  list_id: market.id,
  text,
  checked: false,
  position: n,
  ...fields,
});

let items: ListItem[];
let calls: Request[];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  calls = [];
  items = [item(1, 'leite', { quantity: '2' }), item(2, 'pão')];
  vi.stubGlobal('fetch', async (request: Request) => {
    calls.push(request.clone());
    if (request.method === 'DELETE') return new Response(null, { status: 204 });
    if (request.method !== 'GET') return Response.json(items[0], { status: request.method === 'POST' ? 201 : 200 });
    const path = new URL(request.url).pathname;
    if (path.endsWith('/lists')) return Response.json([market]);
    return Response.json(path.endsWith('/items') ? items : []);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const open = async () => {
  render(<ListsScreen onExpired={() => {}} />);
  await screen.findByRole('heading', { name: 'Mercado' });
};
const sent = (method: string) => calls.filter((call) => call.method === method);
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('Listas', () => {
  it('adiciona e marca', async () => {
    await open();
    await screen.findByRole('checkbox', { name: /leite/ });
    type('Adicionar à lista', 'banana');
    press('Adicionar');
    await vi.waitFor(() => expect(sent('POST')).toHaveLength(1));
    expect(await sent('POST')[0]!.json()).toEqual({ text: 'banana' });

    fireEvent.click(screen.getByRole('checkbox', { name: /leite/ }));
    await vi.waitFor(() => expect(sent('PATCH')).toHaveLength(1));
    expect(await sent('PATCH')[0]!.json()).toEqual({ checked: true });
  });

  it('item sem texto não faz nada', async () => {
    await open();
    await screen.findByRole('checkbox', { name: /leite/ });
    press('Adicionar');
    expect(sent('POST')).toHaveLength(0);
  });

  it('critério 2: avisa que "Leite" já está e soma a quantidade', async () => {
    await open();
    await screen.findByRole('checkbox', { name: /leite/ });
    type('Adicionar à lista', 'Leite');
    press('Adicionar');
    expect(screen.getByRole('status').textContent).toContain('leite já está na lista.');
    expect(sent('POST')).toHaveLength(0);
    press('Somar a quantidade');
    await vi.waitFor(() => expect(sent('PATCH')).toHaveLength(1));
    expect(await sent('PATCH')[0]!.json()).toEqual({ quantity: '3' });
  });

  it('critério 7: "Limpar pegos" e "Desfazer" não apagam nada', async () => {
    items = [1, 2, 3].map((n) => item(n, `item ${n}`, { checked: true }));
    await open();
    await screen.findByText('Pegou tudo.');
    press('Limpar pegos');
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    press('Desfazer');
    expect(screen.getAllByRole('checkbox')).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(UNDO_MS * 2);
    expect(sent('DELETE')).toHaveLength(0);
  });

  it('sem desfazer, apaga os pegos depois de 4 s', async () => {
    items = [item(1, 'leite', { checked: true }), item(2, 'pão')];
    await open();
    await screen.findByRole('checkbox', { name: /leite/ });
    press('Limpar pegos');
    await vi.advanceTimersByTimeAsync(UNDO_MS - 500);
    expect(sent('DELETE')).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1000);
    await vi.waitFor(() => expect(sent('DELETE')).toHaveLength(1));
    expect(sent('DELETE')[0]!.url).toContain(items[0]!.id);
  });

  it('Alt com seta muda a ordem', async () => {
    await open();
    const bread = await screen.findByRole('checkbox', { name: /pão/ });
    fireEvent.keyDown(bread, { key: 'ArrowUp', altKey: true });
    await vi.waitFor(() => expect(sent('PATCH')).toHaveLength(1));
    expect(await sent('PATCH')[0]!.json()).toEqual({ position: 0 });
  });
});
