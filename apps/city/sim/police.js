// Witnesses, reports, the wanted state machine, heat zones and the police response.
import { clamp, wrap, dist, headingOf, turnTo, removeOf, removeAt, approach } from './util.js';
import { LOOSE, RAIL, PARKED } from './vehicles.js';
import { drivePath, resetDrive } from './driver.js';
import { WEAPONS, fire } from './weapons.js';

export const POINTS = { theft: 10, brandish: 4, assault: 12, hitrun: 10, carjack: 16, gunfire: 11, kill: 32, runover: 18, robbery: 34, alarm: 26, copshot: 34, copkill: 62, explosion: 45, ram: 12 };
export const NEED = [0, 10, 30, 75, 150, 260, 420]; // points for each star
export const ESCAPE = [0, 20, 30, 45, 60, 90, 180], ZONE_MIN = [0, 2, 2, 5, 7, 10, 10], AREA = [0, 90, 130, 180, 230, 290, 1e5];
export const UNITS = [0, 2, 4, 5, 6, 7, 7];
const SEE_CRIME = 60, _n = {}, STYLE = { clear: 'none', grey: 'grey', unknown: 'hollow', identified: 'solid', search: 'flash', heat: 'heat', heatHollow: 'heatHollow' };
const SHORT = { avoid: false }, _d = { yaw: 0 };

const _q = { x: 0, z: 0 };
export class Police {
  constructor(sim) {
    this.sim = sim; this.W = sim.state.wanted; this.units = []; this.officers = []; this.wits = []; this.points = 0; this.last = {}; this.sightT = 99; this.lkp = { x: 0, z: 0 }; this.desc = this.blank(); this.saved = [null, null]; this.arrest = 0; this.spawnT = 0; this.blockT = 0; this.heli = null; this.patrols = []; this.surr = false; this.recog = 0; this.carT = 0; this.escaped = 0; this.enabled = true; this.maxStars = 6; this.tick = 0; this.patrolT = 0; this.reach = 0; this.cams = [];
  }
  blank() { return { face: false, outfit: null, vehicle: null, vcol: 0, vmodel: '', weapon: null, partner: false, cctv: false }; }
  setState(s) { const W = this.W; if (W.state === s) return; const o = W.state; W.state = s; W.style = STYLE[s]; this.sim.emit('police', { from: o, to: s }); if (s === 'search') { this.sim.emit('lost', {}); if (o === 'identified' || o === 'unknown') this.sim.street?.radio('lost'); } if (s === 'identified' && o !== 'unknown') this.sim.emit('spotted', {}); }

  // ---- what a pair of eyes can tell --------------------------------------------------------------
  /** Flags visible to an observer at distance d who has line of sight. */
  observe(d, o) { const p = this.sim.state.player, v = this.sim.playerVehicle, q = this.sim.player.other(); o.face = !p.mask && d < (v ? 14 : 38); o.outfit = v ? null : p.outfit.id; o.vehicle = v ? v.id : null; o.vcol = v ? v.color : 0; o.vmodel = v ? v.type : ''; o.weapon = !v && p.weapon !== 'fists' ? p.weapon : null; o.partner = !q._away && dist(q.x, q.z, p.x, p.z) < 12; return o; }
  learn(o) { const D = this.desc; if (o.face) D.face = true; if (o.outfit) D.outfit = o.outfit; if (o.vehicle !== null) { D.vehicle = o.vehicle; D.vcol = o.vcol; D.vmodel = o.vmodel; } if (o.weapon) D.weapon = o.weapon; if (o.partner) D.partner = true; if (o.cctv) D.cctv = true; this.look(); }
  /** Recompute which stored details still fit the player: mask, clothes, car or paint, holstering and splitting up each clear their own flag. */
  look() {
    const D = this.desc, K = this.W.known, p = this.sim.state.player, v = this.sim.playerVehicle, q = this.sim.player.other(); K.face = D.face && !p.mask; K.outfit = D.outfit !== null && D.outfit === p.outfit.id; K.vehicle = D.vehicle !== null && (!v || (v.id === D.vehicle && v.color === D.vcol)); K.weapon = D.weapon !== null && D.weapon === p.weapon; K.partner = D.partner && !q._away && dist(q.x, q.z, p.x, p.z) < 12; K.cctv = D.cctv; this.W.knownVehicle = D.vmodel || null; this.W.knownOutfit = D.outfit;
  }
  /** Would an officer looking at the player now make the connection? */
  matches() { const K = this.W.known, v = this.sim.playerVehicle; return v ? K.vehicle || (K.face && this.nearCop < 9) : K.face || K.outfit || (K.weapon && this.sim.state.player.weapon !== 'fists'); }
  anyKnown() { const D = this.desc; return D.face || D.outfit !== null || D.vehicle !== null || D.weapon !== null; }

