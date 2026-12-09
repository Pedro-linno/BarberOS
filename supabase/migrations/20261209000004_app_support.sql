-- Suporte ao app web: campos extras, horários em lote para a página pública, LGPD e exclusão de conta.

alter table public.public_profiles add column if not exists welcome text check (char_length(welcome) <= 140);
alter table public.shops add column if not exists is_test boolean not null default false;

-- LGPD: permitir anonimizar cliente (telefone removido) sem quebrar o histórico financeiro
alter table public.clients alter column phone drop not null;
alter table public.clients drop constraint if exists clients_phone_check;
alter table public.clients add constraint clients_phone_check check (phone is null or phone ~ '^\+55\d{10,11}$');
alter table public.clients add column if not exists anonymized boolean not null default false;

-- Views públicas com os campos novos
create or replace view public.public_pages with (security_barrier) as
  select pp.slug, pp.bio, pp.avatar_url, pp.banner_url, pp.accent_color,
         p.id as professional_id, p.display_name, p.specialty, p.shop_id,
         s.name as shop_name, s.city, s.address, s.whatsapp, s.instagram, s.timezone,
         s.cancel_min_hours, s.reschedule_min_hours, s.allow_client_cancel, s.allow_client_reschedule,
         pp.welcome, s.is_test
    from public.public_profiles pp
    join public.professionals p on p.id = pp.professional_id and p.active
    join public.shops s on s.id = p.shop_id
   where pp.published;

create or replace view public.public_team with (security_barrier) as
  select p.id, p.shop_id, p.display_name, p.specialty, pp.avatar_url, p.sort, pp.slug
    from public.professionals p left join public.public_profiles pp on pp.professional_id = p.id
   where p.active and exists (select 1 from public.public_pages pg where pg.shop_id = p.shop_id);

create or replace view public.public_hours with (security_barrier) as
  select w.professional_id, w.weekday, w.enabled, w.start_time, w.end_time
    from public.working_hours w
   where exists (select 1 from public.public_team t where t.id = w.professional_id);

grant select on public.public_pages, public.public_team, public.public_hours to anon, authenticated;

-- Horários livres de vários dias numa chamada (página de agendamento).
-- p_token: quem reagenda pelo link seguro vê o próprio horário como livre.
create or replace function public.get_slots_range(
  p_professional uuid, p_service uuid, p_from date, p_days int default 21, p_token text default null)
returns table (day date, start_at timestamptz, end_at timestamptz, label text)
language plpgsql stable security definer set search_path = public as $$
declare v_ignore uuid; tz text; d int;
begin
  if p_days < 1 or p_days > 31 then raise exception 'invalid_range' using errcode = '22023'; end if;
  if p_token is not null then
    select a.id into v_ignore from public.appointments a
     where a.manage_token_hash = public._hash(p_token) and a.professional_id = p_professional;
  end if;
  select s.timezone into tz from public.professionals p join public.shops s on s.id = p.shop_id where p.id = p_professional;
  if tz is null then return; end if;
  for d in 0 .. p_days - 1 loop
    return query
      select p_from + d, x.start_at, x.end_at, to_char(x.start_at at time zone tz, 'HH24:MI')
        from public._slots(p_professional, p_service, p_from + d, now(), v_ignore) x;
  end loop;
end $$;
grant execute on function public.get_slots_range(uuid, uuid, date, int, text) to anon, authenticated;

-- Exclusão da própria conta (LGPD): apaga barbearias de que é dono e o usuário.
create or replace function public.delete_my_account()
returns void language plpgsql volatile security definer set search_path = public as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  delete from public.shops s where exists (select 1 from public.shop_members m where m.shop_id = s.id and m.user_id = v and m.role = 'owner');
  delete from auth.users where id = v;
end $$;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- Tempo real também para clientes e pagamentos (RLS continua filtrando por barbearia)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.clients, public.payments, public.time_blocks;
  end if;
end $$;
