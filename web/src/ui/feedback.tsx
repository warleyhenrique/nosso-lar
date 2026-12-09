import type { ReactNode } from 'react';
import { useEffect, useId, useRef } from 'react';
import { Icon } from '../icons';
import type { IconName } from '../icons';
import { LarButton } from './button';
import { cx, FOCUS } from './cx';

const NOTICE_ICONS = { error: 'attention', attention: 'attention', info: 'info', offline: 'offline' } as const;
const NOTICE_TONES = {
  error: 'bg-error-container text-on-error-container',
  attention: 'bg-warning-container text-on-warning-container',
  info: 'bg-pastel-sky text-on-pastel-sky',
  offline: 'bg-surface-container text-on-surface',
} as const;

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
    <div className={cx('flex items-center gap-3 rounded-lg px-4 py-3 text-body-md', NOTICE_TONES[kind])}>
      <Icon name={NOTICE_ICONS[kind]} />
      <p className="m-0 flex-1" role={kind === 'error' ? 'alert' : 'status'}>
        {children}
      </p>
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
    <div className="fixed bottom-6 left-1/2 z-20 flex -translate-x-1/2 items-center gap-4 rounded-lg bg-inverse-surface py-2 pr-2 pl-4 text-body-md text-inverse-on-surface shadow-dialog">
      <span role="status">{message}</span>
      {action && (
        <button
          type="button"
          onClick={onAction}
          className={cx(
            'min-h-11 cursor-pointer rounded-full px-4 text-label-lg text-inverse-primary hover:bg-inverse-on-surface/10',
            FOCUS,
          )}
        >
          {action}
        </button>
      )}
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
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center text-on-surface-variant">
      <Icon name={icon} size={48} />
      <h2 className="m-0 font-display text-headline-sm text-on-surface">{title}</h2>
      <p className="m-0 max-w-sm text-body-md">{children}</p>
      {action}
    </div>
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
  icon,
}: {
  title: string;
  action: string;
  children: ReactNode;
  disabled?: boolean;
  /** `false` nas tarefas curtas que não apagam nem tiram nada. */
  danger?: boolean;
  icon?: IconName;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    // Quem abriu a janela recebe o foco de volta ao fechar (Cancelar, a ação ou Esc).
    if (!opener.current && document.activeElement instanceof HTMLElement) opener.current = document.activeElement;
    ref.current?.showModal();
    return () => {
      if (opener.current?.isConnected) opener.current.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="m-auto w-full max-w-md rounded-xl border-0 bg-surface-bright p-6 text-on-surface shadow-dialog backdrop:bg-scrim/40"
      aria-labelledby={id}
      onClose={onCancel}
    >
      {icon && (
        <span className="mb-3 inline-flex size-12 items-center justify-center rounded-xl bg-error-container text-on-error-container">
          <Icon name={icon} size={24} />
        </span>
      )}
      <h2 id={id} className="m-0 mb-2 font-display text-headline-md">
        {title}
      </h2>
      <div className="flex flex-col gap-2 text-body-md text-on-surface-variant">{children}</div>
      <div className="mt-6 flex justify-end gap-2">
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
