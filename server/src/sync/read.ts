import type { components } from '@lar/contract/types';
import type { PersonField } from '../permissions/people.js';

export interface PersonRow {
  id: string;
  name: string;
  nickname: string | null;
  birth_date: string | null;
  kinship: string | null;
  phone: string | null;
  lives_here: boolean;
  color: string | null;
  notes: string | null;
  versions: Record<string, number>;
  deleted_at: Date | null;
}

/** A data sai como texto `AAAA-MM-DD`: nunca vira instante (docs/03-modelo-de-dados.md). */
export const PERSON_COLUMNS = `id, name, nickname, birth_date::text as birth_date, kinship, phone,
  lives_here, color, notes, versions, deleted_at`;

/** A pessoa como o papel pode ver. Campo sem valor não vai. */
export function toPerson(row: PersonRow, visible: readonly PersonField[]): components['schemas']['Person'] {
  const values = visible.flatMap((field) => (row[field] === null ? [] : [[field, row[field]] as const]));
  return { id: row.id, ...Object.fromEntries(values) } as components['schemas']['Person'];
}
