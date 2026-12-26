// Full-screen map. North up, pan and zoom, click to set a waypoint. Draws only when something changed.
import { drawBase } from './basemap.js';
import { h, icon, drawIcon, shortStreet } from './dom.js';
import { blipCol, arrowPath } from './minimap.js';
import { fmtDist } from './nav.js';
import { settings } from './settings.js';
import { toLocal } from '../../../core/geo.js';
const LIM = { x0: -9000, x1: 9000, z0: -9400, z1: 9400 };
/** Free roam: the whole earth. Call after every setOrigin; far from here shapes look stretched, positions stay right. */
export function openLimits() { const a = toLocal(-180, 84), c = toLocal(180, -84); LIM.x0 = a[0]; LIM.x1 = c[0]; LIM.z0 = -a[1]; LIM.z1 = -c[1]; LIM.k = 4e-5; }
export class PauseMap {
  constructor(root, api) { // api: {state(), blips(), nav, close(), sound()}
    this.api = api; this.open = false; this.k = 0.12; this.x = 0; this.z = 0; this.off = new Set(); this.ptr = new Map(); this.ms = 0;
    this.cv = h('canvas', { class: 'fullmap', tabindex: 0, 'aria-label': 'City map. Drag to move, scroll to zoom, click to set a waypoint.' }); this.g = this.cv.getContext('2d');
    this.legend = h('div', { class: 'legend' }); this.info = h('p', { class: 'mapinfo', role: 'status' });
    this.el = h('section', { class: 'mapscreen', hidden: true, 'aria-label': 'Map' }, this.cv,
      h('div', { class: 'mapside' }, h('h2', {}, 'Map'), api.finder?.el, this.info, h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => this.home() }, 'Find me'), this.clr = h('button', { class: 'btn', onclick: () => { api.nav.setWaypoint(null); this.dirty = true; } }, 'Clear waypoint'), api.travel && (this.trv = h('button', { class: 'btn main', disabled: true, onclick: () => api.travel() }, 'Go there now')), api.toMap && h('button', { class: 'btn', onclick: () => api.toMap() }, 'Back to Atlas Maps')), api.finder?.list, this.legend),
      api.credit && (this.cr = h('p', { class: 'mapcredit' }, api.credit())),
      h('div', { class: 'mapzoom' }, h('button', { class: 'btn sq', 'aria-label': 'Zoom in', onclick: () => this.zoom(1.6) }, '+'), h('button', { class: 'btn sq', 'aria-label': 'Zoom out', onclick: () => this.zoom(1 / 1.6) }, '−')),
      h('button', { class: 'btn sq mapclose', 'aria-label': 'Close map', onclick: () => api.close() }, icon('close')));
    root.append(this.el); const c = this.cv;
    c.addEventListener('pointerdown', e => { c.setPointerCapture(e.pointerId); this.ptr.set(e.pointerId, { x: e.clientX, y: e.clientY }); this.tap = this.ptr.size === 1 ? { x: e.clientX, y: e.clientY } : null; this.vel = [0, 0]; });
    c.addEventListener('pointermove', e => {
      const p = this.ptr.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (this.ptr.size === 1) { this.x -= dx / this.k; this.z -= dy / this.k; this.vel = [dx, dy]; }
      else { const o = [...this.ptr.entries()].find(q => q[0] !== e.pointerId)[1], a = Math.hypot(p.x - o.x, p.y - o.y), b = Math.hypot(e.clientX - o.x, e.clientY - o.y); if (a > 10) this.zoom(b / a, (e.clientX + o.x) / 2, (e.clientY + o.y) / 2); this.x -= dx / 2 / this.k; this.z -= dy / 2 / this.k; }
      p.x = e.clientX; p.y = e.clientY; if (this.tap && Math.hypot(e.clientX - this.tap.x, e.clientY - this.tap.y) > 7) this.tap = null; this.clamp(); this.dirty = true;
    });
    const up = e => { if (this.ptr.delete(e.pointerId) && this.tap && e.type === 'pointerup') { this.setAt(e.offsetX, e.offsetY); this.tap = null; } };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', e => { e.preventDefault(); this.zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.004), e.clientX, e.clientY); }, { passive: false });
    this.el.addEventListener('keydown', e => { const s = 90 / this.k, m = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.code]; if (m && e.target === c) { this.x += m[0]; this.z += m[1]; this.clamp(); this.dirty = true; e.preventDefault(); } if (e.key === '+' || e.key === '=') this.zoom(1.4); if (e.key === '-') this.zoom(1 / 1.4); if (e.code === 'Enter' && e.target === c) this.setAt(this.w / 2, this.hh / 2); });
  }
  clamp() { this.x = Math.max(LIM.x0, Math.min(LIM.x1, this.x)); this.z = Math.max(LIM.z0, Math.min(LIM.z1, this.z)); }
  zoom(f, cx, cy) { const r = this.cv.getBoundingClientRect(), px = (cx ?? r.left + r.width / 2) - r.left - r.width / 2, py = (cy ?? r.top + r.height / 2) - r.top - r.height / 2, k0 = this.k; this.k = Math.max(LIM.k || 0.028, Math.min(2.6, this.k * f)); this.x += px / k0 - px / this.k; this.z += py / k0 - py / this.k; this.clamp(); this.dirty = true; }
  home() { const s = this.api.state(); this.x = s.x; this.z = s.z; this.k = Math.max(this.k, 0.22); this.dirty = true; }
  at(sx, sy) { return { x: this.x + (sx - this.w / 2) / this.k, z: this.z + (sy - this.hh / 2) / this.k }; }
  setAt(sx, sy) { const p = this.at(sx, sy), near = (b, r) => Math.hypot((b.x - p.x) * this.k, (b.z - p.z) * this.k) < r, hit = this.api.blips().find(b => !b.dot && !this.off.has(b.group) && near(b, 16)), n = this.api.nav; if (n.way && near(n.way, 14)) n.setWaypoint(null); else n.setWaypoint(hit ? { x: hit.x, z: hit.z } : p); this.api.sound?.('ok'); this.dirty = true; }
  show(on) { this.open = on; this.el.hidden = !on; if (on) { if (this.cr) this.cr.replaceChildren(...this.api.credit()); this.k = 0.16; this.home(); this.buildLegend(); this.cv.focus({ preventScroll: true }); this.dirty = true; } }
  /** Look at a spot, zoomed so that streets show. */
  lookAt(p, k = 0.35) { this.x = p.x; this.z = p.z; this.k = Math.max(this.k, k); this.vel = null; this.clamp(); this.dirty = true; }
  buildLegend() {
    const groups = new Map(); for (const b of this.api.blips()) if (b.group && !b.dot) { const e = groups.get(b.group) || { b, n: 0 }; e.n++; groups.set(b.group, e); }
    this.legend.replaceChildren(...[...groups].map(([g, { b, n }]) => { const i = h('input', { type: 'checkbox', onchange: e => { e.target.checked ? this.off.delete(g) : this.off.add(g); this.dirty = true; } }); i.checked = !this.off.has(g); return h('label', { class: 'leg' }, i, h('span', { class: 'dot', style: `background:${blipCol(b)}` }, icon(b.icon || 'flag')), h('span', {}, g), h('span', { class: 'num' }, n)); }));
  }
  frame(dt) {
    if (!this.open) return; const c = this.cv, d = Math.min(2, devicePixelRatio || 1), fresh = this.dirty || !this.w; if (fresh) { this.w = c.clientWidth; this.hh = c.clientHeight; } const w = this.w, hh = this.hh; // asked only when it may have changed: the question alone costs a layout
    if (c.width !== Math.round(w * d) || c.height !== Math.round(hh * d)) { c.width = Math.round(w * d); c.height = Math.round(hh * d); this.dirty = true; }
    if (!this.ptr.size && this.vel && Math.hypot(...this.vel) > 0.4) { this.x -= this.vel[0] / this.k; this.z -= this.vel[1] / this.k; this.vel = this.vel.map(v => v * Math.exp(-7 * dt)); this.clamp(); this.dirty = true; }
    const nav = this.api.nav; this.clr.disabled = !nav.way; const stop = this.trv && nav.way ? this.api.blocked?.() : ''; if (this.trv) { this.trv.disabled = !nav.way || stop === 'police'; const l = stop === 'job' ? 'Drop the job and go there' : 'Go there now'; if (this.trv.textContent !== l) this.trv.textContent = l; }
    const txt = stop === 'police' ? 'The police are after you. Lose them, then you can travel.' : nav.way ? (nav.route ? `Waypoint ${fmtDist(nav.info?.left ?? nav.route.total, settings.units)} by road` : nav.error ? nav.error === 'TOO_LONG' || nav.error === 'TOO_FAR' ? 'Too far to drive from here.' : 'No road reaches that point. Pick another place.' : 'Finding a route') : `${(this.coarse ??= matchMedia('(pointer: coarse)').matches) ? 'Tap' : 'Click'} anywhere to set a waypoint.`; if (txt !== this.txt) this.info.textContent = this.txt = txt;
    if (nav.route !== this.lr) { this.lr = nav.route; this.dirty = true; }
    if (!this.dirty && !this.missing) return; this.dirty = false;
    const t0 = performance.now(), g = this.g, k = this.k * d, W = c.width, H = c.height, s = this.api.state();
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#0b2b35'; g.fillRect(0, 0, W, H); g.setTransform(k, 0, 0, k, W / 2 - this.x * k, H / 2 - this.z * k);
    const r = drawBase(g, this.x, -this.z, 0, k, { rectW: W / 2 / k, rectH: H / 2 / k, labels: true }); this.missing = r.missing;
    if (s.area) { g.fillStyle = 'rgba(92,195,232,.25)'; g.strokeStyle = '#8edcf5'; g.lineWidth = 2 * d / k; g.beginPath(); g.arc(s.area.x, s.area.z, s.area.r, 0, 7); g.fill(); g.stroke(); }
    if (nav.route) { g.lineJoin = g.lineCap = 'round'; g.strokeStyle = '#07252b'; g.lineWidth = 9 * d / k; g.stroke(nav.route.path); g.strokeStyle = '#ffb52e'; g.lineWidth = 5 * d / k; g.stroke(nav.route.path); }
    g.setTransform(1, 0, 0, 1, 0, 0); const sx = x => (x - this.x) * k + W / 2, sy = z => (z - this.z) * k + H / 2;
    // labels, most important first, no overlaps
    const boxes = [], names = new Map(), free = (x, y, bw, bh) => { for (const b of boxes) if (Math.abs(x - b[0]) < (bw + b[2]) / 2 && Math.abs(y - b[1]) < (bh + b[3]) / 2) return false; boxes.push([x, y, bw, bh]); return true; };
    const text = (t, x, y, col, lw) => { g.lineWidth = lw * d; g.strokeStyle = 'rgba(7,37,43,.85)'; g.strokeText(t, x, y); g.fillStyle = col; g.fillText(t, x, y); };
    const bl = this.api.blips().filter(b => !b.dot && !this.off.has(b.group)); for (const b of bl) boxes.push([sx(b.x), sy(b.z), 22 * d, 22 * d]);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; const seen = new Set();
    for (const l of r.labels.filter(q => q.t === 'place').sort((a, b) => a.rank - b.rank)) { if (seen.has(l.name)) continue; const big = /city|town|locality|country|state/.test(l.kind), fs = (big ? 17 : 13.5) * d; g.font = `${big ? 800 : 700} ${fs}px Overpass`; const x = sx(l.e), y = sy(-l.n); if (!free(x, y, g.measureText(l.name).width + 14 * d, fs * 1.4)) continue; seen.add(l.name); text(l.name, x, y, '#f3f6ef', 4); }
    if (this.k > 0.1) {
      g.font = `600 ${11.5 * d}px Overpass`;
      for (const l of r.labels.filter(q => q.t === 'road').sort((a, b) => b.r - a.r || b.l - a.l)) {
        const nm = shortStreet(l.name), tw = g.measureText(nm).width; if (l.l * k < tw * 0.9) continue; const x = sx(l.e), y = sy(-l.n), p = names.get(l.name); if (p?.some(q => Math.hypot(q[0] - x, q[1] - y) < 380 * d)) continue;
        let a = l.a; if (a > Math.PI / 2) a -= Math.PI; if (a < -Math.PI / 2) a += Math.PI; if (!free(x, y, Math.abs(Math.cos(a)) * tw + 14 * d, Math.abs(Math.sin(a)) * tw + 14 * d)) continue;
        p ? p.push([x, y]) : names.set(l.name, [[x, y]]); g.save(); g.translate(x, y); g.rotate(a); text(nm, 0, d, '#e2ece6', 3.5); g.restore();
      }
    }
    for (const b of bl) { const x = sx(b.x), y = sy(b.z), R = (b.big ? 13 : 11) * d; g.fillStyle = '#07252b'; g.beginPath(); g.arc(x, y, R + 2 * d, 0, 7); g.fill(); g.fillStyle = blipCol(b); g.beginPath(); g.arc(x, y, R, 0, 7); g.fill(); drawIcon(g, b.icon || 'flag', x, y, R * 1.35, '#07252b'); if (b.label && (this.k > 0.3 || b.big)) { g.font = `700 ${12.5 * d}px Overpass`; text(b.label, x, y + R + 11 * d, '#fff', 4); } }
    if (nav.way) { const x = sx(nav.way.x), y = sy(nav.way.z); drawIcon(g, 'pin', x, y - 14 * d, 36 * d, '#07252b'); drawIcon(g, 'pin', x, y - 13 * d, 28 * d, '#ffb52e'); }
    g.save(); g.translate(sx(s.x), sy(s.z)); g.rotate(s.heading); arrowPath(g, 12 * d); g.lineWidth = 5 * d; g.strokeStyle = '#07252b'; g.stroke(); g.fillStyle = '#fff'; g.fill(); g.restore();
    this.ms = performance.now() - t0;
  }
}
