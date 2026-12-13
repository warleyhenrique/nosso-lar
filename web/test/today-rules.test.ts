import { describe, expect, it } from 'vitest';
import type { DocumentType, FamilyDocument, Group, Person, Reminder, Task, User } from '../src/api';
import { adminText, greeting, leftToday, longDate, nothingToday, situationText, todayOf } from '../src/today-rules';
import type { TodayData } from '../src/today-rules';

const id = (n: number) => `019c0000-0000-7000-8000-00000000f${String(n).padStart(3, '0')}`;
const person = (n: number, name: string): Person => ({ id: id(n), name, nickname: name, lives_here: true });
const ana = person(1, 'Ana');
const bruno = person(2, 'Bruno');
const clara = person(3, 'Clara');
const user = (n: number, one: Person): User => ({ id: id(n), person_id: one.id }) as User;
const anaUser = user(30, ana);
const brunoUser = user(31, bruno);
const adults: Group = { id: id(10), name: 'adultos', member_person_ids: [ana.id] };

/** Quinta, 10/06/2027, 12:00 na casa. */
const NOW = new Date('2027-06-10T15:00:00Z');
const ZONE = 'America/Sao_Paulo';

const type: DocumentType = { id: id(50), name: 'CNH', notice_days: 60 } as DocumentType;
const license: FamilyDocument = { id: id(51), type_id: type.id, person_ids: [ana.id], expires_on: '2027-07-20' } as FamilyDocument;
const expiry: Reminder = {
  id: id(52),
  title: 'CNH',
  origin: 'expiry',
  linked_id: license.id,
  recipient_user_ids: [anaUser.id],
  active: true,
  timezone: ZONE,
} as Reminder;

const trash: Task = { id: id(40), title: 'Levar o lixo reciclável', assignee_person_id: bruno.id, due_date: '2027-06-10' };
const sign: Task = { id: id(41), title: 'Assinar a agenda escolar', assignee_person_id: ana.id, due_date: '2027-06-11' };
const loose: Task = { id: id(42), title: 'Regar as plantas', due_date: '2027-06-10' };
const late: Task = { id: id(43), title: 'Pagar a escola', assignee_group_id: adults.id, due_date: '2027-06-08' };

const data = (userId: string, more: Partial<TodayData> = {}): TodayData => ({
  userId,
  users: [anaUser, brunoUser],
  people: [ana, bruno, clara],
  groups: [adults],
  events: [],
  exceptions: [],
  tasks: [loose, trash, sign, late],
  completions: [],
  reminders: [expiry],
  acks: [],
  documents: [license],
  documentTypes: [type],
  lists: [],
  items: new Map(),
  ...more,
});

describe('o que o Hoje mostra', () => {
  it('o documento vencendo aparece só para quem é avisado', () => {
    const mine = todayOf(data(anaUser.id), NOW, ZONE, false);
    expect(mine.alerts[0]).toEqual({ kind: 'expiring', documentId: license.id, text: 'Sua CNH vence em 40 dias' });
    const his = todayOf(data(brunoUser.id), NOW, ZONE, false);
    expect(his.alerts.filter((one) => one.kind === 'expiring')).toEqual([]);
  });

  it('documento dividido diz de quem é; "Sua" só quando é só meu', () => {
    const shared = { ...license, person_ids: [ana.id, bruno.id] };
    const text = todayOf(data(anaUser.id, { documents: [shared] }), NOW, ZONE, false).alerts[0]!;
    expect(text).toMatchObject({ text: 'CNH de Ana e Bruno vence em 40 dias' });
  });

  it('o de outra pessoa leva o nome, e o vencido diz que venceu', () => {
    const reminders = [{ ...expiry, recipient_user_ids: [brunoUser.id] }];
    const today = todayOf(
      data(brunoUser.id, { reminders, documents: [{ ...license, expires_on: '2027-06-01' }] }),
      NOW,
      ZONE,
      false,
    );
    expect(today.alerts[0]).toMatchObject({ text: 'CNH de Ana venceu' });
  });

  it('as de hoje vão na ordem de quem faz, sem dono por último; a de outro dia é aviso', () => {
    const today = todayOf(data(brunoUser.id), NOW, ZONE, false);
    expect(today.tasks.map((task) => task.title)).toEqual(['Levar o lixo reciclável', 'Regar as plantas']);
    expect(today.alerts.map((one) => one.kind === 'late' && one.task.title)).toEqual(['Pagar a escola']);
  });

  it('"Só eu" deixa o que eu faço, direto ou por grupo', () => {
    const today = todayOf(data(anaUser.id), new Date('2027-06-11T15:00:00Z'), ZONE, true);
    expect(today.tasks.map((task) => task.title)).toEqual(['Assinar a agenda escolar']);
    expect(today.alerts.flatMap((one) => (one.kind === 'late' ? [one.task.title] : []))).toEqual(['Pagar a escola']);
  });

  it('"Só eu" mostra o evento da família toda e o meu, não o só da Clara', () => {
    const at = (n: number, title: string, more: object = {}) => ({
      id: id(n),
      title,
      all_day: false,
      starts_at: '2027-06-10T22:00:00Z',
      ends_at: '2027-06-10T23:00:00Z',
      timezone: ZONE,
      ...more,
    });
    const events = [
      at(70, 'Churrasco'),
      at(71, 'Natação da Clara', { participant_ids: [clara.id] }),
      at(72, 'Reunião', { group_ids: [adults.id] }),
    ] as TodayData['events'];
    const people = [{ ...ana, birth_date: '1990-03-01' }, bruno, { ...clara, birth_date: '2018-06-10' }];
    const mine = todayOf(data(anaUser.id, { events, people }), NOW, ZONE, true);
    expect(mine.events.map((one) => one.instance.title)).toEqual(['Churrasco', 'Reunião']);
    // O aniversário, só se for o meu.
    expect(mine.birthdays).toEqual([]);
    const all = todayOf(data(anaUser.id, { events, people }), NOW, ZONE, false);
    expect(all.events).toHaveLength(3);
    expect(all.birthdays).toHaveLength(1);
  });

  it('uma linha por lista de compras com algo para pegar', () => {
    const list = { id: id(60), name: 'Mercado', kind: 'shopping', archived: false, position: 1 } as TodayData['lists'][number];
    const other = { ...list, id: id(61), name: 'Farmácia', position: 2 };
    const items = new Map([
      [list.id, [{ checked: false }, { checked: false }, { checked: true }]],
      [other.id, [{ checked: true }]],
    ]) as unknown as TodayData['items'];
    expect(todayOf(data(anaUser.id, { lists: [other, list], items }), NOW, ZONE, false).shopping).toEqual([
      { listId: list.id, text: 'Mercado: 2 itens' },
    ]);
  });
});

