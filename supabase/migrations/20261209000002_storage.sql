-- Storage: imagens públicas (avatar, banner, serviços, galeria) separadas por barbearia.
-- Caminho obrigatório: <shop_id>/<tipo>/<arquivo>.webp  — ex.: 6f1c.../services/abc.webp
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 2097152, array['image/webp','image/jpeg','image/png'])
on conflict (id) do update set public = true, file_size_limit = 2097152,
  allowed_mime_types = array['image/webp','image/jpeg','image/png'];

-- Leitura pública vem do bucket público (URL CDN). Escrita só por membros da barbearia dona da pasta.
create policy "media insert by members" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.is_shop_member(((storage.foldername(name))[1])::uuid));

create policy "media update by members" on storage.objects for update to authenticated
  using (bucket_id = 'media' and public.is_shop_member(((storage.foldername(name))[1])::uuid));

create policy "media delete by members" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.is_shop_member(((storage.foldername(name))[1])::uuid));
