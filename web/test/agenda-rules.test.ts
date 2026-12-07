// Os casos de contract/fixtures/recurrence.json, os mesmos de AgendaTest.kt, e as regras da agenda.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  agendaDays,
  birthdaysOf,
  createFields,
  deletePlan,
  draftOf,
  draftProblem,
  instanceOf,
  newDraft,
  savePlan,
  scopes,
  upcoming,
  upcomingText,
  weekGrid,
  whenText,
} from '../src/agenda-rules';
import type { GridRow } from '../src/agenda-rules';
import type { Event, EventException, Group, Person, Task, TaskCompletion } from '../src/api';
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

// A família de exemplo (docs/familia-de-exemplo.md).
const person = (id: string, nickname: string, birth_date: string, lives_here = true): Person => ({
  id,
  name: nickname,
  nickname,
  birth_date,
  lives_here,
});
const ana = person('ana', 'Ana', '1989-03-14');
const bruno = person('bruno', 'Bruno', '1987-09-02');
const clara = person('clara', 'Clara', '2017-07-21');
const davi = person('davi', 'Davi', '2022-11-05');
const helena = person('helena', 'Vó Helena', '1959-01-30', false);
const people = [helena, davi, clara, bruno, ana];
const groups: Group[] = [{ id: 'filhos', name: 'filhos', member_person_ids: ['clara', 'davi'] }];

const meeting: Event = {
  id: 'reuniao',
  title: 'Reunião de pais',
  all_day: false,
  starts_at: '2027-06-15T22:00:00.000Z',
  ends_at: '2027-06-15T23:00:00.000Z',
  timezone: SP,
  participant_ids: ['ana', 'bruno'],
  tag_ids: ['escola'],
};
const exam: Event = {
  id: 'prova',
  title: 'Prova de matemática',
  all_day: true,
  start_date: '2027-06-17',
  end_date: '2027-06-17',
  timezone: SP,
  participant_ids: ['clara'],
  tag_ids: ['escola'],
};
const claraSwim: Event = { ...swim, title: 'Natação da Clara', participant_ids: ['clara'] };
const tasks: Task[] = [
  {
    id: 'lixo',
    title: 'Levar o lixo reciclável',
    assignee_person_id: 'bruno',
    due_date: '2027-06-10',
    recurrence: { freq: 'weekly', interval: 1, byweekday: ['th'] },
    tag_ids: ['casa'],
  },
  {
    id: 'mochila',
    title: 'Arrumar a mochila',
    assignee_person_id: 'clara',
    due_date: '2027-06-10',
    recurrence: { freq: 'weekly', interval: 1, byweekday: ['mo', 'tu', 'we', 'th', 'fr'] },
    tag_ids: ['escola'],
  },
  {
    id: 'cachorro',
    title: 'Dar comida ao cachorro',
    assignee_group_id: 'filhos',
    due_date: '2027-06-10',
    recurrence: { freq: 'daily', interval: 1 },
    tag_ids: ['casa'],
  },
];
const completions: TaskCompletion[] = [
  { id: 'c1', task_id: 'cachorro', occurrence_date: '2027-06-14', skipped: false },
  { id: 'c2', task_id: 'cachorro', occurrence_date: '2027-06-15', skipped: true },
];

/** Cada linha com o que tem em cada dia: "14 Título". */
const read = (rows: GridRow[]) =>
  Object.fromEntries(
    rows.map((row) => [
      row.title,
      row.cells.flatMap((cell) =>
        [
          ...cell.birthdays.map((one) => one.title),
          ...cell.items.map((one) => one.instance.title),
          ...cell.tasks.map((one) => one.task.title),
        ].map((title) => `${cell.date.slice(8)} ${title}`),
      ),
    ]),
  );
const grid = (filter = { personId: '', tagId: '' }, monday = '2027-06-14', extra: Task[] = []) =>
  weekGrid(
    { events: [claraSwim, meeting, exam], exceptions: [], people, groups, tasks: [...tasks, ...extra], completions },
    monday,
    SP,
    filter,
  );

