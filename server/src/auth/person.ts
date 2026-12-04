/** Como a pessoa aparece nas telas: apelido, ou o primeiro nome. */
export function shownName(person: { name: string; nickname: string | null; color: string | null }) {
  const name = person.nickname?.trim() || person.name.trim().split(/\s+/)[0]!;
  return { name, initial: [...name][0]!.toUpperCase(), color: person.color ?? 'person.1' };
}
