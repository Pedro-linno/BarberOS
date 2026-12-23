/* BARBER OS — componentes reutilizáveis */
(function () {
  'use strict';
  const { h, Fragment } = preact;
  const { useState, useEffect, useRef, useMemo, useCallback } = preactHooks;
  const html = htm.bind(h);
  const C = window.Core;

  /* ---------- helpers de data/hora (fuso da barbearia) ---------- */
  const WD = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const WDL = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const MON = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const today = (tz) => C.ymdOf(new Date(), tz);
  const dParts = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return { y, m, d }; };
  const longDate = (ymd) => { const { m, d } = dParts(ymd); return `${WDL[C.weekdayOf(ymd)]}, ${d} de ${MON[m - 1]}`; };
  const shortDate = (ymd) => { const { m, d } = dParts(ymd); return `${C.pad(d)}/${C.pad(m)}`; };
  const relDay = (ymd, tz) => { const t = today(tz); if (ymd === t) return 'Hoje'; if (ymd === C.addDays(t, 1)) return 'Amanhã'; if (ymd === C.addDays(t, -1)) return 'Ontem'; return `${WD[C.weekdayOf(ymd)]}, ${shortDate(ymd)}`; };
  const greet = (tz) => { const hh = C.zonedParts(new Date(), tz).hh; return hh < 5 ? 'Boa noite' : hh < 12 ? 'Bom dia' : hh < 18 ? 'Boa tarde' : 'Boa noite'; };
  const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
  const firstName = (n) => String(n || '').split(' ')[0];
  const minsUntil = (iso) => Math.round((+new Date(iso) - Date.now()) / 60000);
  const untilLabel = (iso) => { const m = minsUntil(iso); if (m < 1) return 'agora'; if (m < 60) return `em ${m} min`; const hh = Math.floor(m / 60); if (hh < 24) return `em ${hh}h${m % 60 ? C.pad(m % 60) : ''}`; return `em ${Math.round(hh / 24)} d`; };
  const ago = (iso) => { const m = Math.round((Date.now() - +new Date(iso)) / 60000); if (m < 1) return 'agora'; if (m < 60) return `há ${m} min`; const hh = Math.floor(m / 60); if (hh < 24) return `há ${hh} h`; return `há ${Math.floor(hh / 24)} d`; };
  const haptic = (ms = 8) => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} };
  const waLink = (e164, text) => `https://wa.me/${String(e164 || '').replace(/\D/g, '')}${text ? '?text=' + encodeURIComponent(text) : ''}`;
  /* Links públicos sempre no endereço oficial (config.publicBaseUrl = agendcort.vercel.app).
     Na prévia (artefato) os dados ficam só neste navegador: o link só funciona de verdade para contas que existem no servidor. */
  const CFG = window.BARBEROS_CONFIG || {};
  const SITE = String(CFG.publicBaseUrl || '').replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const isPreview = () => !window.BARBEROS_REMOTE;
  const LIVE_IN_PREVIEW = ['pedro-lino']; // conta de teste: existe também no servidor
  const linkLive = (slug) => !isPreview() || LIVE_IN_PREVIEW.includes(slug);
  const publicUrl = (slug) => `${SITE || (isPreview() ? 'seu-link.example' : location.host + location.pathname.replace(/index\.html$/, '').replace(/\/$/, ''))}/#b-${slug}`;
  const PREVIEW_MSG = `Esta é a prévia: os dados ficam só neste navegador. Para ter seu link funcionando, crie sua conta em ${SITE || 'seu endereço publicado'}.`;
  const copyLink = (slug) => (linkLive(slug) ? copyText('https://' + publicUrl(slug)) : toast(PREVIEW_MSG));
  /* Push só é oferecido quando a infraestrutura existe de fato: service worker + PushManager + chave VAPID pública configurada. */
  const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const pushReady = () => pushSupported() && !!window.BARBEROS_REMOTE && !!(window.Store && window.Store.pushKey && window.Store.pushKey());
  const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const keyBytes = (b64) => { const s = b64.replace(/-/g, '+').replace(/_/g, '/'); const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4)); return Uint8Array.from(bin, (c) => c.charCodeAt(0)); };
  /* Inscreve este aparelho no push (precisa de permissão já concedida). Devolve { endpoint, p256dh, auth }. */
  async function subscribePush() {
    const reg = await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
    const key = keyBytes(window.Store.pushKey());
    let sub = await reg.pushManager.getSubscription();
    if (sub && sub.options && sub.options.applicationServerKey && new Uint8Array(sub.options.applicationServerKey).join() !== key.join()) { await sub.unsubscribe(); sub = null; }
    if (!sub) sub = await Promise.race([reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }),
      new Promise((_, no) => setTimeout(() => no(new Error('O serviço de push do navegador não respondeu. Tente de novo em instantes.')), 20000))]);
    const j = sub.toJSON(); return { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth };
  }
  async function currentPush() {
    try { if (!pushSupported()) return null; const reg = await navigator.serviceWorker.getRegistration(); const sub = reg && (await reg.pushManager.getSubscription()); return sub ? sub.endpoint : null; } catch (e) { return null; }
  }
  const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

  /* ---------- Ícone ---------- */
  function Icon({ n, s, cls = '' }) {
    return html`<svg class=${'ic ' + (s || '') + ' ' + cls} viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML=${{ __html: (window.ICONS[n] || '') }}></svg>`;
  }
  /* Logo oficial AgendCort. Grande (80px+): logo completa com slogan. Pequena: símbolo + nome em texto,
     para continuar legível em barras e cabeçalhos. */
  const APP = 'AgendCort';
  function Logo({ h = 44, alt = APP }) {
    if (h >= 80) { const w = Math.round(h * 1.469); return html`<img class="logo" src=${h <= 150 ? 'img/logo-sm.webp' : 'img/logo.webp'} width=${w} height=${h} alt=${alt} decoding="async" />`; }
    const mh = Math.round(h * 0.92), mw = Math.round(mh * 1.3);
    return html`<span class="logo-c" role="img" aria-label=${alt} style=${`--lh:${h}px`}><img class="logo mark" src="img/logo-mark.webp" width=${mw} height=${mh} alt="" decoding="async" /><span class="wm" aria-hidden="true">Agend<b>Cort</b></span></span>`;
  }
  /* Recurso de plano superior: explica o que é e leva para a tela de planos. */
  function Locked({ feature, compact }) {
    const C = window.Core, pl = C.minPlanFor(feature);
    return html`<div class=${'card lock' + (compact ? ' pad' : ' pad-l')}><span class="lock-ic"><${Icon} n="crown" s="s" /></span>
      <div class="grow"><b>${C.FEATURES[feature]}</b><p class="sm mut" style="margin:2px 0 0">Faz parte do plano <b>${pl.name}</b> (${brl(pl.price)}${pl.perChair ? ' por cadeira' : ''}/mês).</p></div>
      <a class="btn sec sm" href="#plano">Ver planos</a></div>`;
  }
  /* Cartões dos 3 planos (página inicial e Meu plano). action(plan) devolve { label, onClick, href, disabled, note }. */
  function PlanCards({ current, founderLeft, action }) {
    const C = window.Core;
    return html`<div class="plans">${C.PLAN_ORDER.map((k) => { const p = C.PLANS[k], a = action(p) || {}, cur = current === k;
      const extra = k === 'fundador' ? [] : C.PLANS[C.PLAN_ORDER[C.PLAN_ORDER.indexOf(k) - 1]].features;
      return html`<article class=${'plan' + (k === 'profissional' ? ' hot' : '') + (cur ? ' cur' : '')} key=${k}>
        ${k === 'profissional' && !cur && html`<span class="plan-flag">Mais escolhido</span>`}${cur && html`<span class="plan-flag cur">Seu plano</span>`}
        <h3 class="t3">${p.name}</h3>
        <div class="plan-price"><b>${brl(p.price)}</b><span>/mês${p.perChair ? ' por cadeira' : ''}</span></div>
        <p class="sm mut plan-pitch">${p.pitch}</p>
        ${p.founder && html`<p class="plan-spots">${founderLeft == null ? 'Vagas limitadas' : founderLeft > 0 ? html`<b>Restam ${founderLeft}</b> de ${C.FOUNDER_LIMIT} vagas` : 'Vagas esgotadas'}</p>`}
        <ul class="plan-feat">
          ${k !== 'fundador' && html`<li class="mut"><${Icon} n="check" s="s" />Tudo do ${C.PLANS[C.PLAN_ORDER[C.PLAN_ORDER.indexOf(k) - 1]].name}</li>`}
          ${p.features.filter((f) => !extra.includes(f)).map((f) => html`<li><${Icon} n="check" s="s" />${C.FEATURES[f]}${f === 'confirmacao' ? html` <span class="xs mut2">(push; WhatsApp em breve)</span>` : ''}</li>`)}
          <li><${Icon} n="users" s="s" />${p.maxChairs ? p.maxChairs + ' cadeira' : 'Cadeiras ilimitadas'}</li>
        </ul>
        ${a.href ? html`<a class=${'btn ' + (k === 'profissional' ? 'pri' : 'sec')} href=${a.href} onClick=${a.onClick}>${a.label}</a>`
          : html`<button class=${'btn ' + (cur ? 'ghost' : k === 'profissional' ? 'pri' : 'sec')} disabled=${a.disabled || cur} onClick=${a.onClick}>${cur ? 'Plano atual' : a.label}</button>`}
        ${a.note && html`<p class="xs mut2" style="margin:8px 0 0;text-align:center">${a.note}</p>`}
      </article>`; })}</div>`;
  }
  const brl = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: c % 100 ? 2 : 0 });
  function Brand({ href = '#inicio', h = 44 }) {
    return html`<a class="brand" href=${href} aria-label=${APP + ' — início'}><${Logo} h=${h} /></a>`;
  }

  /* ---------- Avatar ---------- */
  function Avatar({ src, name, cls = '' }) {
    return src ? html`<img class=${'av ' + cls} src=${src} alt="" loading="lazy" />` : html`<span class=${'av ' + cls} aria-hidden="true">${initials(name)}</span>`;
  }

  /* ---------- Toasts ---------- */
  let pushToast = () => {};
  function Toasts() {
    const [list, setList] = useState([]);
    useEffect(() => { pushToast = (msg, kind) => { const id = Math.random(); setList((l) => [...l.slice(-2), { id, msg, kind }]); setTimeout(() => setList((l) => l.filter((x) => x.id !== id)), 3400); }; }, []);
    return html`<div class="toasts" role="status" aria-live="polite">${list.map((t) => html`<div class=${'toast ' + (t.kind || '')} key=${t.id}><${Icon} n=${t.kind === 'bad' ? 'triangle-alert' : 'circle-check'} s="s" />${t.msg}</div>`)}</div>`;
  }
  const toast = (m, k) => pushToast(m, k);
  const fail = (e) => { console.error(e); toast(e && (e.userMessage || e.message) || 'Algo deu errado. Tente de novo.', 'bad'); haptic(30); };

  async function copyText(text, okMsg = 'Link copiado') {
    try { await navigator.clipboard.writeText(text); toast(okMsg); haptic(); return true; }
    catch (e) { toast('Não deu para copiar aqui. Selecione e copie manualmente.', 'bad'); return false; }
  }

  /* ---------- Modal / Sheet ---------- */
  function Sheet({ title, onClose, children, wide, footer, label }) {
    const ref = useRef();
    useEffect(() => {
      const prev = document.activeElement;
      const onKey = (e) => {
        if (e.key === 'Escape') onClose();
        if (e.key === 'Tab' && ref.current) {
          const f = ref.current.querySelectorAll('button,a[href],input,select,textarea,[tabindex]:not([tabindex="-1"])');
          if (!f.length) return; const first = f[0], last = f[f.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      };
      document.addEventListener('keydown', onKey); document.body.style.overflow = 'hidden';
      setTimeout(() => { const el = ref.current && ref.current.querySelector('[autofocus],input,select,textarea,button.btn'); el && el.focus(); }, 30);
      return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; prev && prev.focus && prev.focus(); };
    }, []);
    return html`<div class="sheet-bg" onClick=${(e) => e.target === e.currentTarget && onClose()}>
      <div class=${'sheet ' + (wide ? 'wide' : '')} role="dialog" aria-modal="true" aria-label=${label || title} ref=${ref}>
        <div class="grab"></div>
        <div class="sheet-h"><h2 class="t2">${title}</h2><button class="ibtn sm" onClick=${onClose} aria-label="Fechar"><${Icon} n="x" /></button></div>
        ${children}
        ${footer && html`<div class="row g8" style="margin-top:22px;justify-content:flex-end;flex-wrap:wrap">${footer}</div>`}
      </div></div>`;
  }
  function Confirm({ title, text, okLabel = 'Confirmar', danger, onOk, onClose }) {
    const [busy, setBusy] = useState(false);
    return html`<${Sheet} title=${title} onClose=${onClose} footer=${html`
      <button class="btn sec" onClick=${onClose}>Voltar</button>
      <button class=${'btn ' + (danger ? 'dan' : 'pri')} disabled=${busy} onClick=${async () => { setBusy(true); try { await onOk(); onClose(); } catch (e) { fail(e); setBusy(false); } }}>${busy ? html`<span class="spin"></span>` : okLabel}</button>`}>
      <p class="mut" style="margin:0">${text}</p></${Sheet}>`;
  }

  /* ---------- Campos ---------- */
  let fid = 0;
  function Field({ label, hint, error, children, id }) {
    return html`<div class="field"><label for=${id}>${label}</label>${children}${error ? html`<span class="err" role="alert">${error}</span>` : hint ? html`<span class="hint">${hint}</span>` : null}</div>`;
  }
  function Input({ label, hint, error, value, onInput, type = 'text', ...rest }) {
    const id = useMemo(() => 'f' + ++fid, []);
    const [show, setShow] = useState(false);
    const pw = type === 'password';
    const input = html`<input id=${id} class="inp" type=${pw && show ? 'text' : type} value=${value ?? ''} aria-invalid=${!!error} onInput=${(e) => onInput(e.target.value)} ...${rest} ...${pw ? { autocapitalize: 'none', spellcheck: false } : {}} />`;
    return html`<${Field} label=${label} hint=${hint} error=${error} id=${id}>
      ${pw ? html`<div class="pw-wrap">${input}<button type="button" class="pw-eye" aria-controls=${id} aria-pressed=${show} aria-label=${show ? 'Ocultar senha' : 'Mostrar senha'} title=${show ? 'Ocultar senha' : 'Mostrar senha'}
          onMouseDown=${(e) => e.preventDefault()} onClick=${() => setShow(!show)}><${Icon} n=${show ? 'eye-off' : 'eye'} /></button></div>` : input}</${Field}>`;
  }
  function Textarea({ label, hint, value, onInput, max, ...rest }) {
    const id = useMemo(() => 'f' + ++fid, []);
    return html`<${Field} label=${label} hint=${max ? `${(value || '').length}/${max}${hint ? ' · ' + hint : ''}` : hint} id=${id}>
      <textarea id=${id} class="inp" maxlength=${max} value=${value || ''} onInput=${(e) => onInput(e.target.value)} ...${rest}></textarea></${Field}>`;
  }
  function Select({ label, hint, value, onChange, options }) {
    const id = useMemo(() => 'f' + ++fid, []);
    return html`<${Field} label=${label} hint=${hint} id=${id}>
      <select id=${id} class="inp" value=${value} onChange=${(e) => onChange(e.target.value)}>${options.map((o) => html`<option value=${o.value} selected=${String(o.value) === String(value)}>${o.label}</option>`)}</select></${Field}>`;
  }
  function PhoneInput({ label = 'WhatsApp', value, onInput, error, hint }) {
    const id = useMemo(() => 'f' + ++fid, []);
    return html`<${Field} label=${label} error=${error} hint=${hint} id=${id}>
      <div class="prefix"><span>+55</span><input id=${id} class="inp" inputmode="tel" autocomplete="tel-national" placeholder="(11) 98765-4321" value=${C.maskPhoneInput(value || '')} onInput=${(e) => onInput(C.maskPhoneInput(e.target.value))} aria-invalid=${!!error} /></div></${Field}>`;
  }
  function Switch({ checked, onChange, label }) {
    return html`<label class="sw"><input type="checkbox" role="switch" checked=${checked} aria-label=${label} onChange=${(e) => { haptic(); onChange(e.target.checked); }} /><i></i></label>`;
  }
  function Seg({ value, onChange, options, label }) {
    return html`<div class="seg" role="group" aria-label=${label}>${options.map((o) => html`<button type="button" aria-pressed=${value === o.value} onClick=${() => { haptic(); onChange(o.value); }}>${o.label}</button>`)}</div>`;
  }
  function Status({ s }) { return html`<span class=${'badge ' + s}>${C.STATUS_LABEL[s]}</span>`; }
  function Empty({ icon = 'calendar', title, text, action }) {
    return html`<div class="empty"><div class="em-ic"><${Icon} n=${icon} s="l" /></div><b>${title}</b>${text && html`<p>${text}</p>`}${action}</div>`;
  }
  function Skel({ h: hh = 16, w = '100%', r }) { return html`<div class="skel" style=${`height:${hh}px;width:${w};${r ? 'border-radius:' + r : ''}`}></div>`; }

  /* ---------- Upload de imagem com compressão ---------- */
  /* ---------- Enquadramento de fotos (arrastar, zoom, girar) ---------- */
  const OK_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  function checkFile(f) {
    if (!f || !OK_TYPES.includes(f.type)) throw Object.assign(new Error('Formato não suportado. Use JPG, PNG ou WebP.'), { userMessage: 'Formato não suportado. Use JPG, PNG ou WebP.' });
    if (f.size > 10 * 1024 * 1024) throw Object.assign(new Error('Imagem acima de 10 MB.'), { userMessage: 'Imagem acima de 10 MB.' });
  }
  const parseRatio = (r) => { if (typeof r === 'number') return r; const [a, b] = String(r).split('/').map(Number); return a / (b || 1); };
  function loadImg(src) {
    return new Promise((res, rej) => {
      const i = new Image();
      if (!/^(data:|blob:)/.test(src)) i.crossOrigin = 'anonymous';
      i.onload = () => res(i); i.onerror = () => rej(Object.assign(new Error('img'), { userMessage: 'Não foi possível abrir a imagem.' })); i.src = src;
    });
  }
  function rotated(img, quarter) {
    if (!quarter) return img;
    const c = document.createElement('canvas'), w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    const odd = quarter % 2 === 1; c.width = odd ? h : w; c.height = odd ? w : h;
    const x = c.getContext('2d'); x.translate(c.width / 2, c.height / 2); x.rotate(quarter * Math.PI / 2); x.drawImage(img, -w / 2, -h / 2);
    return c;
  }
  const dims = (im) => ({ w: im.naturalWidth || im.width, h: im.naturalHeight || im.height });
  function exportCrop(im, aspect, outW, view) {
    // view: { s (px de tela por px da imagem), ox, oy (canto da imagem no quadro), fw (largura do quadro) }
    const fh = view.fw / aspect, outH = Math.round(outW / aspect);
    const c = document.createElement('canvas'); c.width = outW; c.height = outH;
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
    x.drawImage(im, -view.ox / view.s, -view.oy / view.s, view.fw / view.s, fh / view.s, 0, 0, outW, outH);
    let out = c.toDataURL('image/webp', 0.85);
    if (!out.startsWith('data:image/webp')) out = c.toDataURL('image/jpeg', 0.85);
    return out;
  }
  /* corte automático centralizado (usado ao enviar várias fotos de uma vez) */
  async function autoCrop(src, ratio, outW) {
    const im = await loadImg(src), a = parseRatio(ratio), { w, h } = dims(im), fw = 1000, fh = fw / a;
    const s = Math.max(fw / w, fh / h);
    return exportCrop(im, a, Math.min(outW, Math.round(w * Math.min(1, outW / w)) || outW), { s, ox: (fw - w * s) / 2, oy: (fh - h * s) / 2, fw });
  }

  function Cropper({ src, ratio = '1/1', round, outW = 1200, title = 'Ajustar enquadramento', onDone, onClose }) {
    const aspect = parseRatio(ratio);
    const frame = useRef(); const [fw, setFw] = useState(0);
    const [base, setBase] = useState(null); const [quarter, setQuarter] = useState(0);
    const [z, setZ] = useState(1); const [off, setOff] = useState({ x: 0, y: 0 });
    const [busy, setBusy] = useState(false);
    const pts = useRef(new Map()); const pinch = useRef(null);
    useEffect(() => { loadImg(src).then(setBase).catch((e) => { fail(e); onClose(); }); }, [src]);
    useEffect(() => { if (!frame.current) return; const ro = new ResizeObserver(([e]) => { const w = e.contentRect.width; requestAnimationFrame(() => setFw(w)); }); ro.observe(frame.current); return () => ro.disconnect(); }, [base]);
    const im = useMemo(() => (base ? rotated(base, quarter) : null), [base, quarter]);
    const imSrc = useMemo(() => (im ? (im.toDataURL ? im.toDataURL('image/png') : im.src) : ''), [im]);
    const fh = fw / aspect;
    const d = im ? dims(im) : { w: 1, h: 1 };
    const cover = fw ? Math.max(fw / d.w, fh / d.h) : 1;
    const s = cover * z;
    const clamp = (o, sc = s) => ({ x: Math.min(0, Math.max(fw - d.w * sc, o.x)), y: Math.min(0, Math.max(fh - d.h * sc, o.y)) });
    // centraliza ao abrir/girar
    useEffect(() => { if (im && fw) { setZ(1); setOff({ x: (fw - d.w * cover) / 2, y: (fh - d.h * cover) / 2 }); } }, [im, fw]);
    const zoomTo = (nz, cx = fw / 2, cy = fh / 2) => {
      nz = Math.min(5, Math.max(1, nz)); const ns = cover * nz;
      setOff((o) => clamp({ x: cx - ((cx - o.x) / s) * ns, y: cy - ((cy - o.y) / s) * ns }, ns)); setZ(nz);
    };
    const down = (e) => { e.currentTarget.setPointerCapture(e.pointerId); pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.current.size === 2) { const [a, b] = [...pts.current.values()]; pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), z }; } };
    const move = (e) => {
      const p = pts.current.get(e.pointerId); if (!p) return;
      const np = { x: e.clientX, y: e.clientY }; pts.current.set(e.pointerId, np);
      if (pts.current.size === 2 && pinch.current) {
        const [a, b] = [...pts.current.values()]; const r = frame.current.getBoundingClientRect();
        zoomTo(pinch.current.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.d, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
      } else if (pts.current.size === 1) setOff((o) => clamp({ x: o.x + np.x - p.x, y: o.y + np.y - p.y }));
    };
    const up = (e) => { pts.current.delete(e.pointerId); if (pts.current.size < 2) pinch.current = null; };
    const wheel = (e) => { e.preventDefault(); const r = frame.current.getBoundingClientRect(); zoomTo(z * (e.deltaY < 0 ? 1.08 : 1 / 1.08), e.clientX - r.left, e.clientY - r.top); };
    useEffect(() => { const el = frame.current; if (!el) return; el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel); });
    const key = (e) => {
      const st = 12, m = { ArrowLeft: [st, 0], ArrowRight: [-st, 0], ArrowUp: [0, st], ArrowDown: [0, -st] }[e.key];
      if (m) { e.preventDefault(); setOff((o) => clamp({ x: o.x + m[0], y: o.y + m[1] })); }
      if (e.key === '+' || e.key === '=') zoomTo(z * 1.1); if (e.key === '-') zoomTo(z / 1.1);
    };
    const apply = () => {
      setBusy(true);
      try { const w = Math.min(outW, Math.round((fw / s))) || outW; onDone(exportCrop(im, aspect, Math.max(w, Math.min(outW, 320)), { s, ox: off.x, oy: off.y, fw })); haptic(); onClose(); }
      catch (e) { fail(Object.assign(e, { userMessage: e.name === 'SecurityError' ? 'Essa imagem não pode ser editada aqui. Envie a foto de novo.' : 'Não foi possível recortar a imagem.' })); setBusy(false); }
    };
    return html`<${Sheet} title=${title} onClose=${onClose} footer=${html`
      <button class="btn sec" onClick=${onClose}>Cancelar</button>
      <button class="btn pri" disabled=${!im || busy} onClick=${apply}>${busy ? html`<span class="spin"></span>` : html`<${Icon} n="check" s="s" />Aplicar`}</button>`}>
      <div class="crop-wrap">
        <div class=${'crop ' + (round ? 'round' : '')} ref=${frame} style=${`aspect-ratio:${aspect}`} tabindex="0" role="application"
          aria-label="Área de enquadramento: arraste para posicionar, use + e − para zoom, setas para mover"
          onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${up} onKeyDown=${key}>
          ${im ? html`<img src=${imSrc} alt="" draggable="false" style=${`width:${d.w * s}px;height:${d.h * s}px;transform:translate(${off.x}px,${off.y}px)`} />` : html`<div class="skel" style="position:absolute;inset:0"></div>`}
          <div class="crop-grid" aria-hidden="true"></div>
        </div>
      </div>
      <div class="row g8" style="margin-top:16px">
        <button class="ibtn sm" aria-label="Diminuir zoom" onClick=${() => zoomTo(z / 1.15)} style="font-size:20px">−</button>
        <input type="range" class="range grow" min="1" max="5" step="0.01" value=${z} onInput=${(e) => zoomTo(+e.target.value)} aria-label="Zoom" />
        <button class="ibtn sm" aria-label="Aumentar zoom" onClick=${() => zoomTo(z * 1.15)} style="font-size:20px">+</button>
        <span class="xs mut num" style="width:42px;text-align:right">${Math.round(z * 100)}%</span>
      </div>
      <div class="row g8 wrap" style="margin-top:10px">
        <button class="btn sec sm" onClick=${() => setQuarter((q) => (q + 3) % 4)}><${Icon} n="refresh-cw" s="s" />Girar</button>
        <button class="btn ghost sm" onClick=${() => { setZ(1); setOff({ x: (fw - d.w * cover) / 2, y: (fh - d.h * cover) / 2 }); }}>Centralizar</button>
      </div>
      <p class="hint" style="margin:8px 0 0">Arraste a foto para posicionar. Use a barra, a pinça ou a roda do mouse para aproximar.</p>
    </${Sheet}>`;
  }

  function ImageUpload({ value, onChange, label, ratio = '1/1', max = 1200, round, hint = 'JPG, PNG ou WebP · até 10 MB' }) {
    const [crop, setCrop] = useState(null);
    const id = useMemo(() => 'f' + ++fid, []);
    const pick = (e) => {
      const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
      try { checkFile(f); setCrop({ src: URL.createObjectURL(f), temp: true }); } catch (er) { fail(er); }
    };
    const close = () => { if (crop && crop.temp) URL.revokeObjectURL(crop.src); setCrop(null); };
    return html`<div class="field"><span class="flabel">${label}</span>
      <label class="upl" style=${`aspect-ratio:${ratio};${round ? 'border-radius:50%;width:120px' : ''}`} for=${id}>
        ${value && html`<img src=${value} alt="" />`}
        <span class="col g4" style="align-items:center;position:relative;z-index:1;${value ? 'background:rgba(0,0,0,.55);color:#fff;padding:8px 12px;border-radius:10px' : ''}">
          <${Icon} n=${value ? 'refresh-cw' : 'upload'} /><span class="sm">${value ? 'Trocar' : 'Enviar foto'}</span></span>
        <input id=${id} type="file" accept="image/jpeg,image/png,image/webp" onChange=${pick} aria-label=${label} />
      </label>
      <div class="row between wrap g4">${!round && html`<span class="hint">${hint}</span>`}
        <span class="row g4">${value && html`<button class="btn ghost sm" type="button" onClick=${() => setCrop({ src: value })}><${Icon} n="sliders-horizontal" s="s" />Ajustar</button>`}
        ${value && !round && html`<button class="btn ghost sm" type="button" onClick=${() => onChange('')}>Remover</button>`}</span></div>
      ${crop && html`<${Cropper} src=${crop.src} ratio=${ratio} round=${round} outW=${max} title=${'Enquadrar ' + label.toLowerCase()} onDone=${onChange} onClose=${close} />`}
    </div>`;
  }

  /* ---------- Faixa de datas ---------- */
  function DateStrip({ value, onChange, start, days = 14, tz, disabledFn, markFn }) {
    const t = today(tz);
    const ref = useRef();
    const list = Array.from({ length: days }, (_, i) => C.addDays(start, i));
    useEffect(() => { const el = ref.current && ref.current.querySelector('[aria-pressed=true]'); el && el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [value]);
    const onKey = (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault(); const i = list.indexOf(value); const n = list[i + (e.key === 'ArrowRight' ? 1 : -1)];
      if (n && !(disabledFn && disabledFn(n))) onChange(n);
    };
    return html`<div class="dstrip" ref=${ref} role="group" aria-label="Escolher data" onKeyDown=${onKey}>
      ${list.map((d) => { const dis = disabledFn && disabledFn(d); return html`
        <button type="button" class=${'dbtn ' + (d === t ? 'today' : '')} aria-pressed=${d === value} disabled=${dis} aria-label=${longDate(d)} onClick=${() => { haptic(); onChange(d); }}>
          <span class="wd">${d === t ? 'hoje' : WD[C.weekdayOf(d)]}</span><span class="dn">${dParts(d).d}</span>${markFn && markFn(d) ? html`<span class="mk"></span>` : html`<span style="height:4px"></span>`}
        </button>`; })}
    </div>`;
  }

  /* ---------- Gráficos (SVG próprio, interativo) ---------- */
  function useSize(ref) {
    const [s, setS] = useState({ w: 0, h: 0 });
    useEffect(() => { if (!ref.current) return; const ro = new ResizeObserver(([e]) => setS({ w: e.contentRect.width, h: e.contentRect.height })); ro.observe(ref.current); return () => ro.disconnect(); }, []);
    return s;
  }
  const niceMax = (v) => { if (v <= 0) return 100; const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; };
  const kfmt = (c) => { const r = c / 100; return r >= 1000 ? `R$ ${(r / 1000).toFixed(r >= 10000 ? 0 : 1).replace('.', ',')} mil` : `R$ ${Math.round(r)}`; };

  function BarChart({ data, label }) {
    // data: [{ key, label, a (realizado), b (projetado) }]
    const ref = useRef(); const { w, h: H } = useSize(ref); const [tip, setTip] = useState(null);
    const pad = { l: w < 520 ? 8 : 56, r: 8, t: 12, b: 28 };
    const max = niceMax(Math.max(1, ...data.map((d) => d.a + d.b)));
    const iw = Math.max(0, w - pad.l - pad.r), ih = Math.max(0, H - pad.t - pad.b);
    const bw = data.length ? Math.max(3, Math.min(34, (iw / data.length) * 0.62)) : 0;
    const x = (i) => pad.l + (iw / data.length) * (i + 0.5);
    const y = (v) => pad.t + ih - (v / max) * ih;
    const every = Math.ceil(data.length / (w < 520 ? 6 : 12));
    return html`<div class="fig" ref=${ref} role="img" aria-label=${label} onMouseLeave=${() => setTip(null)}>
      ${w > 0 && html`<svg viewBox=${`0 0 ${w} ${H}`}>
        ${[0, 0.25, 0.5, 0.75, 1].map((f) => html`<g><line x1=${pad.l} x2=${w - pad.r} y1=${y(max * f)} y2=${y(max * f)} stroke="var(--ln)" />${w >= 520 && html`<text x=${pad.l - 10} y=${y(max * f) + 4} text-anchor="end" font-size="11" fill="var(--mut2)">${kfmt(max * f)}</text>`}</g>`)}
        ${data.map((d, i) => html`<g>
          <rect x=${x(i) - bw / 2} y=${y(d.a)} width=${bw} height=${Math.max(0, ih + pad.t - y(d.a))} rx="4" fill="var(--acc)" opacity=${tip && tip.i !== i ? 0.45 : 1} />
          ${d.b > 0 && html`<rect x=${x(i) - bw / 2 + 0.75} y=${y(d.a + d.b) + 0.75} width=${bw - 1.5} height=${Math.max(0, y(d.a) - y(d.a + d.b) - 1.5)} rx="4" fill="color-mix(in srgb,var(--acc) 16%,transparent)" stroke="var(--acc)" stroke-dasharray="3 3" opacity=${tip && tip.i !== i ? 0.45 : 1} />`}
          ${i % every === 0 && html`<text x=${x(i)} y=${H - 8} text-anchor="middle" font-size="11" fill="var(--mut2)">${d.label}</text>`}
          <rect x=${x(i) - iw / data.length / 2} y=${pad.t} width=${iw / data.length} height=${ih} fill="transparent" style="cursor:pointer"
            onMouseEnter=${() => setTip({ i, d })} onClick=${() => setTip({ i, d })} />
        </g>`)}
      </svg>`}
      ${tip && html`<div class="tip" style=${`left:${Math.min(Math.max(x(tip.i), 70), w - 70)}px;top:${y(tip.d.a + tip.d.b)}px`}><b>${tip.d.full || tip.d.label}</b><br/>Realizado ${C.fmtBRL(tip.d.a)}${tip.d.b ? html`<br/>Previsto ${C.fmtBRL(tip.d.b)}` : ''}</div>`}
    </div>`;
  }

  function LineChart({ data, label }) {
    // data: [{ label, full, v, p (período anterior, opcional) }]
    const ref = useRef(); const { w, h: H } = useSize(ref); const [ti, setTi] = useState(null);
    const pad = { l: w < 520 ? 8 : 56, r: 12, t: 14, b: 28 };
    const max = niceMax(Math.max(1, ...data.map((d) => Math.max(d.v, d.p || 0))));
    const iw = Math.max(0, w - pad.l - pad.r), ih = Math.max(0, H - pad.t - pad.b);
    const x = (i) => pad.l + (data.length > 1 ? (iw * i) / (data.length - 1) : iw / 2);
    const y = (v) => pad.t + ih - (v / max) * ih;
    const path = (k) => data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d[k]).toFixed(1)}`).join('');
    const every = Math.ceil(data.length / (w < 520 ? 6 : 12));
    const hasP = data.some((d) => d.p != null);
    const move = (e) => { const r = ref.current.getBoundingClientRect(); const px = e.clientX - r.left; let i = Math.round(((px - pad.l) / iw) * (data.length - 1)); i = Math.max(0, Math.min(data.length - 1, i)); setTi(i); };
    return html`<div class="fig" ref=${ref} role="img" aria-label=${label} onMouseMove=${move} onClick=${move} onMouseLeave=${() => setTi(null)}>
      ${w > 0 && data.length > 0 && html`<svg viewBox=${`0 0 ${w} ${H}`}>
        <defs><linearGradient id="lg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--acc)" stop-opacity=".28"/><stop offset="1" stop-color="var(--acc)" stop-opacity="0"/></linearGradient></defs>
        ${[0, 0.5, 1].map((f) => html`<g><line x1=${pad.l} x2=${w - pad.r} y1=${y(max * f)} y2=${y(max * f)} stroke="var(--ln)" />${w >= 520 && html`<text x=${pad.l - 10} y=${y(max * f) + 4} text-anchor="end" font-size="11" fill="var(--mut2)">${kfmt(max * f)}</text>`}</g>`)}
        ${hasP && html`<path d=${path('p')} fill="none" stroke="var(--mut2)" stroke-width="1.5" stroke-dasharray="4 4" />`}
        <path d=${path('v') + `L${x(data.length - 1)},${pad.t + ih}L${x(0)},${pad.t + ih}Z`} fill="url(#lg)" />
        <path d=${path('v')} fill="none" stroke="var(--acc)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" />
        ${data.map((d, i) => i % every === 0 && html`<text x=${x(i)} y=${H - 8} text-anchor="middle" font-size="11" fill="var(--mut2)">${d.label}</text>`)}
        ${ti != null && html`<g><line x1=${x(ti)} x2=${x(ti)} y1=${pad.t} y2=${pad.t + ih} stroke="var(--ln2)" /><circle cx=${x(ti)} cy=${y(data[ti].v)} r="5" fill="var(--acc)" stroke="var(--bg)" stroke-width="2" /></g>`}
      </svg>`}
      ${ti != null && html`<div class="tip" style=${`left:${Math.min(Math.max(x(ti), 80), w - 80)}px;top:${y(data[ti].v)}px`}><b>${data[ti].full}</b><br/>Acumulado ${C.fmtBRL(data[ti].v)}${data[ti].p != null ? html`<br/>Período anterior ${C.fmtBRL(data[ti].p)}` : ''}</div>`}
    </div>`;
  }

  /* ---------- mini gráficos ---------- */
  let sparkId = 0;
  function Spark({ values = [], label }) {
    const id = useMemo(() => 'sp' + ++sparkId, []);
    const n = values.length, max = Math.max(1, ...values), W = 100, H = 30;
    if (!n) return null;
    const pts = values.map((v, i) => [n > 1 ? (i / (n - 1)) * W : W / 2, H - 3 - (v / max) * (H - 8)]);
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
    const last = pts[n - 1];
    return html`<svg class="spark" viewBox=${`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label=${label}>
      <defs><linearGradient id=${id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--acc)" stop-opacity=".32"/><stop offset="1" stop-color="var(--acc)" stop-opacity="0"/></linearGradient></defs>
      <path d=${d + `L${W},${H}L0,${H}Z`} fill=${`url(#${id})`} />
      <path d=${d} fill="none" stroke="var(--acc)" stroke-width="1.8" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round" />
      <circle cx=${last[0]} cy=${last[1]} r="2.6" fill="var(--acc)" vector-effect="non-scaling-stroke" />
    </svg>`;
  }
  function Ring({ pct = 0, size = 40, stroke = 4, label }) {
    const r = (size - stroke) / 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, pct));
    return html`<svg class="ring" width=${size} height=${size} viewBox=${`0 0 ${size} ${size}`} role="img" aria-label=${label}>
      <circle cx=${size / 2} cy=${size / 2} r=${r} fill="none" stroke="var(--sf3)" stroke-width=${stroke} />
      <circle cx=${size / 2} cy=${size / 2} r=${r} fill="none" stroke="var(--acc)" stroke-width=${stroke} stroke-linecap="round"
        stroke-dasharray=${`${c * p} ${c}`} transform=${`rotate(-90 ${size / 2} ${size / 2})`} />
    </svg>`;
  }

  /* ---------- hook: re-render em mudanças do Store (tempo real) ---------- */
  function useStore() {
    const [, set] = useState(0);
    useEffect(() => window.Store.subscribe(() => set((x) => x + 1)), []);
    return window.Store;
  }
  function useNow(ms = 30000) { const [n, set] = useState(Date.now()); useEffect(() => { const t = setInterval(() => set(Date.now()), ms); return () => clearInterval(t); }, []); return n; }

  window.UI = {
    html, h, Fragment, useState, useEffect, useRef, useMemo, useCallback,
    WD, WDL, MON, CFG, pushReady, pushSupported, isIOS, isStandalone, subscribePush, currentPush, cap, today, longDate, shortDate, relDay, greet, initials, firstName, minsUntil, untilLabel, ago, haptic, waLink, publicUrl, copyLink, isPreview, linkLive, SITE, PREVIEW_MSG, dParts,
    APP, Icon, Logo, Brand, Locked, PlanCards, brl, Avatar, Toasts, toast, fail, copyText, Sheet, Confirm, Field, Input, Textarea, Select, PhoneInput, Switch, Seg, Status, Empty, Skel,
    ImageUpload, Cropper, autoCrop, checkFile, Spark, Ring, DateStrip, BarChart, LineChart, useStore, useNow, kfmt
  };
})();
