import type { FormEvent } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { createPerson, listPeople, updatePerson } from './api';
import type { ApiError, Person, PersonCreate, PersonFields } from './api';
import { LarButton, LarTextField, Notice } from './components';
import { ageOn } from './dates';
import { errorMessage, OFFLINE } from './messages';

const COLORS = ['person.1', 'person.2', 'person.3', 'person.4', 'person.5'];
const TEXT_FIELDS = ['name', 'nickname', 'birth_date', 'kinship', 'phone', 'notes'] as const;

const shownName = (person: Person) => person.nickname || person.name.split(/\s+/)[0]!;

/** A primeira cor que ninguém usa ainda (docs/modulos/familia-e-pessoas.md). */
const freeColor = (people: Person[]) =>
  COLORS.find((color) => !people.some((person) => person.color === color)) ?? COLORS[0]!;

/** Família > Pessoas. Na F0.5: lista, cadastro e edição. Apagar, grupos e acesso são da F1.1. */
export function PeopleSection({ onExpired }: { onExpired: () => void }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Person | 'new' | null>(null);

  const fail = useCallback(
    (problem: ApiError) => {
      if (problem.error === 'unauthenticated' || problem.error === 'session_expired') onExpired();
      else setError(errorMessage(problem));
    },
    [onExpired],
  );

  const load = useCallback(async () => {
    try {
      const result = await listPeople();
      if (result.data) {
        setPeople(result.data);
        setError('');
      } else fail(result.error);
    } catch {
      setError(OFFLINE);
    }
  }, [fail]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(form: FormData) {
    const target = editing!;
    const read = (field: string) => String(form.get(field) ?? '').trim();
    const livesHere = form.get('lives_here') === 'on';
    try {
      let problem: ApiError | null = null;
      if (target === 'new') {
        const filled = TEXT_FIELDS.flatMap((field) => (read(field) ? [[field, read(field)]] : []));
        problem = await createPerson({
          ...(Object.fromEntries(filled) as PersonCreate),
          lives_here: livesHere,
          color: freeColor(people ?? []),
        });
      } else {
        // Só o que mudou, para não passar por cima do que outro mudou em outro campo.
        const changed: [string, unknown][] = TEXT_FIELDS.flatMap((field) =>
          read(field) === (target[field] ?? '') ? [] : [[field, read(field) || null]],
        );
        if (livesHere !== (target.lives_here ?? true)) changed.push(['lives_here', livesHere]);
        if (changed.length) {
          problem = await updatePerson(target.id, Object.fromEntries(changed) as PersonFields);
        }
      }
      if (problem) return fail(problem);
      setEditing(null);
      await load();
    } catch {
      setError(OFFLINE);
    }
  }

  return (
    <section>
      <h2>Pessoas</h2>
      {error && <Notice kind="error">{error}</Notice>}
      {error && !people && <LarButton onClick={() => void load()}>Tentar de novo</LarButton>}
      {people && people.length > 0 && (
        <div className="lar-table">
          <table>
            <thead>
              <tr>
                <th>Nome</th>
                <th>Parentesco</th>
                <th>Idade</th>
                <th>Casa</th>
                <th aria-label="Ações" />
              </tr>
            </thead>
            <tbody>
              {people.map((person) => (
                <tr key={person.id}>
                  <td>
                    <span
                      className={`lar-avatar lar-avatar--${(person.color ?? 'person.1').replace('.', '-')}`}
                      aria-hidden="true"
                    >
                      {[...shownName(person)][0]!.toUpperCase()}
                    </span>
                    {shownName(person)}
                  </td>
                  <td>{person.kinship ?? '—'}</td>
                  <td>{person.birth_date ? ageOn(person.birth_date, new Date()) : '—'}</td>
                  <td>{person.lives_here === false ? 'De fora da casa' : 'Mora aqui'}</td>
                  <td>
                    <LarButton variant="ghost" onClick={() => setEditing(person)}>
                      Editar
                    </LarButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing ? (
        <PersonForm
          key={editing === 'new' ? 'new' : editing.id}
          person={editing === 'new' ? null : editing}
          onSave={save}
          onCancel={() => {
            setEditing(null);
            setError('');
          }}
        />
      ) : (
        people && <LarButton onClick={() => setEditing('new')}>Nova pessoa</LarButton>
      )}
    </section>
  );
}

function PersonForm({
  person,
  onSave,
  onCancel,
}: {
  person: Person | null;
  onSave: (form: FormData) => Promise<void>;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    await onSave(form);
    setBusy(false);
  }

  return (
    <form onSubmit={submit} aria-label={person ? 'Editar pessoa' : 'Nova pessoa'}>
      <LarTextField label="Nome" name="name" defaultValue={person?.name} maxLength={120} required autoFocus />
      <LarTextField label="Apelido" name="nickname" defaultValue={person?.nickname} maxLength={60} />
      <LarTextField label="Nascimento" name="birth_date" type="date" defaultValue={person?.birth_date} />
      <LarTextField label="Parentesco" name="kinship" defaultValue={person?.kinship} maxLength={60} />
      <LarTextField label="Telefone" name="phone" type="tel" defaultValue={person?.phone} maxLength={40} />
      <label className="entry__remember">
        <input type="checkbox" name="lives_here" defaultChecked={person?.lives_here ?? true} />
        Mora na casa
      </label>
      <div className="lar-field">
        <label htmlFor="person-notes">Notas</label>
        <div className="lar-field__box">
          <textarea id="person-notes" name="notes" defaultValue={person?.notes} maxLength={4000} rows={3} />
        </div>
      </div>
      <LarButton type="submit" disabled={busy}>
        Salvar
      </LarButton>
      <LarButton variant="ghost" onClick={onCancel}>
        Cancelar
      </LarButton>
    </form>
  );
}