  // ---- crimes and witnesses ----------------------------------------------------------------------
  crime(type, x, z, force = 1, victim = null) {
    const sim = this.sim, t = sim.t, pl = sim.state.player; if (!this.enabled || sim.quiet || (sim.lenient && (type === 'hitrun' || type === 'theft' || type === 'runover'))) return; const gap = { gunfire: 1.2, copshot: 0.6, brandish: 6, ram: 1.5 }[type] ?? 0; if (gap && t - (this.last[type] ?? -99) < gap) return; this.last[type] = t; if (type === 'kill' && victim?.kind === 'cop') type = 'copkill';
    const pts = POINTS[type] * (this.W.stars >= 2 && (type === 'hitrun' || type === 'runover' || type === 'theft' || type === 'assault' || type === 'carjack') ? 0.3 : sim.live && this.W.stars === 2 && type === 'ram' ? 0.35 : 1); sim.stat('crimes'); pl.notoriety = Math.min(1, pl.notoriety + pts / 900); sim.phone.crime(type, x, z);
    // officers with line of sight need no phone call
    if (type === 'copshot' || type === 'copkill' || type === 'ram' || this.copSees()) { this.learn(this.observe(20, {})); this.add(pts, type); this.seen(); return; }
    const H = sim.peds.hash, c = H.query(pl.x, pl.z, SEE_CRIME), cand = []; for (let i = 0; i < c; i++) { const p = H.out[i]; if (p._st === 'dead' || p._st === 'down' || p._st === 'hands' || !p._aware || p.kind === 'cop' || p.kind === 'partner' || p.kind === 'mission') continue; cand.push(p); }
    cand.sort((a, b) => dist(a.x, a.z, pl.x, pl.z) - dist(b.x, b.z, pl.x, pl.z));
    for (const w of this.wits) if (!w.done && sim.env.los(w.ped.x, w.ped.z, pl.x, pl.z, w.ped.y + 1.5, pl.y + 1.3)) { w.points += pts * 0.6; this.merge(w.flags, this.observe(dist(w.ped.x, w.ped.z, pl.x, pl.z), {})); return; }
    if (type === 'theft') { const w = cand.find((p) => !p._wit && p._st !== 'clerk' && p._st !== 'fight' && sim.env.los(p.x, p.z, pl.x, pl.z, p.y + 1.5, pl.y + 1.3)); if (w && sim.rng.next() < 0.22 + force) this.addWitness(w, pts, type, x, z); return; } // one roll for the whole street: most quiet thefts go unnoticed
    let n = 0, looks = 0; for (const p of cand) { if (looks++ > 12 || n >= 1) break; const busy = p._wit || p._st === 'clerk' || p._st === 'fight'; if (busy || !sim.env.los(p.x, p.z, pl.x, pl.z, p.y + 1.5, pl.y + 1.3)) continue; const chance = type === 'brandish' ? 0.25 : 0.92; if (sim.rng.next() > chance) continue; this.addWitness(p, pts, type, x, z); n++; }
    for (const cam of this.cams) if (!cam.broken && dist(cam.x, cam.z, pl.x, pl.z) < 25 && (type === 'robbery' || type === 'kill' || type === 'gunfire')) { const o = this.observe(12, {}); o.cctv = true; this.merge(this.desc, o); this.look(); }
  }
  merge(a, b) { if (b.face) a.face = true; if (b.outfit) a.outfit = b.outfit; if (b.vehicle !== null) { a.vehicle = b.vehicle; a.vcol = b.vcol; a.vmodel = b.vmodel; } if (b.weapon) a.weapon = b.weapon; if (b.partner) a.partner = true; if (b.cctv) a.cctv = true; }
  addWitness(p, pts, type, x, z, flags = null) { const sim = this.sim, pl = sim.state.player, w = { ped: p, left: sim.rng.range(4.2, 9.5), points: pts, type, flags: flags ?? this.observe(dist(p.x, p.z, pl.x, pl.z), {}), x: flags ? x : pl.x, z: flags ? z : pl.z, done: false }; this.wits.push(w); sim.peds.phone(p, w); sim.emit('witness', { ped: p.id, x: p.x, y: p.y, z: p.z, left: w.left }); return w; }
  stopWitness(p) { const w = p._wit; if (!w || w.done) return; w.done = true; p._wit = null; this.sim.emit('witnessStopped', { ped: p.id, x: p.x, y: p.y, z: p.z }); }
  /** A gun levelled at people. */
  brandish(p) { if (this.sim.state.player.weapon !== 'fists') this.crime('brandish', p.x, p.z); }
  /** Direct alert (store alarm). */
  alarm(x, z, pts = POINTS.alarm, flags = null) { this.lkp.x = x; this.lkp.z = z; if (flags) this.learn(flags); this.add(pts, 'alarm'); }

  // ---- stars ------------------------------------------------------------------------------------
  add(pts, why) {
    const W = this.W, sim = this.sim; if (!this.enabled) return; if (W.stars === 0) this.points = 0; const was = this.points; this.points = Math.min(560, was + pts * sim.diff.heat); if (sim.live && W.stars === 2 && was < NEED[3] && (why === 'hitrun' || why === 'runover' || why === 'theft' || (why === 'assault' && sim.playerVehicle))) /* dents and knocks on the run do not bring a third star; shooting, killing and ramming police do */ this.points = Math.max(was, Math.min(this.points, NEED[3] - 1)); if (pts >= 9 && this.points < NEED[1]) this.points = NEED[1]; this.raise(why); }
  /** Turn points into stars. */
  raise(why) {
    const W = this.W, sim = this.sim; let s = 0; while (s < this.maxStars && this.points >= NEED[s + 1]) s++;
    W.heat = s >= 6 ? 1 : clamp((this.points - NEED[s]) / (NEED[s + 1] - NEED[s]), 0, 1); if (s > W.stars) { const f = W.stars; W.stars = s; sim.stats.maxStars = Math.max(sim.stats.maxStars, s); sim.emit('stars', { from: f, to: s, why }); if (f === 0) { this._call = why; this.sightT = 99; this.reach = 0; this.spawnT = s >= 3 ? 1.5 : 5; this.petty = 0; this.blockT = 22; this.setState('grey'); this.lkp.x = sim.state.player.x; this.lkp.z = sim.state.player.z; } this.area(); this.resetTimer(); }
  }
  setStars(n, known = true) { if (n <= 0) return this.clearAll(); this.points = NEED[n]; if (this.W.stars > n) this.W.stars = 0; if (known) this.learn(this.observe(10, {})); this.raise('script'); }
  area() { const W = this.W, r = AREA[W.stars]; W.searchArea ??= { x: 0, z: 0, r: 0, inner: 0 }; W.searchArea.x = this.lkp.x; W.searchArea.z = this.lkp.z; W.searchArea.r = r; W.searchArea.inner = r * 0.5; }
  resetTimer() { const W = this.W; W.timerMax = ESCAPE[W.stars] * this.sim.diff.escape; W.timer = W.timerMax; }
  /** An officer has eyes on the suspect. */
  seen() { const p = this.sim.state.player; this.lkh = Math.abs(p.speed) > 2 ? headingOf(p.vx, p.vz) : undefined; this.sightT = 0; this.lkp.x = p.x; this.lkp.z = p.z; this.W.hidden = p.hidden = false; }
  clearAll() { const W = this.W; W.stars = 0; this.points = 0; W.heat = 0; W.zones.length = 0; W.searchArea = null; this.desc = this.blank(); this.look(); this.setState('clear'); W.timer = W.timerMax = 0; W.hidden = true; this.arrest = 0; for (const w of this.wits) { w.done = true; } this.dismiss(); }
  escape() {
    const W = this.W, s = W.stars, i = this.sim.state.protagonists.indexOf(this.sim.state.player); W.zones.push({ x: this.lkp.x, z: this.lkp.z, r: Math.min(260, AREA[s]), stars: s, left: ZONE_MIN[s] * 60, total: ZONE_MIN[s] * 60, who: i, _desc: this.desc, _pts: this.points }); if (W.zones.length > 5) W.zones.shift(); W.stars = 0; W.heat = 0; this.points = 0; W.searchArea = null; W.timer = W.timerMax = 0; this.desc = this.blank(); this.look(); this.setState('clear'); this.sim.emit('wantedClear', { zone: true }); this.sim.stat('escapes'); this.dismiss();
  }
  /** Each protagonist keeps an own record. */
  swap(a, b) { const P = this.sim.state.protagonists; this.saved[P.indexOf(a)] = this.desc; this.desc = this.saved[P.indexOf(b)] ?? this.blank(); }
  dismiss() { for (const u of this.units) u.state = 'leave'; for (const o of this.officers) { o._cop.state = 'leave'; o.anim = 'walk'; } this.surr = false; }

