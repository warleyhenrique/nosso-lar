-- Desfaz a migração 0021 (listas sem quantidade, F1.9b), para voltar à versão anterior do servidor sem
-- restaurar o backup inteiro (docs/08-operacao.md, "Voltar a F1.9b").
--
-- Rodar com a API parada, como o usuário do banco: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f revert-0021-list-quantity.sql
--
-- Volta o texto e a quantidade só do que ninguém mudou depois da migração (o texto ainda é o que ela
-- deixou). O que foi mudado depois fica como está, com a quantidade no texto. O favorito que ela juntou em
-- outro de mesmo texto volta, com o uso de antes, que sai do outro.
-- Tudo entra no registro, para chegar aos celulares. Depois, a 0021 pode rodar de novo.

begin;

-- Na fila do sync (`lockSync`), para nenhuma mudança da API passar no meio, se ela estiver no ar.
select pg_advisory_xact_lock(727002);

create or replace function pg_temp.with_quantity(body text, amount text) returns text language sql immutable as $$
  select case when btrim(amount) = '' then body else body || ' ' || btrim(amount) end
$$;

-- Itens.
create temporary table reverted_item on commit drop as
select b.id, b.text, b.text_key, b.quantity
from list_quantity_backup b join list_item i on i.id = b.id
where b.entity = 'list_item' and i.deleted_at is null and i.quantity is null
  and i.text = pg_temp.with_quantity(b.text, b.quantity);

update list_item i
set text = r.text, text_key = r.text_key, quantity = nullif(btrim(r.quantity), ''), updated_at = now()
from reverted_item r where r.id = i.id;

with logged as (
  insert into change_log (entity, entity_id, op, fields, at)
  select 'list_item', id, 'upsert', array['text', 'quantity'], now() from reverted_item order by id
  returning seq, entity_id
)
update list_item i set versions = i.versions || jsonb_build_object('text', g.seq, 'quantity', g.seq)
from logged g where g.entity_id = i.id;

-- Favoritos: os que a migração mudou e ninguém mexeu depois, e os que ela juntou e apagou.
create temporary table favorite_candidate on commit drop as
select b.id, f.list_id, b.text, b.text_key as old_key, b.quantity, b.use_count, b.merged_into,
       b.merged_into is not null as merged
from list_quantity_backup b join list_favorite f on f.id = b.id
where b.entity = 'list_favorite'
  and (
    (b.merged_into is null and f.deleted_at is null and f.quantity is null
      and f.text = pg_temp.with_quantity(b.text, b.quantity))
    or (b.merged_into is not null and f.deleted_at is not null and f.text = '')
  );

-- Não volta o favorito cujo texto antigo já é de outro criado depois: seria um repetido. A conta usa o
-- texto que cada um vai ter no fim, para "Mel" com "pote" e "Mel pote" com "2" voltarem os dois.
create temporary table reverted_favorite on commit drop as
select c.* from favorite_candidate c
where not exists (
  select 1 from (
    select o.id, o.list_id, coalesce(oc.old_key, o.text_key) as key
    from list_favorite o left join favorite_candidate oc on oc.id = o.id
    where o.deleted_at is null or oc.merged
  ) other
  where other.list_id = c.list_id and other.id <> c.id and other.key = c.old_key
);

-- Em dois passos, como na 0021: no meio de um só, dois textos poderiam bater.
update list_favorite f set text_key = 'f1.9b:' || f.id::text
from reverted_favorite r where r.id = f.id and not r.merged;
update list_favorite f
set text = r.text, text_key = r.old_key, quantity = nullif(btrim(r.quantity), ''),
    use_count = case when r.merged then coalesce(r.use_count, 0) else f.use_count end,
    deleted_at = null, deleted_by = null, updated_at = now()
from reverted_favorite r where r.id = f.id;

-- O uso que a migração somou no que ficou sai dele, até zero.
create temporary table unmerged on commit drop as
select r.merged_into as keeper, sum(coalesce(r.use_count, 0))::int as total
from reverted_favorite r join list_favorite k on k.id = r.merged_into and k.deleted_at is null
where r.merged group by r.merged_into;

update list_favorite k set use_count = greatest(0, k.use_count - u.total), updated_at = now()
from unmerged u where u.keeper = k.id;

-- Um que ficou e também volta o próprio texto recebe tudo numa mudança só.
with touched as (
  select r.id,
         case when r.merged then array['list_id', 'text', 'quantity', 'use_count'] else array['text', 'quantity'] end
           as fields
  from reverted_favorite r
  union all
  select u.keeper, array['use_count'] from unmerged u
), joined as (
  select id, array_agg(distinct field) as fields from touched, unnest(fields) as field group by id
), logged as (
  insert into change_log (entity, entity_id, op, fields, at)
  select 'list_favorite', id, 'upsert', fields, now() from joined order by id
  returning seq, entity_id, fields
)
update list_favorite f
set versions = f.versions || (select jsonb_object_agg(field, g.seq) from unnest(g.fields) as field)
from logged g where g.entity_id = f.id;

drop table list_quantity_backup;
delete from schema_migration where name = '0021_list_quantity.sql';

commit;
