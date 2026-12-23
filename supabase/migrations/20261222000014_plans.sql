-- Planos AgendCort: Fundador (R$ 35, 50 vagas, 1 cadeira), Profissional (R$ 67/cadeira), Salão completo (R$ 97/cadeira).
-- Cobrança ainda não ativa: aqui só ficam o plano de cada barbearia e os recursos que ele libera.
-- Depende de 20261210000013_hardening_2.sql (usa _rate_ok e _client_ip).

-------------------------------------------------------------------------------
-- Plano da barbearia
-------------------------------------------------------------------------------
alter table public.shops add column if not exists plan text not null default 'fundador'
  check (plan in ('fundador', 'profissional', 'salao'));
alter table public.shops add column if not exists plan_since timestamptz not null default now();
alter table public.shops add column if not exists founder_left boolean not null default false;
grant select (plan) on public.shops to anon;

create or replace function public.founder_spots_left()
returns int language sql stable security definer set search_path = public as $$
  select greatest(0, 50 - (select count(*) from public.shops where plan = 'fundador' and not is_test))::int;
$$;
grant execute on function public.founder_spots_left() to anon, authenticated;

-- Nova barbearia entra como Fundador enquanto houver vaga (trava contra corrida com advisory lock)
create or replace function public._shops_plan_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(424250);
    if new.plan = 'fundador' and public.founder_spots_left() <= 0 then new.plan := 'profissional'; end if;
    new.plan_since := now();
    return new;
  end if;
  if new.plan is distinct from old.plan or new.founder_left is distinct from old.founder_left then
    if coalesce(current_setting('agendcort.plan_change', true), '') <> 'on' then
      raise exception 'plan_locked' using errcode = '42501', hint = 'Use a tela Meu plano para trocar de plano.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists shops_plan_guard on public.shops;
create trigger shops_plan_guard before insert or update on public.shops for each row execute function public._shops_plan_guard();

create or replace function public.set_plan(p_shop uuid, p_plan text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare sh public.shops; n int;
begin
  if not public.is_shop_admin(p_shop) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_plan not in ('fundador', 'profissional', 'salao') then raise exception 'invalid_plan' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(424250);
  select * into sh from public.shops where id = p_shop for update;
  if p_plan = 'fundador' and sh.plan <> 'fundador' then
    if sh.founder_left then raise exception 'policy' using errcode = 'P0001', hint = 'O preço de Fundador vale só enquanto você continua nele. Quem sai não volta para ele.'; end if;
    if public.founder_spots_left() <= 0 then raise exception 'policy' using errcode = 'P0001', hint = 'As 50 vagas de Fundador acabaram.'; end if;
    select count(*) into n from public.professionals where shop_id = p_shop and active;
    if n > 1 then raise exception 'policy' using errcode = 'P0001', hint = 'O plano Fundador inclui 1 cadeira. Desative os outros profissionais antes.'; end if;
  end if;
  perform set_config('agendcort.plan_change', 'on', true);
  update public.shops set plan = p_plan, plan_since = now(),
         founder_left = founder_left or (sh.plan = 'fundador' and p_plan <> 'fundador')
   where id = p_shop;
  return jsonb_build_object('plan', p_plan);
end $$;
revoke execute on function public.set_plan(uuid, text) from public, anon;
grant execute on function public.set_plan(uuid, text) to authenticated;

-- Fundador: 1 cadeira (profissional ativo)
create or replace function public._chairs_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare n int; pl text;
begin
  if not new.active then return new; end if;
  select plan into pl from public.shops where id = new.shop_id;
  if pl = 'fundador' then
    select count(*) into n from public.professionals where shop_id = new.shop_id and active and id <> new.id;
    if n >= 1 then raise exception 'policy' using errcode = 'P0001', hint = 'O plano Fundador inclui 1 cadeira. Mude para o Profissional para adicionar mais.'; end if;
  end if;
  return new;
end $$;
drop trigger if exists professionals_chairs_guard on public.professionals;
create trigger professionals_chairs_guard before insert or update of active on public.professionals
for each row execute function public._chairs_guard();

-- Lembretes do cliente (24h e 1h antes) só nos planos Profissional e Salão completo
create or replace function public._jobs_plan_gate()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind in ('reminder_24h', 'reminder_1h') and exists (
       select 1 from public.appointments a join public.shops s on s.id = a.shop_id
        where a.id = new.appointment_id and s.plan = 'fundador') then
    new.status := 'skipped'; new.last_error := 'plano Fundador: sem lembrete ao cliente';
  end if;
  return new;
end $$;
drop trigger if exists notification_jobs_plan_gate on public.notification_jobs;
create trigger notification_jobs_plan_gate before insert on public.notification_jobs
for each row execute function public._jobs_plan_gate();

-- A página pública precisa saber o plano (lista de espera só aparece no Salão completo)
create or replace view public.public_pages with (security_barrier) as
  select pp.slug, pp.bio, pp.avatar_url, pp.banner_url, pp.accent_color,
         p.id as professional_id, p.display_name, p.specialty, p.shop_id,
         s.name as shop_name, s.city, s.address, s.whatsapp, s.instagram, s.timezone,
         s.cancel_min_hours, s.reschedule_min_hours, s.allow_client_cancel, s.allow_client_reschedule,
         pp.welcome, s.is_test, s.plan
    from public.public_profiles pp
    join public.professionals p on p.id = pp.professional_id and p.active
    join public.shops s on s.id = p.shop_id
   where pp.published;
alter view public.public_pages set (security_invoker = true);
grant select on public.public_pages to anon, authenticated;
revoke insert, update, delete on public.public_pages from anon, authenticated;

-------------------------------------------------------------------------------
-- Notificações novas: lista de espera e aniversário
-------------------------------------------------------------------------------
alter table public.notifications add column if not exists client_id uuid references public.clients(id) on delete cascade;
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('new_booking', 'cancelled', 'rescheduled', 'upcoming', 'system', 'waitlist', 'birthday'));

