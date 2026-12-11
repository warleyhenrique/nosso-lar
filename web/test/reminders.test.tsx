// @vitest-environment happy-dom
// Os casos de contract/fixtures/reminders.json, os mesmos de ReminderRulesTest.kt, e a tela Lembretes.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me, Person, Reminder, ReminderAck, Task, User } from '../src/api';
import {
  createFields,
  eventLead,
  firingsOf,
  leftBehind,
  listing,
  manualProblem,
  PAST_TIME,
  ringsText,
  taskRecipients,
  warnChange,
} from '../src/reminder-rules';
import type { ManualDraft, ReminderData } from '../src/reminder-rules';
import { RemindersScreen } from '../src/reminders';
import { TasksScreen } from '../src/tasks';

type Case = {
  name: string;
  reminder: Partial<Reminder>;
  event?: object;
  exceptions?: object[];
  task?: object;
  completions?: object[];
  document?: object;
  vaccinations?: object[];
  types?: object[];
  zone?: string;
  from: string;
  to: string;
  medication?: Record<string, unknown>;
  expected: { key: string; at: string }[];
};
// Caminho, não URL: no happy-dom o `new URL` não é de arquivo.
const { cases }: { cases: Case[] } = JSON.parse(
  readFileSync(join(__dirname, '../../contract/fixtures/reminders.json'), 'utf8'),
);

const id = (n: number) => `019c0000-0000-7000-8000-00000000a${String(n).padStart(3, '0')}`;
const person = (n: number, name: string): Person => ({ id: id(n), name, nickname: name, lives_here: true });
const ana = person(1, 'Ana');
const bruno = person(2, 'Bruno');
const clara: Person = { ...person(3, 'Clara'), guardian_user_ids: [id(11), id(12)] };
const user = (n: number, of: Person, login: string) =>
  ({ id: id(n), person_id: of.id, login, role: 'member', active: true }) as User;
const anaUser = user(11, ana, 'ana');
const brunoUser = user(12, bruno, 'bruno');
const users = [anaUser, brunoUser];
const me = { user_id: anaUser.id, name: 'Ana', role: 'admin' } as Me;

/** Quinta, 10/06/2027, 12:00 na casa. */
const NOW = new Date('2027-06-10T15:00:00Z');

const reminder = (fields: Partial<Reminder>): Reminder =>
  ({
    id: id(20),
    origin: 'manual',
    timezone: 'America/Sao_Paulo',
    active: true,
    recipient_user_ids: [anaUser.id, brunoUser.id],
    created_by: anaUser.id,
    ...fields,
  }) as Reminder;
const data = (fields: Partial<ReminderData>): ReminderData => ({
  reminders: [],
  acks: [],
  events: [],
  exceptions: [],
  tasks: [],
  completions: [],
  ...fields,
});

describe('quando cada lembrete toca', () => {
  it.each(cases)('$name', (one) => {
    const mine = reminder({ ...one.reminder, linked_id: 'item' });
    const all = data({
      reminders: [mine],
      events: one.event ? [{ id: 'item', timezone: 'America/Sao_Paulo', ...one.event } as never] : [],
      exceptions: (one.exceptions ?? []).map((fields, n) => ({ id: `e${n}`, event_id: 'item', ...fields }) as never),
      tasks: one.task ? [{ id: 'item', ...one.task } as never] : [],
      completions: (one.completions ?? []).map((fields, n) => ({ id: `c${n}`, task_id: 'item', ...fields }) as never),
      documents: one.document ? [{ id: 'item', person_ids: [ana.id], ...one.document } as never] : [],
      documentTypes: (one.types ?? []) as never,
      medications: one.medication ? [{ id: 'item', person_id: ana.id, ...one.medication } as never] : [],
      vaccinations: (one.vaccinations ?? []).map((fields, n) => ({ id: n ? `v${n}` : 'item', person_id: ana.id, ...fields }) as never),
    });
    const found = firingsOf(mine, all, one.from, one.to, one.zone ?? 'America/Sao_Paulo');
    expect(found.map(({ key, at }) => ({ key, at }))).toEqual(one.expected);
  });
});

