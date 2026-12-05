const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' });
const weekday = new Intl.DateTimeFormat('pt-BR', { weekday: 'long' });

const daysBetween = (from: Date, to: Date) =>
  Math.round(
    (new Date(to.getFullYear(), to.getMonth(), to.getDate()).getTime() -
      new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime()) /
      86_400_000,
  );

/** "Hoje, 09:30", "Ontem, 18:10" ou "Quinta, 10/06, 09:30". */
export function formatSeen(seen: Date, now: Date): string {
  const days = daysBetween(seen, now);
  if (days <= 0) return `Hoje, ${time.format(seen)}`;
  if (days === 1) return `Ontem, ${time.format(seen)}`;
  const name = weekday.format(seen).replace('-feira', '');
  return `${name[0]!.toUpperCase()}${name.slice(1)}, ${day.format(seen)}, ${time.format(seen)}`;
}

/** Anos completos, de uma data `AAAA-MM-DD` que não vira instante. */
export function yearsOn(birthDate: string, today: Date): number {
  const [year, month, day] = birthDate.split('-').map(Number) as [number, number, number];
  const before = today.getMonth() + 1 < month || (today.getMonth() + 1 === month && today.getDate() < day);
  return today.getFullYear() - year - (before ? 1 : 0);
}

export function ageOn(birthDate: string, today: Date): string {
  const age = yearsOn(birthDate, today);
  return age === 1 ? '1 ano' : `${age} anos`;
}
