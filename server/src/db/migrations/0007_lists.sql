-- F1.2a: listas, itens e favoritos (docs/03-modelo-de-dados.md e modulos/listas.md).
create table list (
  id uuid primary key,
  name text not null,
  kind text not null check (kind in ('shopping', 'other')),
  icon text not null default 'list',
  position double precision not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}'
);

-- text_key é o texto sem acento, caixa e espaços repetidos. Só do servidor.
create table list_item (
  id uuid primary key,
  list_id uuid not null references list (id),
  text text not null,
  text_key text not null default '',
  quantity text,
  checked boolean not null default false,
  checked_by uuid references "user" (id),
  checked_at timestamptz,
  requested_by_person_id uuid references person (id),
  position double precision not null default 0,
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}'
);
create index list_item_list on list_item (list_id) where deleted_at is null;

create table list_favorite (
  id uuid primary key,
  list_id uuid not null references list (id),
  text text not null,
  text_key text not null default '',
  quantity text,
  use_count integer not null default 0,
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}'
);
create unique index list_favorite_text on list_favorite (list_id, text_key) where deleted_at is null;

alter table change_log drop constraint change_log_entity_check;
alter table change_log add constraint change_log_entity_check
  check (entity in ('person', 'group', 'user', 'list', 'list_item', 'list_favorite'));

-- Carga inicial: a lista "Mercado", já no registro de mudanças para chegar aos celulares.
insert into list (id, name, kind, icon, created_at, updated_at)
values ('019c0000-0000-7000-8000-00000000d001', 'Mercado', 'shopping', 'cart', now(), now());

with logged as (
  insert into change_log (entity, entity_id, op, fields, at)
  select 'list', id, 'upsert', array['name', 'kind', 'icon', 'position', 'archived'], updated_at from list
  returning seq, entity_id
)
update list l
set versions = jsonb_build_object('name', g.seq, 'kind', g.seq, 'icon', g.seq, 'position', g.seq, 'archived', g.seq)
from logged g where g.entity_id = l.id;
