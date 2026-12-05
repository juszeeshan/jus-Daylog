// Jus Daylog — phone notifications (Firebase Cloud Messaging). Separate add-on: needs APP_CONFIG.FIREBASE + VAPID_KEY, otherwise it stays hidden.
(function () {
  'use strict';
  const C = window.APP_CONFIG || {}, F = C.FIREBASE, VAPID = C.VAPID_KEY, KEY = 'jus-daylog-v1';
  if (!C.API_URL || !F || !F.apiKey || !F.projectId || !F.messagingSenderId || !F.appId || !VAPID) return;
  const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
  const $ = (s, r) => (r || document).querySelector(s);
  const state = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } };
  const tokenOf = () => { const s = state(); return s && s.token && s.token !== 'demo' ? s.token : ''; };
  const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent), standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone;
  let busy = false, msg = '';

  function api(body) { return fetch(C.API_URL, { method: 'POST', body: JSON.stringify(body) }).then((r) => r.json()); }
  function load(src) { return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Could not load ' + src)); document.head.appendChild(s); }); }
  async function messaging() {
    if (!window.firebase) { await load(SDK + 'firebase-app-compat.js'); await load(SDK + 'firebase-messaging-compat.js'); }
    if (!firebase.apps.length) firebase.initializeApp(F);
    return firebase.messaging();
  }
  // Turn Firebase's technical errors into something a person can act on (the raw text is also kept in Settings > Diagnostics).
  function friendly(x) {
    const raw = String((x && (x.code || x.message)) || x), L = window.JusLog; if (L) L('push error: ' + raw.slice(0, 160));
    if (/permission-blocked|denied/i.test(raw)) return 'Notifications are blocked for this site. Allow them in your browser or phone settings, then try again.';
    if (/token-subscribe-failed|authentication credential|API key|403|401/i.test(raw)) return 'Firebase refused the registration. Check the apiKey / appId / VAPID key in config.js, and in Google Cloud enable the "Firebase Cloud Messaging Registration API" (see docs/PUSH-SETUP.md). (' + raw.slice(0, 60) + ')';
    if (/failed-service-worker|service-worker|sw-registration/i.test(raw)) return 'The app\'s background worker did not start. Close the app fully, open it again, and retry.';
    if (/unsupported-browser/i.test(raw)) return 'This browser does not support phone notifications.';
    return 'Could not turn on notifications: ' + raw.slice(0, 120);
  }
  async function enable(ask) {
    if (!supported()) throw new Error(isIos && !standalone() ? 'On iPhone, first add the app to your Home Screen (Share → Add to Home Screen) and open it from there.' : 'This browser does not support phone notifications.');
    if (!tokenOf()) throw new Error('Sign in first.');
    if (Notification.permission === 'default' && ask) await Notification.requestPermission();
    if (Notification.permission !== 'granted') throw new Error(Notification.permission === 'denied' ? 'Notifications are blocked. Allow them in your browser or phone settings for this app.' : 'Permission was not given.');
    const reg = await navigator.serviceWorker.ready, m = await messaging();
    let t;
    try { t = await m.getToken({ vapidKey: VAPID, serviceWorkerRegistration: reg }); }
    catch (x) { throw new Error(friendly(x)); }
    if (!t) throw new Error('Could not get a notification token.');
    const r = await api({ action: 'savePushToken', token: tokenOf(), pushToken: t, platform: isIos ? 'iOS' : /android/i.test(navigator.userAgent) ? 'Android' : 'Web' });
    if (!r.ok) { if (window.JusLog) window.JusLog('push: server refused token: ' + (r.error || r.code)); throw new Error(r.error || 'The server refused the token.'); }
    if (window.JusLog) window.JusLog('push: phone registered' + (r.configured === false ? ' (server keys NOT set up yet)' : ''));
    if (r.configured === false) throw new Error('This phone is registered, but the server has no Firebase keys yet (Apps Script > Script properties). Run pshDiagnose in Apps Script.');
    try { localStorage.setItem('jd-push', t); } catch (e) { /* ignore */ }
    return r;
  }
  async function disable() {
    let t = ''; try { t = localStorage.getItem('jd-push') || ''; } catch (e) { /* ignore */ }
    if (t && tokenOf()) await api({ action: 'removePushToken', token: tokenOf(), pushToken: t });
    try { localStorage.removeItem('jd-push'); } catch (e) { /* ignore */ }
    try { const m = await messaging(); await m.deleteToken(); } catch (e) { /* ignore */ }
  }
  const on = () => { try { return !!localStorage.getItem('jd-push'); } catch (e) { return false; } };

  function card() {
    const granted = supported() && Notification.permission === 'granted' && on();
    const note = isIos && !standalone() ? '<p class="muted" style="font-size:12px">iPhone: Share → Add to Home Screen, then open the app from the Home Screen and turn this on there.</p>' : '';
    return '<section class="card" id="k-push"><b>Phone notifications</b><p class="muted">Get reminders and friend requests as notifications on this phone, like other apps — even when Jus Daylog is closed. When on, reminders come as notifications instead of e-mail.</p>'
      + '<div class="stack">' + (granted ? '<button class="btn secondary" data-push="test">Send a test</button><button class="btn secondary" data-push="off">Turn off on this phone</button>' : '<button class="btn" data-push="on">Turn on phone notifications</button>') + '</div>'
      + '<p class="muted" id="k-push-msg" style="font-size:12px">' + (msg || (granted ? 'On for this phone ✅' : '')) + '</p>' + note + '</section>';
  }
  // app.js leaves an empty <div id="push-slot"> in Settings and fires "jd:render" after every redraw.
  function draw() { const slot = $('#push-slot'); if (slot && tokenOf()) slot.innerHTML = card(); }
  function redraw() { draw(); }
  function say(t) { msg = t; const el = $('#k-push-msg'); if (el) el.textContent = t; }

  document.addEventListener('click', async (e) => {
    if (e.target.closest && e.target.closest('#logout')) { disable().catch(() => {}); return; }   // runs before app.js clears the token
    const b = e.target.closest && e.target.closest('[data-push]'); if (!b || busy) return;
    busy = true; const act = b.getAttribute('data-push'); say('Working…');
    try {
      if (act === 'on') { await enable(true); msg = 'On for this phone ✅'; redraw(); }
      else if (act === 'off') { await disable(); msg = 'Turned off for this phone.'; redraw(); }
      else if (act === 'test') { const r = await api({ action: 'sendTestPush', token: tokenOf() }); if (window.JusLog) window.JusLog('push test: ' + (r.ok ? 'sent' : r.error)); say(r.ok ? 'Test sent — it should arrive in a few seconds.' : (r.error || 'Could not send.')); }
    } catch (x) { say(x.message || String(x)); }
    busy = false;
  }, true);

  document.addEventListener('jd:render', draw);
  function start() {
    draw();
    if (supported() && Notification.permission === 'granted' && on() && tokenOf()) enable(false).catch(() => {});   // keep the token fresh / re-link after sign-in
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
