// Regras dos remédios (F2.4, docs/modulos/saude.md e docs/07-lembretes.md).
import { describe, expect, it } from 'vitest';
import type { Dose, Medication, ReminderAck } from '../src/api';
import {
  canMark,
  doseState,
  doubleText,
  draftOfMedication,
  END_BEFORE_START,
  intervalWarning,
  isOver,
  medicationChanges,
  medicationCreate,
  medicationMoments,
  medicationProblem,
  medicationRecipients,
  NEEDS_TIME,
} from '../src/medication-rules';

const med = (fields: Partial<Medication> = {}): Medication => ({
  id: 'm1',
  person_id: 'p1',
  name: 'Amoxicilina',
  dose: '250 mg',
  times: ['07:00', '15:00'],
  as_needed: false,
  starts_on: '2027-06-10',
  ends_on: '2027-06-16',
  continuous: false,
  ...fields,
});
const KEY = '2027-06-10T18:00:00.000Z';
const dose = (fields: Partial<Dose>): Dose => ({
  id: 'd1',
  medication_id: 'm1',
  scheduled_at: KEY,
  status: 'taken',
  by_user_id: 'ana',
  at: '2027-06-10T18:02:00.000Z',
  ...fields,
});
const state = (doses: Dose[], now: string, acks: ReminderAck[] = []) =>
  doseState(doses, acks, 'm1', 'r1', KEY, new Date(now)).state;

describe('situação da dose', () => {
  it('critério 3: sem registro aos 30 minutos fica esquecida', () => {
    expect(state([], '2027-06-10T18:29:00Z')).toBe('open');
    expect(state([], '2027-06-10T18:30:00Z')).toBe('missed');
  });

  it('fecha por dose tomada, não tomada ou marca; a esquecida da casa não fecha', () => {
    const later = '2027-06-10T20:00:00Z';
    expect(state([dose({})], later)).toBe('taken');
    expect(state([dose({ status: 'skipped' })], later)).toBe('skipped');
    expect(state([], later, [{ reminder_id: 'r1', occurrence_at: KEY, action: 'done' } as ReminderAck])).toBe('done');
    expect(state([dose({ status: 'missed' })], '2027-06-10T18:01:00Z')).toBe('missed');
    // O "Tomei" atrasado vale sobre a esquecida.
    expect(state([dose({ status: 'missed' }), dose({ id: 'd2' })], later)).toBe('taken');
  });

  it('critério 5: dois "Tomei" aparecem os dois', () => {
    const taken = [dose({}), dose({ id: 'd2', by_user_id: 'bruno', at: '2027-06-10T18:05:00.000Z' })];
    expect(doubleText(KEY, taken, (id) => (id === 'ana' ? 'Ana' : 'Bruno'))).toBe(
      'Duas doses das 15:00: Ana às 15:02 e Bruno às 15:05',
    );
  });

  it('critério 7: dar antes do intervalo mínimo avisa', () => {
    const needed = med({ as_needed: true, times: [], min_interval_hours: 6 });
    const given = [dose({ scheduled_at: undefined, at: '2027-06-10T18:00:00.000Z' })];
    expect(intervalWarning(needed, given, new Date('2027-06-10T20:00:00Z'))).toBe(
      'Faz 2 h da última. O intervalo é de 6 h.',
    );
    expect(intervalWarning(needed, given, new Date('2027-06-11T00:00:00Z'))).toBe('');
  });

  it('critério 10: tomar atrasado não move o horário seguinte', () => {
    const moments = medicationMoments(med(), '2027-06-10T00:00:00Z', '2027-06-11T00:00:00Z', 'America/Sao_Paulo');
    expect(moments.filter((one) => one.date === '2027-06-10').map((one) => one.key)).toEqual(['2027-06-10T10:00:00.000Z', KEY]);
  });

  it('encerrado ou com o fim passado sai de "Em uso"', () => {
    expect(isOver(med(), '2027-06-16')).toBe(false);
    expect(isOver(med(), '2027-06-17')).toBe(true);
    expect(isOver(med({ ended_at: KEY }), '2027-06-10')).toBe(true);
    expect(isOver(med({ continuous: true, ends_on: undefined }), '2030-01-01')).toBe(false);
  });
});

describe('formulário', () => {
  const draft = () => draftOfMedication(med(), '2027-06-10', ['ana']);

  it('pede horário, fim depois do início e alguém para avisar', () => {
    expect(medicationProblem({ ...draft(), times: [''] })).toBe(NEEDS_TIME);
    expect(medicationProblem({ ...draft(), endsOn: '2027-06-09' })).toBe(END_BEFORE_START);
    expect(medicationProblem({ ...draft(), endsOn: '2027-06-10' })).toBe('');
    expect(medicationProblem({ ...draft(), recipients: [] })).toBe('Escolha quem avisar.');
  });

  it('manda só o que mudou, e "se precisar" tira os horários', () => {
    expect(medicationChanges(draft(), draft())).toEqual({});
    expect(medicationChanges(draft(), { ...draft(), asNeeded: true, interval: '6' })).toEqual({
      times: [],
      as_needed: true,
      min_interval_hours: 6,
    });
    expect(medicationChanges(draft(), { ...draft(), continuous: true })).toEqual({ continuous: true, ends_on: null });
    expect(medicationCreate('p1', { ...draft(), name: ' Dipirona ' })).toMatchObject({
      name: 'Dipirona',
      ends_on: '2027-06-16',
      recipient_user_ids: ['ana'],
    });
  });
});

describe('quem pode ser avisado e quando marcar', () => {
  const user = (id: string, person_id: string, role = 'member') => ({ id, person_id, role, active: true }) as never;
  const users = [user('u-ana', 'p-ana'), user('u-bruno', 'p-bruno'), user('u-davi', 'p-davi', 'child')];

  it('adulto sem login avisa os responsáveis (ADR 0019)', () => {
    const helena = { id: 'p-helena', guardian_user_ids: ['u-ana'] } as never;
    expect(medicationRecipients(helena, users, 'u-bruno').map((one) => one.id)).toEqual(['u-ana']);
  });

  it('adulto com login avisa só ele, e a criança com usuário infantil, os responsáveis', () => {
    const ana = { id: 'p-ana' } as never;
    const davi = { id: 'p-davi', guardian_user_ids: ['u-ana', 'u-bruno'] } as never;
    expect(medicationRecipients(ana, users, 'u-bruno').map((one) => one.id)).toEqual(['u-ana']);
    expect(medicationRecipients(davi, users, 'u-ana').map((one) => one.id)).toEqual(['u-ana', 'u-bruno']);
  });

  it('só deixa marcar a partir de 30 minutos antes', () => {
    const key = '2027-06-10T18:00:00.000Z';
    expect(canMark(key, new Date('2027-06-10T17:29:00.000Z'))).toBe(false);
    expect(canMark(key, new Date('2027-06-10T17:30:00.000Z'))).toBe(true);
  });
});
