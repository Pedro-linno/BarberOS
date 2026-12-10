-- Checkup geral de segurança e robustez (AgendCort).
-- 1) Privilégios mínimos  2) Limite de abuso nas rotas públicas  3) Validação de dados
-- 4) Push: só serviços de push conhecidos  5) Limpeza automática

-------------------------------------------------------------------------------
-- 1) Privilégios mínimos: ninguém da API precisa de TRUNCATE/TRIGGER/REFERENCES,
--    e as views públicas são só leitura.
-------------------------------------------------------------------------------
revoke truncate, trigger, references on all tables in schema public from anon, authenticated;
revoke insert, update, delete on public.public_pages, public.public_services, public.public_team,
  public.public_hours, public.public_gallery from anon, authenticated;
alter default privileges in schema public revoke truncate, trigger, references on tables from anon, authenticated;

-------------------------------------------------------------------------------
-- 2) Limites de uso (anti-spam) — tabela interna, invisível para a API
-------------------------------------------------------------------------------
create table if not exists public.rate_limits (
  key text not null,
  at  timestamptz not null default now()
);
create index if not exists rate_limits_key_at on public.rate_limits (key, at desc);
alter table public.rate_limits enable row level security;   -- sem políticas: só funções definer
revoke all on public.rate_limits from anon, authenticated;

-- IP de quem chamou (o PostgREST repassa os cabeçalhos da requisição)
create or replace function public._client_ip()
returns text language sql stable set search_path = '' as $$
  select nullif(btrim(split_part(coalesce(
    (nullif(current_setting('request.headers', true), '')::json ->> 'cf-connecting-ip'),
    (nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for'),
    (nullif(current_setting('request.headers', true), '')::json ->> 'x-real-ip'), ''), ',', 1)), '');
$$;

-- Registra um uso e diz se passou do limite (true = pode seguir)
create or replace function public._rate_ok(p_key text, p_max int, p_window interval)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare n int;
begin
  if p_key is null then return true; end if;
  select count(*) into n from public.rate_limits where key = p_key and at > now() - p_window;
  if n >= p_max then return false; end if;
  insert into public.rate_limits (key) values (p_key);
  return true;
end $$;
revoke execute on function public._client_ip() from public, anon, authenticated;
revoke execute on function public._rate_ok(text, int, interval) from public, anon, authenticated;

-------------------------------------------------------------------------------
-- 3) Agenda: janela máxima de 90 dias e limite de reagendamentos
-------------------------------------------------------------------------------
alter table public.appointments add column if not exists reschedule_count int not null default 0;

create or replace function public._slots(p_professional uuid, p_service uuid, p_date date, p_now timestamp with time zone DEFAULT now(), p_ignore uuid DEFAULT NULL::uuid)
 returns table(start_at timestamp with time zone, end_at timestamp with time zone)
 language plpgsql stable security definer set search_path to 'public'
as $function$
declare
  pr public.professionals; sv public.services; tz text;
  wh public.working_hours; ex public.schedule_exceptions;
  v_s int; v_e int; v_breaks jsonb; m int; b jsonb; skip boolean;
  t timestamptz; e timestamptz; buf interval;
