// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '../src/api';
import { Shell } from '../src/shell';
import type { NavItem } from '../src/shell';

afterEach(cleanup);

const me = { id: 'p1', name: 'Ana', login: 'ana', color: 'person.1', role: 'admin', must_change_password: false } as unknown as Me;

const items: NavItem[] = [
  { label: 'Hoje', icon: 'today' },
  { to: '/listas', label: 'Listas', icon: 'lists', current: true },
  { to: '/familia/celulares', label: 'Família', icon: 'family' },
  { label: 'Saúde', icon: 'health' },
];

describe('barra lateral', () => {
  it('só os itens com tela são link, e o atual é marcado', () => {
    render(
      <Shell me={me} items={items} onNavigate={() => {}} onLogout={() => {}}>
        <p>conteúdo</p>
      </Shell>,
    );
    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['Listas', 'Família']);
    expect(screen.getByRole('link', { name: 'Listas' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Família' }).getAttribute('aria-current')).toBeNull();
  });

  it('item "em breve" não é link nem entra no foco, e diz que não está disponível', () => {
    render(
      <Shell me={me} items={items} onNavigate={() => {}} onLogout={() => {}}>
        <p>conteúdo</p>
      </Shell>,
    );
    const soon = screen.getByText('Hoje').closest('[aria-disabled]')!;
    expect(soon.getAttribute('aria-disabled')).toBe('true');
    expect(soon.tagName).toBe('SPAN');
    expect(soon.hasAttribute('href')).toBe(false);
    expect(soon.hasAttribute('tabindex')).toBe(false);
    expect(soon.textContent).toContain('em breve');
  });

  it('clicar num link navega sem recarregar', () => {
    const onNavigate = vi.fn();
    render(
      <Shell me={me} items={items} onNavigate={onNavigate} onLogout={() => {}}>
        <p>conteúdo</p>
      </Shell>,
    );
    fireEvent.click(screen.getByRole('link', { name: 'Família' }));
    expect(onNavigate).toHaveBeenCalledWith('/familia/celulares');
  });
});
