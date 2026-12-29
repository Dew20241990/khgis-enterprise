/* Keeps the application itself available without a connection. It never caches API answers: records come only
   from the server or from the per-account copy the application labels as such. */
const VERSION = '__VERSION__';
const FILES = /* __FILES__ */ [];
const scope = new URL(self.registration.scope).pathname;
self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll([scope, ...FILES.map((f) => scope + f)])).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname.startsWith('/health/')) return;
  if (e.request.mode === 'navigate') { e.respondWith(fetch(e.request).catch(() => caches.match(scope))); return; }
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
});
