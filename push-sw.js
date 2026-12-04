// Phone notifications: shows a notification when the push service delivers a message, even if the app is closed.
// Loaded by sw.js with importScripts. Messages are "data-only" (sent by Push.gs), so we build the notification here.
self.addEventListener('push', (e) => {
  let p = {};
  try { p = e.data ? e.data.json() : {}; } catch (x) { try { p = { data: { body: e.data.text() } }; } catch (y) { p = {}; } }
  const d = p.data || p.notification || {};
  const base = self.registration.scope, root = /\/daylog\/$/i.test(base) ? base.replace(/daylog\/$/i, '') : base;
  e.waitUntil(self.registration.showNotification(d.title || 'Jus Daylog', {
    body: d.body || '', tag: d.tag || 'jus-daylog', renotify: true,
    icon: root + 'icons/icon-192.png', badge: root + 'icons/icon-192.png', data: { url: d.url || base }
  }));
});
