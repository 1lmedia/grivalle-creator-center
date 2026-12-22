-- Correcao: a migracao dos niveis deu select so para authenticated.
-- O service_role (sync do CRM) tambem precisa ler as duas views.
grant select on public.creator_progress to service_role;
grant select on public.community_profiles to service_role;
