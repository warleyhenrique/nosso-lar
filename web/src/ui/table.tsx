import type { HTMLAttributes, KeyboardEvent, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react';
import { cx, FOCUS } from './cx';

/**
 * Tabela de dados: cabeçalho `label-md`, linhas de 56 px. Use `<Th>`, `<Td>` e `<TableRow>`.
 * `grouped`: os filhos são `<TableGroup>`, cada um com o seu corpo.
 */
export function Table({
  label,
  head,
  grouped = false,
  children,
}: {
  label: string;
  head: ReactNode;
  grouped?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="overflow-x-auto">
      <table aria-label={label} className="w-full border-collapse text-body-md text-on-surface">
        <thead>
          <tr className="border-b border-outline-variant">{head}</tr>
        </thead>
        {grouped ? children : <tbody>{children}</tbody>}
      </table>
    </div>
  );
}

/** Um bloco da tabela agrupada, com o nome numa linha própria. */
export function TableGroup({ title, columns, children }: { title: ReactNode; columns: number; children: ReactNode }) {
  return (
    <tbody>
      <tr className="border-b border-outline-variant/60">
        <th scope="rowgroup" colSpan={columns} className="px-4 pt-5 pb-2 text-left text-label-lg text-on-surface">
          {title}
        </th>
      </tr>
      {children}
    </tbody>
  );
}

export function Th({ className, ...props }: ThHTMLAttributes<HTMLTableCellElement>) {
  return <th scope="col" className={cx('px-4 py-3 text-left text-label-md text-on-surface-variant', className)} {...props} />;
}

export function Td({ className, ...props }: TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cx('h-14 px-4 align-middle', className)} {...props} />;
}

/** Linha que se escolhe com o mouse ou o teclado (Enter e espaço). A escolhida tem fundo suave e uma barra à esquerda. */
export function TableRow({
  selected = false,
  onSelect,
  className,
  children,
  ...props
}: HTMLAttributes<HTMLTableRowElement> & { selected?: boolean; onSelect?: () => void }) {
  const press = (event: KeyboardEvent<HTMLTableRowElement>) => {
    if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      onSelect?.();
    }
  };
  return (
    <tr
      aria-current={selected || undefined}
      tabIndex={onSelect ? 0 : undefined}
      onClick={onSelect}
      onKeyDown={onSelect ? press : undefined}
      className={cx(
        'border-b border-outline-variant/60 last:border-b-0 aria-[current=true]:bg-surface-container aria-[current=true]:shadow-[inset_3px_0_0_0_var(--primary)]',
        onSelect && 'cursor-pointer hover:bg-surface-container',
        FOCUS,
        className,
      )}
      {...props}
    >
      {children}
    </tr>
  );
}
