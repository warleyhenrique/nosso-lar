import type { ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createDose,
  createTaskCompletion,
  deleteTaskCompletion,
  getServerStatus,
  listDoses,
  listExams,
  listHealthPeople,
  listMedications,
  listTags,
  listVaccinations,
  listDocuments,
  listDocumentTypes,
  listEventExceptions,
  listEvents,
  listGroups,
  listItems,
  listLists,
  listPeople,
  listReminderAcks,
  listReminders,
  listTaskCompletions,
  listTasks,
  listUsers,
  updateTask,
} from './api';
import type { ApiError, Dose, Exam, Me, Medication, Task, Vaccination } from './api';
import { HOME_ZONE } from './agenda-rules';
import { DayTile, IconTile, LarButton, LarCard, ListRow, MarkButton, Notice, PageHeader, Segmented, Snackbar } from './components';
import { errorMessage, OFFLINE } from './messages';
import { Avatar, shownName } from './people';
import type { VisitTarget } from './visit-rules';
import type { Line } from './reminder-rules';
import { wallOf } from './recurrence';
import { dueText, homeToday, markFields, overdue } from './task-rules';
import type { TaskDraft } from './task-rules';
import { dosesAt, doubleText } from './medication-rules';
import {
  adminText,
  CARD_LINES,
  greeting,
  leftToday,
  longDate,
  nothingToday,
  noticeTask,
  shortDay,
  situationText,
  todayOf,
} from './today-rules';
import type { Alert, Coming, DoseLine, HealthNotice, TodayData } from './today-rules';
import { cx, FOCUS } from './ui/cx';

/** A escolha "Só eu / Família" fica guardada no navegador. */
export const SCOPE_KEY = 'lar.today.scope';

export type AddKind = 'event' | 'task' | 'reminder' | 'item' | 'document';

const ADD_OPTIONS: [AddKind, string][] = [
  ['event', 'Evento'],
  ['task', 'Tarefa'],
  ['reminder', 'Lembrete'],
  ['item', 'Item de compras'],
  ['document', 'Documento'],
];

/** Para onde o Hoje leva. Sem argumento, abre o módulo como ele abre sozinho. */
export type TodayLinks = {
  agenda: (eventId?: string, date?: string) => void;
  tasks: (taskId?: string) => void;
  reminders: () => void;
  lists: (listId?: string) => void;
  documents: (documentId?: string) => void;
  /** A dose na carteira de vacinação, ou o remédio, em Saúde. */
  vaccine: (target: VisitTarget) => void;
  health: () => void;
  /** A tarefa nova já preenchida a partir de um aviso de saúde. */
  taskFrom: (prefill: TaskDraft) => void;
  add: (kind: AddKind, shoppingListId?: string) => void;
};

/**
 * A saúde de quem quem olha vê. É a leitura que a tela faz sozinha: não renova a trava. Com a trava
 * vencida, nada de saúde aparece.
 */
async function loadHealth() {
  const nothing = { vaccinations: [] as Vaccination[], exams: [] as Exam[], medications: [] as Medication[], doses: [] as Dose[] };
  const people = await listHealthPeople(true);
  if (people.error) return { ...nothing, problem: people.error.error === 'health_locked' ? undefined : people.error };
  const ids = (people.data ?? []).filter((one) => one.access === 'full').map((one) => one.person_id);
  const [vaccines, exams, medications] = await Promise.all([
    Promise.all(ids.map((id) => listVaccinations(id, true))),
    Promise.all(ids.map((id) => listExams(id, true))),
    Promise.all(ids.map((id) => listMedications(id, true))),
  ]);
  const found = medications.flatMap((one) => one.data ?? []);
  const doses = await Promise.all(found.map((one) => listDoses(one.id, true)));
  const errors = [...vaccines, ...exams, ...medications, ...doses].flatMap((one) => one.error ?? []);
  if (errors.some((one) => one.error === 'health_locked')) return { ...nothing, problem: undefined };
  return {
    vaccinations: vaccines.flatMap((one) => one.data ?? []),
    exams: exams.flatMap((one) => one.data ?? []),
    medications: found,
    doses: doses.flatMap((one) => one.data ?? []),
    // Quem deixou de ver a saúde de alguém recebe 404: a linha só some.
    problem: errors.find((one) => one.error !== 'not_found'),
  };
}

