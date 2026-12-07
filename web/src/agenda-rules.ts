// Regras de docs/modulos/agenda.md, as mesmas do app (AgendaRules.kt). A tela só desenha o que sai daqui.
import type {
  Event,
  EventCreate,
  EventException,
  EventExceptionFields,
  EventFields,
  Group,
  Person,
  Task,
  TaskCompletion,
} from './api';
import { shownName } from './people';
import {
  addDays,
  baseDate,
  birthdaysBetween,
  canonical,
  expand,
  instantOf,
  occurrences,
  sameRule,
  seriesInstance,
  splitRule,
  wallOf,
  weekdayOf,
} from './recurrence';
import type { Instance, Recurrence } from './recurrence';
import { weekOccurrences, withTag } from './task-rules';
import type { WeekTask } from './task-rules';

export const HOME_ZONE = 'America/Sao_Paulo';

/** Uma ocorrência num dia da tela, com o evento de onde veio. */
export type AgendaItem = {
  key: string;
  event: Event;
  instance: Instance;
  /** A hora de quem olha; vazio no dia todo e nos dias seguintes de um evento longo. */
  time: string;
};

export type Filter = { personId: string; tagId: string };

/** Sem participantes é da família toda, e aparece no filtro de qualquer pessoa. */
export const matches = (event: Event, { personId, tagId }: Filter): boolean =>
  (!personId || !event.participant_ids?.length || event.participant_ids.includes(personId)) &&
  (!tagId || !!event.tag_ids?.includes(tagId));

/** O aniversário de uma pessoa num dia. Calculado do nascimento: não é um evento gravado. */
export type Birthday = { key: string; person: Person; date: string; age: number; title: string };

/** Os aniversários do intervalo. Com filtro de etiqueta não há; com filtro de pessoa, só o dela. */
export function birthdaysOf(
  people: Person[],
  from: string,
  to: string,
  { personId, tagId }: Filter = { personId: '', tagId: '' },
): Birthday[] {
  if (tagId) return [];
  return people
    .filter((person) => !personId || person.id === personId)
    .flatMap((person) =>
      (person.birth_date ? birthdaysBetween(person.birth_date, from, to) : []).map(({ date, age }) => ({
        key: `birthday:${person.id}:${date}`,
        person,
        date,
        age,
        title: `Aniversário de ${shownName(person)} · ${age === 1 ? '1 ano' : `${age} anos`}`,
      })),
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, 'pt-BR'));
}

export type AgendaDay = { date: string; items: AgendaItem[]; birthdays: Birthday[] };

/** Os dias (de quem olha) em que a ocorrência acontece. */
function daysOf(instance: Instance, zone: string): [string, string] {
  if (instance.allDay) return [instance.start, instance.end];
  const last = new Date(Math.max(Date.parse(instance.end) - 1, Date.parse(instance.start))).toISOString();
  return [wallOf(instance.start, zone).date, wallOf(last, zone).date];
}

/** Os dias do intervalo, cada um com o que acontece nele: primeiro o dia todo, depois pela hora. */
export function agendaDays(
  events: Event[],
  exceptions: EventException[],
  from: string,
  to: string,
  zone: string,
  filter: Filter = { personId: '', tagId: '' },
  people: Person[] = [],
): AgendaDay[] {
  const born = birthdaysOf(people, from, to, filter);
  // Um dia de folga de cada lado: o fuso de quem olha pode empurrar a hora para outro dia.
  const found = events
    .filter((event) => matches(event, filter))
    .flatMap((event) =>
      expand(event, exceptions, addDays(from, -1), addDays(to, 1)).map((instance) => ({ event, instance })),
    );
  const days: AgendaDay[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const items = found
      .flatMap(({ event, instance }): AgendaItem[] => {
        const [first, last] = daysOf(instance, zone);
        if (date < first || date > last) return [];
        const time = instance.allDay || date !== first ? '' : wallOf(instance.start, zone).time;
        return [{ key: `${event.id}:${instance.date}`, event, instance, time }];
      })
      .sort((a, b) => a.time.localeCompare(b.time) || a.instance.title.localeCompare(b.instance.title, 'pt-BR'));
    days.push({ date, items, birthdays: born.filter((one) => one.date === date) });
  }
  return days;
}

/** Uma linha de "Próximos eventos" na tela de uma pessoa. `time` vazio é o dia todo. */
export type Upcoming = { key: string; title: string; date: string; time: string; birthday: boolean };

