-- F2.4: remédios e doses (docs/modulos/saude.md, docs/07-lembretes.md). Só acrescenta. As
-- ocorrências são calculadas; a tabela `dose` guarda só o que aconteceu.

create table medication (
  id uuid primary key,
  person_id uuid references person (id),
  name text,
  dose text,
  times text[] not null default '{}',
  as_needed boolean not null default false,
  min_interval_hours integer check (min_interval_hours between 1 and 72),
  starts_on date,
  ends_on date,
  continuous boolean not null default false,
  prescribed_by_id uuid references health_professional (id),
  ended_at timestamptz,
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}',
  check (deleted_at is not null or (person_id is not null and name is not null and starts_on is not null))
);
create index medication_person on medication (person_id) where deleted_at is null;

create table dose (
  id uuid primary key,
  medication_id uuid references medication (id),
  scheduled_at timestamptz,
  status text check (status in ('taken', 'skipped', 'missed')),
  by_user_id uuid references "user" (id),
  at timestamptz,
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}',
  check (deleted_at is not null or (medication_id is not null and status is not null and at is not null)),
  check (status <> 'missed' or scheduled_at is not null)
);
create index dose_medication on dose (medication_id, scheduled_at) where deleted_at is null;
-- A casa marca "esquecida" uma vez só.
create unique index dose_missed on dose (medication_id, scheduled_at) where status = 'missed' and deleted_at is null;

alter table reminder add column followup_minutes integer;
alter table reminder drop constraint reminder_origin_check;
alter table reminder add constraint reminder_origin_check
  check (origin in ('manual', 'event', 'task', 'expiry', 'medication'));
alter table reminder drop constraint reminder_linked_kind_check;
alter table reminder add constraint reminder_linked_kind_check
  check (linked_kind in ('event', 'task', 'document', 'vaccination', 'medication'));
-- Um lembrete por remédio, seja quem for que o criou.
create unique index reminder_medication on reminder (linked_id) where origin = 'medication' and deleted_at is null;

-- A ficha leva só nome e dose dos remédios em uso, calculados pela casa.
alter table emergency_card add column medications jsonb not null default '[]';

alter table change_log drop constraint change_log_entity_check;
alter table change_log add constraint change_log_entity_check
  check (entity in ('person', 'group', 'user', 'list', 'list_item', 'list_favorite', 'tag', 'task', 'task_completion',
    'event', 'event_exception', 'reminder', 'reminder_ack', 'document_type', 'document', 'attachment', 'keep_offline',
    'emergency_card', 'health_profile', 'health_professional', 'appointment', 'exam', 'vaccination', 'medication',
    'dose'));

-- Até onde cada trabalho da casa já olhou.
create table house_job (
  name text primary key,
  ran_until timestamptz not null
);
