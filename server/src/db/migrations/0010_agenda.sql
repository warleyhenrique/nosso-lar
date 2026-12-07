-- F1.4a: eventos, exceções e etiquetas da família (docs/03-modelo-de-dados.md e modulos/agenda.md).

-- O nome da etiqueta sem acento nem caixa, para "saude" não duplicar "saúde". Não sincroniza.
create function tag_key(name text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(normalize(lower(name), NFD), '[\u0300-\u036f]', '', 'g'), '\s+', ' ', 'g')
$$;
alter table tag add column name_key text generated always as (tag_key(name)) stored;
drop index tag_name;
create unique index tag_name_key on tag (name_key) where deleted_at is null;

create table event (
  id uuid primary key,
  title text not null,
  all_day boolean not null,
  starts_at timestamptz,
  ends_at timestamptz,
  start_date date,
  end_date date,
  timezone text not null,
  location text,
  notes text,
  participant_ids uuid[] not null default '{}',
  group_ids uuid[] not null default '{}',
  tag_ids uuid[] not null default '{}',
  recurrence jsonb,
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}',
  -- A marca de exclusão fica sem início nem fim.
  check (deleted_at is not null or case when all_day
    then starts_at is null and ends_at is null and start_date is not null and end_date >= start_date
    else start_date is null and end_date is null and starts_at is not null and ends_at > starts_at end)
);

create table event_exception (
  id uuid primary key,
  event_id uuid not null references event (id),
  occurrence_date date not null,
  cancelled boolean not null default false,
  title text,
  starts_at timestamptz,
  ends_at timestamptz,
  start_date date,
  end_date date,
  location text,
  notes text,
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}'
);
create unique index event_exception_date on event_exception (event_id, occurrence_date) where deleted_at is null;
create index event_exception_event on event_exception (event_id);

alter table change_log drop constraint change_log_entity_check;
alter table change_log add constraint change_log_entity_check
  check (entity in ('person', 'group', 'user', 'list', 'list_item', 'list_favorite', 'tag', 'task', 'task_completion',
    'event', 'event_exception'));
