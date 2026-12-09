/* Supabase simulado em memória para testar remote.js sem rede. Formato das linhas = colunas do banco. */
(function () {
  const C = () => window.Core;
  const uuid = () => crypto.randomUUID();
  const now = () => new Date().toISOString();
  const T = { shops: [], shop_members: [], professionals: [], public_profiles: [], working_hours: [], schedule_exceptions: [], services: [], clients: [],
    appointments: [], payments: [], time_blocks: [], notifications: [], gallery_items: [], notification_jobs: [] };
  const users = []; let session = null; const authCbs = []; window.__mockDB = T; window.__mockLog = [];
  const fire = (ev) => authCbs.forEach((cb) => cb(ev, session));
  const hash = (t) => 'h_' + t;
  function sched(p) {
    const tz = (T.shops.find((s) => s.id === p.shop_id) || {}).timezone || 'America/Sao_Paulo';
    return { tz, stepMin: p.step_min, bufferMin: p.buffer_min, minAdvanceMin: p.min_advance_min,
      hours: [0,1,2,3,4,5,6].map((d) => { const w = T.working_hours.find((h) => h.professional_id === p.id && h.weekday === d); return w ? { enabled: w.enabled, start: w.start_time.slice(0,5), end: w.end_time.slice(0,5), breaks: w.breaks || [] } : { enabled: false, start: '09:00', end: '19:00', breaks: [] }; }),
      exceptions: T.schedule_exceptions.filter((e) => e.professional_id === p.id).map((e) => ({ date: e.date, type: e.kind, start: (e.start_time||'').slice(0,5), end: (e.end_time||'').slice(0,5) })) };
  }
  const views = {
    public_pages: () => T.public_profiles.filter((pp) => pp.published).map((pp) => { const p = T.professionals.find((x) => x.id === pp.professional_id && x.active); if (!p) return null; const s = T.shops.find((x) => x.id === p.shop_id);
      return { slug: pp.slug, bio: pp.bio, avatar_url: pp.avatar_url, banner_url: pp.banner_url, accent_color: pp.accent_color, professional_id: p.id, display_name: p.display_name, specialty: p.specialty, shop_id: p.shop_id,
        shop_name: s.name, city: s.city, address: s.address, whatsapp: s.whatsapp, instagram: s.instagram, timezone: s.timezone, cancel_min_hours: s.cancel_min_hours, reschedule_min_hours: s.reschedule_min_hours,
        allow_client_cancel: s.allow_client_cancel, allow_client_reschedule: s.allow_client_reschedule, welcome: pp.welcome, is_test: s.is_test }; }).filter(Boolean),
    public_services: () => T.services.filter((s) => s.active),
    public_team: () => T.professionals.filter((p) => p.active).map((p) => { const pp = T.public_profiles.find((x) => x.professional_id === p.id) || {}; return { id: p.id, shop_id: p.shop_id, display_name: p.display_name, specialty: p.specialty, avatar_url: pp.avatar_url, sort: p.sort, slug: pp.slug }; }),
    public_hours: () => T.working_hours.map((w) => ({ professional_id: w.professional_id, weekday: w.weekday, enabled: w.enabled, start_time: w.start_time, end_time: w.end_time })),
    public_gallery: () => T.gallery_items
  };
  const DEF = {
    shops: { timezone: 'America/Sao_Paulo', auto_confirm: true, cancel_min_hours: 2, reschedule_min_hours: 2, allow_client_cancel: true, allow_client_reschedule: true, is_test: false },
    professionals: { active: true, sort: 0, step_min: 15, buffer_min: 0, min_advance_min: 60 },
    public_profiles: { accent_color: '#C39A70', published: true },
    services: { active: true, sort: 0, category: 'Cortes' }, clients: { favorite: false, anonymized: false },
    appointments: { status: 'confirmed', source: 'public', notify_opt_in: false }, payments: { voided: false }, notifications: {}, gallery_items: { sort: 0 }, time_blocks: {}, working_hours: { breaks: [] }, schedule_exceptions: {}
  };
  function overlapCheck(a) {
    if (a.status === 'cancelled') return;
    const p = T.professionals.find((x) => x.id === a.professional_id); const busy = +new Date(a.end_at) + (p ? p.buffer_min : 0) * 60000;
    if (T.appointments.some((b) => b.id !== a.id && b.professional_id === a.professional_id && b.status !== 'cancelled' && +new Date(a.start_at) < +new Date(b.busy_until || b.end_at) && +new Date(b.start_at) < busy))
      throw { code: '23P01', message: 'conflicting key value violates exclusion constraint "appointments_no_overlap"' };
    a.busy_until = new Date(busy).toISOString();
  }
  class Q {
    constructor(t) { this.t = t; this.f = []; this.op = 'select'; this.ord = null; this.lim = null; this.one = null; }
    select() { if (this.op === 'select') this.op = 'select'; else this.ret = true; return this; }
    insert(v) { this.op = 'insert'; this.v = v; return this; }
    upsert(v, o) { this.op = 'upsert'; this.v = v; this.oc = (o && o.onConflict || 'id').split(','); return this; }
    update(v) { this.op = 'update'; this.v = v; return this; }
    delete() { this.op = 'delete'; return this; }
    eq(c, v) {
      if (c === 'professionals.shop_id') { this.f.push((r) => { const p = T.professionals.find((x) => x.id === r.professional_id); return p && String(p.shop_id) === String(v); }); return this; }
      this.f.push((r) => String(r[c]) === String(v)); return this; }
    gte(c, v) { this.f.push((r) => String(r[c]) >= String(v)); return this; }
    is(c, v) { this.f.push((r) => r[c] == v); return this; }
    in(c, vs) { this.f.push((r) => vs.includes(r[c])); return this; }
    order(c, o) { this.ord = [c, !(o && o.ascending === false)]; return this; }
    limit(n) { this.lim = n; return this; }
    single() { this.one = 'single'; return this; }
    maybeSingle() { this.one = 'maybe'; return this; }
    rows() { return views[this.t] ? views[this.t]() : T[this.t]; }
    run() {
      window.__mockLog.push(this.op + ' ' + this.t);
      try {
        const match = (r) => this.f.every((fn) => fn(r));
        let out;
        if (this.op === 'select') out = this.rows().filter(match);
        else if (this.op === 'insert' || this.op === 'upsert') {
          const list = (Array.isArray(this.v) ? this.v : [this.v]).map((x) => JSON.parse(JSON.stringify(x))); out = [];
          for (const x of list) {
            if (this.op === 'upsert') { const ex = T[this.t].find((r) => this.oc.every((k) => String(r[k]) === String(x[k]))); if (ex) { Object.assign(ex, x); out.push(ex); continue; } }
            const r = { id: uuid(), created_at: now(), ...DEF[this.t], ...x };
            if (this.t === 'clients' && T.clients.some((c) => c.shop_id === r.shop_id && c.phone && c.phone === r.phone)) throw { code: '23505', message: 'duplicate key clients' };
            if (this.t === 'appointments') overlapCheck(r);
            T[this.t].push(r); out.push(r);
          }
        } else if (this.op === 'update') {
          out = T[this.t].filter(match);
          for (const r of out) { const n = { ...r, ...this.v }; if (this.t === 'appointments') overlapCheck(n); Object.assign(r, n); }
        } else if (this.op === 'delete') { out = T[this.t].filter(match); T[this.t] = T[this.t].filter((r) => !match(r)); }
        if (this.ord) { const [c, asc] = this.ord; out = out.slice().sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (asc ? 1 : -1)); }
        if (this.lim) out = out.slice(0, this.lim);
        if (this.one === 'single') { if (out.length !== 1) return { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned' } }; return { data: out[0], error: null }; }
        if (this.one === 'maybe') return { data: out[0] || null, error: null };
        return { data: JSON.parse(JSON.stringify(out)), error: null };
      } catch (e) { return { data: null, error: e }; }
    }
    then(res, rej) { return new Promise((r) => setTimeout(() => r(this.run()), 5)).then(res, rej); }
  }
  function slotsFor(pid, sid, ymd, ignore) {
    const p = T.professionals.find((x) => x.id === pid && x.active); const s = T.services.find((x) => x.id === sid && x.active);
    if (!p || !s) return [];
    return C().availableSlots({ ymd, durationMin: s.duration_min, schedule: sched(p), appointments: T.appointments, blocks: T.time_blocks, professionalId: pid, now: new Date(), ignoreId: ignore });
  }
  const err = (m) => ({ data: null, error: { message: m } });
  const rpcs = {
    slug_available: ({ p_slug }) => ({ data: !T.public_profiles.some((p) => p.slug === p_slug), error: null }),
    create_shop: (a) => {
      if (!session) return err('not_authenticated');
      if (T.public_profiles.some((p) => p.slug === a.p_slug)) return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "public_profiles_slug_key"' } };
      const shop = { id: uuid(), name: a.p_shop_name, city: a.p_city, whatsapp: a.p_whatsapp, ...DEF.shops }; T.shops.push(shop);
      T.shop_members.push({ shop_id: shop.id, user_id: session.user.id, role: 'owner' });
      const prof = { id: uuid(), shop_id: shop.id, user_id: session.user.id, display_name: a.p_display_name, ...DEF.professionals }; T.professionals.push(prof);
      T.public_profiles.push({ professional_id: prof.id, shop_id: shop.id, slug: a.p_slug, ...DEF.public_profiles });
      for (let d = 0; d < 7; d++) T.working_hours.push({ professional_id: prof.id, weekday: d, enabled: d !== 0, start_time: '09:00:00', end_time: '19:00:00', breaks: [{ start: '12:00', end: '13:00' }] });
      return { data: { shop_id: shop.id, professional_id: prof.id }, error: null };
    },
    get_slots_range: ({ p_professional, p_service, p_from, p_days, p_token }) => {
      if (p_days > 31) return err('invalid_range');
      const ign = p_token ? (T.appointments.find((a) => a.manage_token_hash === hash(p_token)) || {}).id : null; const out = [];
      for (let i = 0; i < p_days; i++) { const d = C().addDays(p_from, i); for (const s of slotsFor(p_professional, p_service, d, ign)) out.push({ day: d, start_at: s.start, end_at: s.end, label: s.label }); }
      return { data: out, error: null };
    },
    book_appointment: (a) => {
      const p = T.professionals.find((x) => x.id === a.p_professional); const s = T.services.find((x) => x.id === a.p_service); const sh = T.shops.find((x) => x.id === p.shop_id);
      if (!/^\+55\d{10,11}$/.test(a.p_phone)) return err('invalid_phone');
      if (!slotsFor(p.id, s.id, C().ymdOf(a.p_start), null).some((x) => x.start === new Date(a.p_start).toISOString())) return err('slot_unavailable');
      let c = T.clients.find((x) => x.shop_id === sh.id && x.phone === a.p_phone); if (!c) { c = { id: uuid(), shop_id: sh.id, name: a.p_name, phone: a.p_phone, ...DEF.clients, created_at: now() }; T.clients.push(c); }
      const tok = 'tok' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
      const ap = { id: uuid(), shop_id: sh.id, professional_id: p.id, service_id: s.id, client_id: c.id, start_at: new Date(a.p_start).toISOString(), end_at: new Date(+new Date(a.p_start) + s.duration_min * 60000).toISOString(), status: sh.auto_confirm ? 'confirmed' : 'pending', price_cents: s.price_cents, source: 'public', manage_token_hash: hash(tok), notify_opt_in: false, created_at: now() };
      overlapCheck(ap); T.appointments.push(ap);
      const n = { id: uuid(), shop_id: sh.id, professional_id: p.id, appointment_id: ap.id, kind: 'new_booking', title: 'Novo agendamento', body: a.p_name.split(' ')[0] + ' marcou ' + s.name + '.', read_at: null, created_at: now() };
      T.notifications.push(n); setTimeout(() => window.__mockRealtime('notifications', 'INSERT', n), 20); setTimeout(() => window.__mockRealtime('appointments', 'INSERT', ap), 20);
      return { data: { appointment_id: ap.id, token: tok, start_at: ap.start_at, end_at: ap.end_at, status: ap.status }, error: null };
    },
    get_booking: ({ p_token }) => {
      const a = T.appointments.find((x) => x.manage_token_hash === hash(p_token)); if (!a) return { data: null, error: null };
      const s = T.services.find((x) => x.id === a.service_id), p = T.professionals.find((x) => x.id === a.professional_id), sh = T.shops.find((x) => x.id === a.shop_id), c = T.clients.find((x) => x.id === a.client_id);
      return { data: { id: a.id, status: a.status, start_at: a.start_at, end_at: a.end_at, price_cents: a.price_cents, service: s.name, duration_min: s.duration_min, professional: p.display_name, professional_id: p.id, service_id: s.id, shop: sh.name, address: sh.address, whatsapp: sh.whatsapp, timezone: sh.timezone, client_first_name: c.name.split(' ')[0],
        policy: { cancel_min_hours: sh.cancel_min_hours, reschedule_min_hours: sh.reschedule_min_hours, allow_cancel: sh.allow_client_cancel, allow_reschedule: sh.allow_client_reschedule } }, error: null };
    },
    cancel_booking: ({ p_token }) => { const a = T.appointments.find((x) => x.manage_token_hash === hash(p_token)); if (!a) return err('not_found'); a.status = 'cancelled'; a.cancelled_by = 'client'; return { data: { ok: true }, error: null }; },
    reschedule_booking: ({ p_token, p_new_start }) => { const a = T.appointments.find((x) => x.manage_token_hash === hash(p_token)); const s = T.services.find((x) => x.id === a.service_id);
      if (!slotsFor(a.professional_id, a.service_id, C().ymdOf(p_new_start), a.id).some((x) => x.start === new Date(p_new_start).toISOString())) return err('slot_unavailable');
      a.start_at = new Date(p_new_start).toISOString(); a.end_at = new Date(+new Date(p_new_start) + s.duration_min * 60000).toISOString(); return { data: { ok: true }, error: null }; },
    delete_my_account: () => { const uid = session.user.id; const sids = T.shop_members.filter((m) => m.user_id === uid).map((m) => m.shop_id); for (const k in T) T[k] = T[k].filter((r) => !sids.includes(r.shop_id) && !sids.includes(r.id)); users.splice(users.findIndex((u) => u.id === uid), 1); return { data: null, error: null }; }
  };
  const chans = [];
  window.__mockRealtime = (table, type, row) => { for (const ch of chans) for (const l of ch.ls) if (l.t === table) l.cb({ eventType: type, new: row, old: row }); };
  const mkSession = (u) => ({ access_token: 'x', user: { id: u.id, email: u.email, user_metadata: u.meta, identities: [{}] } });
  window.supabase = { createClient: () => ({
    from: (t) => new Q(t),
    rpc: (n, a) => ({ then: (res, rej) => new Promise((r) => setTimeout(() => { window.__mockLog.push('rpc ' + n); r(rpcs[n] ? rpcs[n](a || {}) : err('no rpc ' + n)); }, 5)).then(res, rej) }),
    auth: {
      onAuthStateChange: (cb) => { authCbs.push(cb); setTimeout(() => cb('INITIAL_SESSION', session)); return { data: { subscription: { unsubscribe() {} } } }; },
      signUp: async ({ email, password, options }) => { if (users.some((u) => u.email === email)) return { data: { user: { identities: [] }, session: null }, error: null }; const u = { id: uuid(), email, password, meta: options.data }; users.push(u); session = mkSession(u); fire('SIGNED_IN'); return { data: { user: { id: u.id, identities: [{}] }, session }, error: null }; },
      signInWithPassword: async ({ email, password }) => { const u = users.find((x) => x.email === email && x.password === password); if (!u) return { data: {}, error: { message: 'Invalid login credentials' } }; session = mkSession(u); fire('SIGNED_IN'); return { data: { session, user: session.user }, error: null }; },
      signOut: async () => { session = null; fire('SIGNED_OUT'); return { error: null }; },
      updateUser: async ({ password }) => { users.find((u) => u.id === session.user.id).password = password; return { data: {}, error: null }; },
      resetPasswordForEmail: async () => ({ data: {}, error: null })
    },
    storage: { from: () => ({ upload: async (path) => { window.__mockLog.push('upload ' + path); return { data: { path }, error: null }; }, getPublicUrl: (path) => ({ data: { publicUrl: 'img/banner.jpg?u=' + encodeURIComponent(path) } }) }) },
    channel: (name) => { const ch = { name, ls: [], on(_, f, cb) { this.ls.push({ t: f.table, cb }); return this; }, subscribe() { chans.push(this); return this; } }; return ch; },
    removeChannel: (ch) => { const i = chans.indexOf(ch); if (i >= 0) chans.splice(i, 1); }
  }) };
})();
