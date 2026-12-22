-- Grivalle Creator Platform · schema.sql
-- Cole este arquivo inteiro no SQL Editor do Supabase e rode uma vez.
-- Cria tabelas, enums, RLS, trigger de cadastro, funcao de amostra e a view de pontos.
-- Seguro rodar de novo: usa IF NOT EXISTS e ON CONFLICT onde faz sentido.

create extension if not exists pgcrypto;

-- ============================================================
-- Enums
-- ============================================================
do $$ begin
  create type public.product_code as enum ('MAGM7', 'CREATINA');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.creator_type as enum ('AFILIADO', 'INFLUENCIADOR', 'HIBRIDO');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.creator_status as enum ('NOVO', 'ATIVO', 'PAUSADO', 'PERDIDO');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.sample_status as enum ('PENDING', 'APPROVED', 'REJECTED', 'SHIPPED', 'DELIVERED');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.sample_kind as enum ('SALES_TOOL', 'COLLAB');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.submission_kind as enum ('LINK', 'VIDEO');
exception when duplicate_object then null; end $$;

-- ============================================================
-- Helpers
-- ============================================================
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.only_digits(t text)
returns text
language sql
immutable
as $$
  select regexp_replace(coalesce(t, ''), '\D', '', 'g');
$$;

-- ============================================================
-- products (catalogo publico para usuarias autenticadas)
-- ============================================================
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  code public.product_code unique not null,
  name text not null,
  description text,
  usage text,
  official_page text,
  commission_tiktok_percent numeric,
  commission_shopee_percent numeric,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.products (code, name, description, usage, official_page, commission_tiktok_percent, commission_shopee_percent)
values
  ('MAGM7', 'MAG M7 · Magnésio 7 em 1',
   'Suplemento em cápsulas com 7 tipos de magnésio em um único produto.',
   '2 cápsulas por dia, conforme o rótulo.',
   'https://grivalle.com.br/magnesio-1', 12, 15),
  ('CREATINA', 'Creatina Skin 7 em 1',
   'Creatina com colágeno e ingredientes de rotina de beleza, feita para mulheres.',
   '10 g por dia, misturado em água.',
   'https://grivalle.com.br/novacreatina-pink', 12, null)
on conflict (code) do update set
  name = excluded.name,
  description = excluded.description,
  usage = excluded.usage,
  official_page = excluded.official_page,
  commission_tiktok_percent = excluded.commission_tiktok_percent,
  commission_shopee_percent = excluded.commission_shopee_percent;

-- ============================================================
-- campaigns
-- ============================================================
create table if not exists public.campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  product_id uuid references public.products (id) on delete set null,
  description text,
  commission_percent numeric,
  starts_at timestamptz,
  ends_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.campaigns (name, product_id, description, commission_percent)
select 'Campanha MAG M7 · comissão padrão', p.id,
       'Poste seus vídeos do MAG M7 com seu link de afiliada e envie os links pela plataforma.', 15
from public.products p where p.code = 'MAGM7'
  and not exists (select 1 from public.campaigns c where c.name = 'Campanha MAG M7 · comissão padrão');

insert into public.campaigns (name, product_id, description, commission_percent)
select 'Campanha Creatina Skin · comissão padrão', p.id,
       'Poste seus vídeos da Creatina Skin com seu link de afiliada e envie os links pela plataforma.', 12
from public.products p where p.code = 'CREATINA'
  and not exists (select 1 from public.campaigns c where c.name = 'Campanha Creatina Skin · comissão padrão');

