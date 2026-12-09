// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SearchResult } from '../src/api';
import { CommandPalette } from '../src/components';
import { OFFLINE } from '../src/messages';

const found: SearchResult[] = [
  { kind: 'event', id: 'e1', title: 'Reunião de pais', date: '2027-06-15' },
  { kind: 'task', id: 't1', title: 'Arrumar a mochila' },
  { kind: 'list_item', id: 'i1', title: 'Leite', detail: 'em Mercado', list_id: 'l1' },
];

let calls: { q: string }[];
let answer: () => Promise<Response>;
const onClose = vi.fn();
const onOpen = vi.fn();
const onExpired = vi.fn();

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  calls = [];
  answer = async () => Response.json(found);
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  vi.stubGlobal('fetch', async (request: Request) => {
    calls.push((await request.clone().json()) as { q: string });
    return answer();
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const palette = (open = true) =>
  render(<CommandPalette open={open} onClose={onClose} onOpen={onOpen} onExpired={onExpired} />);
const type = (text: string) => fireEvent.change(screen.getByRole('combobox'), { target: { value: text } });
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('Busca em tudo', () => {
  it('abre com o foco no campo', () => {
    palette();
    expect(screen.getByRole('combobox', { name: 'Buscar em tudo' })).toBe(document.activeElement);
  });

  it('com menos de 2 letras não chama a casa e diz o que fazer', async () => {
    palette();
    type('a');
    await wait(500);
    expect(calls).toEqual([]);
    expect(screen.getByRole('status').textContent).toBe('Digite pelo menos 2 letras.');
  });

  it('espera a pausa de 200 ms e manda só o último termo, no corpo', async () => {
    palette();
    type('reu');
    await wait(100);
    type('reun');
    await wait(300);
    expect(calls).toEqual([{ q: 'reun' }]);
    expect(await screen.findAllByRole('option')).toHaveLength(3);
    expect(screen.getByRole('status').textContent).toBe('3 resultados');
  });

  it('agrupa na ordem fixa, com o detalhe', async () => {
    palette();
    type('le');
    await wait(300);
    expect(screen.getAllByRole('group').map((one) => one.getAttribute('aria-labelledby') && one.textContent!.slice(0, 6))).toEqual([
      'Agenda',
      'Listas',
      'Tarefa',
    ]);
    expect(screen.getByText('em Mercado')).toBeTruthy();
  });

  it('setas, Enter e clique escolhem', async () => {
    palette();
    type('le');
    await wait(300);
    const box = screen.getByRole('combobox');
    const options = screen.getAllByRole('option');
    expect(box.getAttribute('aria-activedescendant')).toBe(options[0]!.id);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(options[1]!.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(box, { key: 'ArrowUp' });
    fireEvent.keyDown(box, { key: 'ArrowUp' });
    expect(options[2]!.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: 't1' }));
    fireEvent.click(options[0]!);
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'e1' }));
  });

  it('sem resultado diz o que procurou', async () => {
    answer = async () => Response.json([]);
    palette();
    type('xyz');
    await wait(300);
    expect(screen.getByRole('status').textContent).toBe('Nada encontrado para “xyz”.');
  });

  it('casa fora do ar: aviso de sem conexão', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('rede');
    });
    palette();
    type('mochila');
    await wait(300);
    expect((await screen.findByRole('alert')).textContent).toContain(OFFLINE);
  });

  it('sessão vencida volta para Entrar', async () => {
    answer = async () => Response.json({ error: 'session_expired' }, { status: 401 });
    palette();
    type('mochila');
    await wait(300);
    expect(onExpired).toHaveBeenCalled();
  });

  it('a resposta que chega atrasada de uma busca antiga é ignorada', async () => {
    let release: (value: Response) => void = () => {};
    answer = () => new Promise((resolve) => (release = resolve));
    palette();
    type('mochila');
    await wait(300);
    answer = async () => Response.json([found[1]!]);
    type('mochila azul');
    await wait(300);
    release(Response.json(found));
    await wait(10);
    expect(screen.getAllByRole('option')).toHaveLength(1);
  });

  it('enquanto a busca nova não volta, não se escolhe na lista antiga', async () => {
    palette();
    type('mochila');
    await wait(300);
    const box = screen.getByRole('combobox');
    type('mochila azul');
    expect(screen.getByRole('status').textContent).toBe('Buscando…');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onOpen).not.toHaveBeenCalled();
    await wait(300);
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
