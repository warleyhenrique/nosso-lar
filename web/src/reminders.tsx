// Web "Lembretes" (docs/modulos/lembretes.md). Sem tela no Stitch: derivada de Tarefas e Agenda.
import type { FormEvent } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { HOME_ZONE } from './agenda-rules';
import {
  createReminder,
  createDose,
  createReminderAck,
  createTaskCompletion,
  deleteReminder,
  listEventExceptions,
  listDocuments,
  listDocumentTypes,
  listEvents,
  listPeople,
  listReminderAcks,
  listReminders,
  setMedicationRecipients,
  listTaskCompletions,
  listTasks,
  listUsers,
  updateReminder,
  updateTask,
} from './api';
import type { ApiError, Me, Person, Reminder, User } from './api';
import {
  ConfirmDialog,
  EmptyState,
  FilterChips,
  IconTile,
  LarButton,
  LarCard,
  LarSelect,
  LarTextField,
  Notice,
  PageHeader,
} from './components';
import type { IconName } from './icons';
import { errorMessage, OFFLINE } from './messages';
import { Avatar, shownName } from './people';
import { wallOf } from './recurrence';
import {
  changedFields,
  createFields,
  listing,
  manualDraft,
  manualProblem,
  past,
  warnsText,
  vaccineNotice,
} from './reminder-rules';
import { warnedMedications } from './medications';
import type { VisitTarget } from './visit-rules';
import { medicationTitle, medicationRecipients } from './medication-rules';
import { documentName, peopleText } from './document-rules';
import type { Line, ManualDraft, ReminderData } from './reminder-rules';
import { RepeatFields } from './repeat';
import { warnedDoses } from './vaccines';
import { dueText, homeToday, markFields } from './task-rules';
import { cx, FOCUS } from './ui/cx';
import { Recipients } from './warn-fields';

export const REMINDERS_PATH = '/lembretes';

const TOP = 'O alarme toca no celular. Aqui você vê e marca, se esquecerem.';
const GONE = 'Esse lembrete foi apagado em outro aparelho.';

type Data = ReminderData & { people: Person[]; users: User[] };

const ORIGINS: Record<Reminder['origin'], { text: string; icon: IconName }> = {
  expiry: { text: 'validade do documento', icon: 'document' },
  manual: { text: '', icon: 'reminder' },
  event: { text: 'da agenda', icon: 'agenda' },
  task: { text: 'da tarefa', icon: 'tasks' },
  medication: { text: 'do remédio', icon: 'pill' },
};

/** O aviso de vacina é do tipo `expiry`, como o de validade, mas diz de onde vem. */
const originOf = (reminder: Reminder): { text: string; icon: IconName } =>
  reminder.linked_kind === 'vaccination' ? { text: 'carteira de vacinação', icon: 'health' } : ORIGINS[reminder.origin];

const myZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || HOME_ZONE;

function healthUsers(personId: string, data: Data): User[] {
  const guardians = data.people.find((one) => one.id === personId)?.guardian_user_ids ?? [];
  return data.users.filter((user) => user.person_id === personId || guardians.includes(user.id));
}

