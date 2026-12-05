const CACHE = 'jus-daylog-today-v14';
const SHELL = ["./", "./index.html", "../styles.css", "../logic.js", "../wheel.js", "../app.js", "../push.js", "../push-sw.js", "../config.js", "./manifest.webmanifest", "../icons/icon.svg", "../icons/icon-192.png", "../icons/icon-512.png"];
try { importScripts('../push-sw.js'); } catch (e) { /* phone push is optional */ }
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
// Network-first so updates (and config.js changes) appear straight away; the cache is the offline fallback.
// The Apps Script API is another origin and is never cached.
self.addEventListener('fetch', (e) => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(req).then((res) => { if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; })
    .catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()))));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '../';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => { for (const c of list) { if ('focus' in c) return c.focus(); } return self.clients.openWindow(url); }));
});