describe('aniversários', () => {
  const titles = (days: ReturnType<typeof agendaDays>) =>
    days.flatMap((day) => day.birthdays.map((one) => `${day.date} ${one.title}`));

  it('critério 5: aparece sem nenhum evento gravado', () => {
    const days = agendaDays([], [], '2027-07-01', '2027-07-31', SP, undefined, [clara]);
    expect(titles(days)).toEqual(['2027-07-21 Aniversário de Clara · 10 anos']);
  });

  it('critério 6: nascido em 29/02 faz em 28/02 em 2027', () => {
    const uncle = person('paulo', 'Tio Paulo', '2016-02-29', false);
    const days = agendaDays([], [], '2027-02-01', '2027-02-28', SP, undefined, [uncle]);
    expect(titles(days)).toEqual(['2027-02-28 Aniversário de Tio Paulo · 11 anos']);
  });

  it('o filtro de etiqueta os tira, o de pessoa deixa só o dela, e sem nascimento não há', () => {
    const july = (personId: string, tagId: string) =>
      birthdaysOf([...people, { id: 'x', name: 'Sem data' }], '2027-07-01', '2027-07-31', { personId, tagId });
    expect(july('', '').map((one) => one.person.id)).toEqual(['clara']);
    expect(july('ana', '')).toEqual([]);
    expect(july('', 'escola')).toEqual([]);
  });
});

describe('próximos eventos da pessoa', () => {
  /** Quinta, 10/06/2027, 12:00 na casa. */
  const now = new Date('2027-06-10T15:00:00Z');
  const next = (events: Event[], at = now) =>
    upcoming(events, [], clara, at, SP).map((one) => `${one.title} · ${upcomingText(one)}`);

  it('os dela, de agora em diante, sem os da família toda', () => {
    const dinner = { ...exam, id: 'jantar', title: 'Jantar na avó', participant_ids: [] };
    expect(next([claraSwim, meeting, exam, dinner])).toEqual([
      'Natação da Clara · sex, 11/06 · 17:00',
      'Natação da Clara · qua, 16/06 · 17:00',
      'Prova de matemática · qui, 17/06 · Dia todo',
    ]);
    expect(next([])).toEqual(['Aniversário de Clara · 10 anos · qua, 21/07 · Dia todo']);
  });

  it('o que está acontecendo ainda conta, e o que terminou não', () => {
    expect(next([claraSwim], new Date('2027-06-09T20:30:00Z'))[0]).toContain('09/06');
    expect(next([claraSwim], new Date('2027-06-09T21:00:00Z'))[0]).toContain('11/06');
  });
});

