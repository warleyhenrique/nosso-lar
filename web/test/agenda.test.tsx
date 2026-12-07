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
let calls: Request[];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
  localStorage.clear();
  calls = [];
  events = [swim];
  exceptions = [];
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
    if (path.endsWith('/people')) return Response.json([clara]);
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
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar' }));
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

  it('sem eventos, o convite para marcar', async () => {
    events = [];
    await open();
    expect(screen.getByText('Nada marcado')).toBeTruthy();
  });
});
