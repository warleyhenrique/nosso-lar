// Quando cada lembrete toca e o que a tela mostra (docs/07-lembretes.md). As mesmas regras do app
// (ReminderRules.kt); os casos de contract/fixtures/reminders.json testam os dois.
import { HOME_ZONE } from './agenda-rules';
import type {
  DocumentType,
  Dose,
  Event,
  Medication,
  Vaccination,
  EventException,
  FamilyDocument,
  Group,
  Person,
  Reminder,
  ReminderAck,
  ReminderCreate,
  ReminderFields,
  Task,
  TaskCompletion,
  User,
} from './api';
import { doseState, medicationMoments } from './medication-rules';
import { pendingDate } from './vaccine-rules';
import { documentName, expiringText, noticeOf, peopleText } from './document-rules';
import { shownName } from './people';
import { addDays, expand, instantOf, occurrences, sameRule, wallOf } from './recurrence';
import type { Recurrence } from './recurrence';

export const DAY_MINUTES = 1440;
const ALL_DAY_MORNING = -480;
const ALL_DAY_EVE = 360;
/** A hora do aviso de uma tarefa sem hora. */
const TASK_TIME = '09:00';
/** A validade avisa N dias antes e no dia, a esta hora. */
const EXPIRY_TIME = '09:00';
const PAST_DAYS = 30;
export const PAST_TIME = 'Esse horário já passou. Escolha outro.';

export type ReminderData = {
  reminders: Reminder[];
  acks: ReminderAck[];
  events: Event[];
  exceptions: EventException[];
  tasks: Task[];
  completions: TaskCompletion[];
  documents?: FamilyDocument[];
  /** As doses das pessoas dos avisos de vacina. */
  vaccinations?: Vaccination[];
  /** Os remédios das pessoas dos lembretes de remédio, e as doses deles. */
  medications?: Medication[];
  doses?: Dose[];
  documentTypes?: DocumentType[];
  people?: Person[];
};

/** Uma ocorrência: `key` é o `occurrence_at`, e `at` a hora em que o celular toca. */
export type Firing = { reminder: Reminder; key: string; at: string; title: string; date?: string };
export type Line = Firing & { status?: 'feito' | 'dispensado' | 'tomado' | 'não tomou'; missed?: boolean };

export function eventLead(lead: number, allDay: boolean): number {
  if (allDay && lead !== ALL_DAY_MORNING && lead !== ALL_DAY_EVE) {
    return lead < DAY_MINUTES ? ALL_DAY_MORNING : ALL_DAY_EVE;
  }
  if (!allDay && lead === ALL_DAY_MORNING) return 0;
  if (!allDay && lead === ALL_DAY_EVE) return DAY_MINUTES;
  return lead;
}

export const taskLead = (lead: number): number => (lead < DAY_MINUTES ? 0 : DAY_MINUTES);

export const eventLeadOptions = (allDay: boolean): [number, string][] =>
  allDay
    ? [
        [ALL_DAY_MORNING, 'No dia às 08:00'],
        [ALL_DAY_EVE, '1 dia antes às 18:00'],
      ]
    : [
        [0, 'Na hora'],
        [10, '10 min antes'],
        [30, '30 min antes'],
        [60, '1 h antes'],
        [DAY_MINUTES, '1 dia antes'],
        [2 * DAY_MINUTES, '2 dias antes'],
      ];

export const TASK_LEAD_OPTIONS: [number, string][] = [
  [0, 'No prazo'],
  [DAY_MINUTES, '1 dia antes'],
];

const minutesBefore = (instant: string, minutes: number) =>
  new Date(Date.parse(instant) - minutes * 60_000).toISOString();

type Moment = { key: string; at: string; title: string; date?: string };

