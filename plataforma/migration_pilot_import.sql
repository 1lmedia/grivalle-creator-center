-- Grivalle Creator Platform · migration_pilot_import.sql
-- Importacao piloto das 10 melhores afiliadas ativas + primeiro
-- acesso (WhatsApp acha o cadastro, ela cria a senha), confirmacao
-- de dados e boas-vindas personalizado por segmento.
-- Rodar UMA VEZ no SQL Editor do Supabase, depois de todas as
-- migrations anteriores (inclusive migration_whatsapp_actions.sql).
-- Idempotente: pode rodar de novo sem quebrar.
--
-- Modelo de conta (travado pelo Vitor em 2026-12-22):
--   WhatsApp: identificador principal e obrigatorio. Acha o
--     cadastro importado e e um dos logins.
--   E-mail: opcional. Serve para recuperar a senha e tambem e
--     login para quem cadastrou. Sem e-mail, a recuperacao e
--     somente com a equipe no WhatsApp.
--   Username: obrigatorio. Identidade interna da Grivalle, so
--     existe dentro da plataforma (futura comunidade).
--   Senha: criada por ela no primeiro acesso.

create extension if not exists pgcrypto;

-- ============================================================
-- 1) creators: username interno, e-mail de contato, controle
--    do primeiro acesso e do boas-vindas personalizado
-- ============================================================
alter table public.creators
  add column if not exists username text,
  add column if not exists contact_email text,
  add column if not exists needs_confirmation boolean not null default false,
  add column if not exists confirmed_at timestamptz,
  add column if not exists onboarding_segment text,
  add column if not exists onboarding_done boolean not null default false,
  add column if not exists first_access_step text;

-- Username: unico sem diferenciar maiusculas, 3 a 20 caracteres,
-- minusculas, numeros, ponto e underline, nunca comeca com ponto.
create unique index if not exists creators_username_uidx
  on public.creators (lower(username)) where username is not null;
alter table public.creators drop constraint if exists creators_username_fmt;
alter table public.creators add constraint creators_username_fmt
  check (username is null or username ~ '^[a-z0-9][a-z0-9._]{2,19}$');

-- E-mail de contato: unico sem diferenciar maiusculas.
create unique index if not exists creators_contact_email_uidx
  on public.creators (lower(contact_email)) where contact_email is not null;

-- Cadastro normal tambem pode nascer com username e e-mail,
-- quando ela preenche no formulario de criar conta.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_whatsapp text := public.only_digits(new.raw_user_meta_data ->> 'whatsapp');
begin
  insert into public.creators (id, whatsapp, name, tiktok_handle, username, contact_email)
  values (
    new.id,
    nullif(v_whatsapp, ''),
    new.raw_user_meta_data ->> 'name',
    new.raw_user_meta_data ->> 'tiktok_handle',
    nullif(lower(new.raw_user_meta_data ->> 'username'), ''),
    nullif(lower(new.raw_user_meta_data ->> 'contact_email'), '')
  )
  on conflict (id) do nothing;
  return new;
exception when unique_violation then
  insert into public.creators (id, name, tiktok_handle)
  values (new.id, new.raw_user_meta_data ->> 'name', new.raw_user_meta_data ->> 'tiktok_handle')
  on conflict (id) do nothing;
  return new;
end;
$$;

