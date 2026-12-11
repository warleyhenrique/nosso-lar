// @vitest-environment happy-dom
// Carteira de vacinação na web (F2.3): critérios 1, 3 e 7 de docs/modulos/saude.md.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HealthScreen } from '../src/health';
import { PrintVaccines } from '../src/health-print';

const clara = { id: 'p-clara', name: 'Clara Souza', birth_date: '2017-07-21', lives_here: true, guardian_user_ids: ['u-ana'] };
const doses = [
  { id: 'd-bcg', person_id: 'p-clara', vaccine: 'BCG', dose_label: 'dose única', calendar_key: 'bcg', due_on: '2017-07-21', applied_on: '2017-07-22', lot: 'L1' },
  { id: 'd-hpv', person_id: 'p-clara', vaccine: 'HPV', dose_label: 'dose única', calendar_key: 'hpv', due_on: '2026-07-21' },
  { id: 'd-den', person_id: 'p-clara', vaccine: 'Dengue', dose_label: '1ª dose', calendar_key: 'dengue-1', due_on: '2027-07-21' },
];
let calls: Request[];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2027-06-10T15:00:00Z'));
  HTMLDialogElement.prototype.showModal ??= function () {
    this.open = true;
  };
  window.print = vi.fn();
  calls = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    calls.push(request.clone());
    const { pathname } = new URL(request.url);
    if (request.method !== 'GET') return Response.json(doses[1], { status: 200 });
    if (pathname.endsWith('/health/people')) return Response.json([{ person_id: 'p-clara', access: 'full', needs_guardian: false }]);
    if (pathname.endsWith('/people/p-clara/vaccinations')) return Response.json(doses);
    if (pathname.endsWith('/people')) return Response.json([clara]);
    if (pathname.endsWith('/emergency-card')) return Response.json({ id: 'c', person_id: 'p-clara', emergency_contacts: [], without_login: false });
    if (pathname.endsWith('/health-profile')) return Response.json({ id: 'h', person_id: 'p-clara' });
    return Response.json([]);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function openTab() {
  render(<HealthScreen onExpired={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: /Clara/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Vacinas' }));
  return screen.findByRole('table', { name: 'Vacinas de Clara' });
}

describe('carteira', () => {
  it('mostra as situações e filtra as atrasadas', async () => {
    const table = await openTab();
    for (const text of ['aplicada em 22/07/2017', 'atrasada', 'prevista para 21/07']) expect(within(table).getByText(text)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Atrasadas' }));
    expect(screen.queryByText('Dengue')).toBeNull();
    expect(screen.getByText('HPV')).toBeTruthy();
  });
  it('registrar a aplicação grava o dia de hoje e o local', async () => {
    const table = await openTab();
    fireEvent.click(within(table).getByText('atrasada'));
    const form = await screen.findByRole('form', { name: 'Registrar aplicação' });
    fireEvent.change(within(form).getByLabelText('Local'), { target: { value: 'Posto' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(1));
    expect(await calls.find((call) => call.method === 'PATCH')!.json()).toEqual({ applied_on: '2027-06-10', place: 'Posto' });
  });
});

describe('critério 7: impressão', () => {
  it('traz aplicadas, próximas e a frase de conferência', async () => {
    render(<PrintVaccines personId="p-clara" onExpired={() => {}} />);
    await screen.findByRole('table', { name: 'Aplicadas' });
    const next = screen.getByRole('table', { name: 'Próximas doses' });
    expect(within(next).getByText('21/07/2026 (atrasada)')).toBeTruthy();
    expect(screen.getByText('Conferir com o posto ou o pediatra. O Nosso Lar não substitui a carteira oficial.')).toBeTruthy();
    await waitFor(() => expect(window.print).toHaveBeenCalledOnce());
  });
});
