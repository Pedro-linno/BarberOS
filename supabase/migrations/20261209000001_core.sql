-- BARBER OS — schema principal
-- Postgres 15+ (Supabase). Timestamps em UTC (timestamptz); exibição no fuso da barbearia.
-- Valores em centavos (BRL). Telefones em E.164 (+55...).

create extension if not exists btree_gist with schema extensions;

-- ============================================================
-- Tabelas
-- ============================================================

create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null check (char_length(full_name) between 2 and 80),
  created_at  timestamptz not null default now()
);

create table public.shops (
  id                       uuid primary key default gen_random_uuid(),
  name                     text not null check (char_length(name) between 2 and 80),
  city                     text,
  address                  text,
  whatsapp                 text check (whatsapp is null or whatsapp ~ '^\+55\d{10,11}$'),
  instagram                text,
  timezone                 text not null default 'America/Sao_Paulo',
  auto_confirm             boolean not null default true,
  cancel_min_hours         int not null default 2 check (cancel_min_hours between 0 and 168),
  reschedule_min_hours     int not null default 2 check (reschedule_min_hours between 0 and 168),
  allow_client_cancel      boolean not null default true,
  allow_client_reschedule  boolean not null default true,
  created_at               timestamptz not null default now()
);

create table public.shop_members (
  shop_id    uuid not null references public.shops(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null default 'barber' check (role in ('owner','admin','barber')),
  created_at timestamptz not null default now(),
  primary key (shop_id, user_id)
);
create index on public.shop_members (user_id);

create table public.professionals (
  id               uuid primary key default gen_random_uuid(),
  shop_id          uuid not null references public.shops(id) on delete cascade,
  user_id          uuid references auth.users(id) on delete set null,
  display_name     text not null check (char_length(display_name) between 2 and 60),
  specialty        text,
  active           boolean not null default true,
  sort             int not null default 0,
  step_min         int not null default 15 check (step_min in (5,10,15,20,30,60)),
  buffer_min       int not null default 0  check (buffer_min between 0 and 120),
  min_advance_min  int not null default 60 check (min_advance_min between 0 and 10080),
  created_at       timestamptz not null default now(),
  unique (id, shop_id)
);
create index on public.professionals (shop_id);

create table public.public_profiles (
  professional_id uuid primary key references public.professionals(id) on delete cascade,
  shop_id         uuid not null,
  slug            text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$'),
  bio             text check (char_length(bio) <= 400),
  avatar_url      text,
  banner_url      text,
  accent_color    text not null default '#C39A70' check (accent_color ~ '^#[0-9A-Fa-f]{6}$'),
  published       boolean not null default true,
  updated_at      timestamptz not null default now(),
  foreign key (professional_id, shop_id) references public.professionals(id, shop_id) on delete cascade
);

create table public.gallery_items (
  id         uuid primary key default gen_random_uuid(),
  shop_id    uuid not null references public.shops(id) on delete cascade,
  professional_id uuid references public.professionals(id) on delete cascade,
  image_url  text not null,
  caption    text,
  sort       int not null default 0,
  created_at timestamptz not null default now()
);
create index on public.gallery_items (shop_id, sort);

create table public.services (
  id            uuid primary key default gen_random_uuid(),
  shop_id       uuid not null references public.shops(id) on delete cascade,
  name          text not null check (char_length(name) between 2 and 60),
  description   text check (char_length(description) <= 280),
  category      text not null default 'Cortes',
  price_cents   int not null check (price_cents between 0 and 10000000),
  duration_min  int not null check (duration_min between 5 and 480),
  photo_url     text,
  active        boolean not null default true,
  sort          int not null default 0,
  created_at    timestamptz not null default now(),
  unique (id, shop_id)
);
create index on public.services (shop_id, sort);

create table public.working_hours (
  professional_id uuid not null references public.professionals(id) on delete cascade,
  weekday         smallint not null check (weekday between 0 and 6), -- 0 = domingo
  enabled         boolean not null default true,
  start_time      time not null default '09:00',
  end_time        time not null default '19:00',
  breaks          jsonb not null default '[]'::jsonb, -- [{"start":"12:00","end":"13:00"}]
  primary key (professional_id, weekday),
  check (end_time > start_time)
);

create table public.schedule_exceptions (
  id              uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.professionals(id) on delete cascade,
  date            date not null,
  kind            text not null check (kind in ('closed','custom')),
  start_time      time,
  end_time        time,
  note            text,
  unique (professional_id, date),
  check (kind = 'closed' or (start_time is not null and end_time is not null and end_time > start_time))
);

create table public.time_blocks (
  id              uuid primary key default gen_random_uuid(),
  shop_id         uuid not null references public.shops(id) on delete cascade,
  professional_id uuid references public.professionals(id) on delete cascade, -- null = barbearia inteira
  start_at        timestamptz not null,
  end_at          timestamptz not null,
  reason          text,
  created_at      timestamptz not null default now(),
  check (end_at > start_at)
);
create index on public.time_blocks using gist (professional_id, tstzrange(start_at, end_at));

create table public.clients (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references public.shops(id) on delete cascade,
  name        text not null check (char_length(name) between 2 and 80),
  phone       text not null check (phone ~ '^\+55\d{10,11}$'),
  notes       text check (char_length(notes) <= 1000), -- observações internas (só equipe)
  favorite    boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (shop_id, phone),
  unique (id, shop_id)
);

create table public.appointments (
  id                uuid primary key default gen_random_uuid(),
  shop_id           uuid not null references public.shops(id) on delete cascade,
  professional_id   uuid not null,
  service_id        uuid not null,
  client_id         uuid not null,
  start_at          timestamptz not null,
  end_at            timestamptz not null,
  busy_until        timestamptz not null, -- end_at + intervalo do profissional (preenchido por trigger)
  status            text not null default 'confirmed'
                    check (status in ('pending','confirmed','completed','cancelled','no_show')),
  price_cents       int not null check (price_cents >= 0),
  source            text not null default 'public' check (source in ('public','manual')),
  manage_token_hash text unique,
  notify_opt_in     boolean not null default false,
  cancelled_by      text check (cancelled_by in ('client','shop')),
  cancelled_at      timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (end_at > start_at),
  foreign key (professional_id, shop_id) references public.professionals(id, shop_id),
  foreign key (service_id, shop_id) references public.services(id, shop_id),
  foreign key (client_id, shop_id) references public.clients(id, shop_id),
  -- Garantia atômica: dois atendimentos ativos do mesmo profissional nunca se sobrepõem.
  constraint appointments_no_overlap exclude using gist (
    professional_id with =,
    tstzrange(start_at, busy_until, '[)') with &&
  ) where (status <> 'cancelled')
);
create index on public.appointments (shop_id, start_at);
create index on public.appointments (client_id);

create table public.payments (
  id              uuid primary key default gen_random_uuid(),
  shop_id         uuid not null references public.shops(id) on delete cascade,
  appointment_id  uuid not null references public.appointments(id) on delete cascade,
  amount_cents    int not null check (amount_cents > 0),
  method          text not null check (method in ('pix','dinheiro','cartao')),
  paid_at         timestamptz not null default now(),
  voided          boolean not null default false,
  created_by      uuid references auth.users(id),
  created_at      timestamptz not null default now()
);
create index on public.payments (shop_id, paid_at);
create index on public.payments (appointment_id);

-- Inscrições Web Push: do barbeiro (user_id) ou do cliente (appointment_id, via token).
create table public.push_subscriptions (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid references auth.users(id) on delete cascade,
  appointment_id uuid references public.appointments(id) on delete cascade,
  endpoint       text not null unique,
  p256dh         text not null,
  auth           text not null,
  user_agent     text,
  failure_count  int not null default 0,
  last_success_at timestamptz,
  created_at     timestamptz not null default now(),
  check (user_id is not null or appointment_id is not null)
);

-- Central de notificações dentro do app (barbeiro).
create table public.notifications (
  id             uuid primary key default gen_random_uuid(),
  shop_id        uuid not null references public.shops(id) on delete cascade,
  professional_id uuid references public.professionals(id) on delete cascade,
  appointment_id uuid references public.appointments(id) on delete cascade,
  kind           text not null check (kind in ('new_booking','cancelled','rescheduled','upcoming','system')),
  title          text not null,
  body           text not null,
  read_at        timestamptz,
  created_at     timestamptz not null default now()
);
create index on public.notifications (shop_id, created_at desc);

-- Fila de envios agendados (push / e-mail) com chave anti-duplicidade.
create table public.notification_jobs (
  id             uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  kind           text not null check (kind in ('confirmation','reminder_24h','reminder_1h','barber_upcoming','changed','cancelled','barber_new','barber_cancelled','barber_rescheduled')),
  audience       text not null check (audience in ('client','barber')),
  run_at         timestamptz not null,
  dedupe_key     text not null unique,
  status         text not null default 'pending' check (status in ('pending','sending','sent','skipped','failed','cancelled')),
  attempts       int not null default 0,
  last_error     text,
  created_at     timestamptz not null default now()
);
create index on public.notification_jobs (status, run_at);

create table public.notification_attempts (
  id          bigint generated always as identity primary key,
  job_id      uuid not null references public.notification_jobs(id) on delete cascade,
  channel     text not null check (channel in ('push','email')),
  ok          boolean not null,
  http_status int,
  error       text,
  created_at  timestamptz not null default now()
);

-- Versão de disponibilidade por profissional: canal Realtime público sem dados pessoais.
create table public.availability_versions (
  professional_id uuid primary key references public.professionals(id) on delete cascade,
  version         bigint not null default 0,
  updated_at      timestamptz not null default now()
);

-- ============================================================
-- Funções auxiliares de acesso
-- ============================================================

create or replace function public.is_shop_member(p_shop uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.shop_members where shop_id = p_shop and user_id = auth.uid());
$$;

create or replace function public.is_shop_admin(p_shop uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.shop_members where shop_id = p_shop and user_id = auth.uid() and role in ('owner','admin'));
$$;

-- ============================================================
-- Triggers
-- ============================================================

create or replace function public._appointments_before()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_buf int;
begin
  select buffer_min into v_buf from public.professionals where id = new.professional_id;
  new.busy_until := new.end_at + make_interval(mins => coalesce(v_buf, 0));
  new.updated_at := now();
  if new.status = 'cancelled' and (tg_op = 'INSERT' or old.status <> 'cancelled') then
    new.cancelled_at := now();
  end if;
  return new;
end $$;

create trigger appointments_before before insert or update on public.appointments
for each row execute function public._appointments_before();

create or replace function public._appointments_after()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  r := coalesce(new, old);
  insert into public.availability_versions (professional_id, version, updated_at)
  values (r.professional_id, 1, now())
  on conflict (professional_id) do update set version = availability_versions.version + 1, updated_at = now();

  if tg_op = 'DELETE' then return old; end if;

  if new.status = 'cancelled' then
    update public.notification_jobs set status = 'cancelled'
     where appointment_id = new.id and status = 'pending' and kind in ('reminder_24h','reminder_1h','barber_upcoming');
  elsif new.status in ('pending','confirmed') and (tg_op = 'INSERT' or old.start_at <> new.start_at or old.status not in ('pending','confirmed')) then
    -- reagendamento invalida lembretes antigos e cria novos (dedupe pela data)
    if tg_op = 'UPDATE' then
      update public.notification_jobs set status = 'cancelled'
       where appointment_id = new.id and status = 'pending' and kind in ('reminder_24h','reminder_1h','barber_upcoming');
    end if;
    insert into public.notification_jobs (appointment_id, kind, audience, run_at, dedupe_key)
    select new.id, k.kind, k.aud, k.run_at, new.id || ':' || k.kind || ':' || extract(epoch from new.start_at)::bigint
      from (values
        ('reminder_24h', 'client', new.start_at - interval '24 hours'),
        ('reminder_1h',  'client', new.start_at - interval '1 hour'),
        ('barber_upcoming', 'barber', new.start_at - interval '15 minutes')
      ) as k(kind, aud, run_at)
     where k.run_at > now() and (k.aud = 'barber' or new.notify_opt_in)
    on conflict (dedupe_key) do nothing;
  end if;
  return new;
end $$;

create trigger appointments_after after insert or update or delete on public.appointments
for each row execute function public._appointments_after();

create or replace function public._handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), split_part(new.email, '@', 1)));
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public._handle_new_user();