function manualMoments(reminder: Reminder, from: string, to: string, phoneZone: string): Moment[] {
  const title = reminder.title ?? '';
  if (reminder.fires_at) {
    const at = new Date(reminder.fires_at).toISOString();
    return [{ key: at, at, title }];
  }
  const { recurrence, start_date: start, time_of_day: time } = reminder;
  if (!recurrence || !start || !time) return [];
  const first = addDays(wallOf(from, phoneZone).date, -1);
  const last = addDays(wallOf(to, phoneZone).date, 1);
  const moments: Moment[] = [];
  for (const date of occurrences(recurrence, start)) {
    if (date > last) break;
    if (date < first) continue;
    // A chave é a hora da casa; o toque, a hora do lugar onde o celular está.
    const key = instantOf(date, time, reminder.timezone);
    moments.push({ key, at: instantOf(date, time, phoneZone), title, date });
  }
  return moments;
}

function eventMoments(reminder: Reminder, data: ReminderData, from: string, to: string): Moment[] {
  const event = data.events.find((one) => one.id === reminder.linked_id);
  if (!event) return [];
  const lead = eventLead(reminder.lead_minutes ?? 0, event.all_day);
  // Folga dos dois lados: o aviso sai até 2 dias antes do evento.
  const first = addDays(wallOf(from, event.timezone).date, -3);
  const last = addDays(wallOf(to, event.timezone).date, 3);
  return expand(event, data.exceptions, first, last).map((instance) => {
    const anchor = instance.allDay ? instantOf(instance.start, '00:00', event.timezone) : instance.start;
    const at = minutesBefore(anchor, lead);
    return { key: at, at, title: instance.title, date: instance.date };
  });
}

function taskMoments(reminder: Reminder, data: ReminderData, to: string): Moment[] {
  const task = data.tasks.find((one) => one.id === reminder.linked_id);
  if (!task?.due_date || (!task.recurrence && task.done_at)) return [];
  let dates = [task.due_date];
  if (task.recurrence) {
    const marked = new Set(
      data.completions.filter((one) => one.task_id === task.id).map((one) => one.occurrence_date),
    );
    const last = addDays(wallOf(to, reminder.timezone).date, 2);
    dates = [];
    for (const date of occurrences(task.recurrence, task.due_date)) {
      if (date > last) break;
      if (!marked.has(date)) dates.push(date);
    }
  }
  const lead = taskLead(reminder.lead_minutes ?? 0);
  return dates.map((date) => {
    const at = minutesBefore(instantOf(date, task.due_time?.slice(0, 5) ?? TASK_TIME, reminder.timezone), lead);
    return { key: at, at, title: task.title, date };
  });
}

/** O aviso de vacina toca uma vez, às 09:00 do dia previsto (ADR 0042). */
function vaccineMoments(reminder: Reminder, data: ReminderData): Moment[] {
  const all = data.vaccinations ?? [];
  const dose = all.find((one) => one.id === reminder.linked_id);
  const date = dose && pendingDate(dose, all);
  if (!date) return [];
  const at = instantOf(date, EXPIRY_TIME, reminder.timezone);
  const person = data.people?.find((one) => one.id === dose.person_id);
  return [{ key: at, at, title: `${vaccineNotice(dose, person)} hoje`, date }];
}

/** "Dengue · 1ª dose de Clara". */
export const vaccineNotice = (dose: Vaccination, person: Person | undefined): string =>
  [dose.vaccine, dose.dose_label].filter(Boolean).join(' · ') + (person ? ` de ${shownName(person)}` : '');

function expiryMoments(reminder: Reminder, data: ReminderData): Moment[] {
  if (reminder.linked_kind === 'vaccination') return vaccineMoments(reminder, data);
  const document = data.documents?.find((one) => one.id === reminder.linked_id);
  if (!document?.expires_on) return [];
  const expires = document.expires_on;
  const types = data.documentTypes ?? [];
  const owners = document.person_ids.flatMap((id) => data.people?.find((one) => one.id === id) ?? []);
  const name = documentName(document, types) + (owners.length ? ` de ${peopleText(owners.map(shownName))}` : '');
  return [noticeOf(document, types), 0].map((before) => {
    const at = instantOf(addDays(expires, -before), EXPIRY_TIME, reminder.timezone);
    return { key: at, at, title: `${name} ${expiringText(before)}`, date: expires };
  });
}

