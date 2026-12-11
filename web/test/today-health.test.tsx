// @vitest-environment happy-dom
// F2.5: critérios 1 a 5 de docs/modulos/saude.md. Os casos de contract/fixtures/today-health.json,
// os mesmos de TodayRulesTest.kt, e a tela.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '../src/api';
import { TasksScreen } from '../src/tasks';
import { TodayScreen } from '../src/today';
import type { TodayLinks } from '../src/today';
import { doseLines, healthNotices, noticeTask, todayOf } from '../src/today-rules';
import type { TodayData } from '../src/today-rules';
import { draftFields } from '../src/task-rules';
import { wallOf } from '../src/recurrence';

type Case = TodayData & {
  now: string;
  expected: { doses: string[][]; notices: { kind: string; source: string; title: string; tagged: boolean }[] };
};
const shared = JSON.parse(readFileSync(join(__dirname, '../../contract/fixtures/today-health.json'), 'utf8')) as Case;
const base = (): TodayData => ({
  ...structuredClone(shared),
  events: [],
  exceptions: [],
  tasks: [],
  completions: [],
  reminders: [],
  acks: [],
  documents: [],
  documentTypes: [],
  lists: [],
  groups: [],
  items: new Map(),
});
const NOW = new Date(shared.now);
const ZONE = 'America/Sao_Paulo';
const lines = (data: TodayData) =>
  doseLines(data, NOW, ZONE).map((line) => [wallOf(line.key, ZONE).time, line.person, line.state]);

describe('regras', () => {
  it('as doses começam na primeira em aberto ou esquecida', () => {
    expect(lines(base())).toEqual(shared.expected.doses);
  });

  it('com tudo registrado, ficam as três últimas', () => {
    const data = base();
    const key = (id: number, time: string) => ({
      id: `x${id}${time}`,
      medication_id: data.medications![id]!.id,
      scheduled_at: `2027-06-10T${time}:00.000Z`,
      status: 'taken' as const,
      at: `2027-06-10T${time}:00.000Z`,
    });
    data.doses = [key(0, '11:00'), key(0, '14:00'), key(0, '18:00'), key(1, '17:00')];
    expect(lines(data).map(([time]) => time)).toEqual(['11:00', '14:00', '15:00']);
  });

  it('um aviso por vacina e exame pedido há mais de 30 dias, com o título certo', () => {
    const data = base();
    const got = healthNotices(data, NOW).map((notice) => {
      const task = noticeTask(data, notice, NOW);
      return { kind: notice.kind, source: notice.sourceId, title: task.title, tagged: task.tagIds.length > 0 };
    });
    expect(got).toEqual(shared.expected.notices);
  });

  it('a tarefa leva o aviso de origem e quem cria como quem faz; com tarefa aberta, aponta para ela', () => {
    const data = base();
    const [vaccine] = healthNotices(data, NOW);
    const fields = draftFields(null, noticeTask(data, vaccine!, NOW));
    expect(fields).toMatchObject({ source_kind: 'vaccination', source_id: vaccine!.sourceId, assignee_person_id: data.people[0]!.id });
    data.tasks = [{ id: 't1', title: 'x', source_id: vaccine!.sourceId }];
    expect(healthNotices(data, NOW)[0]!.taskId).toBe('t1');
  });

  it('os avisos vêm depois dos documentos e antes das tarefas atrasadas, e ignoram "Só eu"', () => {
    const data = base();
    data.tasks = [{ id: 'late', title: 'velha', due_date: '2027-06-01' }];
    const kinds = todayOf(data, NOW, ZONE, false).alerts.map((alert) => alert.kind);
    expect(kinds.at(-1)).toBe('late');
    expect(kinds.slice(0, 2)).toEqual(['vaccination', 'vaccination']);
    expect(todayOf(data, NOW, ZONE, true).doses).toHaveLength(3);
  });
});

