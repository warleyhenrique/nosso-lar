// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgendaScreen } from '../src/agenda';
import type { Event, EventException, Person, Tag } from '../src/api';

const clara: Person = { id: 'p1', name: 'Clara', nickname: 'Clara', lives_here: true, color: 'person.3' };
const school: Tag = { id: 't1', name: 'escola', color: 'pastel-peach', builtin: true };

/** Quinta, 10/06/2027, 12:00 na casa. */
const NOW = new Date('2027-06-10T15:00:00Z');

const swim: Event = {
  id: 'e1',
  title: 'Natação da Clara',
  all_day: false,
  starts_at: '2027-06-09T20:00:00.000Z',
  ends_at: '2027-06-09T21:00:00.000Z',
  timezone: 'America/Sao_Paulo',
  participant_ids: [clara.id],
  recurrence: { freq: 'weekly', interval: 1, byweekday: ['we', 'fr'] },
};

let events: Event[];
let exceptions: EventException[];
let people: Person[];
let tasks: object[];
let calls: Request[];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
  localStorage.clear();
  calls = [];
  events = [swim];
  exceptions = [];
  people = [clara];
  tasks = [];
  HTMLDialogElement.prototype.showModal ??= function () {
    this.open = true;
  };
  vi.stubGlobal('fetch', async (request: Request) => {
    calls.push(request.clone());
    const path = new URL(request.url).pathname;
    if (request.method === 'DELETE') return new Response(null, { status: 204 });
    if (request.method !== 'GET') return Response.json({ id: 'new', title: 'x' }, { status: 201 });
    if (path.endsWith('/events')) return Response.json(events);
    if (path.endsWith('/event-exceptions')) return Response.json(exceptions);
    if (path.endsWith('/tags')) return Response.json([school]);
    if (path.endsWith('/people')) return Response.json(people);
    if (path.endsWith('/tasks')) return Response.json(tasks);
    return Response.json([]);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const open = async () => {
  render(<AgendaScreen onExpired={() => {}} />);
  await screen.findByRole('heading', { name: 'Agenda' });
  fireEvent.click(screen.getByRole('button', { name: 'Semana' }));
};
const sent = (method: string) => calls.filter((call) => call.method === method);

describe('Agenda na web', () => {
  it('o dia no mês e o cabeçalho da semana têm área de toque de 44 px', async () => {
    render(<AgendaScreen onExpired={() => {}} />);
    await screen.findByRole('heading', { name: 'Agenda' });
    const days = () => screen.getAllByRole('button', { name: /Novo evento em/ });
    for (const day of days()) expect(day.className).toContain('before:-inset-1');
    fireEvent.click(screen.getByRole('button', { name: 'Semana' }));
    for (const day of days()) expect(day.className).toContain('before:-inset-1');
  });

  it('a semana mostra a natação na quarta e na sexta', async () => {
    await open();
    expect(screen.getByRole('button', { name: 'Natação da Clara, quarta, 09/06' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Natação da Clara, sexta, 11/06' })).toBeTruthy();
  });

  it('apagar uma ocorrência pergunta quais, e "Só este" grava uma exceção cancelada', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Natação da Clara, sexta, 11/06' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apagar' }));
    const dialog = screen.getByRole('dialog', { name: 'Apagar quais?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apagar' }));
    await vi.waitFor(() => expect(sent('POST')).toHaveLength(1));
    expect(await sent('POST')[0]!.json()).toEqual({ event_id: 'e1', occurrence_date: '2027-06-11', cancelled: true });
  });

  it('um novo evento vai com o título e o horário de São Paulo', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Novo evento' }));
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Reunião de pais' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await vi.waitFor(() => expect(sent('POST')).toHaveLength(1));
    expect(await sent('POST')[0]!.json()).toMatchObject({
      title: 'Reunião de pais',
      starts_at: '2027-06-10T12:00:00.000Z',
      ends_at: '2027-06-10T13:00:00.000Z',
    });
  });

  it('o filtro sem resultado diz de quem é e deixa tirar', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'escola' }));
    expect(screen.getByText('Nada de escola nesta semana.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tirar filtro' })).toBeTruthy();
  });

  it('no fim de um mês curto, diz por que não há "Este e os próximos"', async () => {
    events = [
      {
        ...swim,
        starts_at: '2027-05-31T20:00:00.000Z',
        ends_at: '2027-05-31T21:00:00.000Z',
        recurrence: { freq: 'monthly', interval: 1 },
      },
    ];
    vi.setSystemTime(new Date('2027-06-30T15:00:00Z'));
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Natação da Clara, quarta, 30/06' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apagar' }));
    const dialog = screen.getByRole('dialog', { name: 'Apagar quais?' });
    expect(within(dialog).queryByLabelText('Este e os próximos')).toBeNull();
    expect(within(dialog).getByText(/fim de um mês curto/)).toBeTruthy();
  });

  it('o aniversário aparece no mês sem nenhum evento, e só se lê', async () => {
    events = [];
    people = [{ ...clara, birth_date: '2017-07-21' }];
    render(<AgendaScreen onExpired={() => {}} />);
    await screen.findByRole('heading', { name: 'Agenda' });
    fireEvent.click(screen.getByRole('button', { name: 'Próximo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Aniversário de Clara · 10 anos, quarta, 21/07' }));
    expect(screen.getByText('Calculado do nascimento. Para mudar, edite Clara em Família.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Apagar' })).toBeNull();
  });

  it('a grade mostra a tarefa na linha de quem faz, e dela se vai para Tarefas', async () => {
    tasks = [{ id: 'k1', title: 'Arrumar a mochila', assignee_person_id: clara.id, due_date: '2027-06-10' }];
    const openTask = vi.fn();
    render(<AgendaScreen onExpired={() => {}} onOpenTask={openTask} />);
    await screen.findByRole('heading', { name: 'Agenda' });
    fireEvent.click(screen.getByRole('button', { name: 'Semana' }));
    const row = within(screen.getByRole('table', { name: 'Semana' })).getByRole('row', { name: /Clara/ });
    fireEvent.click(within(row).getByRole('button', { name: 'Tarefa: Arrumar a mochila, quinta, 10/06' }));
    expect(screen.getByRole('article', { name: 'Tarefa: Arrumar a mochila' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir em Tarefas' }));
    expect(openTask).toHaveBeenCalledWith('k1');
  });

  it('sem eventos, o convite para marcar', async () => {
    events = [];
    await open();
    expect(screen.getByText('Nada marcado')).toBeTruthy();
  });
});

describe('Agenda: evento de consulta ou exame (F2.2)', () => {
  const visit = (extra: Partial<Event>): Event => ({
    id: 'v1',
    title: 'Compromisso · Ana',
    all_day: false,
    starts_at: '2027-06-11T17:00:00.000Z',
    ends_at: '2027-06-11T18:00:00.000Z',
    timezone: 'America/Sao_Paulo',
    health_person_id: 'p-ana',
    ...extra,
  });

  it('critérios 1 e 6: o mascarado é só o horário, sem editar, apagar nem avisar', async () => {
    events = [visit({})];
    await open();
    fireEvent.click(screen.getByRole('button', { name: /Compromisso · Ana, sexta, 11\/06/ }));
    expect(screen.getByText(/só o horário aparece/)).toBeTruthy();
    for (const name of ['Editar', 'Apagar', 'Abrir consulta', 'Abrir exame']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(screen.queryByText('Avisar antes')).toBeNull();
  });

  it('critérios 2 e 3: o completo abre a consulta e não se edita pela agenda', async () => {
    events = [visit({ title: 'Consulta · Dra. Marta', source_kind: 'appointment', source_id: 'a1', location: 'Clínica Bem-Estar' })];
    const opened: unknown[] = [];
    render(<AgendaScreen onExpired={() => {}} onOpenVisit={(target) => opened.push(target)} />);
    await screen.findByRole('heading', { name: 'Agenda' });
    fireEvent.click(screen.getByRole('button', { name: 'Semana' }));
    fireEvent.click(screen.getByRole('button', { name: /Consulta · Dra. Marta, sexta, 11\/06/ }));
    expect(screen.getByText('Clínica Bem-Estar')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Apagar' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir consulta' }));
    expect(opened).toEqual([{ personId: 'p-ana', kind: 'appointment', id: 'a1' }]);
  });
});
