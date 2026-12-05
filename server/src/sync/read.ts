import type { components } from '@lar/contract/types';
import type { GroupField } from '../permissions/groups.js';
import type { PersonField } from '../permissions/people.js';
import type { UserField } from '../permissions/users.js';

export interface SyncRow {
  id: string;
  versions: Record<string, number>;
  deleted_at: Date | null;
}

export interface PersonRow extends SyncRow {
  name: string;
  nickname: string | null;
  birth_date: string | null;
  kinship: string | null;
  phone: string | null;
  lives_here: boolean;
  color: string | null;
  notes: string | null;
  guardian_user_ids: string[];
  photo_sha256: string | null;
}

export interface GroupRow extends SyncRow {
  name: string;
  color: string | null;
  member_person_ids: string[];
}

export interface UserCopyRow extends SyncRow {
  person_id: string;
  login: string;
  role: components['schemas']['Role'];
  active: boolean;
}

/** A data sai como texto `AAAA-MM-DD`: nunca vira instante (docs/03-modelo-de-dados.md). */
export const PERSON_COLUMNS = `id, name, nickname, birth_date::text as birth_date, kinship, phone,
  lives_here, color, notes, guardian_user_ids, photo_sha256, versions, deleted_at`;
export const GROUP_COLUMNS = 'id, name, color, member_person_ids, versions, deleted_at';
/** Usuário não é apagado: é desativado. Nunca selecione a senha aqui. */
export const USER_COPY_COLUMNS = 'id, person_id, login, role, active, versions, null::timestamptz as deleted_at';

export const SYNC_SELECT = {
  person: `select ${PERSON_COLUMNS} from person`,
  group: `select ${GROUP_COLUMNS} from "group"`,
  user: `select ${USER_COPY_COLUMNS} from "user"`,
} as const;

/** A linha como o papel pode ver. Campo sem valor, ou lista vazia, não vai. */
function pick<T>(row: SyncRow, visible: readonly string[]): T {
  const source = row as unknown as Record<string, unknown>;
  const empty = (value: unknown) => value === null || (Array.isArray(value) && !value.length);
  const values = visible.flatMap((field) => (empty(source[field]) ? [] : [[field, source[field]] as const]));
  return { id: row.id, ...Object.fromEntries(values) } as T;
}

export const toPerson = (row: PersonRow, visible: readonly PersonField[]) =>
  pick<components['schemas']['Person']>(row, visible);

export const toGroup = (row: GroupRow, visible: readonly GroupField[]) =>
  pick<components['schemas']['Group']>(row, visible);

export const toUser = (row: UserCopyRow, visible: readonly UserField[]) =>
  pick<components['schemas']['User']>(row, visible);
