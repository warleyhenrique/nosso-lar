import type { Me } from '../auth/session.js';

// Linha "Tarefas" de docs/02-permissoes.md. A criança vê só as dela, ou de um grupo dela,
// marca como feita e desmarca o que ela mesma marcou. Pular ocorrência é de adulto.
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
  'recurrence',
] as const;
export type TaskField = (typeof TASK_FIELDS)[number];

/** O aviso de saúde que originou a tarefa. Só vai a quem vê a saúde da pessoa (docs/02-permissoes.md). */
export const TASK_SOURCE_FIELDS = ['source_kind', 'source_id'] as const;
export type TaskSourceField = (typeof TASK_SOURCE_FIELDS)[number];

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

export const COMPLETION_FIELDS = ['task_id', 'occurrence_date', 'skipped', 'done_at', 'done_by'] as const;
export type CompletionField = (typeof COMPLETION_FIELDS)[number];

export interface CompletionTarget {
  /** A criança vê a tarefa. */
  visible: boolean;
  /** Quem marcou foi quem está gravando. */
  doneByMe: boolean;
}

/** A criança marca ocorrência das tarefas que vê, sem pular, e desmarca só a que ela marcou. */
export const canWriteCompletion = (
  actor: Actor,
  target: CompletionTarget,
  change: { op: 'upsert' | 'delete'; skipped?: unknown },
): boolean =>
  actor.role !== 'child' ||
  (target.visible && (change.op === 'delete' ? target.doneByMe : change.skipped !== true));
