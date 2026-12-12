// Regras de docs/modulos/tarefas.md, as mesmas do app (TaskRules.kt). A tela só desenha o que sai daqui.
import type { Group, Person, Tag, Task, TaskCompletion, TaskFields } from './api';
import { shownName } from './people';
import { addDays, canonical, jumpDate, occurrences, openOccurrence, sameRule, WEEKDAY_CODES, weekdayOf } from './recurrence';
import type { Recurrence } from './recurrence';

/** "Hoje" é o dia na casa, e não o do fuso do computador. */
const HOME_ZONE = 'America/Sao_Paulo';
/** Por quantos dias a feita fica em "Feitas" antes de só aparecer no filtro. */
const DONE_DAYS = 7;
const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

const HOME = new Intl.DateTimeFormat('en-CA', {
  timeZone: HOME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
const PORTUGUESE = new Intl.Collator('pt-BR');

export type Grouping = 'person' | 'tag' | 'date';

/** A data (`AAAA-MM-DD`) e a hora (`HH:MM:SS`) na casa. */
function homeNow(now: Date): { date: string; time: string } {
  const part = Object.fromEntries(HOME.formatToParts(now).map((entry) => [entry.type, entry.value]));
  return { date: `${part.year}-${part.month}-${part.day}`, time: `${part.hour}:${part.minute}:${part.second}` };
}

export const homeToday = (now: Date): string => homeNow(now).date;

// A data é texto `AAAA-MM-DD`; a conta de dias é feita em UTC, sem fuso nem horário de verão.
const utc = (date: string) => new Date(`${date}T00:00:00Z`);

/** Quem marcou e quando: a tarefa sem repetição, ou a conclusão de uma ocorrência. */
type Mark = { done_at?: string };

/** O dia, na casa, em que foi marcada. */
const doneDate = (mark: Mark): string | undefined =>
  mark.done_at ? homeToday(new Date(mark.done_at)) : undefined;

/** Não feita, com a data antes de hoje, ou hoje com a hora já passada. */
export function overdue(task: Task, now: Date): boolean {
  if (!task.due_date || task.done_at) return false;
  const here = homeNow(now);
  if (task.due_date !== here.date) return task.due_date < here.date;
  // "12:00" ainda não passou às 12:00:00.
  return !!task.due_time && `${task.due_time.slice(0, 5)}:00` < here.time;
}

/** Sem valor vai por último. */
const compare = (a: string | undefined, b: string | undefined) =>
  a === b ? 0 : a === undefined ? 1 : b === undefined ? -1 : a < b ? -1 : 1;

/** Pelo prazo (sem data por último), depois pelo título. A mesma ordem do servidor. */
export const orderTasks = (tasks: Task[]): Task[] =>
  [...tasks].sort(
    (a, b) =>
      compare(a.due_date, b.due_date) ||
      compare(a.due_time, b.due_time) ||
      PORTUGUESE.compare(a.title.toLowerCase(), b.title.toLowerCase()) ||
      compare(a.id, b.id),
  );

/**
 * As tarefas como a lista as mostra: a que repete leva no prazo a ocorrência aberta e, sem nenhuma,
 * fica de fora.
 */
export function currentTasks(tasks: Task[], completions: TaskCompletion[]): Task[] {
  return tasks.flatMap((task) => {
    if (!task.recurrence || !task.due_date) return [task];
    const marked = completions.filter((one) => one.task_id === task.id).map((one) => one.occurrence_date);
    const open = openOccurrence(task.recurrence, task.due_date, new Set(marked));
    if (!open) return [];
    const rest = { ...task, done_at: undefined, done_by: undefined };
    return [{ ...rest, due_date: open }];
  });
}

/** Uma linha de "Feitas": a tarefa feita, ou uma conclusão da que repete. */
export type DoneEntry = { task: Task; completion?: TaskCompletion };

export const markOf = (entry: DoneEntry) => entry.completion ?? entry.task;

/** As marcadas há pouco primeiro. Sem `all`, só as dos últimos 7 dias. */
export function doneEntries(
  tasks: Task[],
  completions: TaskCompletion[],
  now: Date,
  all: boolean,
): DoneEntry[] {
  const first = addDays(homeToday(now), 1 - DONE_DAYS);
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const once: DoneEntry[] = tasks.filter((task) => !task.recurrence && task.done_at).map((task) => ({ task }));
  const repeated = completions.flatMap((completion): DoneEntry[] => {
    const task = byId.get(completion.task_id);
    return task ? [{ task, completion }] : [];
  });
  return [...once, ...repeated]
    .filter((entry) => all || (doneDate(markOf(entry)) ?? first) >= first)
    .sort((a, b) => compare(markOf(b).done_at, markOf(a).done_at));
}

/** A última ocorrência marcada ou pulada. */
export const lastCompletion = (completions: TaskCompletion[], taskId: string): TaskCompletion | undefined =>
  completions
    .filter((one) => one.task_id === taskId)
    .sort((a, b) => compare(b.done_at, a.done_at))[0];

/** Nada atrasado nem para hoje, e algo foi feito hoje. `tasks` vem de `currentTasks`. */
export function allDoneToday(tasks: Task[], now: Date, completions: TaskCompletion[] = []): boolean {
  const today = homeToday(now);
  const waiting = tasks.some((task) => !task.done_at && task.due_date && task.due_date <= today);
  const done: Mark[] = [...tasks, ...completions.filter((one) => !one.skipped)];
  return !waiting && done.some((mark) => doneDate(mark) === today);
}

/** Uma tarefa num dia da grade Semana. `completion` é a da ocorrência da que repete. */
export type WeekTask = { key: string; task: Task; date: string; completion?: TaskCompletion };

/**
 * A tarefa nos dias do intervalo: a sem repetição no prazo, a que repete em cada ocorrência, feita,
 * pulada ou aberta (a lista, ao contrário, só mostra a ocorrência aberta).
 */
export function weekOccurrences(task: Task, completions: TaskCompletion[], from: string, to: string): WeekTask[] {
  if (!task.due_date) return [];
  const entry = (date: string, completion?: TaskCompletion) => ({
    key: `${task.id}:${date}`,
    task,
    date,
    completion,
  });
  if (!task.recurrence) return task.due_date >= from && task.due_date <= to ? [entry(task.due_date)] : [];
  const found: WeekTask[] = [];
  for (const date of occurrences(task.recurrence, task.due_date)) {
    if (date > to) break;
    if (date < from) continue;
    found.push(entry(date, completions.find((one) => one.task_id === task.id && one.occurrence_date === date)));
  }
  return found;
}

export const withTag = (tasks: Task[], tagId: string): Task[] =>
  tagId ? tasks.filter((task) => task.tag_ids?.includes(tagId)) : tasks;

/** Um bloco da tela. `person` e `group` só no agrupamento por pessoa. */
export type TaskSection = { key: string; title: string; tasks: Task[]; person?: Person; group?: Group };

const section = (key: string, title: string, tasks: Task[]): TaskSection[] =>
  tasks.length ? [{ key, title, tasks }] : [];

const livesHere = (person: Person) => person.lives_here ?? true;

function byPerson(open: Task[], people: Person[], groups: Group[], everyone: boolean): TaskSection[] {
  // Quem mora aqui primeiro, depois quem é de fora.
  const ordered = [...people].sort(
    (a, b) =>
      Number(!livesHere(a)) - Number(!livesHere(b)) ||
      PORTUGUESE.compare(shownName(a), shownName(b)) ||
      compare(a.id, b.id),
  );
  const ofPeople = ordered.flatMap((person): TaskSection[] => {
    const tasks = open.filter((task) => task.assignee_person_id === person.id);
    if (!tasks.length && !(everyone && livesHere(person))) return [];
    return [{ key: person.id, title: shownName(person), tasks, person }];
  });
  const ofGroups = groups.flatMap((group): TaskSection[] => {
    const tasks = open.filter((task) => task.assignee_group_id === group.id);
    return tasks.length ? [{ key: group.id, title: group.name, tasks, group }] : [];
  });
  const taken = new Set([...ofPeople, ...ofGroups].flatMap((block) => block.tasks));
  const nobody = open.filter((task) => !taken.has(task));
  return [...ofPeople, ...ofGroups, ...section('none', 'Sem dono', nobody)];
}

function byTag(open: Task[], tags: Tag[]): TaskSection[] {
  // Com duas etiquetas, a tarefa aparece nas duas.
  const tagged = tags.flatMap((tag) => section(tag.id, tag.name, withTag(open, tag.id)));
  const known = new Set(tags.map((tag) => tag.id));
  const bare = open.filter((task) => !task.tag_ids?.some((id) => known.has(id)));
  return [...tagged, ...section('none', 'Sem etiqueta', bare)];
}

function byDate(open: Task[], now: Date): TaskSection[] {
  const today = homeToday(now);
  const tomorrow = addDays(today, 1);
  // A semana vai até domingo.
  const sunday = addDays(today, (7 - utc(today).getUTCDay()) % 7);
  const names = ['Atrasadas', 'Hoje', 'Amanhã', 'Esta semana', 'Depois', 'Sem data'];
  const bucket = (task: Task) => {
    const date = task.due_date;
    if (!date) return 5;
    if (overdue(task, now)) return 0;
    if (date === today) return 1;
    if (date === tomorrow) return 2;
    return date <= sunday ? 3 : 4;
  };
  return names.flatMap((name, index) =>
    section(`date-${index}`, name, open.filter((task) => bucket(task) === index)),
  );
}

/**
 * Os blocos das tarefas abertas. Pessoa ou grupo desconhecido conta como "Sem dono", e etiqueta
 * desconhecida é ignorada. Com `everyone`, quem mora aqui aparece mesmo sem tarefa.
 */
export function sections(
  grouping: Grouping,
  open: Task[],
  { people, groups, tags }: { people: Person[]; groups: Group[]; tags: Tag[] },
  now: Date,
  everyone: boolean,
): TaskSection[] {
  const ordered = orderTasks(open);
  if (grouping === 'person') return byPerson(ordered, people, groups, everyone);
  return grouping === 'tag' ? byTag(ordered, tags) : byDate(ordered, now);
}

/** Desmarcar, só no mesmo dia (a casa confere). */
export const canUnmark = (mark: Mark, now: Date): boolean => doneDate(mark) === homeToday(now);

/** Só a hora vai: quem marcou, a casa grava. */
export const markFields = (done: boolean, now: Date): TaskFields => ({ done_at: done ? now.toISOString() : null });

/** O que a pessoa preencheu em "Nova tarefa" ou ao editar. Vazio é sem valor. */
export type TaskDraft = {
  title: string;
  notes: string;
  /** Um dos dois, ou nenhum. */
  personId: string;
  groupId: string;
  date: string;
  time: string;
  tagIds: string[];
  /** Só vale com data. */
  repeat: Recurrence | null;
  /** O aviso de saúde de onde a tarefa nasce; só vai na criação. */
  source?: { kind: 'vaccination' | 'exam'; id: string };
};

const EMPTY: TaskDraft = {
  title: '',
  notes: '',
  personId: '',
  groupId: '',
  date: '',
  time: '',
  tagIds: [],
  repeat: null,
};

export const draftOf = (task?: Task): TaskDraft =>
  task
    ? {
        title: task.title,
        notes: task.notes ?? '',
        personId: task.assignee_person_id ?? '',
        groupId: task.assignee_group_id ?? '',
        date: task.due_date ?? '',
        time: task.due_time?.slice(0, 5) ?? '',
        tagIds: task.tag_ids ?? [],
        repeat: task.recurrence ?? null,
      }
    : EMPTY;

/**
 * Só o que a pessoa mudou em relação a `before`, para não passar por cima do que outro mudou em
 * outro campo. Quem faz vai sempre em par, e a hora só com a data.
 */
export function draftFields(before: TaskDraft | null, after: TaskDraft, today = homeToday(new Date())): TaskFields {
  const old = before ?? EMPTY;
  const fields: TaskFields = {};
  const title = after.title.trim();
  const notes = after.notes.trim();
  if (title !== old.title) fields.title = title;
  if (notes !== old.notes) fields.notes = notes || null;
  if (after.personId !== old.personId || after.groupId !== old.groupId) {
    fields.assignee_person_id = after.personId || null;
    fields.assignee_group_id = after.groupId || null;
  }
  const time = after.date ? after.time : '';
  const repeat = after.date ? after.repeat : null;
  const changed = !sameRule(repeat, old.repeat);
  let date = after.date;
  let sendDate = date !== old.date;
  // Mudar, pôr ou tirar a repetição sem mexer no prazo: vai o prazo que a tela mostra, e com
  // repetição ele salta para hoje ou depois. O mostrado pode não ser o guardado.
  if (before && changed && date && date === old.date) {
    if (repeat) date = jumpDate(repeat, date, today) ?? date;
    sendDate = true;
  }
  if (sendDate) fields.due_date = date || null;
  if (changed) fields.recurrence = repeat && canonical(repeat);
  if (time !== old.time) fields.due_time = time || null;
  if ([...after.tagIds].sort().join() !== [...old.tagIds].sort().join()) fields.tag_ids = after.tagIds;
  // Numa tarefa nova, o que está vazio não vai.
  if (before) return fields;
  if (after.source) {
    fields.source_kind = after.source.kind;
    fields.source_id = after.source.id;
  }
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null)) as TaskFields;
}

