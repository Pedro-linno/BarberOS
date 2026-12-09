/* BARBER OS — service worker: cache do app shell + Web Push */
const CACHE = 'barberos-v1';
const SHELL = ['./', 'index.html', 'app.css', 'config.js', 'icons.js', 'core.js', 'store.js', 'ui.js', 'screens.js', 'settings.js', 'public.js', 'main.js',
  'vendor/preact.umd.js', 'vendor/hooks.umd.js', 'vendor/htm.umd.js', 'icon-192.png', 'img/logo.webp', 'img/logo-sm.webp'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // API do Supabase nunca vai para cache
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: 'Barber OS', body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Barber OS', {
    body: d.body || '', tag: d.tag, renotify: false, icon: 'icon-192.png', badge: 'icon-192.png', data: { url: d.url || './' }
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data.url, self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ws) => {
    for (const w of ws) if (w.url.startsWith(self.registration.scope)) { w.navigate(url); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
