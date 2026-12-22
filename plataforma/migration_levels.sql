-- Grivalle Creator Platform · niveis da criadora por GMV aprovado
-- O nivel vem do GMV total aprovado (soma de sales_daily, que o CRM
-- importa do TikTok Shop e da Shopee). 16 niveis, tabela do Vitor:
--   1 Semente 10k · 2 Broto 25k · 3 Muda 50k · 4 Raiz 100k
--   5 Folha 250k · 6 Flor 500k · 7 Cipo 1M · 8 Arbusto 2M
--   9 Arvore 5M · 10 Bosque 10M · 11 Floresta 20M · 12 Mata 30M
--   13 Selva 40M · 14 Sequoia 60M · 15 Floresta Ancestral 80M
--   16 Forca da Natureza 100M
-- creator_progress (security_invoker): ela ve o proprio progresso.
-- community_profiles: so nome, foto, nivel e nome do nivel das
-- criadoras ATIVO. E a base da futura tela de comunidade, onde uma
-- ve o nivel da outra. Nao expoe GMV de ninguem.

create or replace view public.creator_progress
with (security_invoker = true) as
with levels (lvl, name, threshold) as (
  values
    (1, 'Semente', 10000), (2, 'Broto', 25000), (3, 'Muda', 50000),
    (4, 'Raiz', 100000), (5, 'Folha', 250000), (6, 'Flor', 500000),
    (7, 'Cipó', 1000000), (8, 'Arbusto', 2000000), (9, 'Árvore', 5000000),
    (10, 'Bosque', 10000000), (11, 'Floresta', 20000000), (12, 'Mata', 30000000),
    (13, 'Selva', 40000000), (14, 'Sequoia', 60000000),
    (15, 'Floresta Ancestral', 80000000), (16, 'Força da Natureza', 100000000)
),
totals as (
  select c.id as creator_id,
         coalesce(sum(s.gmv), 0) as total_gmv,
         coalesce(sum(s.units), 0) as total_units
  from public.creators c
  left join public.sales_daily s on s.creator_id = c.id
  group by c.id
),
calc as (
  select t.*,
         (select max(l.lvl) from levels l where t.total_gmv >= l.threshold) as lvl
  from totals t
)
select
  calc.creator_id,
  calc.total_gmv,
  calc.total_units,
  coalesce(calc.lvl, 0) as level,
  (select name from levels where levels.lvl = calc.lvl) as level_name,
  coalesce((select threshold from levels where levels.lvl = calc.lvl), 0) as level_threshold,
  (select name from levels where levels.lvl = calc.lvl + 1) as next_level_name,
  (select threshold from levels where levels.lvl = calc.lvl + 1) as next_threshold,
  case when calc.lvl >= 16 then 0
       else (select threshold from levels where levels.lvl = calc.lvl + 1) - calc.total_gmv
  end as gmv_to_next,
  case when calc.lvl >= 16 then 100
       else round(100.0 * (calc.total_gmv - coalesce((select threshold from levels where levels.lvl = calc.lvl), 0))
            / nullif((select threshold from levels where levels.lvl = calc.lvl + 1)
                     - coalesce((select threshold from levels where levels.lvl = calc.lvl), 0), 0))::int
  end as progress_pct
from calc;

create or replace view public.community_profiles as
with levels (lvl, name, threshold) as (
  values
    (1, 'Semente', 10000), (2, 'Broto', 25000), (3, 'Muda', 50000),
    (4, 'Raiz', 100000), (5, 'Folha', 250000), (6, 'Flor', 500000),
    (7, 'Cipó', 1000000), (8, 'Arbusto', 2000000), (9, 'Árvore', 5000000),
    (10, 'Bosque', 10000000), (11, 'Floresta', 20000000), (12, 'Mata', 30000000),
    (13, 'Selva', 40000000), (14, 'Sequoia', 60000000),
    (15, 'Floresta Ancestral', 80000000), (16, 'Força da Natureza', 100000000)
),
totals as (
  select c.id as creator_id, coalesce(sum(s.gmv), 0) as total_gmv
  from public.creators c
  left join public.sales_daily s on s.creator_id = c.id
  where c.status = 'ATIVO'
  group by c.id
)
select
  c.id as creator_id,
  c.name,
  c.avatar_url,
  coalesce((select max(l.lvl) from levels l where t.total_gmv >= l.threshold), 0) as level,
  (select name from levels l where l.lvl = coalesce((select max(l2.lvl) from levels l2 where t.total_gmv >= l2.threshold), 0)) as level_name
from public.creators c
join totals t on t.creator_id = c.id
where c.status = 'ATIVO';

grant select on public.creator_progress to authenticated;
grant select on public.community_profiles to authenticated;
