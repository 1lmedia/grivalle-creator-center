-- Grivalle Creator Platform · habito diario da criadora
-- Tres pecas para ela entrar e usar todo dia:
-- 1) Plano de hoje (daily_actions): checklist diario. POST_TODAY e
--    TRAINING marcam sozinhos por gatilho; os demais ela marca.
-- 2) Ideia do dia (content_ideas): banco de ideias prontas com
--    angulo, hook, roteiro curto, exemplo e CTA. Ela salva e marca
--    "vou fazer essa" (idea_saves: SAVED, MAKING, DONE).
-- 3) Desempenho: usa sales_daily que ja existe (comissao e vendas
--    recentes sao lidos direto dela, sem tabela nova).
-- O dia usado aqui e o mesmo dia da ofensiva (fecha as 02:00).

create table if not exists public.daily_actions (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.creators (id) on delete cascade,
  action_date date not null,
  action_key text not null check (action_key in ('POST_TODAY', 'IDEA_HOOK', 'COMMENTS', 'TRAINING')),
  done_at timestamptz not null default now(),
  unique (creator_id, action_date, action_key)
);
alter table public.daily_actions enable row level security;
drop policy if exists daily_actions_own on public.daily_actions;
create policy daily_actions_own on public.daily_actions
  for all to authenticated
  using (creator_id = auth.uid()) with check (creator_id = auth.uid());
grant select, insert, update, delete on public.daily_actions to authenticated;
grant select, insert, update, delete on public.daily_actions to service_role;

create table if not exists public.content_ideas (
  id uuid primary key default gen_random_uuid(),
  product public.product_code not null,
  title text not null,
  angle text not null,
  hook text not null,
  script text not null,
  example_url text,
  cta text not null,
  sort integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.content_ideas enable row level security;
drop policy if exists content_ideas_read on public.content_ideas;
create policy content_ideas_read on public.content_ideas
  for select to authenticated using (active = true);
grant select on public.content_ideas to authenticated;
grant select, insert, update, delete on public.content_ideas to service_role;

create table if not exists public.idea_saves (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.creators (id) on delete cascade,
  idea_id uuid not null references public.content_ideas (id) on delete cascade,
  state text not null check (state in ('SAVED', 'MAKING', 'DONE')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (creator_id, idea_id)
);
alter table public.idea_saves enable row level security;
drop policy if exists idea_saves_own on public.idea_saves;
create policy idea_saves_own on public.idea_saves
  for all to authenticated
  using (creator_id = auth.uid()) with check (creator_id = auth.uid());
grant select, insert, update, delete on public.idea_saves to authenticated;
grant select, insert, update, delete on public.idea_saves to service_role;

create or replace function public.mark_daily_action(p_creator uuid, p_day date, p_key text)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.daily_actions (creator_id, action_date, action_key)
  values (p_creator, p_day, p_key)
  on conflict (creator_id, action_date, action_key) do nothing;
end $$;

create or replace function public.trg_submission_daily()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.mark_daily_action(new.creator_id, public.streak_day(new.created_at), 'POST_TODAY');
  return new;
end $$;

drop trigger if exists submission_daily on public.submissions;
create trigger submission_daily
  after insert on public.submissions
  for each row execute function public.trg_submission_daily();

create or replace function public.trg_lesson_daily()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.mark_daily_action(new.creator_id, public.streak_day(new.completed_at), 'TRAINING');
  return new;
end $$;

drop trigger if exists lesson_daily on public.lesson_progress;
create trigger lesson_daily
  after insert on public.lesson_progress
  for each row execute function public.trg_lesson_daily();

-- Submissoes e aulas que ja existem tambem contam para os dias delas.
insert into public.daily_actions (creator_id, action_date, action_key)
select creator_id, public.streak_day(created_at), 'POST_TODAY'
from public.submissions
on conflict (creator_id, action_date, action_key) do nothing;

insert into public.daily_actions (creator_id, action_date, action_key)
select creator_id, public.streak_day(completed_at), 'TRAINING'
from public.lesson_progress
on conflict (creator_id, action_date, action_key) do nothing;
