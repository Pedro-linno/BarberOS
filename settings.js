/* BARBER OS — ajustes (perfil público, horários, políticas, equipe, aparência, conta) */
(function () {
  'use strict';
  const C = window.Core, S = window.Store;
  const { html, useState, useEffect, useMemo, Icon, Avatar, Empty, Sheet, Confirm, Input, Textarea, Select, PhoneInput, Switch, Seg, ImageUpload,
    useStore, toast, fail, copyText, haptic, today, longDate, shortDate, initials, WD, WDL, publicUrl } = window.UI;

  const ACCENTS = ['#F9A21B', '#C39A70', '#B8875A', '#A9B4A0', '#8FA3BF', '#C98A7D', '#D8C9A8'];

  function MiniPreview({ p }) {
    return html`<div class="mini" style=${`--acc:${p.accent || '#F9A21B'}`} aria-label="Pré-visualização do perfil público">
      <div class="mb">${p.banner ? html`<img src=${p.banner} alt="" />` : html`<div class="banner-ph"><img src="img/logo-sm.webp" alt="" class="banner-logo" /></div>`}</div>
      ${p.avatar ? html`<img class="ma" src=${p.avatar} alt="" />` : html`<div class="ma">${initials(p.display_name || '?')}</div>`}
      <div style="padding:10px 16px 18px">
        <div class="t2" style="font-weight:800">${p.display_name || 'Seu nome'}</div>
        <div class="sm mut">${p.shop_name || 'Sua barbearia'}${p.city ? ' · ' + p.city : ''}</div>
        ${p.specialty && html`<div class="xs acc" style="margin-top:4px;font-weight:600">${p.specialty}</div>`}
        <p class="sm mut" style="margin:10px 0 14px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden">${p.bio || 'Uma frase curta e marcante sobre o seu trabalho.'}</p>
        <div class="btn pri block sm" style="pointer-events:none"><${Icon} n="calendar" s="s" />Agendar horário</div>
        <div class="kbd" style="margin-top:10px;display:block;text-align:center">${publicUrl(p.slug || 'seu-link')}</div>
      </div></div>`;
  }

  function Settings({ ctx, theme, setTheme, initial }) {
    useStore();
    const tabs = [['perfil', 'Perfil público'], ['horarios', 'Horários'], ['politicas', 'Políticas'], ['equipe', 'Equipe'], ['plano', 'Meu plano'], ['aparencia', 'Aparência'], ['conta', 'Conta']];
    const [tab, setTab] = useState(initial || 'perfil');
    return html`<div class="page fadein">
      <div class="ph"><div><h1 class="t1">Ajustes</h1><p class="mut">${ctx.shop.name}</p></div></div>
      <div class="tabs" role="tablist">${tabs.map(([k, l]) => html`<button role="tab" aria-selected=${tab === k} onClick=${() => setTab(k)}>${l}</button>`)}</div>
      ${tab === 'perfil' && html`<${ProfileTab} ctx=${ctx} />`}
      ${tab === 'horarios' && html`<${HoursTab} ctx=${ctx} />`}
      ${tab === 'politicas' && html`<${PolicyTab} ctx=${ctx} />`}
      ${tab === 'equipe' && html`<${TeamTab} ctx=${ctx} />`}
      ${tab === 'plano' && html`<${PlanTab} ctx=${ctx} />`}
      ${tab === 'aparencia' && html`<${LookTab} ctx=${ctx} theme=${theme} setTheme=${setTheme} />`}
      ${tab === 'conta' && html`<${AccountTab} ctx=${ctx} />`}
    </div>`;
  }

  /* ---------- Perfil público ---------- */
  function ProfileTab({ ctx }) {
    const pr = ctx.profile, me = ctx.mine, sh = ctx.shop;
    const [f, setF] = useState({ display_name: me.display_name, specialty: me.specialty || '', bio: pr.bio || '', avatar: pr.avatar || '', banner: pr.banner || '', accent: pr.accent || '#F9A21B', slug: pr.slug, welcome: pr.welcome || '',
      shop_name: sh.name, city: sh.city || '', address: sh.address || '', whatsapp: sh.whatsapp ? C.formatPhoneBR(sh.whatsapp) : '', instagram: sh.instagram || '', published: pr.published !== false });
    const set = (k, v) => setF((o) => ({ ...o, [k]: v }));
    const slugErr = f.slug !== pr.slug ? C.slugError(f.slug, S.slugTaken(f.slug, me.id) ? [f.slug] : []) : null;
    const [prev, setPrev] = useState(false);
    const gallery = S.rows('gallery', sh.id).sort((a, b) => a.sort - b.sort);
    const save = () => {
      try {
        if (!f.display_name.trim() || !f.shop_name.trim()) throw new Error('Nome e barbearia são obrigatórios.');
        const wa = f.whatsapp ? C.normalizePhoneBR(f.whatsapp) : ''; if (f.whatsapp && !wa) throw new Error('WhatsApp inválido.');
        if (slugErr) throw new Error(slugErr);
        const ig = f.instagram.trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^@/, '').split(/[/?#\s]/)[0];
        if (ig && !/^[A-Za-z0-9._]{1,30}$/.test(ig)) throw new Error('Instagram inválido: use só o nome do perfil, ex.: seuperfil.');
        if (f.shop_name.trim().length > 80 || f.display_name.trim().length > 60) throw new Error('Nome muito longo.');
        if (f.city.trim().length > 80 || f.address.trim().length > 160 || f.specialty.trim().length > 80) throw new Error('Algum campo está longo demais.');
        S.updateProfessional(me.id, { display_name: f.display_name.trim(), specialty: f.specialty.trim() });
        S.updateProfile(me.id, { bio: f.bio.trim(), avatar: f.avatar, banner: f.banner, accent: f.accent, slug: f.slug, welcome: f.welcome.trim(), published: f.published });
        S.updateShop(sh.id, { name: f.shop_name.trim(), city: f.city.trim(), address: f.address.trim(), whatsapp: wa, instagram: ig || null });
        toast('Perfil salvo'); haptic();
      } catch (e) { fail(e); }
    };
    const [gcrop, setGcrop] = useState(null);
    const addPhotos = async (e) => {
      const files = Array.from(e.target.files || []); e.target.value = '';
      if (!files.length) return;
      try { files.forEach(window.UI.checkFile); } catch (er) { return fail(er); }
      if (files.length === 1) return setGcrop({ src: URL.createObjectURL(files[0]), temp: true });
      for (const file of files.slice(0, 8)) {
        const url = URL.createObjectURL(file);
        try { S.insert('gallery', { shop_id: sh.id, image: await window.UI.autoCrop(url, '4/5', 1080), sort: gallery.length }); } catch (er) { fail(er); break; } finally { URL.revokeObjectURL(url); }
      }
      toast('Fotos enquadradas no centro. Toque em Ajustar para mudar.');
    };
    const closeG = () => { if (gcrop && gcrop.temp) URL.revokeObjectURL(gcrop.src); setGcrop(null); };
    const doneG = (img) => { try { if (gcrop.id) S.update('gallery', gcrop.id, { image: img }); else S.insert('gallery', { shop_id: sh.id, image: img, sort: gallery.length }); toast('Galeria atualizada'); } catch (er) { fail(er); } };
    const p = { ...f };
    return html`<div class="ob-grid">
      <div class="stack">
        <div class="card pad-l stack">
          <h2 class="t3">Imagens</h2>
          <${ImageUpload} label="Banner" value=${f.banner} onChange=${(v) => set('banner', v)} ratio="16/7" max=${1600} hint="Foto horizontal do seu espaço · 1600px" />
          <div class="row g16" style="align-items:flex-end"><${ImageUpload} label="Foto de perfil" value=${f.avatar} onChange=${(v) => set('avatar', v)} round max=${600} />
            <p class="hint grow">Rosto bem iluminado, fundo neutro. Ela aparece sobreposta ao banner.</p></div>
        </div>
        <div class="card pad-l stack">
          <h2 class="t3">Apresentação</h2>
          <div class="f2"><${Input} label="Nome profissional" value=${f.display_name} onInput=${(v) => set('display_name', v)} maxlength="60" />
            <${Input} label="Especialidade" placeholder="Ex.: Degradê e barba" value=${f.specialty} onInput=${(v) => set('specialty', v)} maxlength="60" /></div>
          <${Textarea} label="Descrição" value=${f.bio} onInput=${(v) => set('bio', v)} max=${400} placeholder="Seu estilo, sua técnica, o que o cliente pode esperar." />
          <${Input} label="Mensagem de boas-vindas" hint="Aparece no topo do agendamento do cliente." value=${f.welcome} onInput=${(v) => set('welcome', v)} maxlength="140" />
          <div class="field"><span class="flabel">Cor de destaque</span><div class="swatches">${ACCENTS.map((c) => html`<button type="button" class="swatch" style=${`background:${c}`} aria-label=${'Cor ' + c} aria-pressed=${f.accent === c} onClick=${() => set('accent', c)}></button>`)}
            <label class="swatch" style=${`background:${ACCENTS.includes(f.accent) ? 'conic-gradient(red,yellow,lime,cyan,blue,magenta,red)' : f.accent};position:relative;overflow:hidden`} aria-label="Cor personalizada"><input type="color" value=${f.accent} onInput=${(e) => set('accent', e.target.value.toUpperCase())} style="opacity:0;position:absolute;inset:0;cursor:pointer" /></label></div></div>
        </div>
        <div class="card pad-l stack">
          <h2 class="t3">Barbearia e contato</h2>
          <div class="f2"><${Input} label="Nome da barbearia" maxlength="80" value=${f.shop_name} onInput=${(v) => set('shop_name', v)} /><${Input} label="Cidade" maxlength="80" placeholder="São Paulo – SP" value=${f.city} onInput=${(v) => set('city', v)} /></div>
          <${Input} label="Endereço (opcional)" maxlength="160" placeholder="Rua, número – bairro" value=${f.address} onInput=${(v) => set('address', v)} />
          <div class="f2"><${PhoneInput} value=${f.whatsapp} onInput=${(v) => set('whatsapp', v)} /><${Input} label="Instagram" maxlength="60" autocapitalize="none" placeholder="@seuperfil" value=${f.instagram} onInput=${(v) => set('instagram', v)} /></div>
        </div>
        <div class="card pad-l stack">
          <h2 class="t3">Link exclusivo</h2>
          <div class="field"><label for="slug">Endereço da sua página</label><div class="prefix"><span>${window.UI.publicUrl("")}</span><input id="slug" class="inp" value=${f.slug} onInput=${(e) => set('slug', C.slugify(e.target.value) || e.target.value.toLowerCase())} aria-invalid=${!!slugErr} /></div>
            ${slugErr ? html`<span class="err">${slugErr}</span>` : html`<span class="hint">${f.slug !== pr.slug ? 'Disponível ✓ — o link antigo deixa de funcionar ao salvar.' : 'Letras minúsculas, números e hífen.'}</span>`}</div>
          <div class="row between"><span><b>Página publicada</b><br/><span class="sm mut">Desligue para pausar novas reservas.</span></span><${Switch} checked=${f.published} onChange=${(v) => set('published', v)} label="Página publicada" /></div>
        </div>
        <div class="card pad-l stack">
          <div class="row between"><h2 class="t3">Galeria de cortes</h2><label class="btn sec sm" style="position:relative;overflow:hidden"><${Icon} n="upload" s="s" />Adicionar fotos<input type="file" multiple accept="image/jpeg,image/png,image/webp" onChange=${addPhotos} style="position:absolute;inset:0;opacity:0;cursor:pointer" aria-label="Adicionar fotos à galeria" /></label></div>
          ${gallery.length ? html`<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:10px">${gallery.map((g) => html`<div style="position:relative" key=${g.id}><img src=${g.image} alt="" style="width:100%;aspect-ratio:4/5;object-fit:cover;border-radius:12px;display:block" />
              <button class="ibtn sm glass" style="position:absolute;top:6px;right:6px" aria-label="Remover foto" onClick=${() => { S.remove('gallery', g.id); toast('Foto removida'); }}><${Icon} n="trash-2" s="s" /></button>
              <button class="ibtn sm glass" style="position:absolute;top:6px;left:6px" aria-label="Ajustar enquadramento" onClick=${() => setGcrop({ src: g.image, id: g.id })}><${Icon} n="sliders-horizontal" s="s" /></button></div>`)}</div>`
            : html`<p class="mut sm" style="margin:0">Mostre seus melhores cortes. Cada foto é enquadrada em 4:5 e comprimida antes de salvar.</p>`}
        </div>
        <div class="row g8 savebar"><button class="btn sec ob-prev-hide" onClick=${() => setPrev(true)} style="flex:none">Pré-visualizar</button><button class="btn pri grow lg" onClick=${save}>Salvar perfil</button></div>
      </div>
      <aside class="ob-prev"><p class="lbl" style="margin:0 0 10px">Pré-visualização ao vivo</p><${MiniPreview} p=${p} /></aside>
      ${gcrop && html`<${window.UI.Cropper} src=${gcrop.src} ratio="4/5" outW=${1080} title="Enquadrar foto da galeria" onDone=${doneG} onClose=${closeG} />`}
      ${prev && html`<${Sheet} title="Pré-visualização" onClose=${() => setPrev(false)}><${MiniPreview} p=${p} /></${Sheet}>`}
    </div>`;
  }

  /* ---------- Horários ---------- */
  function HoursTab({ ctx }) {
    const [pid, setPid] = useState(ctx.mine.id);
    const prof = ctx.pros.find((p) => p.id === pid) || ctx.mine;
    const [sc, setSc] = useState(JSON.parse(JSON.stringify(prof.schedule)));
    useEffect(() => setSc(JSON.parse(JSON.stringify(prof.schedule))), [pid]);
    const [ex, setEx] = useState({ date: '', type: 'closed', start: '09:00', end: '13:00', note: '' });
    const setDay = (i, patch) => setSc((s) => ({ ...s, hours: s.hours.map((d, k) => (k === i ? { ...d, ...patch } : d)) }));
    const save = () => {
      try {
        for (const [i, d] of sc.hours.entries()) {
          if (!d.enabled) continue;
          if (C.toMin(d.end) <= C.toMin(d.start)) throw new Error(`${WDL[i]}: o fim precisa ser depois do início.`);
          for (const b of d.breaks || []) if (b.start && b.end && (C.toMin(b.end) <= C.toMin(b.start) || C.toMin(b.start) < C.toMin(d.start) || C.toMin(b.end) > C.toMin(d.end))) throw new Error(`${WDL[i]}: intervalo fora do expediente.`);
        }
        const clean = { ...sc, hours: sc.hours.map((d) => ({ ...d, breaks: (d.breaks || []).filter((b) => b.start && b.end) })) };
        S.updateProfessional(prof.id, { schedule: clean }); toast('Horários salvos'); haptic();
      } catch (e) { fail(e); }
    };
    const addEx = () => {
      if (!ex.date) return fail(new Error('Escolha a data.'));
      if (ex.type === 'custom' && C.toMin(ex.end) <= C.toMin(ex.start)) return fail(new Error('Horário especial inválido.'));
      setSc((s) => ({ ...s, exceptions: [...s.exceptions.filter((e) => e.date !== ex.date), { date: ex.date, type: ex.type, start: ex.start, end: ex.end, note: ex.note.trim() }].sort((a, b) => a.date.localeCompare(b.date)) }));
      setEx({ ...ex, date: '', note: '' });
    };
    const copyToAll = (i) => { const src = sc.hours[i]; setSc((s) => ({ ...s, hours: s.hours.map((d, k) => (k === 0 || k === i ? d : { ...src, enabled: d.enabled })) })); toast('Copiado para os dias de trabalho'); };
    return html`<div class="stack" style="max-width:860px">
      ${ctx.pros.length > 1 && html`<${Select} label="Profissional" value=${pid} onChange=${setPid} options=${ctx.pros.map((p) => ({ value: p.id, label: p.display_name }))} />`}
      <div class="card">
        <div class="card-h"><h2 class="t3">Semana de trabalho</h2></div>
        <div class="list" style="margin-top:6px">${sc.hours.map((d, i) => html`<div class="li" style="cursor:default;flex-wrap:wrap;gap:10px" key=${i}>
          <span style="width:92px;font-weight:600;text-transform:capitalize">${WDL[i]}</span>
          <${Switch} checked=${d.enabled} onChange=${(v) => setDay(i, { enabled: v })} label=${'Trabalha ' + WDL[i]} />
          ${d.enabled ? html`<span class="row g8 wrap grow">
            <input class="inp" type="time" style="width:auto;min-height:40px" value=${d.start} onInput=${(e) => setDay(i, { start: e.target.value })} aria-label=${'Início ' + WDL[i]} />
            <span class="mut">às</span><input class="inp" type="time" style="width:auto;min-height:40px" value=${d.end} onInput=${(e) => setDay(i, { end: e.target.value })} aria-label=${'Fim ' + WDL[i]} />
            <span class="mut sm">intervalo</span>
            <input class="inp" type="time" style="width:auto;min-height:40px" value=${(d.breaks[0] || {}).start || ''} onInput=${(e) => setDay(i, { breaks: [{ ...(d.breaks[0] || {}), start: e.target.value }] })} aria-label=${'Início do intervalo ' + WDL[i]} />
            <input class="inp" type="time" style="width:auto;min-height:40px" value=${(d.breaks[0] || {}).end || ''} onInput=${(e) => setDay(i, { breaks: [{ ...(d.breaks[0] || {}), end: e.target.value }] })} aria-label=${'Fim do intervalo ' + WDL[i]} />
            <button class="btn ghost sm" onClick=${() => copyToAll(i)}>Copiar p/ todos</button></span>` : html`<span class="mut sm grow">Folga</span>`}
        </div>`)}</div>
      </div>
      <div class="card pad-l stack">
        <h2 class="t3">Regras da agenda</h2>
        <div class="grid g3c" style="gap:14px">
          <${Select} label="Grade de horários" value=${sc.stepMin} onChange=${(v) => setSc({ ...sc, stepMin: +v })} options=${[10, 15, 20, 30, 60].map((m) => ({ value: m, label: `A cada ${m} min` }))} />
          <${Select} label="Intervalo entre atendimentos" value=${sc.bufferMin} onChange=${(v) => setSc({ ...sc, bufferMin: +v })} options=${[0, 5, 10, 15, 20, 30].map((m) => ({ value: m, label: m ? `${m} min` : 'Sem intervalo' }))} />
          <${Select} label="Antecedência mínima" value=${sc.minAdvanceMin} onChange=${(v) => setSc({ ...sc, minAdvanceMin: +v })} options=${[[0, 'Nenhuma'], [30, '30 min'], [60, '1 hora'], [120, '2 horas'], [240, '4 horas'], [1440, '1 dia']].map(([v, l]) => ({ value: v, label: l }))} />
        </div>
      </div>
      <div class="card pad-l stack">
        <h2 class="t3">Feriados, folgas e exceções</h2>
        <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;align-items:end">
          <${Input} label="Data" type="date" value=${ex.date} onInput=${(v) => setEx({ ...ex, date: v })} />
          <${Select} label="Tipo" value=${ex.type} onChange=${(v) => setEx({ ...ex, type: v })} options=${[{ value: 'closed', label: 'Fechado' }, { value: 'custom', label: 'Horário especial' }]} />
          ${ex.type === 'custom' && html`<${Input} label="Abre" type="time" value=${ex.start} onInput=${(v) => setEx({ ...ex, start: v })} />`}
          ${ex.type === 'custom' && html`<${Input} label="Fecha" type="time" value=${ex.end} onInput=${(v) => setEx({ ...ex, end: v })} />`}
          <${Input} label="Nota" placeholder="Ex.: Natal" value=${ex.note} onInput=${(v) => setEx({ ...ex, note: v })} />
          <button class="btn sec" onClick=${addEx}><${Icon} n="plus" s="s" />Adicionar</button>
        </div>
        ${sc.exceptions.length ? html`<div class="card list" style="box-shadow:none">${sc.exceptions.map((e) => html`<div class="li" style="cursor:default" key=${e.date}><span class="main-t"><b class="num">${shortDate(e.date)}/${e.date.slice(0, 4)} · ${e.type === 'closed' ? 'Fechado' : `${e.start}–${e.end}`}</b><span>${e.note || longDate(e.date)}</span></span>
            <button class="ibtn sm" aria-label="Remover exceção" onClick=${() => setSc({ ...sc, exceptions: sc.exceptions.filter((x) => x.date !== e.date) })}><${Icon} n="trash-2" s="s" /></button></div>`)}</div>` : html`<p class="mut sm" style="margin:0">Nenhuma exceção cadastrada.</p>`}
      </div>
      <button class="btn pri lg" onClick=${save}>Salvar horários</button>
    </div>`;
  }

  /* ---------- Políticas ---------- */
  function PolicyTab({ ctx }) {
    const [p, setP] = useState({ ...S.defaultPolicy(), ...ctx.shop.policy });
    const set = (k, v) => setP((o) => ({ ...o, [k]: v }));
    const hrs = [0, 1, 2, 3, 6, 12, 24, 48].map((x) => ({ value: x, label: x ? `${x}h antes` : 'Até a hora' }));
    return html`<div class="stack" style="max-width:720px">
      <div class="card pad-l stack">
        <div class="row between"><span><b>Confirmar reservas automaticamente</b><br/><span class="sm mut">Desligado: novas reservas chegam como pendentes.</span></span><${Switch} checked=${p.autoConfirm} onChange=${(v) => set('autoConfirm', v)} label="Confirmar automaticamente" /></div>
        <hr class="sep" style="margin:0" />
        <div class="row between"><span><b>Cliente pode cancelar pelo link</b></span><${Switch} checked=${p.allowCancel} onChange=${(v) => set('allowCancel', v)} label="Permitir cancelamento" /></div>
        ${p.allowCancel && html`<${Select} label="Prazo para cancelar" value=${p.cancelMinHours} onChange=${(v) => set('cancelMinHours', +v)} options=${hrs} />`}
        <hr class="sep" style="margin:0" />
        <div class="row between"><span><b>Cliente pode reagendar pelo link</b></span><${Switch} checked=${p.allowReschedule} onChange=${(v) => set('allowReschedule', v)} label="Permitir reagendamento" /></div>
        ${p.allowReschedule && html`<${Select} label="Prazo para reagendar" value=${p.rescheduleMinHours} onChange=${(v) => set('rescheduleMinHours', +v)} options=${hrs} />`}
      </div>
      <div class="callout"><${Icon} n="info" s="s" /><span>Fora do prazo, o cliente vê um botão para falar com você no WhatsApp. As regras valem também no servidor, não só na tela.</span></div>
      <button class="btn pri lg" onClick=${() => { try { S.updateShop(ctx.shop.id, { policy: p }); toast('Políticas salvas'); } catch (e) { fail(e); } }}>Salvar políticas</button>
    </div>`;
  }

  /* ---------- Equipe ---------- */
  function TeamTab({ ctx }) {
    const [add, setAdd] = useState(false); const [f, setF] = useState({ name: '', specialty: '', slug: '' });
    const profiles = S.rows('profiles');
    const pl = C.planOf(ctx.shop), chairs = ctx.pros.filter((p) => p.active !== false).length, full = pl.maxChairs && chairs >= pl.maxChairs;
    const toggle = (p, v) => { if (v && full) return fail(new Error(`O plano ${pl.name} inclui ${pl.maxChairs} cadeira. Mude de plano em Meu plano.`)); S.updateProfessional(p.id, { active: v }); toast(v ? 'Profissional ativo' : 'Profissional oculto das reservas'); };
    return html`<div class="stack" style="max-width:720px">
      <p class="sm mut" style="margin:0">${chairs} ${chairs === 1 ? 'cadeira ativa' : 'cadeiras ativas'} · plano ${pl.name}${pl.perChair ? ` (${window.UI.brl(pl.price)} por cadeira)` : ''}</p>
      <div class="card list">${ctx.pros.map((p) => { const pr = profiles.find((x) => x.professional_id === p.id) || {}; return html`<div class="li" style="cursor:default" key=${p.id}>
        <${Avatar} src=${pr.avatar} name=${p.display_name} /><span class="main-t"><b>${p.display_name}${p.user_id === ctx.user.id ? ' (você)' : ''}</b><span>${p.specialty || 'Barbeiro'} · /b/${pr.slug}</span></span>
        ${p.user_id !== ctx.user.id && html`<${Switch} checked=${p.active !== false} label=${'Ativo: ' + p.display_name} onChange=${(v) => toggle(p, v)} />`}</div>`; })}</div>
      ${add ? html`<div class="card pad-l stack"><h2 class="t3">Novo profissional</h2>
        <div class="f2"><${Input} label="Nome" value=${f.name} onInput=${(v) => setF({ ...f, name: v, slug: f.slug || '' })} /><${Input} label="Especialidade" value=${f.specialty} onInput=${(v) => setF({ ...f, specialty: v })} /></div>
        <div class="field"><label for="nslug">Link próprio</label><div class="prefix"><span>${window.UI.publicUrl("")}</span><input id="nslug" class="inp" value=${f.slug || C.slugify(f.name)} onInput=${(e) => setF({ ...f, slug: C.slugify(e.target.value) })} /></div></div>
        <p class="hint" style="margin:0">Cada profissional tem agenda própria e começa com seus horários. O convite por e-mail para ele entrar com a própria conta exige o Supabase Auth conectado.</p>
        <div class="row g8"><button class="btn sec" onClick=${() => setAdd(false)}>Cancelar</button><button class="btn pri grow" onClick=${() => { try { S.addProfessional(ctx.shop.id, { name: f.name, specialty: f.specialty, slug: f.slug || C.slugify(f.name) }); toast('Profissional adicionado'); setAdd(false); setF({ name: '', specialty: '', slug: '' }); } catch (e) { fail(e); } }}>Adicionar</button></div></div>`
      : full ? html`<div class="card pad lock"><span class="lock-ic"><${Icon} n="crown" s="s" /></span><div class="grow"><b>Mais cadeiras</b><p class="sm mut" style="margin:2px 0 0">O plano ${pl.name} inclui ${pl.maxChairs} cadeira. No Profissional você adiciona quantas quiser, por ${window.UI.brl(C.PLANS.profissional.price)} cada.</p></div><a class="btn sec sm" href="#plano">Ver planos</a></div>`
      : html`<button class="btn sec" onClick=${() => setAdd(true)}><${Icon} n="user-plus" s="s" />Adicionar profissional</button>`}
    </div>`;
  }

  /* ---------- Meu plano ---------- */
  function PlanTab({ ctx }) {
    const { PlanCards, brl } = window.UI;
    const sh = ctx.shop, pl = C.planOf(sh), chairs = ctx.pros.filter((p) => p.active !== false).length;
    const [ask, setAsk] = useState(null);
    const serverReady = S.mode === 'local' || sh.plansOnServer;
    const left = S.founderLeft();
    const action = (p) => {
      if (!serverReady) return { label: 'Em breve', disabled: true };
      if (p.id === 'fundador' && sh.plan !== 'fundador') {
        if (sh.founder_left) return { label: 'Indisponível', disabled: true, note: 'Quem sai do Fundador não volta para ele.' };
        if (left === 0) return { label: 'Esgotado', disabled: true };
        if (chairs > 1) return { label: 'Só com 1 cadeira', disabled: true, note: 'Desative os outros profissionais em Equipe.' };
      }
      return { label: C.PLAN_ORDER.indexOf(p.id) > C.PLAN_ORDER.indexOf(sh.plan || 'fundador') ? 'Fazer upgrade' : 'Mudar para este', onClick: () => setAsk(p) };
    };
    const total = C.monthlyCents(pl, chairs);
    return html`<div class="stack" style="max-width:1040px">
      <div class="card pad-l plan-now">
        <div class="row between wrap g12"><div><span class="eyebrow">Plano atual</span><h2 class="t2" style="margin-top:4px">${pl.name}</h2>
          <p class="mut sm" style="margin:4px 0 0">${pl.perChair ? `${brl(pl.price)} × ${chairs} ${chairs === 1 ? 'cadeira' : 'cadeiras'}` : `${brl(pl.price)} com 1 cadeira`}${sh.plan_since ? ' · desde ' + new Date(sh.plan_since).toLocaleDateString('pt-BR') : ''}</p></div>
          <div class="plan-total"><b class="num">${brl(total)}</b><span>/mês</span></div></div>
        <div class="callout" style="margin-top:14px"><${Icon} n="info" s="s" /><span><b>Cobrança ainda não ativada.</b> Por enquanto você usa tudo do seu plano sem pagar. Avisaremos antes da primeira cobrança.${pl.founder ? ' Seu preço de Fundador fica travado enquanto você continuar nele.' : ''}</span></div>
        ${!serverReady && html`<div class="callout" style="margin-top:10px"><${Icon} n="hourglass" s="s" /><span>A troca de plano está sendo ativada no servidor. Você já pode ver os planos; a troca libera em breve.</span></div>`}
      </div>
      <${PlanCards} current=${sh.plan || 'fundador'} founderLeft=${left} action=${action} />
      <p class="xs mut2">Cadeira = profissional ativo na agenda. Confirmação e lembretes chegam por notificação no celular do cliente; o envio automático por WhatsApp entra numa próxima versão.</p>
      ${ask && html`<${Confirm} title=${'Mudar para o plano ' + ask.name + '?'} okLabel="Mudar plano"
        text=${`${ask.perChair ? brl(ask.price) + ' por cadeira (' + brl(C.monthlyCents(ask, chairs)) + '/mês hoje)' : brl(ask.price) + '/mês'}.${sh.plan === 'fundador' && ask.id !== 'fundador' ? ' Atenção: ao sair do Fundador você perde esse preço e não volta para ele.' : ''} A cobrança ainda não está ativa.`}
        onOk=${async () => { await S.setPlan(sh.id, ask.id); toast(`Plano ${ask.name} ativado`); haptic(); }} onClose=${() => setAsk(null)} />`}
    </div>`;
  }

  /* ---------- Aparência ---------- */
  function LookTab({ theme, setTheme }) {
    return html`<div class="stack" style="max-width:720px"><div class="card pad-l stack">
      <h2 class="t3">Tema</h2>
      <${Seg} label="Tema" value=${theme} onChange=${setTheme} options=${[{ value: 'dark', label: 'Escuro' }, { value: 'light', label: 'Claro' }, { value: 'auto', label: 'Automático' }]} />
      <p class="hint" style="margin:0">Vale para este aparelho. A cor de destaque fica em Perfil público.</p></div></div>`;
  }

  /* ---------- Conta ---------- */
  function AccountTab({ ctx }) {
    const [pw, setPw] = useState({ a: '', b: '' }); const [del, setDel] = useState(false); const [exp, setExp] = useState('');
    const kb = Math.round(S.usageBytes() / 1024);
    return html`<div class="stack" style="max-width:720px">
      <div class="card pad-l stack"><h2 class="t3">Conta</h2>
        <div class="row"><${Avatar} name=${ctx.user.name} cls="l" /><div><b>${ctx.user.name}</b><div class="mut sm">${ctx.user.email}</div></div></div>
        ${(!ctx.shop.demo || ctx.shop.test) && html`<div class="f2"><${Input} label="Senha atual" type="password" autocomplete="current-password" value=${pw.a} onInput=${(v) => setPw({ ...pw, a: v })} /><${Input} label="Nova senha" type="password" autocomplete="new-password" value=${pw.b} onInput=${(v) => setPw({ ...pw, b: v })} hint="Mínimo 8 caracteres" /></div>
        <button class="btn sec" onClick=${async () => { try { await S.changePassword(pw.a, pw.b); setPw({ a: '', b: '' }); toast('Senha alterada'); } catch (e) { fail(e); } }}>Alterar senha</button>`}
      </div>
      ${S.mode === 'remote' ? html`<div class="card pad-l stack"><div class="row between"><h2 class="t3">Banco de dados</h2><span class="badge completed">Conectado</span></div>
        <p class="mut sm" style="margin:0">Seus dados ficam no servidor (Supabase, São Paulo), protegidos por regras de acesso por barbearia, e sincronizam em tempo real entre aparelhos.</p></div>`
      : html`<div class="card pad-l stack"><div class="row between"><h2 class="t3">Banco de dados</h2><span class="badge pending">Modo local</span></div>
        <p class="mut sm" style="margin:0">Seus dados estão salvos só neste navegador (${kb} KB usados). Com o Supabase conectado, eles passam para o PostgreSQL com RLS, as fotos vão para o Storage e o tempo real funciona entre aparelhos.</p>
        <ul class="sm mut" style="margin:0;padding-left:18px;line-height:1.8"><li>Migrações SQL, RLS e reserva atômica: prontas e testadas</li><li>Login por e-mail e recuperação de senha: pendente (Supabase Auth)</li><li>Push: pendente (chaves VAPID + domínio HTTPS)</li></ul>
      </div>`}
      <div class="card pad-l stack"><h2 class="t3">Privacidade (LGPD)</h2>
        <p class="mut sm" style="margin:0">Exporte tudo o que está guardado sobre sua barbearia, ou apague a conta e os dados de clientes.</p>
        <div class="row g8 wrap"><button class="btn sec" onClick=${() => { const j = S.exportJSON(); setExp(j); copyText(j, 'Dados copiados'); }}><${Icon} n="copy" s="s" />Copiar meus dados (JSON)</button>
          <a class="btn ghost" href="#privacidade">Política de privacidade</a></div>
        ${exp && html`<textarea class="inp" readonly style="min-height:120px;font-family:ui-monospace,monospace;font-size:12px" aria-label="Dados exportados">${exp.slice(0, 4000)}${exp.length > 4000 ? '\n…' : ''}</textarea>`}
      </div>
      <div class="row g8 wrap"><button class="btn sec" onClick=${() => { S.signOut(); location.hash = '#entrar'; }}><${Icon} n="log-out" s="s" />Sair</button>
        <button class="btn dan" onClick=${() => setDel(true)}><${Icon} n="trash-2" s="s" />Excluir conta</button></div>
      ${del && html`<${Confirm} title="Excluir conta?" text="Sua barbearia, serviços, agenda, clientes e pagamentos serão apagados deste navegador. Não dá para desfazer." okLabel="Excluir tudo" danger onOk=${async () => { window.__bye = true; location.hash = '#landing'; await S.deleteAccount(); }} onClose=${() => setDel(false)} />`}
    </div>`;
  }

  window.SettingsUI = { Settings, MiniPreview, ACCENTS };
})();
