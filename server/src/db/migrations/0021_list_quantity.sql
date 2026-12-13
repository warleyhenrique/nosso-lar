-- F1.9b: listas sem quantidade (ADR 0045, docs/modulos/listas.md). A quantidade guardada vai para o fim
-- do texto ("Leite" e "2" viram "Leite 2") e `quantity` fica sempre nula: só o app anterior ainda a manda,
-- e a casa junta ao texto (docs/05-sync.md). Nada se perde: o texto e a quantidade de antes ficam em
-- `list_quantity_backup`, e `server/scripts/revert-0021-list-quantity.sql` desfaz (docs/08-operacao.md).

create table list_quantity_backup (
  entity text not null check (entity in ('list_item', 'list_favorite')),
  id uuid not null,
  text text not null,
  text_key text not null,
  quantity text not null,
  use_count integer,
  -- Favorito que ficou com o mesmo texto de outro: foi juntado nele (o uso somado) e apagado. O script
  -- de volta o traz de novo.
  merged_into uuid,
  migrated_at timestamptz not null default now(),
  primary key (entity, id)
);

-- O texto com a quantidade no fim. A chave segue o `textKey` do servidor: a parte nova passa pela
-- `tag_key` (0010), que tira acento, caixa e espaço repetido.
create or replace function pg_temp.with_quantity(body text, amount text) returns text language sql immutable as $$
  select case when btrim(amount) = '' then body else body || ' ' || btrim(amount) end
$$;
create or replace function pg_temp.key_with_quantity(body_key text, amount text) returns text language sql immutable as $$
  select case when btrim(amount) = '' then body_key else body_key || ' ' || tag_key(btrim(amount)) end
$$;

-- Itens: não há dois iguais no banco que impeçam, então todos mudam.
insert into list_quantity_backup (entity, id, text, text_key, quantity)
select 'list_item', id, text, text_key, quantity from list_item where deleted_at is null and quantity is not null;

update list_item i
set text = pg_temp.with_quantity(i.text, i.quantity),
    text_key = pg_temp.key_with_quantity(i.text_key, i.quantity),
    quantity = null,
    updated_at = now()
from list_quantity_backup b
where b.entity = 'list_item' and b.id = i.id;

with logged as (
  insert into change_log (entity, entity_id, op, fields, at)
  select 'list_item', id, 'upsert', array['text', 'quantity'], now()
  from list_quantity_backup where entity = 'list_item' order by id
  returning seq, entity_id
)
update list_item i set versions = i.versions || jsonb_build_object('text', g.seq, 'quantity', g.seq)
from logged g where g.entity_id = i.id;

-- Favoritos: um por texto em cada lista (índice `list_favorite_text`).
insert into list_quantity_backup (entity, id, text, text_key, quantity, use_count)
select 'list_favorite', id, text, text_key, quantity, use_count
from list_favorite where deleted_at is null and quantity is not null;

create temporary table favorite_fold on commit drop as
select f.id, pg_temp.with_quantity(f.text, f.quantity) as text,
       pg_temp.key_with_quantity(f.text_key, f.quantity) as text_key
from list_favorite f join list_quantity_backup b on b.entity = 'list_favorite' and b.id = f.id;

-- Com o texto novo, dois favoritos da mesma lista podem ficar iguais ("Leite" com "2" e "Leite 2").
-- Fica o que não mudou; entre os que mudaram, o mais usado. O uso dos outros vai para ele.
create temporary table favorite_merge on commit drop as
with keyed as (
  select f.id, f.list_id, coalesce(o.text_key, f.text_key) as key, f.use_count, o.id is not null as folded
  from list_favorite f left join favorite_fold o on o.id = f.id
  where f.deleted_at is null
)
select id, keeper, use_count from (
  select id, use_count,
         first_value(id) over (partition by list_id, key order by folded, use_count desc, id) as keeper
  from keyed
) ranked
where id <> keeper;

update list_quantity_backup b set merged_into = m.keeper
from favorite_merge m where b.entity = 'list_favorite' and b.id = m.id;

-- Apagar como a casa apaga (`erase`): a marca de exclusão vai aos celulares.
insert into change_log (entity, entity_id, op, fields, at)
select 'list_favorite', id, 'delete', '{}', now() from favorite_merge order by id;
update list_favorite f
set text = '', text_key = '', quantity = null, use_count = 0, versions = '{}', deleted_at = now(), updated_at = now()
from favorite_merge m where m.id = f.id;

-- Em dois passos: no meio de um só, um texto novo poderia bater com o antigo de outro que ainda vai mudar.
update list_favorite f set text_key = 'f1.9b:' || f.id::text from favorite_fold o where o.id = f.id and f.deleted_at is null;
update list_favorite f set text = o.text, text_key = o.text_key, quantity = null, updated_at = now()
from favorite_fold o where o.id = f.id and f.deleted_at is null;

update list_favorite f set use_count = f.use_count + s.total
from (select keeper, sum(use_count)::int as total from favorite_merge group by keeper) s
where s.keeper = f.id;

with touched as (
  select f.id,
         array_remove(array[
           case when o.id is not null then 'text' end,
           case when o.id is not null then 'quantity' end,
           case when k.keeper is not null then 'use_count' end
         ], null) as fields
  from list_favorite f
  left join favorite_fold o on o.id = f.id
  left join (select distinct keeper from favorite_merge) k on k.keeper = f.id
  where f.deleted_at is null and (o.id is not null or k.keeper is not null)
), logged as (
  insert into change_log (entity, entity_id, op, fields, at)
  select 'list_favorite', id, 'upsert', fields, now() from touched order by id
  returning seq, entity_id, fields
)
update list_favorite f
set versions = f.versions || (select jsonb_object_agg(field, g.seq) from unnest(g.fields) as field)
from logged g where g.entity_id = f.id;
