/* Jus Daylog: a daily checklist, a year wheel, and a log on your sheet. One simple, verified way of saving.
 * - Everything lives in ONE object (state). It is saved on this phone first, then sent to the server.
 * - A day is { done: [taskIds], t: time of last edit }. The newer edit of a day always wins, on the phone and on the server.
 * - "Saved ✓" is shown only after the server's answer proves it kept what we sent. Otherwise you see a red warning. */
(function () {
  'use strict';
  const CFG = window.APP_CONFIG || {}, API = String(CFG.API_URL || '').trim(), KEY = 'jus-daylog-v2';   // (the older app used jus-daylog-v1; it is never overwritten)
  const SYNC_DELAY = Number(CFG.LITE_SYNC_DELAY === undefined ? 10000 : CFG.LITE_SYNC_DELAY);   // edits are kept on the phone and sent in one batch after a short pause
  const BASE = 10, MAX = 30, FIRST_DAY = '2020-01-01';
  const NAMES = ['Exercise', '2-litre water', '6-hour sleep on time', 'Skill development hour', 'Prayer', 'Read 20 minutes', 'Healthy meals', 'No junk food', 'Journal', 'Plan tomorrow'];
  const L = window.JusLogic, W = window.JusWheel;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- dates (always in the person's own time zone, never UTC) ---------- */
  const tzOf = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata'; } catch (e) { return 'Asia/Kolkata'; } };
  const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const parse = (s) => { const p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2], 12); };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const today = () => iso(new Date());
  const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  const pretty = (s) => parse(s).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });

  /* ---------- state ---------- */
  const fresh = () => ({ token: '', name: '', tasks: NAMES.map((name, i) => ({ id: 't' + (i + 1), name })), tT: 0, days: {}, dirty: [], tasksDirty: false, lastOk: 0, goal: 3, log: [] });
  let S = (() => { try { const s = JSON.parse(localStorage.getItem(KEY)); return s && s.tasks ? Object.assign(fresh(), s) : fresh(); } catch (e) { return fresh(); } })();
  const ui = { tab: 'wheel', date: today(), month: today().slice(0, 7), year: Number(today().slice(0, 4)), err: '', busy: false, login: { mode: 'login', msg: '' } };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* storage blocked: still works until closed */ } };
  const log = (m) => { S.log.push(clock(Date.now()) + ' ' + m); S.log = S.log.slice(-40); save(); const p = $('#log'); if (p) p.textContent = S.log.slice(-15).join('\n'); };
  const softRender = () => { const a = document.activeElement; if (a && /INPUT|SELECT/.test(a.tagName) && a.id !== 'loginform') paintStatus(); else render(); };
  const toast = (m) => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); setTimeout(() => t.classList.remove('on'), 2200); };

  /* ---------- the numbers ---------- */
  const nameOn = (t, d) => { const hit = (t.was || []).slice().sort((x, y) => (x.until < y.until ? -1 : 1)).find((w) => d <= w.until); return hit ? hit.n : t.name; };   // what the task was called on that day
  const doneIds = (d) => ((S.days[d] || {}).done || []).filter((id) => S.tasks.some((t) => t.id === id));
  const stars = (d) => Math.min(5, Math.floor(doneIds(d).length * 5 / BASE));          // 10 tasks = 5 stars, every 2 tasks = 1 star; extra tasks are bonus
  const starsHtml = (n) => '<span class="stars">' + '★'.repeat(n) + '<span class="off">' + '★'.repeat(5 - n) + '</span></span>';
  function streak() {
    let d = today(), n = 0; if (stars(d) < S.goal) d = addDays(d, -1);
    while (n < 800 && stars(d) >= S.goal) { n++; d = addDays(d, -1); }
    return n;
  }

  /* ---------- talking to the server ---------- */
  async function api(action, data) {
    if (!API) return { ok: false, code: 'config', error: 'No server address in config.js' };
    try { const r = await fetch(API, { method: 'POST', keepalive: true, body: JSON.stringify(Object.assign({ action, token: S.token }, data || {})) }); return await r.json(); }
    catch (e) { return { ok: false, code: 'net', error: navigator.onLine ? 'Could not reach the server' : 'You are offline' }; }
  }
  let syncing = false, timer = null, tries = 0;
  const queueSync = (ms) => { clearTimeout(timer); timer = setTimeout(sync, ms === undefined ? SYNC_DELAY : ms); };

  /* Fold the server's answer into this phone. The newer edit of each day wins. Returns the days the server did NOT keep. */
  function adopt(server, sent) {
    const lost = [];
    Object.keys(server.days || {}).forEach((d) => {
      const mine = S.days[d], theirs = server.days[d];
      if (!mine || theirs.t > mine.t) S.days[d] = { done: theirs.done, t: theirs.t };
    });
    Object.keys(sent || {}).forEach((d) => {
      const kept = server.days && server.days[d];
      if (!kept || kept.t < sent[d]) lost.push(d);                                            // we sent it, the server does not hold it
      else if (S.days[d] && S.days[d].t === sent[d]) S.dirty = S.dirty.filter((x) => x !== d); // verified: stop resending
    });
    if (server.tasks && server.tasks.length >= BASE && server.tT > S.tT) { S.tasks = server.tasks; S.tT = server.tT; }
    return lost;
  }
  async function sync() {
    if (!S.token || syncing) return;
    syncing = true; ui.err = ''; paintStatus();
    const sent = {}, body = { days: {} };
    S.dirty.forEach((d) => { if (S.days[d]) { body.days[d] = S.days[d]; sent[d] = S.days[d].t; } });
    if (S.tasksDirty) { body.tasks = S.tasks; body.tT = S.tT; }
    const sentTasks = S.tasksDirty ? S.tT : 0;
    const r = Object.keys(body.days).length || S.tasksDirty ? await api('liteSave', { data: body }) : await api('liteLoad');
    syncing = false;
    if (!r.ok) {
      if (r.code === 'auth') { S.token = ''; save(); render(); toast('Please sign in again'); return; }
      ui.err = r.error || 'Sync failed'; log('sync failed: ' + ui.err); tries++; paintStatus(); queueSync(Math.min(60000, 4000 * tries)); return;
    }
    const lost = adopt(r.data, sent);
    if (sentTasks && r.data.tT >= sentTasks) S.tasksDirty = false;
    if (lost.length) { ui.err = 'The server did not keep ' + lost.join(', '); log('NOT KEPT ' + lost.join(',')); tries++; save(); softRender(); queueSync(Math.min(60000, 4000 * tries)); return; }
    tries = 0; S.lastOk = Date.now(); log('synced' + (Object.keys(sent).length ? ' ' + Object.keys(sent).length + ' day(s)' : '')); save(); softRender();
    if (S.dirty.length || S.tasksDirty) queueSync(300);
  }
  const touchDay = (d, fn) => { const e = S.days[d] = S.days[d] || { done: [], t: 0 }; fn(e); e.t = Math.max(Date.now(), e.t + 1); if (!S.dirty.includes(d)) S.dirty.push(d); save(); };
  const touchTasks = () => { S.tT = Date.now(); S.tasksDirty = true; save(); queueSync(); };

  /* ---------- views ---------- */
  const statusText = () => !S.token ? '' : ui.err ? '⚠ ' + ui.err : syncing ? 'Saving…' : S.dirty.length || S.tasksDirty ? 'On this phone · sending soon' : S.lastOk ? 'Saved ✓ ' + clock(S.lastOk) : 'Connecting…';
  function paintStatus() { const el = $('#sync'); if (el) { el.textContent = statusText(); el.classList.toggle('bad', !!ui.err); } }
  const editable = (d) => d <= today() && d >= FIRST_DAY;         // any past day can be filled in, weeks or months back

  function dayCard() {
    const d = ui.date, ids = doneIds(d), n = S.tasks.length, ed = editable(d), old = oldFound();
    return (old.days ? `<div class="card" style="border-color:var(--accent)"><b>Found ${old.days} days of ticks from the old app on this phone</b><p class="muted" style="margin:4px 0 8px">These were saved on this phone and may be newer than the server. Adding them never removes a tick.</p><button class="btn small" data-act="import">Add them to this app</button></div>` : '')
      + `<div class="card"><div class="top"><button class="btn sec small" data-go="-1" aria-label="Previous day">‹</button><div style="text-align:center"><b>${esc(pretty(d))}</b>${d === today() ? '<div class="muted">Today</div>' : ''}</div><button class="btn sec small" data-go="1" aria-label="Next day" ${d >= today() ? 'disabled' : ''}>›</button></div>`
      + `<div style="text-align:center;margin:8px 0">${starsHtml(stars(d))}</div><div class="bar"><i style="width:${Math.min(100, ids.length / n * 100)}%"></i></div><p class="muted" style="text-align:center;margin:6px 0 0">${ids.length} of ${n} done · 🔥 ${streak()} day streak (goal ${S.goal}★)</p></div>`
      + `<div class="card">${S.tasks.map((t) => `<label class="row"><input type="checkbox" data-tick="${t.id}" ${ids.includes(t.id) ? 'checked' : ''} ${ed ? '' : 'disabled'}><span>${esc(nameOn(t, d))}</span></label>`).join('')}</div>`
      + `<div class="card"><label class="f">Missed a day? Jump to any date<input type="date" id="jump" min="${FIRST_DAY}" max="${today()}" value="${d}"></label></div>`;
  }
  function monthView() {
    const T = today(), [y, m] = ui.month.split('-').map(Number), first = ui.month + '-01', lead = (parse(first).getDay() + 6) % 7, dim = new Date(y, m, 0).getDate(), cells = [];
    for (let i = 0; i < lead; i++) cells.push('');
    for (let i = 1; i <= dim; i++) cells.push(ui.month + '-' + String(i).padStart(2, '0'));
    const title = parse(first).toLocaleDateString([], { month: 'long', year: 'numeric' }), days = cells.filter((d) => d && d <= T), avg = days.length ? days.reduce((a, d) => a + stars(d), 0) / days.length : 0;
    return `<div class="card"><div class="top"><button class="btn sec small" data-month="-1" aria-label="Previous month">‹</button><b>${esc(title)}</b><button class="btn sec small" data-month="1" aria-label="Next month" ${ui.month >= T.slice(0, 7) ? 'disabled' : ''}>›</button></div><div class="grid" style="margin-top:10px">`
      + ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x) => `<div class="muted" style="text-align:center">${x}</div>`).join('')
      + cells.map((d) => !d ? '<span></span>' : `<button class="cell s${stars(d)} ${d === T ? 'today' : ''} ${d === ui.date ? 'sel' : ''}" data-open="${d}" ${d > T ? 'disabled style="opacity:.3"' : ''}>${parse(d).getDate()}<small>${doneIds(d).length ? stars(d) + '★' : ''}</small></button>`).join('')
      + `</div><p class="muted">Tap any day to open it and tick what you did. Works for any month, even a year back.</p></div>`
      + `<div class="card"><b>${esc(title)}</b><p class="muted" style="margin:4px 0 0">Average ${avg.toFixed(1)}★ a day · current streak ${streak()} days</p></div>`;
  }
  const LEGEND = '<div class="legend"><span style="--c:var(--green)">Done</span><span style="--c:var(--red)">Missed</span><span style="--c:var(--amber)">Today, pending</span><span style="--c:var(--grey)">Upcoming / before start</span></div>';
  function logsMap() { const m = {}; Object.keys(S.days).forEach((d) => { const ids = doneIds(d); if (ids.length) m[d] = ids; }); return m; }
  function wheelView() {
    const T = today(), first = Object.keys(S.days).filter((d) => doneIds(d).length).sort()[0] || T, thisYear = Number(T.slice(0, 4));
    return `<div class="top"><h2>Annual planner</h2><div class="cyclenav"><button class="btn sec small" data-year="-1" aria-label="Previous year">‹</button> <b>${ui.year}</b> <button class="btn sec small" data-year="1" aria-label="Next year" ${ui.year >= thisYear ? 'disabled' : ''}>›</button></div></div>`
      + `<section class="card wheel-card"><div class="wheel-wrap" id="zoomwrap"><div class="zoomlayer" id="zoomlayer" style="${W.zoomStyle()}">${W.svg({ logs: logsMap(), tasks: S.tasks, today: T, start: first, cycleYear: ui.year, startMonth: 1, selected: ui.date, label: String(ui.year) })}</div>`
      + `<div class="zoomctl"><button data-zoom="1" aria-label="Zoom in">+</button><button data-zoom="-1" aria-label="Zoom out">−</button><button data-zoom="0" aria-label="Reset zoom">⟲</button><button class="home" data-home="1" aria-label="Back to today">⌂</button></div></div>${LEGEND}`
      + `<p class="muted" style="text-align:center;font-size:12px;margin:6px 0 0">Each day is ${S.tasks.length} lines (outermost = task 1). Tap a day to open it. ⌂ returns to today.</p></section>`
      + dayCard();
  }
  function tasksView() {
    const N = S.tasks.length;
    return `<h2>Your ${N} tasks</h2><p class="muted">Rename, move ▲ ▼, add or remove (${BASE}–${MAX}). Stars are out of ${BASE}: every 2 tasks done = 1★, extra tasks are bonus. A task keeps its history when you move it.</p><div class="card">`
      + S.tasks.map((t, i) => `<div class="tl"><input maxlength="40" data-name="${t.id}" value="${esc(t.name)}"><span style="display:flex;gap:4px"><button class="btn sec small" data-move="${t.id}|-1" ${i === 0 ? 'disabled' : ''} aria-label="Up">▲</button><button class="btn sec small" data-move="${t.id}|1" ${i === N - 1 ? 'disabled' : ''} aria-label="Down">▼</button>${N > BASE ? `<button class="btn sec small" data-del="${t.id}" aria-label="Remove">✕</button>` : ''}</span></div>`).join('')
      + `</div>${N < MAX ? '<button class="btn" data-add style="width:100%">+ Add a task</button>' : ''}`;
  }
  function settingsView() {
    return `<h2>Settings</h2><div class="card"><b>Sync</b><p class="muted" id="syncline">${esc(statusText())}</p><button class="btn small" data-act="sync">Sync now</button> <button class="btn sec small" data-act="check">Check server</button><p class="muted" id="checkout"></p></div>`
      + `<div class="card"><b>Old app on this phone</b><p class="muted" id="oldline">${oldFound().days ? oldFound().days + ' days of ticks found.' : 'Nothing found (or already added).'}</p><button class="btn sec small" data-act="import">Add old-app ticks</button></div><div class="card"><label class="f">Daily star goal<select id="goal">${[1, 2, 3, 4, 5].map((g) => `<option value="${g}" ${S.goal === g ? 'selected' : ''}>${g} ★ = ${g * 2} tasks</option>`).join('')}</select></label>`
      + `<button class="btn sec small" data-act="theme">Switch light / dark</button> <button class="btn sec small" data-act="backup">Download backup</button></div>`
      + `<div class="card"><b>Recent activity</b><pre id="log">${esc(S.log.slice(-15).join('\n') || 'Nothing yet')}</pre></div>`
      + `<div class="card"><div class="muted">Signed in as ${esc(S.name || '')}</div><button class="btn sec" data-act="logout" style="margin-top:8px">Log out</button></div>`;
  }
  function loginView() {
    const L = ui.login, reg = L.mode === 'register';
    return `<h1>✦ Jus Daylog</h1><p class="muted">Sign in with your usual email or mobile number and password. Your tasks and past days come with you.</p><form class="card" id="loginform">`
      + (reg ? '<label class="f">Your name<input name="name" autocomplete="name"></label>' : '')
      + `<label class="f">Email or mobile<input name="ident" autocomplete="username" autocapitalize="none"></label><label class="f">Password<input name="pw" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}"></label>`
      + `<p class="muted" style="color:var(--red)">${esc(L.msg)}</p><button class="btn" style="width:100%">${reg ? 'Create account' : 'Sign in'}</button></form><p style="text-align:center"><button class="btn sec small" data-act="mode">${reg ? 'I already have an account' : 'Create a new account'}</button></p>`;
  }
  function render() {
    const app = $('#app');
    if (!S.token) { app.innerHTML = loginView(); return; }
    const body = { wheel: wheelView, month: monthView, tasks: tasksView, settings: settingsView }[ui.tab]();
    app.innerHTML = `<div class="top"><h1>✦ Jus Daylog</h1><div class="sync ${ui.err ? 'bad' : ''}" id="sync">${esc(statusText())}</div></div>${body}`
      + `<nav class="tabs">${[['wheel', 'Wheel'], ['month', 'Month'], ['tasks', 'Tasks'], ['settings', 'Settings']].map((t) => `<button data-tab="${t[0]}" aria-current="${ui.tab === t[0]}">${t[1]}</button>`).join('')}</nav>`;
    if (ui.tab === 'wheel') W.zoomApply();
  }

  /* ---------- actions ---------- */
  const NEWID = () => { const used = new Set(S.tasks.map((t) => t.id)); Object.values(S.days).forEach((e) => (e.done || []).forEach((x) => used.add(x))); for (let k = 1; k <= MAX; k++) if (!used.has('t' + k)) return 't' + k; return ''; };
  document.addEventListener('click', async (e) => {
    const pick = e.target.closest('[data-pick]');
    if (pick) { if (Date.now() - W.zoom.moved < 350) return; const d = pick.dataset.pick; if (d <= today()) { ui.date = d; ui.month = d.slice(0, 7); render(); } return; }
    const b = e.target.closest('button'); if (!b) return; const ds = b.dataset;
    if (ds.tab) { ui.tab = ds.tab; render(); return; }
    if (ds.month) { const [y, m] = ui.month.split('-').map(Number), d = new Date(y, m - 1 + Number(ds.month), 1), mm = iso(d).slice(0, 7); if (mm <= today().slice(0, 7)) { ui.month = mm; render(); } return; }
    if (ds.go) { const d = addDays(ui.date, Number(ds.go)); if (d <= today()) { ui.date = d; render(); } return; }
    if (ds.open) { ui.date = ds.open; ui.month = ds.open.slice(0, 7); ui.year = Number(ds.open.slice(0, 4)); ui.tab = 'wheel'; render(); window.scrollTo(0, 0); return; }
    if (ds.year) { ui.year = Math.min(Number(today().slice(0, 4)), ui.year + Number(ds.year)); W.reset(); render(); return; }
    if (ds.zoom !== undefined) { const w = $('#zoomwrap'); if (w) { const n = Number(ds.zoom); if (n === 0) W.reset(); else W.zoomAt(W.zoom.k * (n > 0 ? 1.5 : 1 / 1.5), w.clientWidth / 2, w.clientHeight / 2); } return; }
    if (ds.home) { ui.date = today(); ui.year = Number(today().slice(0, 4)); ui.month = today().slice(0, 7); W.reset(); render(); return; }
    if (ds.move) { const [id, dir] = ds.move.split('|'), i = S.tasks.findIndex((t) => t.id === id), j = i + Number(dir); if (j >= 0 && j < S.tasks.length) { const a = S.tasks.slice(); [a[i], a[j]] = [a[j], a[i]]; S.tasks = a; touchTasks(); render(); } return; }
    if (ds.del) { const t = S.tasks.find((x) => x.id === ds.del); if (t && S.tasks.length > BASE && confirm('Remove "' + t.name + '"? Its past ticks stop counting.')) { S.tasks = S.tasks.filter((x) => x.id !== ds.del); touchTasks(); render(); } return; }
    if (ds.add !== undefined) { const id = NEWID(); if (!id) { toast('No free task slot left'); return; } S.tasks.push({ id, name: 'Task ' + (S.tasks.length + 1) }); touchTasks(); render(); const ins = document.querySelectorAll('[data-name]'); const l = ins[ins.length - 1]; if (l) { l.focus(); l.select(); } return; }
    switch (ds.act) {
      case 'sync': tries = 0; ui.err = ''; await sync(); break;
      case 'check': await check(); break;
      case 'import': importOld(); break;
      case 'theme': { const t = document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme:dark)').matches) ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.setItem('jd-theme', t); } catch (x) { /* ignore */ } break; }
      case 'backup': { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ tasks: S.tasks, days: S.days }, null, 1)], { type: 'application/json' })); a.download = 'jus-daylog-backup-' + today() + '.json'; a.click(); break; }
      case 'mode': ui.login.mode = ui.login.mode === 'login' ? 'register' : 'login'; ui.login.msg = ''; render(); break;
      case 'logout': if (confirm('Log out? Anything not yet saved to the server is kept on this phone until you sign in again.')) { await api('logout'); S.token = ''; save(); render(); } break;
    }
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.tick) { const d = ui.date; if (!editable(d)) return; touchDay(d, (x) => { const s = new Set(x.done); if (t.checked) s.add(t.dataset.tick); else s.delete(t.dataset.tick); x.done = S.tasks.map((k) => k.id).filter((k) => s.has(k)); }); log((t.checked ? 'tick ' : 'untick ') + t.dataset.tick + ' ' + d); render(); queueSync(); }
    else if (t.dataset.name) { const task = S.tasks.find((x) => x.id === t.dataset.name); if (task) {
      const nv = t.value.trim().slice(0, 40);
      if (nv && nv !== task.name) {
        const yest = addDays(today(), -1), usedBefore = Object.keys(S.days).some((d) => d < today() && (S.days[d].done || []).includes(task.id)), was = task.was || [];
        const keepOld = usedBefore && !confirm('Change this name for all past days too?\n\nOK = yes (use this to fix a typo)\nCancel = past days keep the old name, the new name starts today');
        if (keepOld && !was.some((w) => w.until === yest)) task.was = was.concat({ n: task.name, until: yest }).slice(-20);
        task.name = nv;
      }
      touchTasks(); render();
    } }
    else if (t.id === 'jump') { if (/^\d{4}-\d{2}-\d{2}$/.test(t.value) && t.value <= today() && t.value >= FIRST_DAY) { ui.date = t.value; ui.month = t.value.slice(0, 7); render(); } }
    else if (t.id === 'goal') { S.goal = Number(t.value); save(); }
  });
  document.addEventListener('submit', async (e) => {
    if (e.target.id !== 'loginform') return; e.preventDefault();
    const f = new FormData(e.target), reg = ui.login.mode === 'register';
    ui.login.msg = 'Please wait…'; render();
    const r = await api(reg ? 'register' : 'login', { identifier: String(f.get('ident') || ''), password: String(f.get('pw') || ''), name: String(f.get('name') || ''), tz: tzOf() });
    if (!r.ok) { ui.login.msg = r.error || 'Could not sign in'; render(); return; }
    S.token = r.token; S.name = (r.state && r.state.profile && r.state.profile.name) || ''; save();
    const g = await api('liteLoad');
    if (g.ok) { S.tasks = g.data.tasks.length ? g.data.tasks : S.tasks; S.tT = g.data.tT || 0; Object.keys(g.data.days).forEach((d) => { if (S.dirty.includes(d)) return; S.days[d] = { done: g.data.days[d].done, t: g.data.days[d].t }; }); S.lastOk = Date.now(); log('signed in, loaded ' + Object.keys(g.data.days).length + ' days'); } else { ui.err = g.error || ''; }
    ui.login.msg = ''; save(); render(); queueSync(200);
  });
  /* The old app keeps its ticks in this phone's storage (same address, so this app may read it). Offer them; never remove a tick. */
  function oldLocal() {
    const days = {};
    ['jus-daylog-v1', 'jus-daylog-v1-backup'].forEach((k) => { try { const o = JSON.parse(localStorage.getItem(k)); if (o && o.logs) Object.keys(o.logs).forEach((d) => { if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Array.isArray(o.logs[d])) days[d] = Array.from(new Set((days[d] || []).concat(o.logs[d]))); }); } catch (e) { /* not there */ } });
    return days;
  }
  function oldFound() {                                                                 // days where the old app has ticks that this app does not
    const o = oldLocal(); let days = 0, ticks = 0;
    Object.keys(o).forEach((d) => { const have = new Set(doneIds(d)), add = o[d].filter((id) => S.tasks.some((t) => t.id === id) && !have.has(id)); if (add.length) { days++; ticks += add.length; } });
    return { days, ticks };
  }
  function importOld() {
    const o = oldLocal(); let days = 0, ticks = 0;
    Object.keys(o).forEach((d) => {
      const have = new Set(doneIds(d)), add = o[d].filter((id) => S.tasks.some((t) => t.id === id) && !have.has(id)); if (!add.length) return;
      touchDay(d, (e) => { const set = new Set(e.done.concat(add)); e.done = S.tasks.map((t) => t.id).filter((id) => set.has(id)); }); days++; ticks += add.length;
    });
    log('imported from old app: ' + ticks + ' ticks on ' + days + ' days'); toast(days ? 'Added ' + ticks + ' ticks on ' + days + ' days' : 'Nothing new to add'); render(); if (days) queueSync(200);
  }
  async function check() {                                                                  // plain answer: does the server hold what this phone shows?
    const out = $('#checkout'); const say = (t) => { if (out) out.textContent = t; log('check: ' + t); };
    say('Checking…'); const g = await api('liteLoad'); if (!g.ok) { say('Could not reach the server: ' + (g.error || g.code)); return; }
    const bad = Object.keys(S.days).filter((d) => doneIds(d).length && (!g.data.days[d] || doneIds(d).some((x) => !g.data.days[d].done.includes(x))) );
    if (!bad.length) { say('OK. The server holds every tick on this phone (' + Object.keys(S.days).length + ' days).'); return; }
    bad.forEach((d) => { if (!S.dirty.includes(d)) S.dirty.push(d); S.days[d].t = Date.now(); }); save(); say('The server is missing ' + bad.length + ' day(s): ' + bad.slice(0, 6).join(', ') + '. Sending them now…'); sync();
  }

  /* ---------- start ---------- */
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* works without it */ });
  render();
  if (S.token) { queueSync(100); log('opened'); }
  /* When does it sync? Opening the app, coming back to it, the day changing at midnight, a short pause after you tick, and leaving the app.
   * (A web page cannot wake itself at 12:00 am, so the midnight sync happens the moment you next open it.) */
  let dayKey = today();
  const rollover = () => { if (today() !== dayKey) { const wasToday = ui.date === dayKey; dayKey = today(); if (wasToday) { ui.date = dayKey; ui.month = dayKey.slice(0, 7); } log('new day ' + dayKey); if (S.token) { render(); queueSync(200); } } };
  setInterval(rollover, 30000);
  document.addEventListener('visibilitychange', () => {
    if (!S.token) return;
    if (document.hidden) { if (S.dirty.length || S.tasksDirty) { clearTimeout(timer); sync(); } return; }   // leaving: send what is waiting now
    rollover(); ui.date = ui.date > today() ? today() : ui.date; queueSync(200);                          // coming back: catch up
  });
  window.addEventListener('online', () => queueSync(200));
})();
