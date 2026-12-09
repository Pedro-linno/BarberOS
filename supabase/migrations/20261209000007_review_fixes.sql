-- Revisão: (1) página pausada não mostra horários nem aceita reserva; (2) reserva pública não renomeia cliente existente.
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
  -- página pausada não recebe reservas nem mostra horários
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
  on conflict (shop_id, phone) do update set phone = excluded.phone -- não sobrescreve o nome de um cliente já cadastrado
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

