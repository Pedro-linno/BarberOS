/* BARBER OS — núcleo de regras de negócio (puro, sem DOM).
 * Mesmas regras rodam no navegador (modo local) e espelham as funções SQL do Supabase.
 * Datas: tudo guardado em UTC (ISO). Exibição no fuso da barbearia (padrão America/Sao_Paulo).
 * Valores monetários: inteiros em centavos (BRL). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEFAULT_TZ = 'America/Sao_Paulo';
  const STATUSES = ['pending', 'confirmed', 'completed', 'cancelled', 'no_show'];
  const STATUS_LABEL = { pending: 'Pendente', confirmed: 'Confirmado', completed: 'Concluído', cancelled: 'Cancelado', no_show: 'Não compareceu' };
  /* Qualquer status diferente de cancelado ocupa o horário. */
  const occupies = (s) => s !== 'cancelled';

  /* ---------- Fuso horário ---------- */
  const dtfCache = {};
  function dtf(tz) {
    return dtfCache[tz] || (dtfCache[tz] = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short'
    }));
  }
  const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  function zonedParts(date, tz = DEFAULT_TZ) {
    const p = {};
    for (const x of dtf(tz).formatToParts(new Date(date))) p[x.type] = x.value;
    return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour % 24, mm: +p.minute, ss: +p.second, wd: WD[p.weekday] };
  }
  function tzOffsetMin(date, tz = DEFAULT_TZ) {
    const z = zonedParts(date, tz);
    const asUtc = Date.UTC(z.y, z.m - 1, z.d, z.hh, z.mm, z.ss);
    return Math.round((asUtc - Math.floor(new Date(date).getTime() / 1000) * 1000) / 60000);
  }
  /* "2026-12-09" + "14:30" no fuso tz -> Date (UTC) */
  function zonedToUtc(ymd, hhmm, tz = DEFAULT_TZ) {
    const [y, m, d] = ymd.split('-').map(Number);
    const [hh, mm] = hhmm.split(':').map(Number);
    const guess = Date.UTC(y, m - 1, d, hh, mm);
    let off = tzOffsetMin(guess, tz);
    let t = guess - off * 60000;
    const off2 = tzOffsetMin(t, tz);
    if (off2 !== off) t = guess - off2 * 60000;
    return new Date(t);
  }
  const pad = (n) => String(n).padStart(2, '0');
  function ymdOf(date, tz = DEFAULT_TZ) { const z = zonedParts(date, tz); return `${z.y}-${pad(z.m)}-${pad(z.d)}`; }
  function hmOf(date, tz = DEFAULT_TZ) { const z = zonedParts(date, tz); return `${pad(z.hh)}:${pad(z.mm)}`; }
  function addDays(ymd, n) {
    const [y, m, d] = ymd.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d + n));
    return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
  }
  function weekdayOf(ymd) { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); }
  const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
  const fromMin = (n) => `${pad(Math.floor(n / 60))}:${pad(n % 60)}`;

  /* ---------- Intervalos ---------- */
  function overlaps(aS, aE, bS, bE) { return +new Date(aS) < +new Date(bE) && +new Date(bS) < +new Date(aE); }

  function hasConflict(appointments, professionalId, start, end, bufferMin = 0, ignoreId = null) {
    const b = bufferMin * 60000;
    return appointments.some((a) => a.professional_id === professionalId && a.id !== ignoreId && occupies(a.status) &&
      overlaps(+new Date(start) - b, +new Date(end) + b, a.start_at, a.end_at));
  }

  /* Janelas de trabalho de um dia: considera horário semanal, intervalos e exceções (feriado/folga/horário especial). */
  function workWindows(ymd, schedule) {
    const ex = (schedule.exceptions || []).find((e) => e.date === ymd);
    if (ex && ex.type === 'closed') return [];
    let day = (schedule.hours || [])[weekdayOf(ymd)];
    if (ex && ex.type === 'custom') day = { enabled: true, start: ex.start, end: ex.end, breaks: day ? day.breaks : [] };
    if (!day || !day.enabled) return [];
    let wins = [[toMin(day.start), toMin(day.end)]];
    for (const br of day.breaks || []) {
      const bs = toMin(br.start), be = toMin(br.end), next = [];
      for (const [s, e] of wins) {
        if (be <= s || bs >= e) { next.push([s, e]); continue; }
        if (bs > s) next.push([s, bs]);
        if (be < e) next.push([be, e]);
      }
      wins = next;
    }
    return wins;
  }

  /* Horários realmente disponíveis para um serviço de `durationMin` minutos. */
  function availableSlots(opts) {
    const { ymd, durationMin, schedule, appointments = [], blocks = [], professionalId, now = new Date(), ignoreId = null } = opts;
    const tz = schedule.tz || DEFAULT_TZ;
    const step = schedule.stepMin || 15, buffer = schedule.bufferMin || 0, adv = schedule.minAdvanceMin || 0;
    const earliest = +new Date(now) + adv * 60000;
    const out = [];
    for (const [ws, we] of workWindows(ymd, schedule)) {
      for (let m = ws; m + durationMin <= we; m += step) {
        const start = zonedToUtc(ymd, fromMin(m), tz), end = new Date(+start + durationMin * 60000);
        if (+start < earliest) continue;
        if (blocks.some((b) => (!b.professional_id || b.professional_id === professionalId) && overlaps(start, end, b.start_at, b.end_at))) continue;
        if (hasConflict(appointments, professionalId, start, end, buffer, ignoreId)) continue;
        out.push({ start: start.toISOString(), end: end.toISOString(), label: fromMin(m) });
      }
    }
    return out;
  }

  function nextAvailable(opts, days = 14) {
    for (let i = 0; i < days; i++) {
      const ymd = addDays(opts.ymd, i);
      const s = availableSlots({ ...opts, ymd });
      if (s.length) return { ymd, slot: s[0] };
    }
    return null;
  }

  /* ---------- Reserva "atômica" (espelha a RPC book_appointment) ---------- */
  function validateBooking(db, input, now = new Date()) {
    const prof = db.professionals.find((p) => p.id === input.professional_id && p.active !== false);
    if (!prof) return { ok: false, error: 'Profissional indisponível.' };
    const svc = db.services.find((s) => s.id === input.service_id && s.shop_id === prof.shop_id && s.active);
    if (!svc) return { ok: false, error: 'Serviço indisponível.' };
    const schedule = prof.schedule;
    const ymd = ymdOf(input.start_at, schedule.tz || DEFAULT_TZ);
    const slots = availableSlots({
      ymd, durationMin: svc.duration_min, schedule, professionalId: prof.id, now,
      appointments: db.appointments, blocks: db.blocks, ignoreId: input.ignore_id || null
    });
    const iso = new Date(input.start_at).toISOString();
    if (!slots.some((s) => s.start === iso)) return { ok: false, error: 'conflict', message: 'Esse horário acabou de ser ocupado. Escolha outro.' };
    return { ok: true, svc, prof, end_at: new Date(+new Date(iso) + svc.duration_min * 60000).toISOString(), start_at: iso };
  }

  /* ---------- Políticas de cancelamento / reagendamento ---------- */
  function clientCanChange(appt, policy, action, now = new Date()) {
    if (!['pending', 'confirmed'].includes(appt.status)) return { ok: false, reason: 'Esse agendamento não pode mais ser alterado.' };
    const allow = action === 'cancel' ? policy.allowCancel !== false : policy.allowReschedule !== false;
    if (!allow) return { ok: false, reason: action === 'cancel' ? 'Cancelamento online desativado. Fale com o barbeiro.' : 'Reagendamento online desativado. Fale com o barbeiro.' };
    const hours = action === 'cancel' ? (policy.cancelMinHours ?? 2) : (policy.rescheduleMinHours ?? 2);
    const diffH = (+new Date(appt.start_at) - +new Date(now)) / 3600000;
    if (diffH < hours) return { ok: false, reason: `Alterações só até ${hours}h antes do horário. Fale com o barbeiro pelo WhatsApp.` };
    return { ok: true };
  }

  /* ---------- Financeiro ---------- */
  /* realizado = dinheiro recebido no período, pela DATA DO PAGAMENTO (o que entrou hoje aparece hoje)
   * a receber = atendimentos concluídos no período sem pagamento registrado
   * projetado = pendentes/confirmados ainda por vir no período (cancelados nunca contam) */
  function finance(opts) {
    const { appointments, payments, services, from, to, tz = DEFAULT_TZ, now = new Date(), professionalId, serviceId } = opts;
    const within = (iso) => { const d = ymdOf(iso, tz); return d >= from && d <= to; };
    const match = (a) => a && (!professionalId || a.professional_id === professionalId) && (!serviceId || a.service_id === serviceId);
    const byId = {}; for (const a of appointments) byId[a.id] = a;
    const days = {}; for (let d = from; d <= to; d = addDays(d, 1)) days[d] = { realized: 0, projected: 0 };
    let realized = 0, projected = 0, receivable = 0, completed = 0;
    const bySvc = {}, byMethod = {}, paidAppts = new Set(), hasPay = new Set();
    const svcRow = (k) => (bySvc[k] = bySvc[k] || { service_id: k, count: 0, cents: 0 });
    for (const p of payments) {
      if (p.voided) continue;
      hasPay.add(p.appointment_id);
      const a = byId[p.appointment_id];
      if (!match(a) || a.status === 'cancelled' || !within(p.paid_at)) continue;
      realized += p.amount_cents; paidAppts.add(a.id);
      const d = ymdOf(p.paid_at, tz); if (days[d]) days[d].realized += p.amount_cents;
      byMethod[p.method] = (byMethod[p.method] || 0) + p.amount_cents;
      svcRow(a.service_id).cents += p.amount_cents;
    }
    for (const a of appointments) {
      if (!match(a) || !within(a.start_at)) continue;
      if (a.status === 'completed') { completed++; svcRow(a.service_id).count++; if (!hasPay.has(a.id)) receivable += a.price_cents; }
      else if ((a.status === 'pending' || a.status === 'confirmed') && !hasPay.has(a.id) && +new Date(a.start_at) >= +new Date(now)) {
        projected += a.price_cents; days[ymdOf(a.start_at, tz)].projected += a.price_cents;
      }
    }
    const paidCount = paidAppts.size;
    const top = Object.values(bySvc).filter((x) => x.count || x.cents).sort((a, b) => b.count - a.count || b.cents - a.cents)
      .map((x) => ({ ...x, name: (services.find((s) => s.id === x.service_id) || {}).name || 'Serviço removido' }));
    return {
      realized, projected, receivable, completed, paidCount,
      avgTicket: paidCount ? Math.round(realized / paidCount) : 0,
      series: Object.entries(days).map(([d, v]) => ({ date: d, ...v })),
      topServices: top, byMethod
    };
  }

  /* ---------- Isolamento de dados (espelha RLS) ---------- */
  function shopIdsFor(db, userId) { return db.members.filter((m) => m.user_id === userId).map((m) => m.shop_id); }
  function scoped(db, userId, table) {
    const ids = new Set(shopIdsFor(db, userId));
    return (db[table] || []).filter((r) => ids.has(r.shop_id));
  }
  function canWrite(db, userId, shopId) { return shopIdsFor(db, userId).includes(shopId); }

  /* ---------- Notificações: jobs com chave anti-duplicidade ---------- */
  function reminderJobs(appt) {
    const s = +new Date(appt.start_at);
    return [
      { kind: 'reminder_24h', run_at: new Date(s - 24 * 3600000).toISOString() },
      { kind: 'reminder_1h', run_at: new Date(s - 3600000).toISOString() },
      { kind: 'barber_upcoming', run_at: new Date(s - 15 * 60000).toISOString() }
    ].map((j) => ({ ...j, appointment_id: appt.id, dedupe_key: `${appt.id}:${j.kind}:${appt.start_at}` }));
  }
  function enqueue(queue, jobs) {
    const keys = new Set(queue.map((j) => j.dedupe_key));
    for (const j of jobs) if (!keys.has(j.dedupe_key)) { queue.push(j); keys.add(j.dedupe_key); }
    return queue;
  }

  /* ---------- Horário livre: o cliente reserva só o horário (corte fora da tabela, valor combinado) ---------- */
  const OPEN_CAT = 'Horário livre';
  const isOpenSvc = (s) => !!s && s.category === OPEN_CAT;
  const priceText = (cents, open) => (open && !cents ? 'A combinar' : fmtBRL(cents));

  /* ---------- Planos AgendCort ---------- */
  const FOUNDER_LIMIT = 50;
  const FEATURES = {
    agenda: 'Agendamento online', link: 'Link para a bio', confirmacao: 'Confirmação automática do horário',
    lembrete: 'Lembrete automático 1 dia antes', relatorio: 'Relatório do mês por cadeira',
    espera: 'Lista de espera automática', aniversario: 'Aniversário do cliente com mensagem pronta'
  };
  const PLANS = {
    fundador: { id: 'fundador', name: 'Fundador', price: 3500, perChair: false, maxChairs: 1, founder: true,
      pitch: 'Só os 50 primeiros. O preço fica travado para sempre.', features: ['agenda', 'link', 'confirmacao'] },
    profissional: { id: 'profissional', name: 'Profissional', price: 6700, perChair: true, maxChairs: null,
      pitch: 'Para o cliente não furar e você saber quanto cada cadeira rendeu.', features: ['agenda', 'link', 'confirmacao', 'lembrete', 'relatorio'] },
    salao: { id: 'salao', name: 'Salão completo', price: 9700, perChair: true, maxChairs: null,
      pitch: 'Horário cancelado vira horário vendido, e o cliente volta no aniversário.', features: ['agenda', 'link', 'confirmacao', 'lembrete', 'relatorio', 'espera', 'aniversario'] }
  };
  const PLAN_ORDER = ['fundador', 'profissional', 'salao'];
  const planOf = (shop) => PLANS[shop && shop.plan] || PLANS.fundador;
  const can = (shop, feature) => planOf(shop).features.includes(feature);
  const minPlanFor = (feature) => PLAN_ORDER.map((k) => PLANS[k]).find((p) => p.features.includes(feature));
  const monthlyCents = (plan, chairs) => (plan.perChair ? plan.price * Math.max(1, chairs || 1) : plan.price);
  /* Avisos de um agendamento conforme o plano: o do barbeiro sempre; os lembretes do cliente só com consentimento e plano Profissional+. */
  const jobsFor = (shop, appt) => reminderJobs(appt).filter((j) => j.kind === 'barber_upcoming' || (appt.notify_opt_in && can(shop, 'lembrete')));
  /* Aniversário guardado como 'MM-DD' (ano opcional não é pedido: menos dado pessoal). */
  function birthdayIn(bday, ymd, days = 0) {
    if (!/^\d{2}-\d{2}$/.test(bday || '')) return false;
    const [y, m, d] = ymd.split('-').map(Number);
    for (let i = 0; i <= days; i++) { const t = new Date(Date.UTC(y, m - 1, d + i)); const k = String(t.getUTCMonth() + 1).padStart(2, '0') + '-' + String(t.getUTCDate()).padStart(2, '0'); if (k === bday || (bday === '02-29' && k === '02-28' && !isLeap(t.getUTCFullYear()))) return i; }
    return false;
  }
  const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

  /* ---------- Formatos BR ---------- */
  function normalizePhoneBR(v) {
    let d = String(v || '').replace(/\D/g, '');
    if (d.startsWith('55') && d.length >= 12) d = d.slice(2);
    if (d.startsWith('0')) d = d.slice(1);
    if (d.length !== 10 && d.length !== 11) return null;
    if (d.length === 11 && d[2] !== '9') return null;
    return '+55' + d;
  }
  function formatPhoneBR(e164) {
    const d = String(e164 || '').replace(/\D/g, '').replace(/^55/, '');
    if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
    if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return e164 || '';
  }
  function maskPhoneInput(v) {
    const d = String(v).replace(/\D/g, '').slice(0, 11);
    if (d.length <= 2) return d.length ? `(${d}` : '';
    if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
    if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  }
  const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const fmtBRL = (c) => brl.format((c || 0) / 100).replace(/ /g, ' ');
  function parseBRL(v) {
    let s = String(v).replace(/[^\d,.-]/g, '');
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');      // 1.234,50 / 45,00
    else if (/\.\d{3}$/.test(s) && !/\.\d{1,2}$/.test(s)) s = s.replace(/\./g, ''); // 1.234 (milhar)
    const n = Math.round(parseFloat(s) * 100); return isFinite(n) ? n : null;
  }

  const RESERVED = ['admin', 'api', 'app', 'login', 'entrar', 'b', 'r', 'suporte', 'barberos', 'www', 'novo'];
  function slugify(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  }
  function slugError(slug, taken = []) {
    if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(slug)) return 'Use de 3 a 40 letras minúsculas, números ou hífen.';
    if (RESERVED.includes(slug)) return 'Esse endereço é reservado.';
    if (taken.includes(slug)) return 'Esse link já está em uso.';
    return null;
  }
  function token(bytes = 18) {
    const a = new Uint8Array(bytes);
    (typeof crypto !== 'undefined' && crypto.getRandomValues ? crypto : require('crypto').webcrypto).getRandomValues(a);
    return Array.from(a, (b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[b & 63]).join('');
  }

  return {
    DEFAULT_TZ, STATUSES, STATUS_LABEL, occupies,
    zonedParts, tzOffsetMin, zonedToUtc, ymdOf, hmOf, addDays, weekdayOf, toMin, fromMin, pad,
    overlaps, hasConflict, workWindows, availableSlots, nextAvailable, validateBooking, clientCanChange,
    finance, shopIdsFor, scoped, canWrite, reminderJobs, enqueue,
    OPEN_CAT, isOpenSvc, priceText,
    FOUNDER_LIMIT, FEATURES, PLANS, PLAN_ORDER, planOf, can, minPlanFor, monthlyCents, jobsFor, birthdayIn,
    normalizePhoneBR, formatPhoneBR, maskPhoneInput, fmtBRL, parseBRL, slugify, slugError, token
  };
});