begin
  if p_date is null or p_date > (p_now at time zone 'UTC')::date + 90 or p_date < (p_now at time zone 'UTC')::date - 1 then return; end if;
  select * into pr from public.professionals p where p.id = p_professional and p.active;
  if not found then return; end if;
  if not exists (select 1 from public.public_profiles pp where pp.shop_id = pr.shop_id and pp.published) then return; end if;
  select * into sv from public.services s where s.id = p_service and s.shop_id = pr.shop_id and s.active;
  if not found then return; end if;
  select s.timezone into tz from public.shops s where s.id = pr.shop_id;
  select * into ex from public.schedule_exceptions x where x.professional_id = pr.id and x.date = p_date;
  if ex.kind = 'closed' then return; end if;
  select * into wh from public.working_hours w where w.professional_id = pr.id and w.weekday = extract(dow from p_date)::int;
  if ex.kind = 'custom' then
    v_s := extract(epoch from ex.start_time)::int / 60; v_e := extract(epoch from ex.end_time)::int / 60;
    v_breaks := coalesce(wh.breaks, '[]'::jsonb);
  elsif wh.professional_id is null or not wh.enabled then
    return;
  else
    v_s := extract(epoch from wh.start_time)::int / 60; v_e := extract(epoch from wh.end_time)::int / 60;
    v_breaks := wh.breaks;
  end if;
  if jsonb_typeof(v_breaks) is distinct from 'array' then v_breaks := '[]'::jsonb; end if;
  buf := make_interval(mins => pr.buffer_min);

  m := v_s;
  while m + sv.duration_min <= v_e loop
    skip := false;
    for b in select * from jsonb_array_elements(v_breaks) loop
      begin
        if m < (split_part(b->>'end', ':', 1)::int * 60 + split_part(b->>'end', ':', 2)::int)
           and m + sv.duration_min > (split_part(b->>'start', ':', 1)::int * 60 + split_part(b->>'start', ':', 2)::int) then
          skip := true;
        end if;
      exception when others then null;  -- intervalo mal formatado é ignorado, não derruba a agenda
      end;
    end loop;
    if not skip then
      t := (p_date + make_time(m / 60, m % 60, 0)) at time zone tz;
      e := t + make_interval(mins => sv.duration_min);
      if t >= p_now + make_interval(mins => pr.min_advance_min)
         and not exists (select 1 from public.time_blocks tb
                          where tb.shop_id = pr.shop_id and (tb.professional_id is null or tb.professional_id = pr.id)
                            and tstzrange(tb.start_at, tb.end_at) && tstzrange(t, e))
         and not exists (select 1 from public.appointments a
                          where a.professional_id = pr.id and a.status <> 'cancelled'
                            and a.id is distinct from p_ignore
                            and tstzrange(a.start_at, a.end_at) && tstzrange(t - buf, e + buf)) then
        start_at := t; end_at := e; return next;
      end if;
    end if;
    m := m + pr.step_min;
  end loop;
end $function$;

-- Reserva pública com limites anti-spam
create or replace function public.book_appointment(p_professional uuid, p_service uuid, p_start timestamp with time zone, p_name text, p_phone text, p_notify boolean DEFAULT false, p_now timestamp with time zone DEFAULT NULL::timestamp with time zone)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare
  pr public.professionals; sv public.services; sh public.shops;
  v_client uuid; v_id uuid; v_token text; v_end timestamptz; v_now timestamptz; v_ip text; v_active int;
