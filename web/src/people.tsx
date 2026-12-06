import type { FormEvent, ReactNode } from 'react';
import { useCallback, useEffect, useState } from 'react';
import {
  createGroup,
  createPerson,
  deleteGroup,
  deletePerson,
  listGroups,
  listPeople,
  listUsers,
  updateGroup,
  updatePerson,
  uploadBlob,
  photoUrl,
} from './api';
import { AccessActions, ROLES } from './access';
import type { ApiError, Group, GroupCreate, Me, Person, PersonCreate, PersonFields, User } from './api';
import { ConfirmDialog, LarButton, LarCard, LarChip, LarTextField, Notice, PersonAvatar } from './components';
import { PageHeader } from './shell';
import { ageOn, yearsOn } from './dates';
import { DevicesScreen } from './devices';
import { Icon } from './icons';
import { errorMessage, OFFLINE } from './messages';
import { PhotoField } from './photo';
import type { PhotoChoice } from './photo';

const COLORS = ['person.1', 'person.2', 'person.3', 'person.4', 'person.5'];
const COLOR_NAMES = ['Âmbar', 'Azul', 'Verde', 'Rosa', 'Cinza'];
const colorName = (color: string) => COLOR_NAMES[COLORS.indexOf(color)] ?? color;
const TEXT_FIELDS = ['name', 'nickname', 'birth_date', 'kinship', 'phone', 'notes'] as const;
const ONLY_YOU =
  'Por enquanto só você. Cadastre quem mora com você e quem é de fora, para os aniversários e documentos.';

export const shownName = (person: Person) => person.nickname || person.name.split(/\s+/)[0]!;

/** A primeira cor que ninguém usa ainda (docs/modulos/familia-e-pessoas.md). */
const freeColor = (used: (string | undefined)[]) => COLORS.find((color) => !used.includes(color)) ?? COLORS[0]!;

export function Avatar({ person, size }: { person: Person; size?: 32 | 64 }) {
  return (
    <PersonAvatar
      size={size}
      name={shownName(person)}
      color={person.color}
      photo={person.photo_sha256 ? photoUrl(person.photo_sha256) : undefined}
      decorative
    />
  );
}

interface Data {
  people: Person[];
  groups: Group[];
  users: User[];
}

type Dialog =
  | { kind: 'delete'; person: Person }
  | { kind: 'group'; group: Group | null }
  | { kind: 'guardians'; person: Person };

