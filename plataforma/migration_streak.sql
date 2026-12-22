-- Grivalle Creator Platform · ofensiva (streak de postagem)
-- Regra do Vitor (2026-12-22): 1 video ou 1 link no dia mantem a
-- chama acesa. O dia da ofensiva fecha as 02:00 de Brasilia, ou
-- seja, cada dia tem 26 horas de janela (postar ate 02:00 ainda
-- conta para o dia anterior). Faltou um dia, a ofensiva zera,
-- EXCETO se ela tiver congelamentos: cada criadora comeca com 3
-- congelamentos e cada um cobre 1 dia perdido sem zerar a
-- ofensiva (dia congelado preserva, mas nao soma +1).
-- Tudo calculado por codigo no banco: gatilho em submissions.

create table if not exists public.streak_state (
  creator_id uuid primary key references public.creators (id) on delete cascade,
  current_streak integer not null default 0,
  longest_streak integer not null default 0,
  last_post_day date,
  freezes_left integer not null default 3,
  updated_at timestamptz not null default now()
);
alter table public.streak_state enable row level security;
drop policy if exists streak_select_own on public.streak_state;
create policy streak_select_own on public.streak_state
  for select to authenticated using (creator_id = auth.uid());
grant select on public.streak_state to authenticated;
grant select, insert, update, delete on public.streak_state to service_role;

create or replace function public.streak_day(ts timestamptz)
returns date language sql immutable as
$$ select ((ts at time zone 'America/Sao_Paulo') - interval '2 hours')::date $$;

create or replace function public.apply_post_day(p_creator uuid, p_day date)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_state public.streak_state%rowtype;
  v_missed integer;
begin
  insert into public.streak_state (creator_id) values (p_creator)
    on conflict (creator_id) do nothing;
  select * into v_state from public.streak_state
    where creator_id = p_creator for update;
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

create or replace function public.trg_submission_streak()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.apply_post_day(new.creator_id, public.streak_day(new.created_at));
  return new;
end $$;

drop trigger if exists submission_streak on public.submissions;
create trigger submission_streak
  after insert on public.submissions
  for each row execute function public.trg_submission_streak();

-- Recalcula a partir das submissoes que ja existem, em ordem.
do $$
declare r record;
begin
  for r in
    select creator_id, public.streak_day(created_at) as d
    from public.submissions order by created_at
  loop
    perform public.apply_post_day(r.creator_id, r.d);
  end loop;
end $$;

-- Leitura: aplica a mesma regra na hora de mostrar, para a
-- ofensiva aparecer zerada (ou congelada) mesmo antes do
-- proximo post confirmar o estado.
create or replace view public.streak_status
with (security_invoker = true) as
select
  c.id as creator_id,
  public.streak_day(now()) as today,
  s.last_post_day,
  (s.last_post_day = public.streak_day(now())) as posted_today,
  case
    when s.last_post_day is null then 0
    when public.streak_day(now()) - s.last_post_day <= 1 then s.current_streak
    when (public.streak_day(now()) - s.last_post_day - 1) <= s.freezes_left then s.current_streak
    else 0
  end as current_streak,
  coalesce(s.longest_streak, 0) as longest_streak,
  case
    when s.last_post_day is null then 3
    when public.streak_day(now()) - s.last_post_day <= 1 then s.freezes_left
    when (public.streak_day(now()) - s.last_post_day - 1) <= s.freezes_left
      then s.freezes_left - (public.streak_day(now()) - s.last_post_day - 1)
    else s.freezes_left
  end as freezes_left,
  case
    when s.last_post_day is null then 'NONE'
    when s.last_post_day = public.streak_day(now()) then 'POSTED_TODAY'
    when public.streak_day(now()) - s.last_post_day = 1 then 'AT_RISK'
    when (public.streak_day(now()) - s.last_post_day - 1) <= s.freezes_left then 'FROZEN'
    else 'BROKEN'
  end as status
from public.creators c
left join public.streak_state s on s.creator_id = c.id;

grant select on public.streak_status to authenticated;
grant select on public.streak_status to service_role;
