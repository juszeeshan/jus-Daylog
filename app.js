/* Jus Daylog: the app. Local-first; works as a demo with no backend (empty API_URL).
 * Reading order: 1 setup · 2 state · 3 theme · 4 server sync · 5 views · 6 render · 7 actions · 8 sign-in · 9 boot.
 * Other files: logic.js (pure helpers), wheel.js (wheel + zoom), push.js (optional phone notifications), sw.js (offline). */
(() => {
'use strict';

/* ================= 1. setup ================= */
const L = window.JusLogic, W = window.JusWheel;
const { addDays, parseISO, isoOf, daysInMonth, starsOf } = L;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CFG = window.APP_CONFIG || {};
const API = String(CFG.API_URL || '').trim();
const VERSION = '2026-12-05 · clean-5';
const KEY = 'jus-daylog-v1';               // storage key: unchanged, so existing people keep their data
const EDIT_DAYS = 7;                        // the server accepts edits for today and the 6 days before
const TASK_MAX = Number(CFG.TASK_NAME_MAX) || 40;   // the Apps Script allows 40 characters (see UPGRADE.md to raise it)
const DEFAULT_NAMES = ['Exercise', '2-litre water', '6-hour sleep on time', 'Skill development hour', 'Prayer',
  'Read 20 minutes', 'Healthy meals', 'No junk food', 'Journal', 'Plan tomorrow'];
const defaultTasks = () => DEFAULT_NAMES.map((name, i) => ({ id: 't' + (i + 1), name }));
const TABS = [['wheel', 'Wheel'], ['month', 'Month'], ['tasks', 'Tasks'], ['steps', 'Steps'], ['friends', 'Friends'], ['settings', 'Settings']];
const IS_DAYLOG = /\/daylog(\/|$)/i.test(location.pathname);
const ROOT_URL = IS_DAYLOG ? '../' : './';
const isDemo = () => !API || state.token === 'demo';

/* ================= 2. state ================= */
const deviceTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata'; } catch (e) { return 'Asia/Kolkata'; } };
function freshState() {
  const tz = deviceTz();
  return { token: '', dirty: [], ops: {}, extra: {}, tasks: defaultTasks(), logs: {},
    profile: { name: 'Guest', identifier: '', type: 'demo', email: '', tz, startDate: L.todayIn(tz), cycleStartMonth: 7,
      reminders: { enabled: false, times: [] }, username: '', goalStars: 3, discoverable: false, theme: 'auto' } };
}
function loadState() {
  const base = freshState();
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.profile && Array.isArray(s.tasks) && s.tasks.length === 10) {
      let logs = s.logs || {}; try { const bk = JSON.parse(localStorage.getItem(KEY + '-backup')); if (bk && bk.logs) { logs = Object.assign({}, logs); Object.keys(bk.logs).forEach((d) => { const m = new Set([...(logs[d] || []), ...bk.logs[d]]); logs[d] = [...m]; }); } } catch (e) { /* ignore */ }
      return Object.assign(base, { token: s.token || '', tasks: s.tasks, logs, extra: s.extra || {}, dirty: Array.isArray(s.dirty) ? s.dirty : [], ops: s.ops || {},
        profile: Object.assign(base.profile, s.profile) });
    }
  } catch (e) { /* ignore corrupt storage */ }
  return base;
}
let state = loadState();
// A small diagnostics log kept on this phone (Settings > Diagnostics). It helps find sync problems; it never leaves the device unless you copy it.
function log(msg) {
  try { const a = JSON.parse(localStorage.getItem('jd-log') || '[]'); a.push(new Date().toISOString().slice(5, 19).replace('T', ' ') + ' ' + msg); localStorage.setItem('jd-log', JSON.stringify(a.slice(-60)));
    const pre = document.getElementById('log-pre'); if (pre) { pre.textContent = a.slice(-25).join('\n'); pre.scrollTop = pre.scrollHeight; }   // live: shows at once
  } catch (e) { /* ignore */ }
}
window.JusLog = log;
const persist = () => { try { localStorage.setItem(KEY + '-backup', JSON.stringify({ t: Date.now(), logs: state.logs, tasks: state.tasks })); } catch (e) { /* ignore */ } try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* storage may be blocked */ } };

let tCache = { at: 0, v: '' };
function today() { const n = Date.now(); if (n - tCache.at > 1000) tCache = { at: n, v: L.todayIn(state.profile.tz) }; return tCache.v; }
const startDate = () => state.profile.startDate || today();
const goal = () => Math.min(5, Math.max(1, Number(state.profile.goalStars) || 3));
const doneOf = (d) => (state.logs[d] || []).length;
const starsFor = (d) => starsOf(doneOf(d), state.tasks.length);
/* per-day amounts and notes: state.extra[date][taskId] = { v: amount, n: note }; partial credit = amount / target for tasks that have a target */
const cleanExtra = (o) => { const out = {}; state.tasks.forEach((t) => { const e = o && o[t.id]; if (!e) return; const x = {}; if (e.v !== undefined && e.v !== null && e.v !== '' && isFinite(Number(e.v))) x.v = Number(e.v); const n = String(e.n || '').trim().slice(0, 200); if (n) x.n = n; if (x.v !== undefined || x.n) out[t.id] = x; }); return out; };
const extraOf = (d, id) => (state.extra[d] && state.extra[d][id]) || {};
const creditOf = (d, t) => { if ((state.logs[d] || []).includes(t.id)) return 1; const e = extraOf(d, t.id); return t.target > 0 && e.v > 0 ? Math.min(1, e.v / t.target) : 0; };
const scoreFor = (d) => Math.round(state.tasks.reduce((a, t) => a + creditOf(d, t), 0) * 5 / (state.tasks.length || 10) * 10) / 10;
const hasPartial = (d) => state.tasks.some((t) => { const c = creditOf(d, t); return c > 0 && c < 1; });
const fmtNum = (v) => (v === undefined || v === null || v === '' ? '' : String(Math.round(Number(v) * 100) / 100));
const editable = (d) => d <= today() && d >= addDays(today(), -(EDIT_DAYS - 1)) && d >= startDate();
const myStreak = () => L.streak(state.logs, goal(), today());
const startMonth = () => Number(state.profile.cycleStartMonth) || 7;
const cycleYear = () => L.cycleStartYear(today(), startMonth()) + ui.yearOffset;
const cycleLabel = () => { const y = cycleYear(); return startMonth() === 1 ? String(y) : `${y}–${String(y + 1).slice(2)}`; };

// What is on screen right now (never saved).
const ui = { tab: IS_DAYLOG ? 'daylog' : 'wheel', selected: today(), note: '', picked: false, yearOffset: 0, authMode: 'register', resetStep: 0, resetId: '',
  friends: null, matches: [], addPrefill: '', pendingInvite: '', deferredInstall: null, help: '' };

let toastT;
function toast(s) {
  const el = $('#toast'); if (!el) return;
  el.textContent = s; el.classList.remove('hidden');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.add('hidden'), 2600);
}

