-- Correcao: log_sync_event usava CASE com new.kind, e o PL/pgSQL
-- avaliava o campo mesmo para tabelas sem essa coluna. Resultado:
-- todo insert em lesson_progress falhava com "record new has no
-- field kind" desde o schema original. A correcao troca o CASE
-- por IF/ELSIF, que e preguicoso de verdade.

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
  if tg_table_name = 'submissions' then
    v_type := 'submission_' || lower(new.kind::text);
  elsif tg_table_name = 'sample_requests' then
    v_type := 'sample_requested';
  elsif tg_table_name = 'lesson_progress' then
    v_type := 'lesson_completed';
  else
    v_type := tg_table_name || '_created';
  end if;
  insert into public.sync_events (creator_whatsapp, event_type, payload)
  values (v_whatsapp, v_type, to_jsonb(new));
  return new;
end;
$$;