/**
 * Os próximos da pessoa: os eventos em que ela é participante (os da família toda, não) e o
 * aniversário dela, de agora até um ano à frente.
 */
export function upcoming(
  events: Event[],
  exceptions: EventException[],
  person: Person,
  now: Date,
  zone: string,
  limit = 3,
): Upcoming[] {
  const today = wallOf(now.toISOString(), HOME_ZONE).date;
  const last = addDays(`${Number(today.slice(0, 4)) + 1}${today.slice(4)}`, -1);
  const found = events
    .filter((event) => event.participant_ids?.includes(person.id))
    .flatMap((event) =>
      // Um dia de folga: o que começou ontem em outro fuso pode não ter terminado.
      expand(event, exceptions, addDays(today, -1), last).flatMap((instance): Upcoming[] => {
        const over = instance.allDay ? instance.end < today : Date.parse(instance.end) <= now.getTime();
        if (over) return [];
        const start = instance.allDay ? { date: instance.start, time: '' } : wallOf(instance.start, zone);
        const key = `${event.id}:${instance.date}`;
        return [{ key, title: instance.title, date: start.date, time: start.time, birthday: false }];
      }),
    );
  const born = birthdaysOf([person], today, last).map((one) => ({
    key: one.key,
    title: one.title,
    date: one.date,
    time: '',
    birthday: true,
  }));
  return [...born, ...found]
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        Number(b.birthday) - Number(a.birthday) ||
        a.time.localeCompare(b.time) ||
        a.title.localeCompare(b.title, 'pt-BR'),
    )
    .slice(0, limit);
}

/** "qua, 16/06 · 17:00". */
export const upcomingText = ({ date, time }: Upcoming): string =>
  `${WEEKDAYS[weekdayOf(date)]!.slice(0, 3)}, ${date.slice(8)}/${date.slice(5, 7)} · ${time || 'Dia todo'}`;

export type GridCell = { date: string; birthdays: Birthday[]; items: AgendaItem[]; tasks: WeekTask[] };
export type GridRow = { key: string; title: string; person?: Person; group?: Group; cells: GridCell[] };

type WeekData = {
  events: Event[];
  exceptions: EventException[];
  people: Person[];
  groups: Group[];
  tasks: Task[];
  completions: TaskCompletion[];
};

export const emptyRow = (row: GridRow): boolean =>
  row.cells.every((cell) => !cell.birthdays.length && !cell.items.length && !cell.tasks.length);

/** A grade Semana: 7 dias × quem mora aqui, quem é de fora, os grupos, "Família toda" e "Sem dono". */
export function weekGrid(data: WeekData, monday: string, zone: string, filter: Filter): GridRow[] {
  const { events, exceptions, people, groups, tasks, completions } = data;
  const sunday = addDays(monday, 6);
  const days = agendaDays(events, exceptions, monday, sunday, zone, filter, people);
  const marked = withTag(tasks, filter.tagId)
    .flatMap((task) => weekOccurrences(task, completions, monday, sunday))
    .sort(
      (a, b) =>
        (a.task.due_time ?? '99').localeCompare(b.task.due_time ?? '99') ||
        a.task.title.localeCompare(b.task.title, 'pt-BR'),
    );
  const known = new Set(people.map((person) => person.id));
  const grouped = new Set(groups.map((group) => group.id));
  const family = (item: AgendaItem) => !item.event.participant_ids?.some((id) => known.has(id));
  const row = (
    head: Omit<GridRow, 'cells'>,
    item: (one: AgendaItem) => boolean,
    task: (one: Task) => boolean,
    birthday: (one: Birthday) => boolean = () => false,
  ): GridRow => ({
    ...head,
    cells: days.map((day) => ({
      date: day.date,
      birthdays: day.birthdays.filter(birthday),
      items: day.items.filter(item),
      tasks: marked.filter((one) => one.date === day.date && task(one.task)),
    })),
  });
  const none = () => false;
  const filtered = !!(filter.personId || filter.tagId);
  const livesHere = (person: Person) => person.lives_here ?? true;

  const ofPeople = [...people]
    .sort((a, b) => Number(!livesHere(a)) - Number(!livesHere(b)) || shownName(a).localeCompare(shownName(b), 'pt-BR'))
    .filter((person) => !filter.personId || person.id === filter.personId)
    .map((person) =>
      row(
        { key: person.id, title: shownName(person), person },
        (one) => !!one.event.participant_ids?.includes(person.id),
        (one) => one.assignee_person_id === person.id,
        (one) => one.person.id === person.id,
      ),
    )
    .filter((one) => !emptyRow(one) || (!filtered && livesHere(one.person!)));
  const ofGroups = groups
    .filter((group) => !filter.personId || group.member_person_ids?.includes(filter.personId))
    .map((group) => row({ key: group.id, title: group.name, group }, none, (one) => one.assignee_group_id === group.id));
  const everyone = row({ key: 'family', title: 'Família toda' }, family, none);
  // Com filtro de pessoa, o que não é de ninguém não é dela.
  const nobody = row(
    { key: 'none', title: 'Sem dono' },
    none,
    (one) =>
      !filter.personId && !known.has(one.assignee_person_id ?? '') && !grouped.has(one.assignee_group_id ?? ''),
  );
  return [...ofPeople, ...[...ofGroups, everyone, nobody].filter((one) => !emptyRow(one))];
}