-- ============================================================
-- creators (identidade = WhatsApp, somente digitos, unico)
-- ============================================================
create table if not exists public.creators (
  id uuid primary key references auth.users (id) on delete cascade,
  whatsapp text unique check (whatsapp is null or whatsapp ~ '^[0-9]{10,15}$'),
  name text,
  tiktok_handle text,
  instagram_handle text,
  crm_code text unique,
  product_focus public.product_code,
  creator_type public.creator_type,
  status public.creator_status not null default 'NOVO',
  ship_name text,
  ship_cep text,
  ship_street text,
  ship_number text,
  ship_complement text,
  ship_district text,
  ship_city text,
  ship_state text,
  affiliate_links jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists creators_touch on public.creators;
create trigger creators_touch
  before update on public.creators
  for each row execute function public.touch_updated_at();

-- ============================================================
-- points_ledger (CRM e o dono das regras de pontos)
-- ============================================================
create table if not exists public.points_ledger (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.creators (id) on delete cascade,
  event_type text not null,
  points integer not null,
  ref text,
  created_at timestamptz not null default now()
);
create index if not exists points_ledger_creator_idx on public.points_ledger (creator_id, created_at desc);

-- ============================================================
-- sales_daily (importado do TikTok Shop e da Shopee pelo CRM)
-- ============================================================
create table if not exists public.sales_daily (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.creators (id) on delete cascade,
  sale_date date not null,
  platform text not null check (platform in ('TIKTOK', 'SHOPEE')),
  gmv numeric not null default 0,
  units integer not null default 0,
  commission numeric not null default 0,
  created_at timestamptz not null default now(),
  unique (creator_id, sale_date, platform)
);
create index if not exists sales_daily_creator_idx on public.sales_daily (creator_id, sale_date desc);

-- ============================================================
-- sample_requests (plataforma pede, CRM aprova)
-- ============================================================
create table if not exists public.sample_requests (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.creators (id) on delete cascade,
  product public.product_code not null,
  kind public.sample_kind not null default 'SALES_TOOL',
  status public.sample_status not null default 'PENDING',
  recipient_name text,
  cep text,
  street text,
  number text,
  complement text,
  district text,
  city text,
  state text,
  tracking_code text,
  crm_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sample_requests_creator_idx on public.sample_requests (creator_id, created_at desc);

drop trigger if exists sample_requests_touch on public.sample_requests;
create trigger sample_requests_touch
  before update on public.sample_requests
  for each row execute function public.touch_updated_at();

-- ============================================================
-- submissions (links e videos enviados pela criadora)
-- ============================================================
create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.creators (id) on delete cascade,
  kind public.submission_kind not null,
  product public.product_code not null,
  post_url text,
  drive_url text,
  platform text,
  collab_consent_at timestamptz,
  crm_synced_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists submissions_creator_idx on public.submissions (creator_id, created_at desc);

create or replace function public.set_submission_platform()
returns trigger
language plpgsql
as $$
begin
  if new.platform is null and new.post_url is not null then
    new.platform = case
      when new.post_url ilike '%tiktok.com%' then 'TikTok'
      when new.post_url ilike '%shopee%' then 'Shopee'
      when new.post_url ilike '%instagram.com%' then 'Instagram'
      when new.post_url ilike '%youtu%' then 'YouTube'
      else 'Link'
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists submissions_platform on public.submissions;
create trigger submissions_platform
  before insert or update on public.submissions
  for each row execute function public.set_submission_platform();

-- ============================================================
-- courses, lessons, lesson_progress
-- ============================================================
create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  position integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.lessons (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses (id) on delete cascade,
  title text not null,
  description text,
  video_url text,
  position integer not null default 0,
  points integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists lessons_course_idx on public.lessons (course_id, position);

create table if not exists public.lesson_progress (
  creator_id uuid not null references public.creators (id) on delete cascade,
  lesson_id uuid not null references public.lessons (id) on delete cascade,
  completed_at timestamptz not null default now(),
  primary key (creator_id, lesson_id)
);

insert into public.courses (id, title, description, position)
values ('00000000-0000-4000-8000-0000000000c1', 'Primeiros passos na Grivalle',
        'Do cadastro ao primeiro vídeo postado, em aulas curtas.', 1)
on conflict (id) do nothing;

insert into public.lessons (id, course_id, title, description, position, points)
values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000c1',
   'Bem-vinda à plataforma', 'Veja onde fica cada coisa: pontos, vendas, amostra e envios.', 1, 10),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000c1',
   'Como gravar seu primeiro vídeo', 'O formato que funciona: teste o produto na câmera, sem complicar.', 2, 10),
  ('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000c1',
   'Como pegar seu link de afiliada', 'Gere seu link, salve ele em Meus Dados e use sempre o mesmo.', 3, 10)
on conflict (id) do nothing;

-- ============================================================
-- sync_events (fila compacta para o CRM: uma linha por evento)
-- ============================================================
create table if not exists public.sync_events (
  id bigint generated always as identity primary key,
  creator_whatsapp text,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  consumed_at timestamptz
);
create index if not exists sync_events_open_idx on public.sync_events (created_at) where consumed_at is null;

create or replace function public.log_sync_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_whatsapp text;
  v_type text;
begin
  select whatsapp into v_whatsapp from public.creators where id = new.creator_id;
  v_type = case tg_table_name
    when 'submissions' then 'submission_' || lower(new.kind::text)
    when 'sample_requests' then 'sample_requested'
    when 'lesson_progress' then 'lesson_completed'
    else tg_table_name || '_created'
  end;
  insert into public.sync_events (creator_whatsapp, event_type, payload)
  values (v_whatsapp, v_type, to_jsonb(new));
  return new;
end;
$$;

drop trigger if exists submissions_sync on public.submissions;
create trigger submissions_sync
  after insert on public.submissions
  for each row execute function public.log_sync_event();

drop trigger if exists sample_requests_sync on public.sample_requests;
create trigger sample_requests_sync
  after insert on public.sample_requests
  for each row execute function public.log_sync_event();

drop trigger if exists lesson_progress_sync on public.lesson_progress;
create trigger lesson_progress_sync
  after insert on public.lesson_progress
  for each row execute function public.log_sync_event();

-- ============================================================
-- Cadastro: trigger em auth.users cria a linha em creators
-- Le whatsapp, name e tiktok_handle dos metadados do signup.
-- ============================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_whatsapp text := public.only_digits(new.raw_user_meta_data ->> 'whatsapp');
begin
  insert into public.creators (id, whatsapp, name, tiktok_handle)
  values (
    new.id,
    nullif(v_whatsapp, ''),
    new.raw_user_meta_data ->> 'name',
    new.raw_user_meta_data ->> 'tiktok_handle'
  )
  on conflict (id) do nothing;
  return new;
exception when unique_violation then
  -- WhatsApp ja cadastrado em outra conta: nao quebra o signup.
  insert into public.creators (id, name, tiktok_handle)
  values (new.id, new.raw_user_meta_data ->> 'name', new.raw_user_meta_data ->> 'tiktok_handle')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- request_sample: regra de uma amostra de venda por criadora.
-- SALES_TOOL: a primeira e livre. A proxima libera a cada
-- 10 unidades vendidas em sales_daily. Amostras rejeitadas
-- nao contam. COLLAB e categoria separada e nunca conta.
-- ============================================================
create or replace function public.request_sample(
  p_product public.product_code,
  p_kind public.sample_kind default 'SALES_TOOL',
  p_recipient_name text default null,
  p_cep text default null,
  p_street text default null,
  p_number text default null,
  p_complement text default null,
  p_district text default null,
  p_city text default null,
  p_state text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_creator uuid := auth.uid();
  v_units integer;
  v_used integer;
  v_allowed integer;
  v_id uuid;
begin
  if v_creator is null then
    raise exception 'Faça login para pedir sua amostra.';
  end if;
  if not exists (select 1 from public.creators where id = v_creator) then
    raise exception 'Cadastro de criadora não encontrado.';
  end if;

  if p_kind = 'SALES_TOOL' then
    select coalesce(sum(units), 0) into v_units
    from public.sales_daily where creator_id = v_creator;

    select count(*) into v_used
    from public.sample_requests
    where creator_id = v_creator
      and kind = 'SALES_TOOL'
      and status <> 'REJECTED';

    v_allowed = 1 + (v_units / 10);
    if v_used >= v_allowed then
      raise exception 'Você já pediu sua amostra. A próxima libera depois de 10 vendas.';
    end if;
  end if;

  insert into public.sample_requests (
    creator_id, product, kind, recipient_name,
    cep, street, number, complement, district, city, state
  ) values (
    v_creator, p_product, p_kind, p_recipient_name,
    p_cep, p_street, p_number, p_complement, p_district, p_city, p_state
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke execute on function public.request_sample(public.product_code, public.sample_kind, text, text, text, text, text, text, text, text) from public;
grant execute on function public.request_sample(public.product_code, public.sample_kind, text, text, text, text, text, text, text, text) to authenticated;

-- ============================================================
-- creator_score: soma de pontos por criadora
-- security_invoker: a view respeita o RLS de quem consulta.
-- ============================================================
create or replace view public.creator_score
with (security_invoker = true) as
select
  creator_id,
  coalesce(sum(points), 0)::bigint as score,
  count(*)::bigint as events,
  max(created_at) as last_event_at
from public.points_ledger
group by creator_id;

-- ============================================================
-- RLS: ligado em todas as tabelas
-- ============================================================
alter table public.products enable row level security;
alter table public.campaigns enable row level security;
alter table public.creators enable row level security;
alter table public.points_ledger enable row level security;
alter table public.sales_daily enable row level security;
alter table public.sample_requests enable row level security;
alter table public.submissions enable row level security;
alter table public.courses enable row level security;
alter table public.lessons enable row level security;
alter table public.lesson_progress enable row level security;
alter table public.sync_events enable row level security;

-- Catalogo: leitura para qualquer usuaria autenticada
drop policy if exists products_read on public.products;
create policy products_read on public.products
  for select to authenticated using (true);

drop policy if exists campaigns_read on public.campaigns;
create policy campaigns_read on public.campaigns
  for select to authenticated using (true);

drop policy if exists courses_read on public.courses;
create policy courses_read on public.courses
  for select to authenticated using (true);

drop policy if exists lessons_read on public.lessons;
create policy lessons_read on public.lessons
  for select to authenticated using (true);

-- creators: cada uma le e edita somente a propria linha
drop policy if exists creators_select_own on public.creators;
create policy creators_select_own on public.creators
  for select to authenticated using (id = auth.uid());

drop policy if exists creators_insert_own on public.creators;
create policy creators_insert_own on public.creators
  for insert to authenticated with check (id = auth.uid());

drop policy if exists creators_update_own on public.creators;
create policy creators_update_own on public.creators
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- points e sales: somente leitura da propria criadora.
-- Escrita e do CRM, via service role, que ignora RLS.
drop policy if exists points_select_own on public.points_ledger;
create policy points_select_own on public.points_ledger
  for select to authenticated using (creator_id = auth.uid());

drop policy if exists sales_select_own on public.sales_daily;
create policy sales_select_own on public.sales_daily
  for select to authenticated using (creator_id = auth.uid());

-- amostras: ela ve as dela. Pedido novo so pela funcao
-- request_sample (security definer). Status e codigo de
-- rastreio mudam pelo CRM, via service role.
drop policy if exists samples_select_own on public.sample_requests;
create policy samples_select_own on public.sample_requests
  for select to authenticated using (creator_id = auth.uid());

-- envios: ela cria e ve somente os dela
drop policy if exists submissions_select_own on public.submissions;
create policy submissions_select_own on public.submissions
  for select to authenticated using (creator_id = auth.uid());

drop policy if exists submissions_insert_own on public.submissions;
create policy submissions_insert_own on public.submissions
  for insert to authenticated with check (creator_id = auth.uid());

-- progresso de aulas: somente o dela
drop policy if exists progress_select_own on public.lesson_progress;
create policy progress_select_own on public.lesson_progress
  for select to authenticated using (creator_id = auth.uid());

drop policy if exists progress_insert_own on public.lesson_progress;
create policy progress_insert_own on public.lesson_progress
  for insert to authenticated with check (creator_id = auth.uid());

drop policy if exists progress_delete_own on public.lesson_progress;
create policy progress_delete_own on public.lesson_progress
  for delete to authenticated using (creator_id = auth.uid());

-- sync_events: nenhuma policy para authenticated.
-- Somente o service role (script de sync do CRM) le e marca.

-- ============================================================
-- Grants (o RLS acima continua valendo para authenticated)
-- ============================================================
grant select on public.products, public.campaigns, public.courses, public.lessons to authenticated;
grant select, insert, update on public.creators to authenticated;
grant select on public.points_ledger, public.sales_daily, public.sample_requests to authenticated;
grant select, insert on public.submissions to authenticated;
grant select, insert, delete on public.lesson_progress to authenticated;
grant select on public.creator_score to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
