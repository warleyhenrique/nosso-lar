// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { List, ListFavorite, ListItem, Person } from '../src/api';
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

const clara: Person = {
  id: '019c0000-0000-7000-8000-00000000d201',
  name: 'Clara Souza',
  nickname: 'Clara',
  lives_here: true,
};
const favorite = (n: number, text: string, fields: Partial<ListFavorite> = {}): ListFavorite => ({
  id: `019c0000-0000-7000-8000-00000000d3${String(n).padStart(2, '0')}`,
  list_id: market.id,
  text,
  use_count: 0,
  ...fields,
});

let items: ListItem[];
let favorites: ListFavorite[];
let calls: Request[];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  calls = [];
  items = [item(1, 'leite'), item(2, 'pão')];
  favorites = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    calls.push(request.clone());
    if (request.method === 'DELETE') return new Response(null, { status: 204 });
    if (request.method !== 'GET') return Response.json(items[0], { status: request.method === 'POST' ? 201 : 200 });
    const path = new URL(request.url).pathname;
    if (path.endsWith('/lists')) return Response.json([market]);
    if (path.endsWith('/people')) return Response.json([clara]);
    if (path.endsWith('/favorites')) return Response.json(favorites);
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

  it('critério 2: avisa que "Leite" já está e não cria outro', async () => {
    await open();
    await screen.findByRole('checkbox', { name: /leite/ });
    type('Adicionar à lista', 'Leite');
    press('Adicionar');
    expect(screen.getByRole('status').textContent).toContain('leite já está na lista.');
    expect(sent('POST')).toHaveLength(0);
    // Não há quantidade para somar (ADR 0045): o texto fica no campo para mudar.
    expect(screen.queryByText(/Somar/)).toBeNull();
    expect((screen.getByLabelText('Adicionar à lista') as HTMLInputElement).value).toBe('Leite');
    press('Entendi');
    expect(screen.queryByText('leite já está na lista.')).toBeNull();
    expect(sent('PATCH')).toHaveLength(0);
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

  it('critério 3: "Sempre compramos" mostra ovos e café', async () => {
    favorites = ['leite', 'pão', 'ovos', 'café'].map((text, n) => favorite(n, text, { use_count: 4 - n }));
    await open();
    const section = await screen.findByRole('complementary', { name: 'Sempre compramos' });
    const shown = within(section)
      .getAllByRole('button')
      .filter((button) => !button.getAttribute('aria-label'))
      .map((chip) => chip.textContent);
    expect(shown).toEqual(['ovos', 'café']);
  });

  it('um toque põe o favorito na lista', async () => {
    favorites = [favorite(1, 'ovos 12')];
    await open();
    fireEvent.click(await screen.findByRole('button', { name: /^ovos 12/ }));
    await vi.waitFor(() => expect(sent('POST')).toHaveLength(1));
    expect(await sent('POST')[0]!.json()).toEqual({ text: 'ovos 12' });
  });

  it('sem favoritos, a seção não aparece', async () => {
    await open();
    await screen.findByRole('checkbox', { name: /leite/ });
    expect(screen.queryByText('Sempre compramos')).toBeNull();
  });

  it('a estrela põe e tira de sempre compramos', async () => {
    favorites = [favorite(1, 'Pão')];
    await open();
    // O título aparece antes dos itens.
    await screen.findByRole('button', { name: 'Pôr leite em sempre compramos' });
    press('Pôr leite em sempre compramos');
    await vi.waitFor(() => expect(sent('POST')).toHaveLength(1));
    expect(sent('POST')[0]!.url).toContain('/favorites');
    expect(await sent('POST')[0]!.json()).toEqual({ text: 'leite' });
    press('Tirar pão de sempre compramos');
    await screen.findByText('pão saiu de sempre compramos.');
    expect(sent('DELETE')).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(UNDO_MS);
    await vi.waitFor(() => expect(sent('DELETE')).toHaveLength(1));
    expect(sent('DELETE')[0]!.url).toContain(favorites[0]!.id);
  });

  it('a estrela avisa, e "Desfazer" tira o favorito', async () => {
    await open();
    const put = await screen.findByRole('button', { name: 'Pôr leite em sempre compramos' });
    favorites = [favorite(1, 'leite')];
    fireEvent.click(put);
    expect(await screen.findByText('leite entrou em sempre compramos.')).toBeTruthy();
    press('Desfazer');
    await vi.waitFor(() => expect(sent('DELETE')).toHaveLength(1));
    expect(sent('DELETE')[0]!.url).toContain(favorites[0]!.id);
  });

  it('"Desfazer" depois de tirar a estrela não apaga o favorito', async () => {
    favorites = [favorite(1, 'leite', { use_count: 5 })];
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Tirar leite de sempre compramos' }));
    expect(await screen.findByText('leite saiu de sempre compramos.')).toBeTruthy();
    press('Desfazer');
    expect(screen.getByRole('button', { name: 'Tirar leite de sempre compramos' })).toBeTruthy();
    await vi.advanceTimersByTimeAsync(UNDO_MS * 2);
    expect(calls.filter((call) => call.method !== 'GET')).toHaveLength(0);
  });

  it('apagar um item espera os 4 s, e "Desfazer" o traz de volta', async () => {
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Apagar leite' }));
    expect(screen.getByText('Item apagado.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Apagar leite' })).toBeNull();
    press('Desfazer');
    await vi.advanceTimersByTimeAsync(UNDO_MS * 2);
    expect(sent('DELETE')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Apagar leite' })).toBeTruthy();

    press('Apagar leite');
    await vi.advanceTimersByTimeAsync(UNDO_MS);
    await vi.waitFor(() => expect(sent('DELETE')).toHaveLength(1));
  });

  it('"Limpar pegos" junto com um "×" avisa "Itens apagados."', async () => {
    items = [item(1, 'leite'), item(2, 'café', { checked: true })];
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Apagar leite' }));
    press('Limpar pegos');
    expect(screen.getByText('Itens apagados.')).toBeTruthy();
    press('Desfazer');
    await vi.advanceTimersByTimeAsync(UNDO_MS * 2);
    expect(sent('DELETE')).toHaveLength(0);
  });

  it('com tudo na lista, "Sempre compramos" diz isso', async () => {
    favorites = [favorite(1, 'leite')];
    await open();
    expect(await screen.findByText('Tudo o que vocês sempre compram já está na lista.')).toBeTruthy();
  });

  it('as ações da lista ficam em "Mais opções"', async () => {
    await open();
    expect(screen.queryByRole('button', { name: 'Apagar lista' })).toBeNull();
    press('Mais opções');
    press('Apagar lista');
    expect(screen.getByText('Apagar a lista Mercado?')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Subir' })).toBeNull();
  });

  it('mostra "pedido por Clara"', async () => {
    items = [item(1, 'iogurte', { requested_by_person_id: clara.id })];
    await open();
    expect((await screen.findByRole('checkbox', { name: /iogurte/ })).textContent).toContain('pedido por Clara');
  });
});
