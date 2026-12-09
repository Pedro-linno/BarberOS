-- Índices para as chaves estrangeiras mais consultadas e políticas com auth.uid() avaliado uma vez por consulta.
create index if not exists time_blocks_shop_idx on public.time_blocks (shop_id);
create index if not exists notification_jobs_appt_idx on public.notification_jobs (appointment_id);
create index if not exists notifications_appt_idx on public.notifications (appointment_id);
create index if not exists appointments_prof_start_idx on public.appointments (professional_id, start_at);
create index if not exists appointments_service_idx on public.appointments (service_id);
create index if not exists professionals_user_idx on public.professionals (user_id);
create index if not exists notification_attempts_job_idx on public.notification_attempts (job_id);

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for all to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
drop policy if exists "own subscriptions" on public.push_subscriptions;
create policy "own subscriptions" on public.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
