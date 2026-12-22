-- Grivalle Creator Platform · foto de perfil da criadora
-- Coluna avatar_url em creators + politicas do bucket "avatars".
-- O bucket avatars e publico para leitura (criado via Storage API).
-- Cada criadora so escreve dentro da propria pasta: avatars/<uid>/...

alter table public.creators
  add column if not exists avatar_url text;

-- Leitura publica das fotos
drop policy if exists "avatars public read" on storage.objects;
create policy "avatars public read"
  on storage.objects for select
  using (bucket_id = 'avatars');

-- Criadora autenticada envia a propria foto
drop policy if exists "avatars owner insert" on storage.objects;
create policy "avatars owner insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Criadora autenticada troca a propria foto
drop policy if exists "avatars owner update" on storage.objects;
create policy "avatars owner update"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Criadora autenticada apaga a propria foto
drop policy if exists "avatars owner delete" on storage.objects;
create policy "avatars owner delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
