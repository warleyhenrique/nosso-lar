// Saúde (F2.1, docs/modulos/saude.md): perfil, profissionais e ficha de emergência. Sem tela no
// Stitch: só componentes que já existem.
import type { FormEvent } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createHealthProfessional,
  deleteHealthProfessional,
  getEmergencyCard,
  getEmergencyOpenings,
  getHealthProfile,
  listAppointments,
  listDocuments,
  listDocumentTypes,
  listExams,
  listHealthPeople,
  listHealthProfessionals,
  listPeople,
  listUsers,
  unlockHealth,
  updateEmergencyCard,
  updateHealthProfessional,
  updateHealthProfile,
  photoUrl,
} from './api';
import type {
  ApiError,
  DocumentType,
  EmergencyCard,
  EmergencyOpening,
  FamilyDocument,
  HealthPersonAccess,
  HealthProfessional,
  HealthProfile,
  Person,
  User,
} from './api';
import {
  ConfirmDialog,
  DescriptionList,
  EmptyState,
  LarButton,
  LarCard,
  LarCheckbox,
  LarSelect,
  LarTextArea,
  LarTextField,
  ListRow,
  Notice,
  PageHeader,
  PersonAvatar,
  Segmented,
} from './components';
import { formatSeen } from './dates';
import {
  ageLine,
  allergiesText,
  BLOOD_TYPES,
  bloodText,
  cardChanges,
  conditionsText,
  CONTACT_PROBLEM,
  contactText,
  draftOf,
  emptyProfile,
  isChildAge,
  LOCKED,
  MAX_CONTACTS,
  noGuardian,
  NO_INSURANCE,
} from './health-rules';
import type { CardDraft } from './health-rules';
import { errorMessage, OFFLINE } from './messages';
import { inUseText, visitsUsing } from './visit-rules';
import type { VisitTarget } from './visit-rules';
import { VaccinesTab } from './vaccines';
import { VisitsTab } from './visits';
import { MedicationsTab } from './medications';
import { shownName } from './people';
import { cx, FOCUS } from './ui/cx';

export const HEALTH_PATH = '/saude';
export const healthPrintPath = (personId: string) => `/saude/${personId}/ficha/imprimir`;

const INSURANCE_TYPE = 'Carteirinha do plano de saúde';
const GONE = 'Isso já não existe. A tela foi atualizada.';

interface Data {
  access: HealthPersonAccess[];
  people: Person[];
  documents: FamilyDocument[];
  types: DocumentType[];
  users: User[];
}

interface Detail {
  card: EmergencyCard;
  profile: HealthProfile | null;
  professionals: HealthProfessional[];
  openings: EmergencyOpening[];
}

/** A ficha, igual na tela e no papel: só os campos dela (nunca exames, consultas nem notas). */
export function CardView({ card, person, people, today }: { card: EmergencyCard; person: Person; people: Person[]; today: Date }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <PersonAvatar
          name={shownName(person)}
          color={person.color}
          photo={person.photo_sha256 ? photoUrl(person.photo_sha256) : undefined}
          size={64}
          decorative
        />
        <div className="flex min-w-0 flex-col">
          <h2 className="m-0 font-display text-headline-sm text-on-surface">{person.name}</h2>
          <span className="text-body-md text-on-surface-variant">{ageLine(person, today)}</span>
        </div>
      </div>
      <DescriptionList
        items={[
          { term: 'Tipo sanguíneo', detail: bloodText(card.blood_type) },
          { term: 'Alergias', detail: <span className="whitespace-pre-wrap">{allergiesText(card)}</span> },
          { term: 'Condições', detail: <span className="whitespace-pre-wrap">{conditionsText(card)}</span> },
          {
            term: 'Remédios em uso',
            detail: card.medications?.length
              ? card.medications.map((one) => [one.name, one.dose].filter(Boolean).join(' · ')).join('; ')
              : '—',
          },
          {
            term: 'Plano de saúde',
            detail: card.insurance_name
              ? [card.insurance_name, card.insurance_number].filter(Boolean).join(' · ')
              : 'Sem plano ligado.',
          },
          {
            term: 'Contatos de emergência',
            detail: card.emergency_contacts.length ? (
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {card.emergency_contacts.map((contact, i) => (
                  <li key={i}>{contactText(contact, people)}</li>
                ))}
              </ul>
            ) : (
              'Nenhum contato registrado.'
            ),
          },
        ]}
      />
    </div>
  );
}

