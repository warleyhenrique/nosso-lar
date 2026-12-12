import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { IconTile } from './card';
import type { IconName } from '../icons';
import { cx, FOCUS } from './cx';

/** Começo (marcar, placa ou avatar), meio (título e apoio) e fim (ação ou avatar). 56 px. */
export function ListRow({
  start,
  title,
  support,
  end,
  done = false,
  className,
}: {
  start?: ReactNode;
  title: ReactNode;
  support?: ReactNode;
  end?: ReactNode;
  done?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cx(
        'group/row flex min-h-14 items-center gap-3 border-b border-outline-variant/60 py-1 last:border-b-0',
        className,
      )}
    >
      {start}
      <div className="flex min-w-0 flex-1 flex-col">
        <span
          className={cx(
            'text-body-lg wrap-anywhere',
            done ? 'text-on-surface-variant line-through' : 'text-on-surface',
          )}
        >
          {title}
        </span>
        {support && <span className="text-body-sm text-on-surface-variant">{support}</span>}
      </div>
      {end}
    </div>
  );
}

/** Uma lista na lista de listas ("Mercado, 6 para pegar"). A escolhida leva `aria-current`. */
export function ListPickerItem({
  icon,
  title,
  support,
  selected = false,
  className,
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title'> & {
  icon: IconName;
  title: ReactNode;
  support?: ReactNode;
  selected?: boolean;
}) {
  return (
    <button
      type="button"
      aria-current={selected || undefined}
      className={cx(
        "relative flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-md px-3 text-left text-on-surface transition-colors duration-state-change ease-state-change hover:bg-surface-container aria-[current=true]:bg-surface-container aria-[current=true]:before:absolute aria-[current=true]:before:inset-y-2 aria-[current=true]:before:left-0 aria-[current=true]:before:w-[3px] aria-[current=true]:before:rounded-full aria-[current=true]:before:bg-primary aria-[current=true]:before:content-['']",
        FOCUS,
        className,
      )}
      {...props}
    >
      <IconTile icon={icon} tone={selected ? 'primary' : 'neutral'} inRow />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cx('text-title-md font-display', selected && 'text-primary')}>{title}</span>
        {support && <span className="text-body-sm text-on-surface-variant">{support}</span>}
      </span>
    </button>
  );
}
