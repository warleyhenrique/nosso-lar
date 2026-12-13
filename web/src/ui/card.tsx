import type { ElementType, HTMLAttributes, ReactNode } from 'react';
import { Icon } from '../icons';
import type { IconName } from '../icons';
import { LarButton } from './button';
import { cx } from './cx';

const PADDING = { none: '', md: 'p-5', lg: 'p-6' } as const;

type CardProps = HTMLAttributes<HTMLElement> & {
  as?: 'section' | 'article' | 'div' | 'aside';
  padding?: keyof typeof PADDING;
};

export function LarCard({ as: Tag = 'section', padding = 'md', className, ...props }: CardProps) {
  const Element = Tag as ElementType;
  return (
    <Element
      className={cx(
        'rounded-xl border border-outline-variant/60 bg-surface-bright shadow-sm',
        PADDING[padding],
        className,
      )}
      {...props}
    />
  );
}

/** O pastel de cada módulo (docs/design/tokens.md, Pastéis (etiquetas, módulos, chips)). */
const MODULE_TONE = {
  shopping: 'bg-pastel-butter text-on-pastel-butter',
  agenda: 'bg-pastel-sky text-on-pastel-sky',
  tasks: 'bg-pastel-sage text-on-pastel-sage',
  documents: 'bg-pastel-peach text-on-pastel-peach',
  health: 'bg-pastel-lavender text-on-pastel-lavender',
  reminders: 'bg-pastel-lavender text-on-pastel-lavender',
} as const;

export type LarModule = keyof typeof MODULE_TONE;

/** Placa de ícone: 40 px com canto `lg`, ou 48 px com canto `xl`. */
export function IconTile({
  icon,
  size = 40,
  tone = 'primary',
  module,
  inRow = false,
}: {
  icon: IconName;
  size?: 40 | 48;
  tone?: 'primary' | 'neutral' | 'module';
  /** Com `tone="module"`: de qual módulo é o pastel (ADR 0045). */
  module?: LarModule;
  /** Dentro de uma linha `md`: o canto `sm`, concêntrico com o dela (docs/design/tokens.md, Cantos). */
  inRow?: boolean;
}) {
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center justify-center',
        size === 40 ? 'size-10' : 'size-12',
        inRow ? 'rounded-sm' : size === 40 ? 'rounded-lg' : 'rounded-xl',
        tone === 'module' && module
          ? MODULE_TONE[module]
          : tone === 'primary'
            ? 'bg-primary/10 text-primary'
            : 'bg-surface-container text-on-surface-variant',
      )}
      aria-hidden="true"
    >
      <Icon name={icon} size={size === 40 ? 22 : 24} />
    </span>
  );
}

/** A placa de um dia ("SEX 11"). `label` é o que o leitor de tela diz. */
export function DayTile({ weekday, day, label }: { weekday: string; day: string; label: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      className="inline-flex size-11 shrink-0 flex-col items-center justify-center rounded-lg bg-surface-container-low"
    >
      <span className="text-label-sm text-on-surface-variant uppercase">{weekday}</span>
      <span className="font-display text-title-md leading-none text-on-surface tabular-nums">{day}</span>
    </span>
  );
}

/** Pares termo e detalhe (Parentesco, Cor, Como entra). */
export function DescriptionList({ items }: { items: { term: string; detail: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-3 text-body-md">
      {items.map((item) => (
        <div key={item.term} className="col-span-2 grid grid-cols-subgrid items-center">
          <dt className="text-on-surface-variant">{item.term}</dt>
          <dd className="m-0 text-on-surface">{item.detail}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Título da página, uma frase de apoio, o "Voltar" quando é subpágina e as ações à direita. */
export function PageHeader({
  title,
  description,
  situation,
  back,
  actions,
}: {
  title: string;
  description?: string;
  /** A frase de situação, embaixo do título: "4 coisas pra hoje." (ADR 0045). */
  situation?: string;
  back?: { label: string; onClick: () => void };
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-2">
      {back && (
        <div>
          <LarButton variant="ghost" icon="back" onClick={back.onClick} className="-ml-3">
            {back.label}
          </LarButton>
        </div>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 tabIndex={-1} className="m-0 font-display text-headline-lg text-on-surface outline-none">
            {title}
          </h1>
          {description && <p className="m-0 text-body-lg text-on-surface-variant">{description}</p>}
          {situation && <p className="m-0 text-title-md text-on-surface">{situation}</p>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}
