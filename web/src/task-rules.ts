// Regras de docs/modulos/tarefas.md, as mesmas do app (TaskRules.kt). A tela só desenha o que sai daqui.
import type { Group, Person, Tag, Task, TaskFields } from './api';
import { shownName } from './people';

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
function addDays(date: string, days: number): string {
  const day = utc(date);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** O dia, na casa, em que foi marcada. */
const doneDate = (task: Task): string | undefined =>
  task.done_at ? homeToday(new Date(task.done_at)) : undefined;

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

/** As marcadas há pouco primeiro. Sem `all`, só as dos últimos 7 dias. */
export function doneTasks(tasks: Task[], now: Date, all: boolean): Task[] {
  const first = addDays(homeToday(now), 1 - DONE_DAYS);
  return tasks
    .filter((task) => task.done_at && (all || doneDate(task)! >= first))
    .sort((a, b) => compare(b.done_at, a.done_at));
}

/** Nada atrasado nem para hoje, e algo foi feito hoje. */
export function allDoneToday(tasks: Task[], now: Date): boolean {
  const today = homeToday(now);
  const waiting = tasks.some((task) => !task.done_at && task.due_date && task.due_date <= today);
  return !waiting && tasks.some((task) => doneDate(task) === today);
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
export const canUnmark = (task: Task, now: Date): boolean => doneDate(task) === homeToday(now);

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
};

const EMPTY: TaskDraft = { title: '', notes: '', personId: '', groupId: '', date: '', time: '', tagIds: [] };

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
      }
    : EMPTY;

/**
 * Só o que a pessoa mudou em relação a `before`, para não passar por cima do que outro mudou em
 * outro campo. Quem faz vai sempre em par, e a hora só com a data.
 */
export function draftFields(before: TaskDraft | null, after: TaskDraft): TaskFields {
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
  if (after.date !== old.date) fields.due_date = after.date || null;
  if (time !== old.time) fields.due_time = time || null;
  if ([...after.tagIds].sort().join() !== [...old.tagIds].sort().join()) fields.tag_ids = after.tagIds;
  // Numa tarefa nova, o que está vazio não vai.
  if (before) return fields;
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
