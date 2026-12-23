/* BARBER OS — roteamento, tema, shell e gerenciador de modais */
(function () {
  'use strict';
  const S = window.Store;
  const { html, h, useState, useEffect, Icon, Brand, Avatar, Toasts, Sheet, toast, copyText, copyLink, isPreview, linkLive, SITE, PREVIEW_MSG, useStore, publicUrl, fail } = window.UI;
  const Sc = window.Screens, P = window.PublicUI, { Settings } = window.SettingsUI;

  const PRIVATE = ['inicio', 'agenda', 'servicos', 'clientes', 'financeiro', 'notificacoes', 'ajustes', 'plano'];
  const NAV = [['inicio', 'house', 'Início'], ['agenda', 'calendar', 'Agenda'], ['servicos', 'scissors', 'Serviços'], ['clientes', 'users', 'Clientes'], ['financeiro', 'chart-column', 'Faturamento']];
  const GROUPS = [['Operação', [['inicio', 'house', 'Início'], ['agenda', 'calendar', 'Agenda'], ['clientes', 'users', 'Clientes']]],
    ['Negócio', [['servicos', 'scissors', 'Serviços'], ['financeiro', 'chart-column', 'Faturamento']]],
    ['Conta', [['notificacoes', 'bell', 'Notificações'], ['plano', 'crown', 'Meu plano'], ['ajustes', 'settings', 'Ajustes']]]];
  const route = () => decodeURIComponent((location.hash || '').replace(/^#/, ''));

  function useTheme() {
    const [pref, setPref] = useState(S.prefs().theme || 'dark');
    useEffect(() => {
      const apply = () => {
        const sys = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
        const t = pref === 'auto' ? sys : pref;
        document.body.className = 'th-' + t;
        const m = document.querySelector('meta[name=theme-color]'); m && m.setAttribute('content', t === 'light' ? '#F5F2EC' : '#101113');
      };
      apply();
      const mq = matchMedia('(prefers-color-scheme: light)'); mq.addEventListener && mq.addEventListener('change', apply);
      const mo = new MutationObserver(apply); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      return () => { mq.removeEventListener && mq.removeEventListener('change', apply); mo.disconnect(); };
    }, [pref]);
    return [pref, (v) => { setPref(v); S.setPrefs({ theme: v }); }];
  }

  function ShareSheet({ ctx, onClose }) {
    const url = 'https://' + publicUrl(ctx.profile.slug);
    const msg = `Agende seu horário comigo pelo link: ${url}`;
    return html`<${Sheet} title="Compartilhar meu link" onClose=${onClose}>
      <p class="mut" style="margin:0 0 14px">Mande para clientes, coloque na bio do Instagram e no status do WhatsApp.</p>
      <div class="kbd" style="display:block;padding:14px;font-size:14px;margin-bottom:14px">${publicUrl(ctx.profile.slug)}</div>
      <div class="grid g2">
        <button class="btn pri" onClick=${() => copyLink(ctx.profile.slug)}><${Icon} n="copy" s="s" />Copiar link</button>
        ${!linkLive(ctx.profile.slug) ? html`<button class="btn sec" onClick=${() => toast(PREVIEW_MSG)}><${Icon} n="message-circle" s="s" />Enviar no WhatsApp</button>`
          : html`<a class="btn sec" href=${'https://wa.me/?text=' + encodeURIComponent(msg)} target="_blank" rel="noopener"><${Icon} n="message-circle" s="s" />Enviar no WhatsApp</a>`}
        <button class="btn sec" onClick=${() => (!linkLive(ctx.profile.slug) ? toast(PREVIEW_MSG) : copyText(msg, 'Mensagem copiada'))}><${Icon} n="mail" s="s" />Copiar mensagem</button>
        <a class="btn sec" href=${'#b-' + ctx.profile.slug} onClick=${onClose}><${Icon} n="eye" s="s" />Abrir página</a>
      </div>
      ${!linkLive(ctx.profile.slug) && html`<p class="hint" style="margin:14px 0 0">Você está na prévia: este link só abre depois que você criar a conta em <a class="acc" href=${'https://' + SITE + '/#criar-conta'} target="_blank" rel="noopener">${SITE}</a>.</p>`}
    </${Sheet}>`;
  }

  function Shell({ ctx, page, children, theme }) {
    const unread = S.rows('notifications', ctx.shop.id).filter((n) => !n.read_at).length;
    const pr = ctx.profile;
    return html`<div class="shell" style=${`--acc:${pr.accent || '#F9A21B'}`}>
      <aside class="side" aria-label="Navegação principal">
        <div class="side-brand"><${Brand} h=${46} /></div>
        ${GROUPS.map(([g, items]) => html`<div class="grp">${g}</div><nav>${items.map(([k, i, l]) => html`<a href=${'#' + k} aria-current=${page === k ? 'page' : null}><span class="nic"><${Icon} n=${i} s="s" /></span>${l}${k === 'notificacoes' && unread > 0 && html`<span class="cnt badge plain" style="background:var(--acc);color:var(--acc-ink)">${unread}</span>`}</a>`)}</nav>`)}
        <div class="foot">
          <a class="side-link row g8" href=${'#b-' + pr.slug} style="text-decoration:none"><${Avatar} src=${pr.avatar} name=${ctx.mine.display_name} cls="s" /><span class="grow" style="min-width:0"><b class="sm ellip" style="display:block">${ctx.mine.display_name}</b><span class="xs mut ellip" style="display:block">Ver minha página</span></span><${Icon} n="external-link" s="s" /></a>
        </div>
      </aside>
      <div class="main">
        ${ctx.shop.demo && html`<div class="demo-flag"><${Icon} n="info" s="s" /><span>${ctx.shop.test ? 'Conta de teste' : 'Demonstração'} com dados fictícios</span><a href="#criar-conta" style="font-weight:600;white-space:nowrap">Criar conta real</a></div>`}
        <header class="topbar">
          <a href="#ajustes" aria-label="Ajustes e perfil"><${Avatar} src=${pr.avatar} name=${ctx.mine.display_name} cls="s" /></a>
          <${Brand} h=${42} />
          <a class="ibtn" href="#notificacoes" aria-label=${`Notificações${unread ? `, ${unread} não lidas` : ''}`}><${Icon} n="bell" />${unread > 0 && html`<span class="dot"></span>`}</a>
        </header>
        <main id="conteudo">${children}</main>
      </div>
      <nav class="bnav" aria-label="Navegação">
        ${NAV.map(([k, i, l]) => html`<a href=${'#' + k} aria-current=${page === k ? 'page' : null}><span class="nic"><${Icon} n=${i} /></span><span>${l}</span></a>`)}
      </nav>
    </div>`;
  }

  function App() {
    useStore();
    const [r, setR] = useState(route());
    const [theme, setTheme] = useTheme();
    const [modal, setModal] = useState(null);
    const [ready, setReady] = useState(false);
    useEffect(() => { const on = () => { setR(route()); setModal(null); window.scrollTo(0, 0); }; addEventListener('hashchange', on); setReady(true); return () => removeEventListener('hashchange', on); }, []);
    // toasts de tempo real: nova reserva vinda de outra aba/cliente
    useEffect(() => {
      let seen = new Set(S.rows('notifications').map((n) => n.id));
      return S.subscribe((src) => {
        const ctx = S.context(); if (!ctx || !ctx.shop) { seen = new Set(S.rows('notifications').map((n) => n.id)); return; }
        const fresh = S.rows('notifications').filter((n) => !seen.has(n.id) && n.shop_id === ctx.shop.id);
        fresh.forEach((n) => seen.add(n.id));
        if (src === 'remote') fresh.slice(-2).forEach((n) => toast(`${n.title}: ${n.body}`));
      });
    }, []);
    if (!ready) return null;
    const BOOT = html`<div class="boot" aria-busy="true" aria-label="Carregando"><img src="img/logo-sm.webp" width="220" height="150" alt="AgendCort" /><div class="boot-bar"><i></i></div></div>`;
    const ctx = S.context();
    const go = (k) => { location.hash = '#' + k; };
    const open = (name, props) => setModal({ name, props });
    const close = () => setModal(null);

    // rotas públicas
    if (r === 'demo') { if (S.mode === 'local') setTimeout(() => S.enterDemo().catch(fail)); return BOOT; }
    if (r === 'nova-senha') return html`<${P.NewPassword} /><${Toasts} />`;
    if (r.startsWith('b-')) return html`<${P.PublicProfile} slug=${r.slice(2)} viewer=${ctx} /><${Toasts} />`;
    if (r === 'reserva') return html`<${P.ManageBooking} /><${Toasts} />`;
    if (r === 'privacidade') return html`<${P.Privacy} />`;
    if (S.loading && ['entrar', 'onboarding', '', 'landing'].includes(r)) return BOOT;
    if (r === 'entrar') return ctx ? (setTimeout(() => go(ctx.shop ? 'inicio' : 'onboarding')), null) : html`<${P.Login} /><${Toasts} />`;
    if (r === 'criar-conta') return html`<${P.Signup} /><${Toasts} />`;
    if (r === 'recuperar') return html`<${P.Recover} /><${Toasts} />`;
    if (r === 'onboarding') { if (!ctx) return (setTimeout(() => go('entrar')), null); if (ctx.shop) return (setTimeout(() => go('inicio')), null); return html`<${P.Onboarding} user=${ctx.user} /><${Toasts} />`; }
    if (r === '' || r === 'landing') { if (ctx && ctx.shop && !window.__bye) return (setTimeout(() => go('inicio')), null); return html`<${P.Landing} /><${Toasts} />`; }
    if (!PRIVATE.includes(r)) return html`<${P.NotFound} />`;

    // rotas privadas
    if (S.loading) return BOOT;
    if (!ctx) { setTimeout(() => go(window.__bye ? 'landing' : 'entrar')); return null; }
    if (!ctx.shop) { setTimeout(() => go('onboarding')); return null; }
    const props = { ctx, open, go };
    const screen = {
      inicio: html`<${Sc.Dashboard} ...${props} />`, agenda: html`<${Sc.Agenda} ...${props} />`, servicos: html`<${Sc.Services} ...${props} />`,
      clientes: html`<${Sc.Clients} ...${props} />`, financeiro: html`<${Sc.Finance} ...${props} />`, notificacoes: html`<${Sc.Notifications} ...${props} />`,
      ajustes: html`<${Settings} ctx=${ctx} theme=${theme} setTheme=${setTheme} />`,
      plano: html`<${Settings} key="plano" ctx=${ctx} theme=${theme} setTheme=${setTheme} initial="plano" />`
    }[r];
    const M = modal && {
      appt: Sc.ApptSheet, newAppt: Sc.NewApptSheet, block: Sc.BlockSheet, service: Sc.ServiceSheet, client: Sc.ClientSheet, share: ShareSheet
    }[modal.name];
    return html`<${Shell} ctx=${ctx} page=${r}>${screen}</${Shell}>
      ${M && html`<${M} key=${modal.name + JSON.stringify(modal.props)} ctx=${ctx} open=${open} onClose=${close} ...${modal.props} />`}
      <${Toasts} />`;
  }

  // PWA: registra o service worker só quando o app está publicado com push configurado (fora de iframes/sandbox).
  if ('serviceWorker' in navigator && window.BARBEROS_REMOTE && window.top === window.self) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW não registrado:', e));
  }
  window.addEventListener('error', (e) => { console.error(e.error || e.message); });
  window.addEventListener('unhandledrejection', (e) => { console.error('Promise sem tratamento:', e.reason); });

  /* Se uma tela quebrar, mostra um aviso com "Tentar de novo" em vez de deixar a página em branco. */
  class Guard extends preact.Component {
    constructor() { super(); this.state = { err: null }; }
    componentDidCatch(err) { console.error(err); this.setState({ err }); }
    render() {
      if (!this.state.err) return this.props.children;
      return html`<div class="auth"><div class="auth-box" style="text-align:center"><h1 class="t2">Algo deu errado nesta tela.</h1>
        <p class="mut">Seus dados estão salvos. Toque abaixo para continuar.</p>
        <div class="row g8" style="justify-content:center;margin-top:16px"><button class="btn pri" onClick=${() => { this.setState({ err: null }); }}>Tentar de novo</button>
        <button class="btn sec" onClick=${() => { location.hash = '#inicio'; location.reload(); }}>Recarregar</button></div></div></div>`;
    }
  }
  try { const root = document.getElementById('root'); root.innerHTML = ''; preact.render(h(Guard, null, h(App)), root); }
  catch (e) { console.error(e); document.getElementById('root').innerHTML = '<div class="auth"><div class="auth-box"><h1 class="t2">Não foi possível carregar.</h1><p class="mut">Atualize a página. Se persistir, limpe os dados do site.</p></div></div>'; }
})();