  // ---- sight ------------------------------------------------------------------------------------
  sees(x, z, h, y, range, fov) {
    const p = this.sim.state.player, d = dist(x, z, p.x, p.z), k = (p.crouch ? 0.7 : 1) * (this.sim.night ? 0.85 : 1); if (d > range * k) return false; if (d > 9 && fov < 3 && Math.abs(wrap(headingOf(p.x - x, p.z - z) - h)) > fov) return false; return this.sim.env.los(x, z, p.x, p.z, y + 1.5, p.y + 1.3);
  }
  copSees() { // slow path, used when a crime happens
    for (const u of this.units) if (!u.v._gone && !u.v.wreck && this.sees(u.v.x, u.v.z, u.v.heading, u.v.y, 60, 1.4)) return true; for (const v of this.patrols) if (this.sees(v.x, v.z, v.heading, v.y, 60, 1.4)) return true; for (const o of this.officers) if (o._st !== 'dead' && this.sees(o.x, o.z, o.heading, o.y, 60, 1.6)) return true; return false;
  }
  scan() { // staggered: a few rays per step
    const T = this.tick, sim = this.sim, pl = sim.state.player; let near = this._near ?? 1e9; if (T % 10 === 0) { this.nearCop = near; near = 1e9; this.eye = this._eye ?? 0; this._eye = 0; }
    const look = (x, z, h, y, r, f, id) => { const d = dist(x, z, pl.x, pl.z); if (d < near) near = d; if ((T + id) % 10 === 0 && this.sees(x, z, h, y, r, f)) { this._eye = 1; this.eye = 1; if (d < 30) this.close = T; return true; } return false; };
    for (let i = 0; i < this.units.length; i++) { const u = this.units[i], v = u.v; if (!v.wreck && u.crew > 0) u.sees = look(v.x, v.z, v.heading, v.y, 85, 1.3, i * 3) || ((T + i * 3) % 10 !== 0 && u.sees); else u.sees = false; }
    for (let i = 0; i < this.patrols.length; i++) { const v = this.patrols[i]; look(v.x, v.z, v.heading, v.y, 60, 1.2, i * 3 + 1); }
    for (let i = 0; i < this.officers.length; i++) { const o = this.officers[i]; if (o._st !== 'dead' && o._st !== 'down') { const c = o._cop; c.sees = look(o.x, o.z, o.heading, o.y, 70, 1.5, i * 3 + 2) || ((T + i * 3 + 2) % 10 !== 0 && c.sees); } }
    if (this.heli && this.W.stars) { const h = this.heli; if (dist(h.x, h.z, pl.x, pl.z) < 130 && T % 10 === 5 && sim.env.ray(h.x, h.z, pl.x, pl.z, h.y, pl.y + 1 - h.y) > 1) { this._eye = 1; this.eye = 1; h.lock = true; } else if (T % 10 === 5) h.lock = false; }
    this._near = near; return this.eye;
  }

  // ---- main update ------------------------------------------------------------------------------
  step(dt, inp) {
    const W = this.W, sim = this.sim, p = sim.state.player; this.tick++; if (!this.enabled) { W.hidden = true; return; } if (this.tick % 10 === 0) this.look();
    for (let i = this.wits.length - 1; i >= 0; i--) { const w = this.wits[i]; if (!w.done && (w.ped._gone || w.ped._st !== 'call')) w.done = true; if (w.done) { removeAt(this.wits, i); continue; } w.left -= dt; if (w.left <= 0) { w.done = true; w.ped._wit = null; this.lkp.x = w.x; this.lkp.z = w.z; const f = W.stars; this.learn(w.flags); this.add(w.points, w.type); if (f === 0) { this.lkp.x = w.x; this.lkp.z = w.z; this.area(); } sim.emit('report', { x: w.x, z: w.z }); } }
    for (let i = W.zones.length - 1; i >= 0; i--) { const z = W.zones[i]; if ((z.left -= dt) <= 0) W.zones.splice(i, 1); } p.notoriety = Math.max(0, p.notoriety - dt / 2400);
    const down = p.mode === 'dead' || p.mode === 'busted', eye = !down && this.scan(); if (this._call) { const c = this._call; this._call = null; if (W.stars) sim.street?.radio('call', c); } if (W.stars > 0 && this.sightT < 0.5 && this.tick % 60 === 0 && sim.street && (!this._told || sim.t - sim.street.radioT > 24)) { this._told = true; sim.street.radio('seen'); } if (this.sightT > 3) this._told = false; if (W.stars > 0 && !down) this.wanted(eye, dt, inp); else if (!down) this.calm(eye, dt);
    W.hidden = !(this.sightT < 0.5 && W.stars > 0); p.hidden = W.hidden; this.force(dt); this.moveUnits(dt); this.moveOfficers(dt, inp); this.moveHeli(dt); this.barricades();
  }
  wanted(eye, dt, inp) {
    const W = this.W, sim = this.sim, p = sim.state.player; if (inp.surrender) { this.surr = !this.surr; } if (this.surr) { p.anim = 'handsup'; if (Math.abs(p.speed) > 2.5 || inp.attack) this.surr = false; }
    if (eye && (this.sightT < 3 || this.matches() || W.stars >= 6 || (p.speed > 14 && p.vehicle !== null && this.nearCop < 30) || (this.nearCop < 7 && !p.mask))) { this.learn(this.observe(this.nearCop, {})); this.seen(); } else this.sightT += dt;
    if (this.sightT < 1.6) { const D = this.desc; this.setState(D.face || D.outfit ? 'identified' : 'unknown'); this.area(); this.resetTimer(); if (W.stars === 1 && p.vehicle !== null && p.speed > 7) { this.petty += dt; if (this.petty > 55 && !sim.live) this.escape(); } } // nobody chases a dented bumper across town
    else {
      if ((W.stars >= 3 || (sim.live && W.stars === 2 && sim.playerVehicle && W.searchArea && dist(p.x, p.z, W.searchArea.x, W.searchArea.z) < W.searchArea.r + 150 && Math.abs(sim.playerVehicle.speed) > 8 /* a car making off through the searched streets, not one parked or well away */)) && W.state === 'grey' && !this.reach && this.tick % (W.stars === 2 ? 240 : 120) === 0 && this.sighted()) { this.lkp.x = p.x; this.lkp.z = p.z; for (const u of this.units) if (u.state === 'go') u.rt = 0; this.area(); this.resetTimer(); }
      if (W.state !== 'grey' || this.reach) this.setState('search'); const a = W.searchArea, out = dist(p.x, p.z, a.x, a.z) > a.r; W.outside = out; W.timer -= dt * (out ? 1 : 0.35) * (this.anyKnown() && !this.descFits() ? 1.6 : 1);
      if (W.stars >= 6) W.timer = Math.max(W.timer, 1); if (W.timer <= 0) this.escape();
    }
  }
  /** Before the first patrol has arrived: does anyone on the street see the suspect go by (and phone it in)? */
  sighted() { const sim = this.sim, p = sim.state.player, H = sim.peds.hash, c = H.query(p.x, p.z, 45); for (let i = 0; i < c; i++) { const o = H.out[i]; if (o.kind === 'civ' && o._st !== 'dead' && o._st !== 'down' && sim.env.los(o.x, o.z, p.x, p.z, o.y + 1.5, p.y + 1.3)) return true; } return false; }
  descFits() { const K = this.W.known, v = this.sim.playerVehicle; return v ? K.vehicle || K.face : K.face || K.outfit; }
  calm(eye, dt) { // no stars: heat zones
    const W = this.W, p = this.sim.state.player, me = this.sim.state.protagonists.indexOf(p); let z = null; for (const q of W.zones) if (q.who === me && dist(q.x, q.z, p.x, p.z) < q.r) z = q; this.zone = z; if (!z) { this.setState('clear'); this.recog = 0; return; }
    const D = z._desc, v = this.sim.playerVehicle, fits = v ? D.vehicle === v.id && D.vcol === v.color : (D.face && !p.mask) || D.outfit === p.outfit.id; this.setState(fits ? 'heat' : 'heatHollow'); W.known.face = D.face && !p.mask; W.known.outfit = D.outfit === p.outfit.id; W.known.vehicle = D.vehicle !== null && (!v || (v.id === D.vehicle && v.color === D.vcol));
    if (eye && fits && this.nearCop < 45) { this.recog += dt; if (this.recog > 0.9) { this.recog = 0; this.desc = D; const s = z.stars; removeOf(W.zones, z); this.sim.emit('recognised', { stars: s }); this.points = Math.max(z._pts, NEED[s]); this.raise('recognised'); this.seen(); this.look(); } } else this.recog = Math.max(0, this.recog - dt);
  }