export function RemindersScreen({
  me,
  onExpired,
  onOpenAgenda,
  onOpenTask,
  onOpenDocument,
  onOpenVisit,
  startNew = false,
  openId = '',
}: {
  /** Vindo do "Adicionar" do Hoje: já abre o formulário. */
  startNew?: boolean;
  /** Vindo da Busca em tudo: o lembrete a abrir. */
  openId?: string;
  me: Me;
  onExpired: () => void;
  onOpenAgenda: (eventId: string, date: string) => void;
  onOpenTask: (taskId: string) => void;
  onOpenDocument?: (documentId: string) => void;
  onOpenVisit?: (target: VisitTarget) => void;
}) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [lockedHealth, setLockedHealth] = useState(false);
  const [scope, setScope] = useState('mine');
  const [old, setOld] = useState(false);
  /** O lembrete aberto e a ocorrência tocada. */
  const [chosen, setChosen] = useState<{ id: string; key: string; date?: string } | null>(null);
  const [form, setForm] = useState<Reminder | 'new' | null>(startNew ? 'new' : null);
  const wantedId = useRef(openId);
  const [removing, setRemoving] = useState<Reminder | null>(null);
  const [saving, setSaving] = useState(false);
  const panelBox = useRef<HTMLDivElement>(null);
  const wanted = useRef(0);

  // Vindo da busca: mostra todos e abre a próxima ocorrência do lembrete (ou ele pausado).
  useEffect(() => {
    const id = wantedId.current;
    if (!id || !data) return;
    wantedId.current = '';
    const all = listing(data, me.user_id, new Date(), myZone(), false);
    const next = [...all.today, ...all.tomorrow, ...all.week, ...all.later].find((one) => one.reminder.id === id);
    setScope('all');
    if (next) setChosen({ id, key: next.key });
    else if (data.reminders.some((one) => one.id === id)) setChosen({ id, key: '' });
  }, [data, me.user_id]);

  const fail = useCallback(
    (problem: ApiError, message = errorMessage(problem)) => {
      if (problem.error === 'unauthenticated' || problem.error === 'session_expired') onExpired();
      else setError(message);
    },
    [onExpired],
  );

  const load = useCallback(async () => {
    const mine = ++wanted.current;
    try {
      const [reminders, acks, events, exceptions, tasks, completions, people, users, documents, types] = await Promise.all([
        listReminders(),
        listReminderAcks(),
        listEvents(),
        listEventExceptions(),
        listTasks(),
        listTaskCompletions(),
        listPeople(),
        listUsers(),
        listDocuments(),
        listDocumentTypes(),
      ]);
      if (wanted.current !== mine) return;
      const problem =
        reminders.error ??
        acks.error ??
        events.error ??
        exceptions.error ??
        tasks.error ??
        completions.error ??
        people.error ??
        users.error ??
        documents.error ??
        types.error;
      if (problem) return fail(problem);
      // As doses são saúde: com a trava vencida, o resto dos lembretes continua.
      const warned = await warnedDoses(reminders.data!);
      if (wanted.current !== mine) return;
      if (warned.problem) return fail(warned.problem);
      const remedies = await warnedMedications(reminders.data!);
      if (wanted.current !== mine) return;
      if (remedies.problem) return fail(remedies.problem);
      setLockedHealth(warned.locked || remedies.locked);
      setData({
        vaccinations: warned.doses,
        medications: remedies.medications,
        doses: remedies.doses,
        reminders: reminders.data!,
        acks: acks.data!,
        events: events.data!,
        exceptions: exceptions.data!,
        tasks: tasks.data!,
        completions: completions.data!,
        people: people.data!,
        users: users.data!,
        documents: documents.data!,
        documentTypes: types.data!,
      });
      setError('');
    } catch {
      setError(OFFLINE);
    }
  }, [fail]);

  // A web é só online: ao voltar para a aba, busca o que os celulares mudaram.
  useEffect(() => {
    void load();
    const refresh = () => void load();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [load]);

  useEffect(() => {
    panelBox.current?.scrollIntoView?.({ block: 'nearest' });
  }, [chosen, form]);

  /** Grava, recarrega e diz se deu certo. */
  async function run(action: () => Promise<ApiError | null>): Promise<boolean> {
    setSaving(true);
    let ok = false;
    try {
      const problem = await action();
      await load();
      if (!problem) ok = true;
      else fail(problem, problem.error === 'deleted' || problem.error === 'not_found' ? GONE : undefined);
    } catch {
      setError(OFFLINE);
    }
    setSaving(false);
    return ok;
  }

  if (!data) return error ? <Notice kind="error">{error}</Notice> : null;

  const now = new Date();
  const zone = myZone();
  const userId = me.user_id;
  const onlyMine = scope === 'mine';
  const shown = listing(data, userId, now, zone, onlyMine);
  const gone = old ? past(data, userId, now, zone, onlyMine) : [];
  const selected = data.reminders.find((one) => one.id === chosen?.id);
  // A ocorrência tocada, para o "Feito" e o "Dispensar".
  const line =
    chosen &&
    [...listing(data, userId, now, zone, false).today, ...past(data, userId, now, zone, false)].find(
      (one) => one.reminder.id === chosen.id && one.key === chosen.key,
    );

  const title = (reminder: Reminder) => {
    if (reminder.title) return reminder.title;
    if (reminder.origin === 'medication') {
      const medication = data.medications?.find((one) => one.id === reminder.linked_id);
      return medication ? medicationTitle(medication) : 'Remédio';
    }
    if (reminder.linked_kind === 'vaccination') {
      const dose = data.vaccinations?.find((one) => one.id === reminder.linked_id);
      const person = data.people.find((one) => one.id === reminder.subject_person_id);
      return dose ? vaccineNotice(dose, person) : 'Vacina';
    }
    const document = data.documents?.find((one) => one.id === reminder.linked_id);
    if (document) {
      const owners = document.person_ids.flatMap((id) => data.people.find((one) => one.id === id) ?? []);
      return (
        documentName(document, data.documentTypes ?? []) +
        (owners.length ? ` de ${peopleText(owners.map(shownName))}` : '')
      );
    }
    return [...data.events, ...data.tasks].find((one) => one.id === reminder.linked_id)?.title ?? '';
  };

  const choose = (id: string, key = '', date?: string) => {
    setChosen({ id, key, date });
    setForm(null);
  };

  function mark(one: Line, action: 'done' | 'dismissed') {
    void run(async () => {
      const problem = await createReminderAck({
        reminder_id: one.reminder.id,
        occurrence_at: one.key,
        action,
      });
      if (problem || action !== 'done' || one.reminder.origin !== 'task') return problem;
      // "Feito" num lembrete de tarefa marca a tarefa.
      const task = data!.tasks.find((item) => item.id === one.reminder.linked_id);
      if (!task) return null;
      if (!task.recurrence) return task.done_at ? null : updateTask(task.id, markFields(true, new Date()));
      const marked = data!.completions.some((c) => c.task_id === task.id && c.occurrence_date === one.date);
      return marked ? null : createTaskCompletion({ task_id: task.id, occurrence_date: one.date!, skipped: false });
    }).then((ok) => ok && setChosen(null));
  }

  /** "Tomei" e "Não tomou" gravam a dose, não a marca. */
  function giveDose(one: Line, status: 'taken' | 'skipped') {
    void run(() =>
      createDose({ medication_id: one.reminder.linked_id!, scheduled_at: one.key, status }),
    ).then((ok) => ok && setChosen(null));
  }

  async function save(opened: Reminder | 'new', draft: ManualDraft) {
    const fields = opened === 'new' ? null : changedFields(manualDraft(opened), draft);
    if (fields && !Object.keys(fields).length) return setForm(null);
    let created = '';
    const ok = await run(async () => {
      if (opened !== 'new') return updateReminder(opened.id, fields!);
      const result = await createReminder(createFields(draft));
      if (result.error) return result.error;
      created = result.data.id;
      return null;
    });
    if (!ok) return;
    setForm(null);
    if (created) choose(created);
  }

  const row = (one: Line, dated: boolean) => {
    const wall = wallOf(one.at, zone);
    const when = dated ? dueText(wall.date, wall.time, now) : wall.time;
    const person = data.people.find((item) => item.id === one.reminder.subject_person_id);
    const support = [
      when,
      person && shownName(person),
      warnsText(one.reminder.recipient_user_ids, userId, data.users, data.people),
      originOf(one.reminder).text,
      one.status ?? (one.missed && 'esquecida'),
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <li key={`${one.reminder.id}|${one.key}`}>
        <button
          type="button"
          aria-current={chosen?.id === one.reminder.id && chosen.key === one.key ? 'true' : undefined}
          onClick={() => choose(one.reminder.id, one.key, one.date)}
          className={cx(
            'flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-md px-2 py-1 text-left hover:bg-surface-container aria-[current=true]:bg-surface-container',
            FOCUS,
          )}
        >
          <IconTile icon={originOf(one.reminder).icon} />
          {person && <Avatar person={person} size={32} />}
          <span className="flex min-w-0 flex-col">
            <span
              className={cx(
                'text-body-lg wrap-anywhere',
                one.status ? 'text-on-surface-variant line-through' : 'text-on-surface',
              )}
            >
              {one.title}
            </span>
            <span className="text-body-sm text-on-surface-variant">{support}</span>
          </span>
        </button>
      </li>
    );
  };

  const section = (name: string, items: Line[], dated: boolean) =>
    items.length > 0 && (
      <section aria-label={name} className="flex flex-col gap-2">
        <h2 className="m-0 font-display text-title-md text-on-surface">{name}</h2>
        <LarCard>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">{items.map((one) => row(one, dated))}</ul>
        </LarCard>
      </section>
    );

  const newButton = (
    <LarButton
      icon="add"
      onClick={() => {
        setForm('new');
        setChosen(null);
      }}
    >
      Novo lembrete
    </LarButton>
  );

  const detail = () => {
    if (!selected) return null;
    const manual = selected.origin === 'manual';
    const expiry = selected.origin === 'expiry';
    const vaccine = selected.linked_kind === 'vaccination';
    const remedy = selected.origin === 'medication';
    const patient = data.people.find((one) => one.id === selected.subject_person_id);
    const due = line && !line.status && Date.parse(line.at) <= now.getTime();
    return (
      <LarCard padding="lg">
        <div className="flex flex-col gap-4">
          <h2 className="m-0 font-display text-headline-sm text-on-surface">{title(selected)}</h2>
          {!manual && (
            <p className="m-0 text-body-md text-on-surface-variant">
              {vaccine
                ? 'O dia do aviso vem da carteira de vacinação.'
                : expiry
                ? 'O dia do aviso vem da validade do documento.'
                : `Vem ${ORIGINS[selected.origin].text}. O horário muda lá.`}
            </p>
          )}
          {due && (
            <div className="flex gap-2">
              <LarButton disabled={saving} onClick={() => (remedy ? giveDose(line, 'taken') : mark(line, 'done'))}>
                {remedy ? 'Tomei' : 'Feito'}
              </LarButton>
              <LarButton
                variant="secondary"
                disabled={saving}
                onClick={() => (remedy ? giveDose(line, 'skipped') : mark(line, 'dismissed'))}
              >
                {remedy ? 'Não tomou' : 'Dispensar'}
              </LarButton>
            </div>
          )}
          <Recipients
            // A vacina e o remédio são saúde: só dá para avisar quem os vê.
            users={
              remedy
                ? patient
                  ? medicationRecipients(patient, data.users, userId)
                  : []
                : vaccine
                  ? healthUsers(selected.subject_person_id!, data)
                  : data.users
            }
            people={data.people}
            me={userId}
            chosen={selected.recipient_user_ids}
            // Pelo menos um continua avisado.
            onChange={(ids) =>
              ids.length &&
              void run(() =>
                remedy
                  ? setMedicationRecipients(selected.linked_id!, ids)
                  : updateReminder(selected.id, { recipient_user_ids: ids }),
              )
            }
          />
          <div className="flex flex-wrap gap-2">
            {manual ? (
              <LarButton variant="secondary" onClick={() => setForm(selected)}>
                Editar
              </LarButton>
            ) : (
              <LarButton
                variant="secondary"
                onClick={() =>
                  remedy
                    ? onOpenVisit?.({ personId: selected.subject_person_id!, kind: 'medication', id: selected.linked_id! })
                    : vaccine
                    ? onOpenVisit?.({ personId: selected.subject_person_id!, kind: 'vaccination', id: selected.linked_id! })
                    : expiry
                    ? onOpenDocument?.(selected.linked_id!)
                    : selected.origin === 'task'
                      ? onOpenTask(selected.linked_id!)
                      : onOpenAgenda(selected.linked_id!, chosen?.date ?? '')
                }
              >
                {remedy ? 'Abrir o remédio' : vaccine ? 'Abrir a carteira' : expiry ? 'Abrir o documento' : selected.origin === 'task' ? 'Abrir em Tarefas' : 'Abrir na Agenda'}
              </LarButton>
            )}
            {(selected.recurrence || !manual) && !remedy && (
              <LarButton
                variant="secondary"
                disabled={saving}
                onClick={() => void run(() => updateReminder(selected.id, { active: !selected.active }))}
              >
                {selected.active ? 'Pausar' : 'Retomar'}
              </LarButton>
            )}
            {/* O de validade sai junto com o documento. */}
            {!expiry && !remedy && (
              <LarButton variant="ghost" onClick={() => setRemoving(selected)}>
                Apagar
              </LarButton>
            )}
            <LarButton variant="ghost" onClick={() => setChosen(null)}>
              Fechar
            </LarButton>
          </div>
        </div>
      </LarCard>
    );
  };

  const panel = form ? (
    <ReminderForm
      key={form === 'new' ? 'new' : form.id}
      opened={form}
      me={userId}
      data={data}
      saving={saving}
      onSave={(draft) => void save(form, draft)}
      onCancel={() => setForm(null)}
    />
  ) : (
    detail()
  );

  const empty = !shown.today.length && !shown.tomorrow.length && !shown.week.length;

  return (
    <>
      <PageHeader title="Lembretes" description={TOP} actions={newButton} />
      {lockedHealth && <Notice kind="info">Confirme sua senha em Saúde para ver os avisos de vacina e de remédio.</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex flex-wrap items-center gap-4">
        <FilterChips
          label="De quem"
          options={[
            { value: 'mine', label: 'Só os meus' },
            { value: 'all', label: 'Todos que posso ver' },
          ]}
          value={scope}
          onChange={setScope}
        />
        <FilterChips
          label="Histórico"
          multiple
          options={[{ value: 'past', label: 'Passados' }]}
          value={old ? ['past'] : []}
          onChange={() => setOld(!old)}
        />
      </div>
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        <div className={cx('flex flex-col gap-6', panel ? 'xl:col-span-7' : 'xl:col-span-12')}>
          {old ? (
            gone.length ? (
              section('Passados', gone, true)
            ) : (
              <p className="m-0 text-body-md text-on-surface-variant">Nada nos últimos 30 dias.</p>
            )
          ) : (
            <>
              {empty && (
                <LarCard>
                  <EmptyState icon="reminder" title="Nenhum lembrete nos próximos 7 dias." action={newButton}>
                    O que você criar aqui toca no celular.
                  </EmptyState>
                </LarCard>
              )}
              {section('Hoje', shown.today, false)}
              {section('Amanhã', shown.tomorrow, false)}
              {section('Próximos 7 dias', shown.week, true)}
              {section('Depois', shown.later, true)}
              {shown.paused.length > 0 && (
                <section aria-label="Pausados" className="flex flex-col gap-2">
                  <h2 className="m-0 font-display text-title-md text-on-surface">Pausados</h2>
                  <LarCard>
                    {shown.paused.map((one) => (
                      <LarButton key={one.id} variant="ghost" onClick={() => choose(one.id)}>
                        {title(one)}
                      </LarButton>
                    ))}
                  </LarCard>
                </section>
              )}
            </>
          )}
        </div>
        {panel && (
          <div ref={panelBox} className="xl:sticky xl:top-6 xl:col-span-5">
            {panel}
          </div>
        )}
      </div>
      {removing && (
        <ConfirmDialog
          title={`Apagar “${title(removing)}”?`}
          action="Apagar"
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            setRemoving(null);
            void run(() => deleteReminder(removing.id)).then((ok) => ok && setChosen(null));
          }}
        >
          Ele deixa de tocar em todos os celulares.
        </ConfirmDialog>
      )}
    </>
  );
}

