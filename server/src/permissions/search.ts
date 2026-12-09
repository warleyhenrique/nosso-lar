import type { Me } from '../auth/session.js';
import { canSeeDocuments } from './documents.js';
import type { PersonField } from './people.js';
import { visiblePersonFields } from './people.js';

// Linha "Busca em tudo" de docs/02-permissoes.md. A busca casa só nos campos que a pessoa vê:
// um campo escondido não pode fazer um item aparecer.
export const SEARCH_KINDS = ['event', 'list', 'list_item', 'task', 'reminder', 'person', 'document'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

/** Quantos resultados cada módulo devolve, depois do filtro de permissão. */
export const PER_KIND = 5;

type Actor = Pick<Me, 'role'>;

/** Os módulos em que a pessoa pode buscar. */
export const searchableKinds = (actor: Actor): readonly SearchKind[] =>
  SEARCH_KINDS.filter((kind) => kind !== 'document' || canSeeDocuments(actor));

/** Os campos da pessoa que entram no texto da busca. */
export function personSearchFields(actor: Actor): readonly PersonField[] {
  const visible = visiblePersonFields(actor);
  return (['name', 'nickname', 'kinship'] as const).filter((field) => visible.includes(field));
}
