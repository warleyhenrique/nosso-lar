// Regras puras de Consultas e exames na web (F2.2, docs/modulos/saude.md). Espelham o servidor,
// que decide de verdade.
import type {
  Appointment,
  AppointmentCreate,
  AppointmentFields,
  Event,
  Exam,
  ExamCreate,
  ExamFields,
  ExamStatus,
  HealthPersonAccess,
  HealthProfessional,
  Person,
  User,
} from './api';
import { HOME_ZONE } from './agenda-rules';
import { isChildAge } from './health-rules';
import { shownName } from './people';
import { addDays, instantOf, wallOf } from './recurrence';

export const EXAM_STATUS_NAMES: Record<ExamStatus, string> = {
  requested: 'Pedido',
  scheduled: 'Agendado',
  done: 'Feito',
  result_received: 'Resultado recebido',
};
export const EXAM_ORDER: ExamStatus[] = ['requested', 'scheduled', 'done', 'result_received'];

/** Passou disto, o pedido ganha o chip de atenção (sem lembrete automático). */
export const REQUESTED_ATTENTION_DAYS = 30;

export const noAppointments = (name: string) => `Nenhuma consulta de ${name} ainda.`;
export const noExams = (name: string) => `Nenhum exame de ${name} ainda.`;
export const RESULT_ASKED = 'Marcar o exame como "Resultado recebido"?';

/** "Consulta · Dra. Marta" ou só "Consulta": é o título do evento que a casa cria. */
export const appointmentTitle = (professional?: Pick<HealthProfessional, 'name'>): string =>
  professional ? `Consulta · ${professional.name}` : 'Consulta';

/** As próximas (da mais próxima para a mais longe) e o histórico (da mais nova para a mais velha). */
export function splitAppointments(list: Appointment[], now: Date): { upcoming: Appointment[]; past: Appointment[] } {
  const at = (one: Appointment) => Date.parse(one.starts_at);
  const upcoming = list.filter((one) => at(one) >= now.getTime()).sort((a, b) => at(a) - at(b));
  const past = list.filter((one) => at(one) < now.getTime()).sort((a, b) => at(b) - at(a));
  return { upcoming, past };
}

/** Os exames por estado, na ordem do fluxo; dentro do estado, o mais novo primeiro. */
export function examsByStatus(list: Exam[]): { status: ExamStatus; exams: Exam[] }[] {
  const key = (one: Exam) => one.scheduled_at ?? one.requested_on ?? '';
  return EXAM_ORDER.map((status) => ({
    status,
    exams: list.filter((one) => one.status === status).sort((a, b) => key(b).localeCompare(key(a))),
  })).filter((group) => group.exams.length);
}

const dayNumber = (date: string) => Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000);

/** Dias desde o pedido, só para exame ainda "Pedido" há mais de 30 dias; senão `null`. */
export function requestedDays(exam: Pick<Exam, 'status' | 'requested_on'>, now: Date): number | null {
  if (exam.status !== 'requested' || !exam.requested_on) return null;
  const days = dayNumber(wallOf(now.toISOString(), HOME_ZONE).date) - dayNumber(exam.requested_on);
  return days > REQUESTED_ATTENTION_DAYS ? days : null;
}
export const requestedChip = (days: number) => `pedido há ${days} dias`;

/** "22/06/2027 14:00", na hora de casa. */
export function whenOf(instant: string): string {
  const { date, time } = wallOf(instant, HOME_ZONE);
  return `${date.slice(8)}/${date.slice(5, 7)}/${date.slice(0, 4)} ${time}`;
}

// --- formulários ---

export interface AppointmentDraft {
  personId: string;
  professionalId: string;
  date: string;
  time: string;
  reason: string;
  notes: string;
}

export function newAppointmentDraft(personId: string, now: Date): AppointmentDraft {
  return { personId, professionalId: '', date: addDays(wallOf(now.toISOString(), HOME_ZONE).date, 1), time: '09:00', reason: '', notes: '' };
}

export function appointmentDraftOf(one: Appointment): AppointmentDraft {
  const { date, time } = wallOf(one.starts_at, HOME_ZONE);
  return {
    personId: one.person_id,
    professionalId: one.professional_id ?? '',
    date,
    time,
    reason: one.reason ?? '',
    notes: one.notes ?? '',
  };
}

export function appointmentProblem(draft: AppointmentDraft): string {
  return draft.date && draft.time ? '' : 'Escolha o dia e a hora da consulta.';
}

export const appointmentInstant = (draft: Pick<AppointmentDraft, 'date' | 'time'>) =>
  instantOf(draft.date, draft.time, HOME_ZONE);

export function appointmentCreate(draft: AppointmentDraft): AppointmentCreate {
  return {
    person_id: draft.personId,
    starts_at: appointmentInstant(draft),
    ...(draft.professionalId && { professional_id: draft.professionalId }),
    ...(draft.reason.trim() && { reason: draft.reason.trim() }),
    ...(draft.notes.trim() && { notes: draft.notes.trim() }),
  };
}

/** Só o que mudou, para não passar por cima do que outro celular mudou em outro campo. */
export function appointmentChanges(before: AppointmentDraft, after: AppointmentDraft): AppointmentFields {
  const fields: AppointmentFields = {};
  if (after.date !== before.date || after.time !== before.time) fields.starts_at = appointmentInstant(after);
  if (after.professionalId !== before.professionalId) fields.professional_id = after.professionalId || null;
  if (after.reason.trim() !== before.reason.trim()) fields.reason = after.reason.trim() || null;
  if (after.notes.trim() !== before.notes.trim()) fields.notes = after.notes.trim() || null;
  return fields;
}