export const mondayOf = (date: string): string => addDays(date, -weekdayOf(date));

/** As semanas inteiras, de segunda a domingo, que cobrem o mês de `date`. */
export function monthRange(date: string): [string, string] {
  const first = `${date.slice(0, 7)}-01`;
  const last = addDays(addDays(first, 31).slice(0, 7) + '-01', -1);
  return [mondayOf(first), addDays(mondayOf(last), 6)];
}

export function shiftMonth(date: string, months: number): string {
  const day = new Date(`${date.slice(0, 7)}-01T00:00:00Z`);
  day.setUTCMonth(day.getUTCMonth() + months);
  return day.toISOString().slice(0, 10);
}

const shortDate = (date: string) => date.split('-').reverse().join('/');
const WEEKDAYS = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];

export const dayTitle = (date: string): string => `${WEEKDAYS[weekdayOf(date)]}, ${date.slice(8)}/${date.slice(5, 7)}`;

/** "quarta, 09/06/2027, 17:00 às 18:00". Em outro fuso, também o horário da casa. */
export function whenText(instance: Instance, event: Event, zone: string): string {
  const day = (date: string) => `${WEEKDAYS[weekdayOf(date)]}, ${shortDate(date)}`;
  if (instance.allDay) {
    const days = instance.start === instance.end ? day(instance.start) : `${day(instance.start)} a ${day(instance.end)}`;
    return `${days}, dia todo`;
  }
  const hours = (where: string) => {
    const from = wallOf(instance.start, where);
    const to = wallOf(instance.end, where);
    // Terminar à meia-noite ainda é o mesmo dia.
    const lastDay = wallOf(new Date(Date.parse(instance.end) - 1).toISOString(), where).date;
    return from.date === lastDay
      ? `${day(from.date)}, ${from.time} às ${to.time}`
      : `${day(from.date)}, ${from.time} até ${day(to.date)}, ${to.time}`;
  };
  const here = hours(zone);
  if (here === hours(event.timezone)) return here;
  const city = event.timezone.split('/').pop()!.replaceAll('_', ' ').replace('Sao Paulo', 'São Paulo');
  return `${here} (${wallOf(instance.start, event.timezone).time} em ${city})`;
}

/** A ocorrência de uma data da série, onde quer que uma exceção a tenha posto. */
export function instanceOf(event: Event, exceptions: EventException[], date: string): Instance {
  const moved = exceptions.find((one) => one.event_id === event.id && one.occurrence_date === date && !one.cancelled);
  const days = [date, moved?.start_date, moved?.starts_at && wallOf(moved.starts_at, event.timezone).date]
    .filter((one): one is string => !!one)
    .sort();
  return (
    expand(event, exceptions, addDays(days[0]!, -1), addDays(days.at(-1)!, 1)).find((one) => one.date === date) ??
    seriesInstance(event, event.recurrence ? date : baseDate(event))
  );
}

/** O que a pessoa preencheu em "Novo evento" ou ao editar. Horas no fuso do evento. */
export type EventDraft = {
  title: string;
  allDay: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  location: string;
  notes: string;
  participantIds: string[];
  groupIds: string[];
  tagIds: string[];
  repeat: Recurrence | null;
};

export const newDraft = (date: string): EventDraft => ({
  title: '',
  allDay: false,
  startDate: date,
  startTime: '09:00',
  endDate: date,
  endTime: '10:00',
  location: '',
  notes: '',
  participantIds: [],
  groupIds: [],
  tagIds: [],
  repeat: null,
});