-------------------------------------------------------------------------------
-- Lista de espera (Salão completo)
-------------------------------------------------------------------------------
create table if not exists public.waitlist (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  professional_id uuid references public.professionals(id) on delete cascade,
  service_id uuid references public.services(id) on delete set null,
  date date not null,
  name text not null check (char_length(name) between 2 and 80),
  phone text not null check (phone ~ '^\+55\d{10,11}$'),
  status text not null default 'waiting' check (status in ('waiting', 'notified', 'booked', 'removed')),
  slot_at timestamptz,
  notified_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists waitlist_shop_date on public.waitlist (shop_id, date, status);
alter table public.waitlist enable row level security;
drop policy if exists "members all" on public.waitlist;
create policy "members all" on public.waitlist for all to authenticated
  using (public.is_shop_member(shop_id)) with check (public.is_shop_member(shop_id));
revoke all on public.waitlist from anon;
grant select, insert, update, delete on public.waitlist to authenticated;
grant all on public.waitlist to service_role;
do $$ begin alter publication supabase_realtime add table public.waitlist; exception when others then null; end $$;

create or replace function public.join_waitlist(p_professional uuid, p_service uuid, p_date date, p_name text, p_phone text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare pr public.professionals; sh public.shops; v_id uuid;
begin
  p_name := btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g'));
  if char_length(p_name) < 2 or char_length(p_name) > 80 then raise exception 'invalid_name' using errcode = '22023'; end if;
  if p_phone is null or p_phone !~ '^\+55\d{10,11}$' then raise exception 'invalid_phone' using errcode = '22023'; end if;
  select * into pr from public.professionals where id = p_professional and active;
  select * into sh from public.shops where id = pr.shop_id;
  if pr.id is null or sh.plan <> 'salao'
     or not exists (select 1 from public.public_profiles pp where pp.shop_id = sh.id and pp.published) then
    raise exception 'unavailable' using errcode = 'P0001';
  end if;
  if p_date < (now() at time zone sh.timezone)::date or p_date > (now() at time zone sh.timezone)::date + 60 then
    raise exception 'policy' using errcode = 'P0001', hint = 'Escolha um dia dos próximos 60 dias.';
  end if;
  if not public._rate_ok('wait:ip:' || public._client_ip(), 5, interval '10 minutes') then
    raise exception 'rate_limited' using errcode = 'P0001', hint = 'Muitas tentativas. Tente de novo em alguns minutos.';
  end if;
  if exists (select 1 from public.waitlist where shop_id = sh.id and phone = p_phone and date = p_date and status = 'waiting') then
    raise exception 'policy' using errcode = 'P0001', hint = 'Você já está na lista de espera desse dia.';
  end if;
  if (select count(*) from public.waitlist where shop_id = sh.id and date = p_date and status = 'waiting') >= 30 then
    raise exception 'policy' using errcode = 'P0001', hint = 'A lista de espera desse dia está cheia.';
  end if;
  insert into public.waitlist (shop_id, professional_id, service_id, date, name, phone)
  values (sh.id, pr.id, (select id from public.services where id = p_service and shop_id = sh.id), p_date, p_name, p_phone)
  returning id into v_id;
  insert into public.notifications (shop_id, professional_id, kind, title, body)
  values (sh.id, pr.id, 'waitlist', 'Entrou na lista de espera',
          split_part(p_name, ' ', 1) || ' quer um horário em ' || to_char(p_date, 'DD/MM') || ' se alguém cancelar.');
  return jsonb_build_object('id', v_id);
end $$;
grant execute on function public.join_waitlist(uuid, uuid, date, text, text) to anon, authenticated;

-- Cancelou um horário futuro: avisa o barbeiro de quem está na lista daquele dia
create or replace function public._waitlist_on_cancel()
returns trigger language plpgsql security definer set search_path = public as $$
declare sh public.shops; n int; first_name text; d date;
begin
  if new.status <> 'cancelled' or old.status = 'cancelled' or new.start_at < now() then return new; end if;
  select * into sh from public.shops where id = new.shop_id;
  if sh.plan <> 'salao' then return new; end if;
  d := (new.start_at at time zone sh.timezone)::date;
  with w as (
    update public.waitlist set status = 'notified', notified_at = now(), slot_at = new.start_at
     where shop_id = new.shop_id and date = d and status = 'waiting'
       and (professional_id is null or professional_id = new.professional_id)
    returning name, created_at)
  select count(*), (array_agg(split_part(name, ' ', 1) order by created_at))[1] into n, first_name from w;
  if n > 0 then
    insert into public.notifications (shop_id, professional_id, appointment_id, kind, title, body)
    values (new.shop_id, new.professional_id, new.id, 'waitlist', 'Vaga aberta: lista de espera',
            'Abriu ' || to_char(new.start_at at time zone sh.timezone, 'DD/MM "às" HH24:MI') || '. ' ||
            case when n = 1 then first_name || ' está' else n || ' pessoas estão' end ||
            ' na lista de espera. Toque para avisar pelo WhatsApp.');
  end if;
  return new;
end $$;
drop trigger if exists appointments_waitlist on public.appointments;
create trigger appointments_waitlist after update of status on public.appointments
for each row execute function public._waitlist_on_cancel();

-------------------------------------------------------------------------------
-- Aniversário do cliente (Salão completo): dia/mês, aviso no dia às 9h de Brasília
-------------------------------------------------------------------------------
alter table public.clients add column if not exists birthday text
  check (birthday is null or birthday ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$');

create or replace function public._birthday_notes()
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (shop_id, kind, title, body, client_id)
  select c.shop_id, 'birthday', 'Aniversário de cliente',
         'Hoje é aniversário de ' || split_part(c.name, ' ', 1) || '. Mande os parabéns e ofereça um horário.', c.id
    from public.clients c join public.shops s on s.id = c.shop_id
   where s.plan = 'salao' and not coalesce(c.anonymized, false)
     and c.birthday = to_char(now() at time zone s.timezone, 'MM-DD')
     and not exists (select 1 from public.notifications n where n.client_id = c.id and n.kind = 'birthday'
                      and n.created_at > now() - interval '300 days');
end $$;
revoke execute on function public._birthday_notes() from public, anon, authenticated;
select cron.unschedule('agendcort-birthdays') where exists (select 1 from cron.job where jobname = 'agendcort-birthdays');
select cron.schedule('agendcort-birthdays', '7 12 * * *', 'select public._birthday_notes();');

-- A conta de teste mostra todos os recursos
select set_config('agendcort.plan_change', 'on', true);
update public.shops set plan = 'salao' where is_test;
