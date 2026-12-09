-- Conta de teste: usuário "pedrolino" (e-mail interno pedrolino@teste.barberos.app), senha 12345.
-- Cria a barbearia de teste com dados fictícios. Rodar uma vez (idempotente). REMOVER antes de abrir para clientes reais:
--   delete from auth.users where email = 'pedrolino@teste.barberos.app';
do $$
declare
  v_uid uuid; v_shop uuid; v_prof uuid; d int; day date; k int; v_svc record; v_client uuid; v_start timestamptz; v_appt uuid;
  v_svcs uuid[]; v_clients uuid[]; v_status text; times text[] := array['09:00','10:00','11:00','13:00','14:00','15:00','16:00','17:00','18:00'];
  names text[] := array['Lucas Souza','Rafael Martins','João Pedro Lima','Carlos Eduardo','Bruno Alves','Thiago Rocha','Gustavo Nunes','Felipe Costa','André Ribeiro','Diego Ferreira','Mateus Araújo','Vinícius Gomes'];
  tz text := 'America/Sao_Paulo'; today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select id into v_uid from auth.users where email = 'pedrolino@teste.barberos.app';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', 'pedrolino@teste.barberos.app',
            extensions.crypt('12345', extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}',
            '{"full_name":"Pedro Lino","pro_name":"Pedro Lino"}', now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), v_uid, v_uid::text, jsonb_build_object('sub', v_uid::text, 'email', 'pedrolino@teste.barberos.app', 'email_verified', true), 'email', now(), now(), now());
  end if;
  if exists (select 1 from public.shop_members where user_id = v_uid) then return; end if;

  insert into public.shops (name, city, address, whatsapp, instagram, is_test)
  values ('Barbearia Pedro Lino', 'São Paulo – SP', 'Rua Augusta, 1450 – Consolação', '+5511987654321', 'pedrolino', true) returning id into v_shop;
  insert into public.shop_members (shop_id, user_id, role) values (v_shop, v_uid, 'owner');
  insert into public.professionals (shop_id, user_id, display_name, specialty, min_advance_min) values (v_shop, v_uid, 'Pedro Lino', 'Degradê e barba', 60) returning id into v_prof;
  insert into public.public_profiles (professional_id, shop_id, slug, avatar_url, banner_url, bio, welcome)
  values (v_prof, v_shop, 'pedro-lino', 'img/avatar.jpg', 'img/banner.jpg', 'Cortes modernos e clássicos, visagismo masculino e barba na navalha quente. Atendimento com hora marcada, sem espera.',
          'Bem-vindo! Escolha seu corte e garanta o horário em menos de um minuto.');
  for d in 0..6 loop
    insert into public.working_hours (professional_id, weekday, enabled, start_time, end_time, breaks)
    values (v_prof, d, d <> 0, '09:00', '19:00', '[{"start":"12:00","end":"13:00"}]');
  end loop;
  insert into public.services (shop_id, name, description, category, price_cents, duration_min, sort, photo_url) values
    (v_shop, 'Corte clássico', 'Tesoura e máquina, acabamento na navalha.', 'Cortes', 4500, 30, 0, 'img/svc-classico.jpg'),
    (v_shop, 'Degradê (fade)', 'Low, mid ou high fade com transição limpa.', 'Cortes', 5500, 40, 1, 'img/svc-degrade.jpg'),
    (v_shop, 'Barba completa', 'Toalha quente, navalha e balm.', 'Barba', 4000, 30, 2, 'img/svc-barba.jpg'),
    (v_shop, 'Corte + barba', 'O combo completo, com finalização.', 'Combos', 7500, 60, 3, 'img/svc-combo.jpg'),
    (v_shop, 'Sobrancelha', 'Alinhamento na navalha.', 'Acabamento', 1500, 15, 4, null);
  insert into public.gallery_items (shop_id, image_url, sort) values
    (v_shop, 'img/svc-degrade.jpg', 0), (v_shop, 'img/svc-combo.jpg', 1), (v_shop, 'img/svc-classico.jpg', 2), (v_shop, 'img/svc-barba.jpg', 3);
  select array_agg(id order by sort) into v_svcs from public.services where shop_id = v_shop;
  for k in 1..array_length(names, 1) loop
    insert into public.clients (shop_id, name, phone, favorite, notes)
    values (v_shop, names[k], '+55119' || lpad((81000000 + k * 7919)::text, 8, '0'), k <= 2, case when k = 1 then 'Prefere degradê baixo, máquina 1 nas laterais.' end)
    returning id into v_client;
    v_clients := array_append(v_clients, v_client);
  end loop;

  -- atendimentos dos últimos 21 dias e dos próximos 6, numa grade de 1h (sem sobreposição)
  for d in -21..6 loop
    day := today + d;
    continue when extract(dow from day) = 0;
    for k in 1..array_length(times, 1) loop
      continue when (abs(hashtext(day::text || k::text)) % 10) < 4;
      select * into v_svc from public.services where id = v_svcs[1 + abs(hashtext(day::text || 's' || k)) % 4];
      v_start := (day + times[k]::time) at time zone tz;
      v_status := case when v_start + make_interval(mins => v_svc.duration_min) < now()
                       then case when abs(hashtext(day::text || 'c' || k)) % 12 = 0 then 'cancelled' else 'completed' end
                       else 'confirmed' end;
      insert into public.appointments (shop_id, professional_id, service_id, client_id, start_at, end_at, busy_until, status, price_cents, source)
      values (v_shop, v_prof, v_svc.id, v_clients[1 + abs(hashtext(day::text || 'k' || k)) % array_length(v_clients, 1)],
              v_start, v_start + make_interval(mins => v_svc.duration_min), v_start + make_interval(mins => v_svc.duration_min), v_status, v_svc.price_cents, 'public')
      returning id into v_appt;
      if v_status = 'completed' and abs(hashtext(day::text || 'p' || k)) % 14 <> 0 then
        insert into public.payments (shop_id, appointment_id, amount_cents, method, paid_at)
        values (v_shop, v_appt, v_svc.price_cents, (array['pix','pix','pix','cartao','dinheiro'])[1 + abs(hashtext(day::text || 'm' || k)) % 5], v_start + interval '45 minutes');
      end if;
    end loop;
  end loop;
end $$;