/* ================= 3. theme: light or matte dark ================= */
// The Google Sheet only knows the old theme names, so the choice is stored as one of them and read back as light or dark.
const SAVED_AS = { light: 'ocean', dark: 'midnight' };
const modeOf = (t) => ['dark', 'midnight', 'amoled'].includes(t) ? 'dark' : ['light', 'ocean', 'sunrise', 'forest', 'lavender'].includes(t) ? 'light'
  : (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');   // 'auto' follows the phone
function applyTheme(saved, fromUser) {
  const mode = modeOf(saved);
  if (fromUser) { state.profile.theme = SAVED_AS[mode]; queue('settings'); }
  document.documentElement.dataset.theme = mode;
  try { localStorage.setItem('jd-theme', mode); } catch (e) { /* ignore */ }
  const meta = $('meta[name="theme-color"]');
  if (meta) { const c = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(); if (c) meta.content = c; }
  persist();
}

/* ================= 4. server sync ================= */
async function api(action, data) {
  if (isDemo()) return { ok: true, demo: true };
  try {
    // Plain-text body keeps this a "simple" CORS request (Apps Script web apps do not answer preflights).
    const res = await fetch(API, { method: 'POST', body: JSON.stringify(Object.assign({ action, token: state.token, tz: state.profile.tz }, data || {})) });
    return await res.json();
  } catch (e) { return { ok: false, error: navigator.onLine ? 'Cannot reach the server. Check that the Apps Script is deployed as a Web app with access set to "Anyone", and that the URL in config.js is correct.' : 'You are offline. Check your internet.', code: 'net' }; }
}

// Every local change gets a number. A server answer that was requested BEFORE a change never overwrites that change
// (this is what used to make a ticked task jump back off).
let rev = 0, edited = {};
let syncing = false, syncTimer = null;
function setStatus() {
  const el = $('#sync'); if (!el) return;
  el.textContent = isDemo() ? 'Demo mode · this device only' : !state.token ? '' : !navigator.onLine ? (state.dirty.length ? 'Offline · will sync' : 'Offline')
    : syncing || state.dirty.length ? 'Saving…' : 'Synced ✓';
}
function queue(item) {
  edited[item] = ++rev;
  if (!state.dirty.includes(item)) state.dirty.push(item);
  persist(); setStatus();
  clearTimeout(syncTimer); syncTimer = setTimeout(sync, 600);
}
const settingsPayload = () => { const p = state.profile; return { name: p.name, email: p.email, startDate: p.startDate, cycleStartMonth: p.cycleStartMonth,
  tz: p.tz, goalStars: p.goalStars, discoverable: p.discoverable, theme: p.theme, reminders: p.reminders }; };

async function sync() {
  if (isDemo() || !state.token || syncing || !navigator.onLine) { setStatus(); return; }
  syncing = true; setStatus();
  let retry = false, serverLogs = null, changedUi = false;
  for (const item of [...state.dirty]) {
    const kind = item.split(':')[0], key = item.slice(kind.length + 1);
    if (!['day', 'tasks', 'settings'].includes(kind)) { state.dirty = state.dirty.filter((x) => x !== item); continue; }
    if (kind === 'day' && state.ops[key] && !serverLogs) {
      // Another phone or tab may have ticked other tasks of this day. Fetch the server's copy and apply only MY ticks/unticks on top of it,
      // so one device can never overwrite the other's ticks with an older list.
      const since = rev, g = await api('getState');
      if (!g.ok) { if (g.code === 'auth') { state.token = ''; syncing = false; persist(); render(); toast('Session expired. Please sign in again.'); return; } retry = true; log('sync: could not read server (' + (g.error || g.code) + ')'); break; }
      applyServerState(g, since); serverLogs = g.logs || {};
    }
    if (kind === 'day' && state.ops[key] && serverLogs) {
      const ops = state.ops[key], base = serverLogs[key] || [];
      const before = JSON.stringify(state.logs[key] || []);
      state.logs[key] = state.tasks.map((x) => x.id).filter((id) => ((base.includes(id) || (state.logs[key] || []).includes(id)) && !ops.del.includes(id)) || ops.add.includes(id));
      if (JSON.stringify(state.logs[key]) !== before) changedUi = true;   // the other phone's ticks came in
    }
    const snapshot = () => kind === 'day' ? { date: key, done: state.logs[key] || [], extra: cleanExtra(state.extra[key]) } : kind === 'tasks' ? { tasks: state.tasks } : { settings: settingsPayload() };
    const payload = snapshot(), opsBefore = JSON.stringify(state.ops[key] || null);
    const r = await api(kind === 'day' ? 'saveDay' : kind === 'tasks' ? 'saveTasks' : 'saveSettings', payload);
    if (r.ok) {
      log('saved ' + item + (kind === 'day' ? ' [' + payload.done.join(',') + ']' : ''));
      if (JSON.stringify(snapshot()) === JSON.stringify(payload) && JSON.stringify(state.ops[key] || null) === opsBefore) { state.dirty = state.dirty.filter((x) => x !== item); if (kind === 'day') delete state.ops[key]; }
      else retry = true;                                     // changed while saving: send again
    }
    else if (r.code === 'auth') { state.token = ''; syncing = false; persist(); render(); toast('Session expired. Please sign in again.'); return; }
    else if (r.code === 'invalid') { log('REJECTED ' + item + ': ' + r.error); state.dirty = state.dirty.filter((x) => x !== item); if (kind === 'day') delete state.ops[key]; toast(r.error || 'Could not save a change'); refreshFromServer(true); }
    else { log('save failed ' + item + ': ' + (r.error || r.code)); retry = true; break; }  // network/server trouble: keep the queue and try later
  }
  syncing = false; persist(); setStatus();
  if (changedUi) render();
  if (retry || state.dirty.length) setTimeout(sync, 8000);
}
window.addEventListener('online', () => { sync(); refreshFromServer(); });
window.addEventListener('offline', setStatus);

let needResend = false;
function applyServerState(st, since) {
  const mine = (k) => state.dirty.includes(k) || (edited[k] || 0) > since;       // changed on this phone after the request left
  // This phone's ticks are never thrown away because of the server's copy: the device is the master. Server ticks are added, and if the server
  // is missing some of ours, the day is queued to be sent again (self-healing).
  const logs = Object.assign({}, st.logs || {});
  Object.keys(state.logs).forEach((d) => {
    const mineNow = state.logs[d] || [], srv = logs[d] || [];
    if (mine('day:' + d)) { logs[d] = mineNow; return; }
    const union = state.tasks.map((x) => x.id).filter((id) => mineNow.includes(id) || srv.includes(id));
    logs[d] = union;
    if (union.length !== srv.length) { log('server copy of ' + d + ' lacks ' + union.filter((x) => !srv.includes(x)).join(',') + ' - sending again'); if (!state.dirty.includes('day:' + d)) state.dirty.push('day:' + d); needResend = true; }
  });
  Object.keys({}).forEach((d) => { const lost = (state.logs[d] || []).filter((x) => !(logs[d] || []).includes(x)); if (lost.length) log('server copy of ' + d + ' lacks ' + lost.join(',') + ' (local ticks replaced)'); });
  state.logs = logs;
  const ex = Object.assign({}, st.extra || {}), dayKeys = new Set(Object.keys(ex).concat(Object.keys(state.extra)));
  dayKeys.forEach((d) => {                                           // amounts/notes: this phone's entries win; missing ones are sent again
    const srv = ex[d] || {}, loc = state.extra[d] || {};
    if (mine('day:' + d)) { if (Object.keys(loc).length) ex[d] = loc; else delete ex[d]; return; }
    const merged = cleanExtra(Object.assign({}, srv, loc));
    if (Object.keys(merged).length) ex[d] = merged; else delete ex[d];
    if (JSON.stringify(merged) !== JSON.stringify(cleanExtra(srv))) { log('server copy of ' + d + ' lacks notes - sending again'); if (!state.dirty.includes('day:' + d)) state.dirty.push('day:' + d); needResend = true; }
  });
  state.extra = ex;
  if (!mine('tasks') && st.tasks && st.tasks.length === 10) state.tasks = st.tasks;
  const server = Object.assign({}, freshState().profile, st.profile);
  state.profile = mine('settings') ? Object.assign(server, state.profile, { username: server.username, identifier: server.identifier, type: server.type }) : server;
  tCache.at = 0; persist();
  if (needResend && !syncing) { needResend = false; setTimeout(sync, 300); }
}
async function refreshFromServer(force) {
  if (isDemo() || !state.token || !navigator.onLine || (syncing && !force)) return;
  const since = rev, r = await api('getState');
  if (r.ok) { applyServerState(r, since); applyTheme(state.profile.theme, false); render(); }
  else if (r.code !== 'auth') log('refresh failed: ' + (r.error || r.code));
  else if (r.code === 'auth') { state.token = ''; persist(); render(); }
}

/* ================= 5. views ================= */
const starsHtml = (s) => `<span class="stars" aria-label="${s} of 5 stars">${'★'.repeat(s)}<span class="off">${'★'.repeat(5 - s)}</span></span>`;
const LEGEND = '<div class="legend"><span style="--c:var(--green)">Done</span><span style="--c:var(--red)">Missed</span><span style="--c:var(--amber)">Today, pending</span><span style="--c:var(--grey)">Upcoming / before start</span></div>';
const lineClass = (d, id) => W.lineClass(state.logs, d, id, today(), startDate());
const pctOf = (done, days) => Math.round(done / (days * state.tasks.length) * 100);

function cycleStats() {
  const T = today(), r = L.cycleRange(cycleYear(), startMonth());
  const from = r.start > startDate() ? r.start : startDate(), to = r.end < T ? r.end : T;
  let five = 0;
  Object.keys(state.logs).forEach((d) => { if (d >= r.start && d <= r.end && starsFor(d) === 5) five++; });
  return { pct: L.completionPct(state.logs, from, to, state.tasks.length), five };
}

function taskRow(t, d, ed, mark) {
  const done = (state.logs[d] || []).includes(t.id), e = extraOf(d, t.id), open = ui.note === d + '|' + t.id, tg = t.target > 0;
  const c = creditOf(d, t), pct = !done && tg && c > 0 ? ` <small class="muted">${Math.round(c * 100)}%</small>` : '';
  const sub = (tg && e.v !== undefined ? `${fmtNum(e.v)}/${fmtNum(t.target)}${t.unit ? ' ' + esc(t.unit) : ''}` : '') + (e.n ? (tg && e.v !== undefined ? ' · ' : '') + esc(e.n) : '');
  return `<div class="task-wrap"><div class="task-line"><label class="day-row compact-task"><input class="task-check" type="checkbox" data-task="${t.id}" data-day="${d}" ${done ? 'checked' : ''} ${ed ? '' : 'disabled'}><span class="task-name">${esc(t.name)}${pct}</span>${mark || ''}</label>`
    + `<button class="note-btn" data-note-toggle="${d}|${t.id}" aria-label="Amount and note" aria-expanded="${open}">${e.n || e.v !== undefined ? '📝' : '＋'}</button></div>`
    + (sub && !open ? `<div class="task-sub muted">${sub}</div>` : '')
    + (open ? `<div class="task-detail">${tg ? `<label>Done today<input type="number" inputmode="decimal" min="0" step="any" data-amount="${t.id}" data-day="${d}" value="${esc(fmtNum(e.v))}" ${ed ? '' : 'disabled'} placeholder="of ${fmtNum(t.target)}"> ${esc(t.unit || '')}</label>` : ''}<label>Note<input type="text" maxlength="200" data-note="${t.id}" data-day="${d}" value="${esc(e.n || '')}" ${ed ? '' : 'disabled'} placeholder="e.g. walked less today"></label></div>` : '')
    + '</div>';
}
function todayCard() {
  const T = today(), done = state.logs[T] || [], n = state.tasks.length;
  return `<section class="card daily-task-card"><div class="top"><div><b>Today's To-Do</b><div class="muted">${done.length} of ${n} completed · ${n - done.length} remaining${hasPartial(T) ? ` · score ${scoreFor(T)}★` : ''}</div></div>`
    + `<button class="btn secondary small" data-tab="tasks">Edit tasks</button></div><div class="progress"><i style="width:${done.length / n * 100}%"></i></div>`
    + `<div class="daily-task-list">${state.tasks.map((t) => taskRow(t, T, editable(T))).join('')}</div></section>`;
}

function overviewCard() {
  const s = cycleStats();
  return `<section class="card annual-overview"><b>Annual progress</b><div class="annual-number">${s.pct}%</div><div class="muted">Task completion</div>`
    + `<div class="stat"><b>${myStreak()} 🔥</b><span class="muted">Current star streak</span></div>`
    + `<div class="stat"><b>${L.bestStreak(state.logs, goal())} 🏆</b><span class="muted">Best streak</span></div>`
    + `<div class="stat"><b>${s.five} ⭐</b><span class="muted">5-star days</span></div>`
    + `<div class="muted" style="font-size:12px">Daily goal: ${goal()} ★ = ${Math.ceil(goal() * state.tasks.length / 5)} tasks</div></section>`;
}

// Monthly bars + the 52 week squares (each coloured red → green by the % of tasks done that week).
function summariesCard() {
  const T = today(), start = startDate(), cy = cycleYear(), sm = startMonth(), n = state.tasks.length;
  const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const months = Array.from({ length: 12 }, (_, i) => {
    const { y, m } = L.ringMonth(cy, sm, i), first = `${y}-${L.p2(m)}-01`, last = `${y}-${L.p2(m)}-${L.p2(daysInMonth(y, m))}`;
    const pct = L.completionPct(state.logs, first > start ? first : start, last < T ? last : T, n);
    return `<div class="summary-month"><span>${MON[m - 1]}</span><b>${pct}%</b><i><em style="width:${pct}%"></em></i></div>`;
  }).join('');
  const cs = L.cycleRange(cy, sm).start;
  const weeks = Array.from({ length: 52 }, (_, i) => {
    const ws = addDays(cs, i * 7), we = addDays(ws, 6), from = ws > start ? ws : start, to = we < T ? we : T;
    if (from > to) return `<div class="week-cell none" title="Week ${i + 1}">${i + 1}</div>`;
    let days = 0, done = 0;
    for (let d = from; d <= to; d = addDays(d, 1)) { days++; done += doneOf(d); }
    const pct = pctOf(done, days), hue = Math.round(Math.min(100, pct) * 1.2);
    return `<div class="week-cell${T >= ws && T <= we ? ' now' : ''}" style="background:hsl(${hue} ${pct ? 60 : 8}% ${pct ? 38 : 40}%)" title="Week ${i + 1}: ${pct}% (${done} of ${days * n} tasks)">${pct}%</div>`;
  }).join('');
  return `<section class="card"><div class="top"><b>Monthly habits</b><span class="muted">${esc(cycleLabel())}</span></div><div class="month-summary">${months}</div>`
    + `<div class="top" style="margin-top:16px"><b>Weekly habits</b><span class="muted">52 weeks</span></div><div class="week-summary">${weeks}</div>`
    + '<div class="wk-key"><span>0%</span><i></i><span>100%</span></div><p class="muted" style="font-size:12px;margin:6px 0 0">Each square is a week, coloured by the % of tasks you completed. Outlined = this week.</p></section>';
}

// One day's checklist. For a finished day it also says what was done and what was missed.
function panel(d) {
  const done = state.logs[d] || [], n = state.tasks.length, T = today(), ed = editable(d), start = startDate(), past = d < T && d >= start;
  const label = parseISO(d).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  let note;
  if (d > T) note = 'This day has not started yet.';
  else if (d < start) note = 'Before your tracking start date.';
  else if (past) note = `<span class="ok">✓ ${done.length} done</span> · <span class="bad">✗ ${n - done.length} missed</span>`;
  else note = `Goal ${goal()}★ = ${Math.ceil(goal() * n / 5)} tasks`;
  const mark = (id) => done.includes(id) ? '<span style="color:var(--green)">✓</span>' : past ? '<span class="bad">✗</span>' : '<span style="color:var(--muted)">○</span>';
  return `<section class="card" id="day-panel"><div class="top"><div><b>${esc(label)}${d === T ? ' · Today' : ''}</b><div class="muted">${starsHtml(starsFor(d))}${hasPartial(d) ? ` ${scoreFor(d)}★` : ''} · ${ed ? 'Editable' : 'Read only'}</div></div><span class="pill">${done.length}/${n}</span></div>`
    + `<div class="progress"><i style="width:${done.length / n * 100}%"></i></div><p class="muted sum">${note}${!ed && d <= T && d >= start ? ` · only the last ${EDIT_DAYS} days can be edited` : ''}</p>`
    + state.tasks.map((t) => taskRow(t, d, ed, mark(t.id))).join('')
    + '<div class="top" style="margin-top:12px"><button class="btn secondary small" data-shift="-1">← Previous</button><button class="btn secondary small" data-shift="1">Next →</button></div></section>';
}

function wheelView() {
  const T = today(), other = ui.selected !== T;
  return `<div class="top"><h2>Annual planner</h2><div class="cyclenav"><button class="btn secondary small" data-year="-1" aria-label="Previous year">‹</button> <b>${esc(cycleLabel())}</b> <button class="btn secondary small" data-year="1" aria-label="Next year">›</button></div></div>`
    + `<section class="card"><div class="wheel-wrap" id="zoomwrap"><div class="zoomlayer" id="zoomlayer" style="${W.zoomStyle()}">${W.svg({ logs: state.logs, tasks: state.tasks, today: T, start: startDate(), cycleYear: cycleYear(), startMonth: startMonth(), selected: ui.selected, label: cycleLabel() })}</div>`
    + `<div class="zoomctl"><button data-zoom="1" aria-label="Zoom in">+</button><button data-zoom="-1" aria-label="Zoom out">−</button><button data-zoom="0" aria-label="Reset zoom">⟲</button><button class="home" data-home="1" aria-label="Back to today" title="Back to today">⌂</button></div></div>${LEGEND}`
    + '<p class="muted" style="text-align:center;font-size:12px;margin:6px 0 0">Each day is 10 lines (outermost = task 1). Tap a day to open it. ⌂ returns to today.</p></section>'
    + (other ? panel(ui.selected) : '')                               // a tapped day opens right under the wheel
    + `<div class="dashboard-top">${todayCard()}${overviewCard()}</div>` + summariesCard();
}

function monthView() {
  const d = parseISO(ui.selected), y = d.getFullYear(), m = d.getMonth(), T = today();
  const pad = new Date(y, m, 1).getDay(), n = daysInMonth(y, m + 1);
  let cells = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((x) => `<div class="muted" style="text-align:center">${x}</div>`).join('') + '<div></div>'.repeat(pad);
  for (let i = 1; i <= n; i++) {
    const ds = `${y}-${L.p2(m + 1)}-${L.p2(i)}`;
    cells += `<button class="month-day ${ds === ui.selected ? 'sel' : ''} ${ds === T ? 'today' : ''}" data-select="${ds}"><b>${i}</b><div class="bars">${state.tasks.map((t) => `<i class="${lineClass(ds, t.id)}"></i>`).join('')}</div></button>`;
  }
  return `<div class="top"><button class="btn secondary small" data-month="-1" aria-label="Previous month">‹</button><h2>${d.toLocaleString(undefined, { month: 'long', year: 'numeric' })}</h2><button class="btn secondary small" data-month="1" aria-label="Next month">›</button></div><div class="month-grid">${cells}</div>${LEGEND}`
    + (ui.picked ? panel(ui.selected) : '<p class="muted">Tap a day to see or change its tasks. Today\'s checklist is on the Wheel tab.</p>');
}

function tasksView() {
  return `<h2>Your 10 daily tasks</h2><p class="muted">Rename any task (up to ${TASK_MAX} characters). Your history stays attached to its slot. Add a <b>target</b> (for example 2000 steps) and you can enter what you really did: 1500 of 2000 counts as 0.75 of a task in your score.</p><section class="card">${state.tasks.map((t, i) => `<div class="field-row"><span>Task ${i + 1}</span><input maxlength="${TASK_MAX}" data-rename="${t.id}" value="${esc(t.name)}"><div class="counter${t.name.length >= TASK_MAX ? ' max' : ''}" data-counter="${t.id}">${t.name.length}/${TASK_MAX}</div></div><div class="field-row target-row"><span></span><input type="number" inputmode="decimal" min="0" step="any" data-target="${t.id}" value="${esc(fmtNum(t.target))}" placeholder="Target (optional)"><input maxlength="12" data-unit="${t.id}" value="${esc(t.unit || '')}" placeholder="unit"></div>`).join('')}</section>`;
}

/* friends */
function weekRow(w) { return `<div class="wk">${w.map((x) => `<i class="${x.met ? 'g' : x.stars > 0 ? 'p' : 'r'}" title="${esc(x.date)}">${x.stars}</i>`).join('')}</div>`; }
function friendRow(f, mine) {
  return `<div class="friend ${mine ? 'me' : ''}"><div class="fmain"><b>${esc(f.name || f.username)}${mine ? ' (you)' : ''}</b><div class="muted">${f.username ? '@' + esc(f.username) : 'no username yet'} · goal ${f.goal}★</div></div>`
    + `<div class="fstat"><span title="Star streak">🔥 ${f.streak}</span>${f.duo !== undefined ? `<span title="Days you both hit your goals">🤝 ${f.duo}</span>` : ''}${mine ? '' : `<button class="btn secondary small" data-friend-remove="${esc(f.username)}" aria-label="Remove friend">×</button>`}</div>${weekRow(f.stars7)}</div>`;
}
function friendsView() {
  if (isDemo()) return '<h2>Friends & streaks</h2><section class="card"><p class="muted">Friends and shared streaks need the Google backend. Put your Apps Script URL in config.js to turn this on.</p></section>';
  const p = state.profile, F = ui.friends;
  let h = '<h2>Friends & streaks</h2>';
  if (!p.username) h += '<section class="card"><b>Pick your username</b><p class="muted">Friends find you by it. 3–20 letters, numbers or underscore.</p><form id="username-form" class="inline"><input name="username" maxlength="20" autocapitalize="none" autocomplete="off" placeholder="e.g. ravi_24" required><button class="btn">Save</button></form></section>';
  else {
    h += `<section class="card"><div class="top"><div><b>@${esc(p.username)}</b><div class="muted">Goal ${goal()}★ = ${Math.ceil(goal() * state.tasks.length / 5)} tasks a day</div></div><button class="btn secondary small" id="invite">Invite</button></div></section>`;
    h += `<section class="card"><b>Add a friend</b><form id="friend-form" class="inline"><input name="username" minlength="3" maxlength="20" pattern="[a-zA-Z0-9_@]+" placeholder="their username" value="${esc(ui.addPrefill)}" autocapitalize="none" autocomplete="off" required><button class="btn">Send request</button></form>`
      + `<button class="btn secondary" id="contacts" style="margin-top:8px">📇 Find friends from my contacts</button><p class="muted" style="font-size:12px">Contact matching works in supported browsers (Chrome on Android). Only the contacts you pick are sent.</p>`
      + ui.matches.map((m) => `<div class="friend"><div><b>${esc(m.name)}</b><div class="muted">@${esc(m.username)}</div></div><button class="btn small" data-friend-add="${esc(m.username)}">Add</button></div>`).join('') + '</section>';
  }
  if (!F) return h + '<section class="card"><p class="muted">Loading friends…</p></section>';
  if (F.incoming.length) h += '<section class="card"><b>Requests</b>' + F.incoming.map((x) => `<div class="friend"><div><b>${esc(x.name)}</b><div class="muted">@${esc(x.username)} wants to be friends</div></div><div class="fstat"><button class="btn small" data-friend-accept="${esc(x.username)}">Accept</button><button class="btn secondary small" data-friend-decline="${esc(x.username)}">Decline</button></div></div>`).join('') + '</section>';
  const me = { name: p.name, username: p.username, goal: goal(), streak: myStreak(), stars7: Array.from({ length: 7 }, (_, i) => { const d = addDays(today(), i - 6), s = starsFor(d); return { date: d, stars: s, met: s >= goal() }; }) };
  const rows = [me].concat(F.friends).sort((a, b) => b.streak - a.streak);
  h += `<section class="card"><b>Streak board</b><p class="muted" style="font-size:12px;margin:2px 0 6px">🔥 star streak · 🤝 days you both hit your goals · last 7 days in stars</p>${rows.map((r) => friendRow(r, r === me)).join('')}${rows.length === 1 ? '<p class="muted">No friends yet. Add one above or tap Invite.</p>' : ''}<p class="muted" style="font-size:12px">Friends only see your name, username, goal, streak and star counts, never your task names.</p></section>`;
  if (F.outgoing.length) h += '<section class="card"><b>Sent requests</b>' + F.outgoing.map((x) => `<div class="friend"><div><b>${esc(x.name)}</b><div class="muted">@${esc(x.username)} · waiting</div></div><button class="btn secondary small" data-friend-remove="${esc(x.username)}">Cancel</button></div>`).join('') + '</section>';
  return h;
}
async function loadFriends() {
  if (isDemo() || !state.token) return;
  const r = await api('friends');
  if (r.ok) ui.friends = { friends: r.friends || [], incoming: r.incoming || [], outgoing: r.outgoing || [] };
  else { if (!ui.friends) ui.friends = { friends: [], incoming: [], outgoing: [] }; if (r.code === 'auth') { state.token = ''; persist(); render(); return; } toast(r.error); }
  if (ui.tab === 'friends') render();
}
async function friendAction(action, username, okMsg) {
  const r = await api(action, Object.assign({ username }, action === 'friendRespond' ? { accept: okMsg === 'Friend added' } : {}));
  if (!r.ok) { toast(r.error || 'Something went wrong'); return; }
  toast(r.accepted ? 'You are now friends! 🎉' : okMsg);
  ui.addPrefill = ''; ui.matches = ui.matches.filter((m) => m.username !== username);
  await loadFriends(); render(true);
}

/* settings */
const standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
function installCard() {
  const open = (k) => ui.help === k ? '' : ' hidden';
  const apk = CFG.APK_URL
    ? `<a class="btn secondary" href="${esc(CFG.APK_URL)}" download style="text-decoration:none;text-align:center">⬇ Download Android APK</a><p class="muted" style="font-size:12px;margin:0">Open the downloaded file and allow "Install unknown apps" for your browser when asked.</p>`
    : `<button class="btn secondary" data-help="apk">⬇ Get the Android APK</button><div class="muted${open('apk')}" style="font-size:13px"><ol class="steps"><li>Open <b>pwabuilder.com</b> in Chrome and paste <b>${esc(location.origin + location.pathname.replace(/(daylog\/)?(index\.html)?$/i, ''))}</b></li><li>Tap <b>Package for stores → Android → Generate package</b>.</li><li>Unzip the download and take the <b>.apk</b> file.</li><li>Upload it to your GitHub repo and paste its link as <code>APK_URL</code> in <code>config.js</code>. This button then downloads it for everyone.</li></ol></div>`;
  return '<section class="card"><b>📲 Install app</b><p class="muted">Use Jus Daylog like a normal app on your phone.</p><div class="stack">'
    + (standalone() ? '<p style="margin:0">✅ You are using the installed app.</p>' : '<button class="btn" data-help="chrome">Install app</button>')
    + `<div class="muted${open('chrome')}" style="font-size:13px">${isIos() ? 'iPhone: open this site in <b>Safari</b> → <b>Share</b> → <b>Add to Home Screen</b>.' : 'Chrome menu <b>⋮</b> → <b>Install app</b> (or <b>Add to Home screen</b>). If you do not see it, open this page in Chrome itself, not inside another app.'}</div>`
    + '<button class="btn secondary" data-help="short">➕ Add shortcut to home screen</button>'
    + `<div class="muted${open('short')}" style="font-size:13px">Android: Chrome menu <b>⋮</b> → <b>Add to Home screen</b> → <b>Create shortcut</b>.<br>iPhone: Safari <b>Share</b> → <b>Add to Home Screen</b>.<br>When asked, tap <b>Allow</b> for notifications so reminders can reach you (on iPhone, only from the installed app).</div>`
    + apk + '</div></section>';
}
function diagCard() {
  let lines = []; try { lines = JSON.parse(localStorage.getItem('jd-log') || '[]'); } catch (e) { /* ignore */ }
  return `<section class="card"><b>Diagnostics</b><p class="muted" style="font-size:12px;margin:4px 0">Version ${esc(VERSION)} · ${isDemo() ? 'demo' : state.dirty.length + ' change(s) waiting to sync'}</p>`
    + `<details open><summary class="muted" style="font-size:13px">Recent activity</summary><pre id="log-pre" style="white-space:pre-wrap;font-size:11px;max-height:220px;overflow:auto">${esc(lines.slice(-25).join('\n') || 'Nothing yet')}</pre><button class="btn secondary small" id="copy-log">Copy</button></details></section>`;
}
function settingsView() {
  const p = state.profile, r = p.reminders || { enabled: false, times: [] }, n = state.tasks.length, mode = modeOf(p.theme);
  const notif = 'Notification' in window ? Notification.permission : 'unsupported', devTz = deviceTz();
  return `<h2>Settings</h2>${installCard()}`
    + `<section class="card"><b>Theme</b><div class="swatches" style="margin-top:8px"><button class="swatch" data-theme="light" aria-pressed="${mode === 'light'}">☀️ Light</button><button class="swatch" data-theme="dark" aria-pressed="${mode === 'dark'}">🌙 Matte dark</button></div></section>`
    + `<section class="card"><label class="field">Name<input id="p-name" maxlength="60" value="${esc(p.name)}"></label><label class="field">Email (for reminders)<input id="p-email" type="email" value="${esc(p.email || '')}" placeholder="you@example.com"></label>`
    + (isDemo() ? '' : `<label class="field">Username<input id="p-username" value="${esc(p.username || '')}" maxlength="20" autocapitalize="none"></label>`)
    + `<label class="field">Daily star goal<select id="p-goal">${[1, 2, 3, 4, 5].map((g) => `<option value="${g}" ${goal() === g ? 'selected' : ''}>${g} ★ = ${Math.ceil(g * n / 5)} of ${n} tasks</option>`).join('')}</select></label>`
    + `<label class="field">Tracking starts<input type="date" id="p-start" value="${esc(p.startDate)}" max="${today()}"></label>`
    + `<label class="field">Year starts in<select id="p-month">${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${startMonth() === i + 1 ? 'selected' : ''}>${new Date(2020, i, 1).toLocaleString(undefined, { month: 'long' })}</option>`).join('')}</select></label>`
    + `<label class="day-row"><input id="p-discover" type="checkbox" ${p.discoverable ? 'checked' : ''}> Let people who have my number/email in their contacts find me</label>`
    + `<label class="day-row"><input id="p-rem" type="checkbox" ${r.enabled ? 'checked' : ''}> Remind me about unfinished tasks</label>`
    + `<label class="field">Reminder times (up to 3, 24-hour HH:mm, comma separated)<input id="p-times" value="${esc((r.times || []).join(', '))}" placeholder="08:00, 20:30"></label>`
    + `<p class="muted" style="font-size:12px">Time zone: ${esc(p.tz)}${p.tz !== devTz ? ` · <button class="link" id="use-device-tz">use this device (${esc(devTz)})</button>` : ''}</p>`
    + `<button class="btn" id="save-settings" style="width:100%">Save settings</button></section>`
    + '<div id="push-slot"></div>'
    + `<section class="card"><b>Reminders</b><p class="muted">${isDemo() ? 'Reminders by e-mail need the Google backend. ' : 'Reminders are sent by your Google script even when the app is closed. '}Turn on <b>Phone notifications</b> above (if shown) to get them like any other app. Otherwise the browser can only remind you while the app is open.</p>`
    + `<button class="btn secondary" id="notif" ${notif === 'unsupported' ? 'disabled' : ''}>${notif === 'granted' ? '🔔 Browser notifications on' : notif === 'denied' ? '🔕 Blocked in browser settings' : 'Allow browser notifications'}</button></section>`
    + diagCard()
    + `<section class="card"><b>Account</b><p class="muted">${esc(p.identifier || 'Local demo account')}</p><div class="stack">${isDemo() ? '<button class="btn secondary" id="reset-demo">Reset demo data</button>' + (API ? '<button class="btn" id="leave-demo">Create account / sign in</button>' : '') : '<button class="btn secondary" id="logout">Log out</button>'}</div></section>`;
}

function daylogView() {
  const T = today(), n = state.tasks.length, d = doneOf(T), s = starsOf(d, n);
  return `<section class="card" style="text-align:center"><h2 style="margin:0">Today</h2><div style="font-size:42px;font-weight:800">${d}/${n}</div><div style="font-size:24px">${starsHtml(s)}</div>`
    + `<p>Goal ${goal()}★ · 🔥 ${myStreak()} day streak</p><div class="progress"><i style="width:${d / n * 100}%"></i></div></section>`
    + `<section class="card"><b>Last 7 days</b><div class="day-strip" style="margin-top:8px">${Array.from({ length: 7 }, (_, i) => { const x = addDays(T, i - 6); return `<button class="chip ${x === ui.selected ? 'sel' : ''}" data-select="${x}"><b>${starsFor(x)}★</b>${x.slice(8)}/${x.slice(5, 7)}</button>`; }).join('')}</div></section>`
    + panel(ui.selected) + `<p style="text-align:center"><a class="link" href="${ROOT_URL}">Open the full annual planner →</a>${isDemo() || !state.token ? '' : ' · <button class="link" id="logout">Log out</button>'}</p>`;
}

const urlLooksWrong = () => !!API && !/^https:\/\/script\.google(usercontent)?\.com\/.+\/exec$/.test(API);
function authView() {
  const m = ui.authMode;
  if (m === 'reset') {
    return `<section class="card auth"><h2>Reset password</h2><form id="reset-form">${ui.resetStep === 1
      ? '<p class="muted">We will email a 6-digit code to the email on your account.</p><label class="field">Email or mobile number<input name="ident" required autocapitalize="none"></label>'
      : '<p class="muted">Enter the code from your email and choose a new password.</p><label class="field">6-digit code<input name="code" inputmode="numeric" maxlength="6" required></label><label class="field">New password<input name="password" type="password" minlength="6" required autocomplete="new-password"></label>'}`
      + `<div id="auth-error" class="err" role="alert"></div><button class="btn" style="width:100%">${ui.resetStep === 1 ? 'Send code' : 'Change password'}</button></form><button class="link" id="show-login">Back to sign in</button></section>`;
  }
  const reg = m === 'register', google = !!CFG.GOOGLE_CLIENT_ID;
  return `<section class="card auth">${urlLooksWrong() ? '<p class="err" role="alert">The API_URL in config.js does not look like an Apps Script web app URL. It should start with https://script.google.com/ and end with /exec.</p>' : ''}<h2>Welcome to Jus Daylog</h2><p class="muted lead">Sign in or create an account to sync across devices.</p>`
    + (google ? '<div id="g-btn" class="gbtn"></div><div class="or first"><span>or use email / mobile</span></div>' : '')
    + `<div class="seg"><button class="${reg ? '' : 'on'}" id="show-login">Sign in</button><button class="${reg ? 'on' : ''}" id="show-register">Create account</button></div>`
    + `<form id="auth-form">${reg ? '<label class="field">Your name<input name="name" autocomplete="name" maxlength="60" required></label>' : ''}`
    + `<label class="field">Email or mobile number<input name="ident" required autocomplete="username" autocapitalize="none"></label>`
    + `<label class="field">Password<input name="password" type="password" minlength="6" required autocomplete="${reg ? 'new-password' : 'current-password'}"></label>`
    + `<div id="auth-error" class="err" role="alert"></div><button class="btn" style="width:100%">${reg ? 'Create account' : 'Sign in'}</button></form>${reg ? '' : '<button class="link" id="forgot">Forgot password?</button>'}`
    + '<button class="demo-link" id="start-demo">Just looking? Open the demo account</button></section>';
}

const SETUP_HELP = '<section class="card" style="border-color:var(--amber)"><b>No server connected</b><p class="muted">Your data is saved only on this device. To enable sign-in, sync and friends, paste your Google Apps Script <b>/exec</b> URL into <code>API_URL</code> in <code>config.js</code> on GitHub, then reload this page.</p></section>';
const DEMO_BANNER = '<section class="card" style="border-color:var(--amber)"><b>Demo account</b><p class="muted">Saved only on this device, no sync or friends.</p><button class="btn small" id="leave-demo">Create account / sign in</button></section>';

/* ================= 6. render ================= */
// A redraw (e.g. when the friends list finishes loading) must never wipe what the person is typing.
const fieldKey = (i) => (i.form && i.form.getAttribute('id') || '') + '/' + (i.name || i.id);
function snapshotFields(root) {
  const keep = {}; let focus = '';
  root.querySelectorAll('input[name],input[id]').forEach((i) => {
    if (i.type === 'checkbox' || i.type === 'radio' || i.hasAttribute('data-rename')) return;
    const k = fieldKey(i); keep[k] = i.value; if (i === document.activeElement) focus = k;
  });
  return { keep, focus };
}
function restoreFields(root, snap) {
  root.querySelectorAll('input[name],input[id]').forEach((i) => {
    if (i.type === 'checkbox' || i.type === 'radio' || i.hasAttribute('data-rename')) return;
    const k = fieldKey(i);
    if (k in snap.keep && snap.keep[k] !== i.value) i.value = snap.keep[k];
    if (k === snap.focus) { try { i.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  });
}
function render(freshInputs) {
  const root = $('#root'), tabs = $('#tabs'), y = window.scrollY, snap = freshInputs ? null : snapshotFields(root);
  if (!isDemo() && !state.token) { tabs.classList.add('hidden'); root.innerHTML = authView(); setStatus(); initGoogle(); document.dispatchEvent(new Event('jd:render')); return; }
  tabs.classList.toggle('hidden', IS_DAYLOG);
  if (!IS_DAYLOG) tabs.innerHTML = TABS.map(([id, n]) => id === 'steps' ? `<a href="${ROOT_URL}steps/index.html">${n}</a>` : `<button data-tab="${id}" class="${ui.tab === id ? 'active' : ''}">${n}</button>`).join('');
  const views = { wheel: wheelView, month: monthView, tasks: tasksView, friends: friendsView, settings: settingsView, daylog: daylogView };
  root.innerHTML = (views[ui.tab] || wheelView)() + (isDemo() && !IS_DAYLOG && ui.tab === 'wheel' ? (API ? DEMO_BANNER : SETUP_HELP) : '');
  if (snap) restoreFields(root, snap);
  setStatus(); window.scrollTo(0, y);
  document.dispatchEvent(new Event('jd:render'));       // add-ons (push.js) draw their own cards on this signal
}
function go(tab) { ui.tab = tab; render(true); window.scrollTo(0, 0); if (tab === 'friends') loadFriends(); }
function select(d, scroll) {
  ui.selected = d; ui.picked = true; render();
  if (scroll) { const el = $('#day-panel'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
}
function goHome() {                                       // ⌂: today, this year, wheel zoom reset, top of the page
  ui.selected = today(); ui.picked = false; ui.yearOffset = 0; W.reset(); render(); window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------- celebration ---------- */
function celebrate(stars) {
  document.querySelectorAll('.celebrate').forEach((x) => x.remove());
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { toast('★ Goal reached!'); return; }
  const cols = ['#f59e0b', '#22c55e', '#38bdf8', '#f472b6', '#a78bfa'];
  let conf = '';
  for (let i = 0; i < 28; i++) conf += `<i style="left:${Math.random() * 100}%;background:${cols[i % 5]};animation-delay:${(Math.random() * 0.5).toFixed(2)}s"></i>`;
  const el = document.createElement('div');
  el.className = 'celebrate'; el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<div class="confetti">${conf}</div><div class="cbox"><div class="big">${'★'.repeat(stars)}</div><h2>${stars === 5 ? 'Perfect day!' : 'Goal achieved!'}</h2><p>${myStreak()}-day star streak 🔥</p></div>`;
  document.body.append(el); setTimeout(() => el.remove(), 2400);
}

