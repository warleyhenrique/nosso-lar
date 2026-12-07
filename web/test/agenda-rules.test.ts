// Os casos de contract/fixtures/recurrence.json, os mesmos de AgendaTest.kt, e as regras da agenda.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  agendaDays,
  createFields,
  deletePlan,
  draftOf,
  draftProblem,
  instanceOf,
  newDraft,
  savePlan,
  scopes,
  whenText,
} from '../src/agenda-rules';
import type { Event, EventException } from '../src/api';
import { expand, instantOf, seriesInstance, splitRule } from '../src/recurrence';
import type { Instance, Recurrence } from '../src/recurrence';

type Cases = {
  expansions: {
    name: string;
    event: Event;
    exceptions: EventException[];
    from: string;
    to: string;
    instances: Pick<Instance, 'date' | 'start' | 'end' | 'title'>[];
  }[];
  splits: {
    name: string;
    rule: Recurrence;
    base: string;
    date: string;
    before?: Recurrence;
    after?: Recurrence;
    result?: 'all' | null;
  }[];
};
const cases: Cases = JSON.parse(readFileSync(new URL('../../contract/fixtures/recurrence.json', import.meta.url), 'utf8'));

const SP = 'America/Sao_Paulo';
const swim = cases.expansions[0]!.event;

describe('ocorrências de evento', () => {
  it.each(cases.expansions)('$name', ({ event, exceptions, from, to, instances }) => {
    const found = expand(event, exceptions, from, to);
    expect(found.map(({ date, start, end, title }) => ({ date, start, end, title }))).toEqual(instances);
  });

  it.each(cases.splits)('$name', ({ rule, base, date, before, after, result }) => {
    expect(splitRule(rule, base, date)).toEqual(before ? { before, after } : result);
  });

  it('a hora do relógio vira instante no fuso', () => {
    expect(instantOf('2027-06-09', '17:00', SP)).toBe('2027-06-09T20:00:00.000Z');
    // Em Nova York, 14/03/2027 02:30 não existe: anda para a frente.
    expect(instantOf('2027-03-14', '02:30', 'America/New_York')).toBe('2027-03-14T07:30:00.000Z');
  });
});

