import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';
import { useId, useState } from 'react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' };

export function LarButton({ variant = 'primary', type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={`lar-button lar-button--${variant}`} {...props} />;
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

export function Notice({ kind, children }: { kind: 'error' | 'info'; children: ReactNode }) {
  return (
    <p className={`lar-notice lar-notice--${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <span aria-hidden="true">{kind === 'error' ? '!' : 'i'}</span>
      {children}
    </p>
  );
}