begin
  v_now := case when p_now is not null and coalesce(auth.role(), '') = 'service_role' then p_now else now() end;
  p_name := btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g'));
  if char_length(p_name) < 2 or char_length(p_name) > 80 then
    raise exception 'invalid_name' using errcode = '22023', hint = 'Informe seu nome.';
  end if;
  if p_phone is null or p_phone !~ '^\+55\d{10,11}$' then
    raise exception 'invalid_phone' using errcode = '22023', hint = 'Telefone inválido.';
  end if;
  select * into pr from public.professionals where id = p_professional and active;
  select * into sv from public.services where id = p_service and shop_id = pr.shop_id and active;
  if pr.id is null or sv.id is null then
    raise exception 'unavailable' using errcode = 'P0001';
  end if;
  select * into sh from public.shops where id = pr.shop_id;

  -- anti-spam: por IP, por telefone e por barbearia
  v_ip := public._client_ip();
  if not public._rate_ok('book:ip:' || v_ip, 6, interval '10 minutes') then
    raise exception 'rate_limited' using errcode = 'P0001', hint = 'Muitas reservas seguidas. Tente de novo em alguns minutos.';
  end if;
  select count(*) into v_active from public.appointments a join public.clients c on c.id = a.client_id
   where a.shop_id = sh.id and c.phone = p_phone and a.status in ('pending','confirmed') and a.start_at > v_now;
  if v_active >= 3 then
    raise exception 'too_many_bookings' using errcode = 'P0001', hint = 'Este telefone já tem 3 horários marcados aqui.';
  end if;
  if not public._rate_ok('book:shop:' || sh.id, 40, interval '1 hour') then
    raise exception 'rate_limited' using errcode = 'P0001', hint = 'Muitas reservas seguidas. Tente de novo em alguns minutos.';
  end if;

  if not exists (select 1 from public._slots(pr.id, sv.id, (p_start at time zone sh.timezone)::date, v_now, null) s
                 where s.start_at = p_start) then
    raise exception 'slot_unavailable' using errcode = 'P0001', hint = 'Esse horário acabou de ser ocupado.';
  end if;

  insert into public.clients (shop_id, name, phone) values (sh.id, p_name, p_phone)
  on conflict (shop_id, phone) do update set phone = excluded.phone
  returning id into v_client;

  v_token := public._new_token();
  v_end := p_start + make_interval(mins => sv.duration_min);
  begin
    insert into public.appointments (shop_id, professional_id, service_id, client_id, start_at, end_at, busy_until,
                                     status, price_cents, source, manage_token_hash, notify_opt_in)
    values (sh.id, pr.id, sv.id, v_client, p_start, v_end, v_end,
            case when sh.auto_confirm then 'confirmed' else 'pending' end,
            sv.price_cents, 'public', public._hash(v_token), coalesce(p_notify, false))
    returning id into v_id;
  exception when exclusion_violation then
    raise exception 'slot_unavailable' using errcode = 'P0001', hint = 'Esse horário acabou de ser ocupado.';
  end;

  insert into public.notifications (shop_id, professional_id, appointment_id, kind, title, body)
  values (sh.id, pr.id, v_id, 'new_booking', 'Novo agendamento',
          split_part(p_name, ' ', 1) || ' marcou ' || sv.name || ' para ' ||
          to_char(p_start at time zone sh.timezone, 'DD/MM "às" HH24:MI') || '.');

  insert into public.notification_jobs (appointment_id, kind, audience, run_at, dedupe_key)
  values (v_id, 'barber_new', 'barber', now(), v_id || ':barber_new')
  on conflict do nothing;
  if coalesce(p_notify, false) then
    insert into public.notification_jobs (appointment_id, kind, audience, run_at, dedupe_key)
    values (v_id, 'confirmation', 'client', now(), v_id || ':confirmation')
    on conflict do nothing;
  end if;

  return jsonb_build_object('appointment_id', v_id, 'token', v_token, 'start_at', p_start, 'end_at', v_end,
                            'status', case when sh.auto_confirm then 'confirmed' else 'pending' end);
end $function$;

