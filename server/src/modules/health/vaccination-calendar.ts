// Calendário Nacional de Vacinação para crianças e adolescentes (ADR 0042). A tabela legível está em
// docs/modulos/saude-calendario-vacinal.md; o teste falha se as duas divergirem.

export interface CalendarDose {
  /** Estável para sempre e nunca reaproveitada: é a `calendar_key` gravada no banco. */
  key: string;
  /** Agrupa a carteira e dá o título do evento. */
  vaccine: string;
  label: string;
  /** Idade da dose, contada do nascimento. */
  months: number;
  /** `in`: lido na Instrução Normativa. `plano`: escolha nossa, a conferir. */
  origin: 'in' | 'plano';
  /** Página aproximada da Instrução Normativa. */
  page: number;
  /** Só texto literal da Instrução Normativa; nunca reconstruído. */
  quote?: string;
}

const dose = (
  key: string,
  vaccine: string,
  label: string,
  months: number,
  page: number,
  origin: CalendarDose['origin'] = 'in',
  quote?: string,
): CalendarDose => ({ key, vaccine, label, months, page, origin, ...(quote && { quote }) });

const PENTA = 'Penta (DTP+HB+Hib)';
const VIP = 'VIP (poliomielite)';
const ROTA = 'Rotavírus';
const PNEUMO = 'Pneumocócica';
const MENC = 'Meningocócica C';
const ACWY = 'Meningocócica ACWY';
const SCR = 'Tríplice viral (SCR)';

export const VACCINATION_CALENDAR = {
  edition: 'Instrução Normativa do Calendário Nacional de Vacinação 2026, 4ª edição, de 08/10/2026',
  source:
    'https://www.gov.br/saude/pt-br/composicao/svsa/pni/calendario-tecnico/instrucao-normativa-que-instrui-o-calendario-nacional-de-vacinacao-2026',
  /** Idade (anos completos) até a qual há doses esperadas. */
  maxAgeYears: 19,
  doses: [
    dose('hepb-nascer', 'Hepatite B', 'dose ao nascer', 0, 7, 'in', '1 dose, logo após o nascimento'),
    dose('bcg', 'BCG', 'dose única', 0, 9, 'in', 'dose única ao nascer'),
    dose('penta-1', PENTA, '1ª dose', 2, 13),
    dose('penta-2', PENTA, '2ª dose', 4, 13),
    dose('penta-3', PENTA, '3ª dose', 6, 13),
    dose('dtp-r1', 'DTP', '1º reforço', 15, 13, 'plano', 'com uso da vacina DTP'),
    dose('dtp-r2', 'DTP', '2º reforço', 48, 13, 'plano', 'com uso da vacina DTP'),
    dose('vip-1', VIP, '1ª dose', 2, 15),
    dose('vip-2', VIP, '2ª dose', 4, 15),
    dose('vip-3', VIP, '3ª dose', 6, 15),
    dose('vip-r1', VIP, '1º reforço', 15, 15),
    dose('vip-r2', VIP, '2º reforço', 48, 15),
    dose('rota-1', ROTA, '1ª dose', 2, 17),
    dose('rota-2', ROTA, '2ª dose', 4, 17),
    dose('pneumo-1', PNEUMO, '1ª dose (VPC 20)', 2, 22, 'plano'),
    dose('pneumo-2', PNEUMO, '2ª dose (VPC 10)', 4, 22, 'plano'),
    dose('pneumo-r', PNEUMO, 'reforço (VPC 20)', 12, 22, 'plano'),
    dose('menc-1', MENC, '1ª dose', 3, 23),
    dose('menc-2', MENC, '2ª dose', 5, 23),
    dose('acwy-r', ACWY, 'reforço', 12, 23),
    dose('acwy-11', ACWY, 'dose aos 11 anos', 132, 36, 'in', '1 dose aos 11 anos'),
    dose('covid-1', 'Covid-19', '1ª dose', 6, 28, 'plano'),
    dose('covid-2', 'Covid-19', '2ª dose', 7, 28, 'plano'),
    dose('covid-3', 'Covid-19', '3ª dose', 9, 28, 'plano'),
    dose('fa-1', 'Febre amarela', '1ª dose', 9, 30),
    dose('fa-r', 'Febre amarela', 'reforço', 48, 30),
    dose('scr-1', SCR, '1ª dose', 12, 37),
    dose('scr-2', SCR, '2ª dose', 15, 37),
    dose('varicela-1', 'Varicela', '1ª dose', 15, 42),
    dose('varicela-2', 'Varicela', '2ª dose', 48, 42),
    dose('hepa', 'Hepatite A', 'dose única', 15, 46),
    dose('hpv', 'HPV', 'dose única', 108, 48, 'in', '1 dose para meninas e meninos, aos 9 anos'),
    dose('dengue-1', 'Dengue', '1ª dose', 120, 51, 'in', '2 doses aos 10 anos de idade, com intervalo de 3 meses'),
    dose('dengue-2', 'Dengue', '2ª dose', 123, 51, 'in', '2 doses aos 10 anos de idade, com intervalo de 3 meses'),
  ] satisfies CalendarDose[],
};

/** Data da dose (`AAAA-MM-DD`). Dia que o mês não tem cai no último dia (31 → 30; 29/02 → 28/02). */
export function dueDate(birthDate: string, months: number): string {
  const [year, month, day] = birthDate.split('-').map(Number) as [number, number, number];
  const total = month - 1 + months;
  const y = year + Math.floor(total / 12);
  const m = (total % 12) + 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${y}-${pad(m)}-${pad(Math.min(day, last))}`;
}

/** Há doses esperadas até os 19 anos completos (ADR 0042). `today` em `AAAA-MM-DD`, no fuso da casa. */
export const inCalendarAge = (birthDate: string, today: string): boolean =>
  today < dueDate(birthDate, (VACCINATION_CALENDAR.maxAgeYears + 1) * 12);

/** A tabela que o Warley confere contra a Instrução Normativa. */
export function calendarTable(): string {
  const age = (months: number) => {
    if (!months) return 'ao nascer';
    if (months < 24) return `${months} meses`;
    const years = Math.floor(months / 12);
    return months % 12 ? `${years} anos e ${months % 12} meses` : `${years} anos`;
  };
  const rows = VACCINATION_CALENDAR.doses.map((d: CalendarDose) => {
    const origin = d.origin === 'in' ? 'lido na IN' : 'escolha do plano';
    return `| ${d.vaccine} | ${d.label} | ${age(d.months)} | p. ${d.page} | ${origin} | ${d.quote ?? ''} |`;
  });
  return ['| Vacina | Dose | Idade | Página | Origem | Texto da IN |', '|---|---|---|---|---|---|', ...rows].join('\n');
}
