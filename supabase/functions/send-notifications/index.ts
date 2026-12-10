// Edge Function: envia as notificações Web Push pendentes.
// Chamada pelo agendador (pg_cron, a cada minuto) e na hora quando surge um envio imediato.
// Chaves VAPID: geradas aqui na primeira execução e guardadas em public.app_secrets (nunca saem do servidor,
// exceto a chave pública, lida pelo app via rpc get_vapid_public_key).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { generateVapidKeys, sendPush } from './webpush.js';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const db = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const SUBJECT = Deno.env.get('VAPID_SUBJECT') || URL_; // https: ou mailto: exigido pelos serviços de push

const fmt = (iso: string, tz: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('pt-BR', { timeZone: tz, ...o }).format(new Date(iso));

async function secret(key: string) {
  const { data } = await db.from('app_secrets').select('value').eq('key', key).maybeSingle();
  return data?.value ?? null;
}
async function vapidKeys() {
  let k = await secret('vapid');
  if (!k) {
    const fresh = await generateVapidKeys();
    await db.from('app_secrets').upsert({ key: 'vapid', value: fresh }, { onConflict: 'key', ignoreDuplicates: true });
    k = await secret('vapid'); // relê: se outra execução criou antes, usa a dela
  }
  return k;
}

function copy(kind: string, c: Record<string, string>) {
  const m: Record<string, [string, string]> = {
    test: ['Alertas ativados', 'Tudo certo. Novas reservas vão aparecer aqui.'],
    confirmation: ['Horário confirmado', `${c.service} com ${c.pro}, ${c.when}.`],
    reminder_24h: ['Amanhã tem horário', `${c.service} às ${c.time} com ${c.pro}.`],
    reminder_1h: ['Falta 1 hora', `${c.service} às ${c.time}. Até já!`],
    changed: ['Horário alterado', `Novo horário: ${c.when}.`],
    cancelled: ['Horário cancelado', `${c.service} de ${c.when} foi cancelado.`],
    barber_new: ['Novo agendamento', `${c.client} marcou ${c.service} para ${c.when}.`],
    barber_cancelled: ['Cliente cancelou', `${c.client} cancelou ${c.service} de ${c.when}.`],
    barber_rescheduled: ['Horário reagendado', `${c.client} mudou para ${c.when}.`],
    barber_upcoming: ['Próximo atendimento', `${c.client} · ${c.service} às ${c.time}.`]
  };
  const [title, body] = m[kind] || ['AgendCort', 'Você tem uma atualização.'];
  return { title, body };
}

async function finish(id: string, status: string, error: string | null = null, retryInMin = 0) {
  const patch: Record<string, unknown> = { status, last_error: error };
  if (retryInMin) { patch.status = 'pending'; patch.run_at = new Date(Date.now() + retryInMin * 60000).toISOString(); }
  await db.from('notification_jobs').update(patch).eq('id', id);
}

Deno.serve(async (req) => {
  const cron = await secret('cron_secret');
  if (!cron || req.headers.get('x-cron-secret') !== cron) return new Response('forbidden', { status: 403 });

  const keys = await vapidKeys();
  const { data: jobs, error } = await db.rpc('claim_notification_jobs', { p_limit: 50 });
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500 });

  let sent = 0, skipped = 0, failed = 0;
  for (const job of jobs ?? []) {
    try {
      let ctx: Record<string, string> = {}, userIds: string[] = [], appt: any = null;
      if (job.appointment_id) {
        const { data: a } = await db.from('appointments').select('id, shop_id, professional_id, service_id, client_id, start_at, status, notify_opt_in').eq('id', job.appointment_id).maybeSingle();
        if (!a) { await finish(job.id, 'skipped', 'agendamento removido'); skipped++; continue; }
        if (a.status === 'cancelled' && /^reminder|upcoming/.test(job.kind)) { await finish(job.id, 'cancelled'); skipped++; continue; }
        appt = a;
        const [{ data: s }, { data: p }, { data: c }, { data: sh }, { data: owners }] = await Promise.all([
          db.from('services').select('name').eq('id', a.service_id).maybeSingle(),
          db.from('professionals').select('display_name, user_id').eq('id', a.professional_id).maybeSingle(),
          db.from('clients').select('name').eq('id', a.client_id).maybeSingle(),
          db.from('shops').select('timezone').eq('id', a.shop_id).maybeSingle(),
          db.from('shop_members').select('user_id').eq('shop_id', a.shop_id).in('role', ['owner', 'admin'])
        ]);
        const tz = sh?.timezone || 'America/Sao_Paulo';
        ctx = { service: s?.name || 'Atendimento', pro: p?.display_name || '', client: String(c?.name || 'Cliente').split(' ')[0],
          when: fmt(a.start_at, tz, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }), time: fmt(a.start_at, tz, { hour: '2-digit', minute: '2-digit' }) };
        userIds = [...new Set([p?.user_id, ...(owners || []).map((o: any) => o.user_id)].filter(Boolean))] as string[];
      } else if (job.user_id) userIds = [job.user_id];

      let q = db.from('push_subscriptions').select('id, endpoint, p256dh, auth, failure_count');
      if (job.audience === 'client') {
        if (!appt?.notify_opt_in) { await finish(job.id, 'skipped', 'cliente sem consentimento'); skipped++; continue; }
        q = q.eq('appointment_id', appt.id);
      } else {
        if (!userIds.length) { await finish(job.id, 'skipped', 'sem destinatário'); skipped++; continue; }
        q = q.in('user_id', userIds);
      }
      const { data: all } = await q;
      const subs = [...new Map((all ?? []).map((s: any) => [s.endpoint, s])).values()]; // um aviso por aparelho
      if (!subs?.length) { await finish(job.id, 'skipped', 'nenhum aparelho inscrito'); skipped++; continue; }

      const msg = { ...copy(job.kind, ctx), tag: job.dedupe_key, url: job.audience === 'barber' ? './#notificacoes' : './#reserva' };
      let anyOk = false, lastErr = '';
      for (const s of subs) {
        let r;
        try { r = await sendPush(s, msg, { keys, subject: SUBJECT, ttl: job.kind.startsWith('reminder') ? 3600 : 86400, urgency: job.kind === 'reminder_1h' || job.kind === 'barber_new' ? 'high' : 'normal' }); }
        catch (e) { r = { ok: false, gone: false, status: 0, error: String((e as Error)?.message || e) }; }
        await db.from('notification_attempts').insert({ job_id: job.id, channel: 'push', ok: r.ok, http_status: r.status || null, error: r.ok ? null : r.error?.slice(0, 500) });
        if (r.ok) { anyOk = true; await db.from('push_subscriptions').update({ last_success_at: new Date().toISOString(), failure_count: 0 }).eq('id', s.id); }
        else if (r.gone) await db.from('push_subscriptions').delete().eq('id', s.id);
        else { lastErr = `${r.status} ${r.error}`; await db.from('push_subscriptions').update({ failure_count: (s.failure_count ?? 0) + 1 }).eq('id', s.id); }
      }
      if (anyOk) { await finish(job.id, 'sent'); sent++; }
      else if (job.attempts < 3 && lastErr) { await finish(job.id, 'pending', lastErr, 5); failed++; }
      else { await finish(job.id, lastErr ? 'failed' : 'skipped', lastErr || 'inscrições expiradas'); failed++; }
    } catch (e) {
      await finish(job.id, job.attempts < 3 ? 'pending' : 'failed', String((e as Error)?.message || e), job.attempts < 3 ? 5 : 0); failed++;
    }
  }
  return new Response(JSON.stringify({ claimed: jobs?.length ?? 0, sent, skipped, failed, vapid: !!keys }), { headers: { 'Content-Type': 'application/json' } });
});
