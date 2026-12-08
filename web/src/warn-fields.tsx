// "Avisar", no evento e na tarefa, e a escolha dos avisados. Sem tela no Stitch: só o que já existe.
import { useState } from 'react';
import { createReminder, deleteReminder, updateReminder } from './api';
import type { ApiError, Person, Reminder, User } from './api';
import { LarCheckbox, LarSelect } from './components';
import { shownName } from './people';
import { ringsText } from './reminder-rules';
import type { Warn, WarnChange } from './reminder-rules';

/** Grava o que mudou no aviso de um evento ou de uma tarefa. */
export async function applyWarn(change: WarnChange): Promise<ApiError | null> {
  if (change.kind === 'create') return (await createReminder(change.fields)).error ?? null;
  if (change.kind === 'update') return updateReminder(change.id, change.fields);
  return deleteReminder(change.id);
}

/** Quem dá para avisar. */
export const warnable = (users: User[], people: Person[], me: string): { id: string; name: string }[] =>
  users
    .filter((user) => user.active !== false)
    .map((user) => {
      const person = people.find((one) => one.id === user.person_id);
      return { id: user.id, name: user.id === me ? 'Você' : person ? shownName(person) : 'Outra pessoa' };
    })
    .sort((a, b) => Number(a.id !== me) - Number(b.id !== me));

export function Recipients({
  users,
  people,
  me,
  chosen,
  onChange,
}: {
  users: User[];
  people: Person[];
  me: string;
  chosen: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="text-label-lg text-on-surface">Avisados</legend>
      <div className="flex flex-wrap gap-4">
        {warnable(users, people, me).map((user) => (
          <LarCheckbox
            key={user.id}
            label={user.name}
            checked={chosen.includes(user.id)}
            onChange={() =>
              onChange(chosen.includes(user.id) ? chosen.filter((id) => id !== user.id) : [...chosen, user.id])
            }
          />
        ))}
      </div>
    </fieldset>
  );
}

/**
 * O estado do "Avisar": enquanto a pessoa não mexe nos avisados, valem os de partida. Vale o aviso
 * como estava ao abrir o formulário; sem `touched`, salvar não mexe no que outro aparelho mudou.
 */
export function useWarn(existing: Reminder | undefined, usual: string[], users: User[]) {
  const [lead, setLead] = useState<number | null>(existing?.lead_minutes ?? null);
  const [chosen, setChosen] = useState<string[] | null>(existing?.recipient_user_ids ?? null);
  const [touched, setTouched] = useState(false);
  // Quem perdeu o acesso não tem caixa para desmarcar, e a casa recusaria o aviso.
  const recipients = (chosen ?? usual).filter((id) => !users.some((user) => user.id === id && user.active === false));
  return {
    lead,
    recipients,
    touched,
    setLead: (value: number | null) => {
      setTouched(true);
      setLead(value);
    },
    setRecipients: (ids: string[]) => {
      setTouched(true);
      setChosen(ids);
    },
  };
}

export function WarnFields({
  label,
  options,
  lead,
  onLead,
  recipients,
  onRecipients,
  users,
  people,
  me,
}: {
  label: string;
  options: [number, string][];
  lead: Warn['lead'];
  onLead: (lead: Warn['lead']) => void;
  recipients: string[];
  onRecipients: (ids: string[]) => void;
  users: User[];
  people: Person[];
  me: string;
}) {
  return (
    <div className="flex flex-col gap-3">
      <LarSelect
        label={label}
        value={lead === null ? '' : String(lead)}
        onChange={(event) => onLead(event.target.value === '' ? null : Number(event.target.value))}
      >
        <option value="">Não avisar</option>
        {options.map(([minutes, text]) => (
          <option key={minutes} value={minutes}>
            {text}
          </option>
        ))}
      </LarSelect>
      {lead !== null && (
        <>
          <p className="m-0 text-body-sm text-on-surface-variant">{ringsText(recipients, me, users, people)}</p>
          <Recipients users={users} people={people} me={me} chosen={recipients} onChange={onRecipients} />
        </>
      )}
    </div>
  );
}