/** O formulário aberto numa ocorrência. */
export function draftOf(event: Event, instance: Instance): EventDraft {
  const zone = event.timezone;
  const start = instance.allDay ? { date: instance.start, time: '09:00' } : wallOf(instance.start, zone);
  const end = instance.allDay ? { date: instance.end, time: '10:00' } : wallOf(instance.end, zone);
  return {
    title: instance.title,
    allDay: instance.allDay,
    startDate: start.date,
    startTime: start.time,
    endDate: end.date,
    endTime: end.time,
    location: instance.location ?? '',
    notes: instance.notes ?? '',
    participantIds: event.participant_ids ?? [],
    groupIds: event.group_ids ?? [],
    tagIds: event.tag_ids ?? [],
    repeat: event.recurrence ?? null,
  };
}

export function draftProblem(draft: EventDraft): string {
  if (!draft.title.trim()) return 'Dê um título ao evento.';
  const start = draft.allDay ? draft.startDate : `${draft.startDate}T${draft.startTime}`;
  const end = draft.allDay ? draft.endDate : `${draft.endDate}T${draft.endTime}`;
  if (draft.allDay ? end < start : end <= start) return 'O fim precisa ser depois do início.';
  if (draft.repeat && occurrences(draft.repeat, draft.startDate).next().done) return 'Essa repetição não tem nenhuma data.';
  return '';
}

type Times = Pick<EventFields, 'starts_at' | 'ends_at' | 'start_date' | 'end_date'>;

const timesOf = (draft: EventDraft, zone: string): Times =>
  draft.allDay
    ? { start_date: draft.startDate, end_date: draft.endDate }
    : {
        starts_at: instantOf(draft.startDate, draft.startTime, zone),
        ends_at: instantOf(draft.endDate, draft.endTime, zone),
      };

export function createFields(draft: EventDraft): EventCreate {
  return {
    title: draft.title.trim(),
    all_day: draft.allDay,
    ...timesOf(draft, HOME_ZONE),
    ...(draft.location.trim() && { location: draft.location.trim() }),
    ...(draft.notes.trim() && { notes: draft.notes.trim() }),
    ...(draft.participantIds.length && { participant_ids: draft.participantIds }),
    ...(draft.groupIds.length && { group_ids: draft.groupIds }),
    ...(draft.tagIds.length && { tag_ids: draft.tagIds }),
    ...(draft.repeat && { recurrence: canonical(draft.repeat) }),
  } as EventCreate;
}

const sameIds = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join();

const timeChanged = (a: EventDraft, b: EventDraft) =>
  a.allDay !== b.allDay ||
  a.startDate !== b.startDate ||
  a.endDate !== b.endDate ||
  (!b.allDay && (a.startTime !== b.startTime || a.endTime !== b.endTime));

/** Só o que a pessoa mudou, para não passar por cima do que outro mudou em outro campo. */
export function changedFields(before: EventDraft, after: EventDraft, zone: string): EventFields {
  const fields: EventFields = {};
  if (after.title.trim() !== before.title) fields.title = after.title.trim();
  if (after.location.trim() !== before.location) fields.location = after.location.trim() || null;
  if (after.notes.trim() !== before.notes) fields.notes = after.notes.trim() || null;
  if (!sameIds(after.participantIds, before.participantIds)) fields.participant_ids = after.participantIds;
  if (!sameIds(after.groupIds, before.groupIds)) fields.group_ids = after.groupIds;
  if (!sameIds(after.tagIds, before.tagIds)) fields.tag_ids = after.tagIds;
  if (!sameRule(after.repeat, before.repeat)) fields.recurrence = after.repeat && canonical(after.repeat);
  if (after.allDay !== before.allDay) fields.all_day = after.allDay;
  if (timeChanged(before, after)) Object.assign(fields, timesOf(after, zone));
  return fields;
}

export type Scope = 'this' | 'following' | 'all';

export const SCOPE_NAMES: Record<Scope, string> = {
  this: 'Só este',
  following: 'Este e os próximos',
  all: 'Todos',
};

