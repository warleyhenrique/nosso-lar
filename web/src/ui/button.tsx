import type { ButtonHTMLAttributes } from 'react';
import { Icon } from '../icons';
import type { IconName } from '../icons';
import { cx, FOCUS } from './cx';

const BASE =
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full text-label-lg transition-colors duration-state-change ease-state-change disabled:cursor-default disabled:opacity-50 enabled:active:brightness-90';

const VARIANTS = {
  primary: 'bg-primary text-on-primary hover:enabled:bg-primary-container',
  secondary: 'bg-secondary-container text-on-secondary-container hover:enabled:brightness-95',
  ghost: 'bg-transparent text-primary hover:enabled:bg-surface-container',
  danger: 'bg-error-container text-on-error-container hover:enabled:brightness-95',
} as const;

const SIZES = { md: 'min-h-11 px-5', sm: 'min-h-9 px-4' } as const;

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
      className={cx(BASE, VARIANTS[variant], SIZES[size], variant === 'ghost' && 'px-3', FOCUS, className)}
      {...props}
    >
      {icon && <Icon name={icon} size={18} />}
      {children}
    </button>
  );
}
