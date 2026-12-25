// What makes a cruise interesting in free roam: the police radio, armed strangers, things that happen to other people, things to find.
import { dist, headingOf, clamp, removeOf, hash32 } from './util.js';
import { fromLocal, toLocal } from '../../../core/geo.js';
const WORD = { compact: 'small car', sedan: 'sedan', sports: 'sports car', super: 'supercar', suv: 'SUV', van: 'van', pickup: 'pickup', truck: 'box truck', bus: 'bus', taxi: 'taxi', police: 'patrol car', armored: 'armoured truck', moto: 'motorbike', scooter: 'scooter', boat: 'boat' };
const HUES = [['white', 0xf2efe8], ['black', 0x1c1e22], ['silver', 0x9aa0a6], ['grey', 0x5b6168], ['red', 0xc23b2e], ['blue', 0x2458a6], ['teal', 0x1f7a78], ['yellow', 0xe7b23c], ['orange', 0xf08a5d], ['light blue', 0x7fc8c2], ['pink', 0xd96c8f], ['green', 0x3f5d3a], ['purple', 0x5c2f55]];
export const hue = (c) => { let b = 'grey', d = 1e9; for (const [n, h] of HUES) { let q = 0; for (const s of [16, 8, 0]) q += (((c >> s) & 255) - ((h >> s) & 255)) ** 2; if (q < d) { d = q; b = n; } } return b; };
const CRIME = { theft: 'car theft', carjack: 'a carjacking', assault: 'an assault', hitrun: 'a hit and run', runover: 'a pedestrian struck', gunfire: 'shots fired', brandish: 'a person with a gun', kill: 'a homicide', robbery: 'an armed robbery', alarm: 'a store alarm', copshot: 'shots fired at officers', copkill: 'an officer down', explosion: 'an explosion', ram: 'a patrol car rammed' };
const compass = (h) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][((Math.round((h * 180) / Math.PI / 45) % 8) + 8) % 8];
const KINDS = ['snatch', 'lift', 'crew'];

export class StreetLife {
  constructor(sim) { this.sim = sim; this.armed = []; this.next = 55; this.e = null; this.radioT = -99; this.cells = new Map(); this.idle = 0; this.last = null; this.stole = -1e9; this.jacks = []; this.miss = new Map(); this.combo = 0; this.comboT = 0; this.air = null; this.bumpT = -9; }

  // ---- police radio: only what they know -------------------------------------------------------
  /** why: 'call' (a crime was reported), 'seen', 'lost'. */
  radio(why, crime) {
    const sim = this.sim, P = sim.police, W = sim.state.wanted, D = P.desc, K = W.known; if (!sim.live || (why === 'seen' && sim.t - this.radioT < 14) || (why === 'lost' && sim.t - this.radioT < 1.5)) return; this.radioT = sim.t;
    const street = sim.phone.street(P.lkp.x, P.lkp.z), on = /^a /.test(street) ? 'on a side street' : street === 'the waterfront' ? 'at the waterfront' : 'on ' + street, dir = why !== 'call' && P.lkh !== undefined ? compass(P.lkh) : null, car = K.vehicle && D.vmodel ? { type: WORD[D.vmodel] ?? 'vehicle', color: hue(D.vcol) } : null, o = !car && K.outfit && sim.state.player.outfit.name.toLowerCase();
    const who = car ? `${car.color} ${car.type}` : o ? `on foot, wearing: ${o}` : K.face ? 'suspect known by sight' : 'no description', text = why === 'call' ? `All units, ${CRIME[crime] ?? 'a disturbance'} ${on}. ${car ? 'Look for a ' + who : o ? 'Suspect ' + who : 'No description yet'}.` : why === 'seen' ? `Suspect in sight ${on}, ${who}${dir ? ', heading ' + dir : ''}.` : `Lost visual ${on}. Last seen heading ${dir ?? 'away'}, ${who}. Search the area.`;
    sim.emit('dispatch', { text, why, street, dir, car: car?.type ?? null, color: car?.color ?? null, stars: W.stars });
  }