-- Reagendar: no máximo 3 vezes por reserva e com limite por IP
create or replace function public.reschedule_booking(p_token text, p_new_start timestamp with time zone)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare a public.appointments; sh public.shops; sv public.services;
begin
  if not public._rate_ok('manage:ip:' || public._client_ip(), 20, interval '10 minutes') then
    raise exception 'rate_limited' using errcode = 'P0001', hint = 'Muitas tentativas. Tente de novo em alguns minutos.';
  end if;
  select * into a from public.appointments where manage_token_hash = public._hash(p_token) for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into sh from public.shops where id = a.shop_id;
  select * into sv from public.services where id = a.service_id;
  if a.status not in ('pending','confirmed') then raise exception 'locked' using errcode = 'P0001'; end if;
  if not sh.allow_client_reschedule or a.start_at - now() < make_interval(hours => sh.reschedule_min_hours) then
    raise exception 'policy' using errcode = 'P0001', hint = 'Fora do prazo de reagendamento.';
  end if;
  if a.reschedule_count >= 3 then
    raise exception 'policy' using errcode = 'P0001', hint = 'Limite de reagendamentos atingido. Fale com o barbeiro.';
  end if;
  if not exists (select 1 from public._slots(a.professional_id, a.service_id, (p_new_start at time zone sh.timezone)::date, now(), a.id) s
                 where s.start_at = p_new_start) then
    raise exception 'slot_unavailable' using errcode = 'P0001';
  end if;
  begin
    update public.appointments set start_at = p_new_start, end_at = p_new_start + make_interval(mins => sv.duration_min),
           reschedule_count = reschedule_count + 1
     where id = a.id;
  exception when exclusion_violation then
    raise exception 'slot_unavailable' using errcode = 'P0001';
  end;
  insert into public.notifications (shop_id, professional_id, appointment_id, kind, title, body)
  values (a.shop_id, a.professional_id, a.id, 'rescheduled', 'Horário reagendado',
          'De ' || to_char(a.start_at at time zone sh.timezone, 'DD/MM HH24:MI') || ' para ' ||
          to_char(p_new_start at time zone sh.timezone, 'DD/MM HH24:MI') || '.');
  insert into public.notification_jobs (appointment_id, kind, audience, run_at, dedupe_key)
  values (a.id, 'barber_rescheduled', 'barber', now(), a.id || ':barber_rescheduled:' || extract(epoch from p_new_start)::bigint)
  on conflict do nothing;
  return jsonb_build_object('ok', true, 'start_at', p_new_start);
end $function$;

-- Cancelar e consultar reserva: limite por IP contra tentativa de adivinhar códigos
create or replace function public.cancel_booking(p_token text)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare a public.appointments; sh public.shops;
begin
  if not public._rate_ok('manage:ip:' || public._client_ip(), 20, interval '10 minutes') then
    raise exception 'rate_limited' using errcode = 'P0001', hint = 'Muitas tentativas. Tente de novo em alguns minutos.';
  end if;
  select * into a from public.appointments where manage_token_hash = public._hash(p_token) for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into sh from public.shops where id = a.shop_id;
  if a.status not in ('pending','confirmed') then raise exception 'locked' using errcode = 'P0001'; end if;
  if not sh.allow_client_cancel or a.start_at - now() < make_interval(hours => sh.cancel_min_hours) then
    raise exception 'policy' using errcode = 'P0001', hint = 'Fora do prazo de cancelamento.';
  end if;
  update public.appointments set status = 'cancelled', cancelled_by = 'client' where id = a.id;
  insert into public.notifications (shop_id, professional_id, appointment_id, kind, title, body)
  select a.shop_id, a.professional_id, a.id, 'cancelled', 'Agendamento cancelado',
         split_part(c.name, ' ', 1) || ' cancelou o horário de ' || to_char(a.start_at at time zone sh.timezone, 'DD/MM "às" HH24:MI') || '.'
    from public.clients c where c.id = a.client_id;
  insert into public.notification_jobs (appointment_id, kind, audience, run_at, dedupe_key)
  values (a.id, 'barber_cancelled', 'barber', now(), a.id || ':barber_cancelled') on conflict do nothing;
  return jsonb_build_object('ok', true);
end $function$;

