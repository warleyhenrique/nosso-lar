import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from './icons';
import type { IconName } from './icons';

const classes = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ');

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'neutral' | 'danger';
  icon?: IconName;
};

export function LarButton({ variant = 'primary', type = 'button', icon, className, children, ...props }: ButtonProps) {
  return (
    <button type={type} className={classes('lar-button', `lar-button--${variant}`, className)} {...props}>
      {icon && <Icon name={icon} size={18} />}
      {children}
    </button>
  );
}

type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label' | 'title'> & {
  icon: IconName;
  /** O nome lido pelo leitor de tela e mostrado na dica. */
  label: string;
  filled?: boolean;
};

export function IconButton({ icon, label, filled, type = 'button', className, ...props }: IconButtonProps) {
  return (
    <button type={type} className={classes('lar-icon-button', className)} aria-label={label} {...props}>
      <Icon name={icon} filled={filled} />
      <span className="lar-tooltip" aria-hidden="true">
        {label}
      </span>
    </button>
  );
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string };

export function LarTextField({ label, type = 'text', ...props }: FieldProps) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const password = type === 'password';
  return (
    <div className="lar-field">
      <label htmlFor={id}>{label}</label>
      <div className="lar-field__box">
        <input id={id} type={password && shown ? 'text' : type} {...props} />
        {password && (
          <button type="button" className="lar-field__toggle" aria-pressed={shown} onClick={() => setShown(!shown)}>
            {shown ? 'Esconder' : 'Mostrar'}
          </button>
        )}
      </div>
    </div>
  );
}

/** Lista de escolha com o rótulo em cima, como o campo de texto. */
export function LarSelect({
  label,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string; children: ReactNode }) {
  const id = useId();
  return (
    <div className="lar-field">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="lar-select" {...props}>
        {children}
      </select>
    </div>
  );
}

const NOTICE_ICONS = { error: 'attention', attention: 'attention', info: 'info', offline: 'offline' } as const;

export function Notice({
  kind,
  action,
  children,
}: {
  kind: keyof typeof NOTICE_ICONS;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={`lar-notice lar-notice--${kind}`}>
      <Icon name={NOTICE_ICONS[kind]} />
      <p role={kind === 'error' ? 'alert' : 'status'}>{children}</p>
      {action}
    </div>
  );
}

/** Confirmação passageira: some em 4 s (docs/design/componentes.md, Avisos). */
export function Snackbar({
  message,
  action,
  onAction,
  onClose,
}: {
  message: string;
  onClose: () => void;
} & ({ action: string; onAction: () => void } | { action?: never; onAction?: never })) {
  const close = useRef(onClose);
  close.current = onClose;
  // Reinicia só quando a mensagem muda, não a cada desenho de quem usa.
  // Duas ações com a mesma frase: quem usa dá uma `key` por ação, para os 4 s recomeçarem.
  useEffect(() => {
    const timer = setTimeout(() => close.current(), 4000);
    return () => clearTimeout(timer);
  }, [message]);
  return (
    <div className="lar-snackbar">
      <span role="status">{message}</span>
      {action && (
        <button type="button" onClick={onAction}>
          {action}
        </button>
      )}
    </div>
  );
}

export function LarCard({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={classes('lar-card', className)} {...props} />;
}

type ChipTone =
  | 'info'
  | 'action'
  | 'success'
  | 'warning'
  | 'error'
  | 'agenda'
  | 'lists'
  | 'documents'
  | 'health'
  | 'family';

/** Informação, estado ou módulo. O filtro de pessoas, que se aperta, entra com a tela que o usar. */
export function LarChip({ tone = 'info', icon, children }: { tone?: ChipTone; icon?: IconName; children: ReactNode }) {
  return (
    <span className={`lar-chip lar-chip--${tone}`}>
      {icon && <Icon name={icon} size={14} />}
      {children}
    </span>
  );
}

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
    <div className="lar-segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function PersonAvatar({
  name,
  color = 'person.1',
  photo,
  size = 28,
  decorative = false,
}: {
  name: string;
  color?: string;
  /** Endereço da foto, quando há. */
  photo?: string;
  size?: 24 | 28 | 32 | 40 | 56 | 64 | 76;
  /** Quando o nome já está escrito ao lado, o avatar não é lido de novo. */
  decorative?: boolean;
}) {
  // Foto que não carregou volta à inicial; uma foto nova tenta de novo.
  const [broken, setBroken] = useState('');
  return (
    <span
      className={`lar-avatar lar-avatar--${color.replace('.', '-')} lar-avatar--${size}`}
      {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name })}
    >
      {photo && photo !== broken ? (
        <img src={photo} alt="" onError={() => setBroken(photo)} />
      ) : (
        [...name][0]?.toUpperCase()
      )}
    </span>
  );
}

/** Começo (marcar, placa ou avatar), meio (título e apoio) e fim (ação ou avatar). */
export function ListRow({
  start,
  title,
  support,
  end,
  done = false,
}: {
  start?: ReactNode;
  title: ReactNode;
  support?: ReactNode;
  end?: ReactNode;
  done?: boolean;
}) {
  return (
    <div className={classes('lar-row', done && 'lar-row--done')}>
      {start}
      <div className="lar-row__middle">
        <span className="lar-row__title">{title}</span>
        {support && <span className="lar-row__support">{support}</span>}
      </div>
      {end}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  action,
  children,
}: {
  icon: IconName;
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="lar-empty">
      <Icon name={icon} size={48} />
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  );
}

export function LarCheckbox({
  label,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'> & { label: ReactNode }) {
  return (
    <label className="lar-check">
      <input type="checkbox" {...props} />
      <span className="lar-check__box" aria-hidden="true">
        <Icon name="done" size={16} />
      </span>
      <span>{label}</span>
    </label>
  );
}

export function ConfirmDialog({
  title,
  action,
  children,
  onCancel,
  onConfirm,
  disabled = false,
  danger = true,
}: {
  title: string;
  action: string;
  children: ReactNode;
  disabled?: boolean;
  /** `false` nas tarefas curtas que não apagam nem tiram nada. */
  danger?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="lar-dialog" aria-labelledby={id} onClose={onCancel}>
      <h2 id={id}>{title}</h2>
      <div className="lar-dialog__body">{children}</div>
      <div className="lar-dialog__actions">
        <LarButton variant="ghost" onClick={onCancel}>
          Cancelar
        </LarButton>
        <LarButton variant={danger ? 'danger' : 'primary'} disabled={disabled} onClick={onConfirm}>
          {action}
        </LarButton>
      </div>
    </dialog>
  );
}
