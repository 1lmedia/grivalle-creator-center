-- Grivalle Creator Platform · migration_points_milestones.sql
-- Marcos de pontos aprovados pelo Vitor em 2026-12-23 (Matrix
-- Controller, item 1). Cole este arquivo inteiro no SQL Editor do
-- Supabase e rode uma vez, depois de migration_pilot.sql.
-- Seguro rodar de novo: create or replace nas funcoes, drop
-- trigger if exists antes de criar, add column if not exists.
--
-- ============================================================
-- Regras desta migracao
-- ============================================================
-- Primeira venda (qualquer valor): +20, event_type 'FIRST_SALE'.
-- Dispara no insert/update de sales_daily, quando o acumulado
-- da criadora passa a ter units > 0 ou gmv > 0. Paga uma vez
-- na vida: a guarda NOT EXISTS olha so o event_type.
--
-- 10 unidades vendidas (acumulado): +50, event_type
-- 'UNITS_10'. Dispara no mesmo trigger de sales_daily, quando
-- sum(units) >= 10. Paga uma vez na vida, mesma guarda.
-- Se um update baixar o acumulado depois, os pontos nao sao
-- retirados (mesma regra da aula desmarcada em migration_pilot).
--
-- Amostra que virou post em ate 7 dias: +30, event_type
-- 'SAMPLE_POST_7D', ref = id do sample_request. Dispara no
-- insert em submissions: procura a amostra SALES_TOOL mais
-- antiga da criadora, do mesmo produto, com status DELIVERED,
-- cuja entrega (delivered_at) esteja ate 7 dias antes do post.
-- Paga uma vez por amostra (guarda por ref).
--
-- delivered_at: sample_requests nao tinha carimbo de entrega.
-- Esta migracao cria a coluna e um trigger que carimba
-- delivered_at = now() na primeira vez que o status vira
-- DELIVERED. Amostras ja DELIVERED antes desta migracao ficam
-- com delivered_at nulo e NAO pagam retroativo sozinhas; se o
-- Vitor quiser creditar o piloto na mao, e um insert manual
-- em points_ledger com event_type 'SAMPLE_POST_7D'.
-- ============================================================

-- ============================================================
-- 1. Carimbo de entrega da amostra
-- ============================================================
alter table public.sample_requests
  add column if not exists delivered_at timestamptz;

create or replace function public.stamp_sample_delivered()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'DELIVERED' and new.delivered_at is null then
    new.delivered_at = now();
  end if;
  return new;
end;
$$;

drop trigger if exists sample_requests_delivered_stamp on public.sample_requests;
create trigger sample_requests_delivered_stamp
  before insert or update on public.sample_requests
  for each row execute function public.stamp_sample_delivered();

-- ============================================================
-- 2. Marcos de venda: primeira venda +20, 10 unidades +50
-- ============================================================
create or replace function public.award_sales_points()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_units bigint;
  v_gmv numeric;
begin
  select coalesce(sum(units), 0), coalesce(sum(gmv), 0)
    into v_units, v_gmv
    from public.sales_daily
    where creator_id = new.creator_id;

  if v_units > 0 or v_gmv > 0 then
    insert into public.points_ledger (creator_id, event_type, points, ref)
    select new.creator_id, 'FIRST_SALE', 20, 'FIRST_SALE'
    where not exists (
      select 1 from public.points_ledger pl
      where pl.creator_id = new.creator_id
        and pl.event_type = 'FIRST_SALE'
    );
  end if;

  if v_units >= 10 then
    insert into public.points_ledger (creator_id, event_type, points, ref)
    select new.creator_id, 'UNITS_10', 50, 'UNITS_10'
    where not exists (
      select 1 from public.points_ledger pl
      where pl.creator_id = new.creator_id
        and pl.event_type = 'UNITS_10'
    );
  end if;

  return new;
end;
$$;

drop trigger if exists sales_daily_points on public.sales_daily;
create trigger sales_daily_points
  after insert or update on public.sales_daily
  for each row execute function public.award_sales_points();

-- ============================================================
-- 3. Amostra entregue que virou post em ate 7 dias: +30
-- ============================================================
create or replace function public.award_sample_post_points()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sample_id uuid;
begin
  select sr.id into v_sample_id
    from public.sample_requests sr
    where sr.creator_id = new.creator_id
      and sr.kind = 'SALES_TOOL'
      and sr.status = 'DELIVERED'
      and sr.delivered_at is not null
      and sr.product = new.product
      and new.created_at >= sr.delivered_at
      and new.created_at <= sr.delivered_at + interval '7 days'
      and not exists (
        select 1 from public.points_ledger pl
        where pl.creator_id = new.creator_id
          and pl.event_type = 'SAMPLE_POST_7D'
          and pl.ref = sr.id::text
      )
    order by sr.delivered_at asc
    limit 1;

  if v_sample_id is not null then
    insert into public.points_ledger (creator_id, event_type, points, ref)
    select new.creator_id, 'SAMPLE_POST_7D', 30, v_sample_id::text
    where not exists (
      select 1 from public.points_ledger pl
      where pl.creator_id = new.creator_id
        and pl.event_type = 'SAMPLE_POST_7D'
        and pl.ref = v_sample_id::text
    );
  end if;

  return new;
end;
$$;

drop trigger if exists submissions_sample_post_points on public.submissions;
create trigger submissions_sample_post_points
  after insert on public.submissions
  for each row execute function public.award_sample_post_points();
