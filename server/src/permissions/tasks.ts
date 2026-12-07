import type { Me } from '../auth/session.js';

// Linha "Tarefas" de docs/02-permissoes.md. A criança vê só as dela, ou de um grupo dela,
// marca como feita e desmarca o que ela mesma marcou.
export const TASK_FIELDS = [
  'title',
  'notes',
  'assignee_person_id',
  'assignee_group_id',
  'due_date',
  'due_time',
  'tag_ids',
  'done_at',
  'done_by',
] as const;
export type TaskField = (typeof TASK_FIELDS)[number];

type Actor = Pick<Me, 'role'>;

export interface Assignee {
  assignee_person_id: string | null;
  assignee_group_id: string | null;
}

/** A pessoa de quem pede e os grupos dela. */
export interface Mine {
  personId: string;
  groupIds: readonly string[];
}

export const canSeeTask = (actor: Actor, task: Assignee, mine: Mine): boolean =>
  actor.role !== 'child' ||
  task.assignee_person_id === mine.personId ||
  (task.assignee_group_id !== null && mine.groupIds.includes(task.assignee_group_id));

/** Criar, editar o conteúdo e apagar. */
export const canManageTasks = (actor: Actor): boolean => actor.role !== 'child';

const MARK_FIELDS: readonly string[] = ['done_at', 'done_by'];

export interface MarkTarget {
  visible: boolean;
  done: boolean;
  /** Quem marcou foi quem está gravando. */
  doneByMe: boolean;
}

/** O que a criança pode gravar numa tarefa que já existe. */
export function canMarkTask(target: MarkTarget, values: Partial<Record<TaskField, unknown>>): boolean {
  const sent = Object.entries(values).filter(([, value]) => value !== undefined);
  if (!target.visible || !sent.every(([field]) => MARK_FIELDS.includes(field))) return false;
  return values.done_at !== null || !target.done || target.doneByMe;
}
