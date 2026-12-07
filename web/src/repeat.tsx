// O seletor de repetição do formulário. Não tem tela no Stitch: só componentes que já existem.
import { useState } from 'react';
import { LarCheckbox, LarSelect, LarTextField } from './components';
import { WEEKDAY_CODES, weekdayOf } from './recurrence';
import type { Freq, Recurrence } from './recurrence';
import { WEEKDAY_NAMES } from './task-rules';

const CHOICES: [Freq, string][] = [
  ['daily', 'Todo dia'],
  ['weekly', 'Toda semana'],
  ['monthly', 'Todo mês'],
  ['yearly', 'Todo ano'],
];
const UNITS: [Freq, string][] = [
  ['daily', 'Dias'],
  ['weekly', 'Semanas'],
  ['monthly', 'Meses'],
  ['yearly', 'Anos'],
];
const CUSTOM = 'custom';

type End = 'never' | 'until' | 'count';

const isCustom = (rule: Recurrence | null) =>
  !!rule && (rule.interval > 1 || !!rule.until || !!rule.count);

/** `base` é o prazo, para mostrar o dia da semana que vale sem escolha. */
export function RepeatFields({
  value,
  base,
  onChange,
}: {
  value: Recurrence | null;
  base: string;
  onChange: (rule: Recurrence | null) => void;
}) {
  const [custom, setCustom] = useState(() => isCustom(value));
  // Sai da própria regra, para a tela nunca mostrar um fim que não vai ser salvo.
  const end: End = value?.until != null ? 'until' : value?.count != null ? 'count' : 'never';

  function choose(choice: string) {
    if (!choice) {
      setCustom(false);
      return onChange(null);
    }
    if (choice === CUSTOM) {
      setCustom(true);
      return onChange(value ?? { freq: 'weekly', interval: 1 });
    }
    setCustom(false);
    onChange({ freq: choice as Freq, interval: 1, ...(choice === 'weekly' && { byweekday: value?.byweekday }) });
  }

  const change = (fields: Partial<Recurrence>) => onChange({ ...value!, ...fields });

  const chosen = value?.byweekday?.length ? value.byweekday : [WEEKDAY_CODES[weekdayOf(base)]!];

  return (
    <div className="flex flex-col gap-3">
      <LarSelect
        label="Repetição"
        value={!value ? '' : custom ? CUSTOM : value.freq}
        onChange={(event) => choose(event.target.value)}
      >
        <option value="">Não repete</option>
        {CHOICES.map(([freq, label]) => (
          <option key={freq} value={freq}>
            {label}
          </option>
        ))}
        <option value={CUSTOM}>Personalizar</option>
      </LarSelect>
      {value && custom && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <LarTextField
            label="A cada quantos"
            type="number"
            min={1}
            max={99}
            required
            defaultValue={value.interval}
            onChange={(event) => change({ interval: Math.max(1, Number(event.target.value) || 1) })}
          />
          <LarSelect label="Unidade" value={value.freq} onChange={(event) => change({ freq: event.target.value as Freq })}>
            {UNITS.map(([freq, label]) => (
              <option key={freq} value={freq}>
                {label}
              </option>
            ))}
          </LarSelect>
        </div>
      )}
      {value?.freq === 'weekly' && (
        <fieldset className="flex flex-col gap-1">
          <legend className="text-label-lg text-on-surface">Dias da semana</legend>
          <div className="flex flex-wrap gap-4">
            {WEEKDAY_CODES.map((code, index) => (
              <LarCheckbox
                key={code}
                label={WEEKDAY_NAMES[index]!}
                checked={chosen.includes(code)}
                onChange={() =>
                  change({
                    byweekday: chosen.includes(code) ? chosen.filter((day) => day !== code) : [...chosen, code],
                  })
                }
              />
            ))}
          </div>
        </fieldset>
      )}
      {value && custom && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <LarSelect
            label="Termina"
            value={end}
            onChange={(event) => {
              const next = event.target.value as End;
              change({ until: next === 'until' ? base : undefined, count: next === 'count' ? 10 : undefined });
            }}
          >
            <option value="never">Nunca</option>
            <option value="until">Numa data</option>
            <option value="count">Depois de N vezes</option>
          </LarSelect>
          {end === 'until' && (
            <LarTextField
              label="Data final"
              type="date"
              required
              value={value.until ?? ''}
              onChange={(event) => change({ until: event.target.value })}
            />
          )}
          {end === 'count' && (
            <LarTextField
              label="Quantas vezes"
              type="number"
              min={1}
              max={999}
              required
              defaultValue={value.count ?? 10}
              onChange={(event) => change({ count: Math.max(1, Number(event.target.value) || 1) })}
            />
          )}
        </div>
      )}
    </div>
  );
}
