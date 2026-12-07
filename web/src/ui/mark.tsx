import type { ButtonHTMLAttributes } from 'react';
import { Icon } from '../icons';
import { cx, FOCUS } from './cx';

/** Caixa de marcar sozinha, para a célula de uma tabela: o nome vai no `label`, só para o leitor de tela. */
export function MarkButton({
  checked,
  label,
  className,
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> & { checked: boolean; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      className={cx(
        'group/mark grid size-11 cursor-pointer place-items-center rounded-full disabled:cursor-default disabled:opacity-50',
        FOCUS,
        className,
      )}
      {...props}
    >
      <span
        className="grid size-5 place-items-center rounded-sm border-[1.5px] border-outline bg-surface-bright text-on-primary group-aria-checked/mark:border-primary group-aria-checked/mark:bg-primary *:opacity-0 group-aria-checked/mark:*:opacity-100"
        aria-hidden="true"
      >
        <Icon name="done" size={16} />
      </span>
    </button>
  );
}
