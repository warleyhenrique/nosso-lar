// A regra de repetição de docs/03-modelo-de-dados.md, a mesma do app (Recurrence.kt). Contas só com
// datas `AAAA-MM-DD`, em UTC. Os casos que testam os dois: contract/fixtures/recurrence.json.
import type { Event, EventException, Recurrence } from './api';

export type { Recurrence };
export type Freq = Recurrence['freq'];
export type Weekday = NonNullable<Recurrence['byweekday']>[number];

/** Os dias da semana como o contrato os escreve, de segunda a domingo. */
export const WEEKDAY_CODES: Weekday[] = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'];
/** Nenhuma conta passa daqui, para uma regra estranha não rodar sem fim. */
const LAST_YEAR = 3000;

const utc = (date: string) => new Date(`${date}T00:00:00Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);

export function addDays(date: string, days: number): string {
  const day = utc(date);
  day.setUTCDate(day.getUTCDate() + days);
  return iso(day);
}

/** 31/01 mais um mês é 28/02: o dia que o mês não tem vira o último dele. */
export function addMonths(date: string, months: number): string {
  const day = utc(date);
  const wanted = day.getUTCDate();
  day.setUTCDate(1);
  day.setUTCMonth(day.getUTCMonth() + months);
  const last = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0)).getUTCDate();
  day.setUTCDate(Math.min(wanted, last));
  return iso(day);
}

/** 0 é segunda. */
export const weekdayOf = (date: string): number => (utc(date).getUTCDay() + 6) % 7;

/** Como a casa guarda: sem chaves vazias, e os dias na ordem da semana. */
export function canonical({ freq, interval, byweekday, until, count }: Recurrence): Recurrence {
  // Ao trocar de semanal para outra unidade, os dias escolhidos não vão: a casa recusaria.
  const days = freq === 'weekly' ? WEEKDAY_CODES.filter((code) => byweekday?.includes(code)) : [];
  return {
    freq,
    interval,
    ...(days.length && { byweekday: days }),
    ...(until && { until }),
    ...(count && { count }),
  };
}

export const sameRule = (a: Recurrence | null, b: Recurrence | null): boolean =>
  JSON.stringify(a && canonical(a)) === JSON.stringify(b && canonical(b));

function* all(rule: Recurrence, base: string): Generator<string> {
  const every = Math.max(rule.interval, 1);
  if (rule.freq !== 'weekly') {
    // Cada data sai da base, nunca da anterior: assim o dia 31 não vira 28 para sempre.
    for (let step = 0; ; step++) {
      if (rule.freq === 'daily') yield addDays(base, step * every);
      else yield addMonths(base, step * every * (rule.freq === 'yearly' ? 12 : 1));
    }
  }
  const chosen = WEEKDAY_CODES.flatMap((code, index) => (rule.byweekday?.includes(code) ? [index] : []));
  const days = chosen.length ? chosen : [weekdayOf(base)];
  const monday = addDays(base, -weekdayOf(base));
  for (let week = 0; ; week++) {
    for (const day of days) {
      const date = addDays(monday, week * every * 7 + day);
      if (date >= base) yield date;
    }
  }
}

/** As datas da regra a partir da data base, em ordem. */
export function* occurrences(rule: Recurrence, base: string): Generator<string> {
  let left = rule.count ?? Infinity;
  for (const date of all(rule, base)) {
    if (left-- <= 0 || Number(date.slice(0, 4)) >= LAST_YEAR || (rule.until && date > rule.until)) return;
    yield date;
  }
}

function first(rule: Recurrence, base: string, wanted: (date: string) => boolean): string | null {
  for (const date of occurrences(rule, base)) if (wanted(date)) return date;
  return null;
}

/** A primeira ocorrência, desde a base, que ninguém marcou nem pulou. */
export const openOccurrence = (rule: Recurrence, base: string, marked: Set<string>): string | null =>
  first(rule, base, (date) => !marked.has(date));

/**
 * Para onde vai o prazo quando a repetição muda: a primeira data da regra nova de hoje em diante.
 * No mensal e no anual, com o mesmo dia do mês. A contagem de vezes recomeça nela.
 */
export function jumpDate(rule: Recurrence, from: string, today: string): string | null {
  const sameDay = rule.freq === 'monthly' || rule.freq === 'yearly';
  const unbounded = { ...rule, count: undefined };
  return first(unbounded, from, (date) => date >= today && (!sameDay || date.slice(8) === from.slice(8)));
}

// Aniversários (docs/modulos/agenda.md): calculados do nascimento, nunca gravados.

/** A data do aniversário no ano. Nulo no ano do nascimento e antes: o primeiro é o de 1 ano. */
export function birthdayIn(birthDate: string, year: number): string | null {
  if (year <= Number(birthDate.slice(0, 4))) return null;
  return first({ freq: 'yearly', interval: 1 }, birthDate, (date) => Number(date.slice(0, 4)) >= year);
}

/** Os aniversários dentro do intervalo (datas inclusivas), com a idade que a pessoa faz. */
export function birthdaysBetween(birthDate: string, from: string, to: string): { date: string; age: number }[] {
  const found: { date: string; age: number }[] = [];
  for (let year = Number(from.slice(0, 4)); year <= Number(to.slice(0, 4)); year++) {
    const date = birthdayIn(birthDate, year);
    if (date && date >= from && date <= to) found.push({ date, age: year - Number(birthDate.slice(0, 4)) });
  }
  return found;
}

// Eventos (docs/modulos/agenda.md): o instante de cada ocorrência, as exceções e a divisão da série.

const formats = new Map<string, Intl.DateTimeFormat>();

/** A data e a hora do relógio no fuso, como se fossem UTC. */
function wallMillis(millis: number, zone: string): number {
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formats.set(zone, format);
  }
  const part = Object.fromEntries(format.formatToParts(millis).map((entry) => [entry.type, Number(entry.value)]));
  return Date.UTC(part.year!, part.month! - 1, part.day!, part.hour!, part.minute!, part.second!);
}

/** A data (`AAAA-MM-DD`) e a hora (`HH:MM`) de um instante no fuso. */
export function wallOf(instant: string, zone: string): { date: string; time: string } {
  const text = new Date(wallMillis(Date.parse(instant), zone)).toISOString();
  return { date: text.slice(0, 10), time: text.slice(11, 16) };
}

/**
 * O instante em que o relógio do fuso marca a data e a hora. Na hora que não existe, anda para a
 * frente; na que acontece duas vezes, vale a primeira (como o `ZonedDateTime` do app).
 */
export function instantOf(date: string, time: string, zone: string): string {
  const wall = Date.parse(`${date}T${time}:00Z`);
  const offset = (millis: number) => wallMillis(millis, zone) - millis;
  const before = offset(wall - 86_400_000);
  const early = wall - before;
  const late = wall - offset(wall + 86_400_000);
  const millis = wallMillis(early, zone) !== wall && wallMillis(late, zone) === wall ? late : early;
  return new Date(millis).toISOString();
}

/** Uma ocorrência como ela acontece. `start` e `end` são instantes, ou datas quando é o dia todo. */
export type Instance = {
  eventId: string;
  /** A data original na série. */
  date: string;
  allDay: boolean;
  start: string;
  end: string;
  title: string;
  location?: string;
  notes?: string;
  exceptionId?: string;
};

/** A data, no fuso do evento, em que a série (ou o evento) começa. */
export const baseDate = (event: Event): string =>
  event.all_day ? event.start_date! : wallOf(event.starts_at!, event.timezone).date;

const daysBetween = (from: string, to: string) => (utc(to).getTime() - utc(from).getTime()) / 86_400_000;

/** A ocorrência de uma data, como a série a daria, sem exceção. */
export function seriesInstance(event: Event, date: string): Instance {
  const shared = {
    eventId: event.id,
    date,
    allDay: event.all_day,
    title: event.title,
    location: event.location,
    notes: event.notes,
  };
  if (event.all_day) {
    return { ...shared, start: date, end: addDays(date, daysBetween(event.start_date!, event.end_date!)) };
  }
  const start = instantOf(date, wallOf(event.starts_at!, event.timezone).time, event.timezone);
  const length = Date.parse(event.ends_at!) - Date.parse(event.starts_at!);
  return { ...shared, start, end: new Date(Date.parse(start) + length).toISOString() };
}

function override(instance: Instance, exception: EventException): Instance {
  const [start, end] = instance.allDay
    ? [exception.start_date, exception.end_date]
    : [exception.starts_at, exception.ends_at];
  return {
    ...instance,
    exceptionId: exception.id,
    title: exception.title ?? instance.title,
    location: exception.location ?? instance.location,
    notes: exception.notes ?? instance.notes,
    ...(start && end && { start, end }),
  };
}

/** Os dias, no fuso do evento, em que a ocorrência começa e termina. */
function spanOf(instance: Instance, zone: string): [string, string] {
  if (instance.allDay) return [instance.start, instance.end];
  // Terminar à meia-noite não ocupa o dia seguinte.
  const last = new Date(Math.max(Date.parse(instance.end) - 1, Date.parse(instance.start))).toISOString();
  return [wallOf(instance.start, zone).date, wallOf(last, zone).date];
}

/** As ocorrências que tocam o intervalo (datas inclusivas, no fuso do evento), pelo início. */
export function expand(event: Event, exceptions: EventException[], from: string, to: string): Instance[] {
  const base = baseDate(event);
  const mine = new Map(
    exceptions.filter((one) => one.event_id === event.id).map((one) => [one.occurrence_date, one]),
  );
  const dates: string[] = [];
  if (event.recurrence) {
    // Uma exceção pode trazer para dentro do intervalo uma data que vem depois dele.
    const last = [...mine.keys()].reduce((a, b) => (a > b ? a : b), to);
    for (const date of occurrences(event.recurrence, base)) {
      if (date > last) break;
      dates.push(date);
    }
  } else {
    dates.push(base);
  }
  return dates
    .flatMap((date): Instance[] => {
      const exception = event.recurrence ? mine.get(date) : undefined;
      if (exception?.cancelled) return [];
      const instance = seriesInstance(event, date);
      const shown = exception ? override(instance, exception) : instance;
      const [first, final] = spanOf(shown, event.timezone);
      return first <= to && final >= from ? [shown] : [];
    })
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
}

/**
 * "Este e os próximos": a regra encurtada e a da série nova. `'all'` na primeira ocorrência; `null`
 * quando a data é o fim de um mês curto, em que a série nova perderia o dia 31 (ou o 29/02).
 */
export function splitRule(
  rule: Recurrence,
  base: string,
  date: string,
): { before: Recurrence; after: Recurrence } | 'all' | null {
  let earlier = 0;
  for (const one of occurrences(rule, base)) {
    if (one >= date) break;
    earlier++;
  }
  if (!earlier) return 'all';
  const sameDay = rule.freq === 'monthly' || rule.freq === 'yearly';
  if (sameDay && date.slice(8) !== base.slice(8)) return null;
  return {
    before: canonical({ ...rule, count: undefined, until: addDays(date, -1) }),
    after: canonical({ ...rule, count: rule.count ? rule.count - earlier : undefined }),
  };
}
