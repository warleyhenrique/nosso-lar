import type { FormEvent, ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  agendaDays,
  birthdaysOf,
  createFields,
  dayTitle,
  deletePlan,
  draftOf,
  draftProblem,
  emptyRow,
  filterEmptyText,
  instanceOf,
  HOME_ZONE,
  mondayOf,
  monthRange,
  NEW_EVENT,
  newDraft,
  savePlan,
  SCOPE_NAMES,
  scopes,
  SHORT_MONTH,
  shiftMonth,
  splitBlocked,
  weekGrid,
  whenText,
} from './agenda-rules';
import type { AgendaItem, Birthday, EventDraft, GridRow, Operation, Scope } from './agenda-rules';
import {
  createEvent,
  createEventException,
  deleteEvent,
  deleteEventException,
  listEventExceptions,
  listEvents,
  listGroups,
  listHealthPeople,
  listPeople,
  listTags,
  listTaskCompletions,
  listReminders,
  listTasks,
  listUsers,
  updateEvent,
  updateEventException,
} from './api';
import type {
  ApiError,
  Event,
  EventException,
  Group,
  HealthPersonAccess,
  Me,
  Person,
  Reminder,
  Tag,
  Task,
  TaskCompletion,
  User,
} from './api';
import {
  ConfirmDialog,
  DescriptionList,
  EmptyState,
  FilterChips,
  LarButton,
  LarCard,
  LarCheckbox,
  LarTextArea,
  LarTextField,
  Notice,
  PageHeader,
  Segmented,
  TagChip,
} from './components';
import { Icon } from './icons';
import { errorMessage, OFFLINE } from './messages';
import { Avatar, shownName } from './people';
import { addDays, baseDate } from './recurrence';
import type { Instance } from './recurrence';
import {
  eventLead,
  eventLeadOptions,
  eventRecipients,
  leftBehind,
  ownReminder,
  warnChange,
} from './reminder-rules';
import type { Warn, WarnChange } from './reminder-rules';
import { RepeatFields } from './repeat';
import { TagsPanel } from './tags';
import { dueText, homeToday, markedText, repeatDetail, weekOccurrences } from './task-rules';
import type { WeekTask } from './task-rules';
import { cx, FOCUS, HIT } from './ui/cx';
import { personColor } from './ui/person';
import { applyWarn, useWarn, WarnFields } from './warn-fields';
import { healthEventKind, healthRecipients, visitOf } from './visit-rules';
import type { VisitTarget } from './visit-rules';

export const AGENDA_PATH = '/agenda';

const EVENT_WITHOUT_WARN = 'O evento foi salvo, mas o aviso não. Confira em Lembretes.';

type View = 'month' | 'week';
type Data = {
  events: Event[];
  exceptions: EventException[];
  tags: Tag[];
  people: Person[];
  groups: Group[];
  tasks: Task[];
  completions: TaskCompletion[];
  /** Para cada usuário, o nome de quem ele é: é quem marcou a tarefa. */
  names: Map<string, string>;
  users: User[];
  reminders: Reminder[];
  /** Quem a pessoa vê por inteiro na saúde: decide o evento de consulta ou exame (F2.2). */
  access: HealthPersonAccess[];
};
/** O que está aberto ao lado. No evento, `date` é a data original da ocorrência. */
type Chosen =
  | { kind: 'event'; eventId: string; date: string }
  | { kind: 'birthday'; personId: string; date: string }
  | { kind: 'task'; taskId: string; date: string };
/** `before` é o evento como estava ao abrir: um recarregamento não pode virar mudança de quem edita. */
type Panel = { kind: 'new'; date: string } | { kind: 'edit'; before: EventDraft } | { kind: 'tags' } | null;
/** Uma gravação à espera da escolha "Só este / Este e os próximos / Todos". */
type Question = { title: string; action: string; danger: boolean; options: Scope[]; hint: string; run: (scope: Scope) => void };

const VIEWS: { value: View; label: string }[] = [
  { value: 'month', label: 'Mês' },
  { value: 'week', label: 'Semana' },
];
const GONE = 'Esse evento foi mudado ou apagado em outro aparelho.';
const MONTHS = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const WEEK_HEAD = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];

const myZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || HOME_ZONE;

/** Aplica as gravações em ordem; `NEW_EVENT` vira o id do evento recém-criado. */
async function apply(operations: Operation[], onCreated: (id: string) => void): Promise<ApiError | null> {
  let created = '';
  for (const one of operations) {
    let problem: ApiError | null | undefined = null;
    if (one.kind === 'createEvent') {
      const result = await createEvent(one.fields);
      if (result.error) problem = result.error;
      else {
        created = result.data.id;
        onCreated(created);
      }
    } else if (one.kind === 'createException') {
      const eventId = one.fields.event_id === NEW_EVENT ? created : one.fields.event_id;
      problem = (await createEventException({ ...one.fields, event_id: eventId })).error;
    } else if (one.kind === 'updateEvent') problem = await updateEvent(one.id, one.fields);
    else if (one.kind === 'updateException') problem = await updateEventException(one.id, one.fields);
    else if (one.kind === 'deleteEvent') problem = await deleteEvent(one.id);
    else problem = await deleteEventException(one.id);
    if (problem) return problem;
  }
  return null;
}