/* ---------- reminders while the app is open (phone push, if set up, covers the closed app) ---------- */
async function notify(title, body) {
  try { const reg = await navigator.serviceWorker.ready; await reg.showNotification(title, { body, icon: ROOT_URL + 'icons/icon-192.png', tag: 'jd-reminder' }); }
  catch (e) { try { new Notification(title, { body }); } catch (x) { /* unsupported */ } }
}
function checkReminders() {
  const r = state.profile.reminders;
  if (!r || !r.enabled || !('Notification' in window) || Notification.permission !== 'granted') return;
  const now = new Date(), hm = new Intl.DateTimeFormat('en-GB', { timeZone: state.profile.tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
  if (!(r.times || []).includes(hm)) return;
  const key = today() + '|' + hm;
  try { if (localStorage.getItem('jd-lastnotif') === key) return; } catch (e) { /* ignore */ }
  const pending = state.tasks.filter((t) => !(state.logs[today()] || []).includes(t.id));
  if (!pending.length) return;
  try { localStorage.setItem('jd-lastnotif', key); } catch (e) { /* ignore */ }
  notify(`${pending.length} task${pending.length > 1 ? 's' : ''} left today`, pending.slice(0, 4).map((t) => t.name).join(', ') + (pending.length > 4 ? '…' : ''));
}
let lastToday = today();
function rolloverIfNewDay() {
  const t = today(); if (t === lastToday) return;
  if (ui.selected === lastToday) ui.selected = t;
  lastToday = t; render();
}
setInterval(() => { rolloverIfNewDay(); checkReminders(); }, 20000);

/* ================= 7. actions ================= */
async function saveSettings() {
  const times = $('#p-times').value.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 3);
  if (times.some((x) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(x))) { toast('Use HH:mm for reminder times, e.g. 08:00, 20:30'); return; }
  const email = $('#p-email').value.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('Enter a valid email address'); return; }
  const un = isDemo() ? '' : $('#p-username').value.trim().toLowerCase().replace(/^@/, '');
  if (un && !/^[a-z0-9_]{3,20}$/.test(un)) { toast('Username: 3–20 letters, numbers or underscore'); return; }
  const before = JSON.stringify(state.profile);
  Object.assign(state.profile, { name: $('#p-name').value.trim() || state.profile.name, email, goalStars: Number($('#p-goal').value) || 3,
    startDate: $('#p-start').value || state.profile.startDate, cycleStartMonth: Number($('#p-month').value) || 7,
    discoverable: $('#p-discover').checked, reminders: { enabled: $('#p-rem').checked, times } });
  if (!isDemo() && un !== (state.profile.username || '')) {            // username must be unique: ask the server now
    const r = await api('saveSettings', { settings: Object.assign(settingsPayload(), { username: un }) });
    if (!r.ok) { state.profile = JSON.parse(before); toast(r.error || 'Could not save'); render(); return; }
    state.profile.username = un;
  } else queue('settings');
  ui.yearOffset = 0; ui.selected = today(); ui.picked = false; persist(); toast('Settings saved'); render();
}