/** Web "Família": a tabela de pessoas e, abaixo, o detalhe da selecionada (de início, quem está usando). */
export function PeopleSection({
  me,
  onExpired,
  onSelfChanged = () => {},
}: {
  me: Me;
  onExpired: () => void;
  onSelfChanged?: () => void;
}) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Person | 'new' | null>(null);
  const [chosenId, setSelectedId] = useState('');
  const [groupId, setGroupId] = useState('');
  /** Por que "Apagar" não segue; aparece junto do botão, que fica longe do alto da página. */
  const [refusal, setRefusal] = useState('');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const admin = me.role === 'admin';

  const fail = useCallback(
    (problem: ApiError) => {
      if (problem.error === 'unauthenticated' || problem.error === 'session_expired') onExpired();
      else setError(errorMessage(problem));
    },
    [onExpired],
  );

  const load = useCallback(async () => {
    try {
      const [people, groups, users] = await Promise.all([listPeople(), listGroups(), listUsers()]);
      const problem = people.error ?? groups.error ?? users.error;
      if (problem) return fail(problem);
      setData({ people: people.data!, groups: groups.data!, users: users.data! });
      setError('');
    } catch {
      setError(OFFLINE);
    }
  }, [fail]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Grava, recarrega e diz se deu certo. */
  async function run(action: () => Promise<ApiError | null>): Promise<boolean> {
    try {
      const problem = await action();
      if (problem) {
        fail(problem);
        return false;
      }
      await load();
      return true;
    } catch {
      setError(OFFLINE);
      return false;
    }
  }

  const people = data?.people ?? [];
  const group = data?.groups.find((item) => item.id === groupId);
  const shown = group ? people.filter((person) => group.member_person_ids?.includes(person.id)) : people;
  // Sem escolha (ou com a escolhida apagada), o detalhe é de quem está usando.
  const selected =
    people.find((person) => person.id === chosenId) ?? people.find((person) => person.id === me.person_id);
  // Ativo ou não: é o que a seção Acesso e a de Celulares mostram.
  const account = data?.users.find((user) => user.person_id === selected?.id);

  const userOf = (person: Person) => data?.users.find((user) => user.person_id === person.id && user.active);
  /** Só responsável com acesso ativo conta. */
  const guardiansOf = (person: Person) =>
    (person.guardian_user_ids ?? []).flatMap((id) => {
      const user = data?.users.find((item) => item.id === id && item.active);
      const found = people.find((item) => item.id === user?.person_id);
      return found ? [found] : [];
    });
  /** O inverso: por quem essa pessoa responde. */
  const wardsOf = (person: Person) => {
    const user = userOf(person);
    return user ? people.filter((item) => item.guardian_user_ids?.includes(user.id)) : [];
  };
  const names = (list: Person[]) => list.map(shownName).join(', ');
  const ageOf = (person: Person) => (person.birth_date ? ageOn(person.birth_date, new Date()) : '');
  const needsGuardian = (person: Person) =>
    person.birth_date !== undefined && yearsOn(person.birth_date, new Date()) < 18 && !guardiansOf(person).length;

  async function save(form: FormData, photo: PhotoChoice) {
    const target = editing!;
    const read = (field: string) => String(form.get(field) ?? '').trim();
    const livesHere = form.get('lives_here') === 'on';
    const color = read('color');
    let action: () => Promise<ApiError | null> = async () => null;
    /** Sobe a foto antes de dá-la à pessoa; a recusa dela tem mensagem própria. */
    const withPhoto = async (write: (sha256?: string) => Promise<ApiError | null>) => {
      if (!photo) return write();
      const sent = await uploadBlob(photo.blob);
      if (sent.error) return sent.error;
      const problem = await write(sent.data);
      return problem?.error === 'invalid' ? { error: 'bad_photo' } : problem;
    };
    if (target === 'new') {
      const filled = TEXT_FIELDS.flatMap((field) => (read(field) ? [[field, read(field)]] : []));
      action = () =>
        withPhoto((sha256) =>
          createPerson({
            ...(Object.fromEntries(filled) as PersonCreate),
            lives_here: livesHere,
            color: color || freeColor(people.map((person) => person.color)),
            ...(sha256 && { photo_sha256: sha256 }),
          }),
        );
    } else {
      // Só o que mudou, para não passar por cima do que outro mudou em outro campo.
      const changed: [string, unknown][] = TEXT_FIELDS.flatMap((field) =>
        read(field) === (target[field] ?? '') ? [] : [[field, read(field) || null]],
      );
      if (livesHere !== (target.lives_here ?? true)) changed.push(['lives_here', livesHere]);
      if (color && color !== target.color) changed.push(['color', color]);
      if (photo === null && target.photo_sha256) changed.push(['photo_sha256', null]);
      if (changed.length || photo) {
        action = () =>
          withPhoto((sha256) =>
            updatePerson(target.id, {
              ...(Object.fromEntries(changed) as PersonFields),
              ...(sha256 && { photo_sha256: sha256 }),
            }),
          );
      }
    }
    if (await run(action)) setEditing(null);
  }

  const close = () => setDialog(null);

  return (
    <section className="people">
      <PageHeader
        overline="Pessoas, papéis e responsáveis"
        title="Família"
        actions={
          data && (
            <LarButton icon="add" onClick={() => setEditing('new')}>
              Adicionar pessoa
            </LarButton>
          )
        }
      />
      {error && <Notice kind="error">{error}</Notice>}
      {error && !data && <LarButton onClick={() => void load()}>Tentar de novo</LarButton>}
      {data && (
        <>
          <div className="family__chips" role="group" aria-label="Grupos">
            {data.groups.map((item) => (
              <button
                key={item.id}
                type="button"
                className="family__chip"
                aria-pressed={item.id === groupId}
                onClick={() => setGroupId(item.id === groupId ? '' : item.id)}
              >
                {item.name}
              </button>
            ))}
            {group && (
              <LarButton variant="ghost" onClick={() => setDialog({ kind: 'group', group })}>
                Editar grupo
              </LarButton>
            )}
            <button type="button" className="family__chip" onClick={() => setDialog({ kind: 'group', group: null })}>
              <Icon name="add" size={16} />
              Novo grupo
            </button>
          </div>
          {people.length <= 1 && <p>{ONLY_YOU}</p>}
          {shown.length > 0 && (
            <div className="lar-table">
              <table>
                <caption className="lar-visually-hidden">Pessoas da família</caption>
                <thead>
                  <tr>
                    <th>Pessoa</th>
                    <th>Parentesco</th>
                    {/* O papel de cada um só chega ao admin. */}
                    <th>{admin ? 'Papel' : 'Acesso'}</th>
                    <th>Responsável por</th>
                    <th>Entra pelo</th>
                    <th>Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((person) => {
                    const user = userOf(person);
                    const any = data.users.find((item) => item.person_id === person.id);
                    const about = [
                      person.id === me.person_id && 'você',
                      ageOf(person),
                      person.lives_here === false && 'de fora da casa',
                    ].filter(Boolean);
                    return (
                      <tr
                        key={person.id}
                        aria-selected={person.id === selected?.id}
                        onClick={() => {
                          setSelectedId(person.id);
                          setEditing(null);
                          setRefusal('');
                        }}
                      >
                        <td>
                          <div className="people__who">
                            <Avatar person={person} size={32} />
                            <div>
                              {/* O clique sobe para a linha; o botão é para o teclado. */}
                              <button type="button">{shownName(person)}</button>
                              {about.length > 0 && <small>{about.join(' · ')}</small>}
                            </div>
                          </div>
                        </td>
                        <td>{person.kinship ?? '—'}</td>
                        <td>
                          {/* Desativado continua com login e papel; quem diz isso é a Situação. */}
                          {any ? (
                            <LarChip tone={any.role === 'admin' ? 'action' : 'info'}>
                              {any.role ? ROLES[any.role] : 'Com login'}
                            </LarChip>
                          ) : (
                            <LarChip>Sem login</LarChip>
                          )}
                        </td>
                        <td>{names(wardsOf(person)) || '—'}</td>
                        {/* De fora não aparece em "Quem está usando?": entra só pelo site. */}
                        <td>{!user ? '—' : person.lives_here === false ? 'web' : 'celular e web'}</td>
                        <td>
                          <LarChip tone={user ? 'success' : 'info'}>
                            {user ? 'ativo' : any ? 'desativado' : 'só cadastro'}
                          </LarChip>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {editing ? (
            <LarCard className="people__detail">
              <PersonForm
                key={editing === 'new' ? 'new' : editing.id}
                person={editing === 'new' ? null : editing}
                onSave={save}
                onCancel={() => {
                  setEditing(null);
                  setError('');
                }}
              />
            </LarCard>
          ) : (
            selected && (
              <LarCard className="people__detail" aria-label={`Pessoa: ${shownName(selected)}`}>
                <div className="people__head">
                  <Avatar person={selected} size={64} />
                  <div>
                    <h2>{selected.name}</h2>
                    <small>
                      {[
                        account?.role && ROLES[account.role],
                        selected.birth_date && `nascimento ${selected.birth_date.split('-').reverse().join('/')}`,
                        selected.lives_here === false ? 'de fora da casa' : 'mora na casa',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </div>
                </div>
                {needsGuardian(selected) && (
                  <Notice kind="error">
                    {shownName(selected)} ainda não tem responsável. Os avisos dela não chegam a ninguém.
                  </Notice>
                )}
                <dl className="people__rows">
                  <Row label="Cor">
                    <span className={`people__dot people__dot--${(selected.color ?? 'person.5').replace('.', '-')}`} />
                    {selected.color ? colorName(selected.color) : '—'}
                  </Row>
                  <Row label="Telefone">{selected.phone ?? '—'}</Row>
                  <Row label="Responsável por">{names(wardsOf(selected)) || '—'}</Row>
                  <Row label="Responsáveis">
                    {names(guardiansOf(selected)) || 'Ninguém'}
                    {admin && (
                      <LarButton variant="ghost" onClick={() => setDialog({ kind: 'guardians', person: selected })}>
                        {needsGuardian(selected) ? 'Escolher' : 'Mudar'}
                      </LarButton>
                    )}
                  </Row>
                  <Row label="Grupos">
                    {data.groups
                      .filter((item) => item.member_person_ids?.includes(selected.id))
                      .map((item) => item.name)
                      .join(', ') || 'Nenhum'}
                  </Row>
                  {admin && (
                    <Row label="Login">
                      {account ? `${account.login}${account.active ? '' : ' · desativado'}` : 'Sem acesso'}
                    </Row>
                  )}
                  {selected.notes && <Row label="Notas">{selected.notes}</Row>}
                </dl>
                {/* O admin vê os de todos; os outros, só os próprios. */}
                {account?.active && (admin || account.id === me.user_id) && (
                  <DevicesScreen
                    key={account.id}
                    userId={account.id}
                    self={account.id === me.user_id}
                    onExpired={onExpired}
                  />
                )}
                {refusal && <Notice kind="error">{refusal}</Notice>}
                <div className="people__actions">
                  <LarButton variant="secondary" icon="edit" onClick={() => setEditing(selected)}>
                    Editar pessoa
                  </LarButton>
                  {admin && (
                    <AccessActions
                      key={selected.id}
                      me={me}
                      person={selected}
                      user={account}
                      onChanged={() => void load()}
                      onSelfChanged={onSelfChanged}
                      onExpired={onExpired}
                    />
                  )}
                  {admin && (
                    <LarButton
                      variant="danger"
                      onClick={() => {
                        // A recusa aparece antes de pedir o nome.
                        if (userOf(selected)) {
                          setRefusal(`Desative o acesso de ${shownName(selected)} antes de apagar.`);
                        } else setDialog({ kind: 'delete', person: selected });
                      }}
                    >
                      Apagar
                    </LarButton>
                  )}
                </div>
              </LarCard>
            )
          )}
        </>
      )}
      {dialog?.kind === 'delete' && (
        <DeleteDialog
          person={dialog.person}
          onCancel={close}
          onConfirm={() => {
            close();
            void run(() => deletePerson(dialog.person.id));
          }}
        />
      )}
      {dialog?.kind === 'guardians' && data && (
        <GuardiansDialog
          person={dialog.person}
          choices={data.users.flatMap((user) => {
            const found = people.find((item) => item.id === user.person_id);
            return user.active && user.role !== 'child' && found && found.id !== dialog.person.id
              ? [{ id: user.id, name: shownName(found) }]
              : [];
          })}
          onCancel={close}
          onSave={(ids) => {
            close();
            // Responsável desativado não aparece para marcar, mas continua: reativar traz de volta.
            const inactive = (dialog.person.guardian_user_ids ?? []).filter((id) =>
              data.users.some((user) => user.id === id && !user.active),
            );
            void run(() => updatePerson(dialog.person.id, { guardian_user_ids: [...ids, ...inactive] }));
          }}
        />
      )}
      {dialog?.kind === 'group' && data && (
        <GroupDialog
          group={dialog.group}
          people={people}
          color={freeColor(data.groups.map((item) => item.color))}
          onCancel={close}
          onSave={(fields) => {
            const target = dialog.group;
            close();
            if (target && !Object.keys(fields).length) return;
            void run(() => (target ? updateGroup(target.id, fields) : createGroup(fields)));
          }}
          onDelete={() => {
            const target = dialog.group!;
            close();
            setGroupId('');
            void run(() => deleteGroup(target.id));
          }}
        />
      )}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function DeleteDialog({
  person,
  onCancel,
  onConfirm,
}: {
  person: Person;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const [typed, setTyped] = useState('');
  const matches = typed.trim().toLocaleLowerCase('pt-BR') === person.name.toLocaleLowerCase('pt-BR');
  return (
    <ConfirmDialog
      title={`Apagar ${person.name}?`}
      action="Apagar"
      disabled={!matches}
      onCancel={onCancel}
      onConfirm={onConfirm}
    >
      <p>Some do servidor e dos celulares. Não dá para desfazer.</p>
      <LarTextField
        label={`Digite ${person.name} para confirmar`}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
      />
    </ConfirmDialog>
  );
}

/** Marca e desmarca ids numa lista. */
function useChosen(initial: string[]) {
  const [chosen, setChosen] = useState(initial);
  const box = (id: string, name: string) => (
    <label key={id} className="entry__remember">
      <input
        type="checkbox"
        checked={chosen.includes(id)}
        onChange={() => setChosen(chosen.includes(id) ? chosen.filter((item) => item !== id) : [...chosen, id])}
      />
      {name}
    </label>
  );
  return { chosen, box };
}

function GuardiansDialog({
  person,
  choices,
  onCancel,
  onSave,
}: {
  person: Person;
  choices: { id: string; name: string }[];
  onCancel: () => void;
  onSave: (ids: string[]) => void;
}) {
  const { chosen, box } = useChosen(
    (person.guardian_user_ids ?? []).filter((id) => choices.some((choice) => choice.id === id)),
  );
  return (
    <ConfirmDialog
      title={`Responsáveis por ${shownName(person)}`}
      action="Salvar"
      danger={false}
      onCancel={onCancel}
      onConfirm={() => onSave(chosen)}
    >
      {choices.length ? choices.map((choice) => box(choice.id, choice.name)) : <p>Só quem tem acesso pode ser responsável.</p>}
    </ConfirmDialog>
  );
}

function GroupDialog({
  group,
  people,
  color: suggested,
  onCancel,
  onSave,
  onDelete,
}: {
  group: Group | null;
  people: Person[];
  color: string;
  onCancel: () => void;
  onSave: (fields: GroupCreate) => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(group?.name ?? '');
  const [color, setColor] = useState(group?.color ?? suggested);
  const { chosen, box } = useChosen(group?.member_person_ids ?? []);
  return (
    <ConfirmDialog
      title={group ? 'Editar grupo' : 'Novo grupo'}
      action="Salvar"
      danger={false}
      disabled={!name.trim()}
      onCancel={onCancel}
      onConfirm={() => {
        const all = { name: name.trim(), color, member_person_ids: chosen };
        if (!group) return onSave(all);
        // Só o que foi mexido: o resto pode ter mudado num celular (conflito por campo).
        const changed: [string, unknown][] = [];
        if (all.name !== group.name) changed.push(['name', all.name]);
        if (color !== (group.color ?? suggested)) changed.push(['color', color]);
        if (String([...chosen].sort()) !== String([...(group.member_person_ids ?? [])].sort())) {
          changed.push(['member_person_ids', chosen]);
        }
        onSave(Object.fromEntries(changed) as GroupCreate);
      }}
    >
      <LarTextField label="Nome do grupo" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      <ColorField value={color} onChange={setColor} />
      {people.map((person) => box(person.id, shownName(person)))}
      {group && (
        <>
          <p className="entry__support">Apagar o grupo não apaga ninguém.</p>
          <LarButton variant="ghost" onClick={onDelete}>
            Apagar grupo
          </LarButton>
        </>
      )}
    </ConfirmDialog>
  );
}

function ColorField(props: { value?: string; defaultValue?: string; onChange?: (value: string) => void }) {
  return (
    <label className="entry__remember">
      Cor
      <select
        name="color"
        value={props.value}
        defaultValue={props.defaultValue}
        onChange={(event) => props.onChange?.(event.target.value)}
      >
        {props.defaultValue === '' && <option value="">Automática</option>}
        {COLORS.map((color) => (
          <option key={color} value={color}>
            {colorName(color)}
          </option>
        ))}
      </select>
    </label>
  );
}

function PersonForm({
  person,
  onSave,
  onCancel,
}: {
  person: Person | null;
  onSave: (form: FormData, photo: PhotoChoice) => Promise<void>;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<PhotoChoice>();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    await onSave(form, photo);
    setBusy(false);
  }

  return (
    <form onSubmit={submit} aria-label={person ? 'Editar pessoa' : 'Nova pessoa'}>
      <LarTextField label="Nome" name="name" defaultValue={person?.name} maxLength={120} required autoFocus />
      <LarTextField label="Apelido" name="nickname" defaultValue={person?.nickname} maxLength={60} />
      <LarTextField label="Nascimento" name="birth_date" type="date" defaultValue={person?.birth_date} />
      <LarTextField label="Parentesco" name="kinship" defaultValue={person?.kinship} maxLength={60} />
      <LarTextField label="Telefone" name="phone" type="tel" defaultValue={person?.phone} maxLength={40} />
      <PhotoField current={person?.photo_sha256} value={photo} onChange={setPhoto} />
      <ColorField defaultValue={person?.color ?? ''} />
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
