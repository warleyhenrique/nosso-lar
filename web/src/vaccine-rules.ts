// Regras puras da carteira de vacinação (F2.3, docs/modulos/saude.md). Espelham o servidor e o app;
// os casos comuns estão em contract/fixtures/vaccines.json.
import type { Vaccination } from './api';
import type { ChipTone } from './components';
import { addDays } from './recurrence';

export type VaccineStatus = 'applied' | 'late' | 'planned';
export type VaccineChip = { status: VaccineStatus; tone: ChipTone; text: string };

export const VACCINE_NOTE = 'Doses esperadas seguem o Calendário Nacional de Vacinação. Confira com o pediatra.';
export const PRINT_NOTE = 'Conferir com o posto ou o pediatra. O Nosso Lar não substitui a carteira oficial.';
export const NO_VACCINES = 'Nenhuma vacina registrada. Use + para guardar as que você tem em mãos.';
export const NO_BIRTH_DATE = 'Sem a data de nascimento não dá para prever as doses. Preencha em Família.';
const SOON_DAYS = 30;

/**
 * A data que a dose ainda espera: a esperada, sem aplicação; ou a próxima de uma avulsa, enquanto não
 * há aplicação mais nova da mesma vacina.
 */
export function pendingDate(dose: Vaccination, all: Vaccination[]): string | null {
  if (dose.calendar_key) return dose.applied_on ? null : (dose.due_on ?? null);
  if (!dose.next_due_on) return null;
  const vaccine = dose.vaccine.toLowerCase();
  const newer = all.some(
    (other) =>
      other.person_id === dose.person_id &&
      other.vaccine.toLowerCase() === vaccine &&
      !!other.applied_on &&
      other.applied_on > dose.applied_on!,
  );
  return newer ? null : dose.next_due_on;
}

/** "21/07", com o ano quando não é o de hoje. */
export function shortDate(date: string, today: string): string {
  const [year, month, day] = date.split('-');
  return year === today.slice(0, 4) ? `${day}/${month}` : `${day}/${month}/${year}`;
}

const daysUntil = (date: string, today: string) => Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);

function dateChip(date: string, today: string, prefix: string): VaccineChip {
  if (date < today) return { status: 'late', tone: 'error', text: `${prefix}atrasada · era para ${shortDate(date, today)}` };
  if (date <= addDays(today, SOON_DAYS)) {
    const days = daysUntil(date, today);
    const when = days === 0 ? 'é hoje' : days === 1 ? 'em 1 dia' : `em ${days} dias`;
    return { status: 'planned', tone: 'warning', text: `${prefix}${when}` };
  }
  return { status: 'planned', tone: 'info', text: `${prefix}prevista para ${shortDate(date, today)}` };
}

/** Os chips de uma dose: a aplicação e, na avulsa, a próxima. */
export function doseChips(dose: Vaccination, all: Vaccination[], today: string): VaccineChip[] {
  const chips: VaccineChip[] = dose.applied_on
    ? [{ status: 'applied', tone: 'success', text: `aplicada em ${shortDate(dose.applied_on, today)}` }]
    : [];
  const date = pendingDate(dose, all);
  if (date) chips.push(dateChip(date, today, dose.applied_on ? 'próxima: ' : ''));
  return chips;
}

export const VACCINE_FILTERS = [
  { value: 'all', label: 'Todas' },
  { value: 'late', label: 'Atrasadas' },
  { value: 'planned', label: 'Previstas' },
  { value: 'applied', label: 'Aplicadas' },
] as const;
export type VaccineFilter = (typeof VACCINE_FILTERS)[number]['value'];

const dateOf = (dose: Vaccination) => dose.applied_on ?? dose.due_on ?? '';

/** Agrupadas por vacina, na ordem da primeira dose de cada uma. */
export function vaccineGroups(
  doses: Vaccination[],
  filter: VaccineFilter,
  today: string,
): { vaccine: string; doses: Vaccination[] }[] {
  const groups = new Map<string, { vaccine: string; doses: Vaccination[] }>();
  for (const dose of [...doses].sort((a, b) => dateOf(a).localeCompare(dateOf(b)))) {
    if (filter !== 'all' && !doseChips(dose, doses, today).some((chip) => chip.status === filter)) continue;
    const key = dose.vaccine.toLowerCase();
    const group = groups.get(key) ?? { vaccine: dose.vaccine, doses: [] };
    group.doses.push(dose);
    groups.set(key, group);
  }
  return [...groups.values()];
}
