// Os casos de contract/fixtures/recurrence.json, os mesmos de RecurrenceTest.kt e TaskRepeatTest.kt.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Task, TaskCompletion } from '../src/api';
import { birthdaysBetween, canonical, jumpDate, occurrences } from '../src/recurrence';
import type { Recurrence } from '../src/recurrence';
import {
  allDoneToday,
  currentTasks,
  doneEntries,
  draftFields,
  draftOf,
  overdue,
  repeatDetail,
  repeatProblem,
  repeatText,
} from '../src/task-rules';

type Cases = {
  occurrences: { name: string; rule: Recurrence; base: string; dates: string[]; ends?: boolean }[];
  jumps: { name: string; rule: Recurrence; from: string; today: string; date: string | null }[];
  birthdays: { name: string; birth_date: string; from: string; to: string; dates: { date: string; age: number }[] }[];
};
const cases: Cases = JSON.parse(readFileSync(new URL('../../contract/fixtures/recurrence.json', import.meta.url), 'utf8'));

/** Quinta, 10/06/2027, 12:00 na casa. */
const NOW = new Date('2027-06-10T15:00:00Z');
const TOMORROW = new Date('2027-06-11T15:00:00Z');
const thursdays: Recurrence = { freq: 'weekly', interval: 1, byweekday: ['th'] };
const daily: Recurrence = { freq: 'daily', interval: 1 };

const repeating = (title: string, recurrence: Recurrence, due = '2027-06-10'): Task => ({
  id: title,
  title,
  due_date: due,
  recurrence,
});
const completion = (task: Task, date: string, skipped = false, at = NOW): TaskCompletion => ({
  id: `${task.id}-${date}`,
  task_id: task.id,
  occurrence_date: date,
  skipped,
  done_at: at.toISOString(),
});

describe('datas da repetição', () => {
  it.each(cases.occurrences)('$name', ({ rule, base, dates, ends }) => {
    const found: string[] = [];
    for (const date of occurrences(rule, base)) {
      found.push(date);
      // Com `ends`, pede uma a mais para ver que acabou.
      if (found.length === dates.length + (ends ? 1 : 0)) break;
    }
    expect(found).toEqual(dates);
    expect(canonical(rule)).toEqual(rule);
  });

  it('dias da semana não vão numa regra que não é semanal', () => {
    expect(canonical({ freq: 'monthly', interval: 1, byweekday: ['mo'] })).toEqual({ freq: 'monthly', interval: 1 });
  });

  it.each(cases.birthdays)('aniversário: $name', ({ birth_date, from, to, dates }) => {
    expect(birthdaysBetween(birth_date, from, to)).toEqual(dates);
  });

  it.each(cases.jumps)('salto: $name', ({ rule, from, today, date }) => {
    expect(jumpDate(rule, from, today)).toBe(date);
  });
});

describe('tarefa que repete', () => {
  const trash = repeating('Levar o lixo', thursdays);

  it('critério 1: aparece hoje e, marcada, a próxima é a de 17', () => {
    expect(currentTasks([trash], [])[0]!.due_date).toBe('2027-06-10');
    expect(currentTasks([trash], [completion(trash, '2027-06-10')])[0]!.due_date).toBe('2027-06-17');
  });

  it('critério 2: atrasada no dia seguinte, e pular a tira sem contar como feita', () => {
    expect(overdue(currentTasks([trash], [])[0]!, TOMORROW)).toBe(true);
    const skipped = [completion(trash, '2027-06-10', true, TOMORROW)];
    const current = currentTasks([trash], skipped);
    expect(overdue(current[0]!, TOMORROW)).toBe(false);
    expect(allDoneToday(current, TOMORROW, skipped)).toBe(false);
  });

  it('sem ocorrência aberta sai da lista, e as conclusões ficam em "Feitas"', () => {
    const once = repeating('Uma vez', { ...daily, count: 1 });
    const marks = [completion(once, '2027-06-10')];
    expect(currentTasks([once], marks)).toEqual([]);
    expect(doneEntries([once], marks, NOW, false).map((entry) => entry.task.id)).toEqual([once.id]);
  });

  it('mudar a regra salta o prazo, e tirar deixa o da ocorrência aberta', () => {
    const before = draftOf(repeating('x', thursdays, '2027-06-03'));
    const mondays: Recurrence = { ...thursdays, byweekday: ['mo'] };
    expect(draftFields(before, { ...before, repeat: mondays }, '2027-06-10')).toEqual({
      due_date: '2027-06-14',
      recurrence: mondays,
    });
    expect(draftFields(before, { ...before, repeat: null }, '2027-06-10')).toEqual({
      due_date: '2027-06-03',
      recurrence: null,
    });
    expect(draftFields(before, { ...before, repeat: { ...thursdays } }, '2027-06-10')).toEqual({});
    const over = { ...before, repeat: { ...thursdays, until: '2027-06-04' } };
    expect(repeatProblem(before, over, '2027-06-10')).toBe('Essa repetição não tem nenhuma data de hoje em diante.');
  });

  it('os textos', () => {
    expect(repeatText(daily)).toBe('Todo dia');
    expect(repeatText({ ...thursdays, interval: 2 })).toBe('A cada 2 semanas');
    expect(repeatText({ freq: 'weekly', interval: 1, byweekday: ['mo', 'tu', 'we', 'th', 'fr'] })).toBe('Seg a sex');
    expect(repeatDetail({ ...thursdays, count: 10 }, '2027-06-10')).toBe('Toda semana: qui, 10 vezes');
    expect(repeatDetail({ ...daily, until: '2027-12-18' }, undefined)).toBe('Todo dia, até 18/12/2027');
  });
});