/** A próxima hora cheia na casa. */
function nextHour(now: Date): { date: string; time: string } {
  const wall = wallOf(new Date(now.getTime() + 3_600_000).toISOString(), HOME_ZONE);
  return { date: wall.date, time: `${wall.time.slice(0, 2)}:00` };
}

function ReminderForm({
  opened,
  me,
  data,
  saving,
  onSave,
  onCancel,
}: {
  opened: Reminder | 'new';
  me: string;
  data: Data;
  saving: boolean;
  onSave: (draft: ManualDraft) => void;
  onCancel: () => void;
}) {
  const [before] = useState(() => (opened === 'new' ? null : manualDraft(opened)));
  const [draft, setDraft] = useState<ManualDraft>(
    () => before ?? { title: '', subjectId: '', ...nextHour(new Date()), repeat: null, recipients: [me] },
  );
  const [problem, setProblem] = useState('');
  const change = (fields: Partial<ManualDraft>) => {
    setDraft((old) => ({ ...old, ...fields }));
    setProblem('');
  };
  const heading = opened === 'new' ? 'Novo lembrete' : 'Editar lembrete';

  function submit(event: FormEvent) {
    event.preventDefault();
    const wrong = manualProblem(before, draft, new Date());
    setProblem(wrong);
    if (!wrong) onSave(draft);
  }

  return (
    <LarCard padding="lg">
      <form className="flex flex-col gap-4" aria-label={heading} onSubmit={submit}>
        <h2 className="m-0 font-display text-headline-sm text-on-surface">{heading}</h2>
        <LarTextField
          label="O que lembrar"
          value={draft.title}
          maxLength={120}
          autoFocus
          onChange={(event) => change({ title: event.target.value })}
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <LarTextField
            label="Dia"
            type="date"
            value={draft.date}
            onChange={(event) => change({ date: event.target.value })}
          />
          <LarTextField
            label="Hora"
            type="time"
            value={draft.time}
            onChange={(event) => change({ time: event.target.value })}
          />
        </div>
        <RepeatFields
          value={draft.repeat}
          base={draft.date || homeToday(new Date())}
          onChange={(repeat) => change({ repeat })}
        />
        <LarSelect label="Sobre quem" value={draft.subjectId} onChange={(event) => change({ subjectId: event.target.value })}>
          <option value="">Ninguém</option>
          {data.people.map((person) => (
            <option key={person.id} value={person.id}>
              {shownName(person)}
            </option>
          ))}
        </LarSelect>
        <Recipients
          users={data.users}
          people={data.people}
          me={me}
          chosen={draft.recipients}
          onChange={(recipients) => change({ recipients })}
        />
        {problem && <Notice kind="error">{problem}</Notice>}
        <div className="flex items-center gap-2">
          <LarButton type="submit" disabled={saving}>
            Salvar
          </LarButton>
          <LarButton variant="ghost" onClick={onCancel}>
            Cancelar
          </LarButton>
        </div>
      </form>
    </LarCard>
  );
}