  // ---- response force ---------------------------------------------------------------------------
  spawnUnit(type, tx, tz, min, max) {
    const sim = this.sim, net = sim.net, E = sim.traffic.edges, r = sim.rng, q = sim.state.player, cut = this.W.stars >= 3 && q.vehicle !== null && Math.abs(q.speed) > 7; if (!E.length) return null;
    for (let k = 0, tries = 0; k < (cut ? 60 : 30) && tries < 4; k++) {
      const e = E[r.int(E.length)]; if (net.cls[e] > 5 || net.g.edgeLen[e] < 20) continue; const p = net.lane(e, net.lanes(e) - 1); if (p.stale) continue; const m = { seg: 0 }; p.at(p.len * 0.5, m); const d = dist(m.px, m.pz, tx, tz), dp = dist(m.px, m.pz, sim.state.player.x, sim.state.player.z); if (d < min || d > max || dp > 340 || (cut && k < 45 && (m.px - q.x) * q.vx + (m.pz - q.z) * q.vz < 0.45 * dp * Math.abs(q.speed)) /* a fast car is met from ahead: nobody catches it from behind through traffic */ || sim.visible(m.px, m.pz, dp, 160) || !sim.env.ready(m.px, m.pz)) continue;
      let ok = true; const H = sim.vehicles.hash, c = H.query(m.px, m.pz, 9); if (c) ok = false; if (!ok) continue; if (!net.nearest(tx, tz, 120, _n, null, 6)) return null; tries++; if (!net.route(e, _n.edge, this._rt ?? (this._rt = []), 6000, true) || this.len(this._rt) > d * 2.6 + 150) continue;
      const v = sim.vehicles.create(type, m.px, m.pz, m.ph, m.py); return this.enlist(v, type === 'armored' ? 4 : 2);
    } return null;
  }
  len(R) { let l = 0; for (const e of R) l += this.sim.net.g.edgeLen[e]; return l; }
  enlist(v, crew) { v._cop = { v }; v._force = true; v._mode = LOOSE; v.driver = 'cop'; v.occupants = crew; v.color = v.type === 'armored' ? 0x2b3440 : 0xf4f6f8; v.siren = true; v.lights = true; v._assist = 1.2; const u = { v, crew, max: crew, state: 'go', drv: resetDrive(null), rt: 0, gx: 0, gz: 0, sees: false, idle: 0, wps: [], arrived: false, stop: 0, out: 0 }; v._cop = u; this.units.push(u); return u; }
  force(dt) {
    const W = this.W, sim = this.sim, p = sim.state.player, s = W.stars; this.spawnT -= dt; this.blockT -= dt;
    for (let i = this.units.length - 1; i >= 0; i--) { const u = this.units[i], v = u.v, d = dist(v.x, v.z, p.x, p.z), vis = sim.visible(v.x, v.z, d, 260); if (v._gone) { removeAt(this.units, i); continue; } if (v.wreck || v._sunk || u.crew + u.out <= 0) { u.dead = true; v.siren = false; if (!v.wreck && v.driver === 'cop') v.driver = null; removeAt(this.units, i); this.husks ??= []; this.husks.push(v); continue; } if (d > 420 || (!vis && ((u.state === 'leave' && d > 70) || (d > (u.state === 'go' && !u.arrived ? 340 : 250) /* sent from up to 290 m away: it has to get here first */ && s > 0) || (sim.live && s >= 3 && d > 100 && u.state === 'go' && !u.out && Math.abs(p.speed) > 7 && (v.x - p.x) * p.vx + (v.z - p.z) * p.vz < 0 && this.relieve(s)) /* hopelessly behind: gone once another car has taken over from ahead */ || (u.stuck > 9 && d > 60)))) { if (s >= 3 && u.state !== 'leave') this.spawnT = Math.min(this.spawnT, 0.8); this.recall(u); sim.vehicles.remove(v); removeAt(this.units, i); } }
    if (this.husks) for (let i = this.husks.length - 1; i >= 0; i--) { const v = this.husks[i], d = dist(v.x, v.z, p.x, p.z); if (v._gone || v.driver === 'player') { this.husks.splice(i, 1); continue; } if (d > 150 && !sim.visible(v.x, v.z, d, 260)) { sim.vehicles.remove(v); this.husks.splice(i, 1); } }
    if (s > 0 && this.spawnT <= 0) {
      const act = this.active(); let want = UNITS[s] - (this.maxStars < 6 && s > 1 ? 1 : 0) - (sim.live && s === 2 ? 1 : 0); /* the first missions go easy */ if (s === 1 && this.sightT > 90) want = 1; if (act < want) { const arm = s >= 4 && !this.units.some((u) => u.v.type === 'armored' && u.state !== 'leave'); const u = this.spawnUnit(arm ? 'armored' : 'police', this.lkp.x, this.lkp.z, s >= 3 ? 90 : 140, s >= 3 ? 210 : 290); this.spawnT = u ? (s >= 3 && act < 2 ? 1.5 : [0, 8, 6, 5, 4, 3, 2][s]) / sim.diff.police : 0.4; } else this.spawnT = 1;
    }
    // ambient patrols drive in ordinary traffic and become units when needed
    if ((this.patrolT -= dt) <= 0) { this.patrolT = 1; const L = this.patrols; for (let i = L.length - 1; i >= 0; i--) { const v = L[i]; if (v._gone || !v._npc) removeAt(L, i); } const want = this.zone ? 2 : 1; if (L.length < want && s === 0 && !sim.noPatrol) { for (const n of sim.traffic.cars) { const v = n.v, d = dist(v.x, v.z, p.x, p.z); if (v._mission || n.state !== 'rail' || !['sedan', 'suv', 'taxi'].includes(v.type) || d < 110 || sim.visible(v.x, v.z, d, 220)) continue; v.type = 'police'; v._t = sim.vehicles.types.police; v.color = 0xf4f6f8; v._patrol = v._force = true; L.push(v); break; } }
      if (s > 0) for (let i = L.length - 1; i >= 0; i--) { const v = L[i]; if (dist(v.x, v.z, this.lkp.x, this.lkp.z) < 240 && this.active() < UNITS[s] - (sim.live && s === 2 ? 1 : 0)) { sim.traffic.detach(v); removeAt(L, i); const u = this.enlist(v, 2); this.spawnT = Math.max(this.spawnT, 3); void u; } } }
    if (s >= 3 && !this.heli) { const a = sim.rng.range(0, 6.28); this.heli = sim.state.heli = { x: this.lkp.x + Math.sin(a) * 420, y: 70, z: this.lkp.z + Math.cos(a) * 420, heading: 0, spotX: this.lkp.x, spotZ: this.lkp.z, lock: false, vx: 0, vz: 0, rotor: 0 }; }
    if (s >= 3 && this.blockT <= 0 && p.vehicle !== null && p.speed > 9 && this.sightT < 6) this.blockT = this.roadblock(s) ? 50 - s * 6 : 2;
    const B = sim.state.blocks; for (let i = B.length - 1; i >= 0; i--) { const d = dist(B[i].x, B[i].z, p.x, p.z); if (d > 330 || (s < 3 && d > 60 && !sim.visible(B[i].x, B[i].z, d, 300))) removeAt(B, i); }
  }
  relieve(s) { if (this.relT > this.sim.t) return false; this.relT = this.sim.t + 0.7; return this.active() <= UNITS[s] && !!this.spawnUnit('police', this.lkp.x, this.lkp.z, 60, 230); }
  /** Where the suspect will be if they keep to their street, from where they were last seen: [x, z, metres on, ...]. */
  ahead() {
    if (this._ahT === this.sim.tick) return this._ah; this._ahT = this.sim.tick; const L = (this._ah ??= []), net = this.sim.net, p = this.sim.state.player; L.length = 0; if (!net.nearest(this.lkp.x, this.lkp.z, 20, _n, headingOf(p.vx, p.vz), 5, null, p.y)) return L;
    let e = _n.edge, run = -Math.hypot(net.nx[net.g.edgeFrom[e]] - this.lkp.x, net.nz[net.g.edgeFrom[e]] - this.lkp.z); for (let k = 0; k < 24 && run < 330; k++) { run += net.g.edgeLen[e]; const n = net.g.edgeTo[e]; if (run > 25) L.push(net.nx[n], net.nz[n], run); let best = -1, ba = 9; const h = this.endH(e, 1); for (const q of net.next(e)) { const a = Math.abs(wrap(this.endH(q, 0) - h)) + net.cls[q] * 0.08; if (a < ba) { ba = a; best = q; } } if (best < 0) break; e = best; } return L;
  }
  /** The first crossing this car can reach before the suspect does, or null. */
  cutOff(v, sp) { const L = this.ahead(); for (let k = 0; k < L.length; k += 3) { const t = (dist(v.x, v.z, L[k], L[k + 1]) * 1.35) / 15; if (t < L[k + 2] / sp + 1.5) { _q.x = L[k]; _q.z = L[k + 1]; return _q; } } return null; }
  active() { let n = 0; for (const u of this.units) if (u.state !== 'leave' && u.state !== 'block') n++; return n; }
  recall(u) { for (let i = this.officers.length - 1; i >= 0; i--) { const o = this.officers[i]; if (o._cop.u === u && o._st !== 'dead') { this.sim.peds.remove(o); removeAt(this.officers, i); } } }
  /** Two cars across the road the player is about to take; barricades from five stars. */
  roadblock(s) {
    const sim = this.sim, net = sim.net, p = sim.state.player; if (this.units.filter((u) => u.state === 'block').length >= 4 || !net.nearest(p.x, p.z, 20, _n, p.heading, 5, null, p.y)) return false; let e = _n.edge, run = -20; for (let k = 0; k < 30 && run < 190; k++) { run += net.g.edgeLen[e]; let best = -1, ba = 9; const h = this.endH(e, 1); for (const q of net.next(e)) { const a = Math.abs(wrap(this.endH(q, 0) - h)) + net.cls[q] * 0.08; if (a < ba) { ba = a; best = q; } } if (best < 0) return false; if (run > 120 && net.g.edgeLen[best] > 26 && net.g.edgeLevel[best] === 0) { e = best; break; } e = best; } if (run < 110) return false;
    const m = { seg: 0 }, n = net.lanes(e), path = net.lane(e, 0); if (path.stale) return false; path.at(path.len * 0.5, m); const d = dist(m.px, m.pz, p.x, p.z); if (d < 90 || (sim.visible(m.px, m.pz, d, 170) && sim.env.los(p.x, p.z, m.px, m.pz, p.y + 2, m.py + 1.5)) || d > 300) return false;
    const off = -net.laneOffset(e, 0), hr = net.sd > 0 ? net.halfR(e) : net.halfL(e), hl = net.sd > 0 ? net.halfL(e) : net.halfR(e), cx = m.px + Math.cos(m.ph) * off, cz = m.pz + Math.sin(m.ph) * off; let made = 0; for (const o of n > 1 || net.oneway(e) ? [-hl * 0.45, hr * 0.5] : [-hl * 0.5, hr * 0.5]) { const x = cx + Math.cos(m.ph) * o, z = cz + Math.sin(m.ph) * o; if (sim.vehicles.hash.query(x, z, 6) || sim.env.inside(x, z)) continue; const v = sim.vehicles.create('police', x, z, wrap(m.ph + 1.3), m.py), u = this.enlist(v, 1); u.state = 'block'; v._stay = true; made++; this.deploy(u, 1, x - Math.sin(m.ph) * -3, z + Math.cos(m.ph) * -3); }
    if (s >= 5) for (let o = -hl + 1.2; o < hr; o += 2.6) sim.state.blocks.push({ id: sim.nextId++, x: cx + Math.cos(m.ph) * o - Math.sin(m.ph) * 9, y: m.py, z: cz + Math.sin(m.ph) * o + Math.cos(m.ph) * 9, heading: m.ph, w: 2.3 }); if (made) sim.emit('roadblock', { x: cx, z: cz }); return made > 0;
  }
  endH(e, end) { const g = this.sim.net.geom(e), n = g.length; return end ? headingOf(g[n - 2] - g[n - 4], g[n - 1] - g[n - 3]) : headingOf(g[2] - g[0], g[3] - g[1]); }
  barricades() { const B = this.sim.state.blocks, v = this.sim.playerVehicle; if (!B.length || !v) return; for (let i = B.length - 1; i >= 0; i--) if (dist(B[i].x, B[i].z, v.x, v.z) < 2.2 && Math.abs(v.speed) > 1) { v.vx *= 0.72; v.vz *= 0.72; this.sim.vehicles.damage(v, 45, null); this.sim.emit('crash', { x: B[i].x, y: B[i].y, z: B[i].z, force: 0.5, what: 'barricade', vehicle: v.id, player: true }); removeAt(B, i); } }