  // ---- strangers with a gun --------------------------------------------------------------------
  /** About three in a hundred of the brave, decided by who they are. */
  packs(p) { return this.sim.live && p.kind === 'civ' && p._brave > 0.6 && hash32(p.look * 7 + 5) % 100 < 3; }
  draw(p, secs = 18) { if (this.armed.some((a) => a.p === p) || p._st === 'dead') return false; if (p._wit) this.sim.police.stopWitness(p); p._keep = p._keep || 'armed'; p._hostile = true; p._st = 'scripted'; p._cool = 0.7; p.mood = 'angry'; this.armed.push({ p, t: secs, clerk: p.kind === 'clerk' }); this.sim.emit('armed', { ped: p.id, x: p.x, y: p.y, z: p.z, clerk: p.kind === 'clerk' }); this.sim.emit('bark', { ped: p.id, text: this.sim.rng.pick(['Not today!', 'Back off!', 'I have one too!']), x: p.x, y: p.y + 1.7, z: p.z }); return true; }
  guns(dt) {
    const sim = this.sim, pl = sim.state.player; for (let i = this.armed.length - 1; i >= 0; i--) { const a = this.armed[i], p = a.p; if (p._gone || p._st === 'dead') { this.armed.splice(i, 1); continue; } a.t -= dt; const d = dist(p.x, p.z, pl.x, pl.z), over = a.t <= 0 || d > 55 || pl.mode === 'dead' || pl.mode === 'busted'; if (!over) { if (a.clerk) { if (p._st !== 'down') this.hold(p, d, dt); } else sim.loops.goon(p, dt); continue; }
      if (p._st === 'down') continue; this.armed.splice(i, 1); p._hostile = false; if (a.clerk) { p._st = 'clerk'; p.anim = 'cower'; } else { if (p._keep === 'armed') p._keep = false; sim.peds.toWalk(p); } }
  }
  /** A clerk stays behind the counter. */
  hold(p, d, dt) { if (d > 20) { p._st = 'scripted'; p.anim = 'aim'; return; } const x = p.x, z = p.z; this.sim.loops.goon(p, dt); p.x = x; p.z = z; }