describe('os próximos dias', () => {
  const at = (n: number, title: string, day: string, more: object = {}) =>
    ({
      id: id(n),
      title,
      all_day: false,
      starts_at: `${day}T20:00:00Z`,
      ends_at: `${day}T21:00:00Z`,
      timezone: ZONE,
      ...more,
    }) as TodayData['events'][number];
  const allDay = (n: number, title: string, from: string, to: string) =>
    ({ id: id(n), title, all_day: true, start_date: from, end_date: to, timezone: ZONE }) as TodayData['events'][number];
  const titles = (coming: ReturnType<typeof todayOf>['coming']) =>
    coming.map((line) => (line.kind === 'birthday' ? line.birthday.title : line.item.instance.title));

  it('vai de amanhã até daqui a 7 dias, com o aniversário primeiro no dia', () => {
    const events = [
      at(70, 'Hoje', '2027-06-10'),
      at(71, 'Daqui a 8', '2027-06-18'),
      at(72, 'Daqui a 7', '2027-06-17'),
      at(73, 'Natação', '2027-06-11', { participant_ids: [clara.id] }),
    ];
    const people = [ana, bruno, { ...clara, birth_date: '2018-06-11' }];
    const all = todayOf(data(anaUser.id, { events, people }), NOW, ZONE, false);
    expect(titles(all.coming)).toEqual(['Aniversário de Clara · 9 anos', 'Natação', 'Daqui a 7']);
    const mine = todayOf(data(anaUser.id, { events, people }), NOW, ZONE, true);
    expect(titles(mine.coming)).toEqual(['Daqui a 7']);
  });

  it('critério 11: o aniversário de Clara em 21/07, só em "Família"', () => {
    const people = [ana, bruno, { ...clara, birth_date: '2017-07-21' }];
    const july = new Date('2027-07-15T15:00:00Z');
    const all = todayOf(data(anaUser.id, { people }), july, ZONE, false);
    expect(titles(all.coming)).toEqual(['Aniversário de Clara · 10 anos']);
    expect(all.coming[0]!.date).toBe('2027-07-21');
    expect(todayOf(data(anaUser.id, { people }), july, ZONE, true).coming).toEqual([]);
  });

  it('o que dura vários dias aparece uma vez, e o que já está em hoje não repete', () => {
    const events = [
      allDay(74, 'Viagem', '2027-06-12', '2027-06-14'),
      allDay(75, 'Obra', '2027-06-09', '2027-06-15'),
    ];
    const today = todayOf(data(anaUser.id, { events }), NOW, ZONE, false);
    expect(today.coming).toMatchObject([{ date: '2027-06-12', until: '2027-06-14' }]);
    expect(titles(today.coming)).toEqual(['Viagem']);
  });

  it('as próximas tarefas deixam de fora as que repetem e as de depois dos 7 dias', () => {
    const far: Task = { ...sign, id: id(44), title: 'Renovar a CNH', due_date: '2027-07-15' };
    const routine: Task = { ...sign, id: id(45), title: 'Dar comida', recurrence: { freq: 'daily', interval: 1 } };
    const today = todayOf(data(anaUser.id, { tasks: [far, routine, sign] }), NOW, ZONE, true);
    expect(today.nextTasks.map((task) => task.title)).toEqual(['Assinar a agenda escolar']);
  });

  it('o lixo semanal marcado diz que está tudo feito e não vira tarefa a adiantar', () => {
    const weekly: Task = { ...trash, recurrence: { freq: 'weekly', interval: 1 } };
    const marked = (more: object) => ({
      tasks: [{ ...weekly, ...more }],
      completions: [
        { id: id(80), task_id: trash.id, occurrence_date: '2027-06-10', skipped: false, done_at: '2027-06-10T13:00:00Z' },
      ] as TodayData['completions'],
    });
    const today = todayOf(data(brunoUser.id, marked({})), NOW, ZONE, true);
    expect(today.allDone).toBe(true);
    expect(today.nextTasks).toEqual([]);
    // A série que termina hoje também conta.
    const ended = marked({ recurrence: { freq: 'weekly', interval: 1, until: '2027-06-10' } });
    expect(todayOf(data(brunoUser.id, ended), NOW, ZONE, true).allDone).toBe(true);
  });

  it('"Tudo feito por hoje" só com algo meu marcado hoje', () => {
    const done = { ...trash, done_at: '2027-06-10T13:00:00Z' };
    expect(todayOf(data(brunoUser.id, { tasks: [done] }), NOW, ZONE, true).allDone).toBe(true);
    expect(todayOf(data(anaUser.id, { tasks: [done] }), NOW, ZONE, true).allDone).toBe(false);
  });
});

