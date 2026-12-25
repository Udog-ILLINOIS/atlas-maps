// Simulated trip: a car driven along the route on this machine, guided by core/navigator.js exactly as real fixes would be.
import { h, ic, svg, dist, dur, clock, short, man, hav, toast, $ } from './util.js';
import { createNavigator } from '../../../core/navigator.js';
import { L } from '../engine/style.js';
import { x2lon, y2lat, lon2x, lat2y } from '../engine/camera.js';
import { OVU } from '../engine/map.js';
const brg = (a, b) => (Math.atan2((b[0] - a[0]) * Math.cos(a[1] * Math.PI / 180), b[1] - a[1]) * 180 / Math.PI + 360) % 360, turn = (a, b) => (b - a + 540) % 360 - 180;
export class Nav {
  constructor(app) { this.app = app; this.on = false; this.rate = 1; }
  track(g, speeds) { const cum = [0]; for (let i = 1; i < g.length; i++) cum.push(cum[i - 1] + hav(g[i - 1], g[i])); return { g, cum, total: cum[cum.length - 1], speeds }; }
  setRoute(r) {
    this.route = r; this.navr ? this.navr.setRoute(r) : this.navr = createNavigator(r); const sp = new Float32Array(r.geometry.length).fill(8); r.steps.forEach((s, i) => { const to = r.steps[i + 1]?.index ?? r.geometry.length - 1, v = s.duration_s > 0 ? s.distance_m / s.duration_s : 8; for (let k = s.index; k <= to; k++) sp[k] = Math.max(3, Math.min(33, v)); });
    this.path = this.track(r.geometry, sp); this.s = 0; const D = this.app.dir; D.routes = [r]; D.sel = 0; this.draw();
  }
  draw() { const m = this.app.map, D = this.app.dir, r = this.route, a = D.segs(r, L.routeC), b = D.segs(r, L.route, r.mode === 'car'), o = new Float32Array(a.length + b.length); o.set(a); o.set(b, a.length); m.setLine('alt', null); m.setLine('route', o, { order: 6, ghost: true }); this.len = 0; let q = 0; for (let i = 0; i < b.length; i += 8) q = b[i + 6] + Math.hypot(b[i + 2] - b[i], b[i + 3] - b[i + 1]); this.ovLen = q; }
  start(route) {
    const A = this.app; this.on = true; this.follow = true; this.paused = false; this.v = 0; this.navr = null; this.setRoute(route); this.pos = route.geometry[0]; this.head = this.camB = brg(route.geometry[0], route.geometry[Math.min(3, route.geometry.length - 1)]); this.simT = 0; this.lastFix = -1; this.fixes = 0; this.reroutes = 0; this.eta0 = Date.now();
    document.body.classList.add('navving'); A.map.labels.quiet = true; A.closeMenus(); for (const m of A.dir.marks) m.remove(); A.dir.marks = []; A.dir.handle?.remove(); A.dir.handle = null; this.dest = A.markers.add(this.pinEl(), route.geometry[route.geometry.length - 1]);
    const el = h('button', { id: 'puck', 'aria-label': 'Your simulated position. Drag it off the route to test rerouting.', title: 'Drag me off the route', html: '<svg width="52" height="52" viewBox="0 0 52 52"><circle cx="26" cy="26" r="21" fill="#fff"/><path d="M26 9 38 38 26 32 14 38z" fill="#c92f5c" stroke="#c92f5c" stroke-width="2.500" stroke-linejoin="round"/></svg>' });
    this.puck = A.markers.add(el, this.pos, { onstart: () => { this.held = true; this.follow = false; }, ondrag: p => { this.pos = p; }, ondrop: p => this.dropped(p) }); this.ui(); this.tick(true); const u = A.map.cam; A.map.cam.pad = { l: 0, r: 0, t: A.mobile ? 120 : 0, b: A.mobile ? 40 : 0 };
    A.input.fly({ ...A.w(this.pos), zoom: route.mode === 'car' ? 16.6 : 17.2, pitch: 58, bearing: this.head }, 1600).then(() => { if (this.on) { this.last = null; this.stop = A.map.animate((t, dt) => this.frame(dt)); } });
  }
  pinEl() { const b = h('span', { class: 'pin' }); b.innerHTML = '<svg width="34" height="42" viewBox="0 0 34 42" aria-hidden="true"><path d="M17 41C11 33 2 27 2 16.500 2 8 8.500 2 17 2s15 6 15 14.500C32 27 23 33 17 41z" fill="currentColor" stroke="#fff" stroke-width="2.200"/><circle cx="17" cy="16.500" r="5" fill="#fff"/></svg>'; return b; }
  ui() {
    const N = $('#nav'); N.hidden = false; N.replaceChildren(this.sign = h('div', { class: 'sign', role: 'status' }), this.blade = h('div', { class: 'blade' }), h('div', { class: 'trip' }, h('div', { class: 'sp' }, this.uiSp = h('b', { class: 'num' }, '0'), h('small', {}, 'mph')), h('div', {}, this.uiEta = h('b', { class: 'num' }), this.uiLeft = h('small', { class: 'num' })), h('div', { class: 'bt' },
      this.bPause = h('button', { class: 'btn', 'aria-label': 'Pause', onclick: () => { this.paused = !this.paused; this.bPause.replaceChildren(ic(this.paused ? 'play' : 'pause', 19)); this.bPause.setAttribute('aria-label', this.paused ? 'Resume' : 'Pause'); } }, ic('pause', 19)), this.bRate = h('button', { class: 'btn num', 'aria-label': 'Simulation speed', title: 'Simulation speed', onclick: () => { this.rate = { 1: 3, 3: 8, 8: 1 }[this.rate]; this.bRate.textContent = this.rate + '×'; } }, this.rate + '×'), this.route.mode === 'car' && this.app.own(this.route.geometry) && h('button', { class: 'btn', id: 'wrong', onclick: () => this.wrong() }, 'Take wrong turn'), this.bFol = h('button', { class: 'btn', 'aria-label': 'Overview', onclick: () => this.overview() }, ic('route', 19)), h('button', { class: 'btn hot', id: 'endnav', onclick: () => this.end() }, 'End'))));
  }
  overview() { this.follow = !this.follow; if (!this.follow) this.app.fit(this.route.geometry, { pitch: 0, bearing: 0 }); }
  at(d) { const { g, cum } = this.path; let a = 0, b = cum.length - 1; while (b - a > 1) { const m = a + b >> 1; if (cum[m] <= d) a = m; else b = m; } const f = Math.min(1, Math.max(0, (d - cum[a]) / (cum[b] - cum[a] || 1))); return { i: a, p: [g[a][0] + (g[b][0] - g[a][0]) * f, g[a][1] + (g[b][1] - g[a][1]) * f], h: cum[b] > cum[a] ? brg(g[a], g[b]) : this.head }; }
  frame(dt) {
    if (!this.on) return false; const A = this.app, c = A.map.cam; dt = Math.min(dt, 100) / 1000 * this.rate;
    if (!this.paused && !this.held && !this.done) {
      const q = this.at(this.s), cruise = this.path.speeds ? this.path.speeds[q.i] : 11; const look = this.at(Math.min(this.path.total, this.s + Math.max(12, this.v * 2.2))), bend = Math.abs(turn(q.h, look.h)); let v = Math.min(cruise * 1.12, bend > 60 ? 5 : bend > 30 ? 9 : 40); if (this.path.total - this.s < 30) v = Math.min(v, 5); this.v += Math.max(-5 * dt, Math.min(2.6 * dt, v - this.v)); this.s = Math.min(this.path.total, this.s + this.v * dt); this.simT += dt; const n = this.at(this.s); this.pos = n.p; this.head = (this.head + turn(this.head, n.h) * (1 - Math.exp(-dt * 6)) + 360) % 360; this.puck.move(this.pos);
      if (this.simT - this.lastFix >= 1) this.tick();
      if (this.wrongPath && this.s >= this.path.total - .5) this.v = 0;
    }
    if (this.follow) { const w = A.w(this.pos), k = 1 - Math.exp(-dt / this.rate * 5); this.camB += turn(this.camB, this.head) * (1 - Math.exp(-dt / this.rate * 2.6)); const down = A.mobile ? .16 : .2, off = c.h * down / c.ws / Math.max(.35, c.cp), b = this.camB * Math.PI / 180; const tx = w.x + Math.sin(b) * off * .75, ty = w.y - Math.cos(b) * off * .75; c.x += (tx - c.x) * Math.max(k, .2); c.y += (ty - c.y) * Math.max(k, .2); c.bearing = this.camB; const z = (this.route.mode === 'car' ? 17 - Math.min(1.2, this.v / 24) : 17.6), zs = (z - c.zoom) * (1 - Math.exp(-dt / this.rate * .8)); c.zoom += zs; c.pitch += (58 - c.pitch) * k; A.map.clampCam(); c.update(); }
    this.puck.el.firstChild.style.transform = `rotateX(${c.pitch * .75}deg) rotate(${turn(c.bearing, this.head)}deg)`; A.map.need = true;
  }
  /** one 1 Hz position fix */
  async tick(first) {
    this.lastFix = this.simT; this.fixes++; const s = this.st = this.navr.update({ lonlat: this.pos, time: this.simT * 1000, speed: this.v, heading: this.v > 1 ? this.head : null }), A = this.app;
    const o = A.map.overlays.get('route'); if (o && s.state === 'ON_ROUTE') o.progress = Math.max(.01, s.along_m / this.path.total * this.ovLen); if (this.wrongPath && o) o.progress = this.progHold || .01; else if (o) this.progHold = o.progress;
    this.show(s); if (s.state === 'ARRIVED' && !this.done) { this.done = true; this.v = 0; this.show(s); toast('You have arrived'); }
    if (s.state === 'REROUTING' && !this.busy) this.reroute();
  }
  async reroute() {
    this.busy = true; const t0 = performance.now(), A = this.app, D = A.dir, to = this.route.geometry[this.route.geometry.length - 1]; if (performance.now() - (this.askedAt || -1e9) < 5000 && this.failed) { this.busy = false; return; } this.askedAt = performance.now(); const r = await A.route(null, { from: this.pos, to, opts: { mode: this.route.mode, avoid: D.avoid, vias: [], depart: this.route.mode === 'car' ? new Date() : null, heading: this.v > 1 ? this.head : null, reuse: true } }); this.busy = false; if (!this.on) return; this.failed = !!r.error; if (r.error) { toast('No way back from here yet. Keep driving.'); return; }
    this.rerouteMs = performance.now() - t0; this.reroutes++; this.wrongPath = false; this.setRoute(r.routes[0]); this.tick(); toast(`New route, ${dur(r.routes[0].duration_s)}`);
  }
  async wrong() { const w = await this.app.brain.call('wrongTurn', { at: this.pos, heading: this.head, geometry: this.route.geometry.slice(this.at(this.s).i) }); if (!w || !this.on) return toast('No other street to take here'); const g = w.path; let b = 1e9, k = 0; g.forEach((p, i) => { const d = hav(p, this.pos); if (d < b && i < g.length / 2) { b = d; k = i; } }); if (k + 1 < g.length && Math.abs(turn(brg(this.pos, g[k + 1]), this.head)) > 90) k++; const rest = [this.pos, ...g.slice(k + 1)]; this.path = this.track(rest, null); this.s = 0; this.wrongPath = true; toast('Leaving the route on purpose'); }
  dropped(p) { this.held = false; this.pos = p; this.follow = true; const t = this.navr; this.v = 0; for (let i = 0; i < 3; i++) this.tick(); if (t.state === 'ON_ROUTE') { let b = 1e9, k = 0; this.route.geometry.forEach((q, i) => { const d = hav(p, q); if (d < b) { b = d; k = i; } }); this.path = this.track(this.route.geometry, this.path.speeds); this.s = this.path.cum[k]; } }
  show(s) {
    const st = s.nextStep, far = dist(s.distToManeuver), steps = this.route.steps, off = s.state === 'OFF_ROUTE' || s.state === 'REROUTING', t = steps[s.stepIndex + 2], arr = s.state === 'ARRIVED';
    this.sign.className = 'sign' + (off ? ' off' : ''); const kids = off ? [h('div', { html: svg('undo', 46, 2.200) }, h('span', { class: 'far' }, 'Off route'), h('span', { class: 'what' }, 'Finding a new way'))] : arr ? [h('div', { html: svg('arrive', 46, 2.200) }, h('span', { class: 'far' }, 'Arrived'), h('span', { class: 'what' }, this.app.dir.stops.at(-1)?.title || 'Destination'))] : [h('div', { html: svg(man(st), 46, 2.200) }, h('span', { class: 'far num' }, far), h('span', { class: 'what' }, st.type === 'arrive' ? 'Destination' : short(st.name || st.instruction))), t && s.distToManeuver < 500 && t.type !== 'arrive' && h('p', { class: 'then' }, 'Then', ic(man(t), 20, 2.200), short(t.name || ''))]; this.sign.replaceChildren(...kids.filter(Boolean));
    this.blade.textContent = off ? 'Off route' : short(steps[s.stepIndex]?.name || '') || 'Unnamed road'; this.uiSp.textContent = Math.round(this.v * 2.237); this.uiEta.textContent = arr ? 'Arrived' : clock(new Date(this.eta0 + this.simT * 1000 + s.remaining_s * 1000)); this.uiLeft.textContent = arr ? 'Trip complete' : `${dur(s.remaining_s)}, ${dist(s.remaining_m)}. Simulated`;
  }
  end() { if (!this.on) return; this.on = false; this.stop?.(); this.held = this.done = this.wrongPath = false; this.puck.remove(); this.dest.remove(); document.body.classList.remove('navving'); this.app.map.labels.quiet = false; $('#nav').hidden = true; const A = this.app; A.pads(); A.dir.refresh(); A.input.ease({ pitch: 0, bearing: 0 }, 500).then(() => A.dir.fit()); }
}