  // ---- things that happen ------------------------------------------------------------------------
  blip(x, z, name) { const B = this.sim.state.blips; let b = B.find((q) => q.id === 'event'); if (!b) B.push((b = { id: 'event', kind: 'event', name, x, z, r: 0 })); b.x = x; b.z = z; b.name = name; }
  show(text, x, z) { const e = this.e, S = this.sim.state; S.encounter ??= { kind: e.kind, text, x, z }; Object.assign(S.encounter, { text, x, z }); this.blip(x, z, text); }
  begin(kind, o) { this.e = { kind, t: 0, stage: 0, ...o }; this.sim.stat('encounters'); this.sim.emit('encounter', { kind, phase: 'start', x: o.x, z: o.z }); }
  end(phase, pay, why, text) { const sim = this.sim, e = this.e; if (!e) return; this.e = null; sim.state.encounter = null; removeOf(sim.state.blips, sim.state.blips.find((b) => b.id === 'event')); if (pay) sim.money(pay, why); if (text) sim.emit('toast', { text }); sim.emit('encounter', { kind: e.kind, phase, pay: pay ?? 0 }); for (const q of e.cast ?? []) if (!q._gone && q._st !== 'dead') { q._keep = false; if (q._st !== 'down') sim.peds.toWalk(q); } this.next = sim.rng.range(90, 200); this.last = e.kind; }
  person(x, z, st = 'scripted') { const sim = this.sim, q = sim.peds.create(x, z, sim.env.floor(x, z, sim.state.player.y + 0.5)); q._keep = true; q._st = st; q._aware = true; return q; }
  spot(a, b) { const sim = this.sim, p = sim.state.player, h = p.vehicle !== null ? p.heading : sim.rng.range(-3.1, 3.1); for (let k = 0; k < 14; k++) { const q = h + (sim.rng.next() - 0.5) * (0.8 + k * 0.4), r = sim.rng.range(a, b), s = sim.places.kerb(p.x + Math.sin(q) * r, p.z - Math.cos(q) * r, 5, 70); if (!s) continue; const d = dist(s.x, s.z, p.x, p.z); if (d < a * 0.7 || d > b * 1.4 || sim.env.inside(s.x, s.z) || sim.places.all.some((w) => dist(w.x, w.z, s.x, s.z) < 14) || sim.visible(s.x, s.z, d, 60)) continue; return s; } return null; }
  step(dt) {
    const sim = this.sim, S = sim.state, p = S.player; if (!sim.live) return; this.guns(dt); this.wild(dt, p); this.copcar(dt, p); if (sim.tick % 40 === 0) this.finds(); if (this.e) { this.e.t += dt; this[this.e.kind](dt, this.e, p); return; }
    if (sim.loops.m || S.wanted.stars || p.mode === 'dead' || p.mode === 'busted') return; if (this.thief(dt, p)) return; if ((this.next -= dt) > 0) return; this.next = 12; this.start(KINDS.filter((k) => k !== this.last)[sim.rng.int(KINDS.length - (this.last && KINDS.includes(this.last) ? 1 : 0))]);
  }
  start(kind) {
    const sim = this.sim, s = this.spot(kind === 'snatch' ? 35 : 70, kind === 'snatch' ? 70 : 150); if (!s) return false; const p = sim.state.player;
    if (kind === 'snatch') { const v = this.person(s.x, s.z), h = headingOf(s.x - p.x, s.z - p.z), t = this.person(s.x + Math.sin(h) * 1.2, s.z - Math.cos(h) * 1.2); if (sim.env.inside(t.x, t.z)) { t.x = s.x; t.z = s.z; } t.name = 'Bag thief'; t._thx = v.x; t._thz = v.z; t._hd = h; t._spdF = 5.1; t._st = 'flee'; t._tm = 60; t.mood = 'scared'; v.anim = 'idle'; sim.emit('scream', { x: v.x, y: v.y + 1.6, z: v.z, ped: v.id, look: v.look }); sim.emit('bark', { ped: v.id, text: 'My bag! Stop that thief!', x: v.x, y: v.y + 1.7, z: v.z }); this.begin(kind, { x: s.x, z: s.z, v, who: t, cast: [v, t], cash: 80 + sim.rng.int(180) }); }
    else { const q = this.person(s.x, s.z), more = kind === 'crew' ? [this.person(s.x + Math.cos(s.heading) * 0.9, s.z + Math.sin(s.heading) * 0.9)] : []; if (more[0] && sim.env.inside(more[0].x, more[0].z)) { more[0].x = s.x; more[0].z = s.z; } for (const w of [q, ...more]) { w.heading = s.heading; w.anim = 'phone'; } this.begin(kind, { x: s.rx, z: s.rz, s, cast: [q, ...more] }); } return true;
  }
  snatch(dt, e, p) {
    const sim = this.sim, { v, who: t } = e; if (e.stage === 0) { if (t._gone || (e.t > 75) || dist(t.x, t.z, p.x, p.z) > 170) return this.end('missed', 0, null, 'The bag thief got away.'); if (t._st === 'dead' || t._st === 'down' || t._st === 'hands') { e.stage = 1; e.bag = sim.drop('cash', t.x + 0.5, t.z, 0, { name: 'Stolen bag', _bag: true }); e.t = 0; return; } if (t._st !== 'flee') { t._st = 'flee'; t._keep = true; } t._tm = 60; t._thx = p.x; t._thz = p.z; if (dist(p.x, p.z, t.x, t.z) > 40) { t._thx = v.x; t._thz = v.z; } this.show('Stop the bag thief', t.x, t.z); return; }
    if (e.stage === 1) { if (!e.bag || e.t > 80) return this.end('missed'); if (!sim.state.pickups.includes(e.bag)) { if (dist(p.x, p.z, e.bag.x, e.bag.z) > 6) return this.end('missed'); e.stage = 2; e.t = 0; return; } this.show('Pick up the bag', e.bag.x, e.bag.z); return; }
    if (e.t > 120) { return this.end('kept', e.cash, 'Kept the bag'); } this.show('Give the bag back, or keep it', v.x, v.z); if (v._gone || v._st === 'dead') return this.end('kept', e.cash, 'Kept the bag'); if (p.vehicle === null && dist(p.x, p.z, v.x, v.z) < 3) { sim.emit('bark', { ped: v.id, text: 'You are a good person. Here, take this.', x: v.x, y: v.y + 1.7, z: v.z }); this.end('done', Math.round(e.cash * 0.6) + 90, 'Reward'); }
  }
  /** Somebody needs a ride. lift: no trouble. crew: they have just robbed a place. */
  lift(dt, e, p) {
    const sim = this.sim, v = sim.playerVehicle, S = sim.state, hot = e.kind === 'crew'; if (e.stage === 0) { if (e.cast.some((q) => q._gone || q._st !== 'scripted')) return this.end('missed'); const d = dist(p.x, p.z, e.x, e.z); if (d > 260 || e.t > 150) return this.end('missed'); this.show(hot ? 'Somebody needs a driver, no questions' : 'Somebody needs a lift', e.x, e.z); if (v && d < 9 && Math.abs(p.speed) < 2 && !v._t.two && !v._t.boat) { sim.loops.hint('interact', hot ? 'Drive for them' : 'Offer a lift'); sim.loops.hud = 4; if (sim.loops.inp.interact) { for (const q of e.cast) { q._inCar = true; sim.peds.remove(q); } e.n = e.cast.length; e.cast = []; v.occupants = 1 + e.n; e.car = v; const to = sim.loops.spotNear(p.x, p.z, 450, 1000); e.to = to; e.len = dist(p.x, p.z, to.x, to.z); e.stage = 1; e.t = 0; e.hp = v.health; sim.emit('encounter', { kind: e.kind, phase: 'ride', x: to.rx, z: to.rz }); if (hot) { sim.police.setStars(2); sim.emit('say', { who: 'Passenger', text: 'Drive! Lose them first, then drop us.', dur: 3 }); } else sim.emit('say', { who: 'Passenger', text: 'Thank you. My car died and so did my phone.', dur: 3 }); } } return; }
    if (e.car.wreck || p.mode === 'dead' || p.mode === 'busted') return this.end('failed'); if (v !== e.car) { e.out = (e.out ?? 0) + dt; if (e.out > 25) this.end('failed', 0, null, 'Your passenger walked off.'); return; } e.out = 0; if (e.t > 600) return this.end('failed'); const d = dist(p.x, p.z, e.to.rx, e.to.rz); this.show(S.wanted.stars && hot ? 'Lose the police' : 'Drop them at ' + sim.phone.street(e.to.rx, e.to.rz), e.to.rx, e.to.rz);
    if (d < 11 && Math.abs(p.speed) < 1.6 && !(hot && S.wanted.stars)) { for (let i = 0; i < e.n; i++) { const q = sim.peds.create(e.to.x + i * 0.6, e.to.z, p.y); sim.peds.toWalk(q); } v.occupants = 1; const care = clamp(1 - (e.hp - v.health) / 300, 0, 1); this.end('done', hot ? 450 + sim.rng.int(250) : Math.round(40 + e.len * 0.12 + care * 50), hot ? 'Getaway' : 'Lift'); }
  }
  crew(dt, e, p) { this.lift(dt, e, p); }
  /** Leave a good car alone for long enough and somebody else will have it. */
  thief(dt, p) {
    const sim = this.sim, v = sim.lastCar; if (p.vehicle !== null || !v || v._gone || v.wreck || v.driver || v._mission || v._t.boat || v._t.two) { this.idle = 0; return false; } const d = dist(v.x, v.z, p.x, p.z); if (d < 14 || d > 90) return false; this.idle += dt; if (this.idle < 45 || sim.t - this.stole < 420) return false; this.idle = 0; if (!sim.rng.chance(0.35)) return false; this.stole = sim.t;
    for (let k = 0; k < 16; k++) { const a = k * 0.39, x = v.x + Math.sin(a) * 9, z = v.z - Math.cos(a) * 9; if (sim.env.inside(x, z) || !sim.env.los(x, z, v.x, v.z)) continue; const t = this.person(x, z); t.name = 'Car thief'; this.begin('own', { x: v.x, z: v.z, who: t, v, cast: [t] }); return true; } return false;
  }
  own(dt, e, p) {
    const sim = this.sim, { who: t, v } = e; if (v.driver === 'player') return this.end(e.stage ? 'done' : 'missed', 0, null, e.stage ? 'Got your car back.' : null); if (v._gone || v.wreck) return this.end('failed', 0, null, 'Your car is gone.');
    if (e.stage === 0) { if (t._gone || t._st === 'dead' || t._st === 'down' || t._st === 'hands' || e.t > 25) return this.end('done', 0, null, 'The thief thought better of it.'); t._st = 'scripted'; const L = v._t.width / 2 + 0.5, d = sim.peds.go(t, v.x - Math.cos(v.heading) * L, v.z - Math.sin(v.heading) * L, 2.6, dt); t.anim = 'walk'; this.show('Somebody is at your car', v.x, v.z); if (d < 0.8) { e.stage = 1; e.t = 0; sim.peds.remove(t); e.cast = []; v.driver = 'npc'; v.occupants = 1; v._stay = false; v._stolen = true; sim.traffic.adopt(v); sim.emit('ownCarStolen', { vehicle: v.id, x: v.x, z: v.z }); } return; }
    if (!v.driver) return this.end('done', 0, null, 'They left your car.'); this.show('Your car: get it back', v.x, v.z); if (e.t > 180 || dist(v.x, v.z, p.x, p.z) > 330) return this.end('failed', 0, null, 'Your car is gone. The garage can deliver another.');
  }

