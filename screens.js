/* BARBER OS — telas do barbeiro */
(function () {
  'use strict';
  const C = window.Core, S = window.Store;
  const { html, useState, useEffect, useMemo, useRef, Icon, Avatar, Status, Empty, Sheet, Confirm, Input, Textarea, Select, PhoneInput, Switch, Seg, ImageUpload, DateStrip, BarChart, LineChart,
    useStore, useNow, toast, fail, copyText, copyLink, Spark, Ring, haptic, today, longDate, shortDate, relDay, greet, firstName, untilLabel, ago, waLink, publicUrl, WD, WDL, MON, dParts } = window.UI;

  const byStart = (a, b) => a.start_at.localeCompare(b.start_at);
  const mapBy = (arr) => Object.fromEntries(arr.map((x) => [x.id, x]));
  const hm = (iso, tz) => C.hmOf(iso, tz);
  const svcPhoto = (s) => s && (s.photo ? html`<img class="svc-img" src=${s.photo} alt="" loading="lazy" />` : html`<div class="svc-ph"><${Icon} n="scissors" s="l" /></div>`);

  function useShopData(ctx) {
    useStore();
    const id = ctx.shop.id;
    return {
      appts: S.rows('appointments', id), svcs: S.rows('services', id).sort((a, b) => a.sort - b.sort), clients: S.rows('clients', id),
      pays: S.rows('payments', id), blocks: S.rows('blocks', id), notes: S.rows('notifications', id), gallery: S.rows('gallery', id),
      wait: S.rows('waitlist', id)
    };
  }
  const first = (n) => String(n || '').split(' ')[0];
  const ddmm = (ymd) => ymd.split('-').reverse().slice(0, 2).join('/');
  const linkOf = (ctx) => 'https://' + publicUrl(ctx.profile.slug);

  /* Lista de espera (Salão completo): quem quer horário num dia cheio; avisar pelo WhatsApp com 1 toque. */
  function WaitlistCard({ ctx, D, date, title }) {
    const tz = ctx.shop.timezone, t = today(tz);
    const items = D.wait.filter((w) => ['waiting', 'notified'].includes(w.status) && w.date >= t && (!date || w.date === date)).sort((a, b) => (a.status === 'notified' ? -1 : 1) - (b.status === 'notified' ? -1 : 1) || a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at));
    if (!items.length) return null;
    const svcN = mapBy(D.svcs);
    const msg = (w) => `Olá ${first(w.name)}! Aqui é ${first(ctx.mine.display_name)} da ${ctx.shop.name}. ${w.slot_at ? `Abriu um horário dia ${ddmm(w.date)} às ${C.hmOf(w.slot_at, tz)}` : `Você está na nossa lista de espera do dia ${ddmm(w.date)}`}. Quer garantir? Reserve aqui: ${linkOf(ctx)}`;
    return html`<div class="card"><div class="card-h"><h2 class="t3">${title || 'Lista de espera'}</h2><span class="badge plain">${items.length}</span></div>
      <div class="list" style="margin-top:6px">${items.slice(0, 6).map((w) => html`<div class="li" style="cursor:default" key=${w.id}>
        <span class="main-t"><b>${w.name}</b><span>${ddmm(w.date)}${w.service_id && svcN[w.service_id] ? ' · ' + svcN[w.service_id].name : ''}${w.status === 'notified' ? html` · <span style="color:var(--acc-text);display:inline">vaga aberta${w.slot_at ? ' às ' + C.hmOf(w.slot_at, tz) : ''}</span>` : ''}</span></span>
        <a class="btn sec sm" href=${waLink(w.phone, msg(w))} target="_blank" rel="noopener" onClick=${() => w.status === 'waiting' && S.setWaitlist(w.id, 'notified')}><${Icon} n="message-circle" s="s" />Avisar</a>
        <button class="ibtn sm" aria-label=${'Tirar ' + w.name + ' da lista'} title="Tirar da lista" onClick=${() => { S.setWaitlist(w.id, 'removed'); toast('Removido da lista'); }}><${Icon} n="x" s="s" /></button></div>`)}</div></div>`;
  }

  /* Aniversariantes (Salão completo): hoje e próximos 7 dias, com mensagem pronta oferecendo horário. */
  function BirthdayCard({ ctx, D }) {
    const t = today(ctx.shop.timezone);
    const list = D.clients.map((c) => ({ c, in: c.anonymized ? false : C.birthdayIn(c.birthday, t, 7) })).filter((x) => x.in !== false).sort((a, b) => a.in - b.in);
    if (!list.length) return null;
    const msg = (c) => `Feliz aniversário, ${first(c.name)}! 🎉 A ${ctx.shop.name} quer comemorar com você: que tal um corte novo nesta semana? Escolha seu horário: ${linkOf(ctx)}`;
    return html`<div class="card"><div class="card-h"><h2 class="t3">Aniversariantes</h2><${Icon} n="heart" s="s" cls="acc" /></div>
      <div class="list" style="margin-top:6px">${list.slice(0, 6).map(({ c, in: d }) => html`<div class="li" style="cursor:default" key=${c.id}><${Avatar} name=${c.name} />
        <span class="main-t"><b>${c.name}</b><span>${d === 0 ? html`<span style="color:var(--acc-text);font-weight:700;display:inline">Hoje</span>` : d === 1 ? 'Amanhã' : `Em ${d} dias`} · ${c.birthday.split('-').reverse().join('/')}</span></span>
        ${c.phone && html`<a class="btn sec sm" href=${waLink(c.phone, msg(c))} target="_blank" rel="noopener"><${Icon} n="message-circle" s="s" />Parabéns</a>`}</div>`)}</div></div>`;
  }
  /* vagas livres sem sobreposição (para o indicador do dia) */
  function freeCount(prof, ymd, svcs, appts, blocks) {
    const dur = svcs.filter((s) => s.active).reduce((m, s) => Math.min(m, s.duration_min), 999);
    if (dur === 999) return null;
    const sl = C.availableSlots({ ymd, durationMin: dur, schedule: prof.schedule, appointments: appts, blocks, professionalId: prof.id, now: new Date() });
    let n = 0, last = 0; for (const s of sl) if (+new Date(s.start) >= last) { n++; last = +new Date(s.end); }
    return n;
  }

  /* =================================================================== INÍCIO */
  function Dashboard({ ctx, open, go }) {
    const D = useShopData(ctx); useNow(30000);
    const tz = ctx.shop.timezone, t = today(tz), me = ctx.mine;
    const svc = mapBy(D.svcs), cli = mapBy(D.clients);
    const todays = D.appts.filter((a) => C.ymdOf(a.start_at, tz) === t).sort(byStart);
    const live = todays.filter((a) => a.status !== 'cancelled');
    const next = D.appts.filter((a) => ['pending', 'confirmed'].includes(a.status) && +new Date(a.end_at) > Date.now()).sort(byStart)[0];
    // últimos 7 dias para as tendências
    const days = Array.from({ length: 7 }, (_, i) => C.addDays(t, i - 6));
    const fin7 = C.finance({ appointments: D.appts, payments: D.pays, services: D.svcs, from: days[0], to: t, tz });
    const realizedS = fin7.series.map((d) => d.realized);
    const countS = days.map((d) => D.appts.filter((a) => a.status !== 'cancelled' && C.ymdOf(a.start_at, tz) === d).length);
    const doneS = days.map((d) => D.appts.filter((a) => a.status === 'completed' && C.ymdOf(a.start_at, tz) === d).length);
    const delta = (arr) => { const a = arr[6], b = arr[5]; if (!b) return null; return Math.round(((a - b) / b) * 100); };
    const fin = { realized: realizedS[6], projected: C.finance({ appointments: D.appts, payments: D.pays, services: D.svcs, from: t, to: t, tz }).projected };
    const served = doneS[6];
    const free = freeCount(me, t, D.svcs, D.appts, D.blocks);
    const wins = C.workWindows(t, me.schedule); const z = C.zonedParts(new Date(), tz); const nowMin = z.hh * 60 + z.mm;
    const open_ = wins.some(([s, e]) => nowMin >= s && nowMin < e);
    const workMin = wins.reduce((m, [s, e]) => m + (e - s), 0);
    const bookedMin = live.filter((a) => a.professional_id === me.id).reduce((m, a) => m + (+new Date(a.end_at) - +new Date(a.start_at)) / 60000, 0);
    const occ = workMin ? Math.min(1, bookedMin / workMin) : 0;
    const slug = ctx.profile.slug;
    const steps = [
      { done: D.svcs.length > 0, label: 'Cadastre seu primeiro serviço', act: () => open('service', {}) },
      { done: !!ctx.profile.avatar && !!ctx.profile.bio, label: 'Complete seu perfil público', act: () => go('ajustes') },
      { done: D.appts.length > 0, label: 'Compartilhe seu link e receba a primeira reserva', act: () => copyLink(slug) }
    ];
    const setup = steps.some((s) => !s.done);
    const Delta = ({ v }) => (v == null ? html`<span class="delta">7 dias</span>` : html`<span class=${'delta ' + (v >= 0 ? 'up' : 'down')}>${v >= 0 ? '↑' : '↓'} ${Math.abs(v)}%</span>`);
    const nc = next && (cli[next.client_id] || {}), ns = next && (svc[next.service_id] || {});
    const started = next && +new Date(next.start_at) <= Date.now();
    const mins = next ? Math.max(0, Math.round((+new Date(next.start_at) - Date.now()) / 60000)) : 0;

    return html`<div class="page fadein">
      <div class="ph">
        <div><h1 class="t1">${greet(tz)}, ${firstName(me.display_name)}.</h1><p class="mut" style="margin-top:6px">${longDate(t)[0].toUpperCase() + longDate(t).slice(1)} · ${live.length ? `${live.length} ${live.length === 1 ? 'atendimento' : 'atendimentos'} hoje` : 'agenda livre hoje'}</p></div>
        <div class="row g8 wrap"><span class="pill">${open_ ? html`<i class="live"></i>Agenda aberta` : html`<i class="off"></i>Fora do expediente`}</span>
          <button class="btn pri" onClick=${() => open('newAppt', {})}><${Icon} n="plus" s="s" />Novo agendamento</button></div>
      </div>

      ${setup && html`<div class="card pad" style="margin-bottom:18px">
        <div class="row between"><h2 class="t3">Primeiros passos</h2><span class="xs mut">${steps.filter((s) => s.done).length}/3</span></div>
        <div class="meter"><i style=${`width:${(steps.filter((s) => s.done).length / 3) * 100}%`}></i></div>
        <div class="col g8" style="margin-top:12px">${steps.map((s) => html`<button class="li" style="padding:10px 0;border:0" onClick=${s.act} disabled=${s.done}>
          <span class="av s" style=${s.done ? 'background:var(--acc);color:var(--acc-ink)' : ''}><${Icon} n=${s.done ? 'check' : 'arrow-right'} s="s" /></span>
          <span class="main-t"><b style=${'white-space:normal;' + (s.done ? 'text-decoration:line-through;color:var(--mut)' : '')}>${s.label}</b></span></button>`)}</div></div>`}

      <div class="grid dash">
        <div class="stack">
          ${next ? html`<button class="ticket" onClick=${() => open('appt', { id: next.id })} aria-label=${`Próximo atendimento: ${nc.name}, ${ns.name}, ${hm(next.start_at, tz)}`}>
            <div class="tk-stub"><span class="tk-lbl">${started ? 'Agora' : 'Próximo'}</span><span class="tk-time">${hm(next.start_at, tz)}</span><span class="tk-day">${relDay(C.ymdOf(next.start_at, tz), tz)}</span></div>
            <div class="tk-body">
              <div class="row">${ns.photo ? html`<img class="tk-photo" src=${ns.photo} alt="" />` : html`<${Avatar} name=${nc.name} cls="l sq" />`}
                <div class="grow" style="min-width:0"><div class="t2 ellip">${nc.name}</div><div class="mut sm ellip">${ns.name} · ${ns.duration_min} min · <span class="num">${C.fmtBRL(next.price_cents)}</span></div></div></div>
              <div class="tk-foot"><span class="tk-cd"><${Ring} pct=${started ? 1 : 1 - Math.min(1, mins / 120)} size=${22} stroke=${3} label="Contagem" />${started ? 'em andamento' : untilLabel(next.start_at)}</span>
                <span class="row g4 sm mut">Abrir<${Icon} n="chevron-right" s="s" /></span></div>
            </div></button>`
          : html`<div class="card"><${Empty} icon="calendar-check" title="Nenhum atendimento por vir" text="Compartilhe seu link para os clientes reservarem direto na sua agenda." action=${html`<button class="btn pri" onClick=${() => copyLink(slug)}><${Icon} n="link" s="s" />Copiar meu link</button>`} /></div>`}

          <div class="grid g2 kpis">
            <div class="card kpi"><div class="kh"><span class="lbl">Agendamentos</span><${Delta} v=${delta(countS)} /></div><span class="v num">${live.length}</span><${Spark} values=${countS} label="Agendamentos nos últimos 7 dias" /></div>
            <div class="card kpi"><div class="kh"><span class="lbl">Recebido</span><${Delta} v=${delta(realizedS)} /></div><span class="v num">${C.fmtBRL(fin.realized)}</span><${Spark} values=${realizedS} label="Recebido nos últimos 7 dias" />${fin.projected > 0 && html`<span class="xs acc">+${C.fmtBRL(fin.projected)} previsto</span>`}</div>
            <div class="card kpi"><div class="kh"><span class="lbl">Ocupação</span><${Ring} pct=${occ} size=${30} stroke=${4} label=${`Ocupação ${Math.round(occ * 100)}%`} /></div><span class="v num">${Math.round(occ * 100)}%</span>
              <span class="d">${free == null ? 'Cadastre serviços' : `${free} ${free === 1 ? 'horário livre' : 'horários livres'}`}</span><div class="meter"><i style=${`width:${occ * 100}%`}></i></div></div>
            <div class="card kpi"><div class="kh"><span class="lbl">Atendidos</span><${Delta} v=${delta(doneS)} /></div><span class="v num">${served}</span><${Spark} values=${doneS} label="Clientes atendidos nos últimos 7 dias" /></div>
          </div>

          <div class="card">
            <div class="card-h"><h2 class="t3">Agenda de hoje</h2><a class="btn ghost sm" href="#agenda">Ver agenda<${Icon} n="chevron-right" s="s" /></a></div>
            ${todays.length ? html`<div class="list" style="margin-top:8px">${todays.map((a) => html`<button class="li" key=${a.id} onClick=${() => open('appt', { id: a.id })} style=${a.status === 'cancelled' ? 'opacity:.55' : ''}>
              <span class="time num">${hm(a.start_at, tz)}</span><${Avatar} name=${(cli[a.client_id] || {}).name} />
              <span class="main-t"><b>${(cli[a.client_id] || {}).name}</b><span>${(svc[a.service_id] || {}).name}</span></span>
              <span class="col" style="align-items:flex-end;gap:4px"><span class="num sm" style="font-weight:600">${C.priceText(a.price_cents, C.isOpenSvc(svc[a.service_id]))}</span><${Status} s=${a.status} /></span></button>`)}</div>`
            : html`<${Empty} icon="coffee" title="Dia tranquilo" text="Nenhuma reserva para hoje ainda." />`}
          </div>
        </div>

        <div class="stack">
          <div><h2 class="t3" style="margin-bottom:10px">Ações rápidas</h2>
            <div class="qa">${[['calendar-plus', 'Novo agendamento', () => open('newAppt', {})], ['share-2', 'Compartilhar link', () => open('share', {})], ['ban', 'Bloquear horário', () => open('block', {})], ['scissors', 'Novo serviço', () => open('service', {})]]
              .map(([i, l, f]) => html`<button onClick=${f}><span class="qi"><${Icon} n=${i} s="s" /></span>${l}</button>`)}</div></div>
          <div class="bizcard">
            <div class="row g8"><${Avatar} src=${ctx.profile.avatar} name=${me.display_name} /><div style="min-width:0"><b class="ellip" style="display:block">${me.display_name}</b><span class="xs mut">${ctx.shop.name}</span></div></div>
            <p class="mut sm" style="margin:14px 0 12px;max-width:30ch">Seu link de agendamento. O cliente escolhe o corte e reserva sem instalar nada.</p>
            <div class="row g8"><span class="kbd grow ellip" style="padding:10px 12px;background:var(--bg2)">${publicUrl(slug)}</span>
              <button class="ibtn" aria-label="Copiar link" onClick=${() => copyLink(slug)}><${Icon} n="copy" /></button></div>
            <div class="row g8" style="margin-top:12px"><a class="btn sec sm grow" href=${'#b-' + slug}><${Icon} n="eye" s="s" />Ver página</a><button class="btn sec sm grow" onClick=${() => open('share', {})}><${Icon} n="share-2" s="s" />Compartilhar</button></div>
          </div>
          ${C.can(ctx.shop, 'espera') && html`<${WaitlistCard} ctx=${ctx} D=${D} />`}
          ${C.can(ctx.shop, 'aniversario') && html`<${BirthdayCard} ctx=${ctx} D=${D} />`}
          ${D.notes.filter((n) => !n.read_at).length > 0 && html`<a class="card pad row g8 link" href="#notificacoes" style="text-decoration:none"><span class="qi" style="width:38px;height:38px;border-radius:12px;display:grid;place-items:center;background:color-mix(in srgb,var(--acc) 15%,transparent);color:var(--acc)"><${Icon} n="bell-ring" s="s" /></span>
            <span class="grow"><b class="sm">${D.notes.filter((n) => !n.read_at).length === 1 ? '1 notificação nova' : `${D.notes.filter((n) => !n.read_at).length} notificações novas`}</b><span class="xs mut" style="display:block">${(D.notes.filter((n) => !n.read_at).sort((a, b) => b.created_at.localeCompare(a.created_at))[0] || {}).body}</span></span><${Icon} n="chevron-right" s="s" /></a>`}
        </div>
      </div>
    </div>`;
  }

  /* =================================================================== AGENDA */
  function Agenda({ ctx, open }) {
    const D = useShopData(ctx); useNow(60000);
    const tz = ctx.shop.timezone, t = today(tz);
    const [view, setView] = useState('day');
    const [date, setDate] = useState(t);
    const [pid, setPid] = useState(ctx.mine.id);
    const prof = ctx.pros.find((p) => p.id === pid) || ctx.mine;
    const svc = mapBy(D.svcs), cli = mapBy(D.clients);
    const mine = D.appts.filter((a) => a.professional_id === prof.id);
    const step = view === 'day' ? 1 : view === 'week' ? 7 : 0;
    const move = (dir) => { haptic(); if (view === 'month') { const { y, m } = dParts(date); const nd = new Date(Date.UTC(y, m - 1 + dir, 1)); setDate(`${nd.getUTCFullYear()}-${C.pad(nd.getUTCMonth() + 1)}-01`); } else setDate(C.addDays(date, dir * step)); };
    const weekStart = C.addDays(date, -C.weekdayOf(date));
    const { y, m } = dParts(date);
    const title = view === 'month' ? `${MON[m - 1][0].toUpperCase() + MON[m - 1].slice(1)} ${y}` : view === 'week' ? `${shortDate(weekStart)} – ${shortDate(C.addDays(weekStart, 6))}` : relDay(date, tz);
    const dayAppts = mine.filter((a) => C.ymdOf(a.start_at, tz) === date).sort(byStart);
    const dayTotal = dayAppts.filter((a) => a.status !== 'cancelled').reduce((s, a) => s + a.price_cents, 0);

    return html`<div class="page fadein">
      <div class="ph">
        <div><h1 class="t1">Agenda</h1><p class="mut">Disponibilidade calculada pela duração de cada serviço.</p></div>
        <div class="row g8 wrap">
          <button class="btn sec" onClick=${() => open('block', { date, pid: prof.id })}><${Icon} n="ban" s="s" />Bloquear</button>
          <button class="btn pri" onClick=${() => open('newAppt', { date, pid: prof.id })}><${Icon} n="plus" s="s" />Novo</button>
        </div>
      </div>
      <div class="row between wrap g8" style="margin-bottom:16px">
        <${Seg} label="Visualização" value=${view} onChange=${setView} options=${[{ value: 'day', label: 'Dia' }, { value: 'week', label: 'Semana' }, { value: 'month', label: 'Mês' }]} />
        ${ctx.pros.length > 1 && html`<select class="inp" style="width:auto;min-height:40px" value=${pid} onChange=${(e) => setPid(e.target.value)} aria-label="Profissional">${ctx.pros.map((p) => html`<option value=${p.id}>${p.display_name}</option>`)}</select>`}
      </div>
      <div class="card pad" style="margin-bottom:16px">
        <div class="row between">
          <button class="ibtn sm" aria-label="Anterior" onClick=${() => move(-1)}><${Icon} n="chevron-left" /></button>
          <div class="row g8"><b class="t3">${title}</b>${date !== t && html`<button class="btn ghost sm" onClick=${() => setDate(t)}>Hoje</button>`}</div>
          <button class="ibtn sm" aria-label="Próximo" onClick=${() => move(1)}><${Icon} n="chevron-right" /></button>
        </div>
        ${view === 'day' && html`<div style="margin-top:12px"><${DateStrip} value=${date} onChange=${setDate} start=${weekStart} days=${7} tz=${tz} markFn=${(d) => mine.some((a) => a.status !== 'cancelled' && C.ymdOf(a.start_at, tz) === d)} /></div>`}
      </div>
      ${view === 'day' && html`<div class="row between" style="margin-bottom:12px"><b>${window.UI.cap(longDate(date))}</b><span class="sm mut num">${dayAppts.filter((a) => a.status !== 'cancelled').length} atend. · ${C.fmtBRL(dayTotal)}</span></div>
        <${DayTimeline} date=${date} tz=${tz} prof=${prof} appts=${dayAppts} allAppts=${D.appts} blocks=${D.blocks} svcs=${D.svcs} svc=${svc} cli=${cli} open=${open} />
        ${C.can(ctx.shop, 'espera') ? html`<div style="margin-top:16px"><${WaitlistCard} ctx=${ctx} D=${D} date=${date} title="Lista de espera deste dia" /></div>` : ''}`}
      ${view === 'week' && html`<${Week} start=${weekStart} tz=${tz} appts=${mine} svc=${svc} cli=${cli} open=${open} pick=${(d) => { setDate(d); setView('day'); }} prof=${prof} />`}
      ${view === 'month' && html`<${Month} date=${date} tz=${tz} appts=${mine} prof=${prof} pick=${(d) => { setDate(d); setView('day'); }} />`}
    </div>`;
  }

  function DayTimeline({ date, tz, prof, appts, allAppts, blocks, svcs, svc, cli, open }) {
    const wins = C.workWindows(date, prof.schedule);
    const toM = (iso) => { const z = C.zonedParts(iso, tz); return C.ymdOf(iso, tz) === date ? z.hh * 60 + z.mm : (iso < date ? 0 : 1440); };
    const dayBlocks = blocks.filter((b) => (!b.professional_id || b.professional_id === prof.id) && C.ymdOf(b.start_at, tz) <= date && C.ymdOf(b.end_at, tz) >= date);
    const busy = [...appts.filter((a) => a.status !== 'cancelled').map((a) => [toM(a.start_at), toM(a.end_at)]), ...dayBlocks.map((b) => [toM(b.start_at), toM(b.end_at)])].sort((a, b) => a[0] - b[0]);
    const minDur = svcs.filter((s) => s.active).reduce((m, s) => Math.min(m, s.duration_min), 30);
    const free = [];
    for (const [ws, we] of wins) {
      let cur = ws;
      for (const [bs, be] of busy) { if (be <= cur || bs >= we) continue; if (bs > cur) free.push([cur, Math.min(bs, we)]); cur = Math.max(cur, be); }
      if (cur < we) free.push([cur, we]);
    }
    const isToday = date === today(tz); const z = C.zonedParts(new Date(), tz); const nowM = z.hh * 60 + z.mm;
    const items = [
      ...appts.map((a) => ({ m: toM(a.start_at), k: 'a', a })),
      ...dayBlocks.map((b) => ({ m: Math.max(toM(b.start_at), 0), k: 'b', b })),
      ...free.filter(([s, e]) => e - s >= minDur && (!isToday || e > nowM)).map(([s, e]) => ({ m: isToday ? Math.max(s, Math.ceil(nowM / 15) * 15) : s, e, k: 'f' }))
    ].filter((x) => x.k !== 'f' || x.e - x.m >= minDur).sort((a, b) => a.m - b.m || (a.k === 'a' ? -1 : 1));
    if (isToday && wins.length) items.push({ m: nowM, k: 'now' }), items.sort((a, b) => a.m - b.m || (a.k === 'now' ? -1 : 0));
    if (!wins.length && !appts.length) return html`<div class="card"><${Empty} icon="coffee" title="Dia de folga" text="Sem expediente configurado para esta data. Ajuste em Ajustes › Horários." /></div>`;
    return html`<div class="tl">${items.map((it) => {
      if (it.k === 'now') return html`<div class="tl-now" key="now"><span class="num">${C.fromMin(it.m)}</span> agora</div>`;
      if (it.k === 'a') { const a = it.a, c = cli[a.client_id] || {}, s = svc[a.service_id] || {};
        return html`<div class=${'tl-row s-' + a.status} key=${a.id}><span class="tl-time">${hm(a.start_at, tz)}</span>
          <button class=${'tl-card ' + a.status} onClick=${() => open('appt', { id: a.id })}>
            <${Avatar} name=${c.name} /><span class="grow" style="min-width:0"><b class="ellip" style="display:block">${c.name}</b><span class="sm mut ellip" style="display:block">${s.name} · ${hm(a.start_at, tz)}–${hm(a.end_at, tz)}</span></span>
            <span class="col" style="align-items:flex-end;gap:4px"><span class="num sm" style="font-weight:600">${C.priceText(a.price_cents, C.isOpenSvc(s))}</span><${Status} s=${a.status} /></span></button></div>`; }
      if (it.k === 'b') return html`<div class="tl-row block" key=${it.b.id}><span class="tl-time">${C.ymdOf(it.b.start_at, tz) < date ? '00:00' : hm(it.b.start_at, tz)}</span>
        <div class="tl-block"><span class="row g8"><${Icon} n="ban" s="s" />${it.b.reason || 'Horário bloqueado'} · até ${C.ymdOf(it.b.end_at, tz) > date ? 'fim do dia' : hm(it.b.end_at, tz)}</span>
        <button class="btn ghost sm" onClick=${() => { try { S.remove('blocks', it.b.id); toast('Bloqueio removido'); } catch (e) { fail(e); } }}>Liberar</button></div></div>`;
      return html`<div class="tl-row free" key=${'f' + it.m}><span class="tl-time">${C.fromMin(it.m)}</span>
        <button class="tl-free" onClick=${() => open('newAppt', { date, time: C.fromMin(it.m), pid: prof.id })}><span>Livre até <span class="num">${C.fromMin(it.e)}</span></span><span class="row g4 sm"><${Icon} n="plus" s="s" />Agendar</span></button></div>`;
    })}</div>`;
  }

  function Week({ start, tz, appts, svc, cli, open, pick, prof }) {
    const t = today(tz);
    return html`<div class="wk">${Array.from({ length: 7 }, (_, i) => C.addDays(start, i)).map((d) => {
      const list = appts.filter((a) => C.ymdOf(a.start_at, tz) === d && a.status !== 'cancelled').sort(byStart);
      const off = !C.workWindows(d, prof.schedule).length;
      return html`<div class="wk-col" key=${d}>
        <button class=${'wk-h ' + (d === t ? 'today' : '')} onClick=${() => pick(d)}><span class="xs mut" style="text-transform:uppercase;font-weight:600">${WD[C.weekdayOf(d)]}</span><div class="row between"><b class="t3 num">${dParts(d).d}</b><span class="xs mut">${off ? 'folga' : list.length + ' atend.'}</span></div></button>
        ${list.map((a) => html`<button class=${'wk-ap ' + a.status} key=${a.id} onClick=${() => open('appt', { id: a.id })}><b class="num">${hm(a.start_at, tz)}</b> ${firstName((cli[a.client_id] || {}).name)}<div class="mut ellip">${(svc[a.service_id] || {}).name}</div></button>`)}
      </div>`; })}</div>`;
  }

  function Month({ date, tz, appts, prof, pick }) {
    const { y, m } = dParts(date); const first = `${y}-${C.pad(m)}-01`; const start = C.addDays(first, -C.weekdayOf(first)); const t = today(tz);
    const counts = {}; for (const a of appts) if (a.status !== 'cancelled') { const d = C.ymdOf(a.start_at, tz); counts[d] = (counts[d] || 0) + 1; }
    const max = Math.max(1, ...Object.values(counts));
    return html`<div class="card pad"><div class="mo">
      ${WD.map((w) => html`<div class="mo-wd">${w}</div>`)}
      ${Array.from({ length: 42 }, (_, i) => C.addDays(start, i)).map((d) => { const n = counts[d] || 0; const out = dParts(d).m !== m; const off = !C.workWindows(d, prof.schedule).length;
        return html`<button class=${'mo-d ' + (out ? 'out ' : '') + (d === t ? 'today' : '')} key=${d} onClick=${() => pick(d)} aria-label=${`${longDate(d)}: ${n} atendimentos`}>
          <span class="n">${dParts(d).d}</span>${n ? html`<span><span class="c num">${n}</span><div class="mo-bar" style=${`width:${Math.max(18, (n / max) * 100)}%`}></div></span>` : off ? html`<span class="xs mut2">folga</span>` : ''}</button>`; })}
    </div></div>`;
  }

  /* ---------- Detalhe do agendamento ---------- */
  function ApptSheet({ ctx, id, onClose, open }) {
    const D = useShopData(ctx);
    const a = D.appts.find((x) => x.id === id);
    const [mode, setMode] = useState(null);
    const [amount, setAmount] = useState(''); const [method, setMethod] = useState('pix');
    const [rDate, setRDate] = useState(''); const [rSlot, setRSlot] = useState(null);
    const [confirm, setConfirm] = useState(null);
    if (!a) return html`<${Sheet} title="Agendamento" onClose=${onClose}><${Empty} title="Agendamento não encontrado" /></${Sheet}>`;
    const tz = ctx.shop.timezone, c = D.clients.find((x) => x.id === a.client_id) || {}, s = D.svcs.find((x) => x.id === a.service_id) || {}, p = ctx.pros.find((x) => x.id === a.professional_id) || {};
    const pays = D.pays.filter((x) => x.appointment_id === a.id && !x.voided);
    const ymd = C.ymdOf(a.start_at, tz);
    const act = (fn, msg) => { try { fn(); haptic(); toast(msg); } catch (e) { fail(e); } };
    const startPay = () => { setAmount(a.price_cents ? (a.price_cents / 100).toFixed(2).replace('.', ',') : ''); setMode('pay'); };
    const slots = mode === 'move' && rDate ? C.availableSlots({ ymd: rDate, durationMin: s.duration_min, schedule: { ...p.schedule, minAdvanceMin: 0 }, appointments: D.appts, blocks: D.blocks, professionalId: p.id, now: new Date(), ignoreId: a.id }) : [];
    const open_ = ['pending', 'confirmed'].includes(a.status);
    return html`<${Sheet} title="Agendamento" onClose=${onClose}>
      <div class="row" style="margin-bottom:16px"><${Avatar} name=${c.name} cls="l" /><div class="grow"><div class="t2">${c.name}</div>
        ${c.phone && html`<a class="sm acc" href=${waLink(c.phone, `Olá ${firstName(c.name)}, aqui é ${p.display_name}.`)} target="_blank" rel="noopener">${C.formatPhoneBR(c.phone)} · WhatsApp</a>`}</div><${Status} s=${a.status} /></div>
      <dl class="kv" style="border:1px solid var(--ln);border-radius:14px;margin:0">
        <dt>Serviço</dt><dd>${s.name}</dd><dt>Quando</dt><dd class="num">${relDay(ymd, tz)}, ${hm(a.start_at, tz)}–${hm(a.end_at, tz)}</dd>
        <dt>Profissional</dt><dd>${p.display_name}</dd><dt>Valor</dt><dd class="num">${C.priceText(a.price_cents, C.isOpenSvc(s))}</dd><dt>Origem</dt><dd>${a.source === 'public' ? 'Link público' : 'Manual'}</dd>
        ${pays.map((x) => html`<dt>Pago · ${{ pix: 'PIX', dinheiro: 'Dinheiro', cartao: 'Cartão' }[x.method]}</dt><dd class="num">${C.fmtBRL(x.amount_cents)} <button class="btn ghost sm" onClick=${() => act(() => S.voidPayment(x.id), 'Pagamento estornado')}>Estornar</button></dd>`)}
      </dl>
      ${a.note && html`<div class="callout" style="margin-top:12px"><${Icon} n="message-circle" s="s" /><span><b>O cliente pediu:</b> ${a.note}</span></div>`}
      ${C.isOpenSvc(s) && !a.price_cents && !pays.length && open_ && html`<p class="xs mut2" style="margin:8px 0 0">Horário livre: combine o valor com o cliente e registre em Receber.</p>`}
      ${c.notes && html`<div class="callout" style="margin-top:12px"><${Icon} n="info" s="s" /><span>${c.notes}</span></div>`}

      ${mode === 'pay' && html`<div class="card pad stack-s" style="margin-top:16px;background:var(--bg2)">
        <b>Registrar pagamento</b>
        <${Input} label="Valor recebido (R$)" inputmode="decimal" value=${amount} onInput=${setAmount} />
        <${Seg} label="Forma de pagamento" value=${method} onChange=${setMethod} options=${[{ value: 'pix', label: 'PIX' }, { value: 'dinheiro', label: 'Dinheiro' }, { value: 'cartao', label: 'Cartão' }]} />
        <p class="hint" style="margin:0">Registro manual: o AgendCort não processa pagamentos.</p>
        <div class="row g8"><button class="btn sec" onClick=${() => setMode(null)}>Voltar</button><button class="btn pri grow" onClick=${() => act(() => { S.addPayment(a.id, { amount_cents: C.parseBRL(amount), method }); setMode(null); }, 'Atendimento concluído')}>Confirmar recebimento</button></div></div>`}

      ${mode === 'move' && html`<div class="card pad stack-s" style="margin-top:16px;background:var(--bg2)">
        <b>Reagendar</b>
        <${DateStrip} value=${rDate} onChange=${(d) => { setRDate(d); setRSlot(null); }} start=${today(tz)} days=${21} tz=${tz} disabledFn=${(d) => !C.workWindows(d, p.schedule).length} />
        ${rDate && (slots.length ? html`<div class="slots">${slots.map((x) => html`<button class="slot" aria-pressed=${rSlot === x.start} onClick=${() => setRSlot(x.start)}>${x.label}</button>`)}</div>` : html`<p class="mut sm">Sem horários livres nesta data.</p>`)}
        <div class="row g8"><button class="btn sec" onClick=${() => setMode(null)}>Voltar</button><button class="btn pri grow" disabled=${!rSlot} onClick=${() => { try { S.rescheduleShop(a.id, rSlot).then(() => { toast('Reagendado'); setMode(null); }, fail); } catch (e) { fail(e); } }}>Salvar novo horário</button></div></div>`}

      ${!mode && html`<div class="grid g2" style="margin-top:18px">
        ${a.status === 'pending' && html`<button class="btn pri" onClick=${() => act(() => S.setStatus(a.id, 'confirmed'), 'Confirmado')}><${Icon} n="check" s="s" />Confirmar</button>`}
        ${(open_ || a.status === 'no_show') && html`<button class=${'btn ' + (a.status === 'pending' ? 'sec' : 'pri')} onClick=${startPay}><${Icon} n="wallet" s="s" />Concluir e receber</button>`}
        ${a.status === 'completed' && !pays.length && html`<button class="btn pri" onClick=${startPay}><${Icon} n="wallet" s="s" />Registrar pagamento</button>`}
        ${open_ && html`<button class="btn sec" onClick=${() => { setRDate(ymd); setMode('move'); }}><${Icon} n="calendar-clock" s="s" />Reagendar</button>`}
        ${open_ && +new Date(a.start_at) < Date.now() && html`<button class="btn sec" onClick=${() => act(() => S.setStatus(a.id, 'no_show'), 'Marcado como não compareceu')}><${Icon} n="user-x" s="s" />Não compareceu</button>`}
        ${open_ && html`<button class="btn dan" onClick=${() => setConfirm(true)}><${Icon} n="calendar-x" s="s" />Cancelar</button>`}
        ${a.status === 'cancelled' && html`<p class="mut sm" style="grid-column:1/-1;margin:0">Cancelado ${a.cancelled_by === 'client' ? 'pelo cliente' : 'pela barbearia'}${a.cancelled_at ? ' ' + ago(a.cancelled_at) : ''}. Não entra no faturamento.</p>`}
        <button class="btn ghost" onClick=${() => open('client', { id: c.id })}><${Icon} n="user" s="s" />Ficha do cliente</button>
      </div>`}
      ${confirm && html`<${Confirm} title="Cancelar agendamento?" text=${`O horário de ${firstName(c.name)} fica livre na hora para outros clientes.`} okLabel="Cancelar horário" danger onOk=${() => { S.setStatus(a.id, 'cancelled'); toast('Agendamento cancelado'); }} onClose=${() => setConfirm(null)} />`}
    </${Sheet}>`;
  }

  /* ---------- Novo agendamento (pelo barbeiro) ---------- */
  function NewApptSheet({ ctx, date, time, pid, onClose }) {
    const D = useShopData(ctx); const tz = ctx.shop.timezone;
    const actives = D.svcs.filter((s) => s.active);
    const [f, setF] = useState({ pid: pid || ctx.mine.id, sid: (actives[0] || {}).id || '', date: date || today(tz), slot: null, outside: false, time: time || '', clientId: '', name: '', phone: '', q: '' });
    const set = (k, v) => setF((o) => ({ ...o, [k]: v }));
    const prof = ctx.pros.find((p) => p.id === f.pid) || ctx.mine; const svc = actives.find((s) => s.id === f.sid);
    // o barbeiro pode encaixar sem a antecedência mínima exigida dos clientes
    const slots = svc ? C.availableSlots({ ymd: f.date, durationMin: svc.duration_min, schedule: { ...prof.schedule, minAdvanceMin: 0 }, appointments: D.appts, blocks: D.blocks, professionalId: prof.id, now: new Date() }) : [];
    useEffect(() => { if (time && !f.slot) { const s = slots.find((x) => x.label === time); if (s) set('slot', s.start); else setF((o) => ({ ...o, outside: true })); } }, []);
    const qDigits = f.q.replace(/\D/g, '');
    const matches = f.q.length > 1 ? D.clients.filter((c) => !c.anonymized && (c.name.toLowerCase().includes(f.q.toLowerCase()) || (qDigits.length >= 3 && c.phone.includes(qDigits)))).slice(0, 5) : [];
    const chosen = D.clients.find((c) => c.id === f.clientId);
    const [busy, setBusy] = useState(false);
    const submit = async () => {
      setBusy(true);
      try {
        const start = f.outside ? (f.time ? C.zonedToUtc(f.date, f.time, tz).toISOString() : null) : f.slot;
        if (!start) throw new Error('Escolha um horário.');
        await S.createManual({ shop_id: ctx.shop.id, professional_id: prof.id, service_id: f.sid, start_at: start, client_id: f.clientId, name: f.name, phone: f.phone, allowOutside: f.outside });
        toast('Agendamento criado'); haptic(); onClose();
      } catch (e) { fail(e); setBusy(false); }
    };
    if (!actives.length) return html`<${Sheet} title="Novo agendamento" onClose=${onClose}><${Empty} icon="scissors" title="Cadastre um serviço primeiro" text="A duração do serviço define os horários possíveis." /></${Sheet}>`;
    return html`<${Sheet} title="Novo agendamento" onClose=${onClose} footer=${html`<button class="btn sec" onClick=${onClose}>Cancelar</button><button class="btn pri" disabled=${busy} onClick=${submit}>${busy ? html`<span class="spin"></span>` : 'Agendar'}</button>`}>
      <div class="stack">
        ${chosen ? html`<div class="row card pad" style="background:var(--bg2)"><${Avatar} name=${chosen.name} /><div class="grow"><b>${chosen.name}</b><div class="sm mut">${C.formatPhoneBR(chosen.phone)}</div></div><button class="btn ghost sm" onClick=${() => set('clientId', '')}>Trocar</button></div>`
        : html`<div class="stack-s"><${Input} label="Cliente" placeholder="Buscar por nome ou telefone" value=${f.q} onInput=${(v) => { set('q', v); set('name', v); }} />
            ${matches.length > 0 && html`<div class="card list">${matches.map((c) => html`<button class="li" onClick=${() => set('clientId', c.id)}><${Avatar} name=${c.name} cls="s" /><span class="main-t"><b>${c.name}</b><span>${C.formatPhoneBR(c.phone)}</span></span></button>`)}</div>`}
            ${!matches.length && f.q.length > 1 && html`<${PhoneInput} label="Telefone do novo cliente" value=${f.phone} onInput=${(v) => set('phone', v)} />`}</div>`}
        <div class="f2">
          <${Select} label="Serviço" value=${f.sid} onChange=${(v) => { set('sid', v); set('slot', null); }} options=${actives.map((s) => ({ value: s.id, label: `${s.name} · ${s.duration_min} min · ${C.fmtBRL(s.price_cents)}` }))} />
          ${ctx.pros.length > 1 ? html`<${Select} label="Profissional" value=${f.pid} onChange=${(v) => { set('pid', v); set('slot', null); }} options=${ctx.pros.map((p) => ({ value: p.id, label: p.display_name }))} />` : html`<${Input} label="Data" type="date" value=${f.date} onInput=${(v) => { set('date', v); set('slot', null); }} />`}
        </div>
        ${ctx.pros.length > 1 && html`<${Input} label="Data" type="date" value=${f.date} onInput=${(v) => { set('date', v); set('slot', null); }} />`}
        <div class="row between"><span class="flabel">Horário</span><label class="row g8 sm mut">Encaixe fora da grade <${Switch} checked=${f.outside} onChange=${(v) => set('outside', v)} label="Encaixe" /></label></div>
        ${f.outside ? html`<${Input} label="Horário do encaixe" type="time" step="300" value=${f.time} onInput=${(v) => set('time', v)} hint="Conflitos com outros atendimentos continuam bloqueados." />`
          : slots.length ? html`<div class="slots">${slots.map((x) => html`<button class="slot" aria-pressed=${f.slot === x.start} onClick=${() => set('slot', x.start)}>${x.label}</button>`)}</div>` : html`<p class="mut sm" style="margin:0">Sem horários livres nessa data para este serviço.</p>`}
      </div></${Sheet}>`;
  }

  /* ---------- Bloquear horário ---------- */
  function BlockSheet({ ctx, date, pid, onClose }) {
    const tz = ctx.shop.timezone;
    const [f, setF] = useState({ pid: pid || ctx.mine.id, date: date || today(tz), to: date || today(tz), all: false, start: '12:00', end: '13:00', reason: '' });
    const set = (k, v) => setF((o) => ({ ...o, [k]: v }));
    const save = () => {
      try {
        const s = f.all ? C.zonedToUtc(f.date, '00:00', tz) : C.zonedToUtc(f.date, f.start, tz);
        const e = f.all ? C.zonedToUtc(C.addDays(f.to < f.date ? f.date : f.to, 1), '00:00', tz) : C.zonedToUtc(f.date, f.end, tz);
        if (+e <= +s) throw new Error('O fim precisa ser depois do início.');
        S.addBlock({ shop_id: ctx.shop.id, professional_id: f.pid === 'all' ? null : f.pid, start_at: s.toISOString(), end_at: e.toISOString(), reason: f.reason.trim() });
        toast('Horário bloqueado'); haptic(); onClose();
      } catch (e) { fail(e); }
    };
    return html`<${Sheet} title="Bloquear horário" onClose=${onClose} footer=${html`<button class="btn sec" onClick=${onClose}>Cancelar</button><button class="btn pri" onClick=${save}>Bloquear</button>`}>
      <div class="stack">
        ${ctx.pros.length > 1 && html`<${Select} label="Para quem" value=${f.pid} onChange=${(v) => set('pid', v)} options=${[{ value: 'all', label: 'Barbearia inteira' }, ...ctx.pros.map((p) => ({ value: p.id, label: p.display_name }))]} />`}
        <div class="row between"><span>Dia inteiro (ou vários dias)</span><${Switch} checked=${f.all} onChange=${(v) => set('all', v)} label="Dia inteiro" /></div>
        <div class="f2"><${Input} label=${f.all ? 'De' : 'Data'} type="date" value=${f.date} onInput=${(v) => set('date', v)} />
          ${f.all ? html`<${Input} label="Até" type="date" value=${f.to} onInput=${(v) => set('to', v)} />` : html`<div class="f2" style="grid-template-columns:1fr 1fr"><${Input} label="Início" type="time" value=${f.start} onInput=${(v) => set('start', v)} /><${Input} label="Fim" type="time" value=${f.end} onInput=${(v) => set('end', v)} /></div>`}</div>
        <${Input} label="Motivo (opcional)" placeholder="Ex.: almoço, curso, médico" value=${f.reason} onInput=${(v) => set('reason', v)} />
        <p class="hint" style="margin:0">Agendamentos já existentes não são removidos. O período some na hora da página pública.</p>
      </div></${Sheet}>`;
  }

  /* =================================================================== SERVIÇOS */
  /* Horário livre: um "serviço" especial em que o cliente só reserva o tempo e conta o que quer fazer. */
  function OpenSlotCard({ ctx, D }) {
    const s = D.svcs.find(C.isOpenSvc);
    const on = !!(s && s.active);
    const save = (patch) => {
      try {
        if (s) S.update('services', s.id, patch);
        else S.insert('services', { shop_id: ctx.shop.id, name: 'Outro corte (combinar)', category: C.OPEN_CAT, price_cents: 0, duration_min: 30, active: true,
          description: 'Não achou o corte na lista? Reserve o horário e conte o que você quer. O valor é combinado com o barbeiro.', photo: '', sort: 999, ...patch });
        toast(patch.active === false ? 'Horário livre desativado' : 'Horário livre salvo'); haptic();
      } catch (e) { fail(e); }
    };
    return html`<div class="card pad open-slot" style="margin-bottom:16px">
      <div class="row g12" style="align-items:flex-start"><span class="lock-ic"><${Icon} n="calendar-clock" s="s" /></span>
        <div class="grow"><b>Horário livre</b><p class="sm mut" style="margin:2px 0 0">O cliente reserva só o horário para um corte que não está na sua tabela e escreve o que quer. O valor fica <b>a combinar</b>.</p></div>
        <${Switch} checked=${on} label="Aceitar horário livre" onChange=${(v) => save({ active: v })} /></div>
      ${on && html`<div class="row g8 wrap" style="margin-top:12px;padding-left:48px"><span class="sm mut">Tempo reservado</span>
        ${[30, 45, 60, 90].map((m) => html`<button class="chip" aria-pressed=${s.duration_min === m} onClick=${() => save({ duration_min: m })}>${m < 60 ? m + ' min' : m === 60 ? '1h' : '1h30'}</button>`)}</div>`}
    </div>`;
  }

  function Services({ ctx, open }) {
    const D = useShopData(ctx);
    const regular = D.svcs.filter((s) => !C.isOpenSvc(s));
    const cats = [...new Set(regular.map((s) => s.category))];
    const [cat, setCat] = useState('Todos');
    const list = regular.filter((s) => cat === 'Todos' || s.category === cat);
    const move = (i, dir) => { const ids = D.svcs.map((s) => s.id); const a = ids.indexOf(list[i].id), b = ids.indexOf((list[i + dir] || {}).id); if (b < 0) return; [ids[a], ids[b]] = [ids[b], ids[a]]; try { S.reorderServices(ctx.shop.id, ids); haptic(); } catch (e) { fail(e); } };
    return html`<div class="page fadein">
      <div class="ph"><div><h1 class="t1">Serviços</h1><p class="mut">O que aparece na sua página, na ordem que você definir.</p></div>
        <button class="btn pri" onClick=${() => open('service', {})}><${Icon} n="plus" s="s" />Novo serviço</button></div>
      <${OpenSlotCard} ctx=${ctx} D=${D} />
      ${regular.length > 0 && html`<div class="chips" style="margin-bottom:16px" role="group" aria-label="Categorias">${['Todos', ...cats].map((c) => html`<button class="chip" aria-pressed=${cat === c} onClick=${() => setCat(c)}>${c}</button>`)}</div>`}
      ${!regular.length ? html`<div class="card"><${Empty} icon="scissors" title="Seu catálogo está vazio" text="Adicione cortes, barba e combos com foto, preço e duração. A duração define os horários livres." action=${html`<button class="btn pri" onClick=${() => open('service', {})}>Cadastrar primeiro serviço</button>`} /></div>`
      : html`<div class="grid g2c">${list.map((s, i) => html`<div class=${'card svc ' + (s.active ? '' : 'off')} key=${s.id}>
          ${svcPhoto(s)}
          <button class="grow col g4" style="background:none;border:0;text-align:left;color:inherit;cursor:pointer;padding:0" onClick=${() => open('service', { id: s.id })}>
            <b class="t3 ellip">${s.name}</b><span class="sm mut row g4"><${Icon} n="clock" s="s" />${s.duration_min} min · ${s.category}</span><span class="price">${C.fmtBRL(s.price_cents)}</span></button>
          <div class="col g4" style="align-items:center">
            <${Switch} checked=${s.active} label=${'Ativo: ' + s.name} onChange=${(v) => { try { S.update('services', s.id, { active: v }); toast(v ? 'Serviço ativado' : 'Serviço oculto da página'); } catch (e) { fail(e); } }} />
            <div class="row g4"><button class="ibtn sm" aria-label="Subir" disabled=${i === 0} onClick=${() => move(i, -1)}><${Icon} n="arrow-up" s="s" /></button><button class="ibtn sm" aria-label="Descer" disabled=${i === list.length - 1} onClick=${() => move(i, 1)}><${Icon} n="arrow-down" s="s" /></button></div>
          </div></div>`)}</div>`}
    </div>`;
  }

  function ServiceSheet({ ctx, id, onClose }) {
    const D = useShopData(ctx);
    const ex = D.svcs.find((s) => s.id === id);
    const [f, setF] = useState(ex ? { ...ex, price: (ex.price_cents / 100).toFixed(2).replace('.', ',') } : { name: '', description: '', category: 'Cortes', price: '', duration_min: 30, photo: '', active: true });
    const [errs, setErrs] = useState({}); const [del, setDel] = useState(false);
    const set = (k, v) => setF((o) => ({ ...o, [k]: v }));
    const cats = [...new Set(['Cortes', 'Barba', 'Combos', 'Acabamento', 'Química', ...D.svcs.map((s) => s.category)])];
    const save = () => {
      const price = C.parseBRL(f.price); const e = {};
      if (!f.name || f.name.trim().length < 2) e.name = 'Dê um nome ao serviço.';
      if (price == null || price < 0) e.price = 'Informe um valor, ex.: 45,00';
      setErrs(e); if (Object.keys(e).length) return;
      const row = { name: f.name.trim(), description: (f.description || '').trim(), category: f.category, price_cents: price, duration_min: +f.duration_min, photo: f.photo, active: f.active };
      try { ex ? S.update('services', ex.id, row) : S.insert('services', { ...row, shop_id: ctx.shop.id, sort: D.svcs.length }); toast(ex ? 'Serviço atualizado' : 'Serviço criado'); haptic(); onClose(); } catch (er) { fail(er); }
    };
    const used = ex && D.appts.some((a) => a.service_id === ex.id);
    return html`<${Sheet} title=${ex ? 'Editar serviço' : 'Novo serviço'} onClose=${onClose} footer=${html`
      ${ex && html`<button class="btn dan" style="margin-right:auto" onClick=${() => setDel(true)}><${Icon} n="trash-2" s="s" />Excluir</button>`}
      <button class="btn sec" onClick=${onClose}>Cancelar</button><button class="btn pri" onClick=${save}>Salvar</button>`}>
      <div class="stack">
        <div style="max-width:260px"><${ImageUpload} label="Foto de referência" value=${f.photo} onChange=${(v) => set('photo', v)} ratio="1/1" max=${900} hint="Quadrada · aparece no catálogo" /></div>
        <${Input} label="Nome" placeholder="Ex.: Degradê navalhado" value=${f.name} onInput=${(v) => set('name', v)} error=${errs.name} maxlength="60" />
        <${Textarea} label="Descrição" placeholder="O que está incluso, técnica, finalização…" value=${f.description} onInput=${(v) => set('description', v)} max=${280} />
        <div class="f2"><${Input} label="Valor (R$)" inputmode="decimal" placeholder="45,00" value=${f.price} onInput=${(v) => set('price', v.replace(/[^\d,.]/g, ''))} error=${errs.price} />
          <${Select} label="Duração" value=${f.duration_min} onChange=${(v) => set('duration_min', +v)} options=${[10, 15, 20, 30, 40, 45, 50, 60, 75, 90, 120, 150, 180].map((m) => ({ value: m, label: m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? m % 60 : ''}` }))} /></div>
        <${Select} label="Categoria" value=${f.category} onChange=${(v) => set('category', v)} options=${cats.map((c) => ({ value: c, label: c }))} />
        <div class="row between"><span><b>Visível na página</b><br/><span class="sm mut">Desative para pausar sem apagar.</span></span><${Switch} checked=${f.active} onChange=${(v) => set('active', v)} label="Visível" /></div>
      </div>
      ${del && html`<${Confirm} title="Excluir serviço?" text=${used ? 'Esse serviço tem agendamentos no histórico, então ele será apenas desativado para preservar o faturamento.' : 'Essa ação não pode ser desfeita.'} okLabel=${used ? 'Desativar' : 'Excluir'} danger onOk=${() => { used ? S.update('services', ex.id, { active: false }) : S.remove('services', ex.id); toast(used ? 'Serviço desativado' : 'Serviço excluído'); onClose(); }} onClose=${() => setDel(false)} />`}
    </${Sheet}>`;
  }

  /* =================================================================== CLIENTES */
  function clientStats(D) {
    const st = {};
    const paid = {}; for (const p of D.pays) if (!p.voided) paid[p.appointment_id] = (paid[p.appointment_id] || 0) + p.amount_cents;
    for (const a of D.appts) {
      const s = st[a.client_id] || (st[a.client_id] = { visits: 0, spent: 0, last: null, next: null });
      if (a.status === 'completed') { s.visits++; s.spent += paid[a.id] || 0; if (!s.last || a.start_at > s.last) s.last = a.start_at; }
      if (['pending', 'confirmed'].includes(a.status) && +new Date(a.start_at) > Date.now() && (!s.next || a.start_at < s.next)) s.next = a.start_at;
    }
    return st;
  }
  function Clients({ ctx, open }) {
    const D = useShopData(ctx); const tz = ctx.shop.timezone;
    const [q, setQ] = useState(''); const [fav, setFav] = useState(false); const [sort, setSort] = useState('recent');
    const st = clientStats(D);
    let list = D.clients.filter((c) => !c.anonymized && (!fav || c.favorite) && (!q || c.name.toLowerCase().includes(q.toLowerCase()) || (q.replace(/\D/g, '').length >= 3 && c.phone.includes(q.replace(/\D/g, '')))));
    list = list.sort((a, b) => sort === 'spent' ? (st[b.id] || {}).spent - (st[a.id] || {}).spent : sort === 'name' ? a.name.localeCompare(b.name) : String((st[b.id] || {}).last || b.created_at).localeCompare(String((st[a.id] || {}).last || a.created_at)));
    return html`<div class="page fadein">
      <div class="ph"><div><h1 class="t1">Clientes</h1><p class="mut">${D.clients.filter((c) => !c.anonymized).length} clientes · histórico e observações só para sua equipe.</p></div></div>
      <div class="row wrap g8" style="margin-bottom:16px">
        <div class="prefix grow" style="min-width:220px"><span><${Icon} n="search" s="s" /></span><input class="inp" placeholder="Buscar nome ou telefone" value=${q} onInput=${(e) => setQ(e.target.value)} aria-label="Buscar clientes" /></div>
        <button class="chip" aria-pressed=${fav} onClick=${() => setFav(!fav)}><${Icon} n="star" s="s" /> Favoritos</button>
        <select class="inp" style="width:auto;min-height:40px" value=${sort} onChange=${(e) => setSort(e.target.value)} aria-label="Ordenar"><option value="recent">Visita recente</option><option value="spent">Maior gasto</option><option value="name">Nome</option></select>
      </div>
      ${!D.clients.length ? html`<div class="card"><${Empty} icon="users" title="Nenhum cliente ainda" text="Cada pessoa que reservar pelo seu link entra aqui automaticamente." /></div>`
      : !list.length ? html`<div class="card"><${Empty} icon="search" title="Nada encontrado" text="Tente outro nome ou número." /></div>`
      : html`<div class="card list">${list.map((c) => { const s = st[c.id] || {}; return html`<button class="li" key=${c.id} onClick=${() => open('client', { id: c.id })}>
          <${Avatar} name=${c.name} /><span class="main-t"><b>${c.name} ${c.favorite ? html`<${Icon} n="star" s="s" cls="acc" />` : ''}</b><span>${C.formatPhoneBR(c.phone)} · ${s.last ? 'última visita ' + shortDate(C.ymdOf(s.last, tz)) : s.next ? 'próxima ' + shortDate(C.ymdOf(s.next, tz)) : 'sem visitas concluídas'}</span></span>
          <span class="col" style="align-items:flex-end"><b class="num sm">${C.fmtBRL(s.spent || 0)}</b><span class="xs mut">${s.visits || 0} ${s.visits === 1 ? 'visita' : 'visitas'}</span></span></button>`; })}</div>`}
    </div>`;
  }
  function ClientSheet({ ctx, id, onClose, open }) {
    const D = useShopData(ctx); const tz = ctx.shop.timezone;
    const c = D.clients.find((x) => x.id === id);
    const [notes, setNotes] = useState(c ? c.notes || '' : ''); const [del, setDel] = useState(false);
    if (!c) return html`<${Sheet} title="Cliente" onClose=${onClose}><${Empty} title="Cliente não encontrado" /></${Sheet}>`;
    const st = clientStats(D)[c.id] || { visits: 0, spent: 0 };
    const svc = mapBy(D.svcs);
    const hist = D.appts.filter((a) => a.client_id === c.id).sort((a, b) => b.start_at.localeCompare(a.start_at));
    return html`<${Sheet} title="Cliente" onClose=${onClose}>
      <div class="row" style="margin-bottom:16px"><${Avatar} name=${c.name} cls="l" /><div class="grow"><div class="t2">${c.name}</div>${c.phone && html`<a class="sm acc" href=${waLink(c.phone)} target="_blank" rel="noopener">${C.formatPhoneBR(c.phone)} · WhatsApp</a>`}</div>
        <button class="ibtn" aria-label=${c.favorite ? 'Remover dos favoritos' : 'Marcar como favorito'} aria-pressed=${c.favorite} onClick=${() => { S.update('clients', c.id, { favorite: !c.favorite }); haptic(); }}><svg class="ic" viewBox="0 0 24 24" style=${c.favorite ? 'fill:var(--acc);stroke:var(--acc)' : ''} dangerouslySetInnerHTML=${{ __html: window.ICONS.star }}></svg></button></div>
      <div class="grid g2" style="grid-template-columns:repeat(3,1fr)">
        <div class="card kpi" style="padding:12px"><span class="v num" style="font-size:20px">${st.visits}</span><span class="d">Visitas</span></div>
        <div class="card kpi" style="padding:12px"><span class="v num" style="font-size:20px">${C.fmtBRL(st.spent)}</span><span class="d">Gasto total</span></div>
        <div class="card kpi" style="padding:12px"><span class="v num" style="font-size:20px">${st.last ? shortDate(C.ymdOf(st.last, tz)) : '—'}</span><span class="d">Última visita</span></div>
      </div>
      ${C.can(ctx.shop, 'aniversario') ? html`<div style="margin-top:16px"><${BirthdayInput} value=${c.birthday || ''} onSave=${(v) => { S.update('clients', c.id, { birthday: v }); toast(v ? 'Aniversário salvo' : 'Aniversário removido'); }} /></div>`
        : html`<div style="margin-top:16px"><${window.UI.Locked} feature="aniversario" compact /></div>`}
      <div style="margin-top:16px"><${Textarea} label="Observações internas" placeholder="Preferências, máquina, alergias a produtos…" value=${notes} onInput=${setNotes} max=${1000} hint="Visível só para a equipe" onBlur=${() => { if (notes !== (c.notes || '')) { S.update('clients', c.id, { notes }); toast('Observação salva'); } }} /></div>
      <h3 class="t3" style="margin:20px 0 8px">Histórico</h3>
      <div class="card list">${hist.length ? hist.map((a) => html`<button class="li" key=${a.id} onClick=${() => open('appt', { id: a.id })}><span class="main-t"><b>${(svc[a.service_id] || {}).name}</b><span class="num">${shortDate(C.ymdOf(a.start_at, tz))}/${C.ymdOf(a.start_at, tz).slice(0, 4)} · ${C.hmOf(a.start_at, tz)}</span></span><span class="num sm">${C.fmtBRL(a.price_cents)}</span><${Status} s=${a.status} /></button>`) : html`<${Empty} title="Sem histórico" />`}</div>
      <button class="btn ghost sm" style="margin-top:16px;color:var(--bad)" onClick=${() => setDel(true)}>Remover dados pessoais (LGPD)</button>
      ${del && html`<${Confirm} title="Remover dados pessoais?" text="Nome, telefone e observações serão apagados. O histórico financeiro fica anônimo para manter seus relatórios corretos." okLabel="Remover dados" danger onOk=${() => { S.anonymizeClient(c.id); toast('Dados removidos'); onClose(); }} onClose=${() => setDel(false)} />`}
    </${Sheet}>`;
  }

  /* Aniversário: só dia e mês (menos dado pessoal guardado). */
  function BirthdayInput({ value, onSave }) {
    const [d, setD] = useState(value ? value.slice(3) : ''), [m, setM] = useState(value ? value.slice(0, 2) : '');
    const save = (dd, mm) => { if (!dd && !mm) return value && onSave(''); if (!dd || !mm) return; const v = `${mm}-${dd}`; if (v !== value) onSave(v); };
    const days = Array.from({ length: 31 }, (_, i) => C.pad(i + 1));
    return html`<div class="field"><label>Aniversário <span class="xs mut2">(dia e mês)</span></label><div class="row g8">
      <select class="inp" style="width:90px" aria-label="Dia" value=${d} onChange=${(e) => { setD(e.target.value); save(e.target.value, m); }}><option value="">Dia</option>${days.map((x) => html`<option value=${x}>${+x}</option>`)}</select>
      <select class="inp grow" aria-label="Mês" value=${m} onChange=${(e) => { setM(e.target.value); save(d, e.target.value); }}><option value="">Mês</option>${MON.map((x, i) => html`<option value=${C.pad(i + 1)}>${x}</option>`)}</select>
      ${value && html`<button class="ibtn sm" aria-label="Remover aniversário" onClick=${() => { setD(''); setM(''); onSave(''); }}><${Icon} n="x" s="s" /></button>`}</div>
      <p class="hint">No dia, você recebe um aviso com a mensagem de parabéns pronta para enviar.</p></div>`;
  }

  /* =================================================================== FINANCEIRO */
  /* Relatório do mês por cadeira (plano Profissional+) */
  function MonthReport({ ctx, D }) {
    const tz = ctx.shop.timezone, t = today(tz);
    const months = [0, 1, 2, 3, 4, 5].map((k) => { const { y, m } = dParts(t); const d = new Date(Date.UTC(y, m - 1 - k, 1)); return `${d.getUTCFullYear()}-${C.pad(d.getUTCMonth() + 1)}`; });
    const [mo, setMo] = useState(months[0]);
    if (!C.can(ctx.shop, 'relatorio')) return html`<div style="margin-bottom:16px"><${window.UI.Locked} feature="relatorio" /></div>`;
    const [y, m] = mo.split('-').map(Number); const from = `${mo}-01`, to = `${mo}-${C.pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
    const rows = ctx.pros.map((p) => {
      const f = C.finance({ appointments: D.appts, payments: D.pays, services: D.svcs, from, to, tz, professionalId: p.id });
      const noShow = D.appts.filter((a) => a.professional_id === p.id && a.status === 'no_show' && C.ymdOf(a.start_at, tz) >= from && C.ymdOf(a.start_at, tz) <= to).length;
      return { p, f, noShow };
    }).filter((r) => r.p.active !== false || r.f.realized > 0);
    const total = rows.reduce((a, r) => a + r.f.realized, 0), max = Math.max(1, ...rows.map((r) => r.f.realized));
    const label = (k) => { const [yy, mm] = k.split('-').map(Number); return (MON[mm - 1].replace(/^./, (c) => c.toUpperCase())) + (yy !== +t.slice(0, 4) ? ' ' + yy : ''); };
    const csv = () => {
      const lines = [['Cadeira', 'Atendimentos', 'Faltas', 'Recebido (R$)', 'Ticket médio (R$)'].join(';'),
        ...rows.map((r) => [r.p.display_name, r.f.completed, r.noShow, (r.f.realized / 100).toFixed(2).replace('.', ','), (r.f.avgTicket / 100).toFixed(2).replace('.', ',')].join(';'))];
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' })); a.download = `relatorio-${mo}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    return html`<div class="card pad" style="margin-bottom:16px">
      <div class="row between wrap g8" style="margin-bottom:12px"><div><h2 class="t3">Relatório do mês por cadeira</h2><p class="xs mut2" style="margin:2px 0 0">Quanto cada cadeira rendeu, pelo dia do recebimento.</p></div>
        <div class="row g8"><select class="inp" style="width:auto;min-height:38px" value=${mo} onChange=${(e) => setMo(e.target.value)} aria-label="Mês">${months.map((k) => html`<option value=${k}>${label(k)}</option>`)}</select>
        <button class="btn ghost sm" onClick=${csv} title="Baixar planilha (CSV)"><${Icon} n="download" s="s" />CSV</button></div></div>
      <div class="rep">
        <div class="rep-h xs mut2"><span>Cadeira</span><span>Atend.</span><span>Faltas</span><span>Ticket</span><span>Recebido</span></div>
        ${rows.map((r) => html`<div class="rep-r" key=${r.p.id}><span class="rep-n"><b>${r.p.display_name}</b><span class="hbar"><i style=${`width:${(r.f.realized / max) * 100}%`}></i></span></span>
          <span class="num">${r.f.completed}</span><span class="num">${r.noShow}</span><span class="num">${C.fmtBRL(r.f.avgTicket)}</span><b class="num">${C.fmtBRL(r.f.realized)}</b></div>`)}
        <div class="rep-r tot"><span><b>Total do mês</b></span><span class="num">${rows.reduce((a, r) => a + r.f.completed, 0)}</span><span class="num">${rows.reduce((a, r) => a + r.noShow, 0)}</span><span></span><b class="num">${C.fmtBRL(total)}</b></div>
      </div></div>`;
  }

  function Finance({ ctx, open }) {
    const D = useShopData(ctx); const tz = ctx.shop.timezone, t = today(tz);
    const [per, setPer] = useState('30d'); const [from, setFrom] = useState(C.addDays(t, -29)); const [to, setTo] = useState(t);
    const [pid, setPid] = useState(''); const [sid, setSid] = useState('');
    const monthEnd = (() => { const { y, m } = dParts(t); return `${y}-${C.pad(m)}-${C.pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`; })();
    const range = per === 'today' ? [t, t] : per === '7d' ? [C.addDays(t, -6), t] : per === '30d' ? [C.addDays(t, -29), t] : per === 'month' ? [t.slice(0, 8) + '01', monthEnd] : [from <= to ? from : to, to >= from ? to : from];
    const f = C.finance({ appointments: D.appts, payments: D.pays, services: D.svcs, from: range[0], to: range[1], tz, professionalId: pid || null, serviceId: sid || null });
    const fut = C.finance({ appointments: D.appts, payments: D.pays, services: D.svcs, from: C.addDays(t, 0), to: C.addDays(t, 30), tz, professionalId: pid || null, serviceId: sid || null });
    const len = f.series.length;
    const prev = C.finance({ appointments: D.appts, payments: D.pays, services: D.svcs, from: C.addDays(range[0], -len), to: C.addDays(range[0], -1), tz, professionalId: pid || null, serviceId: sid || null });
    const delta = prev.realized ? Math.round(((f.realized - prev.realized) / prev.realized) * 100) : null;
    const bars = f.series.map((d) => ({ label: len > 10 ? String(dParts(d.date).d) : `${WD[C.weekdayOf(d.date)]} ${dParts(d.date).d}`, full: longDate(d.date), a: d.realized, b: d.projected }));
    let acc = 0, accP = 0; const line = f.series.map((d, i) => { acc += d.realized; accP += (prev.series[i] || {}).realized || 0; return { label: String(dParts(d.date).d), full: longDate(d.date), v: acc, p: prev.realized ? accP : null }; });
    const methods = [['pix', 'PIX'], ['cartao', 'Cartão'], ['dinheiro', 'Dinheiro']]; const mTot = Object.values(f.byMethod).reduce((a, b) => a + b, 0) || 1;
    const topMax = Math.max(1, ...f.topServices.map((x) => x.count));
    const svc = mapBy(D.svcs), cli = mapBy(D.clients);
    const recent = D.pays.filter((p) => !p.voided).sort((a, b) => b.paid_at.localeCompare(a.paid_at)).slice(0, 8);
    const appById = mapBy(D.appts);
    const hasData = D.appts.length > 0;
    return html`<div class="page fadein">
      <div class="ph"><div><h1 class="t1">Faturamento</h1><p class="mut">Realizado entra no dia em que você recebe. Previsto = reservas futuras ainda não pagas. Cancelados não contam.</p></div></div>
      <div class="row wrap g8" style="margin-bottom:12px">
        <${Seg} label="Período" value=${per} onChange=${setPer} options=${[{ value: 'today', label: 'Hoje' }, { value: '7d', label: '7 dias' }, { value: '30d', label: '30 dias' }, { value: 'month', label: 'Mês' }, { value: 'custom', label: 'Período' }]} />
        ${ctx.pros.length > 1 && html`<select class="inp" style="width:auto;min-height:40px" value=${pid} onChange=${(e) => setPid(e.target.value)} aria-label="Profissional"><option value="">Todos os profissionais</option>${ctx.pros.map((p) => html`<option value=${p.id}>${p.display_name}</option>`)}</select>`}
        <select class="inp" style="width:auto;min-height:40px" value=${sid} onChange=${(e) => setSid(e.target.value)} aria-label="Serviço"><option value="">Todos os serviços</option>${D.svcs.map((s) => html`<option value=${s.id}>${s.name}</option>`)}</select>
      </div>
      ${per === 'custom' && html`<div class="row g8 wrap" style="margin-bottom:12px"><input class="inp" style="width:auto" type="date" value=${from} onInput=${(e) => setFrom(e.target.value)} aria-label="De" /><span class="mut">até</span><input class="inp" style="width:auto" type="date" value=${to} onInput=${(e) => setTo(e.target.value)} aria-label="Até" /></div>`}

      <div class="grid g2 g4c" style="margin-bottom:16px">
        <div class="card kpi"><span class="d">Realizado</span><span class="v num">${C.fmtBRL(f.realized)}</span><span class="d">${delta == null ? 'sem base anterior' : html`<span style=${`color:${delta >= 0 ? 'var(--ok)' : 'var(--bad)'}`}>${delta >= 0 ? '↑' : '↓'} ${Math.abs(delta)}%</span> vs. período anterior`}</span></div>
        <div class="card kpi"><span class="d">Previsto no período</span><span class="v num">${C.fmtBRL(f.projected)}</span><span class="d">${C.fmtBRL(fut.projected)} nos próximos 30 dias</span></div>
        <div class="card kpi"><span class="d">Atendimentos concluídos</span><span class="v num">${f.completed}</span><span class="d">${f.receivable ? html`<span style="color:var(--warn)">${C.fmtBRL(f.receivable)} a receber</span>` : 'tudo recebido'}</span></div>
        <div class="card kpi"><span class="d">Ticket médio</span><span class="v num">${C.fmtBRL(f.avgTicket)}</span><span class="d">por atendimento pago</span></div>
      </div>

      ${hasData && html`<${MonthReport} ctx=${ctx} D=${D} />`}
      ${!hasData ? html`<div class="card"><${Empty} icon="chart-column" title="Sem dados ainda" text="Quando você concluir atendimentos e registrar pagamentos, o gráfico aparece aqui com números reais." /></div>` : html`
      <div class="grid dash">
        <div class="stack">
          <div class="card pad"><div class="row between wrap g8" style="margin-bottom:10px"><h2 class="t3">Faturamento por dia</h2><div class="legend"><span><i style="background:var(--acc)"></i>Realizado</span><span><i style="border:1px dashed var(--acc);background:color-mix(in srgb,var(--acc) 16%,transparent)"></i>Previsto</span></div></div>
            <${BarChart} data=${bars} label="Gráfico de barras do faturamento diário" /></div>
          <div class="card pad"><div class="row between wrap g8" style="margin-bottom:10px"><h2 class="t3">Evolução acumulada</h2><div class="legend"><span><i style="background:var(--acc)"></i>Este período</span>${prev.realized > 0 && html`<span><i style="background:var(--mut2)"></i>Período anterior</span>`}</div></div>
            <${LineChart} data=${line} label="Gráfico de linha do faturamento acumulado" /></div>
        </div>
        <div class="stack">
          <div class="card pad"><h2 class="t3" style="margin-bottom:14px">Serviços mais vendidos</h2>
            ${f.topServices.length ? html`<div class="col g16">${f.topServices.slice(0, 5).map((x) => html`<div><div class="row between sm" style="margin-bottom:6px"><b>${x.name}</b><span class="mut num">${x.count}× · ${C.fmtBRL(x.cents)}</span></div><div class="hbar"><i style=${`width:${(x.count / topMax) * 100}%`}></i></div></div>`)}</div>` : html`<p class="mut sm" style="margin:0">Nenhum atendimento concluído no período.</p>`}</div>
          <div class="card pad"><h2 class="t3" style="margin-bottom:14px">Formas de pagamento</h2>
            <div class="col g16">${methods.map(([k, l]) => html`<div><div class="row between sm" style="margin-bottom:6px"><b>${l}</b><span class="mut num">${C.fmtBRL(f.byMethod[k] || 0)}</span></div><div class="hbar"><i style=${`width:${((f.byMethod[k] || 0) / mTot) * 100}%`}></i></div></div>`)}</div></div>
          <div class="card"><div class="card-h"><h2 class="t3">Últimos recebimentos</h2></div>
            <div class="list" style="margin-top:6px">${recent.length ? recent.map((p) => { const a = appById[p.appointment_id] || {}; return html`<button class="li" onClick=${() => open('appt', { id: a.id })}><span class="main-t"><b>${(cli[a.client_id] || {}).name || '—'}</b><span>${(svc[a.service_id] || {}).name || ''} · ${{ pix: 'PIX', dinheiro: 'Dinheiro', cartao: 'Cartão' }[p.method]}</span></span><span class="col" style="align-items:flex-end"><b class="num sm">${C.fmtBRL(p.amount_cents)}</b><span class="xs mut">${shortDate(C.ymdOf(p.paid_at, tz))}</span></span></button>`; }) : html`<${Empty} title="Nenhum pagamento registrado" />`}</div></div>
        </div>
      </div>`}
    </div>`;
  }

  /* =================================================================== NOTIFICAÇÕES */
  function Notifications({ ctx, open }) {
    const D = useShopData(ctx); const tz = ctx.shop.timezone;
    const list = D.notes.slice().sort((a, b) => b.created_at.localeCompare(a.created_at));
    const jobs = S.rows('jobs', ctx.shop.id).filter((j) => j.status === 'pending' && +new Date(j.run_at) > Date.now()).sort((a, b) => a.run_at.localeCompare(b.run_at)).slice(0, 6);
    const unread = list.filter((n) => !n.read_at).length;
    const icon = { new_booking: 'calendar-plus', cancelled: 'calendar-x', rescheduled: 'calendar-clock', upcoming: 'bell-ring', system: 'info' };
    const U = window.UI;
    const [perm, setPerm] = useState('Notification' in window ? Notification.permission : 'unsupported');
    const [sub, setSub] = useState(undefined); const [pbusy, setPbusy] = useState(false);
    useEffect(() => { U.currentPush().then(setSub); }, []);
    const activate = async () => {
      setPbusy(true);
      try {
        const r = await Notification.requestPermission(); setPerm(r);
        if (r !== 'granted') { toast('Permissão não concedida neste aparelho', 'bad'); return; }
        const s = await U.subscribePush(); await S.savePushSub(s); setSub(s.endpoint);
        await S.requestTestPush(); toast('Alertas ativados. Enviamos um teste para este aparelho.');
      } catch (e) { fail(e.message ? e : new Error('Não foi possível ativar neste navegador.')); } finally { setPbusy(false); }
    };
    const test = async () => { setPbusy(true); try { await S.requestTestPush(); toast('Teste enviado. Deve chegar em alguns segundos.'); } catch (e) { fail(e); } finally { setPbusy(false); } };
    const off = async () => {
      setPbusy(true);
      try { const reg = await navigator.serviceWorker.getRegistration(); const sb = reg && (await reg.pushManager.getSubscription()); if (sb) { await S.removePushSub(sb.endpoint); await sb.unsubscribe(); } setSub(null); toast('Alertas desativados neste aparelho.'); }
      catch (e) { fail(e); } finally { setPbusy(false); }
    };
    const pushState = !U.pushSupported() ? 'unsupported' : U.isPreview() || !window.BARBEROS_REMOTE ? 'preview' : U.isIOS() && !U.isStandalone() ? 'ios' : !U.pushReady() ? 'loading' : perm === 'denied' ? 'denied' : sub ? 'on' : 'off';
    const jl = { reminder_24h: 'Lembrete 24h ao cliente', reminder_1h: 'Lembrete 1h ao cliente', barber_upcoming: 'Aviso de próximo atendimento' };
    return html`<div class="page fadein">
      <div class="ph"><div><h1 class="t1">Notificações</h1><p class="mut">${unread ? `${unread} não ${unread === 1 ? 'lida' : 'lidas'}` : 'Tudo em dia.'}</p></div>
        ${unread > 0 && html`<button class="btn sec" onClick=${() => S.markRead(ctx.shop.id)}><${Icon} n="check" s="s" />Marcar todas como lidas</button>`}</div>
      <div class="grid dash">
        <div class="card">${list.length ? html`<div class="list">${list.map((n) => html`<button class="li" key=${n.id} onClick=${() => { S.markRead(ctx.shop.id, n.id); n.appointment_id && open('appt', { id: n.appointment_id }); }}>
            <span class="av sq" style=${`background:${n.read_at ? 'var(--sf2)' : 'color-mix(in srgb,var(--acc) 16%,transparent)'};color:var(--acc)`}><${Icon} n=${icon[n.kind] || 'bell'} s="s" /></span>
            <span class="main-t"><b>${n.title}</b><span style="white-space:normal">${n.body}</span></span>
            <span class="col" style="align-items:flex-end;gap:6px"><span class="xs mut">${ago(n.created_at)}</span>${!n.read_at && html`<span class="dot" style="position:static"></span>`}</span></button>`)}</div>`
          : html`<${Empty} icon="bell" title="Nada por aqui" text="Novas reservas, cancelamentos e reagendamentos aparecem aqui em tempo real." />`}</div>
        <div class="stack">
          <div class="card pad stack-s">
            <div class="row g8"><${Icon} n="smartphone" cls="acc" /><b class="t3">Alertas no celular</b></div>
            <p class="mut sm" style="margin:0">Receba um aviso quando alguém reservar, cancelar ou reagendar, e 15 min antes de cada atendimento.</p>
            ${pushState === 'unsupported' ? html`<div class="callout"><${Icon} n="info" s="s" /><span><b>Este navegador não suporta Web Push.</b> A central de notificações continua funcionando.</span></div>`
              : pushState === 'preview' ? html`<div class="callout"><${Icon} n="info" s="s" /><span><b>Push ativo no servidor.</b> Abra o AgendCort pelo endereço publicado (HTTPS) para ativar os alertas neste aparelho. Esta prévia não recebe push.</span></div>`
              : pushState === 'ios' ? html`<div class="callout"><${Icon} n="info" s="s" /><span>No iPhone, toque em Compartilhar › <b>Adicionar à Tela de Início</b> (iOS 16.4+) e abra o AgendCort por lá para ativar.</span></div>`
              : pushState === 'loading' ? html`<div class="callout"><${Icon} n="hourglass" s="s" /><span>Preparando o envio no servidor… tente de novo em 1 minuto.</span></div>`
              : pushState === 'denied' ? html`<div class="callout"><${Icon} n="triangle-alert" s="s" /><span>Você bloqueou notificações para este site. Libere nas configurações do navegador e volte aqui.</span></div>`
              : pushState === 'on' ? html`<div class="callout ok"><${Icon} n="circle-check" s="s" /><span><b>Ativo neste aparelho.</b> Você recebe novas reservas, cancelamentos, reagendamentos e o aviso antes de cada atendimento.</span></div>
                  <div class="row g8 wrap"><button class="btn sec" disabled=${pbusy} onClick=${test}><${Icon} n="bell-ring" s="s" />Enviar teste</button><button class="btn ghost" disabled=${pbusy} onClick=${off}>Desativar</button></div>`
              : html`<button class="btn pri" disabled=${pbusy} onClick=${activate}><${Icon} n="bell-ring" s="s" />${pbusy ? 'Ativando…' : 'Ativar alertas neste aparelho'}</button>`}
            <p class="hint" style="margin:0">A central acima funciona sempre, com ou sem push.</p>
          </div>
          <div class="card"><div class="card-h"><h2 class="t3">Fila de envios</h2><span class="badge plain">próximos envios</span></div>
            <div class="list" style="margin-top:6px">${jobs.length ? jobs.map((j) => html`<div class="li" style="cursor:default"><span class="main-t"><b>${jl[j.kind] || j.kind}</b><span class="num">${relDay(C.ymdOf(j.run_at, tz), tz)}, ${C.hmOf(j.run_at, tz)}</span></span></div>`) : html`<p class="mut sm pad" style="margin:0">Nenhum envio agendado.</p>`}</div>
            <p class="hint" style="padding:0 18px 16px;margin:0">Cada envio tem chave única: reagendar troca o lembrete, nunca duplica.</p></div>
        </div>
      </div>
    </div>`;
  }

  window.Screens = { Dashboard, Agenda, ApptSheet, NewApptSheet, BlockSheet, Services, ServiceSheet, Clients, ClientSheet, Finance, Notifications, useShopData, svcPhoto, mapBy };
})();
