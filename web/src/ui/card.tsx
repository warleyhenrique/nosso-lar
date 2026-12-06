import type { ElementType, HTMLAttributes, ReactNode } from 'react';
import { Icon } from '../icons';
import type { IconName } from '../icons';
import { LarButton } from './button';
import { cx } from './cx';

const PADDING = { md: 'p-5', lg: 'p-6' } as const;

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

/** Placa de ícone: 40 px com canto `lg`, ou 48 px com canto `xl`. */
export function IconTile({
  icon,
  size = 40,
  tone = 'primary',
}: {
  icon: IconName;
  size?: 40 | 48;
  tone?: 'primary' | 'neutral';
}) {
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center justify-center',
        size === 40 ? 'size-10 rounded-lg' : 'size-12 rounded-xl',
        tone === 'primary' ? 'bg-primary/10 text-primary' : 'bg-surface-container text-on-surface-variant',
      )}
      aria-hidden="true"
    >
      <Icon name={icon} size={size === 40 ? 22 : 24} />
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
  back,
  actions,
}: {
  title: string;
  description?: string;
  back?: { label: string; onClick: () => void };
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-2">
      {back && (
        <div>
          <LarButton variant="ghost" size="sm" icon="back" onClick={back.onClick} className="-ml-3">
            {back.label}
          </LarButton>
        </div>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="m-0 font-display text-headline-lg text-on-surface">{title}</h1>
          {description && <p className="m-0 text-body-lg text-on-surface-variant">{description}</p>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}
