import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { useId, useState } from 'react';
import { Icon } from '../icons';
import type { IconName } from '../icons';
import { cx, FOCUS, HIT } from './cx';
import { PERSON_COLORS, personColor } from './person';

const LABEL = 'text-label-lg text-on-surface';
const HINT = 'text-body-sm text-on-surface-variant';
/** Uma borda só, de 1,5 px: `outline` (3:1). No foco ela vira `primary` com um anel fino por fora. */
const BOX =
  'flex min-h-11 items-center gap-2 rounded-lg border-[1.5px] border-outline bg-surface-bright px-3.5 text-on-surface focus-within:border-primary focus-within:ring-1 focus-within:ring-primary focus-within:outline-2 focus-within:outline-transparent';

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: string;
  /** Erro do campo: aparece embaixo, ligado ao campo. */
  error?: string;
  icon?: IconName;
};

export function LarTextField({ label, hint, error, icon, type = 'text', className, ...props }: FieldProps) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const password = type === 'password';
  const note = error ?? hint;
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <div className={cx(BOX, error && 'border-error')}>
        {icon && <Icon name={icon} size={20} />}
        <input
          id={id}
          type={password && shown ? 'text' : type}
          className="min-w-0 flex-1 bg-transparent py-2.5 text-body-lg text-on-surface outline-none placeholder:text-on-surface-variant"
          aria-invalid={error ? true : undefined}
          aria-describedby={note ? `${id}-note` : undefined}
          {...props}
        />
        {password && (
          <button
            type="button"
            className={cx(
              HIT,
              'cursor-pointer rounded-full px-2 py-1 text-label-lg text-primary hover:bg-surface-container',
              FOCUS,
            )}
            aria-pressed={shown}
            onClick={() => setShown(!shown)}
          >
            {shown ? 'Esconder' : 'Mostrar'}
          </button>
        )}
      </div>
      {note && (
        <p
          id={`${id}-note`}
          className={error ? 'flex items-center gap-1 text-body-sm text-error' : HINT}
          role={error ? 'alert' : undefined}
        >
          {error && <Icon name="attention" size={16} />}
          {note}
        </p>
      )}
    </div>
  );
}

/** Campo de texto de várias linhas, com o mesmo corpo do `LarTextField`. */
export function LarTextArea({
  label,
  hint,
  className,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string }) {
  const id = useId();
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <div className={cx(BOX, 'items-start')}>
        <textarea
          id={id}
          className="min-w-0 flex-1 resize-y bg-transparent py-2.5 text-body-lg text-on-surface outline-none placeholder:text-on-surface-variant"
          aria-describedby={hint ? `${id}-note` : undefined}
          {...props}
        />
      </div>
      {hint && (
        <p id={`${id}-note`} className={HINT}>
          {hint}
        </p>
      )}
    </div>
  );
}

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & { label: string; hint?: string; children: ReactNode };

/** Lista de escolha com o rótulo em cima, como o campo de texto. */
export function LarSelect({ label, hint, className, children, ...props }: SelectProps) {
  const id = useId();
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <select
        id={id}
        className="min-h-11 w-full cursor-pointer rounded-lg border-[1.5px] border-outline bg-surface-bright px-3.5 text-body-lg text-on-surface focus-visible:border-primary focus-visible:ring-1 focus-visible:ring-primary focus-visible:outline-2 focus-visible:outline-transparent"
        aria-describedby={hint ? `${id}-note` : undefined}
        {...props}
      >
        {children}
      </select>
      {hint && (
        <p id={`${id}-note`} className={HINT}>
          {hint}
        </p>
      )}
    </div>
  );
}

export function LarCheckbox({
  label,
  className,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: ReactNode }) {
  return (
    <label className={cx('inline-flex min-h-11 cursor-pointer items-center gap-2.5 text-body-md text-on-surface', className)}>
      <input type="checkbox" className="peer sr-only" {...props} />
      <span
        className="grid size-5 shrink-0 place-items-center rounded-sm border-[1.5px] border-outline bg-surface-bright text-on-primary peer-checked:border-primary peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-primary peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-surface *:opacity-0 peer-checked:*:opacity-100"
        aria-hidden="true"
      >
        <Icon name="done" size={16} />
      </span>
      <span>{label}</span>
    </label>
  );
}

/** A cor da pessoa: cinco círculos, escolha única, com o nome em cada um. */
export function ColorPicker({
  label,
  value,
  onChange,
  name = 'color',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  name?: string;
}) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className={cx(LABEL, 'mb-1.5')}>{label}</legend>
      <div className="flex gap-2">
        {Object.entries(PERSON_COLORS).map(([token]) => {
          const color = personColor(token);
          return (
            <label key={token} className="relative cursor-pointer">
              <input
                type="radio"
                name={name}
                value={token}
                checked={value === token}
                onChange={() => onChange(token)}
                aria-label={color.name}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className={cx(
                  'grid size-11 place-items-center rounded-full ring-2 peer-checked:ring-offset-2 peer-checked:ring-offset-surface peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary',
                  color.box,
                )}
              >
                {value === token && <Icon name="done" size={20} />}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
