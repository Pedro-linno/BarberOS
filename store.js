/* BARBER OS — camada de dados.
 * Hoje: LocalAdapter (localStorage deste navegador + BroadcastChannel para "tempo real" entre abas).
 * Amanhã: SupabaseAdapter com a MESMA interface (cada método tem a chamada equivalente comentada).
 * A UI só fala com `Store`, nunca com o armazenamento direto. */
(function () {
  'use strict';
  const C = window.Core;
  const KEY = 'barberos:v1', SESSION = 'barberos:session', PREFS = 'barberos:prefs';

  /* ---------- armazenamento seguro ---------- */
  let canLS = false, mem = {};
  try { localStorage.setItem('__t', '1'); localStorage.removeItem('__t'); canLS = true; } catch (e) { canLS = false; }
  const raw = {
    get: (k) => { try { return canLS ? localStorage.getItem(k) : (mem[k] ?? null); } catch (e) { return mem[k] ?? null; } },
    set: (k, v) => { if (!canLS) { mem[k] = v; return; } localStorage.setItem(k, v); },
    del: (k) => { try { canLS ? localStorage.removeItem(k) : delete mem[k]; } catch (e) {} }
  };
  const TABLES = ['users', 'shops', 'members', 'professionals', 'profiles', 'gallery', 'services', 'blocks', 'clients', 'appointments', 'payments', 'notifications', 'jobs', 'waitlist'];
  const empty = () => { const d = { v: 1 }; for (const t of TABLES) d[t] = []; return d; };
  function load() {
    try { const s = raw.get(KEY); if (!s) return empty(); const d = JSON.parse(s); for (const t of TABLES) d[t] = d[t] || [];
      if (!d.brand2) { d.brand2 = 1; (d.profiles || []).forEach((p) => { if (!p.accent || p.accent.toUpperCase() === '#C39A70') p.accent = '#F9A21B'; }); } // nova marca AgendCort
      return d; }
    catch (e) { return empty(); }
  }
  let db = load();
  const listeners = new Set();
  let bc = null; try { bc = new BroadcastChannel('barberos'); } catch (e) {}
  const emit = (src) => listeners.forEach((fn) => { try { fn(src); } catch (e) { console.error(e); } });
  if (bc) bc.onmessage = () => { db = load(); emit('remote'); };
  window.addEventListener('storage', (e) => { if (e.key === KEY) { db = load(); emit('remote'); } });

  function commit() {
    try { raw.set(KEY, JSON.stringify(db)); }
    catch (e) {
      db = load();
      throw new Error('O armazenamento deste navegador está cheio. Remova fotos antigas ou conecte o Supabase.');
    }
    try { bc && bc.postMessage({ t: 'change' }); } catch (e) {}
    emit('local');
  }
  /* exclusão mútua entre abas para operações críticas (reserva) */
  const plain = (fn) => Promise.resolve().then(() => { db = load(); return fn(); });
  const withLock = (fn) => {
    if (!(navigator.locks && navigator.locks.request)) return plain(fn);
    let ran = false;
    return navigator.locks.request('barberos-db', async () => { ran = true; db = load(); return fn(); })
      .catch((e) => { if (ran) throw e; return plain(fn); }); // origem sem suporte a locks: segue sem trava entre abas
  };

  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
  const nowIso = () => new Date().toISOString();
  const err = (m) => { const e = new Error(m); e.userMessage = m; return e; };

  async function sha256(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  async function pbkdf2(password, salt) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 120000, hash: 'SHA-256' }, key, 256);
    return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  /* ---------- defaults ---------- */
  const defaultHours = () => Array.from({ length: 7 }, (_, i) => ({ enabled: i !== 0, start: '09:00', end: '19:00', breaks: [{ start: '12:00', end: '13:00' }] }));
  const defaultSchedule = () => ({ tz: C.DEFAULT_TZ, hours: defaultHours(), exceptions: [], stepMin: 15, bufferMin: 0, minAdvanceMin: 60 });
  const defaultPolicy = () => ({ autoConfirm: true, allowCancel: true, cancelMinHours: 2, allowReschedule: true, rescheduleMinHours: 2 });

  /* ---------- sessão / permissões ---------- */
  const session = () => { const id = raw.get(SESSION); return id && db.users.find((u) => u.id === id) ? id : null; };
  function me() { const id = session(); return id ? db.users.find((u) => u.id === id) : null; }
  function requireMember(shopId) {
    const id = session();
    if (!id || !C.canWrite(db, id, shopId)) throw err('Sem permissão para essa barbearia.');
    return id;
  }

  let ver = 0; listeners.add(() => ver++);
  const DEMO_FLAG = 'barberos:mode';
  const Store = {
    mode: 'local', loading: false, ready: Promise.resolve(),
    version: () => ver,
    persistent: canLS,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    snapshot: () => db,
    defaultSchedule, defaultPolicy,

    /* ============ Auth (Supabase: supabase.auth.*) ============ */
    me,
    async signUp({ name, email, password, proName }) {
      // supabase.auth.signUp({ email, password, options: { data: { full_name: name } } })
      email = String(email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw err('E-mail inválido.');
      if (String(password).length < 8) throw err('A senha precisa de pelo menos 8 caracteres.');
      if (!name || name.trim().length < 2) throw err('Informe seu nome.');
      db = load();
      if (db.users.some((u) => u.email === email)) throw err('Já existe uma conta com esse e-mail.');
      const salt = C.token(12);
      const user = { id: uid(), email, name: name.trim(), pro_name: (proName || name).trim(), salt, hash: await pbkdf2(password, salt), created_at: nowIso() };
      db.users.push(user); commit(); raw.set(SESSION, user.id); emit('auth');
      return user;
    },
    async signIn({ email, password }) {
      // supabase.auth.signInWithPassword({ email, password })
      await testReady; db = load();
      const u = db.users.find((x) => x.email === String(email || '').trim().toLowerCase());
      if (!u || (await pbkdf2(password, u.salt)) !== u.hash) throw err('E-mail ou senha incorretos.');
      raw.set(SESSION, u.id); emit('auth'); return u;
    },
    signOut() {
      raw.del(SESSION); emit('auth');
      try { if (sessionStorage.getItem(DEMO_FLAG) === 'demo') { sessionStorage.removeItem(DEMO_FLAG); location.hash = '#landing'; location.reload(); } } catch (e) {}
    },
    async resetPassword() { throw err('Envio de e-mail indisponível no modo local. Conecte o Supabase Auth.'); },
    async enterDemo() { await seedDemo(); birthdayNotes(); location.hash = '#inicio'; },
    nextFree(profId, svcId, fromYmd) {
      const prof = db.professionals.find((p) => p.id === profId), svc = db.services.find((s) => s.id === svcId);
      if (!prof || !svc) return null;
      return C.nextAvailable({ ymd: fromYmd, durationMin: svc.duration_min, schedule: prof.schedule, appointments: db.appointments, blocks: db.blocks, professionalId: prof.id, now: new Date() }, 14);
    },
    async changePassword(current, next) {
      const u = me(); if (!u) throw err('Sessão expirada.');
      if ((await pbkdf2(current, u.salt)) !== u.hash) throw err('Senha atual incorreta.');
      if (String(next).length < 8) throw err('A nova senha precisa de 8+ caracteres.');
      u.salt = C.token(12); u.hash = await pbkdf2(next, u.salt); commit();
    },
    deleteAccount() {
      const u = me(); if (!u) return;
      const shopIds = db.members.filter((m) => m.user_id === u.id && m.role === 'owner').map((m) => m.shop_id);
      for (const t of TABLES) if (t !== 'users' && t !== 'members') db[t] = db[t].filter((r) => !shopIds.includes(r.shop_id) && !shopIds.includes(r.id));
      db.members = db.members.filter((m) => m.user_id !== u.id && !shopIds.includes(m.shop_id));
      db.users = db.users.filter((x) => x.id !== u.id);
      commit(); raw.del(SESSION); emit('auth');
    },

    /* ============ Contexto da conta ============ */
    context() {
      const u = me(); if (!u) return null;
      const m = db.members.find((x) => x.user_id === u.id); if (!m) return { user: u, shop: null };
      const shop = db.shops.find((s) => s.id === m.shop_id);
      const pros = db.professionals.filter((p) => p.shop_id === shop.id).sort((a, b) => a.sort - b.sort);
      const mine = pros.find((p) => p.user_id === u.id) || pros[0];
      return { user: u, role: m.role, shop, pros, mine, profile: db.profiles.find((p) => p.professional_id === mine.id) };
    },
    rows(table, shopId) { return C.scoped(db, session(), table).filter((r) => !shopId || r.shop_id === shopId); },
    slugTaken(slug, exceptProf) { return db.profiles.some((p) => p.slug === slug && p.professional_id !== exceptProf); },

    /* ============ Planos (cobrança ainda não ativa) ============ */
    founderLeft() { return Math.max(0, C.FOUNDER_LIMIT - db.shops.filter((s) => s.plan === 'fundador' && !s.demo).length); },
    planAvailable(plan) { return !!C.PLANS[plan] && (plan !== 'fundador' || Store.founderLeft() > 0); },
    setPlan(shopId, plan) {
      requireMember(shopId); const sh = db.shops.find((s) => s.id === shopId); const pl = C.PLANS[plan];
      if (!pl) throw err('Plano inválido.');
      if (plan === 'fundador' && sh.plan !== 'fundador') {
        if (sh.founder_left) throw err('O preço de Fundador vale só enquanto você continua nele. Quem sai não volta para ele.');
        if (Store.founderLeft() <= 0) throw err('As 50 vagas de Fundador acabaram.');
        const n = db.professionals.filter((p) => p.shop_id === shopId && p.active !== false).length;
        if (n > 1) throw err('O plano Fundador inclui 1 cadeira. Desative os outros profissionais antes.');
      }
      if (sh.plan === 'fundador' && plan !== 'fundador') sh.founder_left = true;
      sh.plan = plan; sh.plan_since = nowIso(); commit();
    },
    /* ============ Lista de espera ============ */
    async joinWaitlist({ shop_id, professional_id, service_id, date, name, phone }) {
      const sh = db.shops.find((s) => s.id === shop_id); if (!sh || !C.can(sh, 'espera')) throw err('Lista de espera indisponível.');
      const ph = C.normalizePhoneBR(phone); if (!ph) throw err('Telefone inválido. Use DDD + número.');
      if (!name || name.trim().length < 2) throw err('Informe seu nome.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw err('Escolha o dia.');
      db = load();
      if (db.waitlist.some((x) => x.shop_id === shop_id && x.phone === ph && x.date === date && x.status === 'waiting')) throw err('Você já está na lista de espera desse dia.');
      if (db.waitlist.filter((x) => x.shop_id === shop_id && x.date === date && x.status === 'waiting').length >= 30) throw err('A lista de espera desse dia está cheia.');
      const r = { id: uid(), shop_id, professional_id: professional_id || null, service_id: service_id || null, date, name: name.trim().slice(0, 80), phone: ph, status: 'waiting', created_at: nowIso() };
      db.waitlist.push(r);
      db.notifications.push({ id: uid(), shop_id, professional_id: professional_id || null, kind: 'waitlist', title: 'Entrou na lista de espera', body: `${r.name.split(' ')[0]} quer um horário em ${date.split('-').reverse().slice(0, 2).join('/')} se alguém cancelar.`, created_at: nowIso(), read_at: null });
      commit(); return r;
    },
    setWaitlist(id, status) { const r = db.waitlist.find((x) => x.id === id); if (!r) return; requireMember(r.shop_id); r.status = status; commit(); },

    createShop(input) {
      // rpc('create_shop', {...}) + uploads no bucket media/<shop_id>/
      const u = me(); if (!u) throw err('Sessão expirada. Entre de novo.');
      const slugE = C.slugError(input.slug, db.profiles.map((p) => p.slug)); if (slugE) throw err(slugE);
      const shop = { id: uid(), name: input.shopName.trim(), city: input.city || '', address: input.address || '', whatsapp: input.whatsapp || '', instagram: input.instagram || '', timezone: C.DEFAULT_TZ, policy: defaultPolicy(), demo: !!input.demo, plan: Store.planAvailable(input.plan) ? input.plan : (Store.founderLeft() > 0 ? 'fundador' : 'profissional'), plan_since: nowIso(), created_at: nowIso() };
      const prof = { id: uid(), shop_id: shop.id, user_id: u.id, display_name: input.displayName.trim(), specialty: input.specialty || '', active: true, sort: 0, schedule: defaultSchedule() };
      db.shops.push(shop); db.members.push({ shop_id: shop.id, user_id: u.id, role: 'owner' }); db.professionals.push(prof);
      db.profiles.push({ professional_id: prof.id, shop_id: shop.id, slug: input.slug, bio: input.bio || '', avatar: input.avatar || '', banner: input.banner || '', accent: '#F9A21B', published: true, welcome: input.welcome || '' });
      if (!input.demo) db.notifications.push({ id: uid(), shop_id: shop.id, kind: 'system', title: 'Bem-vindo ao AgendCort', body: 'Cadastre seus serviços e compartilhe seu link para receber reservas.', created_at: nowIso(), read_at: null });
      commit(); return { shop, prof };
    },
    updateShop(shopId, patch) { requireMember(shopId); Object.assign(db.shops.find((s) => s.id === shopId), patch); commit(); },
    updateProfessional(id, patch) { const p = db.professionals.find((x) => x.id === id); requireMember(p.shop_id); Object.assign(p, patch); commit(); },
    updateProfile(profId, patch) {
      const p = db.profiles.find((x) => x.professional_id === profId); requireMember(p.shop_id);
      if (patch.slug && patch.slug !== p.slug) { const e = C.slugError(patch.slug, db.profiles.filter((x) => x !== p).map((x) => x.slug)); if (e) throw err(e); }
      Object.assign(p, patch); commit();
    },
    addProfessional(shopId, { name, specialty, slug }) {
      requireMember(shopId);
      { const sh = db.shops.find((s) => s.id === shopId), pl = C.planOf(sh), n = db.professionals.filter((p) => p.shop_id === shopId && p.active !== false).length;
        if (pl.maxChairs && n >= pl.maxChairs) throw err(`O plano ${pl.name} inclui ${pl.maxChairs} cadeira. Mude para o Profissional para adicionar mais.`); }
      const e = C.slugError(slug, db.profiles.map((p) => p.slug)); if (e) throw err(e);
      const owner = db.professionals.find((p) => p.shop_id === shopId);
      const prof = { id: uid(), shop_id: shopId, user_id: null, display_name: name.trim(), specialty: specialty || '', active: true, sort: db.professionals.filter((p) => p.shop_id === shopId).length, schedule: JSON.parse(JSON.stringify(owner ? owner.schedule : defaultSchedule())) };
      db.professionals.push(prof);
      db.profiles.push({ professional_id: prof.id, shop_id: shopId, slug, bio: '', avatar: '', banner: '', accent: '#F9A21B', published: true });
      commit(); return prof;
    },

    /* ============ CRUD genérico (Supabase: from(table).insert/update/delete com RLS) ============ */
    insert(table, row) { requireMember(row.shop_id); const r = { id: uid(), created_at: nowIso(), ...row }; db[table].push(r); commit(); return r; },
    update(table, id, patch) { const r = db[table].find((x) => x.id === id); if (!r) throw err('Registro não encontrado.'); requireMember(r.shop_id); Object.assign(r, patch); commit(); return r; },
    remove(table, id) { const r = db[table].find((x) => x.id === id); if (!r) return; requireMember(r.shop_id); db[table] = db[table].filter((x) => x.id !== id); commit(); },
    reorderServices(shopId, ids) { requireMember(shopId); ids.forEach((id, i) => { const s = db.services.find((x) => x.id === id); if (s) s.sort = i; }); commit(); },

    /* ============ Disponibilidade ============ */
    slotsLoading: () => false,
    pushKey: () => null,
    slots(profId, serviceId, ymd, opt = {}) {
      const ignoreId = opt.ignoreId || null;
      // rpc('get_available_slots', { p_professional, p_service, p_date })
      const prof = db.professionals.find((p) => p.id === profId && p.active !== false);
      const svc = db.services.find((s) => s.id === serviceId);
      if (!prof || !svc) return [];
      return C.availableSlots({ ymd, durationMin: svc.duration_min, schedule: prof.schedule, appointments: db.appointments, blocks: db.blocks, professionalId: prof.id, now: new Date(), ignoreId });
    },

    /* ============ Reserva pública (Supabase: rpc('book_appointment')) ============ */
    async book({ professional_id, service_id, start_at, name, phone, notify, note }) {
      const phoneE = C.normalizePhoneBR(phone);
      if (!name || name.trim().length < 2) throw err('Informe seu nome.');
      if (!phoneE) throw err('Telefone inválido. Use DDD + número.');
      const tok = C.token(24); const tokHash = await sha256(tok);
      return withLock(() => {
        const v = C.validateBooking(db, { professional_id, service_id, start_at }, new Date());
        if (!v.ok) throw err(v.message || v.error);
        const shop = db.shops.find((s) => s.id === v.prof.shop_id);
        let client = db.clients.find((c) => c.shop_id === shop.id && c.phone === phoneE);
        if (!client) { client = { id: uid(), shop_id: shop.id, name: name.trim(), phone: phoneE, notes: '', favorite: false, created_at: nowIso() }; db.clients.push(client); }
        const appt = { id: uid(), shop_id: shop.id, professional_id, service_id, client_id: client.id, start_at: v.start_at, end_at: v.end_at,
          status: shop.policy.autoConfirm ? 'confirmed' : 'pending', price_cents: v.svc.price_cents, source: 'public', token_hash: tokHash, notify_opt_in: !!notify, note: String(note || '').trim().slice(0, 200), created_at: nowIso() };
        db.appointments.push(appt);
        db.notifications.push({ id: uid(), shop_id: shop.id, professional_id, appointment_id: appt.id, kind: 'new_booking', title: 'Novo agendamento',
          body: `${client.name.split(' ')[0]} marcou ${v.svc.name} para ${fmtWhen(appt.start_at, shop.timezone)}.`, created_at: nowIso(), read_at: null });
        C.enqueue(db.jobs, C.jobsFor(shop, appt).map((j) => ({ ...j, shop_id: shop.id, status: 'pending' })));
        commit();
        return { appointment: appt, token: tok, code: appt.id.slice(0, 6).toUpperCase() };
      });
    },
    async findBooking(token) {
      // rpc('get_booking', { p_token })
      const h = await sha256(String(token || '').trim());
      db = load();
      const a = db.appointments.find((x) => x.token_hash === h); if (!a) return null;
      return bookingView(a);
    },
    async cancelBooking(token) {
      const h = await sha256(token);
      return withLock(() => {
        const a = db.appointments.find((x) => x.token_hash === h); if (!a) throw err('Reserva não encontrada.');
        const shop = db.shops.find((s) => s.id === a.shop_id);
        const ok = C.clientCanChange(a, shop.policy, 'cancel'); if (!ok.ok) throw err(ok.reason);
        a.status = 'cancelled'; a.cancelled_by = 'client'; a.cancelled_at = nowIso();
        cancelJobs(a.id);
        const c = db.clients.find((x) => x.id === a.client_id);
        db.notifications.push({ id: uid(), shop_id: a.shop_id, professional_id: a.professional_id, appointment_id: a.id, kind: 'cancelled', title: 'Cliente cancelou', body: `${c.name.split(' ')[0]} cancelou o horário de ${fmtWhen(a.start_at, shop.timezone)}.`, created_at: nowIso(), read_at: null });
        freedSlot(a, shop);
        commit(); return bookingView(a);
      });
    },
    async rescheduleBooking(token, start_at) {
      const h = await sha256(token);
      return withLock(() => {
        const a = db.appointments.find((x) => x.token_hash === h); if (!a) throw err('Reserva não encontrada.');
        const shop = db.shops.find((s) => s.id === a.shop_id);
        const ok = C.clientCanChange(a, shop.policy, 'reschedule'); if (!ok.ok) throw err(ok.reason);
        const v = C.validateBooking(db, { professional_id: a.professional_id, service_id: a.service_id, start_at, ignore_id: a.id }, new Date());
        if (!v.ok) throw err(v.message || 'Horário indisponível.');
        const old = a.start_at; a.start_at = v.start_at; a.end_at = v.end_at;
        cancelJobs(a.id); C.enqueue(db.jobs, C.jobsFor(db.shops.find((x) => x.id === a.shop_id), a).map((j) => ({ ...j, shop_id: a.shop_id, status: 'pending' })));
        db.notifications.push({ id: uid(), shop_id: a.shop_id, professional_id: a.professional_id, appointment_id: a.id, kind: 'rescheduled', title: 'Horário reagendado', body: `De ${fmtWhen(old, shop.timezone)} para ${fmtWhen(a.start_at, shop.timezone)}.`, created_at: nowIso(), read_at: null });
        commit(); return bookingView(a);
      });
    },

    /* ============ Agenda do barbeiro ============ */
    createManual({ shop_id, professional_id, service_id, start_at, client_id, name, phone, allowOutside }) {
      requireMember(shop_id);
      return withLock(() => {
        const svc = db.services.find((s) => s.id === service_id && s.shop_id === shop_id); if (!svc) throw err('Escolha um serviço.');
        const end_at = new Date(+new Date(start_at) + svc.duration_min * 60000).toISOString();
        const prof = db.professionals.find((p) => p.id === professional_id);
        if (C.hasConflict(db.appointments, professional_id, start_at, end_at, prof.schedule.bufferMin || 0)) throw err('Já existe um atendimento nesse horário.');
        if (!allowOutside && !C.availableSlots({ ymd: C.ymdOf(start_at, prof.schedule.tz), durationMin: svc.duration_min, schedule: { ...prof.schedule, minAdvanceMin: 0 }, appointments: db.appointments, blocks: db.blocks, professionalId: prof.id, now: new Date(0) }).some((s) => s.start === new Date(start_at).toISOString()))
          throw err('Fora do expediente ou bloqueado. Marque "encaixe" para forçar.');
        let client = client_id ? db.clients.find((c) => c.id === client_id) : null;
        if (!client) {
          const ph = C.normalizePhoneBR(phone); if (!ph) throw err('Telefone inválido.');
          if (!name || name.trim().length < 2) throw err('Informe o nome do cliente.');
          client = db.clients.find((c) => c.shop_id === shop_id && c.phone === ph);
          if (!client) { client = { id: uid(), shop_id, name: name.trim(), phone: ph, notes: '', favorite: false, created_at: nowIso() }; db.clients.push(client); }
        }
        const appt = { id: uid(), shop_id, professional_id, service_id, client_id: client.id, start_at: new Date(start_at).toISOString(), end_at, status: 'confirmed', price_cents: svc.price_cents, source: 'manual', created_at: nowIso() };
        db.appointments.push(appt); C.enqueue(db.jobs, C.reminderJobs(appt).filter((j) => j.kind === 'barber_upcoming').map((j) => ({ ...j, shop_id, status: 'pending' })));
        commit(); return appt;
      });
    },
    setStatus(id, status) {
      const a = db.appointments.find((x) => x.id === id); requireMember(a.shop_id);
      a.status = status; if (status === 'cancelled') { a.cancelled_by = 'shop'; a.cancelled_at = nowIso(); cancelJobs(a.id); freedSlot(a, db.shops.find((s) => s.id === a.shop_id)); }
      commit();
    },
    rescheduleShop(id, start_at, force) {
      const a = db.appointments.find((x) => x.id === id); requireMember(a.shop_id);
      return withLock(() => {
        const svc = db.services.find((s) => s.id === a.service_id); const prof = db.professionals.find((p) => p.id === a.professional_id);
        const end_at = new Date(+new Date(start_at) + svc.duration_min * 60000).toISOString();
        if (C.hasConflict(db.appointments, a.professional_id, start_at, end_at, prof.schedule.bufferMin || 0, a.id)) throw err('Conflito com outro atendimento.');
        a.start_at = new Date(start_at).toISOString(); a.end_at = end_at; if (a.status === 'no_show') a.status = 'confirmed';
        cancelJobs(a.id); C.enqueue(db.jobs, C.jobsFor(db.shops.find((x) => x.id === a.shop_id), a).map((j) => ({ ...j, shop_id: a.shop_id, status: 'pending' })));
        commit();
      });
    },
    addPayment(apptId, { amount_cents, method }) {
      const a = db.appointments.find((x) => x.id === apptId); requireMember(a.shop_id);
      if (!(amount_cents > 0)) throw err('Valor inválido.');
      if (!['pix', 'dinheiro', 'cartao'].includes(method)) throw err('Escolha a forma de pagamento.');
      db.payments.push({ id: uid(), shop_id: a.shop_id, appointment_id: a.id, amount_cents, method, paid_at: nowIso(), voided: false, created_by: session() });
      a.status = 'completed'; commit();
    },
    voidPayment(id) { const p = db.payments.find((x) => x.id === id); requireMember(p.shop_id); p.voided = true; commit(); },
    addBlock(row) { return Store.insert('blocks', row); },
    markRead(shopId, id) { requireMember(shopId); for (const n of db.notifications) if (n.shop_id === shopId && (!id || n.id === id) && !n.read_at) n.read_at = nowIso(); commit(); },
    anonymizeClient(id) {
      const c = db.clients.find((x) => x.id === id); requireMember(c.shop_id);
      c.name = 'Cliente removido'; c.phone = ''; c.notes = ''; c.favorite = false; c.anonymized = true; commit();
    },

    /* ============ Prefs deste aparelho ============ */
    prefs() { try { return JSON.parse(raw.get(PREFS) || '{}'); } catch (e) { return {}; } },
    setPrefs(p) { try { raw.set(PREFS, JSON.stringify({ ...Store.prefs(), ...p })); } catch (e) {} emit('prefs'); },

    /* ============ Página pública ============ */
    publicPage(slug) {
      db = load();
      const profile = db.profiles.find((p) => p.slug === slug && p.published); if (!profile) return null;
      const prof = db.professionals.find((p) => p.id === profile.professional_id && p.active !== false); if (!prof) return null;
      const shop = db.shops.find((s) => s.id === prof.shop_id);
      return {
        profile, prof, shop,
        services: db.services.filter((s) => s.shop_id === shop.id && s.active).sort((a, b) => a.sort - b.sort),
        team: db.professionals.filter((p) => p.shop_id === shop.id && p.active !== false).sort((a, b) => a.sort - b.sort)
          .map((p) => ({ ...p, profile: db.profiles.find((x) => x.professional_id === p.id) })),
        gallery: db.gallery.filter((g) => g.shop_id === shop.id).sort((a, b) => a.sort - b.sort)
      };
    },

    /* ============ Upload (Supabase: storage.from('media').upload(`${shop}/${tipo}/${id}.webp`)) ============ */
    async compressImage(file, { max = 1200, quality = 0.8 } = {}) {
      const ok = ['image/jpeg', 'image/png', 'image/webp'];
      if (!file || !ok.includes(file.type)) throw err('Formato não suportado. Use JPG, PNG ou WebP.');
      if (file.size > 10 * 1024 * 1024) throw err('Imagem acima de 10 MB.');
      const url = URL.createObjectURL(file);
      try {
        const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(err('Não foi possível ler a imagem.')); i.src = url; });
        const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const cv = document.createElement('canvas'); cv.width = Math.round(img.naturalWidth * s); cv.height = Math.round(img.naturalHeight * s);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        let out = cv.toDataURL('image/webp', quality);
        if (!out.startsWith('data:image/webp')) out = cv.toDataURL('image/jpeg', quality);
        return out;
      } finally { URL.revokeObjectURL(url); }
    },
    usageBytes() { try { return (raw.get(KEY) || '').length * 2; } catch (e) { return 0; } },
    exportJSON() {
      const ctx = Store.context(); if (!ctx || !ctx.shop) return '{}';
      const out = { exported_at: nowIso(), shop: ctx.shop };
      for (const t of ['professionals', 'profiles', 'services', 'clients', 'appointments', 'payments', 'blocks', 'gallery']) out[t] = db[t].filter((r) => r.shop_id === ctx.shop.id);
      return JSON.stringify(out, (k, v) => (typeof v === 'string' && v.startsWith('data:image') ? '[imagem]' : k === 'token_hash' ? undefined : v), 2);
    },

    /* ============ Demonstração ============ */
    loadDemo() { return seedDemo(); }
  };

  /* Lista de espera (plano Salão completo): quando um horário é cancelado, avisa o barbeiro na hora
     com quem está esperando aquele dia, e marca essas pessoas como avisadas. */
  function freedSlot(a, shop) {
    if (!shop || !C.can(shop, 'espera') || +new Date(a.start_at) < Date.now()) return;
    const ymd = C.ymdOf(a.start_at, shop.timezone);
    const w = db.waitlist.filter((x) => x.shop_id === a.shop_id && x.status === 'waiting' && x.date === ymd && (!x.professional_id || x.professional_id === a.professional_id));
    if (!w.length) return;
    w.forEach((x) => { x.status = 'notified'; x.notified_at = nowIso(); x.slot_at = a.start_at; });
    db.notifications.push({ id: uid(), shop_id: a.shop_id, professional_id: a.professional_id, appointment_id: a.id, kind: 'waitlist', title: 'Vaga aberta: lista de espera',
      body: `Abriu ${fmtWhen(a.start_at, shop.timezone)}. ${w.length === 1 ? w[0].name.split(' ')[0] + ' está' : w.length + ' pessoas estão'} na lista de espera. Toque para avisar pelo WhatsApp.`, created_at: nowIso(), read_at: null });
  }
  /* Aniversário (plano Salão completo): um aviso por cliente por ano, no dia. */
  function birthdayNotes() {
    let changed = false; const today = C.ymdOf(new Date().toISOString(), C.DEFAULT_TZ), year = today.slice(0, 4);
    for (const sh of db.shops) {
      if (!C.can(sh, 'aniversario')) continue;
      for (const c of db.clients) {
        if (c.shop_id !== sh.id || c.anonymized || C.birthdayIn(c.birthday, today) !== 0) continue;
        const key = `bday:${c.id}:${year}`;
        if (db.notifications.some((n) => n.dedupe_key === key)) continue;
        db.notifications.push({ id: uid(), shop_id: sh.id, kind: 'birthday', title: 'Aniversário de cliente', body: `Hoje é aniversário de ${c.name.split(' ')[0]}. Mande os parabéns e ofereça um horário.`, client_id: c.id, dedupe_key: key, created_at: nowIso(), read_at: null });
        changed = true;
      }
    }
    if (changed) commit();
  }
  function cancelJobs(apptId) { for (const j of db.jobs) if (j.appointment_id === apptId && j.status === 'pending') j.status = 'cancelled'; }
  function fmtWhen(iso, tz) { return `${C.ymdOf(iso, tz).split('-').reverse().slice(0, 2).join('/')} às ${C.hmOf(iso, tz)}`; }
  function bookingView(a) {
    const s = db.services.find((x) => x.id === a.service_id), p = db.professionals.find((x) => x.id === a.professional_id), shop = db.shops.find((x) => x.id === a.shop_id), c = db.clients.find((x) => x.id === a.client_id);
    const pr = db.profiles.find((x) => x.professional_id === p.id);
    return { id: a.id, code: a.id.slice(0, 6).toUpperCase(), status: a.status, start_at: a.start_at, end_at: a.end_at, price_cents: a.price_cents, service: s, professional: p, profile: pr, shop, client_first_name: (c.name || '').split(' ')[0], policy: shop.policy };
  }

  /* Conta de demonstração: identificada na interface; contas reais começam vazias. */
  const DEMO = { email: 'demo@barberos.app', name: 'Marcos Almeida', displayName: 'Marcos Barber', shopName: 'Barbearia Marcos Barber', slug: 'marcos-barber', instagram: 'marcosbarber' };
  /* Login de teste (somente modo local): pedrolino / 12345. Remover antes de produção. */
  const TEST = { email: 'pedrolino', password: '12345', name: 'Pedro Lino', displayName: 'Pedro Lino', shopName: 'Barbearia Pedro Lino', slug: 'pedro-lino', instagram: 'pedrolino', test: true };
  async function seedDemo(o = DEMO) {
    db = load();
    const email = o.email;
    let u = db.users.find((x) => x.email === email);
    if (u && o.test) return u; // conta de teste já existe: preserva o que foi alterado nela
    const prevSession = raw.get(SESSION);
    if (u) { // limpa a demo anterior para regenerar datas relativas a hoje
      const sid = (db.members.find((m) => m.user_id === u.id) || {}).shop_id;
      if (sid) { for (const t of TABLES) if (!['users', 'members'].includes(t)) db[t] = db[t].filter((r) => r.shop_id !== sid && r.id !== sid); db.members = db.members.filter((m) => m.shop_id !== sid); }
    } else {
      const salt = C.token(12); u = { id: uid(), email, name: o.name, pro_name: o.displayName, salt, hash: await pbkdf2(o.password || 'demo-' + C.token(8), salt), created_at: nowIso(), demo: !o.test, test: !!o.test };
      db.users.push(u);
    }
    raw.set(SESSION, u.id);
    let slug = o.slug; let i = 2; while (db.profiles.some((p) => p.slug === slug)) slug = o.slug + '-' + i++;
    const { shop, prof } = Store.createShop({ shopName: o.shopName, displayName: o.displayName, slug, city: 'São Paulo – SP', address: 'Rua Augusta, 1450 – Consolação', whatsapp: '+5511987654321', instagram: o.instagram, specialty: 'Degradê e barba', bio: 'Cortes modernos e clássicos, visagismo masculino e barba na navalha quente. Atendimento com hora marcada, sem espera.', avatar: 'img/avatar.jpg', banner: 'img/banner.jpg', demo: true });
    db.profiles.find((p) => p.professional_id === prof.id).welcome = 'Bem-vindo! Escolha seu corte e garanta o horário em menos de um minuto.';
    shop.plan = 'salao'; // a demonstração mostra todos os recursos
    const S = (name, cat, price, dur, photo, desc) => { const s = { id: uid(), shop_id: shop.id, name, category: cat, price_cents: price, duration_min: dur, photo, description: desc, active: true, sort: db.services.filter((x) => x.shop_id === shop.id).length, created_at: nowIso() }; db.services.push(s); return s; };
    const sv = [
      S('Corte clássico', 'Cortes', 4500, 30, 'img/svc-classico.jpg', 'Tesoura e máquina, acabamento na navalha.'),
      S('Degradê (fade)', 'Cortes', 5500, 40, 'img/svc-degrade.jpg', 'Low, mid ou high fade com transição limpa.'),
      S('Barba completa', 'Barba', 4000, 30, 'img/svc-barba.jpg', 'Toalha quente, navalha e balm.'),
      S('Corte + barba', 'Combos', 7500, 60, 'img/svc-combo.jpg', 'O combo completo, com finalização.'),
      S('Sobrancelha', 'Acabamento', 1500, 15, '', 'Alinhamento na navalha.')
    ];
    { const o = S('Outro corte (combinar)', C.OPEN_CAT, 0, 30, '', 'Não achou o corte na lista? Reserve o horário e conte o que você quer. O valor é combinado com o barbeiro.'); o.sort = 999; }
    for (let k = 0; k < 4; k++) db.gallery.push({ id: uid(), shop_id: shop.id, image: ['img/svc-degrade.jpg', 'img/svc-combo.jpg', 'img/svc-classico.jpg', 'img/svc-barba.jpg'][k], sort: k, created_at: nowIso() });
    const names = ['Lucas Souza', 'Rafael Martins', 'João Pedro Lima', 'Carlos Eduardo', 'Bruno Alves', 'Thiago Rocha', 'Gustavo Nunes', 'Felipe Costa', 'André Ribeiro', 'Diego Ferreira', 'Mateus Araújo', 'Vinícius Gomes'];
    const clients = names.map((n, k) => ({ id: uid(), shop_id: shop.id, name: n, phone: '+55119' + String(81000000 + k * 7919).slice(0, 8), notes: k === 0 ? 'Prefere degradê baixo, máquina 1 nas laterais.' : '', favorite: k < 2, created_at: nowIso() }));
    { const md = (n) => { const t = new Date(Date.now() + n * 864e5); return String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); };
      clients[0].birthday = md(0); clients[3].birthday = md(3); clients[6].birthday = md(12); }
    db.clients.push(...clients);
    // atendimentos dos últimos 21 dias + hoje + próximos 6 dias, sem sobreposição
    let seed = 7; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    const tz = C.DEFAULT_TZ, today = C.ymdOf(new Date(), tz), now = Date.now();
    const methods = ['pix', 'pix', 'pix', 'cartao', 'dinheiro'];
    for (let d = -21; d <= 6; d++) {
      const ymd = C.addDays(today, d); if (C.weekdayOf(ymd) === 0) continue;
      const n = d === 0 ? 7 : d > 0 ? 3 + Math.floor(rnd() * 3) : 4 + Math.floor(rnd() * 5);
      for (let k = 0; k < n; k++) {
        const svc = sv[Math.floor(rnd() * (d === 0 ? 4 : 5))];
        const slots = C.availableSlots({ ymd, durationMin: svc.duration_min, schedule: prof.schedule, appointments: db.appointments, blocks: [], professionalId: prof.id, now: new Date(0) });
        if (!slots.length) break;
        const sl = slots[Math.floor(rnd() * slots.length)]; const past = +new Date(sl.end) < now;
        let status = past ? (rnd() < 0.08 ? 'cancelled' : rnd() < 0.05 ? 'no_show' : 'completed') : (rnd() < 0.2 ? 'pending' : 'confirmed');
        if (!past && d > 0 && rnd() < 0.06) status = 'cancelled';
        const c = clients[Math.floor(rnd() * clients.length)];
        const a = { id: uid(), shop_id: shop.id, professional_id: prof.id, service_id: svc.id, client_id: c.id, start_at: sl.start, end_at: sl.end, status, price_cents: svc.price_cents, source: rnd() < 0.7 ? 'public' : 'manual', created_at: nowIso() };
        db.appointments.push(a);
        if (status === 'completed' && rnd() < 0.93) db.payments.push({ id: uid(), shop_id: shop.id, appointment_id: a.id, amount_cents: svc.price_cents, method: methods[Math.floor(rnd() * methods.length)], paid_at: sl.end, voided: false });
      }
    }
    db.waitlist.push({ id: uid(), shop_id: shop.id, professional_id: prof.id, service_id: sv[1].id, date: C.addDays(today, C.weekdayOf(C.addDays(today, 1)) === 0 ? 2 : 1), name: 'Henrique Prado', phone: '+5511987001234', status: 'waiting', created_at: nowIso() });
    for (const a of db.appointments) if (a.shop_id === shop.id && ['pending', 'confirmed'].includes(a.status) && +new Date(a.start_at) > now) C.enqueue(db.jobs, C.reminderJobs(a).filter((j) => j.kind === 'barber_upcoming').map((j) => ({ ...j, shop_id: shop.id, status: 'pending' })));
    const nxt = db.appointments.filter((a) => a.shop_id === shop.id && +new Date(a.start_at) > now && a.status !== 'cancelled').sort((a, b) => a.start_at.localeCompare(b.start_at))[0];
    if (nxt) { const c = db.clients.find((x) => x.id === nxt.client_id); db.notifications.push({ id: uid(), shop_id: shop.id, professional_id: prof.id, appointment_id: nxt.id, kind: 'new_booking', title: 'Novo agendamento', body: `${c.name.split(' ')[0]} marcou ${db.services.find((s) => s.id === nxt.service_id).name} para ${fmtWhen(nxt.start_at, tz)}.`, created_at: new Date(now - 18 * 60000).toISOString(), read_at: null }); }
    if (o.test) { shop.test = true; prevSession ? raw.set(SESSION, prevSession) : raw.del(SESSION); }
    commit(); emit('auth');
    return u;
  }
  const testReady = (window.UI_SKIP_TEST ? Promise.resolve() : seedDemo(TEST)).catch((e) => console.error('conta de teste', e));
  Store.testAccount = { email: TEST.email, password: TEST.password };
  testReady.then(() => { try { db = load(); birthdayNotes(); } catch (e) {} });

  /* ---------- Manter conectado ----------
     O login fica salvo neste aparelho (localStorage). Quando o app roda como artefato do Claude, uma cópia
     (só o e-mail da conta, nunca a senha) fica também no armazenamento pessoal do artefato: se o navegador
     do celular limpar os dados ao fechar, ao abrir de novo o app entra direto. Sair apaga as duas cópias. */
  const REM = 'barberos:remember';
  const wait = (ms) => new Promise((r) => setTimeout(() => r(null), ms));
  const remDoc = (async () => {
    try {
      if (!window.claude || typeof window.claude.use !== 'function') return null;
      const [dbc, usr] = await Promise.race([Promise.all([window.claude.use('db'), window.claude.use('user')]), wait(8000).then(() => [])]);
      if (!dbc || !usr) return null;
      const id = await usr.id(); if (!id) return null;
      return dbc.collection('data/users/' + id).doc('login');
    } catch (e) { return null; }
  })();
  const remember = (email) => { raw.set(REM, email); remDoc.then((d) => d && d.set({ email, at: nowIso() })).catch(() => {}); };
  const forget = () => { raw.del(REM); remDoc.then((d) => d && d.delete()).catch(() => {}); };
  const _signIn = Store.signIn, _signUp = Store.signUp, _signOut = Store.signOut, _del = Store.deleteAccount;
  Store.signIn = async (a) => { const u = await _signIn(a); remember(u.email); return u; };
  Store.signUp = async (a) => { const u = await _signUp(a); remember(u.email); return u; };
  Store.signOut = () => { forget(); _signOut(); };
  Store.deleteAccount = () => { forget(); _del(); };
  async function restore() {
    await testReady;
    if (session()) return remember(me().email); // mantém a cópia em dia
    let email = raw.get(REM);
    if (!email) {
      const d = await Promise.race([remDoc, wait(3500)]);
      if (d) { try { const s = await Promise.race([d.get(), wait(3500)]); if (s && s.exists) email = (s.data() || {}).email; } catch (e) {} }
    }
    if (!email || session()) return;
    db = load();
    const u = db.users.find((x) => x.email === email);
    if (u) { raw.set(SESSION, u.id); raw.set(REM, email); } else forget();
  }
  let isDemo = false; try { isDemo = sessionStorage.getItem(DEMO_FLAG) === 'demo'; } catch (e) {}
  if (!isDemo && !session()) {
    Store.loading = true;
    Store.ready = restore().catch(() => {}).finally(() => { Store.loading = false; emit('auth'); });
  } else if (!isDemo) restore().catch(() => {});

  window.LocalStore = Store;
})();