describe('os textos', () => {
  it('a saudação, a data e o dia vazio seguem a hora da casa', () => {
    expect(greeting(new Date('2027-06-10T08:00:00Z'), 'Ana')).toBe('Bom dia, Ana');
    expect(greeting(new Date('2027-06-10T15:00:00Z'), 'Ana')).toBe('Boa tarde, Ana');
    expect(greeting(new Date('2027-06-10T07:59:00Z'), undefined)).toBe('Boa noite');
    expect(longDate(NOW)).toBe('Quinta, 10 de junho');
    expect(nothingToday(NOW)).toBe('Nada para hoje. Aproveite a tarde.');
  });

  it('os avisos do administrador', () => {
    expect(adminText({ kind: 'backup_stale', since: '2027-06-08T05:00:00Z' })).toBe('O backup não roda desde 08/06');
    expect(adminText({ kind: 'disk_high', pct: 82 })).toBe('Disco do servidor em 82%');
    expect(adminText({ kind: 'novo' as 'disk_high' })).toBeUndefined();
  });
});

describe('a frase de situação (ADR 0045)', () => {
  it('diz quanto ainda falta hoje', () => {
    expect(situationText(0)).toBe('Nada pra hoje.');
    expect(situationText(1)).toBe('1 coisa pra hoje.');
    expect(situationText(4)).toBe('4 coisas pra hoje.');
  });

  it('conta o evento que não acabou, as tarefas de hoje e os lembretes que vão tocar', () => {
    const at = (n: number, title: string, start: string, end: string) => ({
      id: id(n),
      title,
      all_day: false,
      starts_at: start,
      ends_at: end,
      timezone: ZONE,
    });
    const events = [
      // 09:00 às 10:00: já passou ao meio-dia.
      at(70, 'Café com a escola', '2027-06-10T12:00:00Z', '2027-06-10T13:00:00Z'),
      // 11:30 às 12:30: está acontecendo.
      at(71, 'Dentista', '2027-06-10T14:30:00Z', '2027-06-10T15:30:00Z'),
      at(72, 'Reunião de pais', '2027-06-10T22:00:00Z', '2027-06-10T23:00:00Z'),
    ] as TodayData['events'];
    const today = todayOf(data(brunoUser.id, { events }), NOW, ZONE, false);
    expect(today.events).toHaveLength(3);
    // Dois eventos e as duas tarefas de hoje; o lembrete do documento não é do Bruno.
    expect(leftToday(today, NOW)).toBe(4);
    expect(situationText(leftToday(today, NOW))).toBe('4 coisas pra hoje.');
  });

  it('o evento de dia todo conta o dia inteiro, até de noite', () => {
    const events = [
      { id: id(73), title: 'Feriado escolar', all_day: true, start_date: '2027-06-10', end_date: '2027-06-10', timezone: ZONE },
    ] as TodayData['events'];
    const late = new Date('2027-06-11T01:30:00Z');
    const today = todayOf(data(brunoUser.id, { events }), late, ZONE, false);
    expect(today.events).toHaveLength(1);
    expect(leftToday(today, late)).toBe(1 + today.tasks.length + today.reminders.length);
  });
});
