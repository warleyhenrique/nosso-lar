// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Icon } from '../src/icons';
import {
  ConfirmDialog,
  IconButton,
  IconTile,
  LarCheckbox,
  Notice,
  PageHeader,
  PersonAvatar,
  Segmented,
  Snackbar,
} from '../src/components';
import { useState } from 'react';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('componentes da base', () => {
  it('botão só com ícone tem nome, e a dica não o repete', () => {
    const onClick = vi.fn();
    render(<IconButton icon="print" label="Imprimir" onClick={onClick} />);
    fireEvent.click(screen.getByRole('button', { name: 'Imprimir' }));
    expect(onClick).toHaveBeenCalledOnce();
    expect(screen.getByText('Imprimir').getAttribute('aria-hidden')).toBe('true');
  });

  it('o aviso passageiro some em 4 s, mesmo que a tela redesenhe', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    const bar = () => <Snackbar message="Item marcado como pego." onClose={() => onClose()} />;
    const { rerender } = render(bar());
    act(() => void vi.advanceTimersByTime(3000));
    rerender(bar());
    act(() => void vi.advanceTimersByTime(999));
    expect(onClose).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('só o erro interrompe o leitor de tela', () => {
    render(
      <>
        <Notice kind="error">Não deu para salvar.</Notice>
        <Notice kind="offline">Sem conexão com a casa.</Notice>
      </>,
    );
    expect(screen.getByRole('alert').textContent).toBe('Não deu para salvar.');
    expect(screen.getByRole('status').textContent).toBe('Sem conexão com a casa.');
  });

  it('o avatar é lido com o nome, e foto quebrada volta à inicial', () => {
    render(<PersonAvatar name="Clara" photo="/foto" />);
    const avatar = screen.getByRole('img', { name: 'Clara' });
    fireEvent.error(avatar.querySelector('img')!);
    expect(avatar.textContent).toBe('C');
  });

  it('seleção e caixa de marcar dizem o que está ligado', () => {
    const onChange = vi.fn();
    render(
      <>
        <Segmented
          label="Período"
          options={[
            { value: 'day', label: 'Dia' },
            { value: 'week', label: 'Semana' },
          ]}
          value="day"
          onChange={onChange}
        />
        <LarCheckbox label="leite" defaultChecked />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Dia' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Semana' }));
    expect(onChange).toHaveBeenCalledWith('week');
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'leite' }).checked).toBe(true);
  });

  it('ícone não põe o nome do símbolo no texto da página', () => {
    const { container } = render(
      <p>
        <Icon name="shopping" size={18} filled /> Mercado
      </p>,
    );
    expect(container.textContent?.trim()).toBe('Mercado');
    const icon = container.querySelector('.material-symbols-outlined');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.getAttribute('data-icon')).toBe('shopping_cart');
    expect(icon?.classList.contains('icon-fill')).toBe(true);
  });
});

describe('ADR 0045', () => {
  it('o quadrado do ícone pega o pastel do módulo, e é só decoração', () => {
    const { container } = render(
      <>
        <IconTile icon="document" tone="module" module="documents" />
        <IconTile icon="reminder" tone="module" module="reminders" />
      </>,
    );
    const [paper, ring] = Array.from(container.children);
    expect(paper!.className).toContain('bg-pastel-peach');
    expect(ring!.className).toContain('bg-pastel-lavender');
  });

  it('o cabeçalho leva a frase de situação embaixo do título', () => {
    render(<PageHeader title="Boa tarde, Ana" description="Quinta, 10 de junho" situation="4 coisas pra hoje." />);
    expect(screen.getByRole('heading', { name: 'Boa tarde, Ana' })).toBeTruthy();
    expect(screen.getByText('4 coisas pra hoje.')).toBeTruthy();
  });
});

describe('janela de confirmação', () => {
  it('devolve o foco a quem abriu ao fechar', () => {
    function Host() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Abrir</button>
          {open && (
            <ConfirmDialog title="Apagar?" action="Apagar" onCancel={() => setOpen(false)} onConfirm={() => setOpen(false)}>
              <p>Texto</p>
            </ConfirmDialog>
          )}
        </>
      );
    }
    render(<Host />);
    const opener = screen.getByRole('button', { name: 'Abrir' });
    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar', hidden: true }));
    expect(document.activeElement).toBe(opener);
  });
});
