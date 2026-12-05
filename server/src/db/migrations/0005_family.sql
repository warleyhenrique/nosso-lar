-- F1.1a: grupos, responsáveis e a cópia de usuário no celular (docs/03-modelo-de-dados.md).
alter table person add column guardian_user_ids uuid[] not null default '{}';

create table "group" (
  id uuid primary key,
  name text not null,
  color text,
  member_person_ids uuid[] not null default '{}',
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}'
);

alter table "user" add column versions jsonb not null default '{}';

alter table change_log drop constraint change_log_entity_check;
alter table change_log add constraint change_log_entity_check check (entity in ('person', 'group', 'user'));

-- Quem já existia entra no registro, senão nunca chegaria a um celular já pareado.
with logged as (
  insert into change_log (entity, entity_id, op, fields, at)
  select 'user', id, 'upsert', array['person_id', 'login', 'role', 'active'], updated_at
  from "user" order by created_at, id
  returning seq, entity_id
)
update "user" u
set versions = jsonb_build_object('person_id', l.seq, 'login', l.seq, 'role', l.seq, 'active', l.seq)
from logged l where l.entity_id = u.id;
