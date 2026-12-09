-- Um mesmo aparelho pode receber alertas como barbeiro E como cliente (várias reservas).
-- O endpoint deixa de ser único sozinho: passa a ser único por usuário e por reserva.
alter table public.push_subscriptions drop constraint if exists push_subscriptions_endpoint_key;
create unique index if not exists push_subs_user_endpoint on public.push_subscriptions (user_id, endpoint) where user_id is not null;
create unique index if not exists push_subs_appt_endpoint on public.push_subscriptions (appointment_id, endpoint) where appointment_id is not null;

create or replace function public.subscribe_client_push(p_token text, p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid;
begin
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 then raise exception 'invalid_endpoint' using errcode = '22023'; end if;
  select id into v_id from public.appointments where manage_token_hash = public._hash(p_token);
  if v_id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  insert into public.push_subscriptions (appointment_id, endpoint, p256dh, auth)
  values (v_id, p_endpoint, p_p256dh, p_auth)
  on conflict (appointment_id, endpoint) where appointment_id is not null do update set p256dh = excluded.p256dh, auth = excluded.auth, failure_count = 0;
  update public.appointments set notify_opt_in = true where id = v_id;
end $$;

-- Inscrição do barbeiro logado neste aparelho.
create or replace function public.save_my_push(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 then raise exception 'invalid_endpoint' using errcode = '22023'; end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 200))
  on conflict (user_id, endpoint) where user_id is not null do update set p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent, failure_count = 0;
end $$;
revoke execute on function public.save_my_push(text, text, text, text) from public, anon;
grant execute on function public.save_my_push(text, text, text, text) to authenticated, service_role;
