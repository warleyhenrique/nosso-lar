// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me, Person, Reminder, Task, User } from '../src/api';
import { TodayScreen } from '../src/today';
import type { TodayLinks } from '../src/today';

const id = (n: number) => `019c0000-0000-7000-8000-00000000f${String(n).padStart(3, '0')}`;
const person = (n: number, name: string): Person => ({ id: id(n), name, nickname: name, lives_here: true });
const ana = person(1, 'Ana');
const bruno = person(2, 'Bruno');
const user = (n: number, one: Person): User => ({ id: id(n), person_id: one.id }) as User;
const anaUser = user(30, ana);
const brunoUser = user(31, bruno);
const me = (one: User, name: string, role: Me['role']): Me =>
  ({ user_id: one.id, person_id: one.person_id, name, role }) as Me;
const anaMe = me(anaUser, 'Ana', 'admin');
const brunoMe = me(brunoUser, 'Bruno', 'member');

/** Quinta, 10/06/2027, 12:00 na casa. */
const NOW = new Date('2027-06-10T15:00:00Z');

const trash: Task = { id: id(40), title: 'Levar o lixo reciclável', assignee_person_id: bruno.id, due_date: '2027-06-10' };
const laundry = {
  id: id(52),
  title: 'Tirar a roupa da máquina',
  origin: 'manual',
  recipient_user_ids: [brunoUser.id],
  active: true,
  timezone: 'America/Sao_Paulo',
  fires_at: '2027-06-10T23:00:00Z',
} as unknown as Reminder;

let tasks: Task[];
let reminders: Reminder[];
let calls: Request[];
let completions: object[];
let broken: string;
let links: TodayLinks;
let events: object[];
let people: Person[];

