-- Grivalle Creator Platform · qualificacao no cadastro (onboarding)
-- Quem cria a conta e ainda nao e afiliada responde 4 perguntas:
-- ja vendeu online, quanto de GMV, estilo de conteudo (rosto ou IA)
-- e como conheceu a Grivalle. A foto de perfil usa o fluxo de avatar.
-- Quando ela finaliza (onboarding_completed_at preenche), um evento
-- signup_qualified entra na fila sync_events e a Muse leva pro CRM.

alter table public.creators
  add column if not exists sold_online boolean,
  add column if not exists gmv_range text,
  add column if not exists content_style text,
  add column if not exists discovery_channel text,
  add column if not exists onboarding_completed_at timestamptz;

-- gmv_range: NUNCA | ATE_1K | DE_1K_A_10K | DE_10K_A_50K | MAIS_50K
-- content_style: ROSTO | IA | OS_DOIS
-- discovery_channel: TIKTOK | INSTAGRAM | SHOPEE | YOUTUBE | INDICACAO | OUTRO

create or replace function public.log_onboarding_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.sync_events (creator_whatsapp, event_type, payload)
  values (
    new.whatsapp,
    'signup_qualified',
    jsonb_build_object(
      'creator_id', new.id,
      'name', new.name,
      'whatsapp', new.whatsapp,
      'tiktok_handle', new.tiktok_handle,
      'instagram_handle', new.instagram_handle,
      'avatar_url', new.avatar_url,
      'sold_online', new.sold_online,
      'gmv_range', new.gmv_range,
      'content_style', new.content_style,
      'discovery_channel', new.discovery_channel,
      'onboarding_completed_at', new.onboarding_completed_at
    )
  );
  return new;
end;
$$;

drop trigger if exists creators_onboarding_sync on public.creators;
create trigger creators_onboarding_sync
  after update of onboarding_completed_at on public.creators
  for each row
  when (old.onboarding_completed_at is null and new.onboarding_completed_at is not null)
  execute function public.log_onboarding_event();
