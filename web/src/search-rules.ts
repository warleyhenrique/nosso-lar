import type { IconName } from './icons';
import { occurrences } from './recurrence';
import type { SearchResult } from './api';

// Regras puras da Busca em tudo (docs/modulos/busca.md).

export type SearchGroup = { key: string; label: string; icon: IconName; kinds: SearchResult['kind'][] };

/** Na ordem da barra: Agenda, Listas, Tarefas, Lembretes, Família e Documentos. */
export const GROUPS: SearchGroup[] = [
  { key: 'agenda', label: 'Agenda', icon: 'agenda', kinds: ['event'] },
  { key: 'lists', label: 'Listas', icon: 'lists', kinds: ['list', 'list_item'] },
  { key: 'tasks', label: 'Tarefas', icon: 'tasks', kinds: ['task'] },
  { key: 'reminders', label: 'Lembretes', icon: 'reminder', kinds: ['reminder'] },
  { key: 'people', label: 'Pessoas', icon: 'family', kinds: ['person'] },
  { key: 'documents', label: 'Documentos', icon: 'document', kinds: ['document'] },
];

export const MIN_LETTERS = 2;
export const EMPTY_HINT = 'Digite pelo menos 2 letras.';

export const emptyText = (term: string) => `Nada encontrado para “${term}”.`;
export const countText = (count: number) => (count === 1 ? '1 resultado' : `${count} resultados`);

/** O termo que vai à casa, ou `null` se ainda é curto demais. */
export const termOf = (typed: string): string | null => {
  const term = typed.trim();
  return [...term].length >= MIN_LETTERS ? term : null;
};

export interface Section {
  group: SearchGroup;
  results: SearchResult[];
}

/** Só os grupos que têm resultado, na ordem fixa. */
export const groupResults = (results: SearchResult[]): Section[] =>
  GROUPS.map((group) => ({ group, results: results.filter((one) => group.kinds.includes(one.kind)) })).filter(
    (section) => section.results.length > 0,
  );

/** O que a pessoa leva ao escolher: a tela do módulo e o item a abrir nela. */
export type Target =
  | { to: 'agenda'; id: string; date: string }
  | { to: 'tasks' | 'documents' | 'reminders' | 'people'; id: string }
  | { to: 'lists'; id: string };

/** O evento repetido abre na próxima ocorrência de hoje em diante, ou na última, se a série acabou. */
function eventDate(result: SearchResult, today: string): string {
  const base = result.date ?? today;
  if (!result.recurrence) return base;
  let last = base;
  let seen = 0;
  for (const date of occurrences(result.recurrence, base)) {
    last = date;
    if (date >= today) return date;
    if (++seen > 5000) break;
  }
  return last;
}

export function targetOf(result: SearchResult, today: string): Target {
  switch (result.kind) {
    case 'event':
      return { to: 'agenda', id: result.id, date: eventDate(result, today) };
    case 'list':
      return { to: 'lists', id: result.id };
    case 'list_item':
      return { to: 'lists', id: result.list_id ?? result.id };
    case 'task':
      return { to: 'tasks', id: result.id };
    case 'reminder':
      return { to: 'reminders', id: result.id };
    case 'person':
      return { to: 'people', id: result.id };
    case 'document':
      return { to: 'documents', id: result.id };
  }
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const shortDate = (date: string) => date.replace(DAY, '$3/$2/$1');

/** A linha de apoio: o detalhe da casa e, quando há, a data. */
export function detailText(result: SearchResult): string {
  const parts = [result.detail, result.date && shortDate(result.date)].filter(Boolean);
  return parts.join(' · ');
}

/** "⌘ K" no Mac; nos outros, "Ctrl K". */
export function shortcutLabel(): string {
  const nav = globalThis.navigator as (Navigator & { userAgentData?: { platform?: string } }) | undefined;
  const platform = nav?.userAgentData?.platform ?? nav?.platform ?? '';
  return /mac|iphone|ipad/i.test(platform) ? '⌘ K' : 'Ctrl K';
}
