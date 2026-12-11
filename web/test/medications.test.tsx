// @vitest-environment happy-dom
// Remédios na web (F2.4): critérios 6, 8 e 9 de docs/modulos/saude.md.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '../src/api';
import { HealthScreen } from '../src/health';
import { RemindersScreen } from '../src/reminders';

const davi = { id: 'p-davi', name: 'Davi Souza', nickname: 'Davi', birth_date: '2022-01-10', lives_here: true, guardian_user_ids: ['u-ana', 'u-bruno'] };
const people = [davi, { id: 'p-ana', name: 'Ana', lives_here: true }, { id: 'p-bruno', name: 'Bruno', lives_here: true }];
const users = [
  { id: 'u-ana', person_id: 'p-ana', login: 'ana', role: 'admin', active: true },
  { id: 'u-bruno', person_id: 'p-bruno', login: 'bruno', role: 'member', active: true },
];
const medication = {
  id: 'm1',
  person_id: 'p-davi',
  name: 'Amoxicilina',
  dose: '250 mg',
  times: ['07:00', '15:00'],
  as_needed: false,
  starts_on: '2027-06-08',
  ends_on: '2027-06-16',
  continuous: false,
  recipient_user_ids: ['u-ana', 'u-bruno'],
};
const reminder = {
  id: 'r1',
  origin: 'medication',
  linked_kind: 'medication',
  linked_id: 'm1',
  subject_person_id: 'p-davi',
  timezone: 'America/Sao_Paulo',
  active: true,
  recipient_user_ids: ['u-ana', 'u-bruno'],
  created_by: 'u-ana',
};
const taken = { id: 'd1', medication_id: 'm1', scheduled_at: '2027-06-10T10:00:00.000Z', status: 'taken', by_user_id: 'u-bruno', at: '2027-06-10T10:12:00.000Z' };
const me = { user_id: 'u-ana', name: 'Ana', role: 'admin' } as Me;
let calls: Request[];
let locked: boolean;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  // 15:05 na casa: a dose das 15:00 está por tomar.
  vi.setSystemTime(new Date('2027-06-10T18:05:00Z'));
  HTMLDialogElement.prototype.showModal ??= function () {
    this.open = true;
  };
  calls = [];
  locked = false;
  vi.stubGlobal('fetch', async (request: Request) => {
    calls.push(request.clone());
    const { pathname } = new URL(request.url);
    if (request.method !== 'GET') return Response.json(medication, { status: request.method === 'POST' ? 201 : 200 });
    if (pathname.endsWith('/health/people')) return Response.json([{ person_id: 'p-davi', access: 'full', needs_guardian: false }]);
    if (pathname.endsWith('/people/p-davi/medications'))
      return locked ? Response.json({ error: 'health_locked' }, { status: 403 }) : Response.json([medication]);
    if (pathname.endsWith('/medications/m1/doses')) return Response.json([taken]);
    if (pathname.endsWith('/reminders')) return Response.json([reminder]);
    if (pathname.endsWith('/people')) return Response.json(people);
    if (pathname.endsWith('/users')) return Response.json(users);
    if (pathname.endsWith('/emergency-card'))
      return Response.json({ id: 'c', person_id: 'p-davi', emergency_contacts: [], without_login: false, medications: [{ name: 'Amoxicilina', dose: '250 mg' }] });
    if (pathname.endsWith('/health-profile')) return Response.json({ id: 'h', person_id: 'p-davi' });
    return Response.json([]);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const sent = (method: string) => calls.filter((call) => call.method === method);

async function openMedication() {
  render(<HealthScreen onExpired={() => {}} me="u-ana" />);
  fireEvent.click(await screen.findByRole('button', { name: /Davi/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Remédios' }));
  const table = await screen.findByRole('table', { name: 'Remédios de Davi' });
  fireEvent.click(within(table).getByText('Amoxicilina'));
  return screen.findByRole('region', { name: 'Doses de hoje' });
}

describe('remédios', () => {
  it('critério 9: a ficha mostra nome e dose', async () => {
    render(<HealthScreen onExpired={() => {}} me="u-ana" />);
    fireEvent.click(await screen.findByRole('button', { name: /Davi/ }));
    expect(await screen.findByText('Amoxicilina · 250 mg')).toBeTruthy();
  });

  it('"Tomei" e "Não tomou" gravam a dose do horário', async () => {
    const today = await openMedication();
    expect(within(today).getByText('Tomada às 07:12 por Bruno')).toBeTruthy();
    fireEvent.click(within(today).getByRole('button', { name: 'Tomei' }));
    await waitFor(() => expect(sent('POST')).toHaveLength(1));
    expect(new URL(sent('POST')[0]!.url).pathname).toMatch(/\/doses$/);
    expect(await sent('POST')[0]!.json()).toEqual({ medication_id: 'm1', scheduled_at: '2027-06-10T18:00:00.000Z', status: 'taken' });
  });

  it('apagar diz quantas doses vão junto e sugere encerrar', async () => {
    await openMedication();
    fireEvent.click(screen.getByRole('button', { name: 'Apagar' }));
    expect(screen.getByText('Apaga também as 1 doses registradas. Para guardar o histórico, use Encerrar.')).toBeTruthy();
  });

  it('critério 8: encerrar chama a casa', async () => {
    await openMedication();
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Encerrar' }));
    await waitFor(() => expect(sent('POST')).toHaveLength(1));
    expect(new URL(sent('POST')[0]!.url).pathname).toMatch(/\/medications\/m1\/end$/);
  });
});

describe('lembrete de remédio', () => {
  const open = (onOpenVisit = vi.fn()) =>
    render(
      <RemindersScreen me={me} onExpired={() => {}} onOpenAgenda={() => {}} onOpenTask={() => {}} onOpenVisit={onOpenVisit} />,
    );

  it('toma pela dose, sem pausar nem apagar, e abre o remédio', async () => {
    const visit = vi.fn();
    open(visit);
    fireEvent.click((await screen.findAllByRole('button', { name: /15:00.*Davi/ }))[0]!);
    for (const name of ['Feito', 'Pausar', 'Apagar']) expect(screen.queryByRole('button', { name })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir o remédio' }));
    expect(visit).toHaveBeenCalledWith({ personId: 'p-davi', kind: 'medication', id: 'm1' });
    fireEvent.click(screen.getByRole('button', { name: 'Não tomou' }));
    await waitFor(() => expect(sent('POST')).toHaveLength(1));
    expect(await sent('POST')[0]!.json()).toEqual({ medication_id: 'm1', scheduled_at: '2027-06-10T18:00:00.000Z', status: 'skipped' });
  });

  it('com a trava vencida, o remédio some e diz como ver', async () => {
    locked = true;
    open();
    expect(await screen.findByText('Confirme sua senha em Saúde para ver os avisos de vacina e de remédio.')).toBeTruthy();
    expect(screen.queryByText(/Amoxicilina/)).toBeNull();
  });
});