  // ---- driving for the fun of it ------------------------------------------------------------------
  /** Close shaves at speed and long jumps pay a little; touching anything ends the run. */
  wild(dt, p) {
    const sim = this.sim, v = sim.playerVehicle; if (!v || v._t.boat) { this.miss.clear(); this.combo = 0; this.air = null; return; } if (v._crT > sim.t - 0.05 || v.wreck) { this.bumpT = sim.t; this.combo = 0; } if (this.combo && (this.comboT -= dt) <= 0) this.combo = 0;
    if (v._air) { this.air ??= { t: 0, x: v.x, z: v.z, y: v.y }; this.air.t += dt; } else if (this.air) { const a = this.air, d = dist(a.x, a.z, v.x, v.z); this.air = null; if (a.t > 0.75 && d > 14) this.land = { t: 0.6, secs: a.t, d }; }
    if (this.land && (this.land.t -= dt) <= 0) { const l = this.land; this.land = null; if (!v.wreck && sim.t - this.bumpT > 0.6 && !v._air) { const pay = Math.min(500, Math.round(l.d * 4 / 5) * 5); sim.stat('stunts'); sim.money(pay, 'Jump'); sim.emit('stunt', { x: v.x, y: v.y, z: v.z, secs: l.secs, metres: l.d, pay }); } }
    for (const [id, m] of this.miss) if ((m.t -= dt) <= 0) { this.miss.delete(id); if (m.done || sim.t - this.bumpT < 0.9) continue; this.combo++; this.comboT = 6; const pay = Math.min(50, 5 * this.combo); sim.stat('nearMisses'); sim.money(pay, 'Near miss'); sim.emit('nearMiss', { x: v.x, y: v.y, z: v.z, combo: this.combo, pay }); this.miss.set(id, { t: 5, done: true }); }
    if (Math.abs(v.speed) < 15) return; const H = sim.vehicles.hash, c = H.query(v.x, v.z, 7), sh = Math.sin(v.heading), ch = Math.cos(v.heading); for (let i = 0; i < c; i++) { const o = H.out[i]; if (o === v || !o.driver || o._cop || this.miss.has(o.id) || Math.abs(o.y - v.y) > 1.5) continue; const dx = o.x - v.x, dz = o.z - v.z, f = Math.abs(dx * sh - dz * ch), k = Math.abs(Math.cos(o.heading - v.heading)), w = o._t.width * k + o._t.length * Math.sqrt(1 - k * k), l = o._t.length * k + o._t.width * Math.sqrt(1 - k * k), gap = Math.abs(dx * ch + dz * sh) - (v._t.width + w) / 2; if (gap > 0 && gap < 0.9 && f < (v._t.length + l) / 2 && Math.hypot(v.vx - o.vx, v.vz - o.vz) > 9) this.miss.set(o.id, { t: 0.7 }); }
  }
  /** Taking a police car: two stars, and one more for each further one within ten minutes. It has a tracker, so they know where it is until you get out. */
  copcar(dt, p) {
    const sim = this.sim, P = sim.police, v = sim.playerVehicle; if (!v || !v._force || p.mode !== 'car') return; if (!v._loot) { v._loot = true; while (this.jacks.length && sim.t - this.jacks[0] > 600) this.jacks.shift(); const n = Math.min(5, 2 + this.jacks.length); this.jacks.push(sim.t); this.pingT = 20; const W = sim.state.wanted; if (W.stars < n) P.setStars(n, false); P.learn({ vehicle: v.id, vmodel: v.type, vcol: v.color }); sim.emit('copCarStolen', { vehicle: v.id, stars: n, count: this.jacks.length }); sim.emit('toast', { text: 'They can track this car.' }); return; }
    if (!sim.state.wanted.stars || (this.pingT -= dt) > 0) return; this.pingT = 20; P.lkp.x = v.x; P.lkp.z = v.z; P.area(); P.resetTimer(); for (const u of P.units) if (u.state === 'go') { u.rt = 0; u.arrived = false; } const street = sim.phone.street(v.x, v.z); sim.emit('dispatch', { text: `Tracker on the stolen patrol car: ${street}.`, why: 'tracker', street, dir: null, car: 'patrol car', color: hue(v.color), stars: sim.state.wanted.stars });
  }

