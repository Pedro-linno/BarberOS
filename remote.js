/* BARBER OS — camada de dados no Supabase (mesma interface do LocalStore).
 * Leituras do painel vêm de um cache da barbearia, atualizado em tempo real pelo Supabase Realtime.
 * Escritas simples são otimistas (aparecem na hora e voltam atrás se o servidor recusar).
 * Reservas, encaixes e reagendamentos esperam o servidor: a trava contra sobreposição é do banco. */
(function () {
  'use strict';
  const C = window.Core, L = window.LocalStore, CFG = window.BARBEROS_CONFIG || {};
  if (!window.BARBEROS_REMOTE || !window.supabase) { if (window.BARBEROS_REMOTE) console.error('supabase-js não carregou: usando modo local'); window.Store = L; return; }

  const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  const listeners = new Set(); let ver = 0;
  const pc = {};
  const pcClear = () => { for (const k in pc) delete pc[k]; };
  const emit = (src) => { ver++; if (src === 'local') pcClear(); listeners.forEach((fn) => { try { fn(src); } catch (e) { console.error(e); } }); };
  const err = (m) => { const e = new Error(m); e.userMessage = m; return e; };
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); }));
  const nowIso = () => new Date().toISOString();
  const iso = (v) => (v ? new Date(v).toISOString() : v);
  const hm = (t) => (t || '').slice(0, 5);
  const appUrl = (hash) => location.origin + location.pathname + hash;

  const MSG = {
    slot_unavailable: 'Esse horário acabou de ser ocupado. Escolha outro.', invalid_phone: 'Telefone inválido. Use DDD + número.',
    invalid_name: 'Informe seu nome.', policy: 'Fora do prazo permitido pelo barbeiro. Fale com ele pelo WhatsApp.',
    locked: 'Esse agendamento não pode mais ser alterado.', not_found: 'Reserva não encontrada.',
    unavailable: 'Serviço ou profissional indisponível.', not_authenticated: 'Sessão expirada. Entre de novo.',
    rate_limited: 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.',
    too_many_bookings: 'Este telefone já tem 3 horários marcados aqui. Cancele um para marcar outro.',
    already_has_shop: 'Sua conta já tem uma barbearia.', invalid_timezone: 'Fuso horário inválido.',
    invalid_endpoint: 'Este navegador não é compatível com as notificações.', too_many_devices: 'Limite de aparelhos para esta reserva atingido.',
    shops_instagram_fmt: 'Instagram inválido: use só o nome do perfil, sem @ e sem link.',
    _avatar_ok: 'Imagem inválida. Envie a foto de novo.', _banner_ok: 'Imagem inválida. Envie a foto de novo.', _photo_ok: 'Imagem inválida. Envie a foto de novo.', gallery_image_ok: 'Imagem inválida. Envie a foto de novo.',
    _len: 'Texto muito longo. Encurte e tente de novo.', _check: 'Algum campo tem um valor inválido. Confira e tente de novo.'
  };
  const HINTED = ['policy', 'rate_limited', 'too_many_bookings'];
  function friendly(e) {
    if (!e) return err('Erro desconhecido.');
    if (e.userMessage) return e;
    const m = e.message || String(e);
    if (e.hint && HINTED.some((k) => m.includes(k))) return err(e.hint);
    for (const k in MSG) if (m.includes(k)) return err(MSG[k]);
    if (e.code === '23P01' || /appointments_no_overlap/.test(m)) return err('Já existe um atendimento nesse horário.');
    if (e.code === '23505' && /slug/.test(m)) return err('Esse link já está em uso.');
    if (e.code === '42501' || /row-level security/.test(m)) return err('Sem permissão para essa ação.');
    if (/Invalid login credentials/i.test(m)) return err('E-mail ou senha incorretos.');
    if (/Email not confirmed/i.test(m)) return err('Confirme seu e-mail antes de entrar. Veja sua caixa de entrada.');
    if (/already registered/i.test(m)) return err('Já existe uma conta com esse e-mail.');
    if (/rate limit/i.test(m)) return err('Muitas tentativas. Espere alguns minutos e tente de novo.');
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return err('Sem conexão com o servidor. Verifique sua internet.');
    if (/JWT expired|refresh token/i.test(m)) return err('Sessão expirada. Entre de novo.');
    return err(m);
  }
  const q = async (p) => { const { data, error } = await p; if (error) throw friendly(error); return data; };
  /* escrita em segundo plano: se falhar, avisa e recarrega o cache do servidor */
  const bg = (p) => Promise.resolve(p).then((r) => { if (r && r.error) throw friendly(r.error); return r; })
    .catch((e) => { window.UI && window.UI.fail(friendly(e)); loadShop(); });

  /* ---------- mapeamento banco <-> app ---------- */
  const M = {
    shop: (r) => ({ id: r.id, name: r.name, city: r.city || '', address: r.address || '', whatsapp: r.whatsapp || '', instagram: r.instagram || '', timezone: r.timezone, test: r.is_test, demo: r.is_test,
      // servidor ainda sem planos: segue como hoje (sem limite de cadeiras e sem recursos que dependem do banco novo)
      plan: 'plan' in r ? r.plan : 'profissional', founder_left: !!r.founder_left, plansOnServer: 'plan' in r,
      policy: { autoConfirm: r.auto_confirm, allowCancel: r.allow_client_cancel, cancelMinHours: r.cancel_min_hours, allowReschedule: r.allow_client_reschedule, rescheduleMinHours: r.reschedule_min_hours } }),
    shopOut: (p) => {
      const o = {}; for (const k of ['name', 'city', 'address', 'instagram']) if (k in p) o[k] = p[k] || null;
      if ('whatsapp' in p) o.whatsapp = p.whatsapp || null;
      if (p.policy) Object.assign(o, { auto_confirm: p.policy.autoConfirm, allow_client_cancel: p.policy.allowCancel, cancel_min_hours: p.policy.cancelMinHours, allow_client_reschedule: p.policy.allowReschedule, reschedule_min_hours: p.policy.rescheduleMinHours });
      return o;
    },
    schedule: (r, hours, exc, tz) => ({ tz, stepMin: r.step_min, bufferMin: r.buffer_min, minAdvanceMin: r.min_advance_min,
      hours: [0, 1, 2, 3, 4, 5, 6].map((d) => { const w = hours.find((h) => h.professional_id === r.id && h.weekday === d);
        return w ? { enabled: w.enabled, start: hm(w.start_time), end: hm(w.end_time), breaks: w.breaks || [] } : { enabled: false, start: '09:00', end: '19:00', breaks: [] }; }),
      exceptions: exc.filter((e) => e.professional_id === r.id).map((e) => ({ date: e.date, type: e.kind, start: hm(e.start_time) || '09:00', end: hm(e.end_time) || '13:00', note: e.note || '' })).sort((a, b) => a.date.localeCompare(b.date)) }),
    prof: (r, hours, exc, tz) => ({ id: r.id, shop_id: r.shop_id, user_id: r.user_id, display_name: r.display_name, specialty: r.specialty || '', active: r.active, sort: r.sort, schedule: M.schedule(r, hours, exc, tz) }),
    profile: (r) => ({ professional_id: r.professional_id, shop_id: r.shop_id, slug: r.slug, bio: r.bio || '', avatar: r.avatar_url || '', banner: r.banner_url || '', accent: r.accent_color, published: r.published, welcome: r.welcome || '' }),
    service: (r) => ({ id: r.id, shop_id: r.shop_id, name: r.name, description: r.description || '', category: r.category, price_cents: r.price_cents, duration_min: r.duration_min, photo: r.photo_url || '', active: r.active !== false, sort: r.sort, created_at: r.created_at }),
    client: (r) => ({ id: r.id, shop_id: r.shop_id, name: r.name, phone: r.phone || '', notes: r.notes || '', favorite: r.favorite, anonymized: r.anonymized, birthday: r.birthday || '', created_at: iso(r.created_at) }),
    wait: (r) => ({ id: r.id, shop_id: r.shop_id, professional_id: r.professional_id, service_id: r.service_id, date: r.date, name: r.name, phone: r.phone, status: r.status, slot_at: iso(r.slot_at), created_at: iso(r.created_at) }),
    appt: (r) => ({ id: r.id, shop_id: r.shop_id, professional_id: r.professional_id, service_id: r.service_id, client_id: r.client_id, start_at: iso(r.start_at), end_at: iso(r.end_at), status: r.status, price_cents: r.price_cents, source: r.source, notify_opt_in: r.notify_opt_in, note: r.client_note || '', cancelled_by: r.cancelled_by, cancelled_at: iso(r.cancelled_at), created_at: iso(r.created_at) }),
    pay: (r) => ({ id: r.id, shop_id: r.shop_id, appointment_id: r.appointment_id, amount_cents: r.amount_cents, method: r.method, paid_at: iso(r.paid_at), voided: r.voided }),
    block: (r) => ({ id: r.id, shop_id: r.shop_id, professional_id: r.professional_id, start_at: iso(r.start_at), end_at: iso(r.end_at), reason: r.reason || '' }),
    note: (r) => ({ id: r.id, shop_id: r.shop_id, professional_id: r.professional_id, appointment_id: r.appointment_id, kind: r.kind, title: r.title, body: r.body, read_at: r.read_at, created_at: iso(r.created_at) }),
    gallery: (r) => ({ id: r.id, shop_id: r.shop_id, image: r.image_url, caption: r.caption, sort: r.sort, created_at: r.created_at })
  };
  const DBT = { services: 'services', clients: 'clients', gallery: 'gallery_items', blocks: 'time_blocks', notifications: 'notifications', appointments: 'appointments', payments: 'payments' };

  /* ---------- upload para o Storage ---------- */
  async function up(val, shopId, kind) {
    if (!val || !String(val).startsWith('data:')) return val;
    const blob = await (await fetch(val)).blob();
    const ext = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg';
    const path = `${shopId}/${kind}/${uid()}.${ext}`;
    const { error } = await sb.storage.from('media').upload(path, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false });
    if (error) throw friendly(error);
    return sb.storage.from('media').getPublicUrl(path).data.publicUrl;
  }

  /* ---------- sessão e cache da barbearia ---------- */
  let session = null, user = null, cache = null, status = 'loading', loadP = null, chan = null;
  const toUser = (s) => s && { id: s.user.id, email: s.user.email, name: (s.user.user_metadata || {}).full_name || String(s.user.email).split('@')[0], pro_name: (s.user.user_metadata || {}).pro_name };

  function loadShop() {
    loadP = (async () => {
      try {
        if (!session) { cache = null; user = null; return; }
        user = toUser(session);
        const mem = await q(sb.from('shop_members').select('shop_id,role').eq('user_id', user.id).limit(1));
        if (!mem.length) { cache = { shop: null }; return; }
        const sid = mem[0].shop_id;
        const since = new Date(Date.now() - 400 * 864e5).toISOString();
        const [shop, pros, hours, exc, profs, svcs, cls, apps, pays, blocks, notes, gal, jobs] = await Promise.all([
          q(sb.from('shops').select('*').eq('id', sid).single()),
          q(sb.from('professionals').select('*').eq('shop_id', sid).order('sort')),
          q(sb.from('working_hours').select('*, professionals!inner(shop_id)').eq('professionals.shop_id', sid)),
          q(sb.from('schedule_exceptions').select('*, professionals!inner(shop_id)').eq('professionals.shop_id', sid)),
          q(sb.from('public_profiles').select('*').eq('shop_id', sid)),
          q(sb.from('services').select('*').eq('shop_id', sid).order('sort')),
          q(sb.from('clients').select('*').eq('shop_id', sid)),
          q(sb.from('appointments').select('*').eq('shop_id', sid).gte('start_at', since).order('start_at').limit(5000)),
          q(sb.from('payments').select('*').eq('shop_id', sid).gte('paid_at', since).limit(5000)),
          q(sb.from('time_blocks').select('*').eq('shop_id', sid)),
          q(sb.from('notifications').select('*').eq('shop_id', sid).order('created_at', { ascending: false }).limit(100)),
          q(sb.from('gallery_items').select('*').eq('shop_id', sid).order('sort')),
          q(sb.from('notification_jobs').select('id,appointment_id,kind,run_at,status').eq('status', 'pending').gte('run_at', nowIso()).order('run_at').limit(50))
        ]);
        // lista de espera: tabela nova; se o servidor ainda não tiver, segue sem ela
        const wl = await sb.from('waitlist').select('*').eq('shop_id', sid).gte('date', C.ymdOf(new Date())).order('created_at').limit(500).then((r) => (r.error ? [] : r.data), () => []);
        const tz = shop.timezone;
        cache = {
          shop: M.shop(shop), role: mem[0].role, sid,
          pros: pros.map((p) => M.prof(p, hours, exc, tz)), profiles: profs.map(M.profile), services: svcs.map(M.service), clients: cls.map(M.client),
          appointments: apps.map(M.appt), payments: pays.map(M.pay), blocks: blocks.map(M.block), notifications: notes.map(M.note), gallery: gal.map(M.gallery),
          jobs: jobs.map((j) => ({ ...j, run_at: iso(j.run_at), shop_id: sid })), waitlist: wl.map(M.wait)
        };
        subscribeShop(sid);
      } catch (e) { console.error(e); window.UI && window.UI.fail(friendly(e)); if (!cache) cache = { shop: null, failed: true }; }
      finally { status = 'ready'; emit('auth'); }
    })();
    return loadP;
  }
  function subscribeShop(sid) {
    if (chan) sb.removeChannel(chan);
    chan = sb.channel('shop-' + sid);
    for (const [tbl, key, map] of [['appointments', 'appointments', M.appt], ['notifications', 'notifications', M.note], ['clients', 'clients', M.client], ['payments', 'payments', M.pay], ['time_blocks', 'blocks', M.block]]) {
      chan.on('postgres_changes', { event: '*', schema: 'public', table: tbl, filter: `shop_id=eq.${sid}` }, (p) => {
        if (!cache || !cache[key]) return;
        const arr = cache[key];
        if (p.eventType === 'DELETE') { const i = arr.findIndex((x) => x.id === p.old.id); if (i >= 0) arr.splice(i, 1); }
        else { const r = map(p.new); const i = arr.findIndex((x) => x.id === r.id); if (i >= 0) arr[i] = { ...arr[i], ...r }; else arr.push(r); }
        emit('remote');
      });
    }
    chan.subscribe();
  }
  sb.auth.onAuthStateChange((event, s) => {
    if (event === 'PASSWORD_RECOVERY') { session = s; setTimeout(() => { location.hash = '#nova-senha'; }); return; }
    if (event === 'SIGNED_OUT') { session = null; user = null; cache = null; if (chan) { sb.removeChannel(chan); chan = null; } status = 'ready'; emit('auth'); return; }
    const changed = (s && s.user.id) !== (session && session.user.id);
    session = s;
    if (event === 'INITIAL_SESSION' || changed) setTimeout(loadShop);
  });
  const ready = new Promise((res) => { const t = setInterval(() => { if (status === 'ready') { clearInterval(t); res(); } }, 50); });

  /* ---------- página pública e horários (anônimo) ---------- */
  const sc = {}, watched = {};
  const PAGE_TTL = 30000;
  async function fetchPage(slug) {
    pc[slug] = { ...(pc[slug] || {}), loading: true };
    try {
      const pg = await q(sb.from('public_pages').select('*').eq('slug', slug).maybeSingle());
      if (!pg) { pc[slug] = { value: null, at: Date.now() }; return; }
      const [svcs, team, gal] = await Promise.all([
        q(sb.from('public_services').select('*').eq('shop_id', pg.shop_id).order('sort')),
        q(sb.from('public_team').select('*').eq('shop_id', pg.shop_id).order('sort')),
        q(sb.from('public_gallery').select('*').eq('shop_id', pg.shop_id).order('sort'))
      ]);
      const hours = await q(sb.from('public_hours').select('*').in('professional_id', team.map((t) => t.id)));
      const tz = pg.timezone;
      const mk = (t) => ({ id: t.id, shop_id: t.shop_id, display_name: t.display_name, specialty: t.specialty || '', active: true, sort: t.sort,
        schedule: M.schedule({ id: t.id, step_min: 15, buffer_min: 0, min_advance_min: 0 }, hours, [], tz), profile: { avatar: t.avatar_url || '', slug: t.slug } });
      const teamM = team.map(mk);
      pc[slug] = { at: Date.now(), value: {
        profile: { slug: pg.slug, bio: pg.bio || '', avatar: pg.avatar_url || '', banner: pg.banner_url || '', accent: pg.accent_color, welcome: pg.welcome || '', published: true },
        prof: teamM.find((t) => t.id === pg.professional_id) || mk({ id: pg.professional_id, shop_id: pg.shop_id, display_name: pg.display_name, specialty: pg.specialty, sort: 0 }),
        shop: { id: pg.shop_id, name: pg.shop_name, city: pg.city || '', address: pg.address || '', whatsapp: pg.whatsapp || '', instagram: pg.instagram || '', timezone: tz, test: pg.is_test, demo: pg.is_test, plan: 'plan' in pg ? pg.plan : 'profissional',
          policy: { allowCancel: pg.allow_client_cancel, cancelMinHours: pg.cancel_min_hours, allowReschedule: pg.allow_client_reschedule, rescheduleMinHours: pg.reschedule_min_hours } },
        services: svcs.map(M.service), team: teamM, gallery: gal.map(M.gallery)
      } };
    } catch (e) { console.error(e); pc[slug] = { value: null, error: true, at: Date.now() }; window.UI && window.UI.fail(friendly(e)); }
    finally { emit('page'); }
  }
  const skey = (pid, sid, token) => `${pid}|${sid}|${token || ''}`;
  async function fetchSlots(pid, sid, token) {
    const k = skey(pid, sid, token), from = C.ymdOf(new Date());
    sc[k] = { ...(sc[k] || { map: {} }), loading: true, stale: false };
    try {
      const rows = await q(sb.rpc('get_slots_range', { p_professional: pid, p_service: sid, p_from: from, p_days: 21, p_token: token || null }));
      const map = {}; for (const r of rows) (map[r.day] = map[r.day] || []).push({ start: iso(r.start_at), end: iso(r.end_at), label: r.label });
      sc[k] = { map, from, loading: false, at: Date.now() };
    } catch (e) { console.error(e); sc[k] = { map: (sc[k] || {}).map || {}, from, loading: false, failedAt: Date.now() }; }
    emit('slots'); watchAvail(pid);
  }
  function watchAvail(pid) {
    if (watched[pid]) return;
    watched[pid] = sb.channel('avail-' + pid).on('postgres_changes', { event: '*', schema: 'public', table: 'availability_versions', filter: `professional_id=eq.${pid}` }, () => {
      for (const k of Object.keys(sc)) if (k.startsWith(pid + '|')) { sc[k].stale = true; const [, s, t] = k.split('|'); fetchSlots(pid, s, t); }
    }).subscribe();
  }
  const memberOf = (pid) => cache && cache.pros && cache.pros.some((p) => p.id === pid);

  const slugCache = {};
  let vapidKey = null, founderSpots = null;
  const loadFounder = () => sb.rpc('founder_spots_left').then(({ data, error }) => { if (!error && typeof data === 'number') { founderSpots = data; emit('plans'); } }, () => {});
  loadFounder();
  const loadVapid = () => sb.rpc('get_vapid_public_key').then(({ data }) => { if (data && data !== vapidKey) { vapidKey = data; emit('push'); } else if (!data) setTimeout(loadVapid, 30000); }, () => setTimeout(loadVapid, 30000));
  loadVapid();
  const Store = {
    mode: 'remote', persistent: true, client: sb,
    get loading() { return status === 'loading'; },
    ready, version: () => ver,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    snapshot: () => ({ notifications: (cache && cache.notifications) || [], profiles: (cache && cache.profiles) || [], appointments: (cache && cache.appointments) || [], blocks: (cache && cache.blocks) || [] }),
    defaultSchedule: L.defaultSchedule, defaultPolicy: L.defaultPolicy,
    testAccount: { email: 'pedrolino', password: '12345' },
    prefs: L.prefs, setPrefs: (p) => { L.setPrefs(p); emit('prefs'); },
    compressImage: L.compressImage,
    usageBytes: () => 0,
    /* ---------- Push ---------- */
    pushKey: () => vapidKey,
    async savePushSub(s) {
      if (!user) throw err('Sessão expirada. Entre de novo.');
      await q(sb.rpc('save_my_push', { p_endpoint: s.endpoint, p_p256dh: s.p256dh, p_auth: s.auth, p_user_agent: navigator.userAgent.slice(0, 200) }));
    },
    async removePushSub(endpoint) { if (user) await q(sb.from('push_subscriptions').delete().eq('endpoint', endpoint).eq('user_id', user.id)); },
    async subscribeClientPush(token, s) { await q(sb.rpc('subscribe_client_push', { p_token: token, p_endpoint: s.endpoint, p_p256dh: s.p256dh, p_auth: s.auth })); },
    async requestTestPush() { await q(sb.rpc('request_test_push')); },
    async enterDemo() { try { sessionStorage.setItem('barberos:mode', 'demo'); } catch (e) {} location.hash = '#demo'; location.reload(); return new Promise(() => {}); },

    /* ---------- Auth ---------- */
    me: () => user,
    async signUp({ name, email, password, proName }) {
      email = String(email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw err('E-mail inválido.');
      if (String(password).length < 8) throw err('A senha precisa de pelo menos 8 caracteres.');
      if (!name || name.trim().length < 2) throw err('Informe seu nome.');
      const data = await q(sb.auth.signUp({ email, password, options: { data: { full_name: name.trim(), pro_name: (proName || name).trim() }, emailRedirectTo: appUrl('#onboarding') } }));
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) throw err('Já existe uma conta com esse e-mail.');
      if (!data.session) return { needsConfirm: true };
      session = data.session; await loadShop(); return { user };
    },
    async signIn({ email, password }) {
      let id = String(email || '').trim().toLowerCase();
      if (id && !id.includes('@')) id = `${id}@teste.barberos.app`; // usuário curto (conta de teste)
      const data = await q(sb.auth.signInWithPassword({ email: id, password }));
      session = data.session; await loadShop(); return user;
    },
    signOut() { sb.auth.signOut(); session = null; user = null; cache = null; emit('auth'); },
    async resetPassword(email) { await q(sb.auth.resetPasswordForEmail(String(email).trim().toLowerCase(), { redirectTo: appUrl('#nova-senha') })); return true; },
    async setNewPassword(pw) { if (String(pw).length < 8) throw err('A nova senha precisa de 8+ caracteres.'); await q(sb.auth.updateUser({ password: pw })); },
    async changePassword(current, next) {
      if (String(next).length < 8) throw err('A nova senha precisa de 8+ caracteres.');
      await q(sb.auth.signInWithPassword({ email: user.email, password: current })).catch(() => { throw err('Senha atual incorreta.'); });
      await q(sb.auth.updateUser({ password: next }));
    },
    async deleteAccount() { await q(sb.rpc('delete_my_account')); await sb.auth.signOut(); session = null; user = null; cache = null; emit('auth'); },

    /* ---------- Contexto ---------- */
    context() {
      if (!user) return null;
      if (!cache || !cache.shop) return { user, shop: null };
      const mine = cache.pros.find((p) => p.user_id === user.id) || cache.pros[0];
      return { user, role: cache.role, shop: cache.shop, pros: cache.pros, mine, profile: cache.profiles.find((p) => p.professional_id === mine.id) || { slug: '', accent: '#F9A21B' } };
    },
    rows(table) { return (cache && cache[table]) || []; },

    /* ---------- Planos (cobrança ainda não ativa) ---------- */
    founderLeft() { return founderSpots; },
    planAvailable(plan) { return !!C.PLANS[plan] && (plan !== 'fundador' || founderSpots === null || founderSpots > 0); },
    async setPlan(shopId, plan) { await q(sb.rpc('set_plan', { p_shop: shopId, p_plan: plan })); await loadShop(); await loadP; loadFounder(); },
    async joinWaitlist({ professional_id, service_id, date, name, phone }) {
      const ph = C.normalizePhoneBR(phone); if (!ph) throw err('Telefone inválido. Use DDD + número.');
      return q(sb.rpc('join_waitlist', { p_professional: professional_id, p_service: service_id || null, p_date: date, p_name: String(name || '').trim(), p_phone: ph }));
    },
    setWaitlist(id, status) {
      const r = (cache && cache.waitlist || []).find((x) => x.id === id); if (!r) return;
      r.status = status; emit('local'); bg(sb.from('waitlist').update({ status }).eq('id', id));
    },
    slugTaken(slug, exceptProf) {
      if (cache && cache.profiles && cache.profiles.some((p) => p.slug === slug && p.professional_id !== exceptProf)) return true;
      if (cache && cache.profiles && cache.profiles.some((p) => p.slug === slug && p.professional_id === exceptProf)) return false;
      if (!C.slugError(slug) && !(slug in slugCache)) {
        slugCache[slug] = false;
        sb.rpc('slug_available', { p_slug: slug }).then(({ data }) => { slugCache[slug] = data === false; emit('slug'); });
      }
      return !!slugCache[slug];
    },

    async createShop(input) {
      if (!session) throw err('Sessão expirada. Entre de novo.');
      const e = C.slugError(input.slug); if (e) throw err(e);
      const r = await q(sb.rpc('create_shop', { p_shop_name: input.shopName.trim(), p_display_name: input.displayName.trim(), p_slug: input.slug, p_city: input.city || null, p_whatsapp: input.whatsapp || null }));
      const sid = r.shop_id, pid = r.professional_id;
      const [avatar, banner] = await Promise.all([up(input.avatar, sid, 'avatar'), up(input.banner, sid, 'banner')]);
      await Promise.all([
        q(sb.from('shops').update({ address: input.address || null, instagram: input.instagram || null }).eq('id', sid)),
        q(sb.from('professionals').update({ specialty: input.specialty || null }).eq('id', pid)),
        q(sb.from('public_profiles').update({ bio: input.bio || null, avatar_url: avatar || null, banner_url: banner || null }).eq('professional_id', pid)),
        q(sb.from('notifications').insert({ shop_id: sid, kind: 'system', title: 'Bem-vindo ao AgendCort', body: 'Cadastre seus serviços e compartilhe seu link para receber reservas.' }))
      ]);
      if (input.plan) await sb.rpc('set_plan', { p_shop: sid, p_plan: input.plan }).then(() => {}, () => {}); // plano escolhido na vitrine
      await loadShop();
      return { shop: cache.shop };
    },
    updateShop(shopId, patch) {
      Object.assign(cache.shop, patch); emit('local');
      bg(sb.from('shops').update(M.shopOut(patch)).eq('id', shopId));
    },
    updateProfessional(id, patch) {
      const p = cache.pros.find((x) => x.id === id); Object.assign(p, patch); emit('local');
      const base = {}; for (const k of ['display_name', 'specialty', 'active', 'sort']) if (k in patch) base[k] = patch[k];
      const jobs = [];
      if (patch.schedule) {
        const s = patch.schedule;
        Object.assign(base, { step_min: s.stepMin, buffer_min: s.bufferMin, min_advance_min: s.minAdvanceMin });
        jobs.push(sb.from('working_hours').upsert(s.hours.map((d, i) => ({ professional_id: id, weekday: i, enabled: d.enabled, start_time: d.start, end_time: d.end, breaks: d.breaks || [] })), { onConflict: 'professional_id,weekday' }));
        jobs.push(sb.from('schedule_exceptions').delete().eq('professional_id', id).then((r) => (r.error || !s.exceptions.length) ? r
          : sb.from('schedule_exceptions').insert(s.exceptions.map((e) => ({ professional_id: id, date: e.date, kind: e.type, start_time: e.type === 'custom' ? e.start : null, end_time: e.type === 'custom' ? e.end : null, note: e.note || null })))));
      }
      if (Object.keys(base).length) jobs.unshift(sb.from('professionals').update(base).eq('id', id));
      jobs.forEach(bg);
    },
    updateProfile(profId, patch) {
      const p = cache.profiles.find((x) => x.professional_id === profId);
      if (patch.slug && patch.slug !== p.slug) { const e = C.slugError(patch.slug, Store.slugTaken(patch.slug, profId) ? [patch.slug] : []); if (e) throw err(e); }
      Object.assign(p, patch); emit('local');
      bg((async () => {
        const avatar = await up(patch.avatar, p.shop_id, 'avatar'), banner = await up(patch.banner, p.shop_id, 'banner');
        if (avatar !== patch.avatar || banner !== patch.banner) { p.avatar = avatar; p.banner = banner; emit('local'); }
        const o = {}; const map = { bio: 'bio', accent: 'accent_color', slug: 'slug', welcome: 'welcome', published: 'published' };
        for (const k in map) if (k in patch) o[map[k]] = patch[k] === '' ? null : patch[k];
        if ('avatar' in patch) o.avatar_url = avatar || null; if ('banner' in patch) o.banner_url = banner || null;
        if (o.accent_color === null) delete o.accent_color;
        return sb.from('public_profiles').update(o).eq('professional_id', profId);
      })());
    },
    addProfessional(shopId, { name, specialty, slug }) {
      const e = C.slugError(slug, Store.slugTaken(slug) ? [slug] : []); if (e) throw err(e);
      const owner = cache.pros[0]; const id = uid();
      const prof = { id, shop_id: shopId, user_id: null, display_name: name.trim(), specialty: specialty || '', active: true, sort: cache.pros.length, schedule: JSON.parse(JSON.stringify(owner.schedule)) };
      cache.pros.push(prof); cache.profiles.push({ professional_id: id, shop_id: shopId, slug, bio: '', avatar: '', banner: '', accent: '#F9A21B', published: true, welcome: '' }); emit('local');
      bg((async () => {
        await q(sb.from('professionals').insert({ id, shop_id: shopId, display_name: prof.display_name, specialty: prof.specialty || null, sort: prof.sort, step_min: owner.schedule.stepMin, buffer_min: owner.schedule.bufferMin, min_advance_min: owner.schedule.minAdvanceMin }));
        await q(sb.from('public_profiles').insert({ professional_id: id, shop_id: shopId, slug }));
        return sb.from('working_hours').insert(prof.schedule.hours.map((d, i) => ({ professional_id: id, weekday: i, enabled: d.enabled, start_time: d.start, end_time: d.end, breaks: d.breaks || [] })));
      })());
      return prof;
    },

    /* ---------- CRUD genérico ---------- */
    insert(table, row) {
      const r = { id: uid(), created_at: nowIso(), ...row }; cache[table].push(r); emit('local');
      bg((async () => sb.from(DBT[table]).insert(await outRow(table, r)))());
      return r;
    },
    update(table, id, patch) {
      const r = cache[table].find((x) => x.id === id); if (!r) throw err('Registro não encontrado.');
      Object.assign(r, patch); emit('local');
      bg((async () => sb.from(DBT[table]).update(await outPatch(table, r, patch)).eq('id', id))());
      return r;
    },
    remove(table, id) {
      cache[table] = cache[table].filter((x) => x.id !== id); emit('local');
      bg(sb.from(DBT[table]).delete().eq('id', id));
    },
    reorderServices(shopId, ids) {
      ids.forEach((id, i) => { const s = cache.services.find((x) => x.id === id); if (s) s.sort = i; }); emit('local');
      bg(Promise.all(ids.map((id, i) => sb.from('services').update({ sort: i }).eq('id', id))).then((rs) => rs.find((r) => r.error) || {}));
    },

    /* ---------- Disponibilidade ---------- */
    slots(pid, sid, ymd, opt = {}) {
      if (memberOf(pid)) { // painel: calcula com o cache completo da barbearia
        const prof = cache.pros.find((p) => p.id === pid), svc = cache.services.find((s) => s.id === sid);
        if (!prof || !svc) return [];
        return C.availableSlots({ ymd, durationMin: svc.duration_min, schedule: prof.schedule, appointments: cache.appointments, blocks: cache.blocks, professionalId: pid, now: new Date(), ignoreId: opt.ignoreId || null });
      }
      const k = skey(pid, sid, opt.token), e = sc[k], today = C.ymdOf(new Date());
      if (!e || (!e.loading && (e.stale || e.from !== today) && !(e.failedAt && Date.now() - e.failedAt < 10000))) fetchSlots(pid, sid, opt.token);
      return (e && e.map[ymd]) || [];
    },
    slotsLoading(pid, sid, opt = {}) { if (memberOf(pid)) return false; const e = sc[skey(pid, sid, opt.token)]; return !e || (e.loading && !e.at); },
    nextFree(pid, sid, fromYmd) {
      for (let i = 0; i < 21; i++) { const d = C.addDays(fromYmd, i); const s = Store.slots(pid, sid, d); if (s.length) return { ymd: d, slot: s[0] }; }
      return null;
    },
    publicPage(slug) {
      const e = pc[slug];
      if (!e || (!e.loading && Date.now() - (e.at || 0) > PAGE_TTL)) fetchPage(slug);
      return e && 'value' in e ? e.value : undefined;
    },

    /* ---------- Reserva pública ---------- */
    async book({ professional_id, service_id, start_at, name, phone, notify, note }) {
      const phoneE = C.normalizePhoneBR(phone);
      if (!name || name.trim().length < 2) throw err('Informe seu nome.');
      if (!phoneE) throw err('Telefone inválido. Use DDD + número.');
      const args = { p_professional: professional_id, p_service: service_id, p_start: start_at, p_name: name.trim(), p_phone: phoneE, p_notify: !!notify };
      const n = String(note || '').trim().slice(0, 200);
      let r;
      if (n) { // servidor sem o campo de observação ainda: reserva mesmo assim, sem ela
        const res = await sb.rpc('book_appointment', { ...args, p_note: n });
        if (res.error && /p_note|function|PGRST202/i.test(res.error.message + ' ' + (res.error.code || ''))) r = await q(sb.rpc('book_appointment', args));
        else { if (res.error) throw friendly(res.error); r = res.data; }
      } else r = await q(sb.rpc('book_appointment', args));
      let price = 0; for (const k in pc) { const s = pc[k].value && pc[k].value.services.find((x) => x.id === service_id); if (s) price = s.price_cents; }
      for (const k of Object.keys(sc)) if (k.startsWith(professional_id + '|')) { sc[k].stale = true; }
      return { appointment: { id: r.appointment_id, start_at: iso(r.start_at), end_at: iso(r.end_at), status: r.status, price_cents: price }, token: r.token, code: String(r.appointment_id).slice(0, 6).toUpperCase() };
    },
    async findBooking(token) {
      token = String(token || '').trim(); if (!token) return null;
      const b = await q(sb.rpc('get_booking', { p_token: token }));
      if (!b) return null;
      const [pg, hours] = await Promise.all([
        q(sb.from('public_pages').select('slug,accent_color').eq('professional_id', b.professional_id).maybeSingle()),
        q(sb.from('public_hours').select('*').eq('professional_id', b.professional_id))
      ]);
      const sched = M.schedule({ id: b.professional_id, step_min: 15, buffer_min: 0, min_advance_min: 0 }, hours.length ? hours : [0, 1, 2, 3, 4, 5, 6].map((d) => ({ professional_id: b.professional_id, weekday: d, enabled: true, start_time: '00:00', end_time: '23:59' })), [], b.timezone);
      return { id: b.id, code: String(b.id).slice(0, 6).toUpperCase(), status: b.status, start_at: iso(b.start_at), end_at: iso(b.end_at), price_cents: b.price_cents,
        service: { id: b.service_id, name: b.service, duration_min: b.duration_min }, professional: { id: b.professional_id, display_name: b.professional, schedule: sched },
        profile: pg ? { slug: pg.slug, accent: pg.accent_color } : null, shop: { name: b.shop, address: b.address || '', whatsapp: b.whatsapp || '', timezone: b.timezone },
        client_first_name: b.client_first_name,
        policy: { allowCancel: b.policy.allow_cancel, cancelMinHours: b.policy.cancel_min_hours, allowReschedule: b.policy.allow_reschedule, rescheduleMinHours: b.policy.reschedule_min_hours } };
    },
    async cancelBooking(token) { await q(sb.rpc('cancel_booking', { p_token: token })); return Store.findBooking(token); },
    async rescheduleBooking(token, start_at) {
      await q(sb.rpc('reschedule_booking', { p_token: token, p_new_start: start_at }));
      for (const k of Object.keys(sc)) sc[k].stale = true;
      return Store.findBooking(token);
    },

    /* ---------- Agenda do barbeiro ---------- */
    async createManual({ shop_id, professional_id, service_id, start_at, client_id, name, phone, allowOutside }) {
      const svc = cache.services.find((s) => s.id === service_id); if (!svc) throw err('Escolha um serviço.');
      const prof = cache.pros.find((p) => p.id === professional_id);
      const start = new Date(start_at).toISOString(), end_at = new Date(+new Date(start_at) + svc.duration_min * 60000).toISOString();
      if (C.hasConflict(cache.appointments, professional_id, start, end_at, prof.schedule.bufferMin || 0)) throw err('Já existe um atendimento nesse horário.');
      if (!allowOutside && !C.availableSlots({ ymd: C.ymdOf(start, prof.schedule.tz), durationMin: svc.duration_min, schedule: { ...prof.schedule, minAdvanceMin: 0 }, appointments: cache.appointments, blocks: cache.blocks, professionalId: prof.id, now: new Date(0) }).some((s) => s.start === start))
        throw err('Fora do expediente ou bloqueado. Marque "encaixe" para forçar.');
      let client = client_id ? cache.clients.find((c) => c.id === client_id) : null;
      if (!client) {
        const ph = C.normalizePhoneBR(phone); if (!ph) throw err('Telefone inválido.');
        if (!name || name.trim().length < 2) throw err('Informe o nome do cliente.');
        client = cache.clients.find((c) => c.phone === ph);
        if (!client) {
          const row = await q(sb.from('clients').upsert({ shop_id, name: name.trim(), phone: ph }, { onConflict: 'shop_id,phone' }).select().single());
          client = M.client(row); if (!cache.clients.some((c) => c.id === client.id)) cache.clients.push(client);
        }
      }
      const row = await q(sb.from('appointments').insert({ shop_id, professional_id, service_id, client_id: client.id, start_at: start, end_at, busy_until: end_at, status: 'confirmed', price_cents: svc.price_cents, source: 'manual' }).select('id,shop_id,professional_id,service_id,client_id,start_at,end_at,status,price_cents,source,notify_opt_in,cancelled_by,cancelled_at,created_at').single());
      const a = M.appt(row); if (!cache.appointments.some((x) => x.id === a.id)) cache.appointments.push(a); emit('local');
      return a;
    },
    setStatus(id, status) {
      const a = cache.appointments.find((x) => x.id === id); a.status = status;
      const o = { status }; if (status === 'cancelled') { o.cancelled_by = a.cancelled_by = 'shop'; a.cancelled_at = nowIso(); }
      emit('local'); bg(sb.from('appointments').update(o).eq('id', id));
    },
    async rescheduleShop(id, start_at) {
      const a = cache.appointments.find((x) => x.id === id); const svc = cache.services.find((s) => s.id === a.service_id); const prof = cache.pros.find((p) => p.id === a.professional_id);
      const start = new Date(start_at).toISOString(), end_at = new Date(+new Date(start_at) + svc.duration_min * 60000).toISOString();
      if (C.hasConflict(cache.appointments, a.professional_id, start, end_at, prof.schedule.bufferMin || 0, a.id)) throw err('Conflito com outro atendimento.');
      const status = a.status === 'no_show' ? 'confirmed' : a.status;
      await q(sb.from('appointments').update({ start_at: start, end_at, status }).eq('id', id));
      Object.assign(a, { start_at: start, end_at, status }); emit('local');
    },
    addPayment(apptId, { amount_cents, method }) {
      if (!(amount_cents > 0)) throw err('Valor inválido.');
      if (!['pix', 'dinheiro', 'cartao'].includes(method)) throw err('Escolha a forma de pagamento.');
      const a = cache.appointments.find((x) => x.id === apptId);
      const p = { id: uid(), shop_id: a.shop_id, appointment_id: a.id, amount_cents, method, paid_at: nowIso(), voided: false };
      cache.payments.push(p); a.status = 'completed'; emit('local');
      bg((async () => { await q(sb.from('payments').insert({ ...p, created_by: user.id })); return sb.from('appointments').update({ status: 'completed' }).eq('id', a.id); })());
    },
    voidPayment(id) { return Store.update('payments', id, { voided: true }); },
    addBlock(row) { return Store.insert('blocks', row); },
    markRead(shopId, id) {
      const now = nowIso(); for (const n of cache.notifications) if ((!id || n.id === id) && !n.read_at) n.read_at = now; emit('local');
      let qq = sb.from('notifications').update({ read_at: now }).eq('shop_id', shopId).is('read_at', null); if (id) qq = qq.eq('id', id);
      bg(qq);
    },
    anonymizeClient(id) { return Store.update('clients', id, { name: 'Cliente removido', phone: '', notes: '', favorite: false, anonymized: true }); },

    exportJSON() {
      if (!cache || !cache.shop) return '{}';
      const out = { exported_at: nowIso(), shop: cache.shop, professionals: cache.pros, profiles: cache.profiles };
      for (const t of ['services', 'clients', 'appointments', 'payments', 'blocks', 'gallery']) out[t] = cache[t];
      return JSON.stringify(out, null, 2);
    }
  };

  async function outRow(table, r) {
    if (table === 'services') { const photo = await up(r.photo, r.shop_id, 'services'); if (photo !== r.photo) { r.photo = photo; emit('local'); }
      return { id: r.id, shop_id: r.shop_id, name: r.name, description: r.description || null, category: r.category, price_cents: r.price_cents, duration_min: r.duration_min, photo_url: photo || null, active: r.active, sort: r.sort }; }
    if (table === 'gallery') { const image = await up(r.image, r.shop_id, 'gallery'); if (image !== r.image) { r.image = image; emit('local'); }
      return { id: r.id, shop_id: r.shop_id, image_url: image, caption: r.caption || null, sort: r.sort || 0 }; }
    if (table === 'blocks') return { id: r.id, shop_id: r.shop_id, professional_id: r.professional_id || null, start_at: r.start_at, end_at: r.end_at, reason: r.reason || null };
    if (table === 'clients') return { id: r.id, shop_id: r.shop_id, name: r.name, phone: r.phone || null, notes: r.notes || null, favorite: !!r.favorite, ...(r.birthday ? { birthday: r.birthday } : {}) };
    const { created_at, ...rest } = r; return rest;
  }
  async function outPatch(table, r, patch) {
    const o = {};
    if (table === 'services') {
      for (const k of ['name', 'category', 'price_cents', 'duration_min', 'active', 'sort']) if (k in patch) o[k] = patch[k];
      if ('description' in patch) o.description = patch.description || null;
      if ('photo' in patch) { const photo = await up(patch.photo, r.shop_id, 'services'); if (photo !== patch.photo) { r.photo = photo; emit('local'); } o.photo_url = photo || null; }
      return o;
    }
    if (table === 'clients') {
      for (const k of ['name', 'favorite', 'anonymized']) if (k in patch) o[k] = patch[k];
      if ('phone' in patch) o.phone = patch.phone || null; if ('notes' in patch) o.notes = patch.notes || null;
      if ('birthday' in patch) o.birthday = patch.birthday || null;
      return o;
    }
    if (table === 'gallery') {
      if ('sort' in patch) o.sort = patch.sort; if ('caption' in patch) o.caption = patch.caption;
      if ('image' in patch) { const image = await up(patch.image, r.shop_id, 'gallery'); if (image !== patch.image) { r.image = image; emit('local'); } o.image_url = image; }
      return o;
    }
    return { ...patch };
  }

  window.RemoteStore = Store;
  window.Store = Store;
})();
