-- F1.3b: repetição de tarefas e conclusão por ocorrência (docs/03-modelo-de-dados.md).
alter table task add column recurrence jsonb;
alter table task add constraint task_recurrence_due check (recurrence is null or due_date is not null);

create table task_completion (
  id uuid primary key,
  task_id uuid not null references task (id),
  occurrence_date date not null,
  skipped boolean not null default false,
  done_at timestamptz,
  done_by uuid references "user" (id),
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}'
);
create unique index task_completion_date on task_completion (task_id, occurrence_date) where deleted_at is null;
create index task_completion_task on task_completion (task_id);

alter table change_log drop constraint change_log_entity_check;
alter table change_log add constraint change_log_entity_check
  check (entity in ('person', 'group', 'user', 'list', 'list_item', 'list_favorite', 'tag', 'task', 'task_completion'));
