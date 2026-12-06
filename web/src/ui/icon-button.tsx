import type { AnchorHTMLAttributes, ButtonHTMLAttributes, Ref } from 'react';
import { Icon } from '../icons';
import type { IconName } from '../icons';
import { cx, FOCUS, HIT } from './cx';

const TONES = {
  default: 'text-on-surface-variant hover:enabled:bg-surface-container',
  /** A estrela cheia do favorito: `secondary`, que passa de 3:1 (o `accent` não passa). */
  highlight: 'text-secondary hover:enabled:bg-surface-container',
  danger: 'text-error hover:enabled:bg-error-container',
} as const;

type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label' | 'title'> & {
  icon: IconName;
  /** O nome lido pelo leitor de tela e mostrado na dica. */
  label: string;
  filled?: boolean;
  /** Botão que liga e desliga (estrela, filtro). */
  pressed?: boolean;
  tone?: keyof typeof TONES;
  ref?: Ref<HTMLButtonElement>;
  /** Onde a dica abre. Em cima, para o botão que fica no pé da página. */
  tooltip?: 'bottom' | 'top';
};

/** 36 px à vista e 44 px de área de toque. A dica aparece com o mouse e com o foco do teclado. */
export function IconButton({
  icon,
  label,
  filled,
  pressed,
  tone = 'default',
  tooltip = 'bottom',
  type = 'button',
  className,
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        'group',
        HIT,
        'inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors duration-state-change ease-state-change disabled:cursor-default disabled:opacity-50 enabled:active:brightness-90',
        pressed && tone === 'default' ? 'text-primary hover:enabled:bg-surface-container' : TONES[tone],
        FOCUS,
        className,
      )}
      aria-label={label}
      {...(pressed === undefined ? {} : { 'aria-pressed': pressed })}
      {...props}
    >
      <Icon name={icon} size={24} filled={filled} />
      {/* Com o menu do botão aberto, a dica ficaria por cima dele. */}
      {props['aria-expanded'] !== true && props['aria-expanded'] !== 'true' && (
        <span
          className={cx(
            'pointer-events-none absolute right-0 z-10 hidden rounded-sm bg-inverse-surface px-2 py-1 text-body-sm whitespace-nowrap text-inverse-on-surface group-hover:block group-focus-visible:block',
            tooltip === 'top' ? 'bottom-full mb-1' : 'top-full mt-1',
          )}
          aria-hidden="true"
        >
          {label}
        </span>
      )}
    </button>
  );
}

/** O mesmo botão de ícone, mas que leva a outro endereço (Imprimir abre a página de impressão). */
export function IconLink({
  icon,
  label,
  tooltip = 'bottom',
  className,
  ...props
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'children' | 'aria-label' | 'title'> & {
  icon: IconName;
  label: string;
  tooltip?: 'bottom' | 'top';
}) {
  return (
    <a
      className={cx(
        'group',
        HIT,
        'inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors duration-state-change ease-state-change active:brightness-90',
        TONES.default,
        FOCUS,
        className,
      )}
      aria-label={label}
      {...props}
    >
      <Icon name={icon} size={24} />
      <span
        className={cx(
          'pointer-events-none absolute right-0 z-10 hidden rounded-sm bg-inverse-surface px-2 py-1 text-body-sm whitespace-nowrap text-inverse-on-surface group-hover:block group-focus-visible:block',
          tooltip === 'top' ? 'bottom-full mb-1' : 'top-full mt-1',
        )}
        aria-hidden="true"
      >
        {label}
      </span>
    </a>
  );
}