/** Os horários saem do remédio; sem ele (não se vê, ou foi apagado), nada toca. */
function remedyMoments(reminder: Reminder, data: ReminderData, from: string, to: string, zone: string): Moment[] {
  const medication = data.medications?.find((one) => one.id === reminder.linked_id);
  return medication ? medicationMoments(medication, from, to, zone) : [];
}

/** As ocorrências de um lembrete que tocam entre `from` e `to`, pausado ou não. */
export function firingsOf(
  reminder: Reminder,
  data: ReminderData,
  from: string,
  to: string,
  phoneZone: string,
): Firing[] {
  const moments =
    reminder.origin === 'event'
      ? eventMoments(reminder, data, from, to)
      : reminder.origin === 'task'
        ? taskMoments(reminder, data, to)
        : reminder.origin === 'expiry'
          ? expiryMoments(reminder, data)
          : reminder.origin === 'medication'
            ? remedyMoments(reminder, data, from, to, phoneZone)
            : manualMoments(reminder, from, to, phoneZone);
  const [start, end] = [Date.parse(from), Date.parse(to)];
  return moments
    .filter(({ at }) => Date.parse(at) >= start && Date.parse(at) <= end)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .map((moment) => ({ reminder, ...moment }));
}

/** "Feito" de qualquer um, ou "Dispensar" de quem olha. A dose olha também o registro dela. */
function statusOf(firing: Firing, data: ReminderData, userId: string, now: Date): Pick<Line, 'status' | 'missed'> {
  if (firing.reminder.origin === 'medication') {
    const { state } = doseState(
      data.doses ?? [],
      data.acks,
      firing.reminder.linked_id!,
      firing.reminder.id,
      firing.key,
      now,
    );
    if (state === 'missed') return { missed: true };
    if (state === 'open') return {};
    return { status: state === 'taken' ? 'tomado' : state === 'skipped' ? 'não tomou' : 'feito' };
  }
  const mine = data.acks.filter(
    (ack) =>
      ack.reminder_id === firing.reminder.id &&
      Date.parse(ack.occurrence_at) === Date.parse(firing.key) &&
      (ack.action === 'done' || ack.user_id === userId),
  );
  if (mine.some((ack) => ack.action === 'done')) return { status: 'feito' };
  return mine.length ? { status: 'dispensado' } : {};
}

export type Listing = {
  today: Line[];
  tomorrow: Line[];
  week: Line[];
  /** Os manuais que só tocam depois dos 7 dias. */
  later: Line[];
  paused: Reminder[];
};

const shown = (data: ReminderData, userId: string, onlyMine: boolean) =>
  data.reminders.filter((one) => !onlyMine || one.recipient_user_ids.includes(userId));

