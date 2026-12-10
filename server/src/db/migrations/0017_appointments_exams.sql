-- F2.2: consultas e exames (docs/modulos/saude.md, ADR 0019, 0021). Só acrescenta.
-- O evento da agenda de uma consulta ou exame agendado é derivado: só a casa o grava (`source_*`).

alter table event
  add column health_person_id uuid references person (id),
  add column source_kind text check (source_kind in ('appointment', 'exam')),
  add column source_id uuid,
  add constraint event_source_pair check ((source_kind is null) = (source_id is null)),
  add constraint event_source_person check (source_kind is null or health_person_id is not null);
create index event_health_person on event (health_person_id) where health_person_id is not null;

create table appointment (
  id uuid primary key,
  person_id uuid references person (id),
  professional_id uuid references health_professional (id),
  starts_at timestamptz,
  reason text,
  notes text,
  follow_up_of_id uuid references appointment (id),
  event_id uuid references event (id),
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}',
  check (deleted_at is not null or (person_id is not null and starts_at is not null))
);
create index appointment_person on appointment (person_id) where deleted_at is null;

create table exam (
  id uuid primary key,
  person_id uuid references person (id),
  name text,
  status text check (status in ('requested', 'scheduled', 'done', 'result_received')),
  requested_by_professional_id uuid references health_professional (id),
  appointment_id uuid references appointment (id),
  scheduled_at timestamptz,
  requested_on date,
  lab text,
  event_id uuid references event (id),
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}',
  check (deleted_at is not null or (person_id is not null and name is not null and status is not null)),
  check (deleted_at is not null or status <> 'scheduled' or scheduled_at is not null)
);
create index exam_person on exam (person_id) where deleted_at is null;

alter table attachment drop constraint if exists attachment_owner_kind_check;
alter table attachment add constraint attachment_owner_kind_check
  check (owner_kind in ('document', 'appointment', 'exam'));

alter table change_log drop constraint change_log_entity_check;
alter table change_log add constraint change_log_entity_check
  check (entity in ('person', 'group', 'user', 'list', 'list_item', 'list_favorite', 'tag', 'task', 'task_completion',
    'event', 'event_exception', 'reminder', 'reminder_ack', 'document_type', 'document', 'attachment', 'keep_offline',
    'emergency_card', 'health_profile', 'health_professional', 'appointment', 'exam'));

alter table access_log drop constraint access_log_kind_check;
alter table access_log add constraint access_log_kind_check
  check (kind in ('document_file', 'emergency_card', 'exam_file'));