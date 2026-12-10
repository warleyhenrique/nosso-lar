// Regras puras de Consultas e exames na web (F2.2, docs/modulos/saude.md).
import { describe, expect, it } from 'vitest';
import type { Appointment, Exam, HealthPersonAccess, Person, User } from '../src/api';
import {
  appointmentChanges,
  appointmentDraftOf,
  appointmentTitle,
  examChanges,
  examDraftOf,
  examProblem,
  examsByStatus,
  healthEventKind,
  healthRecipients,
  inUseText,
  noAppointments,
  noExams,
  requestedChip,
  requestedDays,
  splitAppointments,
  visitOf,
  visitsUsing,
  whenOf,
} from '../src/visit-rules';

const NOW = new Date('2027-06-10T15:00:00Z');
const appt = (id: string, starts_at: string, extra: Partial<Appointment> = {}): Appointment => ({
  id,
  person_id: 'p-davi',
  starts_at,
  ...extra,
});

describe('critério 9: as consultas da criança, em ordem', () => {
  it('as próximas da mais perto para a mais longe; o histórico da mais nova para a mais velha', () => {
    const list = [
      appt('a', '2027-05-01T12:00:00Z'),
      appt('b', '2027-07-20T12:00:00Z'),
      appt('c', '2027-06-18T12:30:00Z'),
      appt('d', '2027-06-01T12:00:00Z'),
    ];
    const { upcoming, past } = splitAppointments(list, NOW);
    expect(upcoming.map((one) => one.id)).toEqual(['c', 'b']);
    expect(past.map((one) => one.id)).toEqual(['d', 'a']);
  });
  it('os estados vazios dizem de quem é', () => {
    expect(noAppointments('Davi')).toBe('Nenhuma consulta de Davi ainda.');
    expect(noExams('Davi')).toBe('Nenhum exame de Davi ainda.');
  });
  it('o título do evento traz o profissional, nunca o motivo', () => {
    expect(appointmentTitle({ name: 'Dra. Marta Lima' })).toBe('Consulta · Dra. Marta Lima');
    expect(appointmentTitle()).toBe('Consulta');
  });
  it('a hora aparece na hora de casa', () => {
    expect(whenOf('2027-06-18T12:30:00Z')).toBe('18/06/2027 09:30');
  });
});

describe('critério 4: mudar a hora manda só o horário', () => {
  it('de 14:00 para 15:00 só vai starts_at', () => {
    const before = appointmentDraftOf(appt('a', '2027-06-22T17:00:00Z', { reason: 'rotina' }));
    expect(before.time).toBe('14:00');
    const changes = appointmentChanges(before, { ...before, time: '15:00' });
    expect(Object.keys(changes)).toEqual(['starts_at']);
    expect(changes.starts_at).toBe('2027-06-22T18:00:00.000Z');
  });
  it('apagar o motivo manda null; sem mudança, nada', () => {
    const before = appointmentDraftOf(appt('a', '2027-06-22T17:00:00Z', { reason: 'rotina', professional_id: 'x' }));
    expect(appointmentChanges(before, { ...before, reason: ' ' })).toEqual({ reason: null });
    expect(appointmentChanges(before, { ...before, professionalId: '' })).toEqual({ professional_id: null });
    expect(appointmentChanges(before, before)).toEqual({});
  });
});

const exam = (extra: Partial<Exam>): Exam => ({ id: 'e', person_id: 'p-ana', name: 'hemograma', status: 'requested', ...extra });