-------------------------------------------------------------------------------
-- Criação de barbearia: dados validados e uma barbearia por conta
-------------------------------------------------------------------------------
create or replace function public.create_shop(p_shop_name text, p_display_name text, p_slug text, p_city text DEFAULT NULL::text, p_whatsapp text DEFAULT NULL::text)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare v_shop uuid; v_prof uuid; d int;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if exists (select 1 from public.shop_members where user_id = auth.uid() and role = 'owner') then
    raise exception 'already_has_shop' using errcode = 'P0001', hint = 'Sua conta já tem uma barbearia.';
  end if;
  if not public._rate_ok('create_shop:' || auth.uid(), 5, interval '1 hour') then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  p_shop_name := btrim(p_shop_name); p_display_name := btrim(p_display_name);
  p_city := nullif(btrim(coalesce(p_city, '')), ''); p_whatsapp := nullif(btrim(coalesce(p_whatsapp, '')), '');
  p_slug := lower(btrim(p_slug));
  insert into public.shops (name, city, whatsapp) values (p_shop_name, p_city, p_whatsapp) returning id into v_shop;
  insert into public.shop_members (shop_id, user_id, role) values (v_shop, auth.uid(), 'owner');
  insert into public.professionals (shop_id, user_id, display_name) values (v_shop, auth.uid(), p_display_name) returning id into v_prof;
  insert into public.public_profiles (professional_id, shop_id, slug) values (v_prof, v_shop, p_slug);
  for d in 0..6 loop
    insert into public.working_hours (professional_id, weekday, enabled, start_time, end_time, breaks)
    values (v_prof, d, d <> 0, '09:00', '19:00', '[{"start":"12:00","end":"13:00"}]');
  end loop;
  return jsonb_build_object('shop_id', v_shop, 'professional_id', v_prof);
end $function$;

-- Cadastro: nome sempre válido (evita "erro ao salvar usuário" com e-mail curto ou nome gigante)
create or replace function public._handle_new_user()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare v text;
begin
  v := left(btrim(coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), split_part(new.email, '@', 1), '')), 80);
  if char_length(v) < 2 then v := 'Barbeiro'; end if;
  insert into public.profiles (id, full_name) values (new.id, v) on conflict (id) do nothing;
  return new;
end $function$;

-- Push de teste: no máximo 1 a cada 15 s por conta
create or replace function public.request_test_push()
 returns void language plpgsql security definer set search_path to 'public'
as $function$
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public._rate_ok('test_push:' || auth.uid(), 1, interval '15 seconds') then
    raise exception 'rate_limited' using errcode = 'P0001', hint = 'Aguarde alguns segundos para enviar outro teste.';
  end if;
  insert into public.notification_jobs (kind, audience, user_id, run_at, dedupe_key)
  values ('test', 'barber', auth.uid(), now(), auth.uid() || ':test:' || extract(epoch from clock_timestamp()));
end $function$;

-------------------------------------------------------------------------------
-- Validação de dados (texto, links de imagem, Instagram, fuso horário)
-------------------------------------------------------------------------------
alter table public.shops add constraint shops_city_len check (city is null or char_length(city) <= 80);
alter table public.shops add constraint shops_address_len check (address is null or char_length(address) <= 160);
alter table public.shops add constraint shops_instagram_fmt check (instagram is null or instagram ~ '^[A-Za-z0-9._]{1,30}$');
alter table public.professionals add constraint professionals_specialty_len check (specialty is null or char_length(specialty) <= 80);
alter table public.services add constraint services_category_len check (category is null or char_length(category) <= 40);
alter table public.gallery_items add constraint gallery_caption_len check (caption is null or char_length(caption) <= 140);
alter table public.time_blocks add constraint time_blocks_reason_len check (reason is null or char_length(reason) <= 140);
alter table public.schedule_exceptions add constraint schedule_exceptions_note_len check (note is null or char_length(note) <= 140);

-- Imagens só do próprio armazenamento do app (ou das imagens de exemplo do app)
create or replace function public._img_ok(u text)
returns boolean language sql immutable set search_path = '' as $$
  select u is null or u = '' or u ~ '^(https://yaumdvixwgygvcnaqpgm\.supabase\.co/storage/v1/object/public/media/[A-Za-z0-9/_.-]+|img/[A-Za-z0-9_.-]+)$';
$$;
alter table public.public_profiles add constraint public_profiles_avatar_ok check (public._img_ok(avatar_url));
alter table public.public_profiles add constraint public_profiles_banner_ok check (public._img_ok(banner_url));
alter table public.services add constraint services_photo_ok check (public._img_ok(photo_url));
alter table public.gallery_items add constraint gallery_image_ok check (public._img_ok(image_url));

