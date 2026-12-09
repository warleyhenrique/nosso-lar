-- F2.1: ficha de emergência, perfil de saúde e profissionais (docs/modulos/saude.md, ADR 0019, 0041, 0044).
-- Só acrescenta. O `id` da ficha e do perfil é um UUIDv5 da pessoa (conferido pela API).

create table emergency_card (
  id uuid primary key,
  person_id uuid references person (id),
  blood_type text check (blood_type in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'unknown')),
  allergies text,
  conditions text,
  insurance_document_id uuid,
  emergency_contacts jsonb not null default '[]',
  without_login boolean not null default false,
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}',
  check (deleted_at is not null or person_id is not null)
);
create unique index emergency_card_person on emergency_card (person_id) where deleted_at is null;

create table health_profile (
  id uuid primary key,
  person_id uuid references person (id),
  diet_restrictions text,
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}',
  check (deleted_at is not null or person_id is not null)
);
create unique index health_profile_person on health_profile (person_id) where deleted_at is null;

create table health_professional (
  id uuid primary key,
  name text,
  specialty text,
  phone text,
  location text,
  person_ids uuid[] not null default '{}',
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}',
  check (deleted_at is not null or (name is not null and cardinality(person_ids) >= 1))
);
create index health_professional_people on health_professional using gin (person_ids) where deleted_at is null;

alter table change_log drop constraint change_log_entity_check;
alter table change_log add constraint change_log_entity_check
  check (entity in ('person', 'group', 'user', 'list', 'list_item', 'list_favorite', 'tag', 'task', 'task_completion',
    'event', 'event_exception', 'reminder', 'reminder_ack', 'document_type', 'document', 'attachment', 'keep_offline',
    'emergency_card', 'health_profile', 'health_professional'));

-- Abrir a ficha sem login também entra no histórico: `item_id` e `owner_id` são a pessoa, sem versão.
alter table access_log drop constraint access_log_kind_check;
alter table access_log add constraint access_log_kind_check check (kind in ('document_file', 'emergency_card'));
alter table access_log alter column version drop not null;
alter table access_log add constraint access_log_version_kind
  check ((kind = 'emergency_card') = (version is null));

alter table web_session add column health_unlocked_at timestamptz;