-- ============================================================
-- 2) pilot_imports: staging do CRM, chave = WhatsApp normalizado
--    Sem CPF, sem notas, sem campos internos do CRM.
-- ============================================================
create table if not exists public.pilot_imports (
  whatsapp text primary key check (whatsapp ~ '^[0-9]{10,15}$'),
  crm_code text,
  crm_id integer,
  name text,
  tiktok_handle text,
  instagram_handle text,
  product_focus public.product_code,
  contact_email text,
  ship_name text,
  ship_cep text,
  ship_street text,
  ship_number text,
  ship_complement text,
  ship_district text,
  ship_city text,
  ship_state text,
  gmv_historic_raw numeric not null default 0,
  gmv_30d numeric not null default 0,
  first_post_date date,
  last_post_date date,
  sample_product public.product_code,
  sample_status text not null default 'NONE',
  sample_tracking text,
  sample_ship_date date,
  segment text,
  claimed_by uuid,
  claimed_at timestamptz,
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.pilot_imports enable row level security;
-- Nenhuma policy: anon e authenticated NAO leem a tabela direto.
-- O acesso e so pelas funcoes abaixo (security definer) e pelo
-- service role (seed e administracao).
grant all on public.pilot_imports to service_role;

-- Segmento do boas-vindas, mesma regra no seed e na ativacao:
-- SELLER: GMV 30d acima de R$ 1.000.
-- POSTER: postou nos ultimos 14 dias.
-- DORMANT: o resto (vendedora parada).
create or replace function public.pilot_segment(p_gmv30d numeric, p_last_post date)
returns text language sql immutable as $$
  select case
    when coalesce(p_gmv30d, 0) > 1000 then 'SELLER'
    when p_last_post is not null and p_last_post >= (current_date - 14) then 'POSTER'
    else 'DORMANT'
  end;
$$;

-- ============================================================
-- 3) Buscas travadas (anon pode chamar, retorno minimo)
-- ============================================================
-- Primeiro acesso: acha o cadastro importado pelo WhatsApp ou
-- pelo e-mail que esta no cadastro. Devolve so: achou ou nao,
-- primeiro nome, cidade e UF mascaradas no sentido de resumo
-- (cidade e UF, sem endereco), produto principal e se ja tem
-- e-mail salvo (com dica mascarada). Nunca o endereco completo.
create or replace function public.pilot_lookup(
  p_whatsapp text default null,
  p_email text default null
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_wa text := public.only_digits(coalesce(p_whatsapp, ''));
  v_row public.pilot_imports%rowtype;
begin
  if length(v_wa) in (10, 11) then v_wa := '55' || v_wa; end if;
  if v_wa <> '' then
    select * into v_row from public.pilot_imports where whatsapp = v_wa;
  elsif coalesce(trim(p_email), '') <> '' then
    select * into v_row from public.pilot_imports
      where lower(contact_email) = lower(trim(p_email));
  end if;
  if not found then
    return jsonb_build_object('found', false);
  end if;
  return jsonb_build_object(
    'found', true,
    'claimed', v_row.claimed_at is not null,
    'first_name', split_part(coalesce(v_row.name, ''), ' ', 1),
    'city', v_row.ship_city,
    'state', v_row.ship_state,
    'product_focus', v_row.product_focus,
    'has_email', v_row.contact_email is not null,
    'email_hint', case when v_row.contact_email is not null
      then left(split_part(v_row.contact_email, '@', 1), 1) || '***@' || split_part(v_row.contact_email, '@', 2)
      else null end
  );
end;
$$;
revoke execute on function public.pilot_lookup(text, text) from public;
grant execute on function public.pilot_lookup(text, text) to anon, authenticated;

-- Username livre? Formato + unicidade, sem expor de quem e.
create or replace function public.username_available(
  p_username text,
  p_exclude uuid default null
)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_u text := lower(trim(coalesce(p_username, '')));
begin
  v_u := regexp_replace(v_u, '^@', '');
  if v_u !~ '^[a-z0-9][a-z0-9._]{2,19}$' then return false; end if;
  return not exists (
    select 1 from public.creators
    where lower(username) = v_u and (p_exclude is null or id <> p_exclude)
  );
end;
$$;
revoke execute on function public.username_available(text, uuid) from public;
grant execute on function public.username_available(text, uuid) to anon, authenticated;

-- E-mail livre? Mesma ideia: formato simples + unicidade entre
-- as contas ja criadas. E-mail que esta so no import dela nao
-- bloqueia, e dela.
create or replace function public.email_available(
  p_email text,
  p_exclude uuid default null
)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_e text := lower(trim(coalesce(p_email, '')));
begin
  if v_e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return false; end if;
  return not exists (
    select 1 from public.creators
    where lower(contact_email) = v_e and (p_exclude is null or id <> p_exclude)
  );
end;
$$;
revoke execute on function public.email_available(text, uuid) from public;
grant execute on function public.email_available(text, uuid) to anon, authenticated;

-- Login por username ou e-mail: resolve para o e-mail de
-- autenticacao da conta. Devolve nulo quando nao acha, e o app
-- mostra o mesmo erro generico de sempre (sem enumeracao).
create or replace function public.login_lookup(p_identifier text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id text := lower(trim(coalesce(p_identifier, '')));
  v_wa text;
begin
  v_id := regexp_replace(v_id, '^@', '');
  select whatsapp into v_wa from public.creators
  where lower(username) = v_id or lower(contact_email) = v_id
  limit 1;
  if v_wa is null then
    return jsonb_build_object('auth_email', null);
  end if;
  return jsonb_build_object('auth_email', 'wa_' || v_wa || '@creators.grivalle.app');
end;
$$;
revoke execute on function public.login_lookup(text) from public;
grant execute on function public.login_lookup(text) to anon, authenticated;

-- Recuperacao de senha: registra o pedido na fila da equipe
-- (sync_events, tipo team_queue + password_recovery_requested).
-- Com e-mail salvo, o caminho e o e-mail dela. Sem e-mail, o
-- retorno diz que e so com a equipe no WhatsApp. Quem nao existe
-- recebe a mesma resposta de quem nao tem e-mail (sem enumerar).
create or replace function public.request_password_recovery(p_identifier text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_raw text := trim(coalesce(p_identifier, ''));
  v_low text := lower(v_raw);
  v_wa text := public.only_digits(v_raw);
  v_creator public.creators%rowtype;
begin
  if length(v_wa) in (10, 11) then v_wa := '55' || v_wa; end if;
  select * into v_creator from public.creators
  where whatsapp = v_wa
     or lower(username) = regexp_replace(v_low, '^@', '')
     or lower(contact_email) = v_low
  limit 1;
  if not found then
    return jsonb_build_object('has_email', false);
  end if;
  insert into public.sync_events (creator_whatsapp, event_type, payload)
  values (v_creator.whatsapp, 'password_recovery_requested',
    jsonb_build_object('reason', 'password_recovery',
                       'via', case when v_creator.contact_email is not null then 'EMAIL' else 'TEAM_WHATSAPP' end,
                       'contact_email', v_creator.contact_email,
                       'username', v_creator.username));
  return jsonb_build_object('has_email', v_creator.contact_email is not null);
end;
$$;
revoke execute on function public.request_password_recovery(text) from public;
grant execute on function public.request_password_recovery(text) to anon, authenticated;

-- ============================================================
-- 4) claim_pilot_import: roda autenticada, logo depois do
--    cadastro no primeiro acesso. Junta o import na conta dela,
--    ativa direto (sem a trava NOVO) e marca para confirmar.
-- ============================================================
create or replace function public.claim_pilot_import()
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_me public.creators%rowtype;
  v_row public.pilot_imports%rowtype;
  v_seg text;
begin
  if v_uid is null then
    raise exception 'Faça login para ativar seu cadastro.';
  end if;
  select * into v_me from public.creators where id = v_uid;
  if not found then
    raise exception 'Cadastro de criadora não encontrado.';
  end if;

  -- Casa pelo WhatsApp primeiro, depois pelo e-mail do import.
  if v_me.whatsapp is not null then
    select * into v_row from public.pilot_imports where whatsapp = v_me.whatsapp;
  end if;
  if not found and v_me.contact_email is not null then
    select * into v_row from public.pilot_imports
      where lower(contact_email) = lower(v_me.contact_email);
  end if;
  if not found then
    return jsonb_build_object('claimed', false);
  end if;
  if v_row.claimed_at is not null and v_row.claimed_by is distinct from v_uid then
    raise exception 'Este cadastro já foi ativado em outra conta. Fala com a equipe no WhatsApp.';
  end if;

  v_seg := public.pilot_segment(v_row.gmv_30d, v_row.last_post_date);

  update public.creators set
    name = coalesce(nullif(name, ''), v_row.name),
    tiktok_handle = coalesce(nullif(tiktok_handle, ''), v_row.tiktok_handle),
    instagram_handle = coalesce(instagram_handle, v_row.instagram_handle),
    product_focus = coalesce(product_focus, v_row.product_focus),
    crm_code = coalesce(crm_code, v_row.crm_code),
    contact_email = coalesce(contact_email, v_row.contact_email),
    ship_name = coalesce(ship_name, v_row.ship_name),
    ship_cep = coalesce(ship_cep, v_row.ship_cep),
    ship_street = coalesce(ship_street, v_row.ship_street),
    ship_number = coalesce(ship_number, v_row.ship_number),
    ship_complement = coalesce(ship_complement, v_row.ship_complement),
    ship_district = coalesce(ship_district, v_row.ship_district),
    ship_city = coalesce(ship_city, v_row.ship_city),
    ship_state = coalesce(ship_state, v_row.ship_state),
    status = 'ATIVO',
    needs_confirmation = true,
    onboarding_segment = v_seg,
    onboarding_done = false,
    onboarding_completed_at = coalesce(onboarding_completed_at, now()),
    first_access_step = 'CONFIRMAR'
  where id = v_uid;

  update public.pilot_imports
    set claimed_by = v_uid, claimed_at = coalesce(claimed_at, now())
  where whatsapp = v_row.whatsapp;

  -- GMV dos ultimos 30 dias entra como uma linha de vendas na
  -- data do ultimo post, para nivel e desempenho nascerem com
  -- os numeros dela. O historico bruto fica so no staging,
  -- porque a unidade dele no CRM antigo nao esta confirmada.
  if coalesce(v_row.gmv_30d, 0) > 0 then
    insert into public.sales_daily (creator_id, sale_date, platform, gmv, units, commission)
    values (v_uid, coalesce(v_row.last_post_date, current_date), 'TIKTOK', v_row.gmv_30d, 0, 0)
    on conflict (creator_id, sale_date, platform) do nothing;
  end if;

  -- Amostra que ja existe no CRM vira pedido acompanhavel aqui.
  if v_row.sample_product is not null and v_row.sample_status in ('SHIPPED', 'DELIVERED') then
    if not exists (select 1 from public.sample_requests
                   where creator_id = v_uid and kind = 'SALES_TOOL') then
      insert into public.sample_requests (
        creator_id, product, kind, status, recipient_name,
        cep, street, number, complement, district, city, state,
        tracking_code, created_at
      ) values (
        v_uid, v_row.sample_product, 'SALES_TOOL', v_row.sample_status::public.sample_status,
        v_row.ship_name, v_row.ship_cep, v_row.ship_street, v_row.ship_number,
        v_row.ship_complement, v_row.ship_district, v_row.ship_city, v_row.ship_state,
        v_row.sample_tracking, coalesce(v_row.sample_ship_date, current_date)::timestamptz
      );
    end if;
  end if;

  insert into public.sync_events (creator_whatsapp, event_type, payload)
  values (v_row.whatsapp, 'pilot_claimed',
    jsonb_build_object('crm_code', v_row.crm_code, 'segment', v_seg,
                       'gmv_30d', v_row.gmv_30d));

  return jsonb_build_object('claimed', true, 'segment', v_seg,
                            'first_name', split_part(coalesce(v_row.name, ''), ' ', 1));
end;
$$;
revoke execute on function public.claim_pilot_import() from public;
grant execute on function public.claim_pilot_import() to authenticated;

-- ============================================================
-- 5) finish_pilot_confirmation: fecha o fluxo de confirmacao.
--    Um unico evento compacto, so com os campos corrigidos.
--    Rodar de novo nao duplica o evento.
-- ============================================================
create or replace function public.finish_pilot_confirmation(
  p_corrections jsonb default '{}'::jsonb
)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_me public.creators%rowtype;
begin
  if v_uid is null then
    raise exception 'Faça login para confirmar seus dados.';
  end if;
  select * into v_me from public.creators where id = v_uid;
  if not found then
    raise exception 'Cadastro de criadora não encontrado.';
  end if;
  if not coalesce(v_me.needs_confirmation, false) then
    return true;
  end if;
  update public.creators
    set needs_confirmation = false, confirmed_at = now(), first_access_step = null
  where id = v_uid;
  update public.pilot_imports set confirmed_at = now()
  where whatsapp = v_me.whatsapp and confirmed_at is null;
  insert into public.sync_events (creator_whatsapp, event_type, payload)
  values (v_me.whatsapp, 'pilot_data_confirmed',
    jsonb_build_object('corrections', coalesce(p_corrections, '{}'::jsonb),
                       'username', v_me.username,
                       'contact_email', v_me.contact_email,
                       'confirmed_at', now()));
  return true;
end;
$$;
revoke execute on function public.finish_pilot_confirmation(jsonb) from public;
grant execute on function public.finish_pilot_confirmation(jsonb) to authenticated;

-- ============================================================
-- 6) Amostra so depois de confirmar os dados. A funcao
--    request_sample da migration anterior ganha essa trava
--    no comeco, sem mudar nenhuma outra regra dela.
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
  p_state text default null,
  p_ai_physical_confirmed boolean default false
)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_creator uuid := auth.uid();
  v_style text;
  v_units integer;
  v_products_used integer;
  v_id uuid;