/** "hoje", "amanhã", "ontem" ou "qui, 17/06"; com hora, " às 18:00". */
export function dueText(date: string, time: string | undefined, now: Date): string {
  const today = homeToday(now);
  const [year, month, day] = date.split('-');
  const text =
    date === today
      ? 'hoje'
      : date === addDays(today, 1)
        ? 'amanhã'
        : date === addDays(today, -1)
          ? 'ontem'
          : `${WEEKDAYS[utc(date).getUTCDay()]}, ${day}/${month}${today.startsWith(year!) ? '' : `/${year}`}`;
  return time ? `${text} às ${time.slice(0, 5)}` : text;
}

export const openSummary = (open: number): string =>
  open === 0 ? 'Nenhuma aberta' : open === 1 ? '1 aberta' : `${open} abertas`;

/** Sem artigo: o cadastro não diz o gênero. */
export const nothingWith = (name: string): string => `Nada com ${name}.`;

export const doneByText = (name: string | undefined): string => (name ? `feito por ${name}` : 'feita');

/** Por que a regra não pode ser salva, ou vazio. */
export function repeatProblem(before: TaskDraft | null, after: TaskDraft, today: string): string {
  const { repeat, date } = after;
  if (!repeat || !date) return '';
  if (occurrences(repeat, date).next().done) return 'Essa repetição não tem nenhuma data.';
  // Mudando a regra sem mexer no prazo, ele salta para hoje ou depois.
  const jumps = before && !sameRule(repeat, before.repeat) && date === before.date;
  if (jumps && !jumpDate(repeat, date, today)) return 'Essa repetição não tem nenhuma data de hoje em diante.';
  return '';
}