describe('exames: estados, chip e saída de "Agendado"', () => {
  it('agrupa por estado na ordem do fluxo e esconde grupo vazio', () => {
    const groups = examsByStatus([
      exam({ id: '1', status: 'done' }),
      exam({ id: '2', status: 'requested' }),
      exam({ id: '3', status: 'done' }),
    ]);
    expect(groups.map((group) => group.status)).toEqual(['requested', 'done']);
    expect(groups[1]!.exams).toHaveLength(2);
  });
  it('chip só para "Pedido" com mais de 30 dias', () => {
    const at = (day: string) => requestedDays(exam({ requested_on: day }), NOW);
    expect(at('2027-05-11')).toBeNull(); // 30 dias
    expect(at('2027-05-10')).toBe(31);
    expect(at('2027-04-29')).toBe(42);
    expect(requestedDays(exam({ status: 'done', requested_on: '2027-01-01' }), NOW)).toBeNull();
    expect(requestedDays(exam({}), NOW)).toBeNull();
    expect(requestedChip(42)).toBe('pedido há 42 dias');
  });
  it('critério 8: voltar para "Pedido" manda a data como null; "Feito" a mantém', () => {
    const before = examDraftOf(exam({ status: 'scheduled', scheduled_at: '2027-06-18T10:00:00Z' }));
    expect(examChanges(before, { ...before, status: 'requested' })).toEqual({ status: 'requested', scheduled_at: null });
    expect(examChanges(before, { ...before, status: 'done' })).toEqual({ status: 'done' });
  });
  it('agendar exige dia e hora; sem nome também é recusado', () => {
    const draft = examDraftOf(exam({}));
    expect(examProblem({ ...draft, status: 'scheduled' })).toBe('Escolha o dia e a hora do exame agendado.');
    expect(examProblem({ ...draft, name: ' ' })).toBe('Escreva o nome do exame.');
    expect(examProblem({ ...draft, status: 'scheduled', date: '2027-06-18' })).toBe('');
  });
});

describe('critérios 1 a 3 e 6: o evento de saúde na agenda', () => {
  const access: HealthPersonAccess[] = [
    { person_id: 'p-ana', access: 'card', needs_guardian: false },
    { person_id: 'p-davi', access: 'full', needs_guardian: false },
  ];
  it('sem health_person_id é evento comum', () => {
    expect(healthEventKind({}, access)).toBeNull();
  });
  it('Bruno (só ficha da Ana) vê mascarado: não edita, não avisa', () => {
    expect(healthEventKind({ health_person_id: 'p-ana' }, access)).toBe('masked');
  });
  it('quem vê a saúde da pessoa (Ana na sua, os dois no Davi) vê completo', () => {
    expect(healthEventKind({ health_person_id: 'p-davi' }, access)).toBe('full');
    expect(healthEventKind({ health_person_id: 'p-ana', source_kind: 'appointment' }, [])).toBe('full');
  });
  it('o evento completo aponta para a consulta ou o exame', () => {
    expect(visitOf({ health_person_id: 'p-ana', source_kind: 'exam', source_id: 'x' })).toEqual({
      personId: 'p-ana',
      kind: 'exam',
      id: 'x',
    });
    expect(visitOf({ health_person_id: 'p-ana' })).toBeNull();
  });
  it('quem pode ser avisado: o adulto, só ele; a criança, os responsáveis', () => {
    const users = [
      { id: 'u-ana', person_id: 'p-ana' },
      { id: 'u-bruno', person_id: 'p-bruno' },
    ] as User[];
    const ana = { id: 'p-ana', name: 'Ana', lives_here: true } as Person;
    const davi = { id: 'p-davi', name: 'Davi', birth_date: '2020-03-15', lives_here: true, guardian_user_ids: ['u-ana', 'u-bruno'] } as Person;
    expect(healthRecipients(ana, users, [ana], NOW).map((user) => user.id)).toEqual(['u-ana']);
    expect(healthRecipients(davi, users, [ana, davi], NOW).map((user) => user.id)).toEqual(['u-ana', 'u-bruno']);
  });
});

describe('profissional em uso (409)', () => {
  it('diz em quais consultas e exames', () => {
    const uses = visitsUsing(
      'm',
      [appt('a', '2027-06-18T12:30:00Z', { professional_id: 'm' }), appt('b', '2027-06-19T12:30:00Z')],
      [exam({ requested_by_professional_id: 'm', name: 'urina' })],
    );
    expect(uses).toEqual(['consulta de 18/06/2027', 'exame urina']);
    expect(inUseText('Dra. Marta', uses)).toContain('consulta de 18/06/2027, exame urina');
    expect(inUseText('Dra. Marta', [])).toContain('em uso');
  });
});