/** As opções que servem para a mudança. `after` nulo é apagar. */
export function scopes(event: Event, date: string, before?: EventDraft, after?: EventDraft): Scope[] {
  const wholeSeries =
    before &&
    after &&
    (before.allDay !== after.allDay ||
      !sameRule(before.repeat, after.repeat) ||
      !sameIds(before.participantIds, after.participantIds) ||
      !sameIds(before.groupIds, after.groupIds) ||
      !sameIds(before.tagIds, after.tagIds));
  const split = splitRule(event.recurrence!, baseDate(event), date);
  return [
    ...(wholeSeries ? [] : (['this'] as const)),
    // Na primeira ocorrência, "este e os próximos" é o mesmo que "todos".
    ...(split && split !== 'all' ? (['following'] as const) : []),
    'all',
  ];
}

export const SHORT_MONTH = 'No fim de um mês curto não dá para escolher “Este e os próximos”.';

/** A série não se divide nesta data (a nova perderia o dia 31 ou o 29/02). */
export const splitBlocked = (event: Event, date: string): boolean =>
  splitRule(event.recurrence!, baseDate(event), date) === null;

/** "Nada de escola nesta semana." Sem artigo, que dependeria do nome. */
export const filterEmptyText = (names: string[], period: string): string => `Nada de ${names.join(' e ')} ${period}.`;

/** Uma gravação. `'new'` é o id do evento que a operação anterior criou. */
export type Operation =
  | { kind: 'createEvent'; fields: EventCreate }
  | { kind: 'updateEvent'; id: string; fields: EventFields }
  | { kind: 'deleteEvent'; id: string }
  | { kind: 'createException'; fields: EventExceptionFields }
  | { kind: 'updateException'; id: string; fields: EventExceptionFields }
  | { kind: 'deleteException'; id: string };

export const NEW_EVENT = 'new';

const CODES = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'] as const;
const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

/** Mudando o dia de uma ocorrência, o dia da semana marcado para ela muda junto. */
function movedDays(rule: Recurrence, from: string, to: string): Recurrence {
  const old = CODES[weekdayOf(from)]!;
  if (rule.freq !== 'weekly' || !rule.byweekday?.includes(old)) return rule;
  return canonical({ ...rule, byweekday: [...rule.byweekday.filter((code) => code !== old), CODES[weekdayOf(to)]!] });
}

/**
 * A série, com a base mudada o tanto que a pessoa mudou a ocorrência `date`. `base` é onde a série
 * começa: o início dela em "Todos", a própria ocorrência em "Este e os próximos".
 */
function seriesFields(event: Event, before: EventDraft, after: EventDraft, base: string, date: string): EventFields {
  const fields = changedFields(before, after, event.timezone);
  if (!timeChanged(before, after)) return fields;
  const delta = daysBetween(before.startDate, after.startDate);
  let startDate = addDays(base, delta);
  const rule = event.recurrence;
  if (rule?.freq === 'weekly' && rule.byweekday?.length && delta && sameRule(before.repeat, after.repeat)) {
    const moved = movedDays(rule, date, addDays(date, delta));
    fields.recurrence = moved;
    startDate = occurrences(moved, startDate < base ? startDate : base).next().value ?? startDate;
  }
  const endDate = addDays(startDate, daysBetween(after.startDate, after.endDate));
  return { ...fields, ...timesOf({ ...after, startDate, endDate }, event.timezone) };
}

/** A regra da série nova em "Este e os próximos", ou nulo se ela deixou de repetir. */
function nextRule(rest: Recurrence, before: EventDraft, after: EventDraft, date: string): Recurrence | null {
  if (!after.repeat) return null;
  if (sameRule(before.repeat, after.repeat)) {
    return movedDays(rest, date, addDays(date, daysBetween(before.startDate, after.startDate)));
  }
  // Quem não mexeu no número de vezes fica só com as que faltam.
  const untouched = !!after.repeat.count && after.repeat.count === before.repeat?.count;
  return canonical(untouched ? { ...after.repeat, count: rest.count } : after.repeat);
}

const defined = <T extends object>(fields: T): T =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null && value !== undefined)) as T;