/** A hora, atualizada a cada virada de minuto. Só refaz as contas: buscar de novo seguraria a sessão aberta. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setTimeout(() => setNow(new Date()), 60_000 - (Date.now() % 60_000));
    return () => clearTimeout(timer);
  }, [now]);
  return now;
}

export function TodayScreen({ me, onExpired, links }: { me: Me; onExpired: () => void; links: TodayLinks }) {
  const [data, setData] = useState<TodayData | null>(null);
  const [admin, setAdmin] = useState<string[]>([]);
  const [error, setError] = useState('');
  /** Sem os itens de alguma lista, Compras não diz que não há o que comprar. */
  const [itemsMissing, setItemsMissing] = useState(false);
  const [onlyMine, setOnlyMine] = useState(() => localStorage.getItem(SCOPE_KEY) === 'mine');
  /** A tarefa recém-marcada, enquanto dá para desfazer. */
  const [marked, setMarked] = useState<{ task: Task; n: number } | null>(null);
  const marks = useRef(0);
  const [dosePause, setDosePause] = useState(false);
  /** As que estão sendo gravadas já saem do cartão. */
  const [leaving, setLeaving] = useState<string[]>([]);
  /** A última marcação: "Desfazer" espera ela chegar à casa. */
  const writing = useRef(Promise.resolve(true));
  /** Dois cliques seguidos não marcam a mesma ocorrência duas vezes. */
  const marking = useRef(new Set<string>());
  /** Só a resposta do último pedido vale. */
  const wanted = useRef(0);
  const now = useNow();
  const child = me.role === 'child';
  const isAdmin = me.role === 'admin';

  const fail = useCallback(
    (problem: ApiError) => {
      if (problem.error === 'unauthenticated' || problem.error === 'session_expired') onExpired();
      else setError(errorMessage(problem));
    },
    [onExpired],
  );

  const load = useCallback(async () => {
    const mine = ++wanted.current;
    try {
      const [users, people, groups, events, exceptions, tasks, completions, reminders, acks, documents, types, lists] =
        await Promise.all([
          listUsers(),
          listPeople(),
          listGroups(),
          listEvents(),
          listEventExceptions(),
          listTasks(),
          listTaskCompletions(),
          listReminders(),
          listReminderAcks(),
          listDocuments(),
          listDocumentTypes(),
          listLists(),
        ]);
      const problem = [users, people, groups, events, exceptions, tasks, completions, reminders, acks, documents, types, lists]
        .map((result) => result.error)
        .find(Boolean);
      if (wanted.current !== mine) return;
      if (problem) return fail(problem);
      const shopping = lists.data!.filter((list) => list.kind === 'shopping' && !list.archived);
      // A casa sem responder a uma destas faz a chamada estourar.
      let silent = false;
      const quiet = <T,>(call: Promise<T>) =>
        call.catch(() => {
          silent = true;
          return null;
        });
      const [found, status, health, tags] = await Promise.all([
        Promise.all(shopping.map((list) => quiet(listItems(list.id)))),
        isAdmin ? quiet(getServerStatus()) : null,
        child ? null : quiet(loadHealth()),
        child ? null : quiet(listTags()),
      ]);
      if (wanted.current !== mine) return;
      // O que falhar aqui não deixa o Hoje em branco: o resto aparece, com o aviso.
      // Uma lista apagada no meio da busca só sai do cartão.
      const wrong =
        found.find((result) => result?.error && result.error.error !== 'not_found')?.error ??
        status?.error ??
        health?.problem ??
        tags?.error;
      setData({
        userId: me.user_id,
        users: users.data!,
        people: people.data!,
        groups: groups.data!,
        events: events.data!,
        exceptions: exceptions.data!,
        tasks: tasks.data!,
        completions: completions.data!,
        reminders: reminders.data!,
        acks: acks.data!,
        documents: documents.data!,
        documentTypes: types.data!,
        vaccinations: health?.vaccinations ?? [],
        exams: health?.exams ?? [],
        medications: health?.medications ?? [],
        doses: health?.doses ?? [],
        tags: tags?.data ?? [],
        lists: lists.data!,
        items: new Map(shopping.map((list, index) => [list.id, found[index]?.data ?? []])),
      });
      setItemsMissing(found.some((result) => !result || (result.error && result.error.error !== 'not_found')));
      setAdmin((status?.data?.alerts ?? []).flatMap((alert) => adminText(alert) ?? []));
      setError(silent ? OFFLINE : '');
      if (wrong) fail(wrong);
    } catch {
      setError(OFFLINE);
    }
  }, [child, fail, isAdmin, me.user_id]);

  useEffect(() => {
    void load();
    // Quem sai da tela no meio da busca não faz o resto dela.
    return () => {
      wanted.current++;
    };
  }, [load]);

  // A web é só online: ao voltar para a aba, busca o que os celulares mudaram.
  useEffect(() => {
    const refresh = () => void load();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [load]);

  /** Grava, recarrega e diz se deu certo. */
  async function run(id: string, action: () => Promise<ApiError | null>): Promise<boolean> {
    if (marking.current.has(id)) return false;
    marking.current.add(id);
    try {
      const problem = await action();
      // Primeiro recarrega, que limpa o erro; depois diz o que houve.
      await load();
      if (problem) fail(problem);
      return !problem;
    } catch {
      setError(OFFLINE);
      return false;
    } finally {
      marking.current.delete(id);
    }
  }

  // A tela responde na hora; se a casa recusar, a linha volta.
  function done(task: Task) {
    if (marking.current.has(task.id)) return;
    const n = ++marks.current;
    setLeaving((ids) => [...ids, task.id]);
    setMarked({ task, n });
    writing.current = run(task.id, () =>
      task.recurrence
        ? createTaskCompletion({ task_id: task.id, occurrence_date: task.due_date!, skipped: false })
        : updateTask(task.id, markFields(true, new Date())),
    ).then((saved) => {
      setLeaving((ids) => ids.filter((id) => id !== task.id));
      if (!saved) setMarked((current) => (current?.n === n ? null : current));
      return saved;
    });
  }

  async function undo(task: Task) {
    setMarked(null);
    if (!(await writing.current)) return;
    await run(task.id, async () => {
      if (!task.recurrence) return updateTask(task.id, markFields(false, new Date()));
      const found = await listTaskCompletions();
      if (found.error) return found.error;
      const one = found.data.find((item) => item.task_id === task.id && item.occurrence_date === task.due_date);
      return one ? deleteTaskCompletion(one.id) : null;
    });
  }

  /** "Tomei" e "Não tomou": olha as doses de agora antes, para não dobrar. */
  function markDose(line: DoseLine, status: 'taken' | 'skipped') {
    // Depois de uma marca a próxima dose sobe para o mesmo lugar: um segundo clique não pode marcá-la.
    setDosePause(true);
    void run(`dose:${line.medicationId}:${line.key}`, async () => {
      const fresh = await listDoses(line.medicationId, false);
      if (fresh.error) return fresh.error;
      if (dosesAt(fresh.data, line.medicationId, line.key).some((dose) => dose.status !== 'missed')) return null;
      return createDose({ medication_id: line.medicationId, scheduled_at: line.key, status });
    }).finally(() => setTimeout(() => setDosePause(false), 1500));
  }

  const today = data && todayOf(data, now, myZone(), onlyMine && !child);
  const myPerson = data?.people.find((person) => person.id === me.person_id);

  function choose(value: 'mine' | 'family') {
    localStorage.setItem(SCOPE_KEY, value);
    setOnlyMine(value === 'mine');
  }

  const firstShopping = data?.lists
    .filter((list) => list.kind === 'shopping' && !list.archived)
    .sort((a, b) => a.position - b.position)[0]?.id;
  const add = (kind: AddKind) => links.add(kind, kind === 'item' ? firstShopping : undefined);

  const person = (id: string | undefined) => data?.people.find((one) => one.id === id);
  const assignee = (task: Task): string | undefined => {
    const one = person(task.assignee_person_id);
    return one ? shownName(one) : data?.groups.find((group) => group.id === task.assignee_group_id)?.name;
  };

  const noticeRow = (notice: HealthNotice) => (
    <ListRow
      key={notice.sourceId}
      start={<IconTile icon="health" tone="module" module="health" />}
      title={
        <RowLink onClick={() => links.vaccine({ personId: notice.personId, kind: notice.kind, id: notice.sourceId })}>
          {notice.text}
        </RowLink>
      }
      end={
        notice.taskId ? (
          <LarButton variant="ghost" aria-label={`Ver tarefa: ${notice.text}`} onClick={() => links.tasks(notice.taskId)}>
            Ver tarefa
          </LarButton>
        ) : (
          <LarButton
            variant="ghost"
            aria-label={`Criar tarefa: ${notice.text}`}
            onClick={() => links.taskFrom(noticeTask(data!, notice))}
          >
            Criar tarefa
          </LarButton>
        )
      }
    />
  );

  const doseRow = (line: DoseLine) => {
    const clock = wallOf(line.key, HOME_ZONE).time;
    const nameOf = (userId: string | undefined) => {
      const user = data?.users.find((one) => one.id === userId);
      const one = user && person(user.person_id);
      return one ? shownName(one) : 'alguém';
    };
    const said = {
      taken: line.taken[0] ? `Tomada às ${wallOf(line.taken[0].at, HOME_ZONE).time} por ${nameOf(line.taken[0].by_user_id)}` : 'Tomada',
      skipped: 'Não tomou',
      done: 'Feita',
      missed: `Dose das ${clock} esquecida`,
      open: 'Por tomar',
    }[line.state];
    const double = doubleText(line.key, line.taken, nameOf);
    return (
      <div key={`${line.medicationId}:${line.key}`}>
        <ListRow
          start={<IconTile icon={line.state === 'missed' ? 'attention' : 'health'} tone="module" module="health" />}
          title={
            <RowLink
              onClick={() => links.vaccine({ personId: line.personId, kind: 'medication', id: line.medicationId })}
            >
              {`${clock} ${line.title}`}
            </RowLink>
          }
          support={
            <span className={line.state === 'missed' ? 'text-error' : undefined}>{`${line.person} · ${said}`}</span>
          }
          end={
            line.markable && (
              <span className="flex gap-2">
                <LarButton size="sm" disabled={dosePause} aria-label={`Tomei: ${line.title} de ${line.person}`} onClick={() => markDose(line, 'taken')}>
                  Tomei
                </LarButton>
                <LarButton
                  size="sm"
                  variant="ghost"
                  disabled={dosePause}
                  aria-label={`Não tomou: ${line.title} de ${line.person}`}
                  onClick={() => markDose(line, 'skipped')}
                >
                  Não tomou
                </LarButton>
              </span>
            )
          }
        />
        {double && <Notice kind="attention">{double}</Notice>}
      </div>
    );
  };

  const alertRow = (alert: Alert) =>
    'sourceId' in alert ? (
      noticeRow(alert)
    ) : alert.kind === 'expiring' ? (
      <ListRow
        key={alert.documentId}
        start={<IconTile icon="document" tone="module" module="documents" />}
        title={<RowLink onClick={() => links.documents(alert.documentId)}>{alert.text}</RowLink>}
        end={
          <LarButton variant="ghost" aria-label={`Ver: ${alert.text}`} onClick={() => links.documents(alert.documentId)}>
            Ver
          </LarButton>
        }
      />
    ) : (
      <ListRow
        key={alert.task.id}
        start={<IconTile icon="attention" tone="neutral" />}
        title={<RowLink onClick={() => links.tasks(alert.task.id)}>{alert.task.title}</RowLink>}
        support={[`Atrasada: ${dueText(alert.task.due_date!, alert.task.due_time, now)}`, assignee(alert.task)]
          .filter(Boolean)
          .join(' · ')}
      />
    );

  function openReminder(line: Line) {
    const { origin, linked_id: item, linked_kind: kind, subject_person_id: person } = line.reminder;
    if (kind === 'vaccination') links.vaccine({ personId: person!, kind: 'vaccination', id: item! });
    else if (origin === 'event') links.agenda(item, line.date);
    else if (origin === 'task') links.tasks(item);
    else if (origin === 'expiry') links.documents(item);
    else links.reminders();
  }

  const people = (ids: string[] | undefined) => (
    <span className="flex gap-1">
      {ids?.map((id) => {
        const one = person(id);
        return (
          one && (
            <span key={id} role="img" aria-label={shownName(one)}>
              <Avatar person={one} />
            </span>
          )
        );
      })}
    </span>
  );

  /** O botão do cartão sem linhas. A criança vê só a frase. */
  const create = (kind: AddKind, label: string) => (child ? undefined : { label, onClick: () => add(kind) });

  const taskRow = (task: Task, due: string | undefined) => {
    const one = person(task.assignee_person_id);
    return (
      <ListRow
        key={task.id}
        start={<MarkButton checked={false} label={`Feita: ${task.title}`} onClick={() => done(task)} />}
        title={<RowLink onClick={() => links.tasks(task.id)}>{task.title}</RowLink>}
        support={[
          due,
          assignee(task),
          // Em "Próximas tarefas" a hora já vem junto do dia.
          !due && task.due_time?.slice(0, 5),
          overdue(task, now) && 'Atrasada',
        ]
          .filter(Boolean)
          .join(' · ')}
        end={one && <Avatar person={one} />}
      />
    );
  };

  function comingRow(line: Coming) {
    const tile = (
      <DayTile
        weekday={shortDay(line.date).slice(0, 3)}
        day={String(Number(line.date.slice(8)))}
        label={shortDay(line.date)}
      />
    );
    if (line.kind === 'birthday') {
      return (
        <ListRow
          key={line.birthday.key}
          start={tile}
          title={<RowLink onClick={() => links.agenda(undefined, line.date)}>{line.birthday.title}</RowLink>}
          support="Dia todo"
        />
      );
    }
    const { item, until } = line;
    return (
      <ListRow
        key={item.key}
        start={tile}
        title={
          <RowLink onClick={() => links.agenda(item.event.id, item.instance.date || line.date)}>
            {item.instance.title}
          </RowLink>
        }
        support={[item.time || 'Dia todo', until && `até ${shortDay(until)}`].filter(Boolean).join(' · ')}
        end={people(item.event.participant_ids)}
      />
    );
  }

  function cards() {
    if (!today || !data) return null;
    const date = homeToday(now);
    const agenda = [
      ...today.birthdays.map((party) => (
        <ListRow
          key={party.key}
          start={<IconTile icon="cake" tone="neutral" />}
          title={<RowLink onClick={() => links.agenda()}>{party.title}</RowLink>}
        />
      )),
      ...today.events.map((item) => (
        <ListRow
          key={item.key}
          title={<RowLink onClick={() => links.agenda(item.event.id, item.instance.date || date)}>{item.instance.title}</RowLink>}
          support={item.time || 'Dia todo'}
          end={people(item.event.participant_ids)}
        />
      )),
    ];
    const todayTasks = today.tasks.filter((task) => !leaving.includes(task.id));
    // Só quando hoje não tem o que fazer: é para adiantar.
    const nextTasks = todayTasks.length ? [] : today.nextTasks.filter((task) => !leaving.includes(task.id));
    // "Ver tudo" abre o módulo do primeiro que ficou de fora.
    const hidden = today.alerts[CARD_LINES];
    return (
      <div className="flex flex-col gap-6 min-[1100px]:grid min-[1100px]:grid-cols-2 min-[1100px]:items-start">
        <div className={COLUMN}>
          <TodayCard
            order="order-1"
            title="Avisos"
            lines={today.alerts.slice(0, CARD_LINES).map(alertRow)}
            all={
              hidden &&
              (() =>
                hidden.kind === 'late' ? links.tasks() : hidden.kind === 'expiring' ? links.documents() : links.health())
            }
          />
          <TodayCard
            order="order-3"
            title="Agenda de hoje"
            lines={agenda.slice(0, CARD_LINES)}
            all={() => links.agenda()}
            empty={{ text: nothingToday(now), action: create('event', 'Novo evento') }}
          />
          <TodayCard
            order="order-4"
            title="Tarefas de hoje"
            all={() => links.tasks()}
            lines={todayTasks.slice(0, CARD_LINES).map((task) => taskRow(task, undefined))}
            empty={{
              text: today.allDone ? 'Tudo feito por hoje.' : 'Nenhuma tarefa para hoje.',
              action: create('task', 'Nova tarefa'),
            }}
          />
          <TodayCard
            order="order-5"
            title="Próximas tarefas"
            all={() => links.tasks()}
            lines={nextTasks
              .slice(0, CARD_LINES)
              .map((task) => taskRow(task, dueText(task.due_date!, task.due_time, now)))}
          />
          <TodayCard
            order="order-5"
            title="Remédios de hoje"
            all={links.health}
            lines={today.doses.slice(0, CARD_LINES).map(doseRow)}
          />
        </div>
        <div className={COLUMN}>
          <TodayCard
            order="order-2"
            title="Administração"
            lines={admin.map((text) => (
              <ListRow key={text} start={<IconTile icon="server" tone="neutral" />} title={text} />
            ))}
          />
          <TodayCard
            order="order-6"
            title="Lembretes de hoje"
            all={links.reminders}
            lines={today.reminders.slice(0, CARD_LINES).map((line) => (
              <ListRow
                key={`${line.reminder.id}:${line.key}`}
                start={<IconTile icon="reminder" tone="module" module="reminders" />}
                title={<RowLink onClick={() => openReminder(line)}>{line.title}</RowLink>}
                support={wallOf(line.at, myZone()).time}
              />
            ))}
            empty={{ text: 'Nenhum lembrete para hoje.', action: create('reminder', 'Novo lembrete') }}
          />
          <TodayCard
            order="order-7"
            title="Compras"
            all={() => links.lists()}
            lines={today.shopping.slice(0, CARD_LINES).map((line) => (
              <ListRow
                key={line.listId}
                start={<IconTile icon="shopping" tone="module" module="shopping" />}
                title={<RowLink onClick={() => links.lists(line.listId)}>{line.text}</RowLink>}
              />
            ))}
            empty={itemsMissing ? undefined : { text: 'Nada para comprar.', action: create('item', 'Item de compras') }}
          />
          <TodayCard
            order="order-8"
            title="Próximos dias"
            all={() => links.agenda()}
            lines={today.coming.slice(0, CARD_LINES).map(comingRow)}
            empty={{ text: 'Semana livre por enquanto.' }}
          />
        </div>
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title={greeting(now, myPerson ? shownName(myPerson) : me.name)}
        description={longDate(now)}
        situation={today ? situationText(leftToday(today, now)) : undefined}
        actions={
          !child && (
            <>
              <Segmented
                label="O que mostrar"
                options={[
                  { value: 'mine', label: 'Só eu' },
                  { value: 'family', label: 'Família' },
                ]}
                value={onlyMine ? 'mine' : 'family'}
                onChange={choose}
              />
              <AddMenu onAdd={add} />
            </>
          )
        }
      />
      {error && <Notice kind="error">{error}</Notice>}
      {cards()}
      {marked && (
        <Snackbar
          key={marked.n}
          message={`Feita: ${marked.task.title}`}
          action="Desfazer"
          onAction={() => void undo(marked.task)}
          onClose={() => setMarked(null)}
        />
      )}
    </>
  );
}

/** Como a Agenda e Lembretes: as horas são as de quem olha. */
const myZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || HOME_ZONE;

const COLUMN = 'contents min-[1100px]:flex min-[1100px]:flex-col min-[1100px]:gap-6';

/** O título de uma linha que abre o item. */
function RowLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx('min-h-11 w-full cursor-pointer rounded-md text-left hover:text-primary', FOCUS)}
    >
      {children}
    </button>
  );
}

