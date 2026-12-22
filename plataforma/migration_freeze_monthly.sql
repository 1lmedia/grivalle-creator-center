-- Grivalle Creator Platform · congelamentos mensais da ofensiva
-- Regra do Vitor (2026-12-22): cada criadora recebe 4 congelamentos
-- a cada 30 dias, contados da criacao da conta, e eles ACUMULAM:
-- o que ela nao usou soma com a recarga nova. Isso cobre fins de
-- semana e dias de descanso sem matar a ofensiva.
-- A recarga e creditada por codigo: a view streak_status mostra o
-- saldo com as recargas vencidas, e a funcao apply_post_day credita
-- de verdade no proximo post. Sem teto.

alter table public.streak_state
  add column if not exists freeze_anchor date,
  add column if not exists freeze_periods_credited integer not null default 0;
alter table public.streak_state alter column freezes_left set default 4;

update public.streak_state s
  set freeze_anchor = public.streak_day(c.created_at)
  from public.creators c
  where c.id = s.creator_id and s.freeze_anchor is null;

create or replace function public.apply_post_day(p_creator uuid, p_day date)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_state public.streak_state%rowtype;
  v_missed integer;
  v_due integer;
  v_anchor date;
begin
  insert into public.streak_state (creator_id, freezes_left, freeze_anchor)
    select p_creator, 4, public.streak_day(created_at)
    from public.creators where id = p_creator
    on conflict (creator_id) do nothing;
  select * into v_state from public.streak_state
    where creator_id = p_creator for update;
  v_anchor := coalesce(v_state.freeze_anchor, p_day);
  v_due := greatest(0, ((p_day - v_anchor) / 30) - v_state.freeze_periods_credited);
  if v_due > 0 then
    update public.streak_state
      set freezes_left = freezes_left + 4 * v_due,
          freeze_periods_credited = freeze_periods_credited + v_due
      where creator_id = p_creator;
    v_state.freezes_left := v_state.freezes_left + 4 * v_due;
  end if;
  if v_state.last_post_day is null then
    update public.streak_state
      set current_streak = 1, longest_streak = greatest(longest_streak, 1),
          last_post_day = p_day, updated_at = now()
      where creator_id = p_creator;
  elsif p_day = v_state.last_post_day then
    null;
  elsif p_day = v_state.last_post_day + 1 then
    update public.streak_state
      set current_streak = current_streak + 1,
          longest_streak = greatest(longest_streak, current_streak + 1),
          last_post_day = p_day, updated_at = now()
      where creator_id = p_creator;
  elsif p_day > v_state.last_post_day + 1 then
    v_missed := p_day - v_state.last_post_day - 1;
    if v_missed <= v_state.freezes_left then
      update public.streak_state
        set current_streak = current_streak + 1,
            longest_streak = greatest(longest_streak, current_streak + 1),
            freezes_left = freezes_left - v_missed,
            last_post_day = p_day, updated_at = now()
        where creator_id = p_creator;
    else
      update public.streak_state
        set current_streak = 1, last_post_day = p_day, updated_at = now()
        where creator_id = p_creator;
    end if;
  end if;
end $$;

create or replace view public.streak_status
with (security_invoker = true) as
with base as (
  select
    c.id as creator_id,
    s.last_post_day,
    s.current_streak,
    s.longest_streak,
    public.streak_day(now()) as today,
    coalesce(s.freeze_anchor, public.streak_day(c.created_at)) as anchor,
    coalesce(s.freeze_periods_credited, 0) as credited,
    coalesce(s.freezes_left, 4) as stored_freezes
  from public.creators c
  left join public.streak_state s on s.creator_id = c.id
),
calc as (
  select *,
    stored_freezes + 4 * greatest(0, ((today - anchor) / 30) - credited) as freezes_avail
  from base
)
select
  creator_id,
  today,
  last_post_day,
  (last_post_day = today) as posted_today,
  case
    when last_post_day is null then 0
    when today - last_post_day <= 1 then current_streak
    when (today - last_post_day - 1) <= freezes_avail then current_streak
    else 0
  end as current_streak,
  coalesce(longest_streak, 0) as longest_streak,
  case
    when last_post_day is null then freezes_avail
    when today - last_post_day <= 1 then freezes_avail
    when (today - last_post_day - 1) <= freezes_avail
      then freezes_avail - (today - last_post_day - 1)
    else freezes_avail
  end as freezes_left,
  case
    when last_post_day is null then 'NONE'
    when last_post_day = today then 'POSTED_TODAY'
    when today - last_post_day = 1 then 'AT_RISK'
    when (today - last_post_day - 1) <= freezes_avail then 'FROZEN'
    else 'BROKEN'
  end as status
from calc;
