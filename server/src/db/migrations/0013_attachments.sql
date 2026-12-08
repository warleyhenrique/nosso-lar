-- F1.6b: os arquivos dos documentos, "manter offline" (ADR 0040) e o histórico de acesso
-- (docs/03-modelo-de-dados.md). Só acrescenta.

-- O PDF entra no depósito, sem largura nem altura.
alter table blob drop constraint blob_mime_check;
alter table blob add constraint blob_mime_check check (mime in ('image/jpeg', 'image/png', 'application/pdf'));
alter table blob alter column width drop not null;
alter table blob alter column height drop not null;
alter table blob add constraint blob_dimensions
  check (case when mime = 'application/pdf' then width is null and height is null
    else width is not null and height is not null end);

-- As referências a `blob` são a rede de proteção: apagar um arquivo em uso vira erro, não perda.
create table attachment (
  id uuid primary key,
  owner_kind text check (owner_kind in ('document')),
  owner_id uuid,
  blob_id text references blob (sha256),
  name text,
  position integer check (position >= 0),
  mime text,
  size integer,
  previous_blob_id text references blob (sha256),
  replaced_at timestamptz,
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}',
  check (deleted_at is not null or (owner_kind is not null and owner_id is not null and blob_id is not null
    and name is not null and position is not null)),
  check (previous_blob_id is distinct from blob_id or blob_id is null)
);
create index attachment_owner on attachment (owner_id) where deleted_at is null;
create index attachment_blob on attachment (blob_id) where blob_id is not null;
create index attachment_previous on attachment (previous_blob_id) where previous_blob_id is not null;

create table keep_offline (
  id uuid primary key,
  attachment_id uuid references attachment (id),
  -- Fica na marca de exclusão: é quem decide para onde ela vai.
  user_id uuid not null references "user" (id),
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}',
  check (deleted_at is not null or attachment_id is not null)
);
create unique index keep_offline_once on keep_offline (attachment_id, user_id) where deleted_at is null;

-- Só no servidor, só acréscimo. Documento e pessoa são os da hora do acesso.
create table access_log (
  id uuid primary key,
  user_id uuid not null references "user" (id),
  -- Nulo: pela web.
  device_id uuid references device (id),
  kind text not null check (kind in ('document_file')),
  item_id uuid not null,
  owner_id uuid,
  person_id uuid,
  version text not null check (version in ('current', 'previous')),
  action text not null check (action in ('opened', 'downloaded')),
  at timestamptz not null,
  received_at timestamptz not null
);
create index access_log_owner on access_log (owner_id, at desc);
create index access_log_received on access_log (received_at);

alter table change_log drop constraint change_log_entity_check;
alter table change_log add constraint change_log_entity_check
  check (entity in ('person', 'group', 'user', 'list', 'list_item', 'list_favorite', 'tag', 'task', 'task_completion',
    'event', 'event_exception', 'reminder', 'reminder_ack', 'document_type', 'document', 'attachment', 'keep_offline'));
