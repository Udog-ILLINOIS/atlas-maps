// Directions panel, route drawing, alternatives, draggable stops and via points.
import { h, ic, svg, dist, dur, clock, coords, short, man, toast, copy, hav, $ } from './util.js';
import { pin } from './markers.js';
import { L } from '../engine/style.js';
import { toOv } from '../engine/map.js';
export class Directions {
  constructor(app) { this.app = app; this.stops = [null, null]; this.vias = []; this.mode = 'car'; this.avoid = { motorway: false, toll: false }; this.depart = null; this.routes = []; this.sel = 0; this.marks = []; this.open = false; }
  show(opts = {}) {
    const a = this.app; if (opts.stops) { this.stops = opts.stops; this.vias = []; } if (opts.to) { this.stops[this.stops.length - 1] = opts.to; this.vias = []; } if (opts.from) this.stops[0] = opts.from; this.open = true; a.panel('dir', this.render(), { bar: false, snap: 'half' }); this.run(true); const i = this.stops.findIndex(s => !s); if (i >= 0 && !a.mobile) this.inputs[i]?.focus();
  }
  close() { this.open = false; this.clearMap(); this.app.brain.drop('route'); }
  clearMap() { for (const m of this.marks) m.remove(); this.marks = []; for (const k of ['alt', 'route', 'links']) this.app.map.setLine(k, null); this.handle?.remove(); this.handle = null; this.app.map.canvas.classList.remove('over'); }
  render() {
    const a = this.app, el = h('div', { class: 'dir' }); this.inputs = [];
    const mode = (m, icn, t) => h('button', { role: 'radio', 'aria-checked': String(this.mode === m), 'data-mode': m, onclick: () => { this.mode = m; this.refresh(); } }, ic(icn, 20), t);
    el.append(h('div', { class: 'modes' }, h('button', { class: 'ic', 'aria-label': 'Close directions', onclick: () => a.home() }, ic('back')), h('div', { role: 'radiogroup', 'aria-label': 'Travel mode', style: 'display:flex;flex:1;gap:4px' }, mode('car', 'car', 'Drive'), mode('walk', 'walk', 'Walk'), mode('bike', 'bike', 'Bike'))));
    const box = h('div', { class: 'stops' }); const n = this.stops.length;
    this.stops.forEach((s, i) => {
      const inp = h('input', { type: 'text', placeholder: i === 0 ? 'Start: search or click the map' : i === n - 1 ? 'Destination' : 'Stop', 'aria-label': i === 0 ? 'Start' : i === n - 1 ? 'Destination' : `Stop ${i}`, autocomplete: 'off', spellcheck: 'false', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'sugg' }); inp.value = s ? s.title : ''; this.inputs.push(inp);
      a.search.bind(inp, r => { this.stops[i] = r; this.vias = []; inp.value = r.title; this.focus = -1; this.refresh(); this.run(true); const k = this.stops.findIndex(x => !x); if (k >= 0) this.inputs[k].focus(); }); inp.addEventListener('focus', () => { this.focus = i; inp.select(); });
      box.append(h('div', { class: 'stop' + (i === n - 1 ? ' end' : '') }, h('span', { class: 'dot', 'aria-hidden': 'true' }, String.fromCharCode(65 + i)), inp, n > 2 ? h('button', { class: 'ic', 'aria-label': 'Remove stop', onclick: () => { this.stops.splice(i, 1); this.refresh(); this.run(true); } }, ic('close', 17)) : i === 0 ? h('button', { class: 'ic', 'aria-label': 'Swap start and destination', id: 'swap', onclick: () => { this.stops.reverse(); this.vias.reverse(); this.refresh(); this.run(); } }, ic('swap', 20)) : h('span', { style: 'width:36px' })));
    }); el.append(box);
    const opt = h('div', { class: 'opts', hidden: !this.optOpen }), when = h('input', { type: 'datetime-local', 'aria-label': 'Departure time' }), sel = h('select', { 'aria-label': 'When to leave' }, h('option', { value: 'now' }, 'Leave now'), h('option', { value: 'at' }, 'Leave at'));
    const iso = d => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); if (this.depart) { sel.value = 'at'; when.value = iso(this.depart); } else when.hidden = true;
    sel.onchange = () => { this.depart = sel.value === 'now' ? null : new Date(new Date().setHours(17, 30, 0, 0)); if (this.depart) when.value = iso(this.depart); when.hidden = !this.depart; this.run(); }; when.onchange = () => { const d = new Date(when.value); if (!isNaN(d)) { this.depart = d; this.run(); } };
    const chk = (k, t) => { const c = h('input', { type: 'checkbox', checked: this.avoid[k], onchange: () => { this.avoid[k] = c.checked; this.run(); } }); return h('label', {}, c, t); };
    opt.append(h('div', { style: 'display:flex;gap:8px' }, sel, when)); if (this.mode === 'car') opt.append(h('div', { style: 'display:flex;gap:22px' }, chk('motorway', 'Avoid highways'), chk('toll', 'Avoid tolls')));
    el.append(h('div', { class: 'under' }, n < 6 && h('button', { class: 'link', onclick: () => { this.stops.splice(n - 1, 0, null); this.refresh(); this.inputs[n - 1].focus(); } }, 'Add stop'), h('button', { class: 'link', 'aria-expanded': String(!!this.optOpen), onclick: e => { this.optOpen = !this.optOpen; opt.hidden = !this.optOpen; e.currentTarget.setAttribute('aria-expanded', this.optOpen); } }, 'Time and options')), opt, this.out = h('div', { class: 'routes', 'aria-live': 'polite' })); this.list(); return el;
  }
  refresh() { this.app.panel('dir', this.render(), { bar: false, keep: true }); this.run(); }
  /** a map click fills the focused or first empty field */
  pick(lonlat) { let i = this.focus >= 0 && !this.stops[this.focus] ? this.focus : this.stops.findIndex(s => !s); if (i < 0) return false; this.app.nameAt(lonlat).then(t => { this.stops[i] = t; this.refresh(); this.run(true); }); return true; }
  get ready() { return this.stops.every(Boolean); }
  points() { return { from: this.stops[0].lonlat, to: this.stops[this.stops.length - 1].lonlat }; }
  opts() { const mid = this.stops.slice(1, -1).map(s => s.lonlat), vias = this.stops.length === 2 ? this.vias : mid; return { mode: this.mode, alternatives: vias.length ? 0 : 2, avoid: { ...this.avoid }, vias, depart: this.mode === 'car' ? this.depart || new Date() : null }; }
  async run(fit, live) {
    this.marksDraw(); if (!this.ready) { this.routes = []; this.app.map.setLine('route', null); this.app.map.setLine('alt', null); this.app.map.setLine('links', null); this.list(); return; }
    const t0 = performance.now(), { from, to } = this.points(); if (!live) this.busy = setTimeout(() => { if (!this.routes.length) this.out.replaceChildren(h('p', { class: 'note' }, 'Finding routes')); }, 120);
    const r = await this.app.brain.latest('route', 'route', { from, to, opts: live ? { ...this.opts(), alternatives: 0 } : this.opts() }); clearTimeout(this.busy); if (!r || !this.open) return; this.ms = performance.now() - t0; this.engineMs = r.ms;
    if (r.error) { this.routes = []; this.error = r.error; this.draw(); this.list(); return; } this.error = null; this.routes = r.routes; this.simulated = r.simulated; this.sel = 0; this.draw(); if (!live) this.list(); if (fit) this.fit();
  }
  segs(r, st, cong) {
    const g = r.geometry, a = new Float32Array((g.length - 1) * 8), lv = new Uint8Array(g.length); if (cong) for (const c of r.congestion || []) for (let i = c.from; i < c.to; i++) lv[i] = c.level; let d = 0, p = toOv(...g[0]);
    for (let i = 1; i < g.length; i++) { const q = toOv(...g[i]), k = (i - 1) * 8; a.set([p[0], p[1], q[0], q[1], cong && lv[i - 1] ? L['route' + lv[i - 1]] : st, 0, d, 0], k); d += Math.hypot(q[0] - p[0], q[1] - p[1]); p = q; } return a;
  }
  draw() {
    const m = this.app.map, R = this.routes; if (!R.length) { for (const k of ['alt', 'route', 'links']) m.setLine(k, null); return; } const join = l => { const o = new Float32Array(l.reduce((s, x) => s + x.length, 0)); let n = 0; for (const x of l) { o.set(x, n); n += x.length; } return o; };
    const alts = R.filter((_, i) => i !== this.sel); m.setLine('alt', alts.length ? join(alts.flatMap(r => [this.segs(r, L.altC), this.segs(r, L.alt)])) : null, { order: 5 });
    const r = R[this.sel], walk = r.mode === 'walk'; m.setLine('route', walk ? this.segs(r, L.walk) : join([this.segs(r, L.routeC), this.segs(r, L.route, r.mode === 'car')]), { order: 6, ghost: true });
    const pts = [this.stops[0].lonlat, ...this.stops.slice(1).map(s => s.lonlat)], ends = [r.geometry[0], ...r.legs.map(l => r.geometry[Math.min(r.geometry.length - 1, l.index ?? 0)]).slice(1), r.geometry[r.geometry.length - 1]]; const lk = []; [[pts[0], ends[0]], [pts[pts.length - 1], ends[ends.length - 1]]].forEach(([a, b]) => { if (hav(a, b) > 12) lk.push(...toOv(...a), ...toOv(...b), L.walk, 0, 0, 0); }); m.setLine('links', lk.length ? new Float32Array(lk) : null, { order: 4 });
    this.tags();
  }
  marksDraw() {
    for (const m of this.marks) m.remove(); this.marks = []; const A = this.app, n = this.stops.length;
    this.stops.forEach((s, i) => { if (!s) return; const name = i === 0 ? 'Start' : i === n - 1 ? 'Destination' : `Stop ${i}`; const m = A.markers.add(pin(String.fromCharCode(65 + i), i === n - 1 ? '' : 'st', `${name}: ${s.title}. Drag to change.`), s.lonlat, { ondrag: p => { this.stops[i] = { title: coords(p), lonlat: p }; this.live(); }, ondrop: p => A.nameAt(p).then(t => { this.stops[i] = t; this.refresh(); }) }); this.marks.push(m); });
    if (n === 2) this.vias.forEach((v, i) => { this.marks.push(A.markers.add(h('button', { class: 'via', 'aria-label': 'Via point. Drag to move, press to remove.', title: 'Drag to move, click to remove' }), v, { ondrag: p => { this.vias[i] = p; this.live(); }, ondrop: () => this.run(), onclick: () => { this.vias.splice(i, 1); this.run(); } })); });
    if (this.routes.length) this.tags();
  }
  live() { if (this.lv) return; this.lv = true; requestAnimationFrame(async () => { this.lv = false; const { marks } = this; this.marksDraw = () => { }; try { await this.run(false, true); } finally { delete this.marksDraw; this.marks = marks; } }); }
  tags() { // time labels on each route, placed where the routes differ most
    this.tagM?.forEach(m => { m.remove(); }); this.tagM = []; if (!this.open) return; const R = this.routes; if (R.length < 2) return; R.forEach((r, i) => { const o = R.filter(x => x !== r).flatMap(x => x.geometry.filter((_, k) => k % 6 === 0)); let best = 0, at = r.geometry[r.geometry.length >> 1]; for (let k = 0; k < r.geometry.length; k += Math.max(1, r.geometry.length >> 5)) { const p = r.geometry[k], d = Math.min(...o.map(q => hav(p, q))); if (d > best) { best = d; at = p; } } const m = this.app.markers.add(h('button', { class: 'tag' + (i === this.sel ? ' on' : ''), 'aria-label': `Choose route ${r.summary}, ${dur(r.duration_s)}` }, dur(r.duration_s)), at, { onclick: () => this.choose(i) }); this.tagM.push(m); this.marks.push(m); });
  }
  choose(i) { this.sel = i; this.draw(); this.list(); }
  list() {
    const o = this.out; if (!o) return; o.replaceChildren(); if (!this.ready) { o.append(h('p', { class: 'note' }, 'Search for a place, or click the map to set a point.')); return; }
    if (this.error) { o.append(h('p', { class: 'err' }, this.error.code === 'OFF_NETWORK' ? 'One of these points is too far from a road in our map. Drag its pin closer to a street.' : this.error.code === 'NO_ROUTE' ? 'No route connects these points this way. Try another travel mode or allow highways and tolls.' : `Routing stopped: ${this.error.message}`), h('div', { class: 'go' }, h('button', { class: 'btn', onclick: () => this.run(true) }, 'Try again'))); return; }
    if (!this.routes.length) return; const best = Math.min(...this.routes.map(r => r.duration_s));
    this.routes.forEach((r, i) => { const dep = this.depart || new Date(), slow = r.duration_s - r.duration_typical_s; const cong = h('span', { class: 'cong', 'aria-hidden': 'true' }); if (r.mode === 'car') { const T = r.geometry.length - 1 || 1; for (const c of r.congestion) cong.append(h('i', { class: 'c' + c.level, style: `width:${(c.to - c.from) / T * 100}%` })); }
      o.append(h('button', { class: 'rt', 'aria-pressed': String(i === this.sel), onclick: () => this.choose(i) }, h('b', { class: 'num' }, dur(r.duration_s)), h('span', { class: 'dist num' }, dist(r.distance_m)), h('span', { class: 'sum' }, short(r.summary)), r.mode === 'car' && cong, h('small', {}, `Arrive ${clock(new Date(+dep + r.duration_s * 1000))}. ${r.mode !== 'car' ? '' : slow > 60 ? `${dur(slow)} slower than empty roads.` : 'Roads are clear.'}${i && r.duration_s - best > 30 ? ` ${dur(r.duration_s - best)} longer.` : ''}`))); });
    const r = this.routes[this.sel]; if (this.simulated) o.append(h('p', { class: 'note', style: 'padding-bottom:0' }, h('span', { class: 'sim' }, 'Simulated traffic.'), ' Times follow a modelled day, not live reports.'));
    o.append(h('div', { class: 'go' }, h('button', { class: 'btn hot', id: 'start', onclick: () => this.app.nav.start(r) }, ic('play', 19), 'Start simulated trip'), h('button', { class: 'btn', 'aria-label': 'Copy directions as text', title: 'Copy directions as text', onclick: async () => toast(await copy(`${this.stops[0].title} to ${this.stops[this.stops.length - 1].title}\n${dur(r.duration_s)}, ${dist(r.distance_m)}\n` + r.steps.map((s, i) => `${i + 1}. ${s.instruction}${s.distance_m ? ` (${dist(s.distance_m)})` : ''}`).join('\n')) ? 'Directions copied' : 'Your browser blocked copying') }, ic('copy', 19))));
    o.append(h('ol', { class: 'steps', 'aria-label': 'Steps' }, r.steps.map(s => h('li', {}, h('button', { onclick: () => this.app.input.fly({ ...this.app.w(s.maneuver_lonlat), zoom: 16.4 }), html: svg(man(s), 24, 2) }, h('span', {}, short(s.instruction), s.distance_m > 5 ? h('small', { class: 'num' }, dist(s.distance_m)) : null))))), h('p', { class: 'note' }, 'Drag the route or its pins to change it.'));
  }
  fit() { const g = this.routes.flatMap(r => r.geometry); if (g.length) this.app.fit(g); }
  /** hovering near the selected route offers a handle that adds a via point */
  hover(p) {
    if (!this.open || !this.routes.length || this.app.nav.on || this.stops.length > 2 || this.dragVia) return false; const c = this.app.map.cam, r = this.routes[this.sel], W = this.app.w; let best = 14, at = null; const cache = r.wg ||= r.geometry.map(q => { const w = W(q); return [w.x, w.y]; });
    let a = c.project(cache[0][0], cache[0][1], 0, [0, 0, 0]); for (let i = 1; i < cache.length; i++) { const b = c.project(cache[i][0], cache[i][1], 0, [0, 0, 0]), dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(a[0] + dx * t - p.x, a[1] + dy * t - p.y); if (d < best) { best = d; at = [r.geometry[i - 1][0] + (r.geometry[i][0] - r.geometry[i - 1][0]) * t, r.geometry[i - 1][1] + (r.geometry[i][1] - r.geometry[i - 1][1]) * t]; } a = b; }
    if (!at) { if (this.handle) { this.handle.remove(); this.handle = null; } return false; }
    if (this.handle) this.handle.move(at); else { let k; const m = this.handle = this.app.markers.add(h('button', { class: 'via', 'aria-label': 'Drag to reroute through another street', tabindex: '-1' }), at, { onstart: () => { this.dragVia = true; k = this.vias.length; const f = this.vias.findIndex(v => this.order(v) > this.order(m.lonlat)); if (f >= 0) k = f; this.vias.splice(k, 0, m.lonlat); }, ondrag: q => { this.vias[k] = q; this.live(); }, ondrop: () => { this.dragVia = false; m.remove(); this.handle = null; this.run(); } }); m.el.addEventListener('pointerup', () => { if (!m.dragged) { this.vias.splice(k, 1); this.dragVia = false; } }); }
    return true;
  }
  order(p) { const g = this.routes[this.sel].geometry; let b = 1e9, k = 0; g.forEach((q, i) => { const d = hav(p, q); if (d < b) { b = d; k = i; } }); return k; }
}