export function HealthScreen({
  onExpired,
  openVisit,
  me = '',
}: {
  onExpired: () => void;
  openVisit?: VisitTarget;
  /** O usuário da sessão, para "Você" nas doses e nos avisados. */
  me?: string;
}) {
  const [data, setData] = useState<Data | null>(null);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState('');
  const [chosen, setChosen] = useState(openVisit?.personId ?? '');
  const wanted = useRef(0);

  const fail = useCallback(
    (problem: ApiError) => {
      if (problem.error === 'unauthenticated' || problem.error === 'session_expired') onExpired();
      else if (problem.error === 'health_locked') setLocked(true);
      else setError(problem.error === 'not_found' || problem.error === 'deleted' ? GONE : errorMessage(problem));
    },
    [onExpired],
  );

  const load = useCallback(async () => {
    const mine = ++wanted.current;
    try {
      const [access, people, documents, types, users] = await Promise.all([
        listHealthPeople(),
        listPeople(),
        listDocuments(),
        listDocumentTypes(),
        listUsers(),
      ]);
      if (wanted.current !== mine) return;
      const problem = access.error ?? people.error ?? documents.error ?? types.error ?? users.error;
      if (problem) return fail(problem);
      setLocked(false);
      setData({ access: access.data!, people: people.data!, documents: documents.data!, types: types.data!, users: users.data! });
      setError('');
    } catch {
      setError(OFFLINE);
    }
  }, [fail]);

  useEffect(() => {
    void load();
  }, [load]);

  if (locked) return <Unlock onUnlocked={() => void load()} onProblem={setError} onExpired={onExpired} error={error} />;
  if (!data) return error ? <Notice kind="error">{error}</Notice> : null;

  const today = new Date();
  const rows = data.access.flatMap((entry) => {
    const person = data.people.find((one) => one.id === entry.person_id);
    return person ? [{ entry, person }] : [];
  });
  const selected = rows.find((row) => row.person.id === chosen);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Saúde" description="Ficha de emergência, plano, profissionais, consultas e exames de cada pessoa." />
      {error && <Notice kind="error">{error}</Notice>}
      {!rows.length ? (
        <EmptyState icon="health" title="Nada por aqui">
          Quem entra pela web vê as pessoas da família aqui.
        </EmptyState>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
          <LarCard padding="md" aria-label="Pessoas">
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {rows.map(({ entry, person }) => (
                <li key={person.id}>
                  <button
                    type="button"
                    aria-current={chosen === person.id ? 'true' : undefined}
                    onClick={() => setChosen(person.id)}
                    className={cx('w-full cursor-pointer rounded-lg text-left hover:bg-surface-container aria-[current=true]:bg-secondary-container', FOCUS)}
                  >
                    <ListRow
                      start={
                        <PersonAvatar
                          name={shownName(person)}
                          color={person.color}
                          photo={person.photo_sha256 ? photoUrl(person.photo_sha256) : undefined}
                          size={40}
                          decorative
                        />
                      }
                      title={shownName(person)}
                      support={entry.access === 'card' ? 'Ficha de emergência' : undefined}
                    />
                  </button>
                </li>
              ))}
            </ul>
          </LarCard>
          {selected ? (
            <PersonHealth
              key={selected.person.id}
              person={selected.person}
              access={selected.entry}
              data={data}
              today={today}
              fail={fail}
              onProblem={setError}
              onExpired={onExpired}
              openVisit={openVisit}
              me={me}
            />
          ) : (
            <EmptyState icon="health" title="Escolha uma pessoa">
              A ficha e o que for dela aparecem aqui.
            </EmptyState>
          )}
        </div>
      )}
    </div>
  );
}

function Unlock({
  onUnlocked,
  onProblem,
  onExpired,
  error,
}: {
  onUnlocked: () => void;
  onProblem: (message: string) => void;
  onExpired: () => void;
  error: string;
}) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const problem = await unlockHealth(password);
      if (!problem) return onUnlocked();
      if (problem.error === 'unauthenticated' || problem.error === 'session_expired') return onExpired();
      onProblem(errorMessage(problem));
    } catch {
      onProblem(OFFLINE);
    } finally {
      setBusy(false);
      setPassword('');
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Saúde" />
      <LarCard padding="lg" aria-label="Confirmar a senha">
        <form className="flex max-w-md flex-col gap-4" onSubmit={submit}>
          <p className="m-0 text-body-lg text-on-surface">{LOCKED}</p>
          {error && <Notice kind="error">{error}</Notice>}
          <LarTextField
            label="Senha"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoFocus
          />
          <LarButton type="submit" disabled={busy || !password}>
            Abrir a saúde
          </LarButton>
        </form>
      </LarCard>
    </div>
  );
}