function applyTick(d, id, on) {
  const set = new Set(state.logs[d] || []);
  if (on) set.add(id); else set.delete(id);
  state.logs[d] = state.tasks.map((x) => x.id).filter((x) => set.has(x));
  const op = state.ops[d] = state.ops[d] || { add: [], del: [] };      // what I changed, so a save can be merged with the server's copy
  const drop = (a, x) => a.filter((y) => y !== x);
  if (on) { op.add = op.add.includes(id) ? op.add : op.add.concat(id); op.del = drop(op.del, id); } else { op.del = op.del.includes(id) ? op.del : op.del.concat(id); op.add = drop(op.add, id); }
  log((on ? 'tick ' : 'untick ') + id + ' on ' + d);
}
function setExtra(d, id, patch) {                                   // amount / note typed on a task; no re-draw so typing is never interrupted
  if (!editable(d)) return;
  const e = Object.assign({}, extraOf(d, id), patch), t = state.tasks.find((x) => x.id === id);
  state.extra[d] = Object.assign({}, state.extra[d], { [id]: e });
  state.extra[d] = cleanExtra(state.extra[d]); if (!Object.keys(state.extra[d]).length) delete state.extra[d];
  if ('v' in patch && t && t.target > 0) {                           // an amount at or above the target completes the task; below it, the task is partial
    const on = e.v !== undefined && e.v >= t.target, was = (state.logs[d] || []).includes(id);
    if (on !== was) { applyTick(d, id, on); const box = document.querySelector(`[data-task="${id}"][data-day="${d}"]`); if (box) box.checked = on; }
  }
  log('note/amount ' + id + ' on ' + d); queue('day:' + d);
}
function toggleTask(box) {
  const id = box.dataset.task, d = box.dataset.day || ui.selected;
  if (!editable(d)) { box.checked = !box.checked; toast('This day is read-only'); return; }
  const before = starsFor(d);
  applyTick(d, id, box.checked);
  queue('day:' + d);
  const after = starsFor(d);
  render();
  if (box.checked && after > before && ((before < goal() && after >= goal()) || after === 5)) celebrate(after);
}

