// @vitest-environment happy-dom
// Consultas e exames na web (F2.2): critérios 4, 5, 7, 8 e 9 e o 409 do profissional em uso.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HealthScreen } from '../src/health';

const davi = { id: 'p-davi', name: 'Davi Souza', birth_date: '2020-03-15', lives_here: true, guardian_user_ids: ['u-ana'] };
const marta = { id: 'm1', name: 'Dra. Marta Lima', specialty: 'Pediatra', person_ids: ['p-davi'] };
const card = { id: 'c', person_id: 'p-davi', emergency_contacts: [], without_login: false };

let appointments: object[];
let exams: object[];
let calls: Request[];
let attachments: object[];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2027-06-10T15:00:00Z'));
  HTMLDialogElement.prototype.showModal ??= function () {
    this.open = true;
  };
  calls = [];
  attachments = [];
  appointments = [
    { id: 'a1', person_id: 'p-davi', professional_id: 'm1', starts_at: '2027-06-18T12:30:00Z', reason: 'rotina', event_id: 'ev1' },
    { id: 'a0', person_id: 'p-davi', starts_at: '2027-05-02T12:00:00Z', reason: 'febre' },
  ];
  exams = [
    { id: 'x1', person_id: 'p-davi', name: 'urina', status: 'requested', requested_on: '2027-04-29' },
    { id: 'x2', person_id: 'p-davi', name: 'hemograma', status: 'result_received' },
  ];
  vi.stubGlobal('fetch', async (request: Request) => {
    calls.push(request.clone());
    const { pathname } = new URL(request.url);
    if (request.method === 'DELETE' && pathname.includes('/health-professionals/')) {
      return Response.json({ error: 'in_use' }, { status: 409 });
    }
    if (request.method === 'DELETE') return new Response(null, { status: 204 });
    if (request.method !== 'GET') return Response.json({ id: 'a1', person_id: 'p-davi', starts_at: '2027-06-18T12:30:00Z' }, { status: 200 });
    if (pathname.endsWith('/health/people')) return Response.json([{ person_id: 'p-davi', access: 'full', needs_guardian: false }]);
    if (pathname.endsWith('/people/p-davi/appointments')) return Response.json(appointments);
    if (pathname.endsWith('/people/p-davi/exams')) return Response.json(exams);
    if (pathname.endsWith('/people')) return Response.json([davi]);
    if (pathname.endsWith('/emergency-card')) return Response.json(card);
    if (pathname.endsWith('/health-profile')) return Response.json({ id: 'h', person_id: 'p-davi' });
    if (pathname.endsWith('/health-professionals')) return Response.json([marta]);
    if (pathname.endsWith('/attachments')) return Response.json(attachments);
    if (pathname.includes('/access-log')) {
      return Response.json([{ user_id: 'u-ana', device_name: 'Pixel da Ana', at: '2027-06-10T14:00:00Z', action: 'opened', attachment_name: 'hemograma.pdf' }]);
    }
    if (pathname.endsWith('/users')) return Response.json([{ id: 'u-ana', person_id: 'p-ana', active: true }]);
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
  fireEvent.click(await screen.findByRole('button', { name: /Davi/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Consultas e exames' }));
  await screen.findByRole('table', { name: 'Consultas de Davi' });
}
const sent = (method: string) => calls.filter((call) => call.method === method);

describe('critério 9: as consultas do Davi', () => {
  it('lista Próximas e Histórico, e os exames por estado com o chip do pedido antigo', async () => {
    await openTab();
    const table = screen.getByRole('table', { name: 'Consultas de Davi' });
    expect(within(table).getByText('Próximas')).toBeTruthy();
    expect(within(table).getByText('Histórico')).toBeTruthy();
    const rows = within(table).getAllByRole('row').map((row) => row.textContent);
    expect(rows.findIndex((text) => text?.includes('18/06/2027 09:30'))).toBeLessThan(rows.findIndex((text) => text?.includes('02/05/2027')));
    const exams = screen.getByRole('table', { name: 'Exames de Davi' });
    expect(within(exams).getByText('pedido há 42 dias')).toBeTruthy();
    expect(within(exams).getByText('Resultado recebido', { selector: 'th' })).toBeTruthy();
  });
});

describe('critério 4: mudar a hora', () => {
  it('o PATCH leva só o novo horário', async () => {
    await openTab();
    fireEvent.click(screen.getByText('18/06/2027 09:30'));
    const form = await screen.findByRole('form', { name: 'Editar consulta' });
    fireEvent.change(within(form).getByLabelText('Hora'), { target: { value: '10:30' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(sent('PATCH')).toHaveLength(1));
    expect(await sent('PATCH')[0]!.json()).toEqual({ starts_at: '2027-06-18T13:30:00.000Z' });
    expect(new URL(sent('PATCH')[0]!.url).pathname).toContain('/appointments/a1');
  });
});

describe('critério 5: apagar a consulta', () => {
  it('confirmar faz o DELETE e a lista recarrega', async () => {
    await openTab();
    fireEvent.click(screen.getByText('18/06/2027 09:30'));
    fireEvent.click(await screen.findByRole('button', { name: 'Apagar consulta' }));
    expect(screen.getByText(/o evento da agenda, os lembretes dele e os arquivos somem/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Apagar' }));
    await waitFor(() => expect(sent('DELETE')).toHaveLength(1));
    expect(new URL(sent('DELETE')[0]!.url).pathname).toContain('/appointments/a1');
  });
});

describe('critério 7: o resultado do exame e o "Quem abriu"', () => {
  it('o exame mostra quem abriu (nome, celular e hora) e os arquivos vêm pelo dono', async () => {
    attachments = [{ id: 'f1', owner_kind: 'exam', owner_id: 'x2', blob_id: 'a'.repeat(64), name: 'hemograma.pdf', position: 0, mime: 'application/pdf', size: 1000 }];
    await openTab();
    fireEvent.click(screen.getByText('hemograma'));
    await screen.findByText('hemograma.pdf', { selector: 'span' });
    expect(screen.getByRole('button', { name: 'Abrir' })).toBeTruthy();
    await screen.findByText(/Pixel da Ana/);
    expect(calls.some((call) => new URL(call.url).pathname.endsWith('/attachments') && call.url.includes('owner_id=x2'))).toBe(true);
    expect(calls.some((call) => new URL(call.url).pathname.endsWith('/exams/x2/access-log'))).toBe(true);
  });
});

describe('critério 8: o exame volta para "Pedido"', () => {
  it('manda scheduled_at null junto com o estado', async () => {
    exams = [{ id: 'x3', person_id: 'p-davi', name: 'raio-x', status: 'scheduled', scheduled_at: '2027-06-18T10:00:00Z' }];
    await openTab();
    fireEvent.click(screen.getByText('raio-x'));
    const form = await screen.findByRole('form', { name: 'Editar exame' });
    fireEvent.change(within(form).getByLabelText('Situação'), { target: { value: 'requested' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(sent('PATCH')).toHaveLength(1));
    expect(await sent('PATCH')[0]!.json()).toEqual({ status: 'requested', scheduled_at: null });
  });
});

describe('profissional em uso', () => {
  it('o 409 diz em quais consultas ele está', async () => {
    render(<HealthScreen onExpired={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: /Davi/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Apagar Dra. Marta Lima' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Apagar' }));
    await screen.findByText(/está em uso: consulta de 18\/06\/2027/);
  });
});