begin
  if v_creator is null then
    raise exception 'Faça login para pedir sua amostra.';
  end if;
  select content_style into v_style from public.creators where id = v_creator;
  if not found then
    raise exception 'Cadastro de criadora não encontrado.';
  end if;

  -- Trava do primeiro acesso: dados confirmados antes de pedir.
  if exists (select 1 from public.creators
             where id = v_creator and needs_confirmation) then
    raise exception 'Antes de pedir sua amostra, confirma seus dados na tela inicial, por favor. Leva 1 minutinho.';
  end if;

  if coalesce(trim(p_recipient_name), '') = '' or coalesce(trim(p_cep), '') = ''
     or coalesce(trim(p_street), '') = '' or coalesce(trim(p_city), '') = ''
     or coalesce(trim(p_state), '') = '' then
    raise exception 'Falta completar seu endereço de entrega em Meus dados.';
  end if;
  if length(regexp_replace(p_cep, '\D', '', 'g')) <> 8 then
    raise exception 'Confere seu CEP: ele tem 8 números.';
  end if;

  if v_style in ('IA', 'OS_DOIS') and not p_ai_physical_confirmed then
    raise exception 'Confirma que você vai usar o produto de verdade para gravar, por favor.';
  end if;

  if exists (select 1 from public.sample_requests
             where creator_id = v_creator and kind = p_kind and product = p_product
               and status in ('PENDING', 'APPROVED', 'SHIPPED')) then
    raise exception 'Você já tem um pedido desse produto a caminho. Acompanha ele por aqui.';
  end if;

  if p_kind = 'SALES_TOOL' then
    select coalesce(sum(units), 0) into v_units
      from public.sales_daily where creator_id = v_creator;
    select count(distinct product) into v_products_used
      from public.sample_requests
      where creator_id = v_creator and kind = 'SALES_TOOL' and status <> 'REJECTED';
    if v_products_used >= 1
       and not exists (select 1 from public.sample_requests
                       where creator_id = v_creator and kind = 'SALES_TOOL'
                         and status <> 'REJECTED' and product = p_product)
       and v_units < 10 then
      raise exception 'Sua próxima amostra libera depois de 10 vendas do primeiro produto.';
    end if;
    if v_products_used >= 2 then
      raise exception 'Você já pediu suas amostras. A próxima libera depois de 10 vendas.';
    end if;
  end if;

  insert into public.sample_requests (
    creator_id, product, kind, recipient_name,
    cep, street, number, complement, district, city, state,
    ai_physical_confirmed
  ) values (
    v_creator, p_product, p_kind, p_recipient_name,
    p_cep, p_street, p_number, p_complement, p_district, p_city, p_state,
    p_ai_physical_confirmed
  )
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.request_sample(public.product_code, public.sample_kind, text, text, text, text, text, text, text, text, boolean) from public;
grant execute on function public.request_sample(public.product_code, public.sample_kind, text, text, text, text, text, text, text, text, boolean) to authenticated;