  // ---- things to find: one per 700 m square of the real world, the same for everybody ------------
  finds() {
    const sim = this.sim, p = sim.state.player, P = sim.state.pickups, L = sim.loops, [lon, lat] = fromLocal(p.x, -p.z), A = 0.0065, a = Math.floor(lon / A), b = Math.floor(lat / A);
    for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) { const id = `${i}/${j}`; if (L.found.has(id) || P.some((q) => q._c === id)) continue; let s = this.cells.get(id); if (s === undefined || (s === null && sim.grown !== this.g)) { const h = hash32((i * 73856093) ^ (j * 19349663)), [x, n] = toLocal((i + 0.15 + (h % 700) / 1000) * A, (j + 0.15 + ((h >>> 10) % 700) / 1000) * A); s = sim.places.kerb(x, -n, 6, 200) ?? null; this.cells.set(id, s); } if (!s || dist(s.x, s.z, p.x, p.z) > 260 || sim.env.inside(s.x, s.z)) continue; P.push({ id: sim.nextId++, kind: 'collectible', name: 'Brass fox', x: s.x, y: sim.env.floor(s.x, s.z, p.y + 1), z: s.z, amount: 1, born: sim.t, _c: id }); }
    this.g = sim.grown; if (this.cells.size > 400) this.cells.clear();
  }
}
