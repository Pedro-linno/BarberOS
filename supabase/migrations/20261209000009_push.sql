-- Push de notificações: chaves VAPID geradas e guardadas no próprio servidor (nunca passam pelo navegador
-- nem pela conversa), agendador a cada minuto e disparo imediato quando surge um envio para agora.
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create table if not exists public.app_secrets (
  key        text primary key,
  value      jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.app_secrets enable row level security;           -- sem políticas: só service_role / funções definer
revoke all on public.app_secrets from anon, authenticated;
comment on table public.app_secrets is 'Segredos do servidor (VAPID, segredo do agendador). Sem acesso pela API pública.';

insert into public.app_secrets (key, value) values ('cron_secret', to_jsonb(public._new_token())) on conflict (key) do nothing;
insert into public.app_secrets (key, value) values ('project_url', to_jsonb('https://yaumdvixwgygvcnaqpgm.supabase.co'::text)) on conflict (key) do nothing;

-- Só a chave PÚBLICA sai do banco (o navegador precisa dela para se inscrever).
create or replace function public.get_vapid_public_key()
returns text language sql stable security definer set search_path = public as $$
  select value->>'publicKey' from public.app_secrets where key = 'vapid';
$$;
grant execute on function public.get_vapid_public_key() to anon, authenticated;

-- Jobs de teste (sem agendamento) direcionados a um usuário
alter table public.notification_jobs alter column appointment_id drop not null;
alter table public.notification_jobs add column if not exists user_id uuid references auth.users(id) on delete cascade;
alter table public.notification_jobs drop constraint if exists notification_jobs_kind_check;
alter table public.notification_jobs add constraint notification_jobs_kind_check check (kind in
  ('confirmation','reminder_24h','reminder_1h','barber_upcoming','changed','cancelled','barber_new','barber_cancelled','barber_rescheduled','test'));
create index if not exists notification_jobs_user_idx on public.notification_jobs (user_id);

-- Chama a Edge Function de envio (assíncrono via pg_net; some se a transação for desfeita)
create or replace function public._kick_sender()
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_secret text; v_url text;
begin
  select value #>> '{}' into v_secret from public.app_secrets where key = 'cron_secret';
  select value #>> '{}' into v_url from public.app_secrets where key = 'project_url';
  if v_secret is null or v_url is null then return; end if;
  perform net.http_post(
    url := v_url || '/functions/v1/send-notifications',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := '{}'::jsonb, timeout_milliseconds := 15000);
end $$;
revoke execute on function public._kick_sender() from public, anon, authenticated;

create or replace function public._jobs_kick()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'pending' and new.run_at <= now() + interval '10 seconds' then perform public._kick_sender(); end if;
  return new;
end $$;
drop trigger if exists notification_jobs_kick on public.notification_jobs;
create trigger notification_jobs_kick after insert on public.notification_jobs
for each row execute function public._jobs_kick();

-- Botão "Enviar teste" do app
create or replace function public.request_test_push()
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  insert into public.notification_jobs (kind, audience, user_id, run_at, dedupe_key)
  values ('test', 'barber', auth.uid(), now(), auth.uid() || ':test:' || extract(epoch from clock_timestamp()));
end $$;
revoke execute on function public.request_test_push() from public, anon;
grant execute on function public.request_test_push() to authenticated;

-- Agendador: lembretes 24h / 1h / 15 min e reenvios
do $$
begin
  perform cron.unschedule('barberos-send-notifications') where exists (select 1 from cron.job where jobname = 'barberos-send-notifications');
  perform cron.schedule('barberos-send-notifications', '* * * * *', 'select public._kick_sender();');
end $$;
