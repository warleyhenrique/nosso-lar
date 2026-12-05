-- F0.5: sync de pessoa (docs/03-modelo-de-dados.md e 05-sync.md). photo_blob_id entra na F1.1.
alter table person
  add column birth_date date,
  add column kinship text,
  add column phone text,
  add column notes text,
  add column deleted_by uuid references "user" (id),
  add column versions jsonb not null default '{}';

-- Só os nomes dos campos, nunca os valores (ADR 0028).
create table change_log (
  seq bigint generated always as identity primary key,
  entity text not null check (entity in ('person')),
  entity_id uuid not null,
  op text not null check (op in ('upsert', 'delete', 'grant', 'revoke')),
  fields text[] not null,
  user_id uuid references "user" (id),
  device_id uuid references device (id),
  at timestamptz not null
);

create table applied_change (
  change_id uuid primary key,
  user_id uuid not null references "user" (id),
  device_id uuid not null references device (id),
  result jsonb not null,
  at timestamptz not null
);
create index applied_change_at on applied_change (at);

-- Quem já existia entra no registro, senão nunca chegaria a um celular.
with logged as (
  insert into change_log (entity, entity_id, op, fields, user_id, at)
  select 'person', id, case when deleted_at is null then 'upsert' else 'delete' end,
         array['name', 'nickname', 'color', 'lives_here'], created_by, updated_at
  from person order by created_at, id
  returning seq, entity_id
)
update person p
set versions = jsonb_build_object('name', l.seq, 'nickname', l.seq, 'color', l.seq, 'lives_here', l.seq)
from logged l where l.entity_id = p.id;
