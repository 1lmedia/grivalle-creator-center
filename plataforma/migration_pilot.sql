-- Grivalle Creator Platform · migration_pilot.sql
-- Migracao do piloto: motor de pontos automatico.
-- Cole este arquivo inteiro no SQL Editor do Supabase e rode uma vez,
-- depois do schema.sql. Seguro rodar de novo: usa create or replace
-- nas funcoes e drop trigger if exists antes de criar cada trigger.
--
-- ============================================================
-- Modelo de ativacao
-- ============================================================
-- Toda criadora nasce com creators.status = 'NOVO'.
-- Ela so usa a plataforma quando o status vira 'ATIVO'.
-- Quem ativa: Muse ou Vitor, direto no banco, depois de conferir
-- o WhatsApp dela contra o CRM Grivalle, ou aprovando o cadastro
-- dela manualmente. Enquanto o status nao for 'ATIVO' (NOVO,
-- PAUSADO ou PERDIDO), o app mostra so a tela de aguardando
-- ativacao e nao carrega nenhum dado dela.
--
-- ============================================================
-- Regras de pontos desta migracao
-- ============================================================
-- Post enviado (insert em submissions): +10 pontos,
-- event_type 'POST', ref = id da submission.
--
-- Aula concluida: +5 pontos, event_type 'LESSON',
-- ref = id da aula. A tabela lesson_progress nao tem coluna de
-- concluido: a linha existir e a aula estar concluida. O insert
-- e a transicao para concluida, entao o trigger dispara no
-- insert. Desmarcar a aula apaga a linha, mas nao tira os
-- pontos. E cada aula paga uma vez so por criadora: a guarda
-- NOT EXISTS em points_ledger impede pagar de novo se ela
-- desmarcar e marcar a mesma aula outra vez.
--
-- Pontos de vendas NAO entram nesta migracao. Eles vem depois,
-- junto com o importador de vendas (sales_daily), em migracao
-- propria.
-- ============================================================

create or replace function public.award_post_points()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.points_ledger (creator_id, event_type, points, ref)
  select new.creator_id, 'POST', 10, new.id::text
  where not exists (
    select 1 from public.points_ledger pl
    where pl.creator_id = new.creator_id
      and pl.event_type = 'POST'
      and pl.ref = new.id::text
  );
  return new;
end;
$$;

drop trigger if exists submissions_post_points on public.submissions;
create trigger submissions_post_points
  after insert on public.submissions
  for each row execute function public.award_post_points();

create or replace function public.award_lesson_points()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.points_ledger (creator_id, event_type, points, ref)
  select new.creator_id, 'LESSON', 5, new.lesson_id::text
  where not exists (
    select 1 from public.points_ledger pl
    where pl.creator_id = new.creator_id
      and pl.event_type = 'LESSON'
      and pl.ref = new.lesson_id::text
  );
  return new;
end;
$$;

drop trigger if exists lesson_progress_points on public.lesson_progress;
create trigger lesson_progress_points
  after insert on public.lesson_progress
  for each row execute function public.award_lesson_points();
