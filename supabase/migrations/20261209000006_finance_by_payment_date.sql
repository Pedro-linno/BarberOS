-- Faturamento realizado passa a contar pela DATA DO PAGAMENTO (o que entrou hoje aparece hoje),
-- igual ao core.js. Cancelados nunca contam; "a receber" = concluídos no período sem pagamento.
create or replace function public.finance_summary(
  p_shop uuid, p_from date, p_to date, p_professional uuid default null, p_service uuid default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  with sh as (select timezone from public.shops where id = p_shop),
  pay as (
    select p.*, a.service_id from public.payments p join public.appointments a on a.id = p.appointment_id, sh
     where p.shop_id = p_shop and not p.voided and a.status <> 'cancelled'
       and (p.paid_at at time zone sh.timezone)::date between p_from and p_to
       and (p_professional is null or a.professional_id = p_professional)
       and (p_service is null or a.service_id = p_service)
  ),
  ap as (
    select a.*, exists (select 1 from public.payments x where x.appointment_id = a.id and not x.voided) as paid
      from public.appointments a, sh
     where a.shop_id = p_shop
       and (a.start_at at time zone sh.timezone)::date between p_from and p_to
       and (p_professional is null or a.professional_id = p_professional)
       and (p_service is null or a.service_id = p_service)
  )
  select jsonb_build_object(
    'realized',   (select coalesce(sum(amount_cents), 0) from pay),
    'receivable', (select coalesce(sum(price_cents), 0) from ap where status = 'completed' and not paid),
    'projected',  (select coalesce(sum(price_cents), 0) from ap where status in ('pending','confirmed') and not paid and start_at >= now()),
    'completed',  (select count(*) from ap where status = 'completed'),
    'avg_ticket', (select coalesce(round(sum(amount_cents)::numeric / nullif(count(distinct appointment_id), 0)), 0) from pay)
  );
$$;
