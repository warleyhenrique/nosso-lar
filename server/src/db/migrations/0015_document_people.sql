-- F1.6c: documento de uma ou mais pessoas (docs/modulos/documentos.md). `person_id` fica, sem uso,
-- até uma fatia própria tirá-lo. Voltar à versão anterior do servidor depois desta migração não é seguro
-- (os documentos novos não gravam `person_id`): só restaurando o backup.
alter table document add column person_ids uuid[] not null default '{}';
update document set person_ids = array[person_id] where person_id is not null and deleted_at is null;

alter table document drop constraint document_check;
alter table document add constraint document_check
  check (deleted_at is not null or (cardinality(person_ids) >= 1 and type_id is not null));
drop index document_person;
create index document_people on document using gin (person_ids) where deleted_at is null;

-- Cada documento vivo entra de novo no registro com o campo novo, como na 0012, para chegar aos celulares.
with logged as (
  insert into change_log (entity, entity_id, op, fields, at)
  select 'document', id, 'upsert', array['person_ids'], updated_at
  from document where deleted_at is null order by id
  returning seq, entity_id
)
update document d set versions = (d.versions - 'person_id') || jsonb_build_object('person_ids', g.seq)
from logged g where g.entity_id = d.id;
-- As entradas antigas passam a dizer o nome novo (o pull ainda manda `person_id` ao app antigo).
update change_log set fields = array_replace(fields, 'person_id', 'person_ids') where entity = 'document';

alter table access_log add column person_ids uuid[];
update access_log set person_ids = array[person_id] where person_id is not null;
