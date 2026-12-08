-- F1.5: lembretes e as marcas "Feito" e "Dispensar" (docs/03-modelo-de-dados.md e modulos/lembretes.md).

create table reminder (
  id uuid primary key,
  title text,
  subject_person_id uuid references person (id),
  recipient_user_ids uuid[] not null default '{}',
  origin text not null check (origin in ('manual', 'event', 'task')),
  linked_kind text check (linked_kind in ('event', 'task')),
  linked_id uuid,
  fires_at timestamptz,
  time_of_day time,
  start_date date,
  recurrence jsonb,
  lead_minutes integer,
  timezone text not null,
  active boolean not null default true,
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}',
  -- Manual de uma vez, manual repetido ou de origem. A marca de exclusão fica sem conteúdo.
  check (deleted_at is not null or case when origin = 'manual'
    then title is not null and linked_kind is null and linked_id is null and lead_minutes is null
      and case when fires_at is not null
        then time_of_day is null and start_date is null and recurrence is null
        else time_of_day is not null and start_date is not null and recurrence is not null end
    else title is null and linked_kind is not distinct from origin and linked_id is not null
      and lead_minutes is not null and fires_at is null and time_of_day is null and start_date is null
      and recurrence is null end)
);
-- Um aviso por item e por quem criou.
create unique index reminder_linked on reminder (linked_id, created_by) where deleted_at is null;

create table reminder_ack (
  id uuid primary key,
  reminder_id uuid not null references reminder (id),
  occurrence_at timestamptz not null,
  user_id uuid references "user" (id),
  action text check (action in ('done', 'dismissed')),
  at timestamptz,
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}'
);
create index reminder_ack_reminder on reminder_ack (reminder_id);

alter table change_log drop constraint change_log_entity_check;
alter table change_log add constraint change_log_entity_check
  check (entity in ('person', 'group', 'user', 'list', 'list_item', 'list_favorite', 'tag', 'task', 'task_completion',
    'event', 'event_exception', 'reminder', 'reminder_ack'));
