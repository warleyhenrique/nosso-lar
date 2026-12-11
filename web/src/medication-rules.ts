// Regras puras dos remédios (F2.4, docs/modulos/saude.md e docs/07-lembretes.md). Espelham o app
// (MedicationRules.kt); os casos de contract/fixtures/reminders.json testam os dois.
import { HOME_ZONE } from './agenda-rules';
import type { Dose, Medication, MedicationCreate, MedicationFields, Person, ReminderAck, User } from './api';
import { addDays, instantOf, wallOf } from './recurrence';

/** O reforço, e quando a dose sem registro passa a "esquecida". */
export const FOLLOWUP_MINUTES = 30;

/** "Tomei" e "Não tomou" aparecem a partir daqui, para um toque errado não calar a dose da noite. */
export const EARLY_MINUTES = 30;
export const canMark = (key: string, now: Date): boolean => now.getTime() >= Date.parse(key) - EARLY_MINUTES * 60_000;

/**
 * Quem pode ser avisado, como a casa decide (ADR 0019): o usuário adulto da pessoa; sem ele, os
 * responsáveis; sem eles, quem está gravando.
 */
export function medicationRecipients(person: Person, users: User[], me: string): User[] {
  const adults = users.filter((user) => user.active && user.role !== 'child');
  const own = adults.filter((user) => user.person_id === person.id);
  if (own.length) return own;
  const guardians = adults.filter((user) => person.guardian_user_ids?.includes(user.id));
  return guardians.length ? guardians : adults.filter((user) => user.id === me);
}

export const NO_MEDICATIONS = 'Nenhum remédio em uso. Use + para registrar.';
export const NO_ENDED = 'Nenhum remédio encerrado.';
export const NO_DOSES = 'Nenhuma dose registrada nos últimos 30 dias.';
export const NEEDS_TIME = "Defina um horário ou marque 'se precisar'.";
export const END_BEFORE_START = 'O fim precisa ser depois do início.';

export type Moment = { key: string; at: string; title: string; date: string };

export const medicationTitle = (medication: Medication): string =>
  [medication.name, medication.dose].filter(Boolean).join(' ');

/**
 * Os horários de um remédio que tocam entre `from` e `to`: a chave é a hora da casa, e o toque, a hora
 * do lugar onde o celular está. "Se precisar" não toca; o encerrado, só o que veio antes.
 */
export function medicationMoments(medication: Medication, from: string, to: string, phoneZone: string): Moment[] {
  if (medication.as_needed || !medication.times.length) return [];
  const wide = [addDays(wallOf(from, phoneZone).date, -1), addDays(wallOf(to, phoneZone).date, 1)];
  const first = wide[0]! > medication.starts_on ? wide[0]! : medication.starts_on;
  const last = medication.ends_on && medication.ends_on < wide[1]! ? medication.ends_on : wide[1]!;
  const ended = medication.ended_at ? Date.parse(medication.ended_at) : null;
  const title = medicationTitle(medication);
  const moments: Moment[] = [];
  for (let date = first; date <= last; date = addDays(date, 1)) {
    for (const time of [...medication.times].sort()) {
      const key = instantOf(date, time, HOME_ZONE);
      if (ended !== null && Date.parse(key) >= ended) continue;
      moments.push({ key, at: instantOf(date, time, phoneZone), title, date });
    }
  }
  return moments;
}

export type DoseState = 'taken' | 'skipped' | 'done' | 'missed' | 'open';

/** As doses registradas daquele horário, da primeira para a última. */
export const dosesAt = (doses: Dose[], medicationId: string, key: string): Dose[] =>
  doses
    .filter(
      (dose) =>
        dose.medication_id === medicationId && !!dose.scheduled_at && Date.parse(dose.scheduled_at) === Date.parse(key),
    )
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

/**
 * Fechada por marca `done` ou por dose `taken` ou `skipped`. "Tomada" sai só da dose; a marca sem
 * dose (apagada do histórico) fecha sem hora.
 */
export function doseState(
  doses: Dose[],
  acks: ReminderAck[],
  medicationId: string,
  reminderId: string | undefined,
  key: string,
  now: Date,
): { state: DoseState; taken: Dose[] } {
  const here = dosesAt(doses, medicationId, key);
  const taken = here.filter((dose) => dose.status === 'taken');
  if (taken.length) return { state: 'taken', taken };
  if (here.some((dose) => dose.status === 'skipped')) return { state: 'skipped', taken };
  const done = acks.some(
    (ack) =>
      ack.reminder_id === reminderId && ack.action === 'done' && Date.parse(ack.occurrence_at) === Date.parse(key),
  );
  if (done) return { state: 'done', taken };
  const late = now.getTime() >= Date.parse(key) + FOLLOWUP_MINUTES * 60_000;
  return { state: late || here.some((dose) => dose.status === 'missed') ? 'missed' : 'open', taken };
}

const clock = (instant: string) => wallOf(instant, HOME_ZONE).time;