describe('agenda', () => {
  const meeting: Event = {
    id: 'e2',
    title: 'Reunião de pais',
    all_day: false,
    starts_at: '2027-06-15T22:00:00.000Z',
    ends_at: '2027-06-15T23:00:00.000Z',
    timezone: SP,
    tag_ids: ['school'],
  };

  it('critério 1: a natação aparece em 09/06 e 11/06', () => {
    const days = agendaDays([swim], [], '2027-06-07', '2027-06-13', SP);
    expect(days.filter((day) => day.items.length).map((day) => day.date)).toEqual(['2027-06-09', '2027-06-11']);
    expect(days[2]!.items[0]!.time).toBe('17:00');
  });

  it('critério 7: o filtro de etiqueta deixa só o que tem a etiqueta', () => {
    const days = agendaDays([swim, meeting], [], '2027-06-14', '2027-06-20', SP, { personId: '', tagId: 'school' });
    expect(days.flatMap((day) => day.items.map((item) => item.instance.title))).toEqual(['Reunião de pais']);
  });

  it('critério 9: em Lisboa, a hora convertida e a da casa', () => {
    const instance = seriesInstance(meeting, '2027-06-15');
    expect(whenText(instance, meeting, 'Europe/Lisbon')).toBe('terça, 15/06/2027, 23:00 às 00:00 (19:00 em São Paulo)');
    expect(whenText(instance, meeting, SP)).toBe('terça, 15/06/2027, 19:00 às 20:00');
  });

  it('critério 2: "só este" apagando grava uma exceção cancelada', () => {
    expect(deletePlan(swim, [], '2027-06-11', 'this')).toEqual([
      { kind: 'createException', fields: { event_id: 'e1', occurrence_date: '2027-06-11', cancelled: true } },
    ]);
  });

  it('critério 3: "este e os próximos" encerra a série e cria outra às 17:30', () => {
    const before = draftOf(swim, seriesInstance(swim, '2027-06-18'));
    const after = { ...before, startTime: '17:30', endTime: '18:30' };
    expect(savePlan(swim, [], '2027-06-18', before, after, 'following')).toEqual([
      {
        kind: 'createEvent',
        fields: {
          title: 'Natação',
          all_day: false,
          starts_at: '2027-06-18T20:30:00.000Z',
          ends_at: '2027-06-18T21:30:00.000Z',
          timezone: SP,
          recurrence: swim.recurrence,
        },
      },
      {
        kind: 'updateEvent',
        id: 'e1',
        fields: { recurrence: { freq: 'weekly', interval: 1, byweekday: ['we', 'fr'], until: '2027-06-17' } },
      },
    ]);
  });

  it('"só este" guarda na exceção só o que difere da série', () => {
    const before = draftOf(swim, seriesInstance(swim, '2027-06-11'));
    expect(savePlan(swim, [], '2027-06-11', before, { ...before, location: 'Clube' }, 'this')).toEqual([
      {
        kind: 'createException',
        fields: { event_id: 'e1', occurrence_date: '2027-06-11', cancelled: false, location: 'Clube' },
      },
    ]);
  });

  it('"todos" a partir de outra data muda a hora sem mover o começo da série', () => {
    const before = draftOf(swim, seriesInstance(swim, '2027-06-18'));
    const after = { ...before, startTime: '16:00', endTime: '17:00' };
    expect(savePlan(swim, [], '2027-06-18', before, after, 'all')).toEqual([
      {
        kind: 'updateEvent',
        id: 'e1',
        fields: { starts_at: '2027-06-09T19:00:00.000Z', ends_at: '2027-06-09T20:00:00.000Z' },
      },
    ]);
  });

  it('as opções dependem do que mudou e da data', () => {
    const before = draftOf(swim, seriesInstance(swim, '2027-06-11'));
    expect(scopes(swim, '2027-06-11', before, { ...before, title: 'x' })).toEqual(['this', 'following', 'all']);
    expect(scopes(swim, '2027-06-11', before, { ...before, tagIds: ['school'] })).toEqual(['following', 'all']);
    expect(scopes(swim, '2027-06-09')).toEqual(['this', 'all']);
  });

  it('fim antes do início é recusado, e o novo evento dura 1 h', () => {
    const draft = { ...newDraft('2027-06-10'), title: 'x' };
    expect(draftProblem(draft)).toBe('');
    expect(draftProblem({ ...draft, endTime: '08:00' })).toBe('O fim precisa ser depois do início.');
    expect(createFields(draft)).toEqual({
      title: 'x',
      all_day: false,
      starts_at: '2027-06-10T12:00:00.000Z',
      ends_at: '2027-06-10T13:00:00.000Z',
    });
  });
});

describe('"Este e os próximos"', () => {
  const series: Event = { ...swim, recurrence: { freq: 'weekly', interval: 1, byweekday: ['we', 'fr'] } };
  const open = (event: Event, exceptions: EventException[], date: string) =>
    draftOf(event, instanceOf(event, exceptions, date));
  const created = (operations: ReturnType<typeof savePlan>) => {
    const first = operations[0]!;
    if (first.kind !== 'createEvent') throw new Error(first.kind);
    return first.fields;
  };

  it('mudar o dia da quarta leva o dia da semana junto', () => {
    const before = open(series, [], '2027-06-16');
    const after = { ...before, startDate: '2027-06-17', endDate: '2027-06-17' };
    const fields = created(savePlan(series, [], '2027-06-16', before, after, 'following'));
    expect(fields.starts_at).toBe('2027-06-17T20:00:00.000Z');
    expect(fields.recurrence).toEqual({ freq: 'weekly', interval: 1, byweekday: ['th', 'fr'] });
  });

  it('deixar de repetir daqui em diante não leva exceções', () => {
    const later: EventException = { id: 'x', event_id: series.id, occurrence_date: '2027-06-23', cancelled: true };
    const before = open(series, [later], '2027-06-18');
    const operations = savePlan(series, [later], '2027-06-18', before, { ...before, repeat: null }, 'following');
    expect(operations.map((one) => one.kind)).toEqual(['createEvent', 'deleteException', 'updateEvent']);
    expect(created(operations).recurrence).toBeUndefined();
  });

  it('com número de vezes, mudar os dias fica com as que faltam', () => {
    const counted: Event = { ...series, recurrence: { ...series.recurrence!, count: 10 } };
    const before = open(counted, [], '2027-06-16');
    const after: typeof before = { ...before, repeat: { ...before.repeat!, byweekday: ['we'] } };
    const fields = created(savePlan(counted, [], '2027-06-16', before, after, 'following'));
    expect(fields.recurrence).toEqual({ freq: 'weekly', interval: 1, byweekday: ['we'], count: 8 });
  });
});