document.addEventListener('click', async (e) => {
  const nt = e.target.closest('[data-note-toggle]');
  if (nt) { e.preventDefault(); ui.note = ui.note === nt.dataset.noteToggle ? '' : nt.dataset.noteToggle; render(); return; }
  const pick = e.target.closest('[data-pick]');
  if (pick) { if (Date.now() - W.zoom.moved < 350) return; select(pick.dataset.pick, true); return; }
  askNotificationOnce();
  const b = e.target.closest('button'); if (!b) return;
  const ds = b.dataset;
  if (ds.tab) { go(ds.tab); return; }
  if (ds.home) { goHome(); return; }
  if (ds.zoom !== undefined) { const w = $('#zoomwrap'); if (w) { const n = Number(ds.zoom); if (n === 0) W.reset(); else W.zoomAt(W.zoom.k * (n > 0 ? 1.5 : 1 / 1.5), w.clientWidth / 2, w.clientHeight / 2); } return; }
  if (ds.year) { ui.yearOffset += Number(ds.year); render(); return; }
  if (ds.shift) { ui.selected = addDays(ui.selected, Number(ds.shift)); render(); return; }
  if (ds.select) { ui.selected = ds.select; ui.picked = true; render(); return; }
  if (ds.month) {
    const d = parseISO(ui.selected); d.setDate(1); d.setMonth(d.getMonth() + Number(ds.month));
    const first = isoOf(d), T = today();
    ui.selected = T.slice(0, 7) === first.slice(0, 7) ? T : first; ui.picked = false; render(); return;
  }
  if (ds.theme) { applyTheme(ds.theme, true); render(); return; }
  if (ds.help) { ui.help = ui.help === ds.help ? '' : ds.help; if (ds.help === 'chrome' && ui.deferredInstall) { ui.deferredInstall.prompt(); ui.deferredInstall = null; ui.help = ''; } render(); return; }
  if (ds.friendAdd) { friendAction('friendRequest', ds.friendAdd, 'Request sent'); return; }
  if (ds.friendAccept) { friendAction('friendRespond', ds.friendAccept, 'Friend added'); return; }
  if (ds.friendDecline) { friendAction('friendRespond', ds.friendDecline, 'Declined'); return; }
  if (ds.friendRemove) { if (confirm('Remove this friend / cancel the request?')) friendAction('friendRemove', ds.friendRemove, 'Removed'); return; }
  switch (b.id) {
    case 'show-login': ui.authMode = 'login'; render(true); break;
    case 'show-register': ui.authMode = 'register'; render(true); break;
    case 'start-demo': state = freshState(); state.token = 'demo'; edited = {}; persist(); applyTheme('auto', false); ui.tab = IS_DAYLOG ? 'daylog' : 'wheel'; ui.selected = today(); render(true); break;
    case 'leave-demo': state = freshState(); edited = {}; persist(); ui.authMode = 'register'; applyTheme('auto', false); render(true); break;
    case 'forgot': ui.authMode = 'reset'; ui.resetStep = 1; render(true); break;
    case 'save-settings': saveSettings(); break;
    case 'copy-log': { let t = ''; try { t = 'Jus Daylog ' + VERSION + '\n' + JSON.parse(localStorage.getItem('jd-log') || '[]').join('\n'); } catch (x) { /* ignore */ } try { await navigator.clipboard.writeText(t); toast('Copied'); } catch (x) { toast('Could not copy'); } break; }
    case 'use-device-tz': state.profile.tz = deviceTz(); tCache.at = 0; queue('settings'); render(); break;
    case 'logout': { ui.authMode = 'login'; try { await sync(); await api('logout'); } catch (x) { /* ignore */ } state = freshState(); edited = {}; ui.friends = null; ui.matches = []; ui.tab = IS_DAYLOG ? 'daylog' : 'wheel'; persist(); applyTheme('auto', false); render(true); break; }
    case 'reset-demo': if (confirm('Delete all demo data on this device?')) { state = freshState(); state.token = 'demo'; edited = {}; persist(); applyTheme('auto', false); ui.selected = today(); render(); } break;
    case 'notif': if ('Notification' in window) { const p = await Notification.requestPermission(); toast(p === 'granted' ? 'Notifications enabled' : 'Notifications not allowed'); render(); } break;
    case 'invite': {
      const url = location.origin + location.pathname.replace(/daylog\/?(index\.html)?$/i, '').replace(/index\.html$/, '') + '?add=' + encodeURIComponent(state.profile.username || '');
      const text = 'Join me on Jus Daylog and let us keep a star streak together!';
      if (navigator.share) { try { await navigator.share({ title: 'Jus Daylog', text, url }); } catch (x) { /* cancelled */ } }
      else { try { await navigator.clipboard.writeText(`${text} ${url}`); toast('Invite link copied'); } catch (x) { toast(url); } }
      break;
    }
    case 'contacts': {
      if (!(navigator.contacts && navigator.contacts.select)) { toast('Contact picker is not supported here. Add by username or share an invite.'); break; }
      try {
        const picked = await navigator.contacts.select(['email', 'tel'], { multiple: true });
        const list = picked.flatMap((c) => [...(c.email || []), ...(c.tel || [])]);
        if (!list.length) { toast('No contacts selected'); break; }
        const r = await api('matchContacts', { list: list.slice(0, 100) });
        if (!r.ok) { toast(r.error || 'Could not match contacts'); break; }
        ui.matches = r.matches || []; toast(ui.matches.length ? `${ui.matches.length} found` : 'None of them are here yet. Send an invite!'); render();
      } catch (x) { if (x && x.name !== 'AbortError') toast('Could not read contacts'); }
      break;
    }
  }
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.matches('[data-task]')) toggleTask(t);
  else if (t.matches('[data-amount]')) setExtra(t.dataset.day, t.dataset.amount, { v: t.value === '' ? undefined : Math.max(0, Number(t.value)) });
  else if (t.matches('[data-note]')) setExtra(t.dataset.day, t.dataset.note, { n: t.value.trim().slice(0, 200) });
  else if (t.matches('[data-target]')) { const task = state.tasks.find((x) => x.id === t.dataset.target); if (task) { const v = Number(t.value); if (v > 0) task.target = v; else { delete task.target; delete task.unit; t.value = ''; } persist(); queue('tasks'); } }
  else if (t.matches('[data-unit]')) { const task = state.tasks.find((x) => x.id === t.dataset.unit); if (task) { if (task.target > 0) task.unit = t.value.trim().slice(0, 12); persist(); queue('tasks'); } }
  else if (t.matches('[data-rename]')) {                           // empty name: put the default back
    const task = state.tasks.find((x) => x.id === t.dataset.rename), i = state.tasks.indexOf(task);
    if (!t.value.trim()) { t.value = DEFAULT_NAMES[i] || 'Task ' + (i + 1); task.name = t.value; persist(); queue('tasks'); }
  }
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (!t.matches('[data-rename]')) return;
  const c = document.querySelector(`[data-counter="${t.dataset.rename}"]`);
  if (c) { c.textContent = `${t.value.length}/${TASK_MAX}`; c.classList.toggle('max', t.value.length >= TASK_MAX); }
  if (t.value.trim()) {
    const task = state.tasks.find((x) => x.id === t.dataset.rename);
    if (task) { task.name = t.value.trim().slice(0, TASK_MAX); persist(); queue('tasks'); }
  }
});

