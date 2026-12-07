import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Icon } from '../icons';
import type { IconName } from '../icons';
import { cx, FOCUS, HIT } from './cx';

const CHIP_TONES = {
  info: 'bg-pastel-sky text-on-pastel-sky',
  action: 'bg-secondary-container text-on-secondary-container',
  success: 'bg-success-container text-on-success-container',
  warning: 'bg-warning-container text-on-warning-container',
  error: 'bg-error-container text-on-error-container',
  agenda: 'bg-pastel-sky text-on-pastel-sky',
  lists: 'bg-pastel-butter text-on-pastel-butter',
  documents: 'bg-pastel-peach text-on-pastel-peach',
  health: 'bg-pastel-lavender text-on-pastel-lavender',
  family: 'bg-pastel-sage text-on-pastel-sage',
} as const;

export type ChipTone = keyof typeof CHIP_TONES;

/** Etiqueta de informação, estado ou módulo. Não se aperta (para isso há `ChipButton` e `FilterChips`). */
export function LarChip({ tone = 'info', icon, children }: { tone?: ChipTone; icon?: IconName; children: ReactNode }) {
  return (
    <span
      className={cx('inline-flex items-center gap-1 rounded-full px-3 py-1 text-label-md', CHIP_TONES[tone])}
    >
      {icon && <Icon name={icon} size={14} />}
      {children}
    </span>
  );
}

/** A cor da etiqueta vem da casa como nome de um token pastel. */
const TAG_COLORS: Record<string, ChipTone> = {
  'pastel-sky': 'info',
  'pastel-butter': 'lists',
  'pastel-peach': 'documents',
  'pastel-lavender': 'health',
  'pastel-sage': 'family',
};

/** Etiqueta de uma tarefa, na cor dela. Cor desconhecida cai no azul. */
export function TagChip({ color, children }: { color: string; children: ReactNode }) {
  return <LarChip tone={TAG_COLORS[color]}>{children}</LarChip>;
}

const BADGE_TONES = {
  neutral: 'bg-surface-container text-on-surface-variant',
  primary: 'bg-primary-container text-on-primary-container',
  success: 'bg-success-container text-on-success-container',
  warning: 'bg-warning-container text-on-warning-container',
  error: 'bg-error-container text-on-error-container',
  role: 'bg-secondary-container text-on-secondary-container',
} as const;

/** Contador ou papel ("6", "Admin", "em breve"). */
export function Badge({ tone = 'neutral', children }: { tone?: keyof typeof BADGE_TONES; children: ReactNode }) {
  return (
    <span className={cx('inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-label-sm', BADGE_TONES[tone])}>
      {children}
    </span>
  );
}

const DOTS = { success: 'bg-success', warning: 'bg-warning', error: 'bg-error', neutral: 'bg-outline' } as const;

/** Estado com ponto e texto, nunca só a cor ("Ativo"). */
export function StatusBadge({ tone = 'success', children }: { tone?: keyof typeof DOTS; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 text-label-lg text-on-surface">
      <span className={cx('size-2 rounded-full', DOTS[tone])} aria-hidden="true" />
      {children}
    </span>
  );
}

/** Chip de ação: os favoritos "Sempre compramos". */
export function ChipButton({
  icon,
  className,
  children,
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: IconName }) {
  return (
    <button
      type={type}
      className={cx(
        HIT,
        'inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full bg-pastel-butter px-3.5 text-label-lg text-on-pastel-butter transition-colors duration-state-change ease-state-change hover:enabled:brightness-95 disabled:cursor-default disabled:opacity-50 enabled:active:brightness-90',
        FOCUS,
        className,
      )}
      {...props}
    >
      {icon && <Icon name={icon} size={16} />}
      {children}
    </button>
  );
}

const FILTER_ON = 'bg-primary text-on-primary';
const FILTER_OFF = 'bg-surface-container text-on-surface hover:bg-surface-container-high';

/** Filtros que se apertam (Todos, Casa, Avós). Escolha única, ou várias com `multiple`. */
export function FilterChips({
  label,
  options,
  value,
  onChange,
  multiple = false,
  trailing,
}: {
  label: string;
  options: { value: string; label: string; icon?: IconName }[];
  value: string | string[];
  onChange: (value: string) => void;
  multiple?: boolean;
  /** Algo depois dos filtros, como o "Novo grupo". */
  trailing?: ReactNode;
}) {
  const selected = new Set(multiple ? (value as string[]) : [value as string]);
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={selected.has(option.value)}
          onClick={() => onChange(option.value)}
          className={cx(
            HIT,
            'inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-label-lg transition-colors duration-state-change ease-state-change',
            selected.has(option.value) ? FILTER_ON : FILTER_OFF,
            FOCUS,
          )}
        >
          {option.icon && <Icon name={option.icon} size={16} />}
          {option.label}
        </button>
      ))}
      {trailing}
    </div>
  );
}

/** Duas ou três opções lado a lado, uma só escolhida. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="inline-flex gap-1 rounded-full bg-surface-container p-1" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={cx(
            HIT,
            'min-h-9 cursor-pointer rounded-full px-4 text-label-lg text-on-surface-variant transition-colors duration-state-change ease-state-change aria-pressed:bg-surface-bright aria-pressed:text-primary aria-pressed:shadow-sm',
            FOCUS,
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