-- ============================================================
-- Disponibilidade (mesma regra de core.js → availableSlots)
-- ============================================================

create or replace function public._slots(
  p_professional uuid, p_service uuid, p_date date, p_now timestamptz default now(), p_ignore uuid default null)
returns table (start_at timestamptz, end_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare
  pr public.professionals; sv public.services; tz text;
  wh public.working_hours; ex public.schedule_exceptions;
  v_s int; v_e int; v_breaks jsonb; m int; b jsonb; skip boolean;
  t timestamptz; e timestamptz; buf interval;
begin
  select * into pr from public.professionals p where p.id = p_professional and p.active;
  if not found then return; end if;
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
  buf := make_interval(mins => pr.buffer_min);

  m := v_s;
  while m + sv.duration_min <= v_e loop
    skip := false;
    for b in select * from jsonb_array_elements(v_breaks) loop
      if m < (split_part(b->>'end', ':', 1)::int * 60 + split_part(b->>'end', ':', 2)::int)
         and m + sv.duration_min > (split_part(b->>'start', ':', 1)::int * 60 + split_part(b->>'start', ':', 2)::int) then
        skip := true;
      end if;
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
end $$;

-- Pública: só horários, nenhum dado de outros clientes.
create or replace function public.get_available_slots(p_professional uuid, p_service uuid, p_date date)
returns table (start_at timestamptz, end_at timestamptz)
language sql stable security definer set search_path = public as $$
  select * from public._slots(p_professional, p_service, p_date, now(), null);
$$;

-- ============================================================
-- Reserva pública (cliente sem conta)
-- ============================================================

create or replace function public._new_token()
returns text language sql volatile as $$
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
$$;

create or replace function public._hash(p text)
returns text language sql immutable as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex'); $$;

create or replace function public.book_appointment(
  p_professional uuid, p_service uuid, p_start timestamptz,
  p_name text, p_phone text, p_notify boolean default false, p_now timestamptz default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  pr public.professionals; sv public.services; sh public.shops;
  v_client uuid; v_id uuid; v_token text; v_end timestamptz; v_now timestamptz;
begin
  -- p_now só é aceito para chamadas de serviço (testes); anon sempre usa now()
  v_now := case when p_now is not null and coalesce(auth.role(), '') = 'service_role' then p_now else now() end;
  p_name := btrim(p_name);
  if p_name is null or char_length(p_name) < 2 or char_length(p_name) > 80 then
    raise exception 'invalid_name' using errcode = '22023', hint = 'Informe seu nome.';
  end if;
  if p_phone !~ '^\+55\d{10,11}$' then
    raise exception 'invalid_phone' using errcode = '22023', hint = 'Telefone inválido.';
  end if;
  select * into pr from public.professionals where id = p_professional and active;
  select * into sv from public.services where id = p_service and shop_id = pr.shop_id and active;
  if pr.id is null or sv.id is null then
    raise exception 'unavailable' using errcode = 'P0001';
  end if;
  select * into sh from public.shops where id = pr.shop_id;

  if not exists (select 1 from public._slots(pr.id, sv.id, (p_start at time zone sh.timezone)::date, v_now, null) s
                 where s.start_at = p_start) then
    raise exception 'slot_unavailable' using errcode = 'P0001', hint = 'Esse horário acabou de ser ocupado.';
  end if;

  insert into public.clients (shop_id, name, phone) values (sh.id, p_name, p_phone)
  on conflict (shop_id, phone) do update set name = excluded.name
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
  if p_notify then
    insert into public.notification_jobs (appointment_id, kind, audience, run_at, dedupe_key)
    values (v_id, 'confirmation', 'client', now(), v_id || ':confirmation')
    on conflict do nothing;
  end if;

  return jsonb_build_object('appointment_id', v_id, 'token', v_token, 'start_at', p_start, 'end_at', v_end,
                            'status', case when sh.auto_confirm then 'confirmed' else 'pending' end);
end $$;

-- Consulta pelo link seguro. Não devolve telefone; nome só o primeiro.
create or replace function public.get_booking(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', a.id, 'status', a.status, 'start_at', a.start_at, 'end_at', a.end_at, 'price_cents', a.price_cents,
    'service', s.name, 'duration_min', s.duration_min, 'professional', p.display_name, 'professional_id', p.id, 'service_id', s.id,
    'shop', sh.name, 'address', sh.address, 'whatsapp', sh.whatsapp, 'timezone', sh.timezone,
    'client_first_name', split_part(c.name, ' ', 1),
    'policy', jsonb_build_object('cancel_min_hours', sh.cancel_min_hours, 'reschedule_min_hours', sh.reschedule_min_hours,
                                 'allow_cancel', sh.allow_client_cancel, 'allow_reschedule', sh.allow_client_reschedule))
  from public.appointments a
  join public.services s on s.id = a.service_id
  join public.professionals p on p.id = a.professional_id
  join public.shops sh on sh.id = a.shop_id
  join public.clients c on c.id = a.client_id
  where a.manage_token_hash = public._hash(p_token);
$$;

create or replace function public.cancel_booking(p_token text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare a public.appointments; sh public.shops;
begin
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
end $$;

create or replace function public.reschedule_booking(p_token text, p_new_start timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare a public.appointments; sh public.shops; sv public.services;
begin
  select * into a from public.appointments where manage_token_hash = public._hash(p_token) for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into sh from public.shops where id = a.shop_id;
  select * into sv from public.services where id = a.service_id;
  if a.status not in ('pending','confirmed') then raise exception 'locked' using errcode = 'P0001'; end if;
  if not sh.allow_client_reschedule or a.start_at - now() < make_interval(hours => sh.reschedule_min_hours) then
    raise exception 'policy' using errcode = 'P0001', hint = 'Fora do prazo de reagendamento.';
  end if;
  if not exists (select 1 from public._slots(a.professional_id, a.service_id, (p_new_start at time zone sh.timezone)::date, now(), a.id) s
                 where s.start_at = p_new_start) then
    raise exception 'slot_unavailable' using errcode = 'P0001';
  end if;
  begin
    update public.appointments set start_at = p_new_start, end_at = p_new_start + make_interval(mins => sv.duration_min)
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
end $$;

-- ============================================================
-- Onboarding
-- ============================================================

create or replace function public.create_shop(
  p_shop_name text, p_display_name text, p_slug text, p_city text default null, p_whatsapp text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v_shop uuid; v_prof uuid; d int;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  insert into public.shops (name, city, whatsapp) values (p_shop_name, p_city, p_whatsapp) returning id into v_shop;
  insert into public.shop_members (shop_id, user_id, role) values (v_shop, auth.uid(), 'owner');
  insert into public.professionals (shop_id, user_id, display_name) values (v_shop, auth.uid(), p_display_name) returning id into v_prof;
  insert into public.public_profiles (professional_id, shop_id, slug) values (v_prof, v_shop, p_slug);
  for d in 0..6 loop
    insert into public.working_hours (professional_id, weekday, enabled, start_time, end_time, breaks)
    values (v_prof, d, d <> 0, '09:00', '19:00', '[{"start":"12:00","end":"13:00"}]');
  end loop;
  return jsonb_build_object('shop_id', v_shop, 'professional_id', v_prof);
end $$;

create or replace function public.slug_available(p_slug text)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.public_profiles where slug = lower(p_slug));
$$;

-- ============================================================
-- Financeiro (mesma regra de core.js → finance). RLS se aplica (security invoker).
-- ============================================================

create or replace function public.finance_summary(
  p_shop uuid, p_from date, p_to date, p_professional uuid default null, p_service uuid default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  with sh as (select timezone from public.shops where id = p_shop),
  ap as (
    select a.*, (select coalesce(sum(p.amount_cents), 0) from public.payments p where p.appointment_id = a.id and not p.voided) as paid,
                (select count(*) from public.payments p where p.appointment_id = a.id and not p.voided) as npay
      from public.appointments a, sh
     where a.shop_id = p_shop
       and (a.start_at at time zone sh.timezone)::date between p_from and p_to
       and (p_professional is null or a.professional_id = p_professional)
       and (p_service is null or a.service_id = p_service)
  )
  select jsonb_build_object(
    'realized',   coalesce(sum(paid) filter (where status = 'completed'), 0),
    'receivable', coalesce(sum(price_cents) filter (where status = 'completed' and npay = 0), 0),
    'projected',  coalesce(sum(price_cents) filter (where status in ('pending','confirmed') and start_at >= now()), 0),
    'completed',  count(*) filter (where status = 'completed'),
    'avg_ticket', coalesce(round(sum(paid) filter (where status = 'completed' and npay > 0)::numeric
                         / nullif(count(*) filter (where status = 'completed' and npay > 0), 0)), 0)
  ) from ap;
$$;

-- ============================================================
-- Páginas públicas (somente colunas seguras)
-- ============================================================

create view public.public_pages with (security_barrier) as
  select pp.slug, pp.bio, pp.avatar_url, pp.banner_url, pp.accent_color,
         p.id as professional_id, p.display_name, p.specialty, p.shop_id,
         s.name as shop_name, s.city, s.address, s.whatsapp, s.instagram, s.timezone,
         s.cancel_min_hours, s.reschedule_min_hours, s.allow_client_cancel, s.allow_client_reschedule
    from public.public_profiles pp
    join public.professionals p on p.id = pp.professional_id and p.active
    join public.shops s on s.id = p.shop_id
   where pp.published;

create view public.public_services with (security_barrier) as
  select s.id, s.shop_id, s.name, s.description, s.category, s.price_cents, s.duration_min, s.photo_url, s.sort
    from public.services s
   where s.active and exists (select 1 from public.public_pages pg where pg.shop_id = s.shop_id);

create view public.public_team with (security_barrier) as
  select p.id, p.shop_id, p.display_name, p.specialty, pp.avatar_url, p.sort
    from public.professionals p left join public.public_profiles pp on pp.professional_id = p.id
   where p.active and exists (select 1 from public.public_pages pg where pg.shop_id = p.shop_id);

create view public.public_hours with (security_barrier) as
  select w.professional_id, w.weekday, w.enabled, w.start_time, w.end_time
    from public.working_hours w join public.public_pages pg on pg.professional_id = w.professional_id;

create view public.public_gallery with (security_barrier) as
  select g.id, g.shop_id, g.professional_id, g.image_url, g.caption, g.sort
    from public.gallery_items g where exists (select 1 from public.public_pages pg where pg.shop_id = g.shop_id);

-- ============================================================
-- Row Level Security
-- ============================================================

alter table public.profiles            enable row level security;
alter table public.shops               enable row level security;
alter table public.shop_members        enable row level security;
alter table public.professionals       enable row level security;
alter table public.public_profiles     enable row level security;
alter table public.gallery_items       enable row level security;
alter table public.services            enable row level security;
alter table public.working_hours       enable row level security;
alter table public.schedule_exceptions enable row level security;
alter table public.time_blocks         enable row level security;
alter table public.clients             enable row level security;
alter table public.appointments        enable row level security;
alter table public.payments            enable row level security;
alter table public.push_subscriptions  enable row level security;
alter table public.notifications       enable row level security;
alter table public.notification_jobs   enable row level security;
alter table public.notification_attempts enable row level security;
alter table public.availability_versions enable row level security;

create policy "own profile" on public.profiles for all to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy "members read shop" on public.shops for select to authenticated using (public.is_shop_member(id));
create policy "admins update shop" on public.shops for update to authenticated
  using (public.is_shop_admin(id)) with check (public.is_shop_admin(id));

create policy "members read members" on public.shop_members for select to authenticated using (public.is_shop_member(shop_id));
create policy "admins manage members" on public.shop_members for all to authenticated
  using (public.is_shop_admin(shop_id)) with check (public.is_shop_admin(shop_id));

-- Tabelas da barbearia: qualquer membro lê e escreve; nada atravessa barbearias.
do $$
declare t text;
begin
  foreach t in array array['professionals','gallery_items','services','time_blocks','clients','appointments','payments','notifications'] loop
    execute format('create policy "members all" on public.%I for all to authenticated using (public.is_shop_member(shop_id)) with check (public.is_shop_member(shop_id))', t);
  end loop;
end $$;

create policy "members all" on public.public_profiles for all to authenticated
  using (public.is_shop_member(shop_id)) with check (public.is_shop_member(shop_id));

create policy "members all" on public.working_hours for all to authenticated
  using (exists (select 1 from public.professionals p where p.id = professional_id and public.is_shop_member(p.shop_id)))
  with check (exists (select 1 from public.professionals p where p.id = professional_id and public.is_shop_member(p.shop_id)));

create policy "members all" on public.schedule_exceptions for all to authenticated
  using (exists (select 1 from public.professionals p where p.id = professional_id and public.is_shop_member(p.shop_id)))
  with check (exists (select 1 from public.professionals p where p.id = professional_id and public.is_shop_member(p.shop_id)));

create policy "own subscriptions" on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "members read jobs" on public.notification_jobs for select to authenticated
  using (exists (select 1 from public.appointments a where a.id = appointment_id and public.is_shop_member(a.shop_id)));

-- Contador público (sem dados pessoais) usado pelo Realtime da página de agendamento.
create policy "public read" on public.availability_versions for select to anon, authenticated using (true);

-- ============================================================
-- Permissões
-- ============================================================

revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from public, anon;
grant usage on schema public to anon, authenticated;
grant select on public.public_pages, public.public_services, public.public_team, public.public_hours,
                public.public_gallery, public.availability_versions to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke insert, update, delete on public.notification_jobs, public.notification_attempts, public.availability_versions from authenticated;
grant execute on function public.get_available_slots(uuid, uuid, date), public.book_appointment(uuid, uuid, timestamptz, text, text, boolean, timestamptz),
  public.get_booking(text), public.cancel_booking(text), public.reschedule_booking(text, timestamptz),
  public.slug_available(text) to anon, authenticated;
grant execute on function public.create_shop(text, text, text, text, text), public.finance_summary(uuid, date, date, uuid, uuid),
  public.is_shop_member(uuid), public.is_shop_admin(uuid) to authenticated;

-- Push: inscrição do cliente feita via token (sem conta)
create or replace function public.subscribe_client_push(p_token text, p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from public.appointments where manage_token_hash = public._hash(p_token);
  if v_id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  insert into public.push_subscriptions (appointment_id, endpoint, p256dh, auth)
  values (v_id, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set appointment_id = excluded.appointment_id, p256dh = excluded.p256dh, auth = excluded.auth;
  update public.appointments set notify_opt_in = true where id = v_id;
end $$;
grant execute on function public.subscribe_client_push(text, text, text, text) to anon, authenticated;

-- Worker de notificações (chamado pela Edge Function com service_role)
create or replace function public.claim_notification_jobs(p_limit int default 50)
returns setof public.notification_jobs language sql volatile security definer set search_path = public as $$
  update public.notification_jobs j set status = 'sending', attempts = j.attempts + 1
   where j.id in (select id from public.notification_jobs
                   where status = 'pending' and run_at <= now()
                   order by run_at limit p_limit for update skip locked)
  returning j.*;
$$;
revoke execute on function public.claim_notification_jobs(int) from public, anon, authenticated;

-- Realtime: barbeiro recebe mudanças da agenda (RLS filtra); público só o contador.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.appointments, public.notifications, public.availability_versions;
  end if;
end $$;
