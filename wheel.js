/* Jus Daylog: the 365-day wheel (drawing + zoom). Pure view code: it receives data, never touches app state. */
(() => {
'use strict';
const L = window.JusLogic;
const { daysInMonth, starsOf } = L;
const $ = (s) => document.querySelector(s);
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const R_OUT = 270, R_IN = 72, ARC = 330, GAP = 0.5, C = 300, LABEL_ANG = -105;
const f2 = (n) => n.toFixed(2);
const polar = (r, deg) => { const a = deg * Math.PI / 180; return [C + r * Math.cos(a), C + r * Math.sin(a)]; };
const arcPath = (r, a1, a2) => { const [x1, y1] = polar(r, a1), [x2, y2] = polar(r, a2); return `M${f2(x1)} ${f2(y1)}A${f2(r)} ${f2(r)} 0 0 1 ${f2(x2)} ${f2(y2)}`; };
const sectorPath = (rO, rI, a1, a2) => {
  const p1 = polar(rO, a1), p2 = polar(rO, a2), p3 = polar(rI, a2), p4 = polar(rI, a1);
  return `M${f2(p1[0])} ${f2(p1[1])}A${rO} ${rO} 0 0 1 ${f2(p2[0])} ${f2(p2[1])}L${f2(p3[0])} ${f2(p3[1])}A${rI} ${rI} 0 0 0 ${f2(p4[0])} ${f2(p4[1])}Z`;
};

/** g = done, r = missed, p = today still pending, f = future, z = before the tracking start */
function lineClass(logs, d, id, T, start) {
  if (d > T) return 'f';
  if ((logs[d] || []).includes(id)) return 'g';
  if (d < start) return 'z';
  return d === T ? 'p' : 'r';
}

/** o = { logs, tasks, today, start, cycleYear, startMonth, selected, label } */
function svg(o) {
  const { logs, tasks, today: T, start, selected: sel } = o, ids = tasks.map((t) => t.id), n = ids.length;
  const ringW = (R_OUT - R_IN) / 12, pad = 1, lw = (ringW - 2 * pad) / n, dw = ARC / 31;
  let h = `<svg class="wheel" viewBox="-6 -6 612 612" role="img" aria-label="Habit wheel ${esc(o.label)}">`;
  const where = {};
  for (let i = 0; i < 12; i++) {
    const { y, m } = L.ringMonth(o.cycleYear, o.startMonth, i), days = daysInMonth(y, m), rOut = R_OUT - i * ringW;
    const [lx, ly] = polar(rOut - ringW / 2, LABEL_ANG);
    h += `<text class="mlabel" x="${f2(lx)}" y="${f2(ly)}" transform="rotate(${LABEL_ANG + 90} ${f2(lx)} ${f2(ly)})">${MON[m - 1]}</text>`;
    for (let d = 1; d <= days; d++) {
      const ds = `${y}-${L.p2(m)}-${L.p2(d)}`, a1 = -90 + (d - 1) * dw + GAP / 2, a2 = -90 + d * dw - GAP / 2;
      where[ds] = { rOut, a1: a1 - GAP / 2, a2: a2 + GAP / 2 };
      h += `<g class="cell${ds === sel && sel !== T ? ' sel' : ''}" data-pick="${ds}" stroke-width="${(lw * 0.88).toFixed(2)}"><path class="hit" d="${arcPath(rOut - ringW / 2, a1, a2)}" stroke-width="${f2(ringW)}"/>`;
      for (let k = 0; k < n; k++) h += `<path class="${lineClass(logs, ds, ids[k], T, start)}" d="${arcPath(rOut - pad - lw * (k + 0.5), a1, a2)}"/>`;
      h += '</g>';
    }
  }
  for (let d = 1; d <= 31; d++) { const [x, y] = polar(R_OUT + 11, -90 + (d - 0.5) * dw); h += `<text class="dlabel" x="${f2(x)}" y="${f2(y)}">${d}</text>`; }
  const ring = (ds, cls) => { const w = where[ds]; return w ? `<path class="${cls}" d="${sectorPath(w.rOut, w.rOut - ringW, w.a1, w.a2)}"/>` : ''; };
  h += ring(T, 'outline-today');
  if (sel !== T) h += ring(sel, 'outline-sel');
  // the centre shows the score of the day you are looking at (today unless you tapped another day)
  const cnt = (logs[sel] || []).length, st = starsOf(cnt, 10);    // stars are always out of 10 tasks; extra tasks are bonus
  h += `<circle class="hub" cx="${C}" cy="${C}" r="${R_IN - 6}"/>`
    + (sel !== T ? `<text class="hubdate" x="${C}" y="${C - 28}">${new Date(sel + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</text>` : '')
    + `<text class="hubnum" x="${C}" y="${C - 2}">${cnt}/${n}</text><text class="hubstars" x="${C}" y="${C + 20}">${'★'.repeat(st)}${'☆'.repeat(5 - st)}</text></svg>`;
  return h;
}

/* ---------- wheel zoom (only the wheel zooms, never the page) ---------- */
const zoom = { k: 1, x: 0, y: 0, moved: 0 };
const zoomStyle = () => `transform:translate(${zoom.x.toFixed(1)}px,${zoom.y.toFixed(1)}px) scale(${zoom.k.toFixed(3)})`;
function zoomApply() {
  const w = $('#zoomwrap'), l = $('#zoomlayer'); if (!w || !l) return;
  zoom.k = Math.min(6, Math.max(1, zoom.k));
  const W = w.clientWidth, H = w.clientHeight;
  zoom.x = Math.min(0, Math.max(W * (1 - zoom.k), zoom.x)); zoom.y = Math.min(0, Math.max(H * (1 - zoom.k), zoom.y));
  if (zoom.k === 1) { zoom.x = 0; zoom.y = 0; }
  l.style.transform = `translate(${zoom.x}px,${zoom.y}px) scale(${zoom.k})`;
  w.classList.toggle('zoomed', zoom.k > 1);
}
function zoomAt(k2, cx, cy) {                       // keep the point (cx,cy) of the wrapper fixed while scaling
  const k = zoom.k; k2 = Math.min(6, Math.max(1, k2));
  zoom.x = cx - (cx - zoom.x) * (k2 / k); zoom.y = cy - (cy - zoom.y) * (k2 / k); zoom.k = k2; zoomApply();
}
(() => {
  let g = null;                                      // current gesture
  const pos = (t, w) => { const r = w.getBoundingClientRect(); return [t.clientX - r.left, t.clientY - r.top]; };
  const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  document.addEventListener('touchstart', (e) => {
    const w = e.target.closest && e.target.closest('#zoomwrap'); if (!w || e.target.closest('.zoomctl')) return;
    if (e.touches.length === 2) { const [a, b] = e.touches, [x1, y1] = pos(a, w), [x2, y2] = pos(b, w); g = { mode: 'pinch', d: dist(a, b), k: zoom.k, cx: (x1 + x2) / 2, cy: (y1 + y2) / 2, x: zoom.x, y: zoom.y }; }
    else if (e.touches.length === 1) { const [x, y] = pos(e.touches[0], w); g = { mode: 'pan', sx: x, sy: y, x: zoom.x, y: zoom.y, drag: false }; }
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    const w = $('#zoomwrap'); if (!g || !w) return;
    if (g.mode === 'pinch' && e.touches.length === 2) {
      e.preventDefault(); zoom.moved = Date.now();
      const k2 = Math.min(6, Math.max(1, g.k * dist(e.touches[0], e.touches[1]) / g.d));
      zoom.k = g.k; zoom.x = g.x; zoom.y = g.y; zoomAt(k2, g.cx, g.cy);
    } else if (g.mode === 'pan' && e.touches.length === 1 && zoom.k > 1) {
      const [x, y] = pos(e.touches[0], w);
      if (Math.abs(x - g.sx) + Math.abs(y - g.sy) > 6) g.drag = true;
      if (g.drag) { e.preventDefault(); zoom.moved = Date.now(); zoom.x = g.x + x - g.sx; zoom.y = g.y + y - g.sy; zoomApply(); }
    }
  }, { passive: false });
  document.addEventListener('touchend', (e) => { if (e.touches.length === 0) g = null; else if (e.touches.length === 1) g = null; }, { passive: true });
  // mouse: drag to pan, ctrl/⌘ + wheel (or trackpad pinch) to zoom, double-click to zoom in/out
  let md = null;
  document.addEventListener('mousedown', (e) => { const w = e.target.closest && e.target.closest('#zoomwrap'); if (w && zoom.k > 1 && !e.target.closest('.zoomctl')) md = { sx: e.clientX, sy: e.clientY, x: zoom.x, y: zoom.y }; });
  document.addEventListener('mousemove', (e) => { if (!md) return; const dx = e.clientX - md.sx, dy = e.clientY - md.sy; if (Math.abs(dx) + Math.abs(dy) > 5) { zoom.moved = Date.now(); zoom.x = md.x + dx; zoom.y = md.y + dy; zoomApply(); } });
  document.addEventListener('mouseup', () => { md = null; });
  document.addEventListener('wheel', (e) => {
    const w = e.target.closest && e.target.closest('#zoomwrap'); if (!w || !(e.ctrlKey || e.metaKey)) return;
    e.preventDefault(); const [x, y] = pos(e, w); zoomAt(zoom.k * Math.exp(-e.deltaY * 0.01), x, y);
  }, { passive: false });
  document.addEventListener('dblclick', (e) => { const w = e.target.closest && e.target.closest('#zoomwrap'); if (!w || e.target.closest('.zoomctl')) return; const [x, y] = pos(e, w); zoomAt(zoom.k > 1.2 ? 1 : 2.5, x, y); });
  document.addEventListener('gesturestart', (e) => e.preventDefault());   // iOS Safari: no page-level pinch zoom
  window.addEventListener('resize', zoomApply);
})();


function reset() { zoom.k = 1; zoomApply(); }
window.JusWheel = { svg, lineClass, zoomStyle, zoomAt, zoomApply, reset, zoom };
})();