export interface ExamDraft {
  personId: string;
  name: string;
  status: ExamStatus;
  professionalId: string;
  appointmentId: string;
  date: string;
  time: string;
  requestedOn: string;
  lab: string;
}

export const newExamDraft = (personId: string): ExamDraft => ({
  personId,
  name: '',
  status: 'requested',
  professionalId: '',
  appointmentId: '',
  date: '',
  time: '07:00',
  requestedOn: '',
  lab: '',
});

export function examDraftOf(one: Exam): ExamDraft {
  const when = one.scheduled_at ? wallOf(one.scheduled_at, HOME_ZONE) : { date: '', time: '07:00' };
  return {
    personId: one.person_id,
    name: one.name,
    status: one.status,
    professionalId: one.requested_by_professional_id ?? '',
    appointmentId: one.appointment_id ?? '',
    date: when.date,
    time: when.time,
    requestedOn: one.requested_on ?? '',
    lab: one.lab ?? '',
  };
}

export function examProblem(draft: ExamDraft): string {
  if (!draft.name.trim()) return 'Escreva o nome do exame.';
  if (draft.status === 'scheduled' && (!draft.date || !draft.time)) return 'Escolha o dia e a hora do exame agendado.';
  return '';
}

const examInstant = (draft: ExamDraft) => (draft.date && draft.time ? instantOf(draft.date, draft.time, HOME_ZONE) : undefined);

export function examCreate(draft: ExamDraft): ExamCreate {
  const at = examInstant(draft);
  return {
    person_id: draft.personId,
    name: draft.name.trim(),
    status: draft.status,
    ...(draft.professionalId && { requested_by_professional_id: draft.professionalId }),
    ...(draft.appointmentId && { appointment_id: draft.appointmentId }),
    // "Pedido" não tem data (spec); nos outros estados a data é opcional, menos em "Agendado".
    ...(at && draft.status !== 'requested' && { scheduled_at: at }),
    ...(draft.requestedOn && { requested_on: draft.requestedOn }),
    ...(draft.lab.trim() && { lab: draft.lab.trim() }),
  };
}

/** Só o que mudou. Voltar para "Pedido" tira a data; "Feito" e "Resultado recebido" a mantêm. */
export function examChanges(before: ExamDraft, after: ExamDraft): ExamFields {
  const fields: ExamFields = {};
  if (after.name.trim() !== before.name.trim()) fields.name = after.name.trim();
  if (after.status !== before.status) fields.status = after.status;
  if (after.professionalId !== before.professionalId) fields.requested_by_professional_id = after.professionalId || null;
  if (after.appointmentId !== before.appointmentId) fields.appointment_id = after.appointmentId || null;
  if (after.requestedOn !== before.requestedOn) fields.requested_on = after.requestedOn || null;
  if (after.lab.trim() !== before.lab.trim()) fields.lab = after.lab.trim() || null;
  if (after.status === 'requested') {
    if (before.date) fields.scheduled_at = null;
  } else if (after.date !== before.date || after.time !== before.time) {
    fields.scheduled_at = examInstant(after) ?? null;
  } else if (after.status === 'scheduled' && before.status !== 'scheduled') {
    fields.scheduled_at = examInstant(after) ?? null;
  }
  return fields;
}

// --- agenda ---

export type HealthEventKind = 'full' | 'masked' | null;

/**
 * O evento de saúde, para quem olha. `null`: evento comum. `masked`: "Compromisso · [nome]", sem
 * editar, sem avisar. `full`: abre a consulta ou o exame. O servidor já mascara; isto só decide a tela.
 */
export function healthEventKind(event: Pick<Event, 'health_person_id' | 'source_kind'>, access: HealthPersonAccess[]): HealthEventKind {
  if (!event.health_person_id) return null;
  if (event.source_kind) return 'full';
  return access.find((one) => one.person_id === event.health_person_id)?.access === 'full' ? 'full' : 'masked';
}

export function visitOf(event: Pick<Event, 'health_person_id' | 'source_kind' | 'source_id'>) {
  return event.health_person_id && event.source_kind && event.source_id
    ? { personId: event.health_person_id, kind: event.source_kind, id: event.source_id }
    : null;
}
type EventTarget = NonNullable<ReturnType<typeof visitOf>>;
/** O remédio não tem evento na agenda: quem pede é o lembrete dele. */
export type VisitTarget = Omit<EventTarget, 'kind'> & { kind: EventTarget['kind'] | 'medication' };

/** Quem pode ser avisado: o adulto, só ele; a criança, os responsáveis dela (ADR 0019). */
export function healthRecipients(person: Person, users: User[], people: Person[], today: Date): User[] {
  const adult = !isChildAge(person.birth_date, today);
  if (adult) return users.filter((user) => user.person_id === person.id);
  return users.filter((user) => person.guardian_user_ids?.includes(user.id) ?? false);
}

// --- profissional em uso ---

export function visitsUsing(professionalId: string, appointments: Appointment[], exams: Exam[]): string[] {
  return [
    ...appointments.filter((one) => one.professional_id === professionalId).map((one) => `consulta de ${whenOf(one.starts_at).slice(0, 10)}`),
    ...exams.filter((one) => one.requested_by_professional_id === professionalId).map((one) => `exame ${one.name}`),
  ];
}
export const inUseText = (name: string, uses: string[]) =>
  uses.length
    ? `${name} está em uso: ${uses.join(', ')}. Mude ou apague ${uses.length > 1 ? 'esses registros' : 'esse registro'} antes.`
    : `${name} está em uso por uma consulta ou exame e não pode ser apagado.`;

/** Para o título do quadro: a pessoa do registro. */
export const personLabel = (people: Person[], id: string) => {
  const one = people.find((person) => person.id === id);
  return one ? shownName(one) : 'Pessoa da família';
};
