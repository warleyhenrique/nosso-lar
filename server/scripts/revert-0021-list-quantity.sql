-- Desfaz a migração 0021 (listas sem quantidade, F1.9b), para voltar à versão anterior do servidor sem
-- restaurar o backup inteiro (docs/08-operacao.md, "Voltar a F1.9b").
--
-- Rodar com a API parada, como o usuário do banco: psql "$DATABASE_URL" -f revert-0021-list-quantity.sql
--
-- Volta o texto e a quantidade só do que ninguém mudou depois da migração (o texto ainda é o que ela
-- deixou). O que foi mudado depois fica como está, com a quantidade no texto. Um favorito que foi juntado
-- em outro continua juntado: o texto dele é o do que ficou, então nada se perde.
-- A mudança entra no registro, para chegar aos celulares. Depois, a 0021 pode rodar de novo.

begin;

create or replace function pg_temp.with_quantity(body text, amount text) returns text language sql immutable as $$
  select case when btrim(amount) = '' then body else body || ' ' || btrim(amount) end
$$;

create temporary table reverted_item on commit drop as
select b.id, b.text, b.quantity
from list_quantity_backup b join list_item i on i.id = b.id
where b.entity = 'list_item' and i.deleted_at is null and i.quantity is null
  and i.text = pg_temp.with_quantity(b.text, b.quantity);

update list_item i
set text = r.text, text_key = tag_key(r.text), quantity = nullif(btrim(r.quantity), ''), updated_at = now()
from reverted_item r where r.id = i.id;

with logged as (
  insert into change_log (entity, entity_id, op, fields, at)
  select 'list_item', id, 'upsert', array['text', 'quantity'], now() from reverted_item order by id
  returning seq, entity_id
)
update list_item i set versions = i.versions || jsonb_build_object('text', g.seq, 'quantity', g.seq)
from logged g where g.entity_id = i.id;

create temporary table favorite_candidate on commit drop as
select b.id, f.list_id, b.text, b.quantity
from list_quantity_backup b join list_favorite f on f.id = b.id
where b.entity = 'list_favorite' and b.merged_into is null and f.deleted_at is null and f.quantity is null
  and f.text = pg_temp.with_quantity(b.text, b.quantity);

-- Não volta o favorito cujo texto antigo já é de outro criado depois: seria um repetido. A conta usa o
-- texto que cada um vai ter no fim, para "Mel" com "2" e "Mel 2" com "x" voltarem os dois.
create temporary table reverted_favorite on commit drop as
select c.id, c.text, c.quantity from favorite_candidate c
where not exists (
  select 1 from list_favorite o left join favorite_candidate oc on oc.id = o.id
  where o.list_id = c.list_id and o.id <> c.id and o.deleted_at is null
    and coalesce(tag_key(oc.text), o.text_key) = tag_key(c.text)
);

-- Em dois passos, como na 0021: no meio de um só, dois textos poderiam bater.
update list_favorite f set text_key = 'f1.9b:' || f.id::text from reverted_favorite r where r.id = f.id;
update list_favorite f
set text = r.text, text_key = tag_key(r.text), quantity = nullif(btrim(r.quantity), ''), updated_at = now()
from reverted_favorite r where r.id = f.id;

with logged as (
  insert into change_log (entity, entity_id, op, fields, at)
  select 'list_favorite', id, 'upsert', array['text', 'quantity'], now() from reverted_favorite order by id
  returning seq, entity_id
)
update list_favorite f set versions = f.versions || jsonb_build_object('text', g.seq, 'quantity', g.seq)
from logged g where g.entity_id = f.id;

drop table list_quantity_backup;
delete from schema_migration where name = '0021_list_quantity.sql';

commit;
