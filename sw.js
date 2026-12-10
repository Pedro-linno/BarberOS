/* AgendCort — service worker: cache do app shell + Web Push */
const CACHE = 'agendcort-v2';
const SHELL = ['./', 'index.html', 'app.css', 'config.js', 'boot.js', 'icons.js', 'core.js', 'store.js', 'remote.js', 'ui.js', 'screens.js', 'settings.js', 'public.js', 'main.js',
  'vendor/preact.umd.js', 'vendor/hooks.umd.js', 'vendor/htm.umd.js', 'vendor/supabase.js', 'icon-192.png', 'img/logo.webp', 'img/logo-sm.webp', 'img/logo-mark.webp'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // API do Supabase nunca vai para cache
  e.respondWith(fetch(e.request).then((r) => { if (r.ok && r.type === 'basic') { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return r; })
    .catch(() => caches.match(e.request).then((hit) => hit || (e.request.mode === 'navigate' ? caches.match('index.html') : undefined))));
});
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: 'AgendCort', body: e.data && e.data.text() }; }
  const s = (v, n) => String(v || '').slice(0, n);
  e.waitUntil(self.registration.showNotification(s(d.title, 80) || 'AgendCort', {
    body: s(d.body, 240), tag: s(d.tag, 120) || undefined, renotify: false, icon: 'icon-192.png', badge: 'icon-192.png', data: { url: s(d.url, 200) || './' }
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  let url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  if (!url.startsWith(self.registration.scope)) url = self.registration.scope; // só abre páginas do próprio app
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ws) => {
    for (const w of ws) if (w.url.startsWith(self.registration.scope)) { w.navigate(url); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