/** Um cartão do Hoje: o título, as linhas e o "Ver tudo". Sem linhas, mostra `empty` ou não aparece. */
function TodayCard({
  title,
  lines,
  all,
  order,
  empty,
}: {
  title: string;
  lines: ReactNode[];
  all?: () => void;
  order: string;
  empty?: { text: string; action?: { label: string; onClick: () => void } };
}) {
  if (!lines.length && !empty) return null;
  return (
    <LarCard aria-label={title} className={order}>
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h2 className="m-0 font-display text-headline-sm text-on-surface">{title}</h2>
        {all && lines.length > 0 && (
          <LarButton variant="ghost" aria-label={`Ver tudo de ${title}`} onClick={all}>
            Ver tudo
          </LarButton>
        )}
      </div>
      {lines.length ? (
        <div>{lines}</div>
      ) : (
        <div className="flex flex-col items-start gap-2">
          <p className="m-0 text-body-md text-on-surface-variant">{empty!.text}</p>
          {empty!.action && (
            <LarButton variant="ghost" icon="add" onClick={empty!.action.onClick} className="-ml-3">
              {empty!.action.label}
            </LarButton>
          )}
        </div>
      )}
    </LarCard>
  );
}

const OPTION = 'flex min-h-11 cursor-pointer items-center rounded-md px-3 text-left text-body-md text-on-surface hover:bg-surface-container';

/** "Adicionar" com o que dá para criar. Fecha ao escolher, ao sair do foco e no Esc. */
function AddMenu({ onAdd }: { onAdd: (kind: AddKind) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={box}
      className="relative"
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setOpen(false)}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        setOpen(false);
        box.current?.querySelector('button')?.focus();
      }}
    >
      <LarButton
        icon="add"
        aria-expanded={open}
        onClick={(event) => {
          // Safari não dá foco ao botão no clique, e sem foco o menu não fecharia ao sair.
          event.currentTarget.focus();
          setOpen(!open);
        }}
      >
        Adicionar
      </LarButton>
      {open && (
        <div
          className="absolute top-full right-0 z-10 mt-1 flex min-w-52 flex-col rounded-lg border border-outline-variant/60 bg-surface-bright p-1 shadow-dialog"
          // Safari: o clique na opção não pode tirar o foco antes de valer.
          onMouseDown={(event) => event.preventDefault()}
        >
          {ADD_OPTIONS.map(([kind, label]) => (
            <button key={kind} type="button" className={cx(OPTION, FOCUS)} onClick={() => onAdd(kind)}>
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