beforeEach(() => {
  // As horas são as de quem olha: o computador da casa.
  vi.stubEnv('TZ', 'America/Sao_Paulo');
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
  localStorage.clear();
  calls = [];
  completions = [];
  broken = '';
  tasks = [trash];
  reminders = [laundry];
  events = [];
  people = [ana, bruno];
  links = { agenda: vi.fn(), tasks: vi.fn(), reminders: vi.fn(), lists: vi.fn(), documents: vi.fn(), vaccine: vi.fn(), health: vi.fn(), taskFrom: vi.fn(), add: vi.fn() };
  vi.stubGlobal('fetch', async (request: Request) => {
    calls.push(request.clone());
    const path = new URL(request.url).pathname;
    if (broken && path.endsWith(broken)) return Response.json({ error: 'internal' }, { status: 500 });
    if (path.endsWith('/task-completions')) {
      if (request.method === 'POST') {
        const body = (await request.json()) as object;
        completions = [{ id: id(80), ...body }];
        return Response.json(completions[0], { status: 201 });
      }
      return Response.json(completions);
    }
    if (request.method === 'DELETE') {
      completions = [];
      return new Response(null, { status: 204 });
    }
    if (request.method === 'PATCH') {
      const body = (await request.json()) as { done_at: string | null };
      tasks = tasks.map((task) => (path.endsWith(task.id) ? { ...task, done_at: body.done_at ?? undefined } : task));
      return Response.json(tasks[0]);
    }
    if (path.endsWith('/server/status')) return Response.json({ alerts: [{ kind: 'backup_failed' }] });
    if (path.endsWith('/tasks')) return Response.json(tasks);
    if (path.endsWith('/people')) return Response.json(people);
    if (path.endsWith('/events')) return Response.json(events);
    if (path.endsWith('/users')) return Response.json([anaUser, brunoUser]);
    if (path.endsWith('/reminders')) return Response.json(reminders);
    return Response.json([]);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const open = (who: Me) => render(<TodayScreen me={who} onExpired={() => {}} links={links} />);
const card = (name: string) => screen.findByRole('region', { name });
const patches = () => calls.filter((call) => call.method === 'PATCH');

describe('Hoje', () => {
  it('Bruno vê a tarefa e o lembrete do dia, sem Administração nem saúde', async () => {
    open(brunoMe);
    expect(await screen.findByRole('heading', { name: 'Boa tarde, Bruno' })).toBeTruthy();
    expect(within(await card('Tarefas de hoje')).getByText('Levar o lixo reciclável')).toBeTruthy();
    // A frase de situação (ADR 0045): o lixo e a roupa das 20:00.
    expect(screen.getByText('2 coisas pra hoje.')).toBeTruthy();
    const later = await card('Lembretes de hoje');
    expect(within(later).getByText('Tirar a roupa da máquina')).toBeTruthy();
    expect(within(later).getByText('20:00')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Administração' })).toBeNull();
    expect(screen.queryByRole('region', { name: /Remédios|Alimentação/ })).toBeNull();
    // Quem não é admin nem pergunta.
    expect(calls.some((call) => call.url.endsWith('/server/status'))).toBe(false);
  });

  it('a admin vê o aviso do backup', async () => {
    open(anaMe);
    expect(within(await card('Administração')).getByText('O backup de hoje falhou')).toBeTruthy();
  });

  it('marca como feita e desfaz', async () => {
    open(brunoMe);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Feita: Levar o lixo reciclável' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await vi.waitFor(() => expect(patches()).toHaveLength(2));
    expect(await patches()[1]!.json()).toEqual({ done_at: null });
    expect(await screen.findByRole('checkbox', { name: 'Feita: Levar o lixo reciclável' })).toBeTruthy();
  });

  it('a que repete é marcada pela ocorrência, e "Desfazer" apaga a conclusão', async () => {
    tasks = [{ ...trash, recurrence: { freq: 'weekly', interval: 1 } }];
    open(brunoMe);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Feita: Levar o lixo reciclável' }));
    // A linha sai e o "Desfazer" aparece sem esperar a casa.
    expect(screen.queryByRole('checkbox', { name: 'Feita: Levar o lixo reciclável' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));
    await vi.waitFor(() => expect(calls.some((call) => call.method === 'DELETE')).toBe(true));
    const sent = calls.find((call) => call.method === 'POST')!;
    expect(await sent.json()).toEqual({ task_id: trash.id, occurrence_date: '2027-06-10', skipped: false });
    expect(await screen.findByRole('checkbox', { name: 'Feita: Levar o lixo reciclável' })).toBeTruthy();
  });

  it('se a situação do servidor falhar, o resto do Hoje aparece', async () => {
    broken = '/server/status';
    open(anaMe);
    expect(within(await card('Tarefas de hoje')).getByText('Levar o lixo reciclável')).toBeTruthy();
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Administração' })).toBeNull();
  });

  it('"Só eu" fica guardado, e sem nada meu os cartões dizem que não há nada', async () => {
    open(anaMe);
    await card('Tarefas de hoje');
    fireEvent.click(screen.getByRole('button', { name: 'Só eu' }));
    expect(within(await card('Tarefas de hoje')).getByText('Nenhuma tarefa para hoje.')).toBeTruthy();
    expect(localStorage.getItem('lar.today.scope')).toBe('mine');
  });

  it('sem nada, os cartões continuam, cada um com o seu botão', async () => {
    tasks = [];
    reminders = [];
    open(brunoMe);
    const agenda = await card('Agenda de hoje');
    expect(within(agenda).getByText('Nada para hoje. Aproveite a tarde.')).toBeTruthy();
    expect(screen.getByText('Nada pra hoje.')).toBeTruthy();
    expect(within(agenda).queryByRole('button', { name: /Ver tudo/ })).toBeNull();
    expect(within(await card('Tarefas de hoje')).getByText('Nenhuma tarefa para hoje.')).toBeTruthy();
    expect(within(await card('Lembretes de hoje')).getByText('Nenhum lembrete para hoje.')).toBeTruthy();
    expect(within(await card('Compras')).getByText('Nada para comprar.')).toBeTruthy();
    expect(within(await card('Próximos dias')).getByText('Semana livre por enquanto.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Próximas tarefas' })).toBeNull();
    for (const [name, kind] of [
      ['Novo evento', 'event'],
      ['Nova tarefa', 'task'],
      ['Novo lembrete', 'reminder'],
      ['Item de compras', 'item'],
    ]) {
      fireEvent.click(screen.getByRole('button', { name }));
      expect(links.add).toHaveBeenLastCalledWith(kind, undefined);
    }
  });

  it('sem tarefa hoje, mostra a de amanhã, que dá para adiantar e desfazer', async () => {
    const sign: Task = { id: id(41), title: 'Assinar a agenda escolar', assignee_person_id: ana.id, due_date: '2027-06-11' };
    tasks = [sign];
    localStorage.setItem('lar.today.scope', 'mine');
    open(anaMe);
    const next = await card('Próximas tarefas');
    expect(within(next).getByText('amanhã · Ana')).toBeTruthy();
    fireEvent.click(within(next).getByRole('checkbox', { name: 'Feita: Assinar a agenda escolar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await vi.waitFor(() => expect(patches()).toHaveLength(2));
    expect(await patches()[1]!.json()).toEqual({ done_at: null });
    expect(within(await card('Próximas tarefas')).getByText('Assinar a agenda escolar')).toBeTruthy();
  });

  it('o aniversário dos próximos dias abre a Agenda naquele dia', async () => {
    // Critério 11, com a Clara da família de exemplo.
    vi.setSystemTime(new Date('2027-07-15T15:00:00Z'));
    people = [ana, bruno, { ...person(3, 'Clara'), birth_date: '2017-07-21' }];
    open(anaMe);
    const coming = await card('Próximos dias');
    expect(within(coming).getByRole('img', { name: 'qua, 21/07' })).toBeTruthy();
    fireEvent.click(within(coming).getByRole('button', { name: 'Aniversário de Clara · 10 anos' }));
    expect(links.agenda).toHaveBeenCalledWith(undefined, '2027-07-21');
  });

  it('se os itens das listas não vierem, Compras não diz que não há nada', async () => {
    broken = '/items';
    vi.stubGlobal('fetch', ((real) => async (request: Request) =>
      new URL(request.url).pathname.endsWith('/lists')
        ? Response.json([{ id: id(60), name: 'Mercado', kind: 'shopping', archived: false, position: 1 }])
        : real(request))(fetch));
    open(brunoMe);
    await card('Tarefas de hoje');
    expect(screen.queryByRole('region', { name: 'Compras' })).toBeNull();
  });

  it('as linhas e o "Adicionar" levam aos módulos', async () => {
    open(brunoMe);
    fireEvent.click(await screen.findByRole('button', { name: 'Levar o lixo reciclável' }));
    expect(links.tasks).toHaveBeenCalledWith(trash.id);
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Documento' }));
    expect(links.add).toHaveBeenCalledWith('document', undefined);
  });

  it('a criança não tem filtro nem "Adicionar"', async () => {
    open({ ...brunoMe, role: 'child' });
    await card('Tarefas de hoje');
    expect(within(await card('Compras')).getByText('Nada para comprar.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Adicionar|Novo|Nova|Item de compras/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Só eu' })).toBeNull();
  });
});