describe('grade Semana', () => {
  it('a semana de 14/06: quem mora aqui e o grupo, com eventos e tarefas', () => {
    const rows = grid();
    expect(rows.map((row) => row.title)).toEqual(['Ana', 'Bruno', 'Clara', 'Davi', 'filhos']);
    const found = read(rows);
    expect(found.Ana).toEqual(['15 Reunião de pais']);
    expect(found.Bruno).toEqual(['15 Reunião de pais', '17 Levar o lixo reciclável']);
    expect(found.Clara).toEqual([
      '14 Arrumar a mochila',
      '15 Arrumar a mochila',
      '16 Natação da Clara',
      '16 Arrumar a mochila',
      '17 Prova de matemática',
      '17 Arrumar a mochila',
      '18 Natação da Clara',
      '18 Arrumar a mochila',
    ]);
    expect(found.Davi).toEqual([]);
    expect(found.filhos).toHaveLength(7);
    const dog = rows.at(-1)!.cells.map((cell) => cell.tasks[0]!.completion?.skipped);
    expect(dog.slice(0, 3)).toEqual([false, true, undefined]);
  });

  it('de fora só com algo; "Família toda" e "Sem dono" só se houver', () => {
    const loose: Task = { id: 'cnh', title: 'Renovar a CNH', due_date: '2028-01-26' };
    const dinner = { ...exam, id: 'jantar', title: 'Jantar', start_date: '2028-01-29', end_date: '2028-01-29' };
    const rows = weekGrid(
      { events: [{ ...dinner, participant_ids: [] }], exceptions: [], people, groups, tasks: [loose], completions: [] },
      '2028-01-24',
      SP,
      { personId: '', tagId: '' },
    );
    expect(rows.map((row) => row.title)).toEqual(['Ana', 'Bruno', 'Clara', 'Davi', 'Vó Helena', 'Família toda', 'Sem dono']);
    expect(read(rows)['Vó Helena']).toEqual(['30 Aniversário de Vó Helena · 69 anos']);
  });

  it('o filtro de pessoa deixa a linha dela, "Família toda" e os grupos dela', () => {
    const loose: Task = { id: 'solta', title: 'Solta', due_date: '2027-06-14' };
    expect(grid({ personId: 'clara', tagId: '' }, '2027-06-14', [loose]).map((row) => row.title)).toEqual([
      'Clara',
      'filhos',
    ]);
  });

  it('critério 7 na grade: "escola" mostra a reunião, a prova e a mochila, e não a natação', () => {
    const found = read(grid({ personId: '', tagId: 'escola' }));
    expect(Object.keys(found)).toEqual(['Ana', 'Bruno', 'Clara']);
    expect(found.Clara!.join()).not.toContain('Natação');
    expect(found.Clara).toContain('17 Prova de matemática');
  });

  it('a feita sem repetição fica no dia do prazo, a sem prazo não aparece, e a série que acabou também não', () => {
    const extra: Task[] = [
      { id: 'agenda', title: 'Assinar', assignee_person_id: 'ana', due_date: '2027-06-14', done_at: '2027-06-14T12:00:00Z' },
      { id: 'solta', title: 'Sem prazo', assignee_person_id: 'ana' },
      {
        id: 'velha',
        title: 'Acabou',
        assignee_person_id: 'ana',
        due_date: '2027-06-01',
        recurrence: { freq: 'daily', interval: 1, until: '2027-06-05' },
      },
    ];
    expect(read(grid(undefined, '2027-06-14', extra)).Ana).toEqual(['14 Assinar', '15 Reunião de pais']);
  });
});

describe('casos de borda', () => {
  it('em 29/02 o ano à frente termina em 27/02', () => {
    const leap = new Date('2028-02-29T15:00:00Z');
    const born = (day: string) => upcoming([], [], { ...clara, birth_date: day }, leap, SP).map((one) => one.date);
    expect(born('2017-02-27')).toEqual(['2029-02-27']);
    expect(born('2017-02-28')).toEqual([]);
  });

  it('grade: vários dias, com hora antes de sem hora, grupo do evento sem linha e "Família toda" no filtro', () => {
    const trip = { ...exam, id: 'viagem', title: 'Viagem', start_date: '2027-06-14', end_date: '2027-06-16' };
    const untimed: Task = { id: 'b', title: 'A sem hora', assignee_person_id: 'ana', due_date: '2027-06-14' };
    const timed: Task = { ...untimed, id: 'a', title: 'Z com hora', due_time: '08:00' };
    const rows = weekGrid(
      {
        events: [{ ...trip, participant_ids: [], group_ids: ['filhos'] }],
        exceptions: [],
        people,
        groups,
        tasks: [untimed, timed],
        completions: [],
      },
      '2027-06-14',
      SP,
      { personId: 'ana', tagId: '' },
    );
    expect(read(rows)).toEqual({
      Ana: ['14 Z com hora', '14 A sem hora'],
      'Família toda': ['14 Viagem', '15 Viagem', '16 Viagem'],
    });
  });
});