-- Fuso horário inválido quebraria a página pública: valida na gravação
create or replace function public._shops_validate()
returns trigger language plpgsql set search_path = public as $$
begin
  perform now() at time zone new.timezone;
  return new;
exception when others then
  raise exception 'invalid_timezone' using errcode = '22023', hint = 'Fuso horário inválido.';
end $$;
drop trigger if exists shops_validate on public.shops;
create trigger shops_validate before insert or update of timezone on public.shops
for each row execute function public._shops_validate();

-------------------------------------------------------------------------------
-- 4) Push: só endereços dos serviços de push oficiais (evita uso do servidor para
--    chamar endereços arbitrários) e chaves no tamanho certo
-------------------------------------------------------------------------------
create or replace function public._push_endpoint_ok(p text)
returns boolean language sql immutable set search_path = '' as $$
  select p is not null and char_length(p) <= 1000 and p ~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com)/';
$$;
delete from public.push_subscriptions where not public._push_endpoint_ok(endpoint);
alter table public.push_subscriptions add constraint push_endpoint_ok check (public._push_endpoint_ok(endpoint));
alter table public.push_subscriptions add constraint push_keys_len check (char_length(p256dh) between 80 and 100 and char_length(auth) between 16 and 30);

create or replace function public.subscribe_client_push(p_token text, p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public._push_endpoint_ok(p_endpoint) then raise exception 'invalid_endpoint' using errcode = '22023'; end if;
  if not public._rate_ok('push_sub:ip:' || public._client_ip(), 20, interval '10 minutes') then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  select id into v_id from public.appointments where manage_token_hash = public._hash(p_token);
  if v_id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if (select count(*) from public.push_subscriptions where appointment_id = v_id) >= 5 then
    raise exception 'too_many_devices' using errcode = 'P0001';
  end if;
  insert into public.push_subscriptions (appointment_id, endpoint, p256dh, auth)
  values (v_id, p_endpoint, p_p256dh, p_auth)
  on conflict (appointment_id, endpoint) where appointment_id is not null do update set p256dh = excluded.p256dh, auth = excluded.auth, failure_count = 0;
  update public.appointments set notify_opt_in = true where id = v_id;
end $$;

create or replace function public.save_my_push(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public._push_endpoint_ok(p_endpoint) then raise exception 'invalid_endpoint' using errcode = '22023'; end if;
  if (select count(*) from public.push_subscriptions where user_id = auth.uid()) >= 10 then
    delete from public.push_subscriptions where id in (select id from public.push_subscriptions where user_id = auth.uid() order by coalesce(last_success_at, created_at) asc limit 1);
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 200))
  on conflict (user_id, endpoint) where user_id is not null do update set p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent, failure_count = 0;
end $$;

-- _img_ok e _push_endpoint_ok ficam executáveis: as regras CHECK rodam com o papel de quem grava.
revoke execute on function public._shops_validate() from public, anon, authenticated;

-------------------------------------------------------------------------------
-- 5) Limpeza diária (03:17 UTC): registros antigos de envio e de limites
-------------------------------------------------------------------------------
create or replace function public._housekeeping()
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.rate_limits where at < now() - interval '1 day';
  delete from public.notification_attempts where created_at < now() - interval '60 days';
  delete from public.notification_jobs where status in ('sent','skipped','failed','cancelled') and run_at < now() - interval '60 days';
  delete from public.push_subscriptions where failure_count >= 10;
end $$;
revoke execute on function public._housekeeping() from public, anon, authenticated;
select cron.unschedule('agendcort-housekeeping') where exists (select 1 from cron.job where jobname = 'agendcort-housekeeping');
select cron.schedule('agendcort-housekeeping', '17 3 * * *', 'select public._housekeeping();');