/** "Duas doses das 15:00: Ana às 15:02 e Bruno às 15:05". */
export function doubleText(key: string, taken: Dose[], nameOf: (userId: string | undefined) => string): string {
  if (taken.length < 2) return '';
  const each = taken.map((dose) => `${nameOf(dose.by_user_id)} às ${clock(dose.at)}`);
  const many = taken.length === 2 ? 'Duas' : String(taken.length);
  return `${many} doses das ${clock(key)}: ${each.slice(0, -1).join(', ')} e ${each.at(-1)}`;
}

/** A última dose dada, com horário ou não. */
export const lastTaken = (doses: Dose[], medicationId: string): Dose | undefined =>
  doses
    .filter((dose) => dose.medication_id === medicationId && dose.status === 'taken')
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];

/** "Faz 2 h da última. O intervalo é de 6 h.", ou vazio se já passou. */
export function intervalWarning(medication: Medication, doses: Dose[], now: Date): string {
  const last = lastTaken(doses, medication.id);
  const hours = medication.min_interval_hours;
  if (!hours || !last) return '';
  const minutes = Math.floor((now.getTime() - Date.parse(last.at)) / 60_000);
  if (minutes >= hours * 60) return '';
  const since = minutes < 60 ? `${Math.max(minutes, 0)} min` : `${Math.floor(minutes / 60)} h`;
  return `Faz ${since} da última. O intervalo é de ${hours} h.`;
}

/** Encerrado à mão ou com o fim já passado. */
export const isOver = (medication: Medication, today: string): boolean =>
  !!medication.ended_at || (!medication.continuous && !!medication.ends_on && medication.ends_on < today);

export type MedicationDraft = {
  name: string;
  dose: string;
  times: string[];
  asNeeded: boolean;
  interval: string;
  startsOn: string;
  endsOn: string;
  continuous: boolean;
  prescribedBy: string;
  recipients: string[];
};

export const draftOfMedication = (
  medication: Medication | null,
  today: string,
  recipients: string[],
): MedicationDraft => ({
  name: medication?.name ?? '',
  dose: medication?.dose ?? '',
  times: medication ? [...medication.times] : [''],
  asNeeded: medication?.as_needed ?? false,
  interval: medication?.min_interval_hours ? String(medication.min_interval_hours) : '',
  startsOn: medication?.starts_on ?? today,
  endsOn: medication?.ends_on ?? '',
  continuous: medication?.continuous ?? false,
  prescribedBy: medication?.prescribed_by_id ?? '',
  recipients: medication?.recipient_user_ids ?? recipients,
});

const timesOf = (draft: MedicationDraft) =>
  draft.asNeeded ? [] : [...new Set(draft.times.filter(Boolean))].sort();

const intervalOf = (draft: MedicationDraft) =>
  draft.asNeeded && draft.interval ? Number(draft.interval) : null;

export function medicationProblem(draft: MedicationDraft): string {
  if (!draft.name.trim()) return 'Diga o nome do remédio.';
  if (!draft.asNeeded && !timesOf(draft).length) return NEEDS_TIME;
  const interval = intervalOf(draft);
  if (interval !== null && !(Number.isInteger(interval) && interval >= 1 && interval <= 72)) {
    return 'O intervalo vai de 1 a 72 horas.';
  }
  if (!draft.startsOn) return 'Diga quando começa.';
  if (!draft.continuous && !draft.endsOn) return "Diga quando termina ou marque 'uso contínuo'.";
  if (!draft.continuous && draft.endsOn < draft.startsOn) return END_BEFORE_START;
  if (!draft.recipients.length) return 'Escolha quem avisar.';
  return '';
}

export function medicationCreate(personId: string, draft: MedicationDraft): MedicationCreate {
  const interval = intervalOf(draft);
  return {
    person_id: personId,
    name: draft.name.trim(),
    ...(draft.dose.trim() && { dose: draft.dose.trim() }),
    times: timesOf(draft),
    as_needed: draft.asNeeded,
    ...(interval !== null && { min_interval_hours: interval }),
    starts_on: draft.startsOn,
    ...(draft.continuous ? { continuous: true } : { ends_on: draft.endsOn }),
    ...(draft.prescribedBy && { prescribed_by_id: draft.prescribedBy }),
    recipient_user_ids: draft.recipients,
  };
}

/** Só o que mudou; os avisados vão à parte. */
export function medicationChanges(before: MedicationDraft, after: MedicationDraft): MedicationFields {
  const times = timesOf(after);
  return {
    ...(before.name !== after.name.trim() && { name: after.name.trim() }),
    ...(before.dose !== after.dose.trim() && { dose: after.dose.trim() || null }),
    ...(timesOf(before).join() !== times.join() && { times }),
    ...(before.asNeeded !== after.asNeeded && { as_needed: after.asNeeded }),
    ...(intervalOf(before) !== intervalOf(after) && { min_interval_hours: intervalOf(after) }),
    ...(before.startsOn !== after.startsOn && { starts_on: after.startsOn }),
    ...(before.continuous !== after.continuous && { continuous: after.continuous }),
    ...(!after.continuous && (before.endsOn !== after.endsOn || before.continuous) && { ends_on: after.endsOn }),
    ...(after.continuous && before.endsOn && { ends_on: null }),
    ...(before.prescribedBy !== after.prescribedBy && { prescribed_by_id: after.prescribedBy || null }),
  };
}
