import type { Me } from '../auth/session.js';

// Linhas "Pessoas" e "Responsáveis" da matriz de docs/02-permissoes.md.
export const PERSON_FIELDS = [
  'name',
  'nickname',
  'birth_date',
  'kinship',
  'phone',
  'lives_here',
  'color',
  'notes',
  'guardian_user_ids',
  'photo_sha256',
] as const;
export type PersonField = (typeof PERSON_FIELDS)[number];

const CHILD_FIELDS: readonly PersonField[] = ['name', 'nickname', 'birth_date', 'color', 'photo_sha256'];

type Actor = Pick<Me, 'role'>;

export const canCreateOrEditPerson = (actor: Actor): boolean => actor.role !== 'child';

export const canDeletePerson = (actor: Actor): boolean => actor.role === 'admin';

export const canEditGuardians = (actor: Actor): boolean => actor.role === 'admin';

export const visiblePersonFields = (actor: Actor): readonly PersonField[] =>
  actor.role === 'child' ? CHILD_FIELDS : PERSON_FIELDS;