function lines(
  data: ReminderData,
  userId: string,
  onlyMine: boolean,
  from: string,
  to: string,
  zone: string,
  now: Date,
): Line[] {
  return shown(data, userId, onlyMine)
    .filter((one) => one.active)
    .flatMap((reminder) => firingsOf(reminder, data, from, to, zone))
    .map((firing) => ({ ...firing, ...statusOf(firing, data, userId, now) }))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

const startOf = (date: string, zone: string) => instantOf(date, '00:00', zone);
const endBefore = (date: string, zone: string) => new Date(Date.parse(startOf(date, zone)) - 1).toISOString();

export function listing(data: ReminderData, userId: string, now: Date, zone: string, onlyMine: boolean): Listing {
  const today = wallOf(now.toISOString(), zone).date;
  const to = endBefore(addDays(today, 8), zone);
  const all = lines(data, userId, onlyMine, startOf(today, zone), to, zone, now);
  const day = (line: Line) => wallOf(line.at, zone).date;
  const here = new Set(all.map((line) => line.reminder.id));
  const far = new Date(Date.parse(to) + 400 * 86_400_000).toISOString();
  const later = shown(data, userId, onlyMine)
    .filter((one) => one.active && one.origin === 'manual' && !here.has(one.id))
    .flatMap((reminder) => firingsOf(reminder, data, to, far, zone).slice(0, 1))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const items = new Set([...data.events, ...data.tasks, ...(data.documents ?? []), ...(data.vaccinations ?? [])].map((one) => one.id));
  return {
    today: all.filter((line) => day(line) === today),
    tomorrow: all.filter((line) => day(line) === addDays(today, 1)),
    week: all.filter((line) => day(line) > addDays(today, 1)),
    later,
    // O de um item que este usuário não vê não aparece.
    paused: shown(data, userId, onlyMine).filter(
      (one) => !one.active && (one.origin === 'manual' || items.has(one.linked_id!)),
    ),
  };
}

/** Os últimos 30 dias, do mais novo para o mais antigo. */
export function past(data: ReminderData, userId: string, now: Date, zone: string, onlyMine: boolean): Line[] {
  const today = wallOf(now.toISOString(), zone).date;
  const from = startOf(addDays(today, -PAST_DAYS), zone);
  return lines(data, userId, onlyMine, from, endBefore(today, zone), zone, now).reverse();
}

/** O lembrete que este usuário criou para o item. */
export const ownReminder = (reminders: Reminder[], itemId: string | undefined, userId: string): Reminder | undefined =>
  reminders.find((one) => !!itemId && one.linked_id === itemId && one.created_by === userId);

/** O que gravar no aviso de um item. `lead` nulo é "Não avisar". */
export type Warn = { lead: number | null; recipients: string[]; touched?: boolean };
export type WarnChange =
  | { kind: 'create'; fields: ReminderCreate }
  | { kind: 'update'; id: string; fields: ReminderFields }
  | { kind: 'delete'; id: string };

const sameIds = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join();

/** `fresh`: o item é novo (ou a série nova de "Este e os próximos"), e o aviso também. */
export function warnChange(
  existing: Reminder | undefined,
  kind: 'event' | 'task',
  itemId: string,
  { lead, recipients }: Warn,
  fresh = false,
): WarnChange | null {
  if (lead === null || !recipients.length) return existing && !fresh ? { kind: 'delete', id: existing.id } : null;
  if (!existing || fresh) {
    return {
      kind: 'create',
      fields: {
        origin: kind,
        linked_kind: kind,
        linked_id: itemId,
        lead_minutes: lead,
        recipient_user_ids: recipients,
      },
    };
  }
  const fields: ReminderFields = {
    ...(existing.lead_minutes !== lead && { lead_minutes: lead }),
    ...(!sameIds(existing.recipient_user_ids, recipients) && { recipient_user_ids: recipients }),
  };
  return Object.keys(fields).length ? { kind: 'update', id: existing.id, fields } : null;
}

const activeUsers = (users: User[], personIds: string[]) =>
  users.filter((user) => user.active !== false && personIds.includes(user.person_id)).map((user) => user.id);

/** Avisados de partida do evento: quem criou e os participantes com acesso. */
export const eventRecipients = (creator: string, participantIds: string[], users: User[]): string[] => [
  ...new Set([creator, ...activeUsers(users, participantIds)]),
];

/** Avisados de partida da tarefa: quem criou e quem faz (sem acesso, os responsáveis). */
export function taskRecipients(
  creator: string,
  personId: string,
  groupId: string,
  people: Person[],
  groups: Group[],
  users: User[],
): string[] {
  const doers = personId ? [personId] : (groups.find((one) => one.id === groupId)?.member_person_ids ?? []);
  const theirs = doers.flatMap((id) => {
    const own = activeUsers(users, [id]);
    if (own.length) return own;
    const guardians = people.find((one) => one.id === id)?.guardian_user_ids ?? [];
    return guardians.filter((guardian) => users.some((user) => user.id === guardian && user.active !== false));
  });
  return [...new Set([creator, ...theirs])];
}

function nameOf(userId: string, me: string, users: User[], people: Person[]): string {
  if (userId === me) return 'você';
  const personId = users.find((user) => user.id === userId)?.person_id;
  const person = people.find((one) => one.id === personId);
  return person ? shownName(person) : 'outra pessoa';
}

const joined = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`;

/** "avisa você e Bruno". */
export const warnsText = (recipients: string[], me: string, users: User[], people: Person[]): string =>
  `avisa ${joined([...recipients].sort((a, b) => Number(a !== me) - Number(b !== me)).map((id) => nameOf(id, me, users, people)))}`;

/** "Toca no seu celular e no de Bruno". */
export function ringsText(recipients: string[], me: string, users: User[], people: Person[]): string {
  if (!recipients.length) return 'Escolha quem avisar.';
  const others = recipients.filter((id) => id !== me).map((id) => nameOf(id, me, users, people));
  if (!others.length) return 'Toca no seu celular';
  return recipients.includes(me)
    ? `Toca no seu celular e no de ${joined(others)}`
    : `Toca no celular de ${joined(others)}`;
}

/**
 * "Este e os próximos" cria outro evento, e o aviso criado por outra pessoa fica no antigo. O que
 * dizer a quem dividiu a série; vazio quando não há o que dizer.
 */
export function leftBehind(
  reminders: Reminder[],
  eventId: string,
  me: string,
  users: User[],
  people: Person[],
): string {
  const others = reminders
    .filter((one) => one.linked_id === eventId && one.active && one.created_by && one.created_by !== me)
    .map((one) => one.created_by!);
  const names = [...new Set(others)].map((id) => nameOf(id, me, users, people));
  if (!names.length) return '';
  const [subject, verb] =
    names.length === 1 ? ['O aviso criado por', 'não passou'] : ['Os avisos criados por', 'não passaram'];
  return `${subject} ${joined(names)} ${verb} para a série nova. Se precisar, crie o aviso de novo.`;
}

/** O formulário do lembrete manual. Horários de São Paulo. */
export type ManualDraft = {
  title: string;
  subjectId: string;
  date: string;
  time: string;
  repeat: Recurrence | null;
  recipients: string[];
};

export function manualDraft(reminder: Reminder): ManualDraft {
  const once = reminder.fires_at ? wallOf(reminder.fires_at, HOME_ZONE) : null;
  return {
    title: reminder.title ?? '',
    subjectId: reminder.subject_person_id ?? '',
    date: once?.date ?? reminder.start_date ?? '',
    time: once?.time ?? reminder.time_of_day ?? '',
    repeat: once ? null : (reminder.recurrence ?? null),
    recipients: reminder.recipient_user_ids,
  };
}

const whenChanged = (before: ManualDraft | null, after: ManualDraft) =>
  !before || before.date !== after.date || before.time !== after.time || !sameRule(before.repeat, after.repeat);

export function manualProblem(before: ManualDraft | null, after: ManualDraft, now: Date): string {
  if (!after.title.trim()) return 'Dê um título.';
  if (!after.date || !after.time) return 'Escolha o dia e a hora.';
  if (!after.recipients.length) return 'Escolha quem avisar.';
  if (after.repeat && occurrences(after.repeat, after.date).next().done) return 'Essa repetição não tem nenhuma data.';
  const gone = Date.parse(instantOf(after.date, after.time, HOME_ZONE)) <= now.getTime();
  return !after.repeat && whenChanged(before, after) && gone ? PAST_TIME : '';
}

const whenFields = (draft: ManualDraft): ReminderFields =>
  draft.repeat
    ? { fires_at: null, time_of_day: draft.time, start_date: draft.date, recurrence: draft.repeat }
    : { fires_at: instantOf(draft.date, draft.time, HOME_ZONE), time_of_day: null, start_date: null, recurrence: null };

export function createFields(draft: ManualDraft): ReminderCreate {
  const when = Object.fromEntries(Object.entries(whenFields(draft)).filter(([, value]) => value !== null));
  return {
    origin: 'manual',
    title: draft.title.trim(),
    ...(draft.subjectId && { subject_person_id: draft.subjectId }),
    recipient_user_ids: draft.recipients,
    ...when,
  } as ReminderCreate;
}

/** Só o que mudou. */
export function changedFields(before: ManualDraft, after: ManualDraft): ReminderFields {
  return {
    ...(before.title !== after.title.trim() && { title: after.title.trim() }),
    ...(before.subjectId !== after.subjectId && { subject_person_id: after.subjectId || null }),
    ...(!sameIds(before.recipients, after.recipients) && { recipient_user_ids: after.recipients }),
    ...(whenChanged(before, after) && whenFields(after)),
  };
}