  moveUnits(dt) {
    const sim = this.sim, net = sim.net, p = sim.state.player, W = this.W, car = sim.playerVehicle, spot = this.sightT < 1.6 && W.stars > 0;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i], v = u.v; if (u.crew <= 0 || v.driver !== 'cop' || u.state === 'block') { v._thr = 0; v._str = 0; v._brk = v.driver === 'cop' || !v.driver ? 1 : v._brk; if (v.driver !== 'player') v._stay = true; if (u.state === 'block' && W.stars === 0) { u.state = 'leave'; } continue; }
      const d = dist(v.x, v.z, p.x, p.z); if (Math.abs(v.speed) < 0.8 && u.state === 'go') u.stuck = (u.stuck ?? 0) + dt; else u.stuck = Math.max(0, (u.stuck ?? 0) - dt * 2);
      if (u.state === 'leave') { v.siren = false; if ((u.rt -= dt) < 0 || u.drv.left < 12) { u.rt = 8; this.wander(u); } drivePath(sim, v, u.drv, 12, dt); continue; }
      if ((sim.tick + i * 5) % 15 === 0) sim.traffic.giveWay(v);
      v.siren = true; const slow = Math.abs(p.speed) < 2.2, direct = spot && u.sees && d < 45;
      if (spot && slow && d < 17 + i * 2.5 && Math.abs(p.y - v.y) < 3) { v._thr = 0; v._brk = 1; v._stay = true; v._str *= 0.9; if (Math.abs(v.speed) < 3 && this.officers.length < 12) this.deploy(u, u.crew); continue; }
      if (direct && car) { // close pursuit: alternate ramming the rear quarter with drawing alongside to box in
        const f = Math.sin(car.heading), g = -Math.cos(car.heading), rx = Math.cos(car.heading), rz = Math.sin(car.heading), role = i % 3, sd = i & 1 ? 1 : -1, lead = clamp(d / 22, 0.1, 1.1); let ax, az, sp = 60;
        if (W.stars < 2 || (W.stars === 2 && role)) { const back = 9 + role * 5; ax = -back * f; az = -back * g; sp = Math.max(8, car.speed + (d - back - 2) * 0.8); } else if (role === 0) { ax = -car._t.length * 0.42 * f + rx * sd * 0.9; az = -car._t.length * 0.42 * g + rz * sd * 0.9; sp = Math.max(10, Math.min(24 + W.stars * 4, Math.abs(car.speed) + 3 + W.stars)); } else { const k = role === 1 ? 5.5 : 1.5; ax = f * k + rx * sd * 2.4; az = g * k + rz * sd * 2.4; sp = Math.max(9, Math.min(24 + W.stars * 4, Math.abs(car.speed) + 3)); }
        const P = u.drv.pts; P.length = 4; P[0] = v.x; P[1] = v.z; P[2] = car.x + car.vx * lead * 0.5 + ax; P[3] = car.z + car.vz * lead * 0.5 + az; const L = Math.hypot(P[2] - v.x, P[3] - v.z) || 1; P[4] = P[2] + ((P[2] - v.x) / L) * 25; P[5] = P[3] + ((P[3] - v.z) / L) * 25; u.drv.i = 0; u.rt = 0; u.opt ??= { grip: 0.8, through: true, ram: true, avoid: true, ignore: null, pushy: true }; u.opt.ignore = W.stars >= 2 ? car : null; u.opt.ram = W.stars >= 2; drivePath(sim, v, u.drv, sp, dt, u.opt); continue;
      }
      // otherwise by road to where the suspect was last known to be, then sweep the area
      if ((u.rt -= dt) <= 0) {
        u.rt = spot ? 1.1 + i * 0.13 : 4; let gx = this.lkp.x, gz = this.lkp.z; if (!spot && u.arrived) { const a = sim.rng.range(0, 6.28), r = Math.min(260, W.searchArea ? W.searchArea.r : 90) * Math.sqrt(sim.rng.next()); gx += Math.sin(a) * r; gz += Math.cos(a) * r; u.rt = 14; } else if (spot && car && Math.abs(car.speed) > 7 && W.stars >= 3) { const c = this.cutOff(v, Math.abs(car.speed)); if (c) { gx = c.x; gz = c.z; } } else if (spot && car && i % 3 === 1) { gx += car.vx * 2.5; gz += car.vz * 2.5; }
        u.gx = gx; u.gz = gz; this.path(u, gx, gz);
      }
      const dl = dist(v.x, v.z, this.lkp.x, this.lkp.z); if (dl < 14 && !spot) { u.arrived = true; this.reach = 1; } if (spot) { u.arrived = false; this.reach = 1; } if (!spot && u.arrived && u.drv.left < 8) u.rt = Math.min(u.rt, 0.5);
      const at = drivePath(sim, v, u.drv, spot ? 22 + W.stars * 3 : u.arrived ? 11 : 30, dt, u.ropt ??= { grip: 0.75, brake: 0.65, pushy: true, siren: true }); if (at < 5 && !spot && !u.arrived) u.arrived = true;
      if (!spot && u.arrived && u.crew > 1 && this.officers.length < 6 && dl < 16 && Math.abs(v.speed) < 4 && (u.dep ?? 0) < sim.t) { u.dep = sim.t + 40; this.deploy(u, 1); }
    }
  }
  path(u, x, z) { const net = this.sim.net, v = u.v; if (!net.nearest(v.x, v.z, 40, _n, v.heading, 6, null, v.y)) { u.drv.pts.length = 0; u.drv.pts.push(v.x, v.z, x, z); u.drv.i = 0; return false; } const a = _n.edge; if (!net.nearest(x, z, 160, _n, null, 6, null, this.sim.state.player.y)) return false; const b = _n.edge, ex = _n.x, ez = _n.z, R = (this._rt ??= []); if (!net.route(a, b, R, 5000, true)) return false; if (net.g.edgeReverse[a] === R[1]) R.shift(); net.lanePoints(R, u.drv.pts); const P = u.drv.pts; let bi = 0, bd = 1e18; for (let k = Math.max(0, P.length - 80); k < P.length; k += 2) { const q = (P[k] - ex) ** 2 + (P[k + 1] - ez) ** 2; if (q < bd) { bd = q; bi = k; } } P.length = bi + 2; P.push(ex, ez); u.drv.i = 0; let q = 1e18; for (let k = 0; k < Math.min(P.length, 60); k += 2) { const w = (P[k] - v.x) ** 2 + (P[k + 1] - v.z) ** 2; if (w < q) { q = w; u.drv.i = Math.max(0, k / 2 - 1); } } return true; }
  wander(u) { const net = this.sim.net, v = u.v; if (!net.nearest(v.x, v.z, 40, _n, v.heading, 6, null, v.y)) return; const R = (this._rt ??= []); R.length = 0; let e = _n.edge; for (let k = 0; k < 9; k++) { R.push(e); const nx = net.next(e); if (!nx.length) break; e = nx[this.sim.rng.int(nx.length)]; } net.lanePoints(R, u.drv.pts); u.drv.i = 0; }

  deploy(u, n, x, z) { const sim = this.sim, v = u.v; for (let k = 0; k < n && u.crew > 0; k++) { const s = k & 1 ? 1 : -1, L = v._t.width / 2 + 0.6, f = k > 1 ? -1.4 : 0.3; let ox = x ?? v.x + Math.cos(v.heading) * L * s + Math.sin(v.heading) * f, oz = z ?? v.z + Math.sin(v.heading) * L * s - Math.cos(v.heading) * f; if (sim.env.inside(ox, oz)) { ox = v.x - Math.cos(v.heading) * L * s; oz = v.z - Math.sin(v.heading) * L * s; } const o = sim.peds.create(ox, oz, v.y, 'cop'); o.heading = v.heading; o._keep = true; o._st = 'cop'; o._w = null; o._cop = { u, state: 'chase', sees: true, cool: sim.rng.range(0.5, 1.2), hold: 0, burst: 0, side: s, wx: 0, wz: 0, wt: 0 }; o.look = 1000 + sim.rng.int(6); if (v.type === 'armored') o.health = 220; u.crew--; u.out++; this.officers.push(o); } v.occupants = u.crew; if (u.crew <= 0) { v.driver = u.v.driver === 'player' ? 'player' : null; } sim.emit('officersOut', { vehicle: v.id }); }
  moveOfficers(dt, inp) {
    { const q = this.sim.state.player, w = q.weapons[q.slot]; if (this.sim.live && q.vehicle === null && w && w.kind !== 'melee' && q.weapon !== 'fists' && (q.aiming || q.cover)) this.gunT = this.sim.t; } // an armed suspect behind something: nobody walks up to that
    const sim = this.sim, p = sim.state.player, W = this.W, O = this.officers, peds = sim.peds, car = sim.playerVehicle, spot = this.sightT < 1.6 && W.stars > 0, lethal = !this.surr && (W.stars >= 3 || (W.stars >= 2 && sim.t - (this.gunT ?? -99) < 12) || (W.stars >= 2 && sim.t - (this.last.gunfire ?? -99) < 20) || sim.t - Math.max(this.last.copshot ?? -99, this.last.copkill ?? -99) < 25 || (p.aiming && p.weapon !== 'fists' && !car) || p.notoriety > 0.85 || this.fleeT > 5); this.fleeT = sim.live && spot && !car && W.stars >= 2 && p.speed > 3.5 ? (this.fleeT ?? 0) + dt : Math.max(0, (this.fleeT ?? 0) - dt * 0.7); this.pinT = car && spot && Math.abs(car.speed) < 1.2 ? (this.pinT ?? 0) + dt : Math.max(0, (this.pinT ?? 0) - dt * 3); if (car && spot && sim.live && dist(car.x, car.z, this.pinX ?? 1e9, this.pinZ ?? 0) < 7) this.boxT += dt; else { this.boxT = 0; this.pinX = car ? car.x : 1e9; this.pinZ = car ? car.z : 0; } const pinned = (this.pinT > 3 || this.boxT > 7) && W.stars <= 3; /* rocking to and fro is not getting away */ /* wedged: they come to the door */ let hold = false; this.lethal = lethal;
    for (let i = O.length - 1; i >= 0; i--) {
      const o = O[i], c = o._cop, u = c.u, d = dist(o.x, o.z, p.x, p.z); if (o._gone) { removeAt(O, i); continue; }
      if (o._st === 'dead') { if (!c.lost) { c.lost = true; u.out--; } if (sim.t - o._dead > 50 && (d > 90 || !sim.visible(o.x, o.z, d, 120))) { peds.remove(o); removeAt(O, i); } continue; } if (o._st === 'down' || o._st === 'scripted') { if (o._st === 'scripted') o._st = 'cop'; continue; }
      const cv = u.v, dc = cv._gone ? 1e9 : dist(o.x, o.z, cv.x, cv.z), leave = W.stars === 0, back = !cv._gone && !cv.wreck && cv.driver !== 'player' && (leave || (d > 32 && (car || !spot)) || (car && Math.abs(car.speed) > 9 && d > 14));
      if (back && dc < 45 && u.state !== 'block') { const dd = peds.go(o, cv.x - Math.cos(cv.heading) * (cv._t.width / 2 + 0.5), cv.z - Math.sin(cv.heading) * (cv._t.width / 2 + 0.5), 5.2, dt); o.anim = 'run'; if (dd < 0.7 || (c.wt += dt) > 14) { u.out--; u.crew++; cv.driver = 'cop'; cv.occupants = u.crew; cv._stay = false; cv._mode = LOOSE; cv._sleep = 0; u.rt = 0; peds.remove(o); removeAt(O, i); } continue; }
      if (leave || (d > 120 && !sim.visible(o.x, o.z, d, 200))) { if (d > 70 && !sim.visible(o.x, o.z, d, 200)) { u.out--; peds.remove(o); removeAt(O, i); continue; } if ((c.wt -= dt) < 0) { c.wt = 6; c.wx = o.x + sim.rng.range(-20, 20); c.wz = o.z + sim.rng.range(-20, 20); } peds.go(o, c.wx, c.wz, 1.5, dt); o.anim = o.speed > 0.2 ? 'walk' : 'idle'; continue; }
      if (spot && c.sees) {
        const face = headingOf(p.x - o.x, p.z - o.z); c.cool -= dt;
        if (lethal && d < 45 && !(pinned && u.state !== 'block') && (d > 2.5 || car)) { const want = u.state === 'block' ? 60 : 13 + (o.id % 4) * 3; if (d > want) { peds.go(o, p.x, p.z, 4.6, dt); o.anim = 'run'; } else { o.speed = 0; o.vx = o.vz = 0; o.anim = 'aim'; } o.heading = turnTo(o.heading, face, 8 * dt); if (c.cool <= 0 && d < 42) this.shoot(o, c, d, u.v.type === 'armored'); continue; }
        const reach = car ? car._t.width / 2 + 1.5 : 1.5; if (d > reach) { peds.go(o, p.x, p.z, 5.6, dt); o.anim = 'run'; } else { o.speed = 0; o.vx = o.vz = 0; o.anim = 'aim'; o.heading = turnTo(o.heading, face, 9 * dt); } if (d < reach + 0.6 && Math.abs(p.speed) < (pinned ? 5 : 2.4) && p.mode !== 'swim') hold = true;
      } else if (u.state !== 'block') { if ((c.wt -= dt) < 0) { c.wt = sim.rng.range(5, 9); const a = sim.rng.range(0, 6.28), r = sim.rng.range(4, 45); c.wx = this.lkp.x + Math.sin(a) * r; c.wz = this.lkp.z + Math.cos(a) * r; } peds.go(o, c.wx, c.wz, 2.6, dt); o.anim = o.speed > 0.3 ? 'walk' : 'aim'; if (o.speed < 0.3) o.heading = wrap(o.heading + dt * 0.8); } else { o.anim = 'aim'; o.speed = 0; }
    }
    const need = this.surr ? 0.6 : (sim.live ? 2.5 : sim.loops.done.size === 0 ? 6 : W.stars >= 3 ? 2.6 : 4) * (sim.state.difficulty === 'hard' ? 0.7 : 1); if (hold && !sim.player.sw) { if (this.arrest === 0) sim.emit('arrestStart', {}); this.arrest += dt * (sim.playerVehicle && !this.surr && W.stars <= 2 && Math.max(inp?.throttle || 0, inp?.brake || 0) > 0.3 ? 0.45 : 1); if (this.arrest > need) { this.arrest = 0; sim.player.bust(); } } else this.arrest = Math.max(0, this.arrest - dt * 1.5); W.arrest = clamp(this.arrest / need, 0, 1);
  }
  shoot(o, c, d, heavy) {
    const sim = this.sim, p = sim.state.player, easy = sim.live && this.W.stars <= 2 && p.vehicle === null, /* two stars: they would rather have you alive */ w = heavy ? WEAPONS.rifle : this.W.stars >= 4 ? WEAPONS.smg : WEAPONS.pistol; if (!sim.env.los(o.x, o.z, p.x, p.z, o.y + 1.45, p.y + (p.crouch ? 0.8 : 1.3))) { c.cool = 0.4; return; } if (easy) { const T = (this._turn ??= []); for (let i = T.length - 1; i >= 0; i--) if (sim.t - T[i].t > 1.2 || T[i].o === o) removeAt(T, i); if (T.length >= 2) { c.cool = 0.5; return; } T.push({ o, t: sim.t }); } /* two at a time */ if (++c.burst > (w.semi ? 3 : 6)) { c.burst = 0; c.cool = (sim.rng.range(0.9, 1.9) * (easy ? 2 : 1)) / sim.diff.police; } else c.cool = w.semi ? 0.42 : w.rate * 1.4;
    const mv = Math.min(1, Math.abs(p.speed) / 9), sp = ((easy ? (p.cover ? 0.2 : 0.08) : 0.045) + mv * (p.vehicle !== null ? 0.13 : 0.075) + (p.crouch ? 0.02 : 0)) / sim.diff.police, ty = p.y + (p.vehicle !== null ? 0.8 : p.crouch ? 0.7 : 1.15), yaw = headingOf(p.x - o.x, p.z - o.z), pitch = Math.atan2(ty - (o.y + 1.45), d); sim.emit('gunshot', { x: o.x, y: o.y + 1.45, z: o.z, weapon: heavy ? 'rifle' : 'pistol', by: 'cop' }); fire(sim, w, o.x, o.y + 1.45, o.z, yaw, pitch, sp, 'cop', o, null, easy ? 0.24 : 0.33); if ((this.tick & 31) === 0) sim.noise(o.x, o.z, 40);
  }
  /** Player drags an officer out of the car. */
  jacked(v) { const u = v._cop; if (u && u.crew > 0) this.deploy(u, u.crew); if (u) { removeOf(this.units, u); u.v = v; } v._cop = null; v.siren = false; this.crime('copshot', v.x, v.z); for (const o of this.officers) if (o._cop.u === u) { o._st = 'down'; o._tm = 1.4; o.anim = 'fall'; } }
  rammed(cop, dv) { if (dv > 3) { const pv = this.sim.playerVehicle; const facing = pv ? (pv.vx * Math.sin(headingOf(cop.x - pv.x, cop.z - pv.z)) - pv.vz * Math.cos(headingOf(cop.x - pv.x, cop.z - pv.z))) : 0; if (facing > 4) this.crime('ram', cop.x, cop.z); } }
  onCopDead(o, by) { if (by === 'player') this.crime('copkill', o.x, o.z); }
  moveHeli(dt) {
    const h = this.heli, W = this.W; if (!h) return; const s = W.stars, go = s >= 3, spot = this.sightT < 1.6; if (!go) { h.y += dt * 9; h.vx *= 1 - dt * 0.3; h.vx += Math.sin(h.heading) * 14 * dt; h.vz -= Math.cos(h.heading) * 14 * dt; h.x += h.vx * dt; h.z += h.vz * dt; h.lock = false; if (h.y > 170) { this.heli = this.sim.state.heli = null; } return; }
    const p = this.sim.state.player; h.orb = (h.orb ?? 0) + dt * 0.35; const r = spot ? 28 : 60 + 30 * Math.sin(h.orb * 0.7), tx = (spot ? p.x + p.vx * 1.2 : this.lkp.x) + Math.sin(h.orb) * r, tz = (spot ? p.z + p.vz * 1.2 : this.lkp.z) + Math.cos(h.orb) * r; let ax = (tx - h.x) * 0.5 - h.vx * 0.9, az = (tz - h.z) * 0.5 - h.vz * 0.9; const a = Math.hypot(ax, az), mx = 13; if (a > mx) { ax *= mx / a; az *= mx / a; } h.vx += ax * dt; h.vz += az * dt; const v = Math.hypot(h.vx, h.vz); if (v > 52) { h.vx *= 52 / v; h.vz *= 52 / v; } h.x += h.vx * dt; h.z += h.vz * dt; h.y = approach(h.y, 62, dt * 5); h.heading = turnTo(h.heading, v > 6 ? headingOf(h.vx, h.vz) : headingOf(p.x - h.x, p.z - h.z), dt * 1.6);
    const gx = spot ? p.x : this.lkp.x + Math.sin(this.sim.t * 0.8) * 35, gz = spot ? p.z : this.lkp.z + Math.cos(this.sim.t * 0.63) * 35, k = Math.min(1, dt * 3); h.spotX += (gx - h.spotX) * k; h.spotZ += (gz - h.spotZ) * k; h.rotor = (h.rotor + dt * 38) % 6.283;
  }
}