function PersonHealth({
  person,
  access,
  data,
  today,
  fail,
  onProblem,
  onExpired,
  openVisit,
  me,
}: {
  person: Person;
  access: HealthPersonAccess;
  data: Data;
  today: Date;
  fail: (problem: ApiError) => void;
  onProblem: (message: string) => void;
  onExpired: () => void;
  openVisit?: VisitTarget;
  me: string;
}) {
  const target = openVisit?.personId === person.id ? openVisit : undefined;
  const [tab, setTab] = useState<'profile' | 'visits' | 'vaccines' | 'medications'>(
    !target ? 'profile' : target.kind === 'vaccination' ? 'vaccines' : target.kind === 'medication' ? 'medications' : 'visits',
  );
  const [detail, setDetail] = useState<Detail | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [professional, setProfessional] = useState<HealthProfessional | 'new' | null>(null);
  const [removing, setRemoving] = useState<HealthProfessional | null>(null);
  const [diet, setDiet] = useState<string | null>(null);
  const full = access.access === 'full';
  const name = shownName(person);

  const load = useCallback(async () => {
    try {
      const card = await getEmergencyCard(person.id);
      if (card.error) return fail(card.error);
      if (!full) return setDetail({ card: card.data, profile: null, professionals: [], openings: [] });
      const [profile, professionals, openings] = await Promise.all([
        getHealthProfile(person.id),
        listHealthProfessionals(person.id),
        getEmergencyOpenings(person.id),
      ]);
      const problem = profile.error ?? professionals.error ?? openings.error;
      if (problem) return fail(problem);
      setDetail({ card: card.data, profile: profile.data!, professionals: professionals.data!, openings: openings.data! });
    } catch {
      onProblem(OFFLINE);
    }
  }, [person.id, full, fail, onProblem]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Grava, recarrega e diz se deu certo. */
  async function run(action: () => Promise<ApiError | null | undefined>): Promise<boolean> {
    setSaving(true);
    let ok = false;
    try {
      const problem = await action();
      await load();
      if (problem) fail(problem);
      else ok = true;
    } catch {
      onProblem(OFFLINE);
    }
    setSaving(false);
    return ok;
  }

  if (!detail) return null;
  const { card, profile, professionals, openings } = detail;
  const child = isChildAge(person.birth_date, today);
  const empty = full && !card.updated_at && !profile?.diet_restrictions && !professionals.length;
  const insurance = data.documents.filter(
    (document) =>
      document.person_ids.includes(person.id) && data.types.find((type) => type.id === document.type_id)?.name === INSURANCE_TYPE,
  );

  return (
    <div className="flex flex-col gap-6">
      {access.needs_guardian && <Notice kind="attention">{noGuardian(name)}</Notice>}
      {full && (
        <Segmented
          label={`Saúde de ${name}`}
          options={[
            { value: 'profile', label: 'Perfil' },
            { value: 'visits', label: 'Consultas e exames' },
            { value: 'vaccines', label: 'Vacinas' },
            { value: 'medications', label: 'Remédios' },
          ]}
          value={tab}
          onChange={setTab}
        />
      )}
      {full && tab === 'medications' ? (
        <MedicationsTab
          person={person}
          people={data.people}
          users={data.users}
          professionals={professionals}
          me={me}
          open={target?.kind === 'medication' ? target.id : undefined}
          fail={fail}
          onProblem={onProblem}
        />
      ) : full && tab === 'vaccines' ? (
        <VaccinesTab
          person={person}
          fail={fail}
          onProblem={onProblem}
          onExpired={onExpired}
        />
      ) : full && tab === 'visits' ? (
        <VisitsTab
          person={person}
          professionals={professionals}
          users={data.users}
          people={data.people}
          fail={fail}
          onProblem={onProblem}
          onExpired={onExpired}
          open={target && (target.kind === 'appointment' || target.kind === 'exam') ? { ...target, kind: target.kind } : undefined}
        />
      ) : (
        <>
      {empty && <Notice kind="info">{emptyProfile(name)}</Notice>}
      <LarCard padding="lg" aria-label="Ficha de emergência">
        <div className="flex flex-col gap-4">
          {editing && full ? (
            <CardForm
              card={card}
              person={person}
              people={data.people}
              insurance={insurance}
              child={child}
              saving={saving}
              onCancel={() => setEditing(false)}
              onSave={async (before, after) => {
                const changes = cardChanges(before, after);
                if (typeof changes === 'string') return onProblem(CONTACT_PROBLEM[changes]);
                if (!Object.keys(changes).length) return setEditing(false);
                onProblem('');
                if (await run(async () => (await updateEmergencyCard(person.id, changes)).error ?? null)) setEditing(false);
              }}
            />
          ) : (
            <>
              <CardView card={card} person={person} people={data.people} today={today} />
              {!card.insurance_name && full && <p className="m-0 text-body-sm text-on-surface-variant">{NO_INSURANCE}</p>}
              <div className="flex flex-wrap gap-2">
                {full && (
                  <LarButton variant="secondary" onClick={() => setEditing(true)}>
                    Editar ficha
                  </LarButton>
                )}
                <a
                  href={healthPrintPath(person.id)}
                  className={cx('inline-flex min-h-11 items-center rounded-full px-5 text-label-lg text-primary hover:bg-surface-container', FOCUS)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Imprimir ficha
                </a>
              </div>
            </>
          )}
        </div>
      </LarCard>
      {full && (
        <>
          <LarCard padding="lg" aria-label="Restrições alimentares">
            <form
              className="flex flex-col gap-3"
              onSubmit={async (event) => {
                event.preventDefault();
                if (diet === null) return;
                if (await run(async () => (await updateHealthProfile(person.id, { diet_restrictions: diet.trim() || null })).error ?? null)) setDiet(null);
              }}
            >
              <h3 className="m-0 font-display text-title-md text-on-surface">Restrições alimentares</h3>
              <LarTextArea
                label="Restrições alimentares"
                hint="Não aparecem na ficha de emergência."
                rows={2}
                maxLength={2000}
                value={diet ?? profile?.diet_restrictions ?? ''}
                onChange={(event) => setDiet(event.target.value)}
              />
              {diet !== null && (
                <LarButton type="submit" disabled={saving}>
                  Salvar
                </LarButton>
              )}
            </form>
          </LarCard>
          <LarCard padding="lg" aria-label="Profissionais">
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="m-0 font-display text-title-md text-on-surface">Profissionais</h3>
                <LarButton size="sm" variant="secondary" icon="add" onClick={() => setProfessional('new')}>
                  Novo profissional
                </LarButton>
              </div>
              {!professionals.length && professional === null && (
                <p className="m-0 text-body-md text-on-surface-variant">Nenhum profissional ligado a {name}.</p>
              )}
              <ul className="m-0 flex list-none flex-col p-0">
                {professionals.map((item) => (
                  <li key={item.id}>
                    <ListRow
                      title={item.name}
                      support={[item.specialty, item.phone, item.location].filter(Boolean).join(' · ') || undefined}
                      end={
                        <span className="flex gap-1">
                          <LarButton size="sm" variant="ghost" aria-label={`Editar ${item.name}`} onClick={() => setProfessional(item)}>
                            Editar
                          </LarButton>
                          <LarButton size="sm" variant="ghost" aria-label={`Apagar ${item.name}`} onClick={() => setRemoving(item)}>
                            Apagar
                          </LarButton>
                        </span>
                      }
                    />
                  </li>
                ))}
              </ul>
              {professional !== null && (
                <ProfessionalForm
                  key={professional === 'new' ? 'new' : professional.id}
                  item={professional === 'new' ? null : professional}
                  person={person}
                  people={data.people.filter((one) => data.access.find((entry) => entry.person_id === one.id)?.access === 'full')}
                  saving={saving}
                  onCancel={() => setProfessional(null)}
                  onSave={async (fields) => {
                    const done = await run(async () => {
                      if (professional === 'new') {
                        const result = await createHealthProfessional({
                          name: fields.name,
                          person_ids: fields.person_ids,
                          ...(fields.specialty && { specialty: fields.specialty }),
                          ...(fields.phone && { phone: fields.phone }),
                          ...(fields.location && { location: fields.location }),
                        });
                        return result.error ?? null;
                      }
                      return updateHealthProfessional(professional.id, fields);
                    });
                    if (done) setProfessional(null);
                  }}
                />
              )}
            </div>
          </LarCard>
          {(child || card.without_login || openings.length > 0) && (
            <LarCard padding="lg" aria-label="Aberturas sem login">
              <div className="flex flex-col gap-3">
                <h3 className="m-0 font-display text-title-md text-on-surface">Ficha aberta sem login</h3>
                {card.without_login ? (
                  <p className="m-0 text-body-md text-on-surface-variant">
                    A ficha de {name} abre na tela de PIN do celular, sem PIN.
                  </p>
                ) : (
                  <p className="m-0 text-body-md text-on-surface-variant">A ficha sem login está desligada.</p>
                )}
                {openings.length > 0 && (
                  <ul className="m-0 flex list-none flex-col p-0">
                    {openings.map((opening, i) => (
                      <li key={i}>
                        <ListRow
                          title={`Pelo ${opening.device_name ?? 'celular'}, sem login`}
                          support={formatSeen(new Date(opening.at), today)}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </LarCard>
          )}
        </>
      )}
        </>
      )}
      {removing && (
        <ConfirmDialog
          title={`Apagar ${removing.name}?`}
          action="Apagar"
          disabled={saving}
          onCancel={() => setRemoving(null)}
          onConfirm={async () => {
            const target = removing;
            setRemoving(null);
            await run(async () => {
              const problem = await deleteHealthProfessional(target.id);
              if (problem?.error !== 'in_use') return problem;
              const [appointments, exams] = await Promise.all([listAppointments(person.id), listExams(person.id)]);
              onProblem(inUseText(target.name, visitsUsing(target.id, appointments.data ?? [], exams.data ?? [])));
              return null;
            });
          }}
        >
          {removing.person_ids.length > 1
            ? `${removing.name} sai da lista de profissionais de todas as pessoas ligadas que você vê.`
            : `${removing.name} sai da lista de profissionais.`}
        </ConfirmDialog>
      )}
    </div>
  );
}

function CardForm({
  card,
  person,
  people,
  insurance,
  child,
  saving,
  onCancel,
  onSave,
}: {
  card: EmergencyCard;
  person: Person;
  people: Person[];
  insurance: FamilyDocument[];
  child: boolean;
  saving: boolean;
  onCancel: () => void;
  onSave: (before: CardDraft, after: CardDraft) => void;
}) {
  const [before] = useState(() => draftOf(card));
  const [draft, setDraft] = useState(before);
  const set = (patch: Partial<CardDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const others = people.filter((one) => one.id !== person.id);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(before, draft);
      }}
    >
      <h2 className="m-0 font-display text-headline-sm text-on-surface">Ficha de {shownName(person)}</h2>
      <LarSelect label="Tipo sanguíneo" value={draft.blood} onChange={(event) => set({ blood: event.target.value as CardDraft['blood'] })}>
        <option value="">Não preenchido</option>
        {BLOOD_TYPES.map((type) => (
          <option key={type} value={type}>
            {bloodText(type)}
          </option>
        ))}
      </LarSelect>
      <LarTextArea label="Alergias" rows={2} maxLength={2000} value={draft.allergies} onChange={(event) => set({ allergies: event.target.value })} />
      <LarTextArea label="Condições" rows={2} maxLength={2000} value={draft.conditions} onChange={(event) => set({ conditions: event.target.value })} />
      <LarSelect
        label="Plano de saúde"
        hint="Escolha uma carteirinha guardada em Documentos."
        value={draft.insuranceDocumentId}
        onChange={(event) => set({ insuranceDocumentId: event.target.value })}
      >
        <option value="">Sem plano ligado</option>
        {insurance.map((document) => (
          <option key={document.id} value={document.id}>
            {document.title ?? 'Plano de saúde'}
            {document.number ? ` · ${document.number}` : ''}
          </option>
        ))}
      </LarSelect>
      <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
        <legend className="mb-1 text-label-lg text-on-surface">Contatos de emergência</legend>
        {draft.contacts.map((row, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
            <LarSelect
              label={`Quem (contato ${i + 1})`}
              value={row.kind === 'person' ? row.personId : '_typed'}
              onChange={(event) => {
                const value = event.target.value;
                const next = [...draft.contacts];
                next[i] =
                  value === '_typed'
                    ? { kind: 'typed', personId: '', name: '', phone: '' }
                    : { kind: 'person', personId: value, name: '', phone: '' };
                set({ contacts: next });
              }}
            >
              <option value="">Escolha…</option>
              {others.map((one) => (
                <option key={one.id} value={one.id}>
                  {shownName(one)}
                </option>
              ))}
              <option value="_typed">Outra pessoa (digitar)</option>
            </LarSelect>
            {row.kind === 'typed' ? (
              <>
                <LarTextField
                  label={`Nome (contato ${i + 1})`}
                  maxLength={120}
                  value={row.name}
                  onChange={(event) => set({ contacts: draft.contacts.map((c, j) => (j === i ? { ...c, name: event.target.value } : c)) })}
                />
                <LarTextField
                  label={`Telefone (contato ${i + 1})`}
                  type="tel"
                  maxLength={40}
                  value={row.phone}
                  onChange={(event) => set({ contacts: draft.contacts.map((c, j) => (j === i ? { ...c, phone: event.target.value } : c)) })}
                />
              </>
            ) : (
              <span className="sm:col-span-2" />
            )}
            <LarButton variant="ghost" size="sm" onClick={() => set({ contacts: draft.contacts.filter((_, j) => j !== i) })}>
              Tirar
            </LarButton>
          </div>
        ))}
        {draft.contacts.length < MAX_CONTACTS && (
          <LarButton
            variant="ghost"
            size="sm"
            icon="add"
            onClick={() => set({ contacts: [...draft.contacts, { kind: 'person', personId: '', name: '', phone: '' }] })}
          >
            Adicionar contato
          </LarButton>
        )}
      </fieldset>
      {child && (
        <LarCheckbox
          label="Abrir a ficha sem login, na tela de PIN do celular"
          checked={draft.withoutLogin}
          onChange={(event) => set({ withoutLogin: event.target.checked })}
        />
      )}
      <div className="flex flex-wrap gap-2">
        <LarButton type="submit" disabled={saving}>
          Salvar
        </LarButton>
        <LarButton variant="ghost" onClick={onCancel}>
          Cancelar
        </LarButton>
      </div>
    </form>
  );
}

function ProfessionalForm({
  item,
  person,
  people,
  saving,
  onCancel,
  onSave,
}: {
  item: HealthProfessional | null;
  person: Person;
  people: Person[];
  saving: boolean;
  onCancel: () => void;
  onSave: (fields: {
    name: string;
    specialty: string | null;
    phone: string | null;
    location: string | null;
    person_ids: string[];
  }) => void;
}) {
  const [name, setName] = useState(item?.name ?? '');
  const [specialty, setSpecialty] = useState(item?.specialty ?? '');
  const [phone, setPhone] = useState(item?.phone ?? '');
  const [location, setLocation] = useState(item?.location ?? '');
  const [linked, setLinked] = useState<string[]>(item?.person_ids ?? [person.id]);

  return (
    <form
      className="flex flex-col gap-3 rounded-lg bg-surface-container p-4"
      aria-label={item ? 'Editar profissional' : 'Novo profissional'}
      onSubmit={(event) => {
        event.preventDefault();
        if (!name.trim() || !linked.length) return;
        onSave({
          name: name.trim(),
          specialty: specialty.trim() || null,
          phone: phone.trim() || null,
          location: location.trim() || null,
          person_ids: linked,
        });
      }}
    >
      <LarTextField label="Nome" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} />
      <LarTextField label="Especialidade" value={specialty} maxLength={80} onChange={(event) => setSpecialty(event.target.value)} />
      <LarTextField label="Telefone" type="tel" value={phone} maxLength={40} onChange={(event) => setPhone(event.target.value)} />
      <LarTextField label="Local" value={location} maxLength={200} onChange={(event) => setLocation(event.target.value)} />
      <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
        <legend className="text-label-lg text-on-surface">Atende</legend>
        {people.map((one) => (
          <LarCheckbox
            key={one.id}
            label={shownName(one)}
            checked={linked.includes(one.id)}
            onChange={(event) =>
              setLinked((current) => (event.target.checked ? [...current, one.id] : current.filter((id) => id !== one.id)))
            }
          />
        ))}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <LarButton type="submit" disabled={saving || !name.trim() || !linked.length}>
          Salvar
        </LarButton>
        <LarButton variant="ghost" onClick={onCancel}>
          Cancelar
        </LarButton>
      </div>
    </form>
  );
}
