-- Endurecimento após revisão dos alertas de segurança do Supabase.
-- 1) Views públicas passam a respeitar o RLS de quem consulta (security_invoker),
--    com políticas de leitura pública restritas a páginas publicadas e colunas seguras.
-- 2) search_path fixo nas funções auxiliares.

alter function public._hash(text) set search_path = '';
alter function public._new_token() set search_path = '';

-- Leitura pública (anon e logado) só do que aparece numa página publicada.
create policy "public read published" on public.public_profiles for select to anon, authenticated
  using (published);

create policy "public read published" on public.professionals for select to anon, authenticated
  using (active and exists (select 1 from public.public_profiles pp where pp.shop_id = professionals.shop_id and pp.published));

create policy "public read published" on public.shops for select to anon, authenticated
  using (exists (select 1 from public.public_profiles pp where pp.shop_id = shops.id and pp.published));

create policy "public read published" on public.services for select to anon, authenticated
  using (active and exists (select 1 from public.public_profiles pp where pp.shop_id = services.shop_id and pp.published));

create policy "public read published" on public.gallery_items for select to anon, authenticated
  using (exists (select 1 from public.public_profiles pp where pp.shop_id = gallery_items.shop_id and pp.published));

create policy "public read published" on public.working_hours for select to anon, authenticated
  using (exists (select 1 from public.professionals p join public.public_profiles pp on pp.shop_id = p.shop_id and pp.published
                  where p.id = working_hours.professional_id and p.active));

-- Visitante anônimo enxerga apenas colunas públicas (nunca políticas internas, user_id etc.).
grant select (professional_id, shop_id, slug, bio, avatar_url, banner_url, accent_color, published, welcome) on public.public_profiles to anon;
grant select (id, shop_id, display_name, specialty, active, sort) on public.professionals to anon;
grant select (id, name, city, address, whatsapp, instagram, timezone, cancel_min_hours, reschedule_min_hours,
              allow_client_cancel, allow_client_reschedule, is_test) on public.shops to anon;
grant select (id, shop_id, name, description, category, price_cents, duration_min, photo_url, sort, active) on public.services to anon;
grant select (id, shop_id, professional_id, image_url, caption, sort) on public.gallery_items to anon;
grant select (professional_id, weekday, enabled, start_time, end_time) on public.working_hours to anon;

alter view public.public_pages    set (security_invoker = true);
alter view public.public_services set (security_invoker = true);
alter view public.public_team     set (security_invoker = true);
alter view public.public_hours    set (security_invoker = true);
alter view public.public_gallery  set (security_invoker = true);

comment on table public.notification_attempts is 'Somente service_role (Edge Function de envio). Sem políticas de propósito.';
