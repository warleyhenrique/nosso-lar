// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrintList } from '../src/list-print';

const market = {
  id: '019c0000-0000-7000-8000-00000000d001',
  name: 'Mercado',
  kind: 'shopping',
  icon: 'cart',
  position: 0,
  archived: false,
};
const item = (id: string, text: string, position: number, fields: object = {}) => ({
  id,
  list_id: market.id,
  text,
  checked: false,
  position,
  ...fields,
});
const print = vi.fn();

beforeEach(() => {
  print.mockClear();
  vi.stubGlobal('print', print);
  vi.stubGlobal('fetch', async (request: Request) =>
    Response.json(
      new URL(request.url).pathname.endsWith('/lists')
        ? [market]
        : [
            item('b', 'pão', 2),
            item('a', 'leite', 1, { quantity: '2' }),
            item('c', 'café', 0, { checked: true }),
          ],
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('imprimir', () => {
  it('critério 6: mostra só os abertos, na ordem da lista, com caixas, e abre a impressão', async () => {
    render(<PrintList listId={market.id} onExpired={() => {}} />);
    await screen.findByRole('heading', { name: 'Mercado' });
    expect(screen.getAllByRole('listitem').map((row) => row.textContent)).toEqual(['leite · 2', 'pão']);
    for (const row of screen.getAllByRole('listitem')) expect(row.querySelector('[aria-hidden="true"]')).toBeTruthy();
    await vi.waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  });

  it('lista que não existe', async () => {
    render(<PrintList listId="outra" onExpired={() => {}} />);
    await screen.findByText('Lista não encontrada.');
    expect(print).not.toHaveBeenCalled();
  });
});
