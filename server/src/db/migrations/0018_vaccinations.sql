-- F2.3: vacinas (docs/modulos/saude.md, ADR 0042). Só acrescenta. As doses esperadas, o evento da
-- agenda e o aviso são derivados: só a casa os grava.

create table vaccination (
  id uuid primary key,
  person_id uuid references person (id),
  vaccine text,
  dose_label text,
  applied_on date,
  due_on date,
  calendar_key text,
  place text,
  lot text,
  next_due_on date,
  event_id uuid references event (id),
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}',
  check (deleted_at is not null or (person_id is not null and vaccine is not null)),
  check (deleted_at is not null or calendar_key is null or due_on is not null),
  check (deleted_at is not null or calendar_key is not null or applied_on is not null),
  check (next_due_on is null or calendar_key is null)
);
create unique index vaccination_calendar on vaccination (person_id, calendar_key)
  where deleted_at is null and calendar_key is not null;
create index vaccination_person on vaccination (person_id) where deleted_at is null;

alter table event drop constraint event_source_kind_check;
alter table event add constraint event_source_kind_check
  check (source_kind in ('appointment', 'exam', 'vaccination'));

alter table attachment drop constraint attachment_owner_kind_check;
alter table attachment add constraint attachment_owner_kind_check
  check (owner_kind in ('document', 'appointment', 'exam', 'vaccination'));

alter table change_log drop constraint change_log_entity_check;
alter table change_log add constraint change_log_entity_check
  check (entity in ('person', 'group', 'user', 'list', 'list_item', 'list_favorite', 'tag', 'task', 'task_completion',
    'event', 'event_exception', 'reminder', 'reminder_ack', 'document_type', 'document', 'attachment', 'keep_offline',
    'emergency_card', 'health_profile', 'health_professional', 'appointment', 'exam', 'vaccination'));

alter table reminder drop constraint reminder_linked_kind_check;
alter table reminder add constraint reminder_linked_kind_check
  check (linked_kind in ('event', 'task', 'document', 'vaccination'));
alter table reminder drop constraint reminder_check;
alter table reminder add constraint reminder_check
  check (deleted_at is not null or case
    when origin = 'manual' then title is not null and linked_kind is null and linked_id is null and lead_minutes is null
      and case when fires_at is not null
        then time_of_day is null and start_date is null and recurrence is null
        else time_of_day is not null and start_date is not null and recurrence is not null end
    else title is null and linked_id is not null and fires_at is null and time_of_day is null and start_date is null
      and recurrence is null
      and case when origin = 'expiry'
        then linked_kind is not null and linked_kind in ('document', 'vaccination') and lead_minutes is null
        else linked_kind is not distinct from origin and lead_minutes is not null end
  end);