/** Web "Agenda": mês ou semana e, ao lado, o que foi escolhido, o formulário ou as etiquetas. */
export function AgendaScreen({
  me,
  onExpired,
  onOpenTask = () => {},
  onOpenVisit = () => {},
  openEvent,
  startNew = false,
}: {
  /** Vindo do "Adicionar" do Hoje: já abre o formulário. */
  startNew?: boolean;
  /** O evento a abrir, vindo de Lembretes ou do Hoje. Sem `eventId`, só o dia. */
  openEvent?: { eventId: string; date: string };
  me?: Me;
  onExpired: () => void;
  onOpenTask?: (taskId: string) => void;
  /** Evento de consulta ou exame, para quem vê a saúde: abre o registro em Saúde. */
  onOpenVisit?: (target: VisitTarget) => void;
}) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  /** Um recado que fica até a pessoa fechar. */
  const [notice, setNotice] = useState('');
  const [view, setView] = useState<View>('month');
  const [day, setDay] = useState(() => openEvent?.date || homeToday(new Date()));
  const [personId, setPersonId] = useState('');
  const [tagId, setTagId] = useState('');
  const [chosen, setChosen] = useState<Chosen | null>(
    openEvent?.eventId && openEvent.date ? { kind: 'event', ...openEvent } : null,
  );
  const [panel, setPanel] = useState<Panel>(() => (startNew ? { kind: 'new', date: homeToday(new Date()) } : null));
  const [question, setQuestion] = useState<Question | null>(null);
  const [removing, setRemoving] = useState<Event | null>(null);
  const [saving, setSaving] = useState(false);
  const [formTags, setFormTags] = useState(false);
  const panelBox = useRef<HTMLDivElement>(null);
  /** Só a resposta do último pedido vale. */
  const wanted = useRef(0);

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
      const [events, exceptions, tags, people, groups, tasks, completions, users, reminders, access] = await Promise.all([
        listEvents(),
        listEventExceptions(),
        listTags(),
        listPeople(),
        listGroups(),
        listTasks(),
        listTaskCompletions(),
        listUsers(),
        listReminders(),
        listHealthPeople(),
      ]);
      if (wanted.current !== mine) return;
      const problem =
        events.error ??
        exceptions.error ??
        tags.error ??
        people.error ??
        groups.error ??
        tasks.error ??
        completions.error ??
        users.error ??
        reminders.error;
      if (problem) return fail(problem);
      const names = new Map(
        users.data!.flatMap((user) => {
          const found = people.data!.find((one) => one.id === user.person_id);
          return found ? [[user.id, shownName(found)] as const] : [];
        }),
      );
      setData({
        events: events.data!,
        exceptions: exceptions.data!,
        tags: tags.data!,
        people: people.data!,
        groups: groups.data!,
        tasks: tasks.data!,
        completions: completions.data!,
        names,
        users: users.data!,
        reminders: reminders.data!,
        // Sem a lista (ou com a saúde travada), o evento de saúde fica mascarado: não piora a privacidade.
        access: access.data ?? [],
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

  // Em tela estreita o painel fica embaixo: sem rolar até ele, o clique parece não fazer nada.
  useEffect(() => {
    panelBox.current?.scrollIntoView?.({ block: 'nearest' });
  }, [chosen, panel]);

  if (!data) return error ? <Notice kind="error">{error}</Notice> : null;

  const zone = myZone();
  const today = homeToday(new Date());
  const { events, exceptions, tags, people, groups, tasks, completions, names: userNames } = data;
  const [from, to] = view === 'month' ? monthRange(day) : [mondayOf(day), addDays(mondayOf(day), 6)];
  const filtered = !!(personId || tagId);
  const days = agendaDays(events, exceptions, from, to, zone, { personId, tagId }, people);
  const rows = view === 'week' ? weekGrid(data, from, zone, { personId, tagId }) : [];
  const nothing =
    view === 'week' ? rows.every(emptyRow) : days.every((one) => !one.items.length && !one.birthdays.length);
  // Sem evento gravado ainda há aniversários e, na semana, tarefas.
  const anything =
    !!events.length || people.some((one) => one.birth_date) || (view === 'week' && tasks.some((one) => one.due_date));
  const person = new Map(people.map((item) => [item.id, item]));

  const picked = chosen?.kind === 'event' ? chosen : null;
  const open = picked ? events.find((item) => item.id === picked.eventId) : undefined;
  const exception = open && exceptions.find((one) => one.event_id === open.id && one.occurrence_date === picked!.date);
  const instance = open && picked ? instanceOf(open, exceptions, picked.date) : undefined;

  /**
   * Grava, recarrega e fecha o formulário. `warning` grava o aviso, já com o id do evento; `left` é o
   * recado para quando a gravação cria outro evento.
   */
  async function run(operations: Operation[], warning?: (createdId: string) => WarnChange | null, left = '') {
    setSaving(true);
    try {
      let created = '';
      const problem = await apply(operations, (id) => (created = id));
      const change = !problem && warning?.(created);
      // O evento já foi: com o aviso recusado, o formulário fecha, senão salvar de novo o duplicaria.
      const refused = change ? await applyWarn(change) : null;
      await load();
      if (created && left) setNotice(left);
      if (refused) {
        setPanel(null);
        setChosen(null);
        fail(refused, EVENT_WITHOUT_WARN);
      } else if (!problem) {
        setPanel(null);
        // O que foi apagado ou movido para outra série deixa de estar aberto.
        if (operations.some((one) => one.kind !== 'updateEvent' && one.kind !== 'updateException')) setChosen(null);
      } else {
        const gone = problem.error === 'deleted' || problem.error === 'not_found';
        fail(problem, gone ? GONE : undefined);
      }
    } catch {
      setError(OFFLINE);
    }
    setSaving(false);
  }

  const userId = me?.user_id ?? '';
  const own = (eventId: string | undefined) => ownReminder(data.reminders, eventId, userId);

  function create(draft: EventDraft, warn: Warn) {
    void run([{ kind: 'createEvent', fields: createFields(draft) }], (id) =>
      warnChange(undefined, 'event', id, warn),
    );
  }

  function save(event: Event, date: string, before: EventDraft, after: EventDraft, warn: Warn) {
    const plan = (scope: Scope) => savePlan(event, exceptions, date, before, after, scope);
    // "Este e os próximos" cria outro evento: o aviso vai para ele, e o antigo fica.
    const warning = (created: string) =>
      created || warn.touched ? warnChange(own(event.id), 'event', created || event.id, warn, !!created) : null;
    if (!plan('all').length) {
      return warning('') ? void run([], warning) : setPanel(null);
    }
    if (!event.recurrence) return void run(plan('all'), warning);
    setQuestion({
      title: 'Mudar quais?',
      action: 'Salvar',
      danger: false,
      options: scopes(event, date, before, after),
      hint: splitBlocked(event, date) ? SHORT_MONTH : '',
      run: (scope) => {
        // Mudando a data, a ocorrência aberta deixa de existir.
        if (before.startDate !== after.startDate) setChosen(null);
        void run(plan(scope), warning, leftBehind(data!.reminders, event.id, userId, data!.users, data!.people));
      },
    });
  }

  function remove(event: Event, date: string) {
    if (!event.recurrence) return setRemoving(event);
    setQuestion({
      title: 'Apagar quais?',
      action: 'Apagar',
      danger: true,
      options: scopes(event, date),
      hint: splitBlocked(event, date) ? SHORT_MONTH : '',
      run: (scope) => void run(deletePlan(event, exceptions, date, scope)),
    });
  }

  const show = (next: Chosen) => {
    setChosen(next);
    setPanel(null);
  };
  const choose = (item: AgendaItem) => show({ kind: 'event', eventId: item.event.id, date: item.instance.date });

  const dots = (event: Event) => {
    const found = (event.participant_ids ?? []).flatMap((id) => person.get(id) ?? []);
    return (
      <span className="inline-flex items-center gap-1" aria-label={found.map(shownName).join(', ') || 'Família toda'}>
        {found.slice(0, 3).map((one) => (
          <span key={one.id} className={cx('size-2 rounded-full', personColor(one.color ?? '').dot)} aria-hidden="true" />
        ))}
        {found.length > 3 && <span className="text-label-sm">+{found.length - 3}</span>}
      </span>
    );
  };

  /** Na grade o título quebra a linha; no mês ele é cortado. */
  const entry = (item: AgendaItem, date: string, wrap = false) => (
    <button
      key={item.key}
      type="button"
      onClick={() => choose(item)}
      aria-label={`${item.instance.title}, ${dayTitle(date)}`}
      className={cx(
        'flex w-full cursor-pointer items-center gap-1.5 rounded-md bg-surface-container px-2 py-1 text-left text-body-sm text-on-surface hover:bg-surface-container-high',
        wrap && 'flex-wrap',
        FOCUS,
      )}
    >
      {dots(item.event)}
      {item.time && <span className="text-on-surface-variant">{item.time}</span>}
      <span className={cx('min-w-0', wrap ? 'w-full wrap-anywhere' : 'flex-1 truncate')}>{item.instance.title}</span>
    </button>
  );

  const birthdayEntry = (one: Birthday, wrap = false) => (
    <button
      key={one.key}
      type="button"
      onClick={() => show({ kind: 'birthday', personId: one.person.id, date: one.date })}
      aria-label={`${one.title}, ${dayTitle(one.date)}`}
      className={cx(
        'flex w-full cursor-pointer items-center gap-1.5 rounded-md bg-pastel-butter px-2 py-1 text-left text-body-sm text-on-pastel-butter',
        wrap && 'flex-wrap',
        FOCUS,
      )}
    >
      <span className={cx('size-2 rounded-full', personColor(one.person.color ?? '').dot)} aria-hidden="true" />
      <Icon name="cake" size={16} />
      <span className={cx('min-w-0', wrap ? 'w-full wrap-anywhere' : 'flex-1 truncate')}>{one.title}</span>
    </button>
  );

  /** A marca da tarefa naquele dia: quem fez ou pulou, ou vazio se está aberta. */
  const markOn = ({ task, completion }: Pick<WeekTask, 'task' | 'completion'>) => {
    const done = completion ?? (!task.recurrence && task.done_at ? task : undefined);
    return done ? markedText(userNames.get(done.done_by ?? ''), !!completion?.skipped) : '';
  };

  const taskEntry = (one: WeekTask) => {
    const mark = markOn(one);
    return (
      <button
        key={one.key}
        type="button"
        onClick={() => show({ kind: 'task', taskId: one.task.id, date: one.date })}
        aria-label={`Tarefa: ${one.task.title}, ${dayTitle(one.date)}${mark && `, ${mark}`}`}
        className={cx(
          'flex w-full cursor-pointer flex-col items-start gap-0.5 rounded-md border border-outline-variant px-2 py-1 text-left text-body-sm text-on-surface hover:bg-surface-container',
          FOCUS,
        )}
      >
        <span className="flex w-full items-start gap-1">
          <Icon name={mark && !one.completion?.skipped ? 'done' : 'tasks'} size={16} />
          <span className={cx('min-w-0 wrap-anywhere', mark && 'text-on-surface-variant line-through')}>
            {one.task.due_time ? `${one.task.due_time.slice(0, 5)} ` : ''}
            {one.task.title}
          </span>
        </span>
        {mark && <span className="text-label-sm text-on-surface-variant">{mark}</span>}
      </button>
    );
  };

  const newButton = (
    <LarButton icon="add" onClick={() => setPanel({ kind: 'new', date: day })}>
      Novo evento
    </LarButton>
  );

  const month = () => (
    <LarCard padding="none" className="overflow-x-auto">
      <div className="grid min-w-176 grid-cols-7">
        {WEEK_HEAD.map((name) => (
          <div key={name} className="px-2 py-2 text-label-md text-on-surface-variant">
            {name}
          </div>
        ))}
        {days.map(({ date, items, birthdays }) => (
          <div
            key={date}
            className={cx(
              'flex min-h-28 flex-col gap-1 border-t border-outline-variant/60 p-1',
              !date.startsWith(day.slice(0, 7)) && 'bg-surface-container-low',
            )}
          >
            <button
              type="button"
              aria-label={`Novo evento em ${dayTitle(date)}${date === today ? ' (hoje)' : ''}`}
              aria-current={date === today ? 'date' : undefined}
              onClick={() => setPanel({ kind: 'new', date })}
              className={cx(
                HIT,
                'size-9 cursor-pointer self-start rounded-full text-label-lg',
                date === today ? 'bg-primary text-on-primary' : 'text-on-surface hover:bg-surface-container',
                FOCUS,
              )}
            >
              {Number(date.slice(8))}
            </button>
            {birthdays.map((one) => birthdayEntry(one))}
            {items.map((item) => entry(item, date))}
          </div>
        ))}
      </div>
    </LarCard>
  );

  const rowIcon = (row: GridRow) =>
    row.person ? (
      <Avatar person={row.person} size={32} />
    ) : (
      <Icon name={row.key === 'none' ? 'tasks' : 'family'} size={24} />
    );

  const week = () => (
    <LarCard padding="none" className="overflow-x-auto">
      {!filtered && nothing && (
        <p className="m-0 p-4 text-body-md text-on-surface-variant">Semana livre por enquanto.</p>
      )}
      <table aria-label="Semana" className="w-full min-w-224 table-fixed border-collapse">
        <thead>
          <tr>
            <th scope="col" className="w-28">
              <span className="sr-only">Quem</span>
            </th>
            {days.map(({ date }, index) => (
              <th key={date} scope="col" className="border-l border-outline-variant/60 p-1 text-left">
                <button
                  type="button"
                  aria-label={`Novo evento em ${dayTitle(date)}${date === today ? ' (hoje)' : ''}`}
                  aria-current={date === today ? 'date' : undefined}
                  onClick={() => setPanel({ kind: 'new', date })}
                  className={cx(
                    HIT,
                    'min-h-9 cursor-pointer rounded-full px-3 py-1 text-label-lg',
                    date === today ? 'bg-primary text-on-primary' : 'text-on-surface hover:bg-surface-container',
                    FOCUS,
                  )}
                >
                  {WEEK_HEAD[index]} {Number(date.slice(8))}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-t border-outline-variant/60">
              <th scope="row" className="p-2 text-left align-top text-label-md text-on-surface">
                <span className="flex flex-col items-start gap-1 wrap-anywhere">
                  {rowIcon(row)}
                  {row.title}
                </span>
              </th>
              {row.cells.map((cell) => (
                <td key={cell.date} className="border-l border-outline-variant/60 p-1 align-top">
                  <div className="flex min-h-14 flex-col gap-1">
                    {cell.birthdays.map((one) => birthdayEntry(one, true))}
                    {cell.items.map((item) => entry(item, cell.date, true))}
                    {cell.tasks.map(taskEntry)}
                  </div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </LarCard>
  );

  const names = (ids: string[]) => ids.flatMap((id) => person.get(id) ?? []).map(shownName).join(', ');

  const birthdayDetail = (one: Birthday) => (
    <LarCard as="article" padding="lg" className="flex flex-col gap-4" aria-label={`Aniversário: ${shownName(one.person)}`}>
      <h2 className="m-0 font-display text-headline-sm wrap-anywhere text-on-surface">{one.title}</h2>
      <DescriptionList items={[{ term: 'Quando', detail: `${dayTitle(one.date)}/${one.date.slice(0, 4)}, dia todo` }]} />
      <p className="m-0 text-body-md text-on-surface-variant">
        Calculado do nascimento. Para mudar, edite {shownName(one.person)} em Família.
      </p>
    </LarCard>
  );

  const tagList = (ids: string[]) => {
    const found = ids.flatMap((id) => tags.find((tag) => tag.id === id) ?? []);
    return found.length ? (
      <span className="flex flex-wrap gap-1">
        {found.map((tag) => (
          <TagChip key={tag.id} color={tag.color}>
            {tag.name}
          </TagChip>
        ))}
      </span>
    ) : (
      'Nenhuma'
    );
  };

  /** Só leitura: para marcar ou mudar, "Abrir em Tarefas". */
  const taskDetail = (task: Task, date: string) => {
    const completion = completions.find((one) => one.task_id === task.id && one.occurrence_date === date);
    const mark = markOn({ task, completion });
    // Pelo campo da tarefa: um grupo sem ninguém não traz a lista de membros.
    const group = groups.find((one) => one.id === task.assignee_group_id);
    const owner = person.get(task.assignee_person_id ?? '');
    const who = group ? group.name : owner && shownName(owner);
    return (
      <LarCard as="article" padding="lg" className="flex flex-col gap-5" aria-label={`Tarefa: ${task.title}`}>
        <h2 className="m-0 font-display text-headline-sm wrap-anywhere text-on-surface">{task.title}</h2>
        <DescriptionList
          items={[
            { term: 'Quem faz', detail: who || 'Sem dono' },
            { term: 'Prazo', detail: dueText(date, task.due_time, new Date()) },
            ...(task.recurrence
              ? [{ term: 'Repetição', detail: repeatDetail(task.recurrence, task.due_date) }]
              : []),
            { term: 'Situação', detail: mark ? `${mark[0]!.toUpperCase()}${mark.slice(1)}` : 'Aberta' },
            { term: 'Etiquetas', detail: tagList(task.tag_ids ?? []) },
            ...(task.notes
              ? [{ term: 'Notas', detail: <span className="whitespace-pre-wrap wrap-anywhere">{task.notes}</span> }]
              : []),
          ]}
        />
        <div>
          <LarButton variant="secondary" icon="tasks" onClick={() => onOpenTask(task.id)}>
            Abrir em Tarefas
          </LarButton>
        </div>
      </LarCard>
    );
  };

  const detail = (event: Event) => {
    const shown = instance!;
    const health = healthEventKind(event, data.access);
    if (health) return healthDetail(event, shown, health);
    return (
      <LarCard as="article" padding="lg" className="flex flex-col gap-5" aria-label={`Evento: ${shown.title}`}>
        <h2 className="m-0 font-display text-headline-sm wrap-anywhere text-on-surface">{shown.title}</h2>
        <DescriptionList
          items={[
            { term: 'Quando', detail: whenText(shown, event, zone) },
            ...(event.recurrence
              ? [{ term: 'Repetição', detail: repeatDetail(event.recurrence, baseDate(event)) }]
              : []),
            { term: 'Quem', detail: names(event.participant_ids ?? []) || 'Família toda' },
            { term: 'Etiquetas', detail: tagList(event.tag_ids ?? []) },
            ...(shown.location ? [{ term: 'Local', detail: shown.location }] : []),
            ...(shown.notes
              ? [{ term: 'Notas', detail: <span className="whitespace-pre-wrap wrap-anywhere">{shown.notes}</span> }]
              : []),
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <LarButton
            variant="secondary"
            icon="edit"
            onClick={() => setPanel({ kind: 'edit', before: draftOf(event, shown) })}
          >
            Editar
          </LarButton>
          <LarButton variant="danger" onClick={() => remove(event, picked!.date)}>
            Apagar
          </LarButton>
        </div>
      </LarCard>
    );
  };

  /** Evento de consulta ou exame: só leitura. Quem vê a saúde abre o registro; o outro adulto, só o horário. */
  const healthDetail = (event: Event, shown: Instance, kind: 'full' | 'masked') => {
    const target = visitOf(event);
    const subject = person.get(event.health_person_id ?? '');
    return (
      <LarCard as="article" padding="lg" className="flex flex-col gap-5" aria-label={`Evento: ${shown.title}`}>
        <h2 className="m-0 font-display text-headline-sm wrap-anywhere text-on-surface">{shown.title}</h2>
        <DescriptionList
          items={[
            { term: 'Quando', detail: whenText(shown, event, zone) },
            ...(kind === 'full' && subject ? [{ term: 'De quem', detail: shownName(subject) }] : []),
            ...(kind === 'full' && shown.location ? [{ term: 'Local', detail: shown.location }] : []),
          ]}
        />
        {kind === 'masked' ? (
          <p className="m-0 text-body-sm text-on-surface-variant">Compromisso de saúde de outra pessoa: só o horário aparece.</p>
        ) : (
          <>
            <p className="m-0 text-body-sm text-on-surface-variant">
              Este evento vem de{' '}
              {{ exam: 'um exame', appointment: 'uma consulta', vaccination: 'uma vacina' }[event.source_kind ?? 'appointment']} e
              muda por lá.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {target && (
                <LarButton variant="secondary" onClick={() => onOpenVisit(target)}>
                  {{ exam: 'Abrir exame', appointment: 'Abrir consulta', vaccination: 'Abrir a carteira' }[target.kind]}
                </LarButton>
              )}
            </div>
            {subject && me && (
              <HealthWarn
                key={`${event.id}:${own(event.id)?.id ?? ''}:${own(event.id)?.lead_minutes ?? ''}`}
                own={own(event.id)}
                allowed={healthRecipients(subject, data.users, people, new Date())}
                people={people}
                me={me.user_id}
                saving={saving}
                onSave={(warn) => void run([], () => warnChange(own(event.id), 'event', event.id, warn))}
              />
            )}
          </>
        )}
      </LarCard>
    );
  };

  const side = () => {
    if (panel?.kind === 'tags') return <TagsPanel tags={tags} onChanged={load} onClose={() => setPanel(null)} />;
    // As etiquetas abrem embaixo do formulário, que continua como estava.
    const withTags = (form: ReactNode) => (
      <div className="flex flex-col gap-4">
        {form}
        {formTags && <TagsPanel tags={tags} onChanged={load} onClose={() => setFormTags(false)} />}
      </div>
    );
    if (panel?.kind === 'new') {
      return withTags(
        <EventForm
          key={`new:${panel.date}`}
          before={newDraft(panel.date)}
          title="Novo evento"
          users={data.users}
          me={userId}
          people={people}
          groups={groups}
          tags={tags}
          saving={saving}
          onSave={create}
          onTags={() => setFormTags(true)}
          onCancel={() => setPanel(null)}
        />,
      );
    }
    // Apagado por outro, ou com outro nascimento: não há mais o que mostrar.
    if (chosen?.kind === 'birthday') {
      const [found] = birthdaysOf(people.filter((one) => one.id === chosen.personId), chosen.date, chosen.date);
      return found ? birthdayDetail(found) : null;
    }
    if (chosen?.kind === 'task') {
      const found = tasks.find((one) => one.id === chosen.taskId);
      // Com outro prazo ou outra regra, o dia escolhido deixa de ser dela.
      const still = found && weekOccurrences(found, completions, chosen.date, chosen.date).length > 0;
      return still ? taskDetail(found, chosen.date) : null;
    }
    if (!open || !instance) return null;
    if (panel?.kind !== 'edit') return detail(open);
    const { before } = panel;
    return withTags(
      <EventForm
        key={`${open.id}:${picked!.date}:${exception?.id ?? ''}`}
        before={before}
        title="Editar evento"
        users={data.users}
        me={userId}
        own={own(open.id)}
        people={people}
        groups={groups}
        tags={tags}
        saving={saving}
        onSave={(after, warn) => save(open, picked!.date, before, after, warn)}
        onTags={() => setFormTags(true)}
        onCancel={() => setPanel(null)}
      />,
    );
  };

  const aside = side();
  const heading =
    view === 'month' ? MONTHS.format(new Date(`${day}T00:00:00Z`)) : `Semana de ${dayTitle(from).split(', ')[1]}`;
  const step = (direction: number) =>
    setDay(view === 'month' ? shiftMonth(day, direction) : addDays(day, 7 * direction));

  return (
    <>
      <PageHeader title="Agenda" description="Os eventos da família, com quem participa." actions={newButton} />
      {error && <Notice kind="error">{error}</Notice>}
      {notice && (
        <Notice
          kind="attention"
          action={
            <LarButton variant="plain" onClick={() => setNotice('')}>
              Entendi
            </LarButton>
          }
        >
          {notice}
        </Notice>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Segmented label="Vista" options={VIEWS} value={view} onChange={setView} />
        <LarButton variant="ghost" onClick={() => step(-1)}>
          Anterior
        </LarButton>
        <LarButton variant="ghost" onClick={() => setDay(today)}>
          Hoje
        </LarButton>
        <LarButton variant="ghost" onClick={() => step(1)}>
          Próximo
        </LarButton>
        <p className="m-0 text-title-md text-on-surface">{heading}</p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <FilterChips
          label="Filtrar por pessoa"
          options={people.map((item) => ({ value: item.id, label: shownName(item) }))}
          value={personId}
          onChange={(value) => setPersonId(value === personId ? '' : value)}
        />
        <FilterChips
          label="Filtrar por etiqueta"
          options={tags.map((item) => ({ value: item.id, label: item.name }))}
          value={tagId}
          onChange={(value) => setTagId(value === tagId ? '' : value)}
          trailing={
            <LarButton variant="ghost" onClick={() => setPanel({ kind: 'tags' })}>
              Etiquetas
            </LarButton>
          }
        />
      </div>
      {filtered && nothing && (
        <Notice
          kind="info"
          action={
            <LarButton
              variant="plain"
              onClick={() => {
                setPersonId('');
                setTagId('');
              }}
            >
              Tirar filtro
            </LarButton>
          }
        >
          {filterEmptyText(
            [
              ...people.filter((item) => item.id === personId).map(shownName),
              ...tags.filter((item) => item.id === tagId).map((item) => item.name),
            ],
            view === 'month' ? 'neste mês' : 'nesta semana',
          )}
        </Notice>
      )}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        <div className={aside ? 'xl:col-span-8' : 'xl:col-span-12'}>
          {anything ? (
            view === 'month' ? (
              month()
            ) : (
              week()
            )
          ) : (
            <EmptyState icon="agenda" title="Nada marcado" action={newButton}>
              Comece pelo que se repete: aulas, consultas, reuniões.
            </EmptyState>
          )}
        </div>
        {aside && (
          <div ref={panelBox} className="xl:sticky xl:top-6 xl:col-span-4">
            {aside}
          </div>
        )}
      </div>
      {question && <ScopeDialog question={question} onClose={() => setQuestion(null)} />}
      {removing && (
        <ConfirmDialog
          title={`Apagar “${removing.title}”?`}
          action="Apagar"
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            const id = removing.id;
            setRemoving(null);
            void run([{ kind: 'deleteEvent', id }]);
          }}
        >
          Ele some também nos celulares.
        </ConfirmDialog>
      )}
    </>
  );
}

/** "Só este", "Este e os próximos" ou "Todos". */
/** "Avisar antes" do evento de saúde: só entre quem vê a saúde da pessoa (ADR 0019). */
function HealthWarn({
  own,
  allowed,
  people,
  me,
  saving,
  onSave,
}: {
  own?: Reminder;
  allowed: User[];
  people: Person[];
  me: string;
  saving: boolean;
  onSave: (warn: Warn) => void;
}) {
  const usual = allowed.some((user) => user.id === me) ? [me] : allowed.map((user) => user.id);
  const warn = useWarn(own, usual, allowed);
  const lead = warn.lead === null ? null : eventLead(warn.lead, false);
  if (!allowed.some((user) => user.id === me)) return null;
  return (
    <div className="flex flex-col gap-3">
      <WarnFields
        label="Avisar antes"
        options={eventLeadOptions(false)}
        lead={lead}
        onLead={warn.setLead}
        recipients={warn.recipients}
        onRecipients={warn.setRecipients}
        users={allowed}
        people={people}
        me={me}
      />
      <LarButton
        variant="secondary"
        disabled={saving || !warn.touched}
        onClick={() => onSave({ lead, recipients: warn.recipients, touched: warn.touched })}
      >
        Salvar aviso
      </LarButton>
    </div>
  );
}

function ScopeDialog({ question, onClose }: { question: Question; onClose: () => void }) {
  const [scope, setScope] = useState<Scope>(question.options[0]!);
  return (
    <ConfirmDialog
      title={question.title}
      action={question.action}
      danger={question.danger}
      onCancel={onClose}
      onConfirm={() => {
        onClose();
        question.run(scope);
      }}
    >
      <fieldset className="m-0 flex min-w-0 flex-col border-0 p-0">
        <legend className="sr-only">Aplicar a</legend>
        {question.options.map((option) => (
          <label key={option} className="flex min-h-11 cursor-pointer items-center gap-3 text-on-surface">
            <input type="radio" name="scope" checked={scope === option} onChange={() => setScope(option)} />
            {SCOPE_NAMES[option]}
          </label>
        ))}
      </fieldset>
      {question.hint && <p className="m-0 text-body-sm text-on-surface-variant">{question.hint}</p>}
    </ConfirmDialog>
  );
}

function EventForm({
  before,
  title,
  people,
  groups,
  tags,
  saving,
  onSave,
  onTags,
  onCancel,
  users,
  me,
  own,
}: {
  users: User[];
  me: string;
  /** O aviso que este usuário já tem para o evento. */
  own?: Reminder;
  before: EventDraft;
  title: string;
  people: Person[];
  groups: Group[];
  tags: Tag[];
  saving: boolean;
  onSave: (draft: EventDraft, warn: Warn) => void;
  onTags: () => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(before);
  const [problem, setProblem] = useState('');
  const warn = useWarn(own, eventRecipients(me, draft.participantIds, users), users);
  const lead = warn.lead === null ? null : eventLead(warn.lead, draft.allDay);
  const change = (fields: Partial<EventDraft>) => {
    setDraft((old) => ({ ...old, ...fields }));
    setProblem('');
  };
  const toggle = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((one) => one !== id) : [...ids, id]);

  /** Mudar o início leva o fim junto, mantendo a duração. */
  function moveStart(fields: Partial<Pick<EventDraft, 'startDate' | 'startTime'>>) {
    const at = (date: string, time: string) => Date.parse(`${date}T${time || '00:00'}:00Z`);
    const next = { ...draft, ...fields };
    const length = at(draft.endDate, draft.endTime) - at(draft.startDate, draft.startTime);
    const end = new Date(at(next.startDate, next.startTime) + length);
    if (Number.isNaN(end.getTime())) return change(fields);
    const iso = end.toISOString();
    change({ ...fields, endDate: iso.slice(0, 10), endTime: iso.slice(11, 16) });
  }

  /** Escolher um grupo põe as pessoas dele e guarda o grupo. */
  function toggleGroup(group: Group) {
    const on = !draft.groupIds.includes(group.id);
    const members = group.member_person_ids ?? [];
    change({
      groupIds: toggle(draft.groupIds, group.id),
      participantIds: on ? [...new Set([...draft.participantIds, ...members])] : draft.participantIds,
    });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const wrong = draftProblem(draft);
    setProblem(wrong);
    if (!wrong) onSave(draft, { lead, recipients: warn.recipients, touched: warn.touched });
  }

  return (
    <LarCard padding="lg">
      <form className="flex flex-col gap-4" aria-label={title} onSubmit={submit}>
        <h2 className="m-0 font-display text-headline-sm text-on-surface">{title}</h2>
        <LarTextField
          label="Título"
          value={draft.title}
          maxLength={120}
          required
          autoFocus
          onChange={(event) => change({ title: event.target.value })}
        />
        <LarCheckbox label="Dia todo" checked={draft.allDay} onChange={() => change({ allDay: !draft.allDay })} />
        <div className="grid grid-cols-2 gap-3">
          <LarTextField
            label="Começa"
            type="date"
            required
            value={draft.startDate}
            onChange={(event) => moveStart({ startDate: event.target.value })}
          />
          {!draft.allDay && (
            <LarTextField
              label="Hora do começo"
              type="time"
              required
              value={draft.startTime}
              onChange={(event) => moveStart({ startTime: event.target.value })}
            />
          )}
          <LarTextField
            label="Termina"
            type="date"
            required
            value={draft.endDate}
            className={draft.allDay ? '' : 'col-start-1'}
            onChange={(event) => change({ endDate: event.target.value })}
          />
          {!draft.allDay && (
            <LarTextField
              label="Hora do fim"
              type="time"
              required
              value={draft.endTime}
              onChange={(event) => change({ endTime: event.target.value })}
            />
          )}
        </div>
        {!draft.allDay && myZone() !== HOME_ZONE && (
          <p className="m-0 text-body-sm text-on-surface-variant">Horários de São Paulo.</p>
        )}
        <RepeatFields value={draft.repeat} base={draft.startDate} onChange={(repeat) => change({ repeat })} />
        <fieldset className="flex flex-col gap-1">
          <legend className="text-label-lg text-on-surface">Quem participa</legend>
          <div className="flex flex-wrap gap-4">
            {people.map((person) => (
              <LarCheckbox
                key={person.id}
                label={shownName(person)}
                checked={draft.participantIds.includes(person.id)}
                onChange={() => change({ participantIds: toggle(draft.participantIds, person.id) })}
              />
            ))}
          </div>
          <p className="m-0 text-body-sm text-on-surface-variant">Ninguém marcado é a família toda.</p>
        </fieldset>
        {groups.length > 0 && (
          <fieldset className="flex flex-col gap-1">
            <legend className="text-label-lg text-on-surface">Grupos</legend>
            <div className="flex flex-wrap gap-4">
              {groups.map((group) => (
                <LarCheckbox
                  key={group.id}
                  label={group.name}
                  checked={draft.groupIds.includes(group.id)}
                  onChange={() => toggleGroup(group)}
                />
              ))}
            </div>
          </fieldset>
        )}
        <fieldset className="flex flex-col gap-1">
          <legend className="text-label-lg text-on-surface">Etiquetas</legend>
          <div className="flex flex-wrap gap-4">
            {tags.map((tag) => (
              <LarCheckbox
                key={tag.id}
                label={tag.name}
                checked={draft.tagIds.includes(tag.id)}
                onChange={() => change({ tagIds: toggle(draft.tagIds, tag.id) })}
              />
            ))}
            <LarButton variant="ghost" onClick={onTags}>
              Criar ou mudar
            </LarButton>
          </div>
        </fieldset>
        <LarTextField
          label="Local"
          value={draft.location}
          maxLength={200}
          onChange={(event) => change({ location: event.target.value })}
        />
        {me && (
          <WarnFields
            label="Avisar antes"
            options={eventLeadOptions(draft.allDay)}
            lead={lead}
            onLead={warn.setLead}
            recipients={warn.recipients}
            onRecipients={warn.setRecipients}
            users={users}
            people={people}
            me={me}
          />
        )}
        <LarTextArea
          label="Notas"
          value={draft.notes}
          maxLength={4000}
          rows={3}
          onChange={(event) => change({ notes: event.target.value })}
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
