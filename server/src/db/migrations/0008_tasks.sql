-- F1.3a: etiquetas e tarefas (docs/03-modelo-de-dados.md e modulos/tarefas.md).
create table tag (
  id uuid primary key,
  name text not null,
  color text not null,
  builtin boolean not null default false,
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}'
);
create unique index tag_name on tag (name) where deleted_at is null;

create table task (
  id uuid primary key,
  title text not null,
  notes text,
  assignee_person_id uuid references person (id),
  assignee_group_id uuid references "group" (id),
  due_date date,
  due_time time,
  tag_ids uuid[] not null default '{}',
  done_at timestamptz,
  done_by uuid references "user" (id),
  created_at timestamptz not null,
  created_by uuid references "user" (id),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by uuid references "user" (id),
  versions jsonb not null default '{}',
  check (assignee_person_id is null or assignee_group_id is null),
  check (due_time is null or due_date is not null)
);
create index task_person on task (assignee_person_id) where deleted_at is null;
create index task_group on task (assignee_group_id) where deleted_at is null;

alter table change_log drop constraint change_log_entity_check;
alter table change_log add constraint change_log_entity_check
  check (entity in ('person', 'group', 'user', 'list', 'list_item', 'list_favorite', 'tag', 'task'));

-- As etiquetas de fábrica, já no registro de mudanças para chegarem aos celulares.
insert into tag (id, name, color, builtin, created_at, updated_at) values
  ('019c0000-0000-7000-8000-00000000e001', 'escola', 'pastel-peach', true, now(), now()),
  ('019c0000-0000-7000-8000-00000000e002', 'saúde', 'pastel-lavender', true, now(), now()),
  ('019c0000-0000-7000-8000-00000000e003', 'casa', 'pastel-sage', true, now(), now()),
  ('019c0000-0000-7000-8000-00000000e004', 'trabalho', 'pastel-sky', true, now(), now());

with logged as (
  insert into change_log (entity, entity_id, op, fields, at)
  select 'tag', id, 'upsert', array['name', 'color', 'builtin'], updated_at from tag order by id
  returning seq, entity_id
)
update tag t
set versions = jsonb_build_object('name', g.seq, 'color', g.seq, 'builtin', g.seq)
from logged g where g.entity_id = t.id;