describe('regras da tela', () => {
  const draft: ManualDraft = {
    title: 'Tirar a roupa',
    subjectId: '',
    date: '2027-06-10',
    time: '11:00',
    repeat: null,
    recipients: [anaUser.id],
  };

  it('uma vez no passado é recusado; repetido, não', () => {
    expect(manualProblem(null, draft, NOW)).toBe(PAST_TIME);
    expect(manualProblem(null, { ...draft, repeat: { freq: 'daily', interval: 1 } }, NOW)).toBe('');
    expect(manualProblem(draft, { ...draft, title: 'Outro' }, NOW)).toBe('');
    expect(manualProblem(null, { ...draft, recipients: [] }, NOW)).toBe('Escolha quem avisar.');
  });

  it('o corpo de um lembrete novo não manda campos vazios', () => {
    expect(createFields(draft)).toEqual({
      origin: 'manual',
      title: 'Tirar a roupa',
      recipient_user_ids: [anaUser.id],
      fires_at: '2027-06-10T14:00:00.000Z',
    });
  });

  it('o aviso do item: cria, muda só o que mudou, apaga, e a série nova ganha o seu', () => {
    const own = reminder({ origin: 'event', linked_id: 'e', lead_minutes: 30 });
    const same = { lead: 30, recipients: [brunoUser.id, anaUser.id] };
    expect(warnChange(own, 'event', 'e', same)).toBeNull();
    expect(warnChange(own, 'event', 'e', { ...same, lead: 60 })).toEqual({
      kind: 'update',
      id: own.id,
      fields: { lead_minutes: 60 },
    });
    expect(warnChange(own, 'event', 'e', { ...same, lead: null })).toEqual({ kind: 'delete', id: own.id });
    expect(warnChange(own, 'event', 'new-series', same, true)).toMatchObject({
      kind: 'create',
      fields: { linked_id: 'new-series' },
    });
    expect(warnChange(own, 'event', 'new-series', { ...same, lead: null }, true)).toBeNull();
  });

  it('série dividida: diz de quem é o aviso que não passou', () => {
    const of = (creator: string) => reminder({ origin: 'event', linked_id: 'e', created_by: creator });
    expect(leftBehind([of(anaUser.id), of(brunoUser.id)], 'e', anaUser.id, users, [ana, bruno])).toBe(
      'O aviso criado por Bruno não passou para a série nova. Se precisar, crie o aviso de novo.',
    );
    expect(leftBehind([of(anaUser.id)], 'e', anaUser.id, users, [ana, bruno])).toBe('');
  });

  it('avisados de partida, textos e o dia inteiro', () => {
    expect(taskRecipients(anaUser.id, clara.id, '', [ana, bruno, clara], [], users)).toEqual([
      anaUser.id,
      brunoUser.id,
    ]);
    expect(ringsText(users.map((one) => one.id), anaUser.id, users, [ana, bruno])).toBe(
      'Toca no seu celular e no de Bruno',
    );
    expect(eventLead(30, true)).toBe(-480);
  });

  it('o "Dispensar" de outro não marca o meu, e o lembrete de item escondido não aparece', () => {
    const manual = reminder({ fires_at: '2027-06-10T14:00:00.000Z' });
    const hidden = reminder({ id: id(21), origin: 'task', linked_id: 'x', lead_minutes: 0, active: false });
    const ack = { reminder_id: manual.id, occurrence_at: manual.fires_at, action: 'dismissed', user_id: brunoUser.id };
    const shown = listing(
      data({ reminders: [manual, hidden], acks: [ack as ReminderAck] }),
      anaUser.id,
      NOW,
      'America/Sao_Paulo',
      true,
    );
    expect(shown.today[0]!.status).toBeUndefined();
    expect(shown.paused).toEqual([]);
  });
});