-- ============================================================
-- 7) community_profiles: ganha o username interno, continua
--    sem expor GMV de ninguem (mesma base da migration_levels)
-- ============================================================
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
  c.username,
  c.avatar_url,
  coalesce((select max(l.lvl) from levels l where t.total_gmv >= l.threshold), 0) as level,
  (select name from levels l where l.lvl = coalesce((select max(l2.lvl) from levels l2 where t.total_gmv >= l2.threshold), 0)) as level_name
from public.creators c
join totals t on t.creator_id = c.id
where c.status = 'ATIVO';

grant select on public.community_profiles to authenticated;


-- ============================================================
-- 8) Seed das 10 do piloto (mesmo conteudo de
--    seed_pilot_imports.sql, incluido aqui para a rodada
--    unica no SQL Editor ja deixar tudo pronto)
-- ============================================================

insert into public.pilot_imports (
  whatsapp, crm_code, crm_id, name, tiktok_handle, instagram_handle, product_focus, contact_email, ship_name, ship_cep, ship_street, ship_number, ship_complement, ship_district, ship_city, ship_state, gmv_historic_raw, gmv_30d, first_post_date, last_post_date, sample_product, sample_status, sample_tracking, sample_ship_date, segment
) values
  ('557191777385', 'C0422', 422, 'Eduardo Abravanel', 'eduardoabravanel13', null, 'MAGM7', null, null, null, null, null, null, null, null, null, 0, 8646.96, '2026-11-06', '2026-12-12', null, 'NONE', null, null, 'SELLER'),
  ('5545999105955', 'C0019', 19, 'Aline Lidório', 'alineindicaofc', 'alinelidoriooo', 'CREATINA', 'contatopreserve2022@gmail.com', 'Aline Lidorio', '85854130', 'Rua Metais', '69', 'Rua Metais', 'Porto Meira', 'Foz do Iguacu', 'PR', 647500, 4568.28, '2026-10-28', '2026-11-23', 'CREATINA', 'DELIVERED', 'AP642698385BR', '2026-10-22', 'SELLER'),
  ('5517981838765', 'C0223', 223, 'Cintia Thies', 'cintia.thies', 'cintia.thies', 'CREATINA', null, 'Cintia Thies', '14021656', 'Rua Cezário Gonçalves', '150', 'Aparentemente 603', 'Jardim Botânico', 'Ribeirao Preto', 'SP', 0, 1126.7, '2026-11-19', '2026-12-15', 'CREATINA', 'SHIPPED', 'AP721323178BR', '2026-11-10', 'SELLER'),
  ('5551992394446', 'C0309', 309, 'Leonel Indica', 'leonelindica', 'leonel_home_shop', 'MAGM7', null, 'Fabiano Leonel', '92025840', 'Avenida Açucena', '2999', 'Ap 201 Bloco 03', 'Estância Velha', 'Canoas', 'RS', 0, 0, '2026-12-14', '2026-12-15', 'MAGM7', 'SHIPPED', 'AP860735584BR', '2026-12-07', 'POSTER'),
  ('5511952164721', 'C0412', 412, 'Monica Leite', 'monica.leite.oficial', null, 'MAGM7', null, 'monica leite', '06401000', 'Rua Campos Sales', '478', 'AP 01', 'Centro', 'Barueri', 'SP', 0, 57.91, '2026-12-09', '2026-12-17', 'MAGM7', 'SHIPPED', 'AP881425217BR', '2026-12-10', 'POSTER'),
  ('5511981123808', 'C0207', 207, 'Viviane Lucena', 'vivianelucena12', null, 'CREATINA', null, 'Viviane Lucena', '05223120', 'Rua Dedalion', '576', 'apt 608A', 'Jardim Adelfiore', 'Sao Paulo', 'SP', 0, 89, '2026-11-12', '2026-12-17', 'MAGM7', 'SHIPPED', 'AP742978105BR', '2026-11-13', 'POSTER'),
  ('559484010964', null, 146, 'Kammylla', 'kammyllareis', null, 'CREATINA', null, null, null, null, null, null, null, null, null, 0, 0, '2026-12-17', '2026-12-17', null, 'NONE', null, null, 'POSTER'),
  ('556798172388', 'C0023', 23, 'Mary Albrecht', 'amaryalbrecht', null, 'CREATINA', null, 'Angela Maria albrecht', '79400000', 'Rua das rosas, bairro senhor divino', '70', 'portão fechado vermelho', 'Senhor divino', 'Coxim', 'MS', 393900, 344.18, '2026-11-04', '2026-11-05', 'CREATINA', 'DELIVERED', 'AP645844269BR', '2026-10-22', 'DORMANT'),
  ('5516991484939', 'C0116', 116, 'Vanessa', 'nessasil_', null, 'CREATINA', null, 'Vanessa Da Silva', '15902192', 'Rua Gertrudes Florinda de Castro', '24', 'Casa', 'Conjunto Residencial Ipiranga', 'Taquaritinga', 'SP', 538200, 540.91, '2026-11-03', '2026-12-02', 'CREATINA', 'DELIVERED', 'AP674166600BR', '2026-10-29', 'DORMANT'),
  ('556299151200', 'C0039', 39, 'Fernanda Melo', 'fernandamelop0', null, 'CREATINA', null, 'Fernanda Melo', '74685350', 'Avenida Itaberaí', '758', 'Q.21 l.08', 'Vila Jardim São Judas Tadeu', 'Goiania', 'GO', 448300, 170.37, '2026-11-05', '2026-12-03', 'CREATINA', 'DELIVERED', 'AP645844286BR', '2026-10-22', 'DORMANT')
on conflict (whatsapp) do update set
  crm_code = excluded.crm_code,
  crm_id = excluded.crm_id,
  name = excluded.name,
  tiktok_handle = excluded.tiktok_handle,
  instagram_handle = excluded.instagram_handle,
  product_focus = excluded.product_focus,
  contact_email = excluded.contact_email,
  ship_name = excluded.ship_name,
  ship_cep = excluded.ship_cep,
  ship_street = excluded.ship_street,
  ship_number = excluded.ship_number,
  ship_complement = excluded.ship_complement,
  ship_district = excluded.ship_district,
  ship_city = excluded.ship_city,
  ship_state = excluded.ship_state,
  gmv_historic_raw = excluded.gmv_historic_raw,
  gmv_30d = excluded.gmv_30d,
  first_post_date = excluded.first_post_date,
  last_post_date = excluded.last_post_date,
  sample_product = excluded.sample_product,
  sample_status = excluded.sample_status,
  sample_tracking = excluded.sample_tracking,
  sample_ship_date = excluded.sample_ship_date,
  segment = excluded.segment,
  segment = excluded.segment;
