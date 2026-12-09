// Edge Function: envia notificações Web Push pendentes (VAPID) e registra cada tentativa.
// Segredos necessários (supabase secrets set ...):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (ex.: mailto:contato@seudominio.com.br)
//   SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY já vêm no ambiente das Edge Functions.
// Sem as chaves VAPID a função responde 503 e NÃO marca nada como enviado.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import webpush from 'npm:web-push@3.6.7';

const TZ_FMT = (iso: string, tz: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: tz, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

const COPY: Record<string, (a: any) => { title: string; body: string }> = {
  confirmation: (a) => ({ title: 'Horário confirmado', body: `${a.service} com ${a.professional} em ${a.when}.` }),
  reminder_24h: (a) => ({ title: 'Amanhã tem corte', body: `${a.service} às ${a.time} com ${a.professional}.` }),
  reminder_1h: (a) => ({ title: 'Falta 1 hora', body: `${a.service} às ${a.time}. Até já.` }),
  changed: (a) => ({ title: 'Horário alterado', body: `Novo horário: ${a.when}.` }),
  cancelled: (a) => ({ title: 'Horário cancelado', body: `${a.service} de ${a.when} foi cancelado.` }),
  barber_new: (a) => ({ title: 'Novo agendamento', body: `${a.client} marcou ${a.service} para ${a.when}.` }),
  barber_cancelled: (a) => ({ title: 'Cliente cancelou', body: `${a.client} cancelou ${a.when}.` }),
  barber_rescheduled: (a) => ({ title: 'Reagendamento', body: `${a.client} mudou para ${a.when}.` }),
  barber_upcoming: (a) => ({ title: 'Próximo atendimento', body: `${a.client} · ${a.service} às ${a.time}.` }),
};

Deno.serve(async (req) => {
  const auth = req.headers.get('Authorization') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  if (auth !== `Bearer ${serviceKey}`) return new Response('forbidden', { status: 403 });

  const pub = Deno.env.get('VAPID_PUBLIC_KEY'), priv = Deno.env.get('VAPID_PRIVATE_KEY'), subj = Deno.env.get('VAPID_SUBJECT');
  if (!pub || !priv || !subj) return new Response(JSON.stringify({ error: 'VAPID não configurado' }), { status: 503 });
  webpush.setVapidDetails(subj, pub, priv);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, { auth: { persistSession: false } });
  const { data: jobs, error } = await db.rpc('claim_notification_jobs', { p_limit: 50 });
  if (error) return new Response(error.message, { status: 500 });

  let sent = 0;
  for (const job of jobs ?? []) {
    const { data: a } = await db.from('appointments')
      .select('id, start_at, status, shop_id, professional_id, notify_opt_in, services(name), professionals(display_name, user_id), clients(name), shops(timezone)')
      .eq('id', job.appointment_id).single();
    if (!a) { await db.from('notification_jobs').update({ status: 'skipped', last_error: 'appointment missing' }).eq('id', job.id); continue; }
    // Lembretes de horários cancelados não saem.
    if (a.status === 'cancelled' && job.kind.startsWith('reminder')) { await db.from('notification_jobs').update({ status: 'cancelled' }).eq('id', job.id); continue; }

    const tz = (a as any).shops.timezone;
    const ctx = {
      service: (a as any).services.name, professional: (a as any).professionals.display_name,
      client: String((a as any).clients.name).split(' ')[0], when: TZ_FMT(a.start_at, tz),
      time: TZ_FMT(a.start_at, tz).split(' ').pop(),
    };
    const msg = COPY[job.kind]?.(ctx);
    let q = db.from('push_subscriptions').select('*');
    if (job.audience === 'client') {
      if (!a.notify_opt_in) { await db.from('notification_jobs').update({ status: 'skipped', last_error: 'sem consentimento' }).eq('id', job.id); continue; }
      q = q.eq('appointment_id', a.id);
    } else {
      const uid = (a as any).professionals.user_id;
      if (!uid) { await db.from('notification_jobs').update({ status: 'skipped', last_error: 'profissional sem conta' }).eq('id', job.id); continue; }
      q = q.eq('user_id', uid);
    }
    const { data: subs } = await q;
    if (!subs?.length || !msg) { await db.from('notification_jobs').update({ status: 'skipped', last_error: 'sem inscrição' }).eq('id', job.id); continue; }

    let anyOk = false, lastErr = '';
    for (const s of subs) {
      try {
        const r = await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify({ ...msg, tag: job.dedupe_key, url: job.audience === 'barber' ? '/#agenda' : '/' }), { TTL: 3600 });
        anyOk = true;
        await db.from('notification_attempts').insert({ job_id: job.id, channel: 'push', ok: true, http_status: r.statusCode });
        await db.from('push_subscriptions').update({ last_success_at: new Date().toISOString(), failure_count: 0 }).eq('id', s.id);
      } catch (e: any) {
        lastErr = String(e?.body || e?.message || e);
        await db.from('notification_attempts').insert({ job_id: job.id, channel: 'push', ok: false, http_status: e?.statusCode ?? null, error: lastErr.slice(0, 500) });
        if (e?.statusCode === 404 || e?.statusCode === 410) await db.from('push_subscriptions').delete().eq('id', s.id); // inscrição expirada
        else await db.from('push_subscriptions').update({ failure_count: (s.failure_count ?? 0) + 1 }).eq('id', s.id);
      }
    }
    if (anyOk) { sent++; await db.from('notification_jobs').update({ status: 'sent' }).eq('id', job.id); }
    else if (job.attempts < 3) await db.from('notification_jobs').update({ status: 'pending', run_at: new Date(Date.now() + 5 * 60000).toISOString(), last_error: lastErr }).eq('id', job.id);
    else await db.from('notification_jobs').update({ status: 'failed', last_error: lastErr }).eq('id', job.id);
  }
  return new Response(JSON.stringify({ claimed: jobs?.length ?? 0, sent }), { headers: { 'Content-Type': 'application/json' } });
});