describe('telas', () => {
  const bag: Task = { id: id(40), title: 'Assinar a agenda escolar', due_date: '2027-06-10', due_time: '11:00' };
  let reminders: Reminder[];
  let tasks: Task[];
  let calls: Request[];

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(NOW);
    calls = [];
    tasks = [bag];
    reminders = [reminder({ origin: 'task', linked_kind: 'task', linked_id: bag.id, lead_minutes: 0 })];
    vi.stubGlobal('fetch', async (request: Request) => {
      calls.push(request.clone());
      const path = new URL(request.url).pathname;
      if (request.method === 'PATCH') return Response.json(bag);
      if (request.method === 'POST') return Response.json({ id: id(99) }, { status: 201 });
      if (path.endsWith('/reminders')) return Response.json(reminders);
      if (path.endsWith('/tasks')) return Response.json(tasks);
      if (path.endsWith('/people')) return Response.json([ana, bruno]);
      if (path.endsWith('/users')) return Response.json(users);
      return Response.json([]);
    });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const sent = async (method: string, path: string) => {
    const request = calls.find((one) => one.method === method && new URL(one.url).pathname.includes(path));
    return request?.clone().json();
  };
  const show = () =>
    render(<RemindersScreen me={me} onExpired={() => {}} onOpenAgenda={() => {}} onOpenTask={() => {}} />);

  it('"Feito" num lembrete de tarefa grava a marca e marca a tarefa', async () => {
    show();
    const today = await screen.findByRole('region', { name: 'Hoje' });
    expect(within(today).getByText(/avisa você e Bruno · da tarefa/)).toBeTruthy();
    fireEvent.click(within(today).getByRole('button', { name: /Assinar a agenda escolar/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Feito' }));
    await waitFor(() => expect(calls.some((one) => one.method === 'PATCH')).toBe(true));
    expect(await sent('POST', '/reminder-acks')).toEqual({
      reminder_id: id(20),
      occurrence_at: '2027-06-10T14:00:00.000Z',
      action: 'done',
    });
    expect(await sent('PATCH', '/tasks/')).toHaveProperty('done_at');
  });

  it('criar um lembrete manual: o passado é recusado, o futuro vai', async () => {
    reminders = [];
    show();
    await screen.findByText('Nenhum lembrete nos próximos 7 dias.');
    fireEvent.click(screen.getAllByRole('button', { name: 'Novo lembrete' })[0]!);
    fireEvent.change(screen.getByLabelText('O que lembrar'), { target: { value: 'Tirar a roupa' } });
    fireEvent.change(screen.getByLabelText('Hora'), { target: { value: '08:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(screen.getByText(PAST_TIME)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Hora'), { target: { value: '20:00' } });
    fireEvent.click(screen.getByLabelText('Bruno'));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(calls.some((one) => one.method === 'POST')).toBe(true));
    expect(await sent('POST', '/reminders')).toEqual({
      origin: 'manual',
      title: 'Tirar a roupa',
      recipient_user_ids: [anaUser.id, brunoUser.id],
      fires_at: '2027-06-10T23:00:00.000Z',
    });
  });

  it('com o aviso recusado a tarefa nova não fica no formulário', async () => {
    reminders = [];
    tasks = [];
    const house = globalThis.fetch;
    vi.stubGlobal('fetch', async (request: Request) =>
      request.method === 'POST' && request.url.endsWith('/reminders')
        ? Response.json({ error: 'invalid' }, { status: 400 })
        : house(request),
    );
    render(<TasksScreen me={me} onExpired={() => {}} />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Nova tarefa' }))[0]!);
    const form = screen.getByRole('form', { name: 'Nova tarefa' });
    fireEvent.change(within(form).getByLabelText('Título'), { target: { value: 'Regar' } });
    fireEvent.change(within(form).getByLabelText('Prazo'), { target: { value: '2027-06-11' } });
    fireEvent.change(within(form).getByLabelText('Avisar'), { target: { value: '0' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar tarefa' }));
    expect(await screen.findByText('A tarefa foi salva, mas o aviso não. Confira em Lembretes.')).toBeTruthy();
    expect(screen.queryByRole('form', { name: 'Nova tarefa' })).toBeNull();
  });

  it('"Avisar" numa tarefa com prazo cria o lembrete para quem faz', async () => {
    reminders = [];
    tasks = [{ ...bag, assignee_person_id: bruno.id }];
    render(<TasksScreen me={me} onExpired={() => {}} taskId={bag.id} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText('Avisar'), { target: { value: '0' } });
    expect(screen.getByText('Toca no seu celular e no de Bruno')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar tarefa' }));
    await waitFor(() => expect(calls.some((one) => one.method === 'POST')).toBe(true));
    expect(await sent('POST', '/reminders')).toEqual({
      origin: 'task',
      linked_kind: 'task',
      linked_id: bag.id,
      lead_minutes: 0,
      recipient_user_ids: [anaUser.id, brunoUser.id],
    });
    // Nada mudou na tarefa: só o aviso vai.
    expect(calls.some((one) => one.method === 'PATCH')).toBe(false);
  });
});
