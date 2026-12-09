import type { ButtonHTMLAttributes } from 'react';
import { Icon } from '../icons';
import type { IconName } from '../icons';
import { cx, FOCUS } from './cx';

const BASE =
  'inline-flex shrink-0 cursor-pointer self-start items-center justify-center gap-2 rounded-full text-label-lg transition-colors duration-state-change ease-state-change disabled:cursor-default disabled:opacity-50 enabled:active:brightness-90';

const VARIANTS = {
  primary: 'bg-primary text-on-primary hover:enabled:bg-primary-container hover:enabled:text-on-primary-container',
  secondary: 'bg-secondary-container text-on-secondary-container hover:enabled:brightness-95',
  ghost: 'bg-transparent text-primary hover:enabled:bg-surface-container',
  danger: 'bg-error-container text-on-error-container hover:enabled:brightness-95',
  /** Ação dentro de um `Notice`: segue a cor do texto do aviso, que vale nos dois modos. */
  plain: 'bg-transparent text-current hover:enabled:bg-current/10',
} as const;

/** Altura e folga lateral por tamanho. O texto sem moldura (`ghost`) tem folga menor, para alinhar com o texto ao lado. */
const SIZES = {
  md: { filled: 'min-h-11 px-5', ghost: 'min-h-11 px-3' },
  sm: { filled: 'min-h-9 px-4', ghost: 'min-h-9 px-3' },
} as const;

export type ButtonVariant = keyof typeof VARIANTS;

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  /** `sm` (36 px) só dentro de linha de lista ou tabela. */
  size?: keyof typeof SIZES;
  icon?: IconName;
};

export function LarButton({
  variant = 'primary',
  size = 'md',
  type = 'button',
  icon,
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(BASE, VARIANTS[variant], SIZES[size][variant === 'ghost' || variant === 'plain' ? 'ghost' : 'filled'], FOCUS, className)}
      {...props}
    >
      {icon && <Icon name={icon} size={18} />}
      {children}
    </button>
  );
}