describe('Hoje na web', () => {
  const me = { user_id: shared.userId, person_id: shared.users[0]!.person_id, name: 'Ana', role: 'admin' } as Me;
  let links: TodayLinks;
  let sent: object[];
  let locked: boolean;
  let nobody: boolean;

  beforeEach(() => {
    vi.stubEnv('TZ', ZONE);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(NOW);
    localStorage.clear();
    sent = [];
    locked = false;
    nobody = false;
    links = {
      agenda: vi.fn(), tasks: vi.fn(), reminders: vi.fn(), lists: vi.fn(), documents: vi.fn(), vaccine: vi.fn(),
      health: vi.fn(), taskFrom: vi.fn(), add: vi.fn(),
    };
    vi.stubGlobal('fetch', async (request: Request) => {
      const path = new URL(request.url).pathname.replace('/api/v1', '');
      if (request.method === 'POST' && path === '/tasks') {
        sent.push((await request.json()) as object);
        return Response.json({ id: 'new', title: 'x' }, { status: 201 });
      }
      if (request.method === 'POST' && path === '/doses') {
        sent.push((await request.json()) as object);
        return Response.json({ id: 'new' }, { status: 201 });
      }
      if (path === '/health/people') {
        if (locked) return Response.json({ error: 'health_locked' }, { status: 403 });
        return Response.json(
          nobody
            ? []
            : shared.people.map((one) => ({ person_id: one.id, access: 'full', needs_guardian: false })),
        );
      }
      const [, personId, kind] = /^\/people\/([^/]+)\/(medications|vaccinations|exams)$/.exec(path) ?? [];
      if (kind) {
        const rows = { medications: shared.medications, vaccinations: shared.vaccinations, exams: shared.exams }[
          kind as 'exams'
        ]!;
        return Response.json(rows.filter((row) => row.person_id === personId));
      }
      const [, medicationId] = /^\/medications\/([^/]+)\/doses$/.exec(path) ?? [];
      if (medicationId) return Response.json(shared.doses!.filter((dose) => dose.medication_id === medicationId));
      if (path === '/people') return Response.json(shared.people);
      if (path === '/users') return Response.json(shared.users);
      if (path === '/tags') return Response.json(shared.tags);
      if (path === '/server/status') return Response.json({ alerts: [] });
      if (path === '/events') {
        // A consulta da Ana, como chega a quem não vê: mascarada pela casa (critério 1).
        return Response.json([
          { id: 'e1', title: 'Compromisso · Ana', all_day: false, starts_at: '2027-06-10T17:00:00.000Z', ends_at: '2027-06-10T18:00:00.000Z', timezone: ZONE },
        ]);
      }
      return Response.json([]);
    });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const open = () => render(<TodayScreen me={me} onExpired={() => {}} links={links} />);
  const card = (name: string) => screen.findByRole('region', { name });

  it('critério 1: as doses e "Compromisso · Ana"', async () => {
    open();
    expect(within(await card('Agenda de hoje')).getByText('Compromisso · Ana')).toBeTruthy();
    const remedies = await card('Remédios de hoje');
    expect(within(remedies).getByText('15:00 Amoxicilina 5 ml')).toBeTruthy();
  });

  it('critério 2: a esquecida em destaque, e "Tomei" grava', async () => {
    open();
    const remedies = await card('Remédios de hoje');
    const missed = within(remedies).getByText('Davi · Dose das 11:00 esquecida');
    expect(missed.className).toContain('text-error');
    fireEvent.click(within(remedies).getByRole('button', { name: 'Tomei: Amoxicilina 5 ml de Davi' }));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    // Sem `at`: a casa grava a hora real.
    expect(sent[0]).toEqual({
      medication_id: shared.medications![0]!.id,
      scheduled_at: '2027-06-10T14:00:00.000Z',
      status: 'taken',
    });
  });

  it('critérios 3 e 4: "Criar tarefa" leva o título e o aviso', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Criar tarefa: Vacina BCG de Clara atrasada' }));
    expect(links.taskFrom).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: 'Dar a dose de BCG de Clara', source: { kind: 'vaccination', id: shared.vaccinations![0]!.id } }),
    );
  });

  it('o formulário aberto pelo aviso salva a tarefa ligada a ele', async () => {
    const data = base();
    const [notice] = healthNotices(data, NOW);
    render(<TasksScreen me={me} onExpired={() => {}} startNew prefill={noticeTask(data, notice!, NOW)} />);
    const form = await screen.findByRole('form', { name: 'Nova tarefa' });
    expect(within(form).getByLabelText<HTMLInputElement>('Título').value).toBe('Dar a dose de BCG de Clara');
    fireEvent.submit(form);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ title: 'Dar a dose de BCG de Clara', source_kind: 'vaccination', source_id: notice!.sourceId });
  });

  it('critério 5: sem ninguém para ver, não há cartão', async () => {
    nobody = true;
    open();
    await card('Agenda de hoje');
    expect(screen.queryByRole('region', { name: 'Remédios de hoje' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Avisos' })).toBeNull();
  });

  it('com a trava vencida, a saúde some e o resto fica', async () => {
    locked = true;
    open();
    await card('Agenda de hoje');
    expect(screen.queryByRole('region', { name: 'Remédios de hoje' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