window.addEventListener('storage', (e) => {                    // another tab/window of the app saved: show its data instead of overwriting it later
  if (e.key !== KEY || !e.newValue) return;
  state = loadState(); tCache.at = 0; applyTheme(state.profile.theme, false); render();
});
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ui.deferredInstall = e; });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { rolloverIfNewDay(); refreshFromServer(); checkReminders(); } });

// Browsers only show the notification prompt after a tap: ask once, after sign-in, when reminders are on.
function askNotificationOnce() {
  if (!('Notification' in window) || Notification.permission !== 'default' || isDemo() || !state.token || !(state.profile.reminders || {}).enabled) return;
  try { if (localStorage.getItem('jd-asked-notif')) return; localStorage.setItem('jd-asked-notif', '1'); } catch (x) { return; }
  Notification.requestPermission().then(() => render()).catch(() => {});
}

/* ================= 8. sign-in ================= */
function setBusy(form, on) { const b = form.querySelector('button:not([type=button])'); if (b) b.disabled = on; }
function finishLogin(r) {
  state = freshState(); edited = {}; state.token = r.token; applyServerState(r.state, rev); applyTheme(state.profile.theme, false);
  firstRunDefaults();
  ui.selected = today(); ui.picked = false; ui.friends = null; ui.yearOffset = 0; ui.tab = IS_DAYLOG ? 'daylog' : 'wheel'; persist();
  if (ui.pendingInvite) { ui.addPrefill = ui.pendingInvite; ui.pendingInvite = ''; ui.tab = IS_DAYLOG ? 'daylog' : 'friends'; }
  render(true); if (ui.tab === 'friends') loadFriends();
}
// A brand-new account starts with reminders and "find me" ON (switchable in Settings). Existing accounts are never changed.
function firstRunDefaults() {
  const p = state.profile, r = p.reminders || {}, key = 'jd-defaults-' + p.identifier;
  try { if (!p.identifier || localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch (e) { return; }
  const brandNew = p.startDate === today() && !Object.keys(state.logs).length && !r.enabled && !(r.times || []).length;
  if (!brandNew) return;
  p.reminders = { enabled: true, times: ['20:00'] }; p.discoverable = true; queue('settings');
}
let gisLoading = null, oneTapShown = false;
function initGoogle() {
  const box = $('#g-btn'); if (!box || !CFG.GOOGLE_CLIENT_ID) return;
  const draw = () => {
    try {
      google.accounts.id.initialize({ client_id: CFG.GOOGLE_CLIENT_ID, callback: onGoogle, use_fedcm_for_prompt: true });
      google.accounts.id.renderButton(box, { theme: 'outline', size: 'large', text: 'continue_with', shape: 'pill', width: Math.min(360, box.clientWidth || 300) });
      if (!oneTapShown) { oneTapShown = true; setTimeout(() => { try { if ($('#g-btn')) google.accounts.id.prompt(); } catch (e) { /* ignore */ } }, 700); }   // lets people pick their Google account without typing
    } catch (x) { box.innerHTML = '<p class="muted" style="font-size:12px">Google sign-in is unavailable right now.</p>'; }
  };
  if (window.google && google.accounts) return draw();
  if (!gisLoading) gisLoading = new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  gisLoading.then(draw).catch(() => { gisLoading = null; box.innerHTML = '<p class="muted" style="font-size:12px">Google sign-in needs an internet connection.</p>'; });
}
async function onGoogle(resp) {
  const err = $('#auth-error');
  const r = await api('google', { credential: resp.credential });
  if (!r.ok) { if (err) err.textContent = r.error || 'Google sign-in failed'; else toast(r.error || 'Google sign-in failed'); return; }
  finishLogin(r);
}
document.addEventListener('submit', async (e) => {
  const form = e.target, fid = form.getAttribute('id');   // (form.id can be shadowed by an input named "id")
  if (!['auth-form', 'reset-form', 'friend-form', 'username-form'].includes(fid)) return;
  e.preventDefault();
  const fd = new FormData(form), err = $('#auth-error');
  if (fid === 'auth-form') {
    setBusy(form, true); if (err) err.textContent = '';
    const reg = ui.authMode === 'register';
    const r = await api(reg ? 'register' : 'login', { identifier: fd.get('ident'), password: fd.get('password'), name: fd.get('name') || '' });
    if (!r.ok) { if (err) err.textContent = r.error || 'Unable to continue'; setBusy(form, false); return; }
    finishLogin(r);
  } else if (fid === 'reset-form') {
    setBusy(form, true); if (err) err.textContent = '';
    if (ui.resetStep === 1) {
      ui.resetId = String(fd.get('ident') || ''); const r = await api('requestReset', { identifier: ui.resetId });
      if (!r.ok) { err.textContent = r.error || 'Could not send the code'; setBusy(form, false); return; }
      ui.resetStep = 2; render(true); const e2 = $('#auth-error'); if (e2) e2.textContent = 'If the account has an email, a code was sent.';
    } else {
      const r = await api('resetPassword', { identifier: ui.resetId, code: String(fd.get('code') || '').trim(), password: fd.get('password') });
      if (!r.ok) { err.textContent = r.error || 'Could not change the password'; setBusy(form, false); return; }
      ui.authMode = 'login'; render(true); toast('Password changed. Please sign in.');
    }
  } else if (fid === 'friend-form') {
    friendAction('friendRequest', String(fd.get('username') || '').toLowerCase().replace(/^@/, ''), 'Request sent');
  } else if (fid === 'username-form') {
    const un = String(fd.get('username') || '').trim().toLowerCase().replace(/^@/, '');
    if (!/^[a-z0-9_]{3,20}$/.test(un)) { toast('Username: 3–20 letters, numbers or underscore'); return; }
    const r = await api('saveSettings', { settings: Object.assign(settingsPayload(), { username: un }) });
    if (!r.ok) { toast(r.error || 'Could not save username'); return; }
    state.profile.username = un; persist(); toast('Username saved'); render(true);
  }
});

/* ================= 9. boot ================= */
function boot() {
  const q = new URLSearchParams(location.search), hash = location.hash.replace('#', '');
  ui.pendingInvite = String(q.get('add') || '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20);
  // ?tab=friends (shortcut) · #friends · web+jusdaylog:friends (protocol link)
  const open = decodeURIComponent(q.get('open') || '').replace(/^web\+jusdaylog:\/*/i, '').toLowerCase();
  const want = q.get('tab') || open || hash;
  if (!IS_DAYLOG && TABS.some((t) => t[0] === want && t[0] !== 'steps')) ui.tab = want;
  if (!IS_DAYLOG && open === 'steps') { location.replace(ROOT_URL + 'steps/index.html'); return; }
  if (q.has('add') || q.has('tab') || q.has('open')) { try { history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ } }
  applyTheme(state.profile.theme, false);
  if (!API) { state.token = 'demo'; persist(); }
  else if (state.token && state.token !== 'demo' && ui.pendingInvite) { ui.addPrefill = ui.pendingInvite; ui.pendingInvite = ''; if (!IS_DAYLOG) ui.tab = 'friends'; }
  ui.selected = today();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js').catch(() => {});
  render();
  if (ui.tab === 'friends') loadFriends();
  if (state.token && !isDemo()) { refreshFromServer(); sync(); }
}
boot();
window.JusDaylog = { get state() { return state; }, render, streak: myStreak };
})();