export const markedText = (name: string | undefined, skipped: boolean): string =>
  !skipped ? doneByText(name) : name ? `pulada por ${name}` : 'pulada';

/** De segunda a domingo, como em `WEEKDAY_CODES`. */
export const WEEKDAY_NAMES = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];

/** "seg, qua e sex". */
function dayList(days: number[]): string {
  const names = days.map((day) => WEEKDAY_NAMES[day]!);
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`;
}

const chosenDays = (rule: Recurrence): number[] =>
  WEEKDAY_CODES.flatMap((code, index) => (rule.byweekday?.includes(code) ? [index] : []));

/** O texto curto, na linha da tarefa. */
export function repeatText(rule: Recurrence): string {
  const units = { daily: 'dias', weekly: 'semanas', monthly: 'meses', yearly: 'anos' };
  if (rule.interval > 1) return `A cada ${rule.interval} ${units[rule.freq]}`;
  if (rule.freq === 'daily') return 'Todo dia';
  if (rule.freq === 'monthly') return 'Todo mês';
  if (rule.freq === 'yearly') return 'Todo ano';
  const days = chosenDays(rule);
  if (days.join() === '0,1,2,3,4') return 'Seg a sex';
  if (days.length < 2) return 'Toda semana';
  const list = dayList(days);
  return `${list[0]!.toUpperCase()}${list.slice(1)}`;
}

/** No detalhe vão também os dias da semana e o fim. `base` diz o dia quando a regra não diz. */
export function repeatDetail(rule: Recurrence, base: string | undefined): string {
  const chosen = chosenDays(rule);
  const days = chosen.length ? chosen : base ? [weekdayOf(base)] : [];
  // "Seg a sex" e a lista de dias já os dizem.
  const named = rule.freq === 'weekly' && (rule.interval > 1 || days.length === 1);
  const text = named ? `${repeatText(rule)}: ${dayList(days)}` : repeatText(rule);
  if (rule.until) return `${text}, até ${rule.until.split('-').reverse().join('/')}`;
  if (rule.count) return `${text}, ${rule.count === 1 ? '1 vez' : `${rule.count} vezes`}`;
  return text;
}
