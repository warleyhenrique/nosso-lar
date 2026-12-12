-- F2.5: tarefa criada a partir de um aviso de saúde (docs/modulos/saude.md). Só acrescenta.
-- `health_person_id` é só da casa: de quem é a saúde do item, para esconder o link de quem não vê.

alter table task
  add column source_kind text check (source_kind in ('vaccination', 'exam')),
  add column source_id uuid,
  add column health_person_id uuid references person (id),
  add constraint task_source_pair check ((source_kind is null) = (source_id is null));

create index task_health_person on task (health_person_id) where health_person_id is not null;
