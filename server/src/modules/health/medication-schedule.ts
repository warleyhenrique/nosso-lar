// Os horários de um remédio não são gravados: calculam-se (docs/modulos/saude.md, F2.4).

export interface Schedule {
  times: string[];
  starts_on: string;
  ends_on: string | null;
  ended_at: Date | null;
}

/** O instante de `HH:MM` numa data, no fuso dado. */
export function zonedInstant(date: string, time: string, timeZone: string): Date {
  const wall = Date.parse(`${date}T${time}:00.000Z`);
  const format = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const offset = (at: number) => {
    const part = Object.fromEntries(format.formatToParts(at).map(({ type, value }) => [type, value]));
    return Date.parse(`${part.year}-${part.month}-${part.day}T${part.hour}:${part.minute}:00.000Z`) - at;
  };
  // Duas voltas: a primeira estimativa pode cair do outro lado de uma troca de horário.
  return new Date(wall - offset(wall - offset(wall)));
}

/** As ocorrências em (`after`, `until`], da mais antiga para a mais nova. */
export function occurrences(medication: Schedule, timeZone: string, after: Date, until: Date): Date[] {
  const found: Date[] = [];
  const day = 24 * 60 * 60_000;
  for (let at = after.getTime() - day; at <= until.getTime() + day; at += day) {
    const date = new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);
    if (date < medication.starts_on || (medication.ends_on && date > medication.ends_on)) continue;
    for (const time of medication.times) {
      const instant = zonedInstant(date, time, timeZone);
      if (instant <= after || instant > until) continue;
      if (medication.ended_at && instant >= medication.ended_at) continue;
      found.push(instant);
    }
  }
  return found.sort((a, b) => a.getTime() - b.getTime());
}
