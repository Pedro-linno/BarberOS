-- Horário livre: o cliente reserva só o horário (corte fora da tabela) e escreve o que quer.
-- O "serviço" Horário livre é um serviço comum com categoria 'Horário livre' e preço 0 (valor a combinar).
-- Depende de 20261210000013_hardening_2.sql.
alter table public.appointments add column if not exists client_note text check (client_note is null or char_length(client_note) <= 200);

drop function if exists public.book_appointment(uuid, uuid, timestamp with time zone, text, text, boolean, timestamp with time zone);
create or replace function public.book_appointment(p_professional uuid, p_service uuid, p_start timestamp with time zone, p_name text, p_phone text, p_notify boolean DEFAULT false, p_now timestamp with time zone DEFAULT NULL::timestamp with time zone, p_note text DEFAULT NULL)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare
  pr public.professionals; sv public.services; sh public.shops;
  v_client uuid; v_id uuid; v_token text; v_end timestamptz; v_now timestamptz; v_ip text; v_active int; v_note text;
begin
  v_now := case when p_now is not null and coalesce(auth.role(), '') = 'service_role' then p_now else now() end;
  p_name := btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g'));
  if char_length(p_name) < 2 or char_length(p_name) > 80 then
    raise exception 'invalid_name' using errcode = '22023', hint = 'Informe seu nome.';
  end if;
  if p_phone is null or p_phone !~ '^\+55\d{10,11}$' then
    raise exception 'invalid_phone' using errcode = '22023', hint = 'Telefone inválido.';
  end if;
  v_note := nullif(left(btrim(regexp_replace(coalesce(p_note, ''), '[[:cntrl:]]', ' ', 'g')), 200), '');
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
                                     status, price_cents, source, manage_token_hash, notify_opt_in, client_note)
    values (sh.id, pr.id, sv.id, v_client, p_start, v_end, v_end,
            case when sh.auto_confirm then 'confirmed' else 'pending' end,
            sv.price_cents, 'public', public._hash(v_token), coalesce(p_notify, false), v_note)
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
grant execute on function public.book_appointment(uuid, uuid, timestamp with time zone, text, text, boolean, timestamp with time zone, text) to anon, authenticated;