/** O que gravar ao salvar uma edição. `date` é a data original da ocorrência aberta. */
export function savePlan(
  event: Event,
  exceptions: EventException[],
  date: string,
  before: EventDraft,
  after: EventDraft,
  scope: Scope,
): Operation[] {
  const mine = exceptions.filter((one) => one.event_id === event.id);
  const current = mine.find((one) => one.occurrence_date === date);
  if (!event.recurrence) {
    const fields = changedFields(before, after, event.timezone);
    return Object.keys(fields).length ? [{ kind: 'updateEvent', id: event.id, fields }] : [];
  }
  if (!Object.keys(changedFields(before, after, event.timezone)).length) return [];

  if (scope === 'this') {
    // Entra na exceção só o que a pessoa mudou; o que voltou a ser como na série é limpo.
    const series = draftOf(event, seriesInstance(event, date));
    const changes = changedFields(before, after, event.timezone);
    const fields: EventExceptionFields = { cancelled: false };
    if ('title' in changes) fields.title = after.title.trim() === series.title ? null : after.title.trim();
    if ('location' in changes) {
      fields.location = after.location.trim() === series.location ? null : after.location.trim() || null;
    }
    if ('notes' in changes) fields.notes = after.notes.trim() === series.notes ? null : after.notes.trim() || null;
    if (timeChanged(before, after)) {
      const times = timeChanged(series, after) ? timesOf(after, event.timezone) : {};
      Object.assign(
        fields,
        after.allDay
          ? { start_date: times.start_date ?? null, end_date: times.end_date ?? null }
          : { starts_at: times.starts_at ?? null, ends_at: times.ends_at ?? null },
      );
    }
    return current
      ? [{ kind: 'updateException', id: current.id, fields }]
      : [{ kind: 'createException', fields: { event_id: event.id, occurrence_date: date, ...defined(fields) } }];
  }

  const split = splitRule(event.recurrence, baseDate(event), date);
  if (scope === 'all' || split === 'all' || !split) {
    const fields = seriesFields(event, before, after, baseDate(event), date);
    return [{ kind: 'updateEvent', id: event.id, fields }];
  }

  const changes = seriesFields(event, before, after, date, date);
  const next = nextRule(split.after, before, after, date);
  let created: EventCreate;
  if (!next) {
    // Deixou de repetir: vira um evento só, como está na tela.
    created = createFields(after);
  } else {
    const here = seriesInstance(event, date);
    created = defined({
      title: event.title,
      all_day: event.all_day,
      ...(event.all_day ? { start_date: here.start, end_date: here.end } : { starts_at: here.start, ends_at: here.end }),
      timezone: event.timezone,
      location: event.location,
      notes: event.notes,
      participant_ids: event.participant_ids,
      group_ids: event.group_ids,
      tag_ids: event.tag_ids,
      ...changes,
      recurrence: next,
    }) as EventCreate;
    // Os pares de início e fim do outro tipo não vão.
    if (created.all_day) {
      delete created.starts_at;
      delete created.ends_at;
    } else {
      delete created.start_date;
      delete created.end_date;
    }
  }
  const later = mine.filter((one) => one.occurrence_date >= date);
  // Mudando a data, as datas das exceções deixam de bater; sem repetir, não há exceção.
  const keeps = !!next && before.startDate === after.startDate;
  const moved = later.flatMap((one): Operation[] => {
    if (!keeps) return [];
    const fields: Record<string, unknown> = { ...one };
    delete fields.id;
    delete fields.event_id;
    // Na própria data, o que a pessoa acabou de mudar vale mais que a exceção antiga.
    if (one.occurrence_date === date) for (const name of Object.keys(changes)) delete fields[name];
    const empty = Object.keys(fields).every((name) => name === 'occurrence_date' || fields[name] === false);
    return empty ? [] : [{ kind: 'createException', fields: { ...fields, event_id: NEW_EVENT } }];
  });
  return [
    { kind: 'createEvent', fields: created },
    ...moved,
    ...later.map((one): Operation => ({ kind: 'deleteException', id: one.id })),
    { kind: 'updateEvent', id: event.id, fields: { recurrence: split.before } },
  ];
}

export function deletePlan(event: Event, exceptions: EventException[], date: string, scope: Scope): Operation[] {
  const all: Operation[] = [{ kind: 'deleteEvent', id: event.id }];
  if (!event.recurrence || scope === 'all') return all;
  const mine = exceptions.filter((one) => one.event_id === event.id);
  if (scope === 'this') {
    const current = mine.find((one) => one.occurrence_date === date);
    return current
      ? [{ kind: 'updateException', id: current.id, fields: { cancelled: true } }]
      : [{ kind: 'createException', fields: { event_id: event.id, occurrence_date: date, cancelled: true } }];
  }
  const split = splitRule(event.recurrence, baseDate(event), date);
  if (!split || split === 'all') return all;
  return [
    ...mine
      .filter((one) => one.occurrence_date >= date)
      .map((one): Operation => ({ kind: 'deleteException', id: one.id })),
    { kind: 'updateEvent', id: event.id, fields: { recurrence: split.before } },
  ];
}
