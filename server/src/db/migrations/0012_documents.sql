-- F1.6a: tipos de documento, documentos e o lembrete de validade (docs/03-modelo-de-dados.md e
-- modulos/documentos.md). Os arquivos vêm na F1.6b.

create table document_type (
  id uuid primary key,
  name text not null,
  notice_days integer not null check (notice_days between 1 and 365),
  builtin boolean not null default false,
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}',
  -- Sem acento nem caixa, como as etiquetas. Não sincroniza.
  name_key text generated always as (tag_key(name)) stored
);
create unique index document_type_name_key on document_type (name_key) where deleted_at is null;

create table document (
  id uuid primary key,
  person_id uuid references person (id),
  type_id uuid references document_type (id),
  title text,
  number text,
  issued_on date,
  expires_on date,
  notice_days integer check (notice_days between 1 and 365),
  notes text,
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}',
  -- A marca de exclusão fica sem conteúdo, nem de quem era.
  check (deleted_at is not null or (person_id is not null and type_id is not null))
);
create index document_person on document (person_id) where deleted_at is null;

alter table reminder drop constraint reminder_origin_check;
alter table reminder drop constraint reminder_linked_kind_check;
alter table reminder drop constraint reminder_check;
alter table reminder add constraint reminder_origin_check
  check (origin in ('manual', 'event', 'task', 'expiry'));
alter table reminder add constraint reminder_linked_kind_check
  check (linked_kind in ('event', 'task', 'document'));
-- O de validade não guarda antecedência: a hora sai da validade e do aviso do documento.
alter table reminder add constraint reminder_check
  check (deleted_at is not null or case
    when origin = 'manual' then title is not null and linked_kind is null and linked_id is null and lead_minutes is null
      and case when fires_at is not null
        then time_of_day is null and start_date is null and recurrence is null
        else time_of_day is not null and start_date is not null and recurrence is not null end
    else title is null and linked_id is not null and fires_at is null and time_of_day is null and start_date is null
      and recurrence is null
      and case when origin = 'expiry'
        then linked_kind is not distinct from 'document' and lead_minutes is null
        else linked_kind is not distinct from origin and lead_minutes is not null end
  end);
-- Um aviso de validade por documento. Ele não tem `created_by`, então o outro índice não o cobre.
create unique index reminder_expiry on reminder (linked_id) where origin = 'expiry' and deleted_at is null;

alter table change_log drop constraint change_log_entity_check;
alter table change_log add constraint change_log_entity_check
  check (entity in ('person', 'group', 'user', 'list', 'list_item', 'list_favorite', 'tag', 'task', 'task_completion',
    'event', 'event_exception', 'reminder', 'reminder_ack', 'document_type', 'document'));

-- Os tipos de fábrica, já no registro de mudanças para chegarem aos celulares.
insert into document_type (id, name, notice_days, builtin, created_at, updated_at) values
  ('019c0000-0000-7000-8000-00000000d001', 'RG', 30, true, now(), now()),
  ('019c0000-0000-7000-8000-00000000d002', 'CPF', 30, true, now(), now()),
  ('019c0000-0000-7000-8000-00000000d003', 'CNH', 60, true, now(), now()),
  ('019c0000-0000-7000-8000-00000000d004', 'Passaporte', 60, true, now(), now()),
  ('019c0000-0000-7000-8000-00000000d005', 'Certidão de nascimento', 30, true, now(), now()),
  ('019c0000-0000-7000-8000-00000000d006', 'Título de eleitor', 30, true, now(), now()),
  ('019c0000-0000-7000-8000-00000000d007', 'Carteirinha do plano de saúde', 30, true, now(), now()),
  ('019c0000-0000-7000-8000-00000000d008', 'Outro', 30, true, now(), now());

with logged as (
  insert into change_log (entity, entity_id, op, fields, at)
  select 'document_type', id, 'upsert', array['name', 'notice_days', 'builtin'], updated_at
  from document_type order by id
  returning seq, entity_id
)
update document_type t
set versions = jsonb_build_object('name', g.seq, 'notice_days', g.seq, 'builtin', g.seq)
from logged g where g.entity_id = t.id;
