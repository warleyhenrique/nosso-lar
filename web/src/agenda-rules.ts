// Regras de docs/modulos/agenda.md, as mesmas do app (AgendaRules.kt). A tela só desenha o que sai daqui.
import type { Event, EventCreate, EventException, EventExceptionFields, EventFields } from './api';
import { addDays, baseDate, canonical, expand, instantOf, sameRule, seriesInstance, splitRule, wallOf, weekdayOf } from './recurrence';
import type { Instance, Recurrence } from './recurrence';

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
): { date: string; items: AgendaItem[] }[] {
  // Um dia de folga de cada lado: o fuso de quem olha pode empurrar a hora para outro dia.
  const found = events
    .filter((event) => matches(event, filter))
    .flatMap((event) =>
      expand(event, exceptions, addDays(from, -1), addDays(to, 1)).map((instance) => ({ event, instance })),
    );
  const days: { date: string; items: AgendaItem[] }[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const items = found
      .flatMap(({ event, instance }): AgendaItem[] => {
        const [first, last] = daysOf(instance, zone);
        if (date < first || date > last) return [];
        const time = instance.allDay || date !== first ? '' : wallOf(instance.start, zone).time;
        return [{ key: `${event.id}:${instance.date}`, event, instance, time }];
      })
      .sort((a, b) => a.time.localeCompare(b.time) || a.instance.title.localeCompare(b.instance.title, 'pt-BR'));
    days.push({ date, items });
  }
  return days;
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
  if (draft.repeat?.until && draft.repeat.until < draft.startDate) return 'Essa repetição não tem nenhuma data.';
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

/** A série inteira, com a base mudada o tanto que a pessoa mudou nesta ocorrência. */
function seriesFields(event: Event, before: EventDraft, after: EventDraft, base: string): EventFields {
  const fields = changedFields(before, after, event.timezone);
  if (!timeChanged(before, after)) return fields;
  const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;
  const startDate = addDays(base, days(before.startDate, after.startDate));
  const endDate = addDays(startDate, days(after.startDate, after.endDate));
  return { ...fields, ...timesOf({ ...after, startDate, endDate }, event.timezone) };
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
    // Só o que difere da série fica na exceção; o resto continua acompanhando a série.
    const series = draftOf(event, seriesInstance(event, date));
    const times = timeChanged(series, after) ? timesOf(after, event.timezone) : {};
    const fields: EventExceptionFields = {
      cancelled: false,
      title: after.title.trim() === series.title ? null : after.title.trim(),
      location: after.location.trim() === series.location ? null : after.location.trim() || null,
      notes: after.notes.trim() === series.notes ? null : after.notes.trim() || null,
      ...(after.allDay
        ? { start_date: times.start_date ?? null, end_date: times.end_date ?? null }
        : { starts_at: times.starts_at ?? null, ends_at: times.ends_at ?? null }),
    };
    return current
      ? [{ kind: 'updateException', id: current.id, fields }]
      : [{ kind: 'createException', fields: { event_id: event.id, occurrence_date: date, ...defined(fields) } }];
  }

  const split = splitRule(event.recurrence, baseDate(event), date);
  if (scope === 'all' || split === 'all' || !split) {
    return [{ kind: 'updateEvent', id: event.id, fields: seriesFields(event, before, after, baseDate(event)) }];
  }

  const changes = seriesFields(event, before, after, date);
  const here = seriesInstance(event, date);
  const created = defined({
    title: event.title,
    all_day: event.all_day,
    ...(event.all_day
      ? { start_date: here.start, end_date: here.end }
      : { starts_at: here.start, ends_at: here.end }),
    timezone: event.timezone,
    location: event.location,
    notes: event.notes,
    participant_ids: event.participant_ids,
    group_ids: event.group_ids,
    tag_ids: event.tag_ids,
    recurrence: split.after,
    ...changes,
  }) as EventCreate;
  // Os pares de início e fim do outro tipo não vão.
  if (created.all_day) {
    delete created.starts_at;
    delete created.ends_at;
  } else {
    delete created.start_date;
    delete created.end_date;
  }
  const later = mine.filter((one) => one.occurrence_date >= date);
  // Mudando a data, as datas das exceções deixam de bater.
  const keeps = before.startDate === after.startDate;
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
