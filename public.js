/* BARBER OS — landing, autenticação, onboarding, perfil público e agendamento do cliente */
(function () {
  'use strict';
  const C = window.Core, S = window.Store;
  const { html, useState, useEffect, useMemo, useRef, Icon, Logo, Brand, Avatar, Empty, Sheet, Confirm, Input, Textarea, Select, PhoneInput, ImageUpload, DateStrip,
    useStore, useNow, toast, fail, copyText, haptic, today, longDate, shortDate, relDay, initials, firstName, waLink, publicUrl, WD, WDL } = window.UI;
  const { MiniPreview } = window.SettingsUI;
  const { svcPhoto } = window.Screens;

  const MINE = 'barberos:minhas-reservas';
  const mineList = () => { try { return JSON.parse(localStorage.getItem(MINE) || '[]'); } catch (e) { return []; } };
  const saveMine = (item) => { try { localStorage.setItem(MINE, JSON.stringify([item, ...mineList().filter((x) => x.token !== item.token)].slice(0, 10))); } catch (e) {} };
  const pushSupported = () => window.UI.pushReady() && !(window.UI.isIOS() && !window.UI.isStandalone());
  const durLabel = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? C.pad(m % 60) : ''}`);

  /* =================================================================== LANDING */
  function Landing() {
    const [busy, setBusy] = useState(false);
    const demo = async () => { setBusy(true); try { await S.enterDemo(); } catch (e) { fail(e); setBusy(false); } };
    const bars = [38, 52, 30, 61, 74, 92, 58];
    return html`<div class="land fadein">
      <nav class="land-nav"><${Brand} href="#landing" h=${64} /><div class="row g8"><a class="btn ghost hide-s" href="#planos" onClick=${(e) => { e.preventDefault(); document.getElementById('planos').scrollIntoView({ behavior: 'smooth' }); }}>Planos</a><a class="btn ghost" href="#entrar">Entrar</a><a class="btn pri" href="#criar-conta">Criar conta</a></div></nav>
      <section class="hero">
        <div>
          <span class="pill" style="margin-bottom:22px"><${Icon} n="scissors" s="s" cls="acc" />Para barbeiros independentes e barbearias</span>
          <h1>Sua cadeira cheia. Sua agenda em ordem.</h1>
          <p class="lead">Um link seu para o cliente escolher o corte e reservar um horário livre em menos de um minuto. Você acompanha a agenda e o faturamento em tempo real.</p>
          <div class="row g8 wrap"><a class="btn pri lg" href="#criar-conta">Criar minha conta<${Icon} n="arrow-right" s="s" /></a>
            <button class="btn sec lg" onClick=${demo} disabled=${busy}>${busy ? html`<span class="spin"></span>` : html`<${Icon} n="eye" s="s" />`}Explorar demonstração</button></div>
          <p class="sm mut2" style="margin-top:14px">A demonstração usa dados fictícios e fica marcada como tal.</p>
          <div class="strip">${[['calendar-check', 'Sem horário duplicado'], ['smartphone', 'Cliente agenda sem instalar'], ['wallet', 'PIX, dinheiro e cartão']].map(([i, l]) => html`<span><${Icon} n=${i} s="s" />${l}</span>`)}</div>
        </div>
        <div aria-hidden="true" class="hero-art">
          <div class="notif-float"><span class="ni"><${Icon} n="calendar-plus" s="s" /></span><div><b>Novo agendamento</b><p>Lucas S. marcou Corte clássico para hoje às 16:00.</p></div></div>
          <div class="notif-float two"><span class="ni"><${Icon} n="wallet" s="s" /></span><div><b>R$ 75,00 recebido</b><p>Corte + barba · PIX</p></div></div>
          <div class="phone"><div class="phone-notch"></div><div class="phone-in" style="padding:46px 16px 16px;font-size:12px">
            <div class="row between"><div class="row g8"><img src="img/avatar.jpg" style="width:30px;height:30px;border-radius:50%;object-fit:cover" alt="" /><b style="font-family:Manrope,Inter,sans-serif;font-size:15px">Bom dia, Marcos</b></div><${Icon} n="bell" s="s" /></div>
            <div style="margin-top:14px;padding:12px;border-radius:14px;background:#1B1D20;border:1px solid rgba(245,242,236,.08)">
              <div class="row between"><b style="font-size:12px">Próximo atendimento</b><span style="font-size:10px;font-weight:700;color:#F9A21B;background:rgba(195,154,112,.15);padding:3px 7px;border-radius:9px">em 19 min</span></div>
              <div class="row" style="margin-top:10px;gap:10px"><img src="img/svc-classico.jpg" style="width:44px;height:44px;border-radius:10px;object-fit:cover" alt="" /><div><b style="font-size:13px">Lucas S.</b><div style="color:rgba(245,242,236,.6)">Corte clássico · 10:00</div></div></div></div>
            <div class="grid" style="grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px">${[['6', 'Agendam.'], ['R$ 435', 'Recebido'], ['R$ 72', 'Ticket']].map(([v, l]) => html`<div style="padding:10px;border-radius:12px;background:#1B1D20;border:1px solid rgba(245,242,236,.08)"><b style="font-family:Manrope,Inter,sans-serif;font-size:14px">${v}</b><div style="color:rgba(245,242,236,.55);font-size:10px">${l}</div></div>`)}</div>
            <div style="margin-top:10px;padding:12px;border-radius:14px;background:#1B1D20;border:1px solid rgba(245,242,236,.08)"><b>Semana</b>
              <div class="row" style="align-items:flex-end;gap:7px;height:84px;margin-top:8px">${bars.map((b, i) => html`<div style=${`flex:1;height:${b}%;border-radius:5px;background:${i === 5 ? '#F9A21B' : 'rgba(195,154,112,.45)'}`}></div>`)}</div></div>
            ${[['09:00', 'Rafael M.', 'Corte clássico'], ['10:00', 'João P.', 'Corte + barba'], ['11:00', '', 'Horário disponível']].map(([t, n, s]) => html`<div class="row" style="margin-top:8px;padding:10px;border-radius:12px;${n ? 'background:#1B1D20' : 'border:1px dashed rgba(245,242,236,.16)'}"><b style="font-family:Manrope,Inter,sans-serif;width:40px">${t}</b><span style=${n ? '' : 'color:rgba(245,242,236,.5)'}>${n ? html`<b>${n}</b> · ` : ''}${s}</span></div>`)}
          </div></div>
          <p class="xs mut2" style="text-align:center;margin-top:14px">Ilustração da tela inicial</p>
        </div>
      </section>
      <section class="feat">
        ${[['link', 'Link só seu', 'Página com banner, fotos dos cortes, preços e botão de agendar. Abre direto no WhatsApp do cliente.'],
           ['calendar-check', 'Sem horário duplicado', 'A duração de cada serviço define a grade. Dois clientes nunca ficam com o mesmo horário.'],
           ['bell-ring', 'Avisos que chegam', 'Central de notificações no app e push no celular quando configurado, com lembretes 24h e 1h antes.'],
           ['chart-column', 'Faturamento de verdade', 'Recebido, previsto e ticket médio vindos da sua agenda. Cancelamento não vira receita.']]
          .map(([i, t, d]) => html`<div class="card"><span class="fi"><${Icon} n=${i} /></span><h3 class="t3">${t}</h3><p>${d}</p></div>`)}
      </section>
      <section class="pricing" id="planos">
        <div class="pricing-h"><span class="pill"><${Icon} n="crown" s="s" cls="acc" />Planos</span><h2 class="t1">Um preço por cadeira. Sem fidelidade.</h2>
          <p class="mut">Comece no Fundador enquanto houver vaga: o preço fica travado para sempre. Mude de plano quando quiser.</p></div>
        <${window.UI.PlanCards} founderLeft=${S.founderLeft()} action=${(p) => ({ label: p.founder ? 'Garantir minha vaga' : 'Começar no ' + p.name, href: '#criar-conta',
          onClick: () => { try { sessionStorage.setItem('agendcort:plan', p.id); } catch (e) {} }, note: p.founder && S.founderLeft() === 0 ? 'Vagas esgotadas: você começa no Profissional.' : '' })} />
        <p class="xs mut2" style="text-align:center;margin-top:14px">Cadeira = profissional atendendo na agenda. Confirmação e lembretes chegam por notificação no celular do cliente; envio automático por WhatsApp em breve.</p>
      </section>
      <footer class="land-nav sm mut" style="padding-bottom:32px"><span>© ${new Date().getFullYear()} AgendCort</span><a href="#privacidade">Privacidade</a></footer>
    </div>`;
  }

  /* =================================================================== AUTH */
  function AuthShell({ title, sub, children, foot }) {
    return html`<div class="auth2"><aside class="auth-art" aria-hidden="true">
      <${Brand} href="#landing" h=${150} />
      <div><h2>Sua cadeira cheia. Sua agenda em ordem.</h2>
        <ul>${['Link próprio para o cliente agendar', 'Horários calculados pela duração do corte', 'Faturamento do dia em tempo real'].map((l) => html`<li><${Icon} n="circle-check" s="s" />${l}</li>`)}</ul></div>
      <span class="xs" style="opacity:.6">© ${new Date().getFullYear()} AgendCort</span>
    </aside><div class="auth fadein"><div class="auth-box">
      <div class="auth-logo" style="margin-bottom:24px"><${Brand} href="#landing" h=${120} /></div>
      <h1 class="t1">${title}</h1>${sub && html`<p class="mut" style="margin:8px 0 0">${sub}</p>`}
      <div class="card pad-l" style="margin-top:22px">${children}</div>
      ${foot && html`<p class="sm mut" style="text-align:center;margin-top:18px">${foot}</p>`}
      ${S.mode === 'local' && !S.persistent && html`<div class="callout" style="margin-top:16px"><${Icon} n="triangle-alert" s="s" /><span>Este navegador bloqueia armazenamento local. Seus dados somem ao fechar a aba até o Supabase ser conectado.</span></div>`}
    </div></div></div>`;
  }
  function Login() {
    const [f, setF] = useState({ email: '', password: '' }); const [busy, setBusy] = useState(false); const [e, setE] = useState('');
    const submit = async (ev) => { ev.preventDefault(); setBusy(true); setE(''); try { await S.signIn(f); location.hash = '#inicio'; } catch (er) { setE(er.message); setBusy(false); } };
    return html`<${AuthShell} title="Bem-vindo de volta" sub="Entre para ver sua agenda." foot=${html`Novo por aqui? <a class="acc" href="#criar-conta">Criar conta</a>`}>
      <form class="stack" onSubmit=${submit} noValidate>
        <${Input} label="E-mail ou usuário" type="text" inputmode="email" autocapitalize="none" autocomplete="username" value=${f.email} onInput=${(v) => setF({ ...f, email: v })} autofocus />
        <${Input} label="Senha" type="password" autocomplete="current-password" value=${f.password} onInput=${(v) => setF({ ...f, password: v })} />
        ${e && html`<p class="err" role="alert" style="margin:0">${e}</p>`}
        <button class="btn pri lg block" disabled=${busy}>${busy ? html`<span class="spin"></span>` : 'Entrar'}</button>
        <p class="xs mut2 row g8" style="justify-content:center;margin:0"><${Icon} n="lock" s="s" />Você continua conectado neste aparelho até tocar em Sair.</p>
        <a class="sm mut" href="#recuperar" style="text-align:center;display:block">Esqueci minha senha</a>
      </form>
    </${AuthShell}>`;
  }
  function Signup() {
    const [f, setF] = useState({ name: '', proName: '', email: '', password: '' }); const [busy, setBusy] = useState(false); const [e, setE] = useState(''); const [ok, setOk] = useState(false); const [sent, setSent] = useState(false);
    const submit = async (ev) => { ev.preventDefault(); if (!ok) return setE('Aceite os termos e a política de privacidade para continuar.'); setBusy(true); setE(''); try { const r = await S.signUp(f); if (r && r.needsConfirm) { setSent(true); setBusy(false); } else location.hash = '#onboarding'; } catch (er) { setE(er.message); setBusy(false); } };
    if (sent) return html`<${AuthShell} title="Confira seu e-mail" sub=${'Enviamos um link de confirmação para ' + f.email + '.'} foot=${html`Já confirmou? <a class="acc" href="#entrar">Entrar</a>`}>
      <div class="callout"><${Icon} n="mail" s="s" /><span>Abra o e-mail e toque em <b>Confirmar</b>. Você volta direto para montar sua página. Não chegou? Veja o spam.</span></div></${AuthShell}>`;
    return html`<${AuthShell} title="Crie sua conta" sub="Leva 2 minutos. Você sai com seu link pronto." foot=${html`Já tem conta? <a class="acc" href="#entrar">Entrar</a>`}>
      <form class="stack" onSubmit=${submit} noValidate>
        <${Input} label="Seu nome" autocomplete="name" value=${f.name} onInput=${(v) => setF({ ...f, name: v })} autofocus />
        <${Input} label="Nome profissional" placeholder="Como os clientes te conhecem" value=${f.proName} onInput=${(v) => setF({ ...f, proName: v })} />
        <${Input} label="E-mail" type="email" autocomplete="email" value=${f.email} onInput=${(v) => setF({ ...f, email: v })} />
        <${Input} label="Senha" type="password" autocomplete="new-password" hint="Mínimo de 8 caracteres" value=${f.password} onInput=${(v) => setF({ ...f, password: v })} />
        <label class="check"><input type="checkbox" checked=${ok} onChange=${(ev) => setOk(ev.target.checked)} /><span class="sm mut">Li e aceito a <a class="acc" href="#privacidade">política de privacidade</a>.</span></label>
        ${e && html`<p class="err" role="alert" style="margin:0">${e}</p>`}
        <button class="btn pri lg block" disabled=${busy}>${busy ? html`<span class="spin"></span>` : 'Criar conta'}</button>
      </form></${AuthShell}>`;
  }
  function Recover() {
    const [email, setEmail] = useState(''); const [sent, setSent] = useState(false); const [busy, setBusy] = useState(false);
    const send = async (e) => { e.preventDefault(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return toast('E-mail inválido', 'bad'); if (S.mode === 'local') return setSent(true); setBusy(true); try { await S.resetPassword(email); setSent(true); } catch (er) { fail(er); } finally { setBusy(false); } };
    return html`<${AuthShell} title="Recuperar senha" sub="Enviamos um link seguro para o seu e-mail." foot=${html`<a class="acc" href="#entrar">Voltar para entrar</a>`}>
      ${sent && S.mode === 'remote' ? html`<div class="callout"><${Icon} n="mail" s="s" /><span><b>Pronto.</b> Se existir uma conta com ${email}, o link para criar uma nova senha chega em instantes. Veja também o spam.</span></div>`
      : sent ? html`<div class="callout"><${Icon} n="info" s="s" /><span><b>Envio de e-mail ainda não conectado.</b> Nesta versão local não existe servidor de e-mail, então nenhum link foi enviado para ${email}. Com o Supabase Auth ligado, esta tela chama <span class="kbd">resetPasswordForEmail</span> e o link chega na caixa de entrada.</span></div>`
      : html`<form class="stack" onSubmit=${send}>
        <${Input} label="E-mail da conta" type="email" autocomplete="email" value=${email} onInput=${setEmail} autofocus />
        <button class="btn pri lg block" disabled=${busy}>${busy ? html`<span class="spin"></span>` : 'Enviar link'}</button></form>`}</${AuthShell}>`;
  }
  function NewPassword() {
    const [pw, setPw] = useState(''); const [busy, setBusy] = useState(false);
    const save = async (e) => { e.preventDefault(); setBusy(true); try { await S.setNewPassword(pw); toast('Senha alterada'); location.hash = '#inicio'; } catch (er) { fail(er); setBusy(false); } };
    if (S.mode !== 'remote') return html`<${AuthShell} title="Nova senha"><p class="mut" style="margin:0">Disponível quando o app estiver ligado ao servidor.</p></${AuthShell}>`;
    return html`<${AuthShell} title="Crie uma nova senha" sub="Use pelo menos 8 caracteres.">
      <form class="stack" onSubmit=${save}><${Input} label="Nova senha" type="password" autocomplete="new-password" value=${pw} onInput=${setPw} autofocus />
        <button class="btn pri lg block" disabled=${busy || pw.length < 8}>${busy ? html`<span class="spin"></span>` : 'Salvar senha'}</button></form></${AuthShell}>`;
  }

  /* =================================================================== ONBOARDING */
  function suggestSlug(name) {
    let base = C.slugify(name); if (base.length < 3) base = (base ? base + '-' : '') + 'barber';
    let slug = base, i = 2; while (S.slugTaken(slug) && i < 50) slug = `${base}-${i++}`;
    return slug;
  }
  function Onboarding({ user }) {
    const [step, setStep] = useState(0);
    const [f, setF] = useState({ displayName: user.pro_name || user.name, specialty: '', bio: '', avatar: '', banner: '', shopName: '', city: '', whatsapp: '', address: '', slug: suggestSlug(user.pro_name || user.name) });
    const set = (k, v) => setF((o) => ({ ...o, [k]: v }));
    const [busy, setBusy] = useState(false);
    const [plan, setPlan] = useState(() => { let p = null; try { p = sessionStorage.getItem('agendcort:plan'); } catch (e) {} return S.planAvailable(p) ? p : S.planAvailable('fundador') ? 'fundador' : 'profissional'; });
    const slugErr = C.slugError(f.slug, S.slugTaken(f.slug) ? [f.slug] : []);
    const steps = ['Seu perfil', 'Sua barbearia', 'Seu link'];
    const next = async () => {
      if (step === 0 && f.displayName.trim().length < 2) return toast('Informe seu nome profissional', 'bad');
      if (step === 1) { if (f.shopName.trim().length < 2) return toast('Informe o nome da barbearia', 'bad'); if (f.whatsapp && !C.normalizePhoneBR(f.whatsapp)) return toast('WhatsApp inválido', 'bad'); }
      if (step < 2) { setStep(step + 1); haptic(); window.scrollTo(0, 0); return; }
      if (slugErr) return toast(slugErr, 'bad');
      setBusy(true);
      try { await S.createShop({ ...f, plan, whatsapp: f.whatsapp ? C.normalizePhoneBR(f.whatsapp) : '' }); try { sessionStorage.removeItem('agendcort:plan'); } catch (e) {} toast(`Tudo pronto, ${firstName(f.displayName)}. Agora cadastre seus serviços.`); location.hash = '#inicio'; }
      catch (e) { fail(e); setBusy(false); }
    };
    const p = { display_name: f.displayName, specialty: f.specialty, bio: f.bio, avatar: f.avatar, banner: f.banner, shop_name: f.shopName, city: f.city, slug: f.slug };
    return html`<div class="ob fadein">
      <div class="row between" style="margin-bottom:26px"><${Brand} href="#onboarding" h=${56} /><button class="btn ghost sm" onClick=${() => { S.signOut(); location.hash = '#landing'; }}>Sair</button></div>
      <div class="ob-grid"><div>
        <div class="prog"><span class="xs mut">Etapa ${step + 1} de 3 · ${steps[step]}</span><div class="prog-bar"><i style=${`width:${((step + 1) / 3) * 100}%`}></i></div></div>
        <h1 class="t1" style="margin-bottom:6px">${['Como os clientes vão te ver', 'Onde você atende', 'Escolha seu link'][step]}</h1>
        <p class="mut" style="margin:0 0 22px">${['Foto, banner e uma descrição curta. Dá para mudar depois.', 'Essas informações aparecem na sua página pública.', 'É esse endereço que você manda no WhatsApp e coloca no Instagram.'][step]}</p>
        <div class="card pad-l stack">
          ${step === 0 && html`
            <${ImageUpload} label="Banner" value=${f.banner} onChange=${(v) => set('banner', v)} ratio="16/7" max=${1600} hint="Foto horizontal do seu espaço" />
            <div class="row g16" style="align-items:flex-end"><${ImageUpload} label="Foto de perfil" value=${f.avatar} onChange=${(v) => set('avatar', v)} round max=${600} /><p class="hint grow">Opcional agora, mas perfis com foto recebem mais reservas.</p></div>
            <${Input} label="Nome público" value=${f.displayName} onInput=${(v) => { set('displayName', v); }} maxlength="60" />
            <${Input} label="Especialidade" placeholder="Ex.: Degradê, barba e visagismo" value=${f.specialty} onInput=${(v) => set('specialty', v)} maxlength="60" />
            <${Textarea} label="Descrição" placeholder="Uma ou duas frases sobre o seu trabalho." value=${f.bio} onInput=${(v) => set('bio', v)} max=${400} />`}
          ${step === 1 && html`
            <${Input} label="Nome da barbearia" placeholder="Ex.: Barbearia do João" value=${f.shopName} onInput=${(v) => set('shopName', v)} autofocus />
            <div class="f2"><${Input} label="Cidade" placeholder="São Paulo – SP" value=${f.city} onInput=${(v) => set('city', v)} /><${PhoneInput} value=${f.whatsapp} onInput=${(v) => set('whatsapp', v)} hint="Clientes falam com você por aqui" /></div>
            <${Input} label="Endereço (opcional)" placeholder="Rua, número – bairro" value=${f.address} onInput=${(v) => set('address', v)} />`}
          ${step === 2 && html`
            <div class="field"><label for="ob-slug">Seu link</label><div class="prefix"><span>${window.UI.publicUrl("")}</span><input id="ob-slug" class="inp" value=${f.slug} onInput=${(e) => set('slug', C.slugify(e.target.value) || e.target.value.toLowerCase())} aria-invalid=${!!slugErr} autofocus /></div>
              ${slugErr ? html`<span class="err">${slugErr}</span>` : html`<span class="hint" style="color:var(--ok)">Disponível ✓</span>`}</div>
            <div class="callout"><${Icon} n="clock" s="s" /><span>Começamos com segunda a sábado, 9h às 19h, almoço 12h–13h. Ajuste quando quiser em <b>Ajustes › Horários</b>.</span></div>
            <div class="field"><label>Seu plano</label><div class="col g8">${C.PLAN_ORDER.map((k) => { const pl = C.PLANS[k], off = !S.planAvailable(k); return html`<button type="button" class="opt" aria-pressed=${plan === k} disabled=${off} onClick=${() => setPlan(k)}>
              <span class="grow"><b>${pl.name}</b><span class="sm mut" style="display:block">${window.UI.brl(pl.price)}/mês${pl.perChair ? ' por cadeira' : ' · 1 cadeira'}${pl.founder ? (S.founderLeft() == null ? ' · vagas limitadas' : off ? ' · esgotado' : ` · restam ${S.founderLeft()} vagas`) : ''}</span></span>
              <span class="ck">${plan === k && html`<${Icon} n="check" s="s" />`}</span></button>`; })}</div>
              <span class="hint">A cobrança ainda não está ativa. Você pode mudar de plano depois em Meu plano.</span></div>`}
        </div>
        <div class="row g8" style="margin-top:18px">${step > 0 && html`<button class="btn sec lg" onClick=${() => setStep(step - 1)}>Voltar</button>`}<button class="btn pri lg grow" disabled=${busy} onClick=${next}>${busy ? html`<span class="spin"></span>` : step < 2 ? 'Continuar' : 'Criar minha página'}</button></div>
      </div>
      <aside class="ob-prev"><p class="lbl" style="margin:0 0 10px">Pré-visualização</p><${MiniPreview} p=${p} /></aside></div>
    </div>`;
  }

  /* =================================================================== PERFIL PÚBLICO */
  function PublicProfile({ slug, viewer }) {
    useStore(); useNow(60000);
    const page = S.publicPage(slug);
    const [flow, setFlow] = useState(null);
    useEffect(() => { if (page) document.title = `${page.prof.display_name} · Agende seu horário`; return () => { document.title = 'AgendCort'; }; }, [slug, !!page]);
    if (page === undefined) return html`<div class="pub"><div class="pub-wrap"><div class="skel" style="height:280px;border-radius:0"></div><div style="padding:0 20px;margin-top:-56px" class="stack"><div class="skel" style="width:112px;height:112px;border-radius:50%"></div><div class="skel" style="height:36px;width:60%"></div><div class="skel" style="height:18px;width:40%"></div><div class="skel" style="height:80px"></div></div></div></div>`;
    if (!page) return html`<${NotFound} text="Esse link não existe ou a página foi pausada pelo barbeiro." />`;
    const { prof, profile, shop, services, team, gallery } = page;
    const tz = shop.timezone, t = today(tz);
    const accent = profile.accent || '#F9A21B';
    const minSvc = services.reduce((m, s) => (!m || s.duration_min < m.duration_min ? s : m), null);
    const nextFree = minSvc && S.nextFree(prof.id, minSvc.id, t);
    const isOwner = viewer && viewer.shop && viewer.shop.id === shop.id;
    const url = 'https://' + publicUrl(slug);
    const share = async () => { if (!window.UI.linkLive(slug)) return toast(window.UI.PREVIEW_MSG); try { if (navigator.share) { await navigator.share({ title: prof.display_name, url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; } copyText(url); };
    const wd = C.weekdayOf(t);
    return html`<div class="pub fadein" style=${`--acc:${accent}`}>
      ${isOwner && html`<div class="owner-bar"><span class="row g8"><${Icon} n="eye" s="s" />Você está vendo sua página pública</span><a class="btn sm sec" href="#ajustes">Editar</a></div>`}
      ${shop.demo && html`<div class="demo-flag"><${Icon} n="info" s="s" />${shop.test ? 'Página de teste' : 'Página de demonstração'} com dados fictícios</div>`}
      ${profile.banner && html`<div class="pub-bd" aria-hidden="true" style=${`background-image:url("${String(profile.banner).replace(/"/g, '%22')}")`}></div>`}
      <div class="pub-wrap">
        <div class="banner">
          ${profile.banner ? html`<img src=${profile.banner} alt=${'Espaço de ' + shop.name} />` : html`<div class="banner-ph"><img src="img/logo.webp" alt="" class="banner-logo" /></div>`}
          <div class="pub-top">${isOwner ? html`<a class="ibtn glass" href="#inicio" aria-label="Voltar ao painel"><${Icon} n="chevron-left" /></a>` : html`<span></span>`}<button class="ibtn glass" onClick=${share} aria-label="Compartilhar"><${Icon} n="share-2" /></button></div>
        </div>
        <div class="pub-head">
          ${profile.avatar ? html`<img class="pub-av" src=${profile.avatar} alt=${prof.display_name} />` : html`<div class="pub-av">${initials(prof.display_name)}</div>`}
          <h1>${prof.display_name}</h1>
          <div class="mut" style="margin-top:4px">${shop.name}</div>
          <div class="row wrap g8" style="margin-top:10px">
            ${prof.specialty && html`<span class="pill"><${Icon} n="scissors" s="s" cls="acc" />${prof.specialty}</span>`}
            ${shop.city && html`<span class="pill"><${Icon} n="map-pin" s="s" cls="acc" />${shop.city}</span>`}
            ${nextFree ? html`<span class="pill"><i class="live"></i>Próximo horário: ${relDay(nextFree.ymd, tz).toLowerCase()} às ${nextFree.slot.label}</span>` : services.length ? html`<span class="pill"><i class="off"></i>Agenda cheia nos próximos dias</span>` : ''}
          </div>
          ${profile.bio && html`<p style="margin:16px 0 0;font-size:16px;line-height:1.6;max-width:60ch">${profile.bio}</p>`}
          <div class="row g8 wrap" style="margin-top:20px">
            <button class="btn pri lg" onClick=${() => setFlow({})} disabled=${!services.length}><${Icon} n="calendar" s="s" />Agendar horário</button>
            ${shop.whatsapp && html`<a class="btn sec lg" href=${waLink(shop.whatsapp, `Olá ${firstName(prof.display_name)}! Vi sua página no AgendCort.`)} target="_blank" rel="noopener"><${Icon} n="message-circle" s="s" />WhatsApp</a>`}
          </div>
          <div class="row g8" style="margin-top:12px"><span class="kbd grow ellip" style="padding:10px 12px">${publicUrl(slug)}</span><button class="btn sec sm" onClick=${() => window.UI.copyLink(slug)}><${Icon} n="copy" s="s" />Copiar link</button></div>
        </div>

        <section class="pub-sec"><h2>Serviços</h2>
          ${services.length ? html`<div class="col g8">${services.map((s) => html`<div class=${'card svc' + (C.isOpenSvc(s) ? ' open' : '')} key=${s.id}>${svcPhoto(s)}
            <div class="grow"><b class="t3">${s.name}</b>${s.description && html`<div class="sm mut" style="margin-top:2px">${s.description}</div>`}<div class="row g8 sm mut" style="margin-top:6px"><span class="price">${C.priceText(s.price_cents, C.isOpenSvc(s))}</span>·<span class="row g4"><${Icon} n="clock" s="s" />${durLabel(s.duration_min)}</span></div></div>
            <button class="btn sec sm" onClick=${() => setFlow({ sid: s.id })}>Agendar</button></div>`)}</div>`
          : html`<div class="card"><${Empty} icon="scissors" title="Catálogo em preparação" text="Fale pelo WhatsApp para marcar enquanto isso." /></div>`}</section>

        ${gallery.length > 0 && html`<${Gallery} items=${gallery} />`}

        ${team.length > 1 && html`<section class="pub-sec"><h2>Equipe</h2><div class="row g16 wrap">${team.map((p) => html`<a href=${'#b-' + (p.profile || {}).slug} class="col g4" style="align-items:center;text-decoration:none;width:84px"><${Avatar} src=${(p.profile || {}).avatar} name=${p.display_name} cls="l" /><span class="sm" style="text-align:center">${firstName(p.display_name)}</span></a>`)}</div></section>`}

        <section class="pub-sec"><h2>Informações</h2><div class="card pad-l stack">
          ${shop.address && html`<div class="row" style="align-items:flex-start"><${Icon} n="map-pin" cls="acc" /><div><b>Endereço</b><div class="mut">${shop.address}${shop.city ? ', ' + shop.city : ''}</div><a class="sm acc" href=${'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(shop.address + ' ' + shop.city)} target="_blank" rel="noopener">Abrir no mapa</a></div></div>`}
          <div class="row" style="align-items:flex-start"><${Icon} n="clock" cls="acc" /><div class="grow"><b>Horário de funcionamento</b>
            <div class="hours" style="margin-top:8px">${[1, 2, 3, 4, 5, 6, 0].map((i) => { const d = prof.schedule.hours[i]; return html`<span class=${i === wd ? 'today' : 'mut'} style="text-transform:capitalize">${WDL[i]}</span><span class=${'num ' + (i === wd ? 'today' : '')}>${d.enabled ? `${d.start} – ${d.end}` : 'Fechado'}</span>`; })}</div></div></div>
          ${shop.instagram && html`<div class="row"><${Icon} n="instagram" cls="acc" /><a href=${'https://instagram.com/' + encodeURIComponent(shop.instagram)} target="_blank" rel="noopener">@${shop.instagram}</a></div>`}
          ${shop.whatsapp && html`<div class="row"><${Icon} n="phone" cls="acc" /><span class="num">${C.formatPhoneBR(shop.whatsapp)}</span></div>`}
        </div></section>
        <p class="xs mut2" style="text-align:center;margin:36px 0 0">Agendamento por <a href="#landing">AgendCort</a> · <a href="#privacidade">Privacidade</a> · <a href="#reserva">Minhas reservas</a></p>
      </div>
      ${services.length > 0 && !flow && html`<div class="cta-bar"><button class="btn pri lg" onClick=${() => setFlow({})}><${Icon} n="calendar" s="s" />Agendar horário${nextFree ? html`<span style="font-weight:500;opacity:.8"> · ${relDay(nextFree.ymd, tz).toLowerCase()} ${nextFree.slot.label}</span>` : ''}</button></div>`}
      ${flow && html`<${BookingFlow} page=${page} initial=${flow} onClose=${() => setFlow(null)} />`}
    </div>`;
  }

  function Gallery({ items }) {
    const ref = useRef();
    const go = (d) => { const el = ref.current; el && el.scrollBy({ left: d * el.clientWidth * 0.7, behavior: 'smooth' }); };
    return html`<section class="pub-sec"><div class="row between" style="margin-bottom:14px"><h2 style="margin:0">Galeria de cortes</h2><div class="row g4"><button class="ibtn sm" aria-label="Anterior" onClick=${() => go(-1)}><${Icon} n="chevron-left" /></button><button class="ibtn sm" aria-label="Próxima" onClick=${() => go(1)}><${Icon} n="chevron-right" /></button></div></div>
      <div class="gal" ref=${ref} tabindex="0" aria-label="Galeria de cortes" onKeyDown=${(e) => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); }}>${items.map((g) => html`<img src=${g.image} alt=${g.caption || 'Corte realizado'} loading="lazy" key=${g.id} />`)}</div></section>`;
  }

  /* =================================================================== FLUXO DE AGENDAMENTO */
  function BookingFlow({ page, initial, onClose }) {
    useStore();
    const { shop, services, team, profile } = page;
    const tz = shop.timezone, t = today(tz);
    const multi = team.length > 1;
    const [sid, setSid] = useState(initial.sid || null);
    const [pid, setPid] = useState(multi ? null : page.prof.id);
    const [date, setDate] = useState(null); const [slot, setSlot] = useState(null);
    const [f, setF] = useState({ name: '', phone: '', notify: false, err: {} });
    const [busy, setBusy] = useState(false); const [done, setDone] = useState(null);
    const mineRef = useRef(false);
    const order = multi ? ['svc', 'pro', 'time', 'you'] : ['svc', 'time', 'you'];
    const [step, setStep] = useState(initial.sid ? 1 : 0);
    const cur = order[step];
    const svc = services.find((s) => s.id === sid);
    const prof = team.find((p) => p.id === pid) || page.prof;
    const avail = useMemo(() => {
      if (!svc || !pid) return {};
      const out = {}; for (let i = 0; i < 21; i++) { const d = C.addDays(t, i); out[d] = S.slots(pid, sid, d); } return out;
    }, [sid, pid, S.version()]);
    const loadingSlots = !!(svc && pid && S.slotsLoading(pid, sid));
    useEffect(() => { if (cur === 'time' && !date) { const first = Object.keys(avail).find((d) => avail[d].length); if (first) setDate(first); } }, [cur, avail]);
    // tempo real: se o horário escolhido sumiu, avisa
    useEffect(() => { if (mineRef.current) return; if (slot && date && avail[date] && !avail[date].some((s) => s.start === slot)) { setSlot(null); toast('Esse horário acabou de ser reservado. Escolha outro.', 'bad'); haptic(40); } }, [avail]);
    useEffect(() => { const onKey = (e) => e.key === 'Escape' && !busy && onClose(); document.addEventListener('keydown', onKey); document.body.style.overflow = 'hidden'; return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; }; }, []);
    const go = (n) => { setStep(n); haptic(); const el = document.querySelector('.flow'); el && el.scrollTo(0, 0); };
    const canNext = cur === 'svc' ? !!sid : cur === 'pro' ? !!pid : cur === 'time' ? !!slot : true;
    const confirm = async () => {
      const err = {}; if (f.name.trim().length < 2) err.name = 'Como podemos te chamar?'; if (!C.normalizePhoneBR(f.phone)) err.phone = 'Telefone com DDD, ex.: (11) 98765-4321';
      setF({ ...f, err }); if (Object.keys(err).length) return;
      setBusy(true); mineRef.current = true;
      try {
        const r = await S.book({ professional_id: pid, service_id: sid, start_at: slot, name: f.name, phone: f.phone, notify: f.notify, note: f.note || '' });
        saveMine({ token: r.token, code: r.code, slug: profile.slug, start_at: r.appointment.start_at });
        if (f.notify && pushSupported()) {
          try { if ((await Notification.requestPermission()) === 'granted') { const s = await window.UI.subscribePush(); await S.subscribeClientPush(r.token, s); } } catch (e) { /* lembrete por push é opcional: a reserva já está confirmada */ }
        }
        setDone({ ...r, name: f.name }); haptic(20);
      } catch (e) { mineRef.current = false; fail(e); setBusy(false); if (/ocupado/.test(e.message)) { setSlot(null); go(order.indexOf('time')); } }
    };
    if (done) return html`<div class="flow" role="dialog" aria-modal="true" aria-label="Reserva confirmada"><div class="flow-in"><${Receipt} r=${done} svc=${svc} prof=${prof} shop=${shop} onClose=${onClose} /></div></div>`;
    const pct = ((step + 1) / order.length) * 100;
    return html`<div class="flow" role="dialog" aria-modal="true" aria-label="Agendar horário" style=${`--acc:${profile.accent || '#F9A21B'}`}>
      <div class="flow-in">
        <div class="row between"><button class="ibtn" aria-label=${step ? 'Voltar' : 'Fechar'} onClick=${() => (step ? go(step - 1) : onClose())}><${Icon} n=${step ? 'chevron-left' : 'x'} /></button>
          <span class="row g8"><${Avatar} src=${profile.avatar} name=${page.prof.display_name} cls="s" /><b class="sm">${shop.name}</b></span><span style="width:44px"></span></div>
        <div class="stepper" style=${`--n:${order.length}`} role="progressbar" aria-valuenow=${step + 1} aria-valuemin="1" aria-valuemax=${order.length} aria-label=${`Etapa ${step + 1} de ${order.length}`}>
          ${order.map((k, i) => html`<span class=${i === step ? 'on' : i < step ? 'done' : ''}>${{ svc: 'Serviço', pro: 'Profissional', time: 'Horário', you: 'Seus dados' }[k]}</span>`)}</div>
        ${cur === 'svc' && html`<h1 class="t1" style="margin-bottom:6px">Qual vai ser hoje?</h1>${profile.welcome ? html`<p class="mut" style="margin:0 0 18px">${profile.welcome}</p>` : html`<p class="mut" style="margin:0 0 18px">Escolha o serviço. A duração já reserva o tempo certo.</p>`}
          <div class="col g8">${services.map((s) => html`<button class="opt" aria-pressed=${sid === s.id} onClick=${() => { setSid(s.id); setSlot(null); setDate(null); haptic(); }}>
            ${s.photo ? html`<img src=${s.photo} alt="" style="width:56px;height:56px;border-radius:12px;object-fit:cover;flex:none" />` : html`<div class="svc-ph" style="width:56px;height:56px"><${Icon} n="scissors" /></div>`}
            <span class="grow"><b>${s.name}</b><span class="sm mut row g4" style="margin-top:2px"><${Icon} n="clock" s="s" />${durLabel(s.duration_min)}</span></span>
            <span class="price">${C.priceText(s.price_cents, C.isOpenSvc(s))}</span><span class="ck">${sid === s.id && html`<${Icon} n="check" s="s" />`}</span></button>`)}</div>`}
        ${cur === 'pro' && html`<h1 class="t1" style="margin-bottom:18px">Com quem?</h1>
          <div class="col g8">${team.map((p) => html`<button class="opt" aria-pressed=${pid === p.id} onClick=${() => { setPid(p.id); setSlot(null); setDate(null); haptic(); }}>
            <${Avatar} src=${(p.profile || {}).avatar} name=${p.display_name} cls="l" /><span class="grow"><b>${p.display_name}</b><span class="sm mut" style="display:block">${p.specialty || 'Barbeiro'}</span></span><span class="ck">${pid === p.id && html`<${Icon} n="check" s="s" />`}</span></button>`)}</div>`}
        ${cur === 'time' && html`<h1 class="t1" style="margin-bottom:6px">Escolha o horário</h1><p class="mut" style="margin:0 0 18px">${svc.name} · ${durLabel(svc.duration_min)}${multi ? ' com ' + firstName(prof.display_name) : ''}. Só aparecem horários realmente livres.</p>
          <${DateStrip} value=${date} onChange=${(d) => { setDate(d); setSlot(null); }} start=${t} days=${21} tz=${tz} disabledFn=${(d) => !(avail[d] || []).length} markFn=${(d) => (avail[d] || []).length} />
          <div style="margin-top:18px">${date && (avail[date] || []).length ? html`<p class="sm mut" style="margin:0 0 10px">${window.UI.cap(longDate(date))} · ${avail[date].length} horários</p>
            ${[['Manhã', 0, 720], ['Tarde', 720, 1080], ['Noite', 1080, 1440]].map(([l, a, b]) => { const list = avail[date].filter((s) => { const m = C.toMin(s.label); return m >= a && m < b; }); return list.length ? html`<div style="margin-bottom:14px"><div class="xs mut2" style="font-weight:600;margin-bottom:8px">${l}</div><div class="slots">${list.map((s) => html`<button class="slot" aria-pressed=${slot === s.start} onClick=${() => { setSlot(s.start); haptic(); }}>${s.label}</button>`)}</div></div>` : null; })}`
            : loadingSlots ? html`<div class="slots">${Array.from({ length: 8 }, () => html`<div class="skel" style="height:46px"></div>`)}</div>` : html`<${Empty} icon="calendar-x" title="Sem horários livres" text="Tente outra data ou fale pelo WhatsApp." />`}</div>
          ${C.can(shop, 'espera') && html`<${WaitlistJoin} shop=${shop} prof=${prof} svc=${svc} tz=${tz} avail=${avail} />`}`}
        ${cur === 'you' && html`<h1 class="t1" style="margin-bottom:18px">Quase lá</h1>
          <div class="card pad" style="margin-bottom:16px"><div class="row">${svc.photo ? html`<img src=${svc.photo} alt="" style="width:52px;height:52px;border-radius:12px;object-fit:cover" />` : ''}<div class="grow"><b>${svc.name}</b><div class="sm mut num">${window.UI.cap(longDate(C.ymdOf(slot, tz)))} · ${C.hmOf(slot, tz)}</div><div class="sm mut">com ${prof.display_name}</div></div><span class="price">${C.priceText(svc.price_cents, C.isOpenSvc(svc))}</span></div></div>
          <div class="stack">
            <${Input} label="Seu nome" autocomplete="name" value=${f.name} onInput=${(v) => setF({ ...f, name: v })} error=${f.err.name} autofocus />
            <${PhoneInput} label="Celular (WhatsApp)" value=${f.phone} onInput=${(v) => setF({ ...f, phone: v })} error=${f.err.phone} />
            ${C.isOpenSvc(svc) && html`<${Textarea} label="Qual corte você quer?" placeholder="Ex.: mullet com risquinho, pigmentação na barba…" value=${f.note || ''} onInput=${(v) => setF({ ...f, note: v })} max=${200} hint="O barbeiro vê isso na agenda e combina o valor com você." />`}
            ${pushSupported() && html`<label class="check"><input type="checkbox" checked=${f.notify} onChange=${(e) => setF({ ...f, notify: e.target.checked })} /><span>${C.can(shop, 'lembrete') ? 'Quero a confirmação e lembretes neste aparelho, 24h e 1h antes.' : 'Quero receber a confirmação neste aparelho.'}<br/><span class="sm mut">Pedimos permissão só depois que você confirmar.</span></span></label>`}
            <p class="xs mut" style="margin:0">Usamos seu nome e telefone só para este atendimento. Sem cadastro, sem senha. <a href="#privacidade" class="acc">Privacidade</a></p>
          </div>`}
      </div>
      <div class="flow-foot"><div>
        ${cur !== 'svc' && svc && html`<div class="grow sm" style="min-width:0"><b class="ellip" style="display:block">${svc.name}</b><span class="mut num">${slot ? `${shortDate(C.ymdOf(slot, tz))} · ${C.hmOf(slot, tz)}` : C.priceText(svc.price_cents, C.isOpenSvc(svc))}</span></div>`}
        ${cur === 'you' ? html`<button class="btn pri lg ${'grow'}" style="flex:1" disabled=${busy} onClick=${confirm}>${busy ? html`<span class="spin"></span>` : 'Confirmar agendamento'}</button>`
          : html`<button class="btn pri lg" style=${cur === 'svc' ? 'flex:1' : ''} disabled=${!canNext} onClick=${() => go(step + 1)}>Continuar<${Icon} n="arrow-right" s="s" /></button>`}
      </div></div>
    </div>`;
  }

  /* Lista de espera (Salão completo): o dia está cheio? O cliente deixa nome e celular e é avisado se alguém cancelar. */
  function WaitlistJoin({ shop, prof, svc, tz, avail }) {
    const t = today(tz);
    const days = Array.from({ length: 21 }, (_, i) => C.addDays(t, i));
    const full = days.filter((d) => !(avail[d] || []).length && prof.schedule.hours[C.weekdayOf(d)] && prof.schedule.hours[C.weekdayOf(d)].enabled);
    const [open, setOpen] = useState(false); const [ok, setOk] = useState(false); const [busy, setBusy] = useState(false);
    const [f, setF] = useState({ date: full[0] || days[0], name: '', phone: '' });
    if (ok) return html`<div class="callout ok" style="margin-top:16px"><${Icon} n="circle-check" s="s" /><span><b>Você está na lista de espera de ${shortDate(f.date)}.</b> Se alguém cancelar, ${firstName(prof.display_name)} te chama no WhatsApp.</span></div>`;
    if (!open) return html`<button class="wl-cta" onClick=${() => setOpen(true)}><${Icon} n="hourglass" s="s" /><span class="grow"><b>Não achou o horário que queria?</b><span class="sm mut" style="display:block">Entre na lista de espera e seja avisado se abrir uma vaga.</span></span><${Icon} n="chevron-right" s="s" /></button>`;
    const send = async () => {
      if (f.name.trim().length < 2) return toast('Como podemos te chamar?', 'bad');
      if (!C.normalizePhoneBR(f.phone)) return toast('Celular com DDD, ex.: (11) 98765-4321', 'bad');
      setBusy(true);
      try { await S.joinWaitlist({ shop_id: shop.id, professional_id: prof.id, service_id: svc && svc.id, date: f.date, name: f.name, phone: f.phone }); setOk(true); haptic(20); }
      catch (e) { fail(e); } finally { setBusy(false); }
    };
    return html`<div class="card pad stack" style="margin-top:16px"><div class="row between"><b>Lista de espera</b><button class="ibtn sm" aria-label="Fechar" onClick=${() => setOpen(false)}><${Icon} n="x" s="s" /></button></div>
      <${Select} label="Dia que você quer" value=${f.date} onChange=${(v) => setF({ ...f, date: v })} options=${days.map((d) => ({ value: d, label: window.UI.cap(longDate(d)) + ((avail[d] || []).length ? ' · tem horário livre' : '') }))} />
      <${Input} label="Seu nome" autocomplete="name" value=${f.name} onInput=${(v) => setF({ ...f, name: v })} maxlength="80" />
      <${PhoneInput} label="Celular (WhatsApp)" value=${f.phone} onInput=${(v) => setF({ ...f, phone: v })} />
      <button class="btn pri" disabled=${busy} onClick=${send}>${busy ? html`<span class="spin"></span>` : 'Entrar na lista de espera'}</button>
      <p class="xs mut" style="margin:0">Seu nome e celular ficam só com a barbearia, para avisar sobre esta vaga.</p></div>`;
  }

  function Receipt({ r, svc, prof, shop, onClose, compact }) {
    const tz = shop.timezone, a = r.appointment;
    const pending = a.status === 'pending';
    return html`<div class="fadein">
      <div class="receipt">
        <div class="top"><div class="ok-ic"><${Icon} n="check" s="l" /></div>
          <h1 class="t1">${pending ? 'Pedido enviado' : 'Horário confirmado'}</h1>
          <p class="mut" style="margin:8px 0 0">${pending ? `${firstName(prof.display_name)} vai confirmar em breve.` : `Te esperamos, ${firstName(r.name)}.`}</p></div>
        <dl class="kv"><dt>Serviço</dt><dd>${svc.name}</dd><dt>Quando</dt><dd class="num" style="text-transform:capitalize">${relDay(C.ymdOf(a.start_at, tz), tz)}, ${C.hmOf(a.start_at, tz)}</dd>
          <dt>Com</dt><dd>${prof.display_name}</dd><dt>Valor</dt><dd class="num">${C.priceText(a.price_cents, C.isOpenSvc(svc))}</dd>${shop.address && html`<dt>Onde</dt><dd>${shop.address}</dd>`}<dt>Código</dt><dd class="num">${r.code}</dd></dl>
        <div style="padding:0 20px 20px" class="stack-s">
          <div class="callout"><${Icon} n="lock" s="s" /><span><b>Seu código de gerenciamento.</b> Guarde para consultar, reagendar ou cancelar. Ele não mostra seus dados.<br/><span class="kbd" style="display:inline-block;margin-top:8px">${r.token}</span></span></div>
          <button class="btn sec block" onClick=${() => copyText(r.token, 'Código copiado')}><${Icon} n="copy" s="s" />Copiar código</button>
        </div>
      </div>
      <div class="grid g2" style="margin-top:14px">
        ${shop.whatsapp && html`<a class="btn sec" href=${waLink(shop.whatsapp, `Olá! Acabei de agendar ${svc.name} para ${shortDate(C.ymdOf(a.start_at, tz))} às ${C.hmOf(a.start_at, tz)} (código ${r.code}).`)} target="_blank" rel="noopener"><${Icon} n="message-circle" s="s" />Avisar no WhatsApp</a>`}
        <a class="btn sec" href="#reserva"><${Icon} n="calendar-clock" s="s" />Gerenciar reserva</a>
      </div>
      ${!compact && html`<button class="btn pri lg block" style="margin-top:14px" onClick=${onClose}>Concluir</button>`}
    </div>`;
  }

  /* =================================================================== GERENCIAR RESERVA (link seguro) */
  function ManageBooking() {
    useStore();
    const [token, setToken] = useState(''); const [b, setB] = useState(null); const [busy, setBusy] = useState(false);
    const [mode, setMode] = useState(null); const [date, setDate] = useState(null); const [slot, setSlot] = useState(null); const [conf, setConf] = useState(false);
    const mine = mineList();
    const lookup = async (tk) => { setBusy(true); try { const r = await S.findBooking(tk); if (!r) { toast('Código não encontrado', 'bad'); } else { setToken(tk); setB(r); } } finally { setBusy(false); } };
    useEffect(() => { if (b && S.mode === 'local') S.findBooking(token).then((r) => r && setB(r)); }, [S.version()]);
    if (!b) return html`<div class="auth fadein"><div class="auth-box">
      <div style="margin-bottom:24px"><${Brand} href="#landing" h=${120} /></div>
      <h1 class="t1">Minha reserva</h1><p class="mut" style="margin:8px 0 22px">Use o código que apareceu na confirmação.</p>
      <form class="card pad-l stack" onSubmit=${(e) => { e.preventDefault(); lookup(token.trim()); }}>
        <${Input} label="Código de gerenciamento" value=${token} onInput=${setToken} autocomplete="off" spellcheck="false" />
        <button class="btn pri lg block" disabled=${busy || token.trim().length < 10}>${busy ? html`<span class="spin"></span>` : 'Abrir reserva'}</button></form>
      ${mine.length > 0 && html`<h2 class="t3" style="margin:24px 0 10px">Reservas feitas neste aparelho</h2><div class="card list">${mine.map((m) => html`<button class="li" onClick=${() => lookup(m.token)}><span class="main-t"><b>Reserva ${m.code}</b><span class="num">${shortDate(C.ymdOf(m.start_at))} · ${C.hmOf(m.start_at)}</span></span><${Icon} n="chevron-right" /></button>`)}</div>`}
    </div></div>`;
    const tz = b.shop.timezone, p = b.policy;
    const canC = C.clientCanChange(b, p, 'cancel'), canR = C.clientCanChange(b, p, 'reschedule');
    const slots = mode === 'move' && date ? S.slots(b.professional.id, b.service.id, date, { ignoreId: b.id, token }) : [];
    const doMove = async () => { setBusy(true); try { setB(await S.rescheduleBooking(token, slot)); setMode(null); setSlot(null); toast('Horário alterado'); haptic(); } catch (e) { fail(e); } finally { setBusy(false); } };
    return html`<div class="auth fadein" style=${`--acc:${(b.profile || {}).accent || '#F9A21B'}`}><div class="auth-box">
      <div class="row between" style="margin-bottom:22px"><${Brand} href="#landing" h=${56} /><button class="btn ghost sm" onClick=${() => { setB(null); setToken(''); }}>Outra reserva</button></div>
      <div class="receipt"><div class="top" style="text-align:left"><span class=${'badge ' + b.status}>${C.STATUS_LABEL[b.status]}</span><h1 class="t1" style="margin-top:12px">${b.service.name}</h1><p class="mut" style="margin:6px 0 0">Olá, ${b.client_first_name}.</p></div>
        <dl class="kv"><dt>Quando</dt><dd class="num" style="text-transform:capitalize">${relDay(C.ymdOf(b.start_at, tz), tz)}, ${C.hmOf(b.start_at, tz)}</dd><dt>Com</dt><dd>${b.professional.display_name}</dd><dt>Onde</dt><dd>${b.shop.address || b.shop.name}</dd><dt>Valor</dt><dd class="num">${C.fmtBRL(b.price_cents)}</dd><dt>Código</dt><dd class="num">${b.code}</dd></dl></div>
      ${mode === 'move' ? html`<div class="card pad stack-s" style="margin-top:14px"><b>Novo horário</b>
          <${DateStrip} value=${date} onChange=${(d) => { setDate(d); setSlot(null); }} start=${today(tz)} days=${21} tz=${tz} disabledFn=${(d) => !C.workWindows(d, b.professional.schedule).length} />
          ${date && (slots.length ? html`<div class="slots">${slots.map((s) => html`<button class="slot" aria-pressed=${slot === s.start} onClick=${() => setSlot(s.start)}>${s.label}</button>`)}</div>` : html`<p class="mut sm" style="margin:0">Sem horários nesta data.</p>`)}
          <div class="row g8"><button class="btn sec" onClick=${() => setMode(null)}>Voltar</button><button class="btn pri grow" disabled=${!slot || busy} onClick=${doMove}>Confirmar troca</button></div></div>`
      : ['pending', 'confirmed'].includes(b.status) && html`<div class="col g8" style="margin-top:14px">
          ${canR.ok ? html`<button class="btn sec lg" onClick=${() => { setMode('move'); setDate(C.ymdOf(b.start_at, tz)); }}><${Icon} n="calendar-clock" s="s" />Reagendar</button>` : html`<p class="sm mut" style="margin:0">${canR.reason}</p>`}
          ${canC.ok ? html`<button class="btn dan lg" onClick=${() => setConf(true)}><${Icon} n="calendar-x" s="s" />Cancelar horário</button>` : canC.reason !== canR.reason && html`<p class="sm mut" style="margin:0">${canC.reason}</p>`}
          ${b.shop.whatsapp && html`<a class="btn ghost" href=${waLink(b.shop.whatsapp, `Olá! Sobre minha reserva ${b.code}.`)} target="_blank" rel="noopener"><${Icon} n="message-circle" s="s" />Falar com o barbeiro</a>`}</div>`}
      ${b.status === 'cancelled' && b.profile && html`<a class="btn pri lg block" style="margin-top:14px" href=${'#b-' + b.profile.slug}>Agendar novo horário</a>`}
      ${conf && html`<${Confirm} title="Cancelar este horário?" text="O horário fica livre para outra pessoa na mesma hora." okLabel="Cancelar horário" danger onOk=${async () => { setB(await S.cancelBooking(token)); toast('Horário cancelado'); }} onClose=${() => setConf(false)} />`}
    </div></div>`;
  }

  /* =================================================================== PRIVACIDADE / 404 */
  function Privacy() {
    return html`<div class="auth fadein" style="place-items:start center"><div style="max-width:680px;padding:24px 0 60px">
      <div style="margin-bottom:24px"><${Brand} href="#landing" h=${120} /></div>
      <h1 class="t1">Privacidade</h1><p class="mut">Como o AgendCort trata dados pessoais, em linha com a LGPD (Lei 13.709/2018).</p>
      <div class="stack" style="margin-top:24px;line-height:1.65">
        ${[['O que coletamos', 'Do barbeiro: nome, e-mail, dados públicos do perfil e da barbearia. Do cliente: apenas nome e telefone, para identificar o atendimento e permitir contato. Não pedimos CPF, endereço do cliente nem cadastro com senha.'],
           ['Para que usamos', 'Exclusivamente para agendar, lembrar e gerenciar atendimentos e para os relatórios do próprio barbeiro. Não vendemos nem compartilhamos dados com terceiros para marketing.'],
           ['Links de reserva', 'O link/código de gerenciamento é aleatório e guardado apenas como hash. Ele não contém nome nem telefone, e não expõe dados de outros clientes.'],
           ['Notificações', 'Só pedimos permissão depois de uma ação sua, explicando o benefício. Você pode revogar a qualquer momento nas configurações do navegador.'],
           ['Seus direitos', 'Barbeiros podem exportar todos os dados e excluir a conta em Ajustes › Conta. Clientes podem pedir ao barbeiro a remoção dos seus dados, feita em um clique na ficha do cliente.'],
           ['Isolamento', 'Cada barbearia só acessa os próprios dados. No servidor isso é garantido por Row Level Security no banco, não apenas pela interface.']]
          .map(([t, d]) => html`<section><h2 class="t3">${t}</h2><p class="mut" style="margin:6px 0 0">${d}</p></section>`)}
      </div>
      <button class="btn sec" style="margin-top:28px" onClick=${() => history.length > 1 ? history.back() : (location.hash = '#landing')}><${Icon} n="chevron-left" s="s" />Voltar</button>
    </div></div>`;
  }
  function NotFound({ text }) {
    return html`<div class="auth fadein"><div class="auth-box" style="text-align:center">
      <div class="disp" style="font-size:88px;font-weight:800;color:var(--acc);line-height:1">404</div>
      <h1 class="t2" style="margin-top:12px">Página não encontrada</h1><p class="mut">${text || 'O endereço pode ter mudado ou nunca existiu.'}</p>
      <a class="btn pri" href="#landing" style="margin-top:12px">Ir para o início</a></div></div>`;
  }

  window.PublicUI = { NewPassword, Landing, Login, Signup, Recover, Onboarding, PublicProfile, ManageBooking, Privacy, NotFound };
})();
