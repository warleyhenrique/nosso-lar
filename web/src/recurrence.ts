// A regra de repetição de docs/03-modelo-de-dados.md, a mesma do app (Recurrence.kt). Contas só com
// datas `AAAA-MM-DD`, em UTC. Os casos que testam os dois: contract/fixtures/recurrence.json.
import type { Task } from './api';

export type Recurrence = NonNullable<Task['recurrence']>;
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
function addMonths(date: string, months: number): string {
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
