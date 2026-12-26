// Pedestrians: sidewalk walkers, loiterers, and their reactions (flee, cower, film, phone the police, road rage).
import { clamp, wrap, dist, headingOf, turnTo, Hash, removeAt, removeOf, hash32, PI, settle } from './util.js';
import { PED_DENSITY, RED, GREEN, CYCLE } from './roadnet.js';
import { RAIL } from './vehicles.js';
const _p = { seg: 0, px: 0, pz: 0, py: 0, ph: 0 }, _c = { x: 0, z: 0, nx: 0, nz: 0, pen: 0 }, _n = {};
export const BARKS = {
  bump: ['Easy, easy.', 'Sidewalk’s big enough for two.', 'My coffee!', 'Hey, watch it!', 'You walk like you drive, I bet.'],
  crash: ['That was a brand new bumper!', 'Are you KIDDING me?', 'I have your plate, friend!', 'My cousin does bodywork, but still!'],
  scream: ['Run!', 'That’s a gun!', 'Get down!', 'Not today, no no no!'], film: ['This is going straight on Pelican.', 'Hold still, I’m filming.', 'Nobody’s going to believe this.'],
  call: ['Hello, police? Yeah, right in front of me.', 'I need officers here, now.', 'I saw everything. Everything.'], greet: ['Hey there.', 'How is it going?', 'Morning.', 'Nice day to do nothing.'],
  mad: ['Say that again.', 'Walk away while it’s funny.', 'You want a problem? Get in line.'], rage: ['Get out here!', 'Who taught you to drive?', 'You’re paying for that!'], rain: ['Every day at four, like a bill.'], owner: ['Hey! That’s my car!', 'Get away from my car!', 'I’m calling the police!'], hands: ['Okay, okay! Hands up, see?', 'Take it easy!'],
};
export class Peds {
  constructor(sim) {
    this.sim = sim; this.net = sim.net; this.list = sim.state.peds; this.hash = new Hash(9, 512, 9); this.target = 125; this.nid = 1; this.tick = 0; this.edges = []; this.wts = []; this.wsum = 0; this.cx = 1e9; this.cz = 1e9; this.noLOD = false; this.civs = 0; this.inRoad = [];
    this.stats = { visSpawn: 0, spawns: 0 };
    this.wi = 0; sim.net.walkReady = (p) => sim.warp > 0 || !sim.env.ready(p.x[0], p.z[0]) || (sim.env.warmed(p.x[0], p.z[0]) && sim.env.warmed(p.x[p.n - 1], p.z[p.n - 1])); // its walls are sorted out: cheap now
    sim.net.fixWalk = (p) => { // pull sidewalk points out of buildings towards the kerb
      const hw = this.net.halfR(p.edge), off = hw + 1.5; for (let i = 0; i < p.n; i++) { const j = Math.min(p.n - 2, i), h = headingOf(p.x[j + 1] - p.x[j], p.z[j + 1] - p.z[j]), nx = Math.cos(h) * this.net.sd, nz = Math.sin(h) * this.net.sd; for (let k = 0; k < 6; k++) { if (!sim.env.inside(p.x[i] + nx * 0.45, p.z[i] + nz * 0.45)) break; const d = (off - hw + 0.2) / 6; p.x[i] -= nx * d; p.z[i] -= nz * d; } }
    };
  }
  create(x, z, y = 0, kind = 'civ') {
    const r = this.sim.rng, p = { id: this.nid++, x, y, z, heading: r.range(-PI, PI), speed: 0, anim: 'idle', look: hash32(this.nid * 7919 + r.int(1e6)), kind, health: kind === 'cop' ? 130 : 100, mood: 'calm', talk: null, name: undefined,
      vx: 0, vz: 0, _st: 'idle', _t: undefined, _w: null, _s: 0, _dir: 1, _lat: r.range(-0.7, 0.7), _node: -1, _tx: x, _tz: z, _next: null, _nextEnd: 0, _spd: r.range(1.15, 1.75), _tm: 0, _aware: r.next() > 0.06, _brave: r.next(), _talkT: 0, _cx: 1e9, _cz: 1e9, _polys: null, _think: 0, _road: false, _threat: null, _thx: 0, _thz: 0, _by: null, _call: 0, _wit: null, _hx: 0, _hz: 0, _seen: -99, _path: null, _wait: 0, _cop: null, _dead: 0, _crossE: -1, _seg: 0, _fleeT: 0, _base: null, _own: null, _keep: false, _atk: 0, _hd: 0, _gy: undefined, _back: undefined, _spdF: undefined, _after: undefined, _bump: undefined, _foe: undefined, _stuck: undefined, _store: undefined, _report: undefined, _re: undefined, _gone: undefined, _held: undefined, _fee: undefined, _hostile: undefined, _carT: undefined, _last: undefined, _stag: undefined, _god: undefined, _inCar: undefined, _aim: undefined, _role: undefined }; // the last ones are set later: one layout for everybody keeps the compiled code valid
    p.heading = r.range(-PI, PI); this.list.push(settle('person', p)); if (kind === 'civ') this.civs++; return p;
  }
  removeIdx(i) { const p = this.list[i]; if (p.kind === 'civ') this.civs--; if (p._wit) p._wit.done = true; p._gone = true; removeAt(this.list, i); }
  remove(p) { const i = this.list.indexOf(p); if (i >= 0) this.removeIdx(i); }
  say(p, key, dur = 2.6) { if (p.talk && p._talkT > 1) return; p.talk = this.sim.rng.pick(BARKS[key]); p._talkT = dur; const pl = this.sim.state.player; if (dist(p.x, p.z, pl.x, pl.z) < 30) this.sim.emit('bark', { ped: p.id, text: p.talk, x: p.x, y: p.y + 1.7, z: p.z }); }
  factor() { const h = this.sim.state.time / 3600, day = h < 5 ? 0.22 : h < 8 ? 0.22 + (h - 5) * 0.2 : h < 21 ? 0.95 : 0.95 - (h - 21) * 0.18; return day * (1 - 0.5 * this.sim.env.wet); }

  // ---- population -------------------------------------------------------------------------------
  refresh(x, z) {
    if (dist(x, z, this.cx, this.cz) < 25 && this.edges.length) return; this.cx = x; this.cz = z; const net = this.net, near = net.edgesNear(x, z, 190); this.edges.length = this.wts.length = 0; this.wsum = 0;
    for (let i = 0; i < near.length; i++) { const e = near[i]; if (!net.hasWalk(e)) continue; this.wsum += (PED_DENSITY[net.cls[e]] * net.g.edgeLen[e]) / 100; this.edges.push(e); this.wts.push(this.wsum); }
  }
  trySpawn(x, z) {
    const sim = this.sim, r = sim.rng, warp = sim.warp, q = r.next() * this.wsum; let a = 0, b = this.wts.length - 1; if (b < 0) return false; while (a < b) { const m = (a + b) >> 1; if (this.wts[m] < q) a = m + 1; else b = m; }
    const w = warp ? this.net.walk(this.edges[a]) : this.net._walk.get(this.edges[a]); /* warm() lays them out one by one */ if (!w || w.path.stale) return false; const s = r.range(0, w.path.len); _p.seg = 0; w.path.at(s, _p); const X = _p.px, Z = _p.pz, d = dist(X, Z, x, z); if (d > 190 || d < (warp ? 5 : 45) || (!warp && sim.visible(X, Z, d, 110)) || sim.env.isWater(X, Z, _p.py) || sim.env.inside(X, Z) || !sim.env.ready(X, Z)) return false;
    if (d < 80 && !warp && sim.visible(X, Z, d, 80)) this.stats.visSpawn++; this.stats.spawns++;
    const k = r.next(), side = Math.cos(_p.ph) * this.net.sd, sidz = Math.sin(_p.ph) * this.net.sd;
    if (k < 0.72) { const p = this.create(X, Z, _p.py); p._st = 'walk'; p._w = w; p._s = s; p._dir = r.chance(0.5) ? 1 : -1; p.heading = p._dir > 0 ? _p.ph : wrap(_p.ph + PI); if (r.chance(0.08)) p._spd = r.range(2.6, 3.4); return true; }
    const n = k < 0.86 ? 1 : 2 + r.int(3), bx = X + side * 0.5, bz = Z + sidz * 0.5, act = n > 1 ? 'talk' : r.chance(0.6) ? 'phone' : 'sit';
    for (let i = 0; i < n; i++) { const an = (i / n) * 6.283 + r.next(), px = bx + (n > 1 ? Math.sin(an) * 0.75 : 0), pz = bz - (n > 1 ? Math.cos(an) * 0.75 : 0); if (sim.env.inside(px, pz)) continue; const p = this.create(px, pz, _p.py); p._st = 'idle'; p._w = w; p._s = s; p._base = act; p.anim = act === 'talk' ? 'idle' : act; p.heading = n > 1 ? wrap(an + PI) : wrap(_p.ph - (PI / 2) * this.net.sd); p._tm = r.range(15, 70); } return true;
  }
  /** One pavement a step is laid out ahead of use, once the walls beside it are sorted out. */
  warm() {
    const E = this.edges, net = this.net, env = this.sim.env; for (let n = 0; n < 6 && n < E.length; n++) { const e = E[(this.wi = (this.wi + 1) % E.length)]; if (net._walk.has(e) || !net.hasWalk(e)) continue; const g = net.geom(e); let ok = true; for (let i = 0; ok && i < g.length; i += 2) ok = env.warmed(g[i], g[i + 1]); if (ok) { net.walk(e); return; } }
  }
  /** In play the work is spread: k 0..9 is the step within a round of ten. */
  tend(x, z, k) { this.warm(); if (k === 5) this.populate(x, z, 0); else if (!(k & 1) && this.civs < this.want) this.trySpawn(x, z); }
  populate(x, z, tries = this.sim.warp ? 900 : 5) {
    this.refresh(x, z); const sim = this.sim, want = (this.want = Math.min(this.target, this.wsum * 3.4) * this.factor() * (0.3 + 0.7 * sim.load));
    for (let i = this.list.length - 1; i >= 0; i--) { const p = this.list[i]; if (p._keep || p.kind !== 'civ') continue; const d = dist(p.x, p.z, x, z); if (d > 235 || (d > 60 && this.civs > want + 6 && !p._wit && !sim.visible(p.x, p.z, d, 230)) || (p._st === 'dead' && sim.t - p._dead > 45 && (d > 90 || !sim.visible(p.x, p.z, d, 100))) || (d > 60 && p._stuck > 12 && !sim.visible(p.x, p.z, d, 230))) this.removeIdx(i); }
    while (this.civs < want && tries-- > 0) this.trySpawn(x, z);
  }

  // ---- behaviour --------------------------------------------------------------------------------
  /** Free movement with building contact. */
  go(p, tx, tz, spd, dt) {
    const dx = tx - p.x, dz = tz - p.z, d = Math.sqrt(dx * dx + dz * dz); if (d < 0.05) { p.vx = p.vz = 0; p.speed = 0; return d; } const s = Math.min(spd, d / dt); p.vx = (dx / d) * s; p.vz = (dz / d) * s; this.slide(p, dt); p.heading = turnTo(p.heading, headingOf(dx, dz), 9 * dt); p.speed = s; return d;
  }
  slide(p, dt) {
    p.x += p.vx * dt; p.z += p.vz * dt; const E = this.sim.env, L = E.polysNear(p, 1); for (let k = 0; k < 2 && L.length; k++) { if (!E.pushCircle(L, p.x, p.z, 0.32, p.y, p.y + 1.7, _c)) break; p.x += _c.nx * _c.pen; p.z += _c.nz * _c.pen; p._bump = this.sim.t; }
    if ((this.tick + p.id) % 6 === 0) p._gy = E.floor(p.x, p.z, p.y); if (p._gy !== undefined) p.y += clamp(p._gy - p.y, -4 * dt, 4 * dt);
  }
  toWalk(p) { // rejoin the nearest sidewalk
    if (!this.net.nearest(p.x, p.z, 60, _n, null, 6)) { p._st = 'idle'; p._tm = 20; p._base = 'phone'; return; } const w = this.net.walk(_n.edge); if (!w) { p._st = 'idle'; p._tm = 8; p._base = 'phone'; p._stuck = 20; return; }
    let bs = 0, bd = 1e9; _p.seg = 0; for (let s = 0; s <= w.path.len; s += 2) { w.path.at(s, _p); const d = dist(_p.px, _p.pz, p.x, p.z); if (d < bd) { bd = d; bs = s; } } p._w = w; p._s = bs; p._st = 'join'; p.mood = 'calm'; w.path.at(bs, _p); p._tx = _p.px; p._tz = _p.pz; p._tm = 14; p._road = bd > 3;
  }
  arrive(p) { // end of a sidewalk: choose the next one
    const w = p._w, node = p._dir > 0 ? w.b : w.a, end = p._dir > 0 ? 1 : 0, L = this.net.ends(node), r = this.sim.rng; let tot = 0; const n = L.length;
    for (let i = 0; i < n; i++) L[i].q = 0;
    for (let i = 0; i < n; i++) { const o = L[i]; if (o.w === w || o.w.path.stale) continue; const d = dist(o.x, o.z, p.x, p.z); if (d > 38) continue; let c = o.c?.get(w); if (c === undefined) { (o.c ??= new Map()).set(w, (c = this.net.crossed(node, w.path.x[end ? w.path.n - 1 : 0], w.path.z[end ? w.path.n - 1 : 0], o.x, o.z))); } o.q = (c < 0 ? 3 : 1.1) / (1 + d * 0.08); tot += o.q; }
    if (tot <= 0 || r.chance(0.05)) { p._dir = -p._dir; return; } let k = r.next() * tot; for (let i = 0; i < n; i++) { const o = L[i]; if (!o.q) continue; k -= o.q; if (k <= 0) { p._next = o; break; } } if (!p._next) { p._dir = -p._dir; return; }
    p._crossE = p._next.c.get(w); p._node = node; p._st = p._crossE >= 0 ? 'wait' : 'link'; p._wait = 0; p._tx = p._next.x; p._tz = p._next.z; p._road = false;
  }
  mayCross(p) {
    const net = this.net, e = p._crossE, t = this.sim.t, rev = net.g.edgeReverse[e], a = net.phase[e] === 0 || net.phase[e] === 1 ? e : rev >= 0 && (net.phase[rev] === 0 || net.phase[rev] === 1) ? rev : -1, need = dist(p.x, p.z, p._tx, p._tz) / p._spd + 1;
    if (a >= 0) return net.signal(a, t) === RED && net.signal(a, t + Math.min(need, 9)) === RED && this.gap(p, 1.2);
    return this.gap(p, Math.min(need, 6) - Math.min(p._wait * 0.12, 2.5));
  }
  gap(p, sec) { const H = this.sim.vehicles.hash, c = H.query(p.x, p.z, 55), mx = (p.x + p._tx) / 2, mz = (p.z + p._tz) / 2; for (let i = 0; i < c; i++) { const v = H.out[i]; if (v.speed < 1.2) continue; const dx = mx - v.x, dz = mz - v.z, f = dx * Math.sin(v.heading) - dz * Math.cos(v.heading), l = Math.abs(dx * Math.cos(v.heading) + dz * Math.sin(v.heading)); if (f > -2 && f < v.speed * sec + 4 && l < 9) return false; } return true; }

  think(p, dt) {
    const sim = this.sim, pl = sim.state.player; if (p._talkT > 0 && (p._talkT -= dt) <= 0) p.talk = null;
    if (p._st === 'walk' || p._st === 'idle' || p._st === 'link') { // sidestep an approaching car
      const V = sim.vehicles.awake; for (let i = 0; i < V.length; i++) { const v = V[i], sp = v.vx * v.vx + v.vz * v.vz; if (sp < 16) continue; const dx = p.x - v.x, dz = p.z - v.z, s = Math.sqrt(sp), f = (dx * v.vx + dz * v.vz) / s; if (f < 0 || f > s * 1.3 + 3) continue; const l = (dx * -v.vz + dz * v.vx) / s; if (Math.abs(l) > v._t.width / 2 + 1) continue; if (p._aware && p._brave > 0.12) { const g = l >= 0 ? 1 : -1; p._back = p._st; p._st = 'dodge'; p._tm = 0.55; p._hx = (-v.vz / s) * g; p._hz = (v.vx / s) * g; if (sim.rng.chance(0.4)) this.say(p, 'scream'); if (v.driver === 'player') sim.stat('nearMisses'); } break; }
    }
    // a drawn weapon pointed at someone
    if (pl.aiming && pl.weapon !== 'fists' && p.kind === 'civ' && !p._keep && p._st !== 'dead' && p._st !== 'cower' && p._st !== 'flee') { const d = dist(p.x, p.z, pl.x, pl.z); if (d < 16) { const f = Math.abs(wrap(headingOf(p.x - pl.x, p.z - pl.z) - pl.aimYaw)); if (f < 0.12 && d < 12 && sim.street?.packs(p)) sim.street.draw(p); else if (f < 0.12 && d < 12 && p._brave > 0.3) { p._st = 'hands'; p._tm = 3; p.anim = 'handsup'; this.say(p, 'hands'); if (p._wit) sim.police.stopWitness(p); } else if (f < 0.7) this.alarm(p, pl.x, pl.z, 'gun'); sim.police.brandish(p); } }
  }
  /** Something frightening at (x,z). */
  alarm(p, x, z, why) {
    if (!p._aware || p._st === 'dead' || p._st === 'down' || p.kind !== 'civ' || (p._keep && p._st !== 'clerk')) return; if (p._st === 'clerk') return; if ((why === 'gun' || why === 'hurt') && this.sim.street?.packs(p) && dist(p.x, p.z, this.sim.state.player.x, this.sim.state.player.z) < 25 && this.sim.state.player.weapon !== 'fists' && this.sim.street.draw(p)) return; if (p._wit) return; const r = this.sim.rng.next(); p._thx = x; p._thz = z; p._road = false; p.mood = 'scared';
    if (r < 0.16) { p._st = 'cower'; p._tm = this.sim.rng.range(6, 14); p.anim = 'cower'; p.vx = p.vz = 0; p.speed = 0; } else { p._st = 'flee'; p._tm = this.sim.rng.range(7, 14); p.anim = 'run'; p._hd = headingOf(p.x - x, p.z - z) + this.sim.rng.range(-0.5, 0.5); p._spdF = this.sim.rng.range(4.2, 6.0); }
    if (this.sim.rng.chance(0.18)) { this.say(p, 'scream'); this.sim.emit('scream', { x: p.x, y: p.y + 1.6, z: p.z, ped: p.id, look: p.look }); }
  }
  scare(x, z, r, why) { const c = this.hash.query(x, z, r), o = this.hash.out; for (let i = 0; i < c; i++) this.alarm(o[i], x, z, why); }
  /** Curious bystanders film from a safe distance. */
  film(x, z) { const c = this.hash.query(x, z, 45), o = this.hash.out; let n = 0; for (let i = 0; i < c && n < 2; i++) { const p = o[i]; if (p.kind !== 'civ' || p._keep || p._wit || !(p._st === 'walk' || p._st === 'idle') || p._brave < 0.6 || dist(p.x, p.z, x, z) < 9) continue; p._back = p._st; p._st = 'film'; p._tm = 7; p.anim = 'film'; p._thx = x; p._thz = z; n++; if (n === 1) this.say(p, 'film'); } return n; }
  hurt(p, dmg, by, ix = 0, iz = 0, how = 'shot') {
    if (p._st === 'dead' || p._god) return; const sim = this.sim; p.health -= dmg; p._by = by; const down = how === 'car' ? dmg > 12 : how === 'melee' ? p.health < 45 && sim.rng.chance(0.5) : how === 'blast';
    if (p._wit) sim.police.stopWitness(p); if (p.health > 0 && by === 'player' && sim.street?.packs(p) && sim.street.draw(p) && !down) { sim.police.crime('assault', p.x, p.z, 1, p); return; }
    if (p.health <= 0) { p._st = 'dead'; p._dead = sim.t; p.anim = 'dead'; p.vx = ix; p.vz = iz; p._road = false; if (by === 'player') { sim.stat('kills'); if (p.kind !== 'cop') sim.police.crime(how === 'car' ? 'runover' : 'kill', p.x, p.z, 1, p); } sim.emit('scream', { x: p.x, y: p.y + 1, z: p.z, ped: p.id, look: p.look }); if (p.kind === 'civ' && !p._keep && sim.rng.chance(0.55)) sim.drop('cash', p.x + 0.4, p.z, sim.rng.int(38) + 6); sim.onPedDead(p, by); }
    else if (down) { p._st = 'down'; p._tm = sim.rng.range(2.2, 4); p.anim = 'fall'; p.vx = ix; p.vz = iz; if (by === 'player' && p.kind === 'civ') sim.police.crime('assault', p.x, p.z, 1, p); }
    else if (p.kind === 'civ') { if (by === 'player' && how !== 'car') sim.police.crime('assault', p.x, p.z, 1, p); if (!p._keep) { if (how === 'melee' && p._brave > 0.72) { p._st = 'fight'; p._tm = 12; p.anim = 'run'; this.say(p, 'mad'); } else { p._st = 'walk'; this.alarm(p, p.x - ix, p.z - iz, 'hurt'); } } }
  }
  driverOut(v, how) {
    const h = v.heading, L = v._t.width / 2 + 0.6, side = -1; let x = v.x + Math.cos(h) * L * side, z = v.z + Math.sin(h) * L * side; if (this.sim.env.inside(x, z)) { x = v.x - Math.cos(h) * L * side; z = v.z - Math.sin(h) * L * side; } const p = this.create(x, z, v.y); p.heading = h; p._aware = true; p._own = v;
    if (how === 'rage') { p._st = 'fight'; p._tm = 22; p._brave = 0.9; p.mood = 'angry'; p.anim = 'run'; this.say(p, 'rage', 3); } else if (how === 'thrown') { p._st = 'down'; p._tm = 1.6; p.anim = 'fall'; p.vx = Math.cos(h) * -2.4; p.vz = Math.sin(h) * -2.4; p._after = p._brave > 0.75 ? 'fight' : 'flee'; } else if (how === 'park') this.toWalk(p); else { p._st = 'walk'; this.alarm(p, v.x, v.z, 'crash'); } return p;
  }
  /** Called when a witness decides to phone. The police module owns the outcome. */
  phone(p, w) { p._wit = w; p._st = 'call'; p.anim = 'phone'; p._tm = w.left; p._road = false; p.vx = p.vz = 0; p.speed = 0; this.say(p, 'call', 3); }

  /** A robbed owner phones the police with what they remember, unless somebody already has. */
  report(p) { const r = p._report, P = this.sim.police; if (!r) return false; p._report = null; if (this.sim.state.wanted.stars || P.desc.vehicle === r.flags.vehicle) return false; P.addWitness(p, r.pts, r.type, r.x, r.z, r.flags); return true; }

  act(p, dt) {
    const sim = this.sim, net = this.net;
    switch (p._st) {
      case 'walk': {
        const w = p._w, q = w.path; p._s += p._dir * p._spd * dt; if (p._s <= 0 || p._s >= q.len) { p._s = clamp(p._s, 0, q.len); this.arrive(p); if (p._st !== 'walk') break; }
        _p.seg = p._seg; q.at(p._s, _p); p._seg = _p.seg; const c = Math.cos(_p.ph), s = Math.sin(_p.ph), tx = _p.px + c * p._lat, tz = _p.pz + s * p._lat, k = Math.min(1, dt * 5), nx = p.x + (tx - p.x) * k, nz = p.z + (tz - p.z) * k; p.vx = (nx - p.x) / dt; p.vz = (nz - p.z) / dt; p.x = nx; p.z = nz; p.y += (_p.py - p.y) * k; p.heading = turnTo(p.heading, p._dir > 0 ? _p.ph : wrap(_p.ph + PI), 6 * dt); p.speed = p._spd; p.anim = p._spd > 2.4 ? 'run' : 'walk'; break;
      }
      case 'wait': p.vx = p.vz = 0; p.speed = 0; p.anim = 'idle'; p._wait += dt; p.heading = turnTo(p.heading, headingOf(p._tx - p.x, p._tz - p.z), 5 * dt); if ((this.tick + p.id) % 12 === 0 && this.mayCross(p)) { p._st = 'link'; p._road = true; } else if (p._wait > 40) { p._st = 'walk'; p._dir = -p._dir; p._next = null; } break;
      case 'link': { const sp = p._road ? Math.max(1.7, p._spd) : p._spd; p.anim = sp > 2.4 ? 'run' : 'walk'; if (this.go(p, p._tx, p._tz, sp, dt) < 0.4) { const o = p._next; p._road = false; p._st = 'walk'; p._w = o.w; p._dir = o.end ? -1 : 1; p._s = o.end ? o.w.path.len : 0; p._seg = 0; p._next = null; } else if (sim.t - (p._bump ?? -9) < 0.1) { p._stuck = (p._stuck ?? 0) + dt; if (p._stuck > 3) { p._stuck = 0; p._road = false; this.toWalk(p); } } break; }
      case 'join': p.anim = 'walk'; if (this.go(p, p._tx, p._tz, 1.7, dt) < 0.8) { p._st = 'walk'; p._road = false; p._dir = sim.rng.chance(0.5) ? 1 : -1; p._seg = 0; } else if ((p._tm -= dt) < 0) { p._stuck = 20; p._tm = 9; p._st = 'idle'; p._base = 'phone'; p._road = false; } break;
      case 'idle': p.vx = p.vz = 0; p.speed = 0; p.anim = p._base === 'talk' || !p._base ? 'idle' : p._base; if ((p._tm -= dt) < 0) { if (p._w) { p._st = 'walk'; p._dir = sim.rng.chance(0.5) ? 1 : -1; } else p._tm = 20; } break;
      case 'dodge': p.vx = p._hx * 4.6; p.vz = p._hz * 4.6; this.slide(p, dt); p.anim = 'run'; p.speed = 4.6; if ((p._tm -= dt) < 0) this.toWalk(p); break;
      case 'flee': { if ((this.tick + p.id) % 20 === 0) { const away = headingOf(p.x - p._thx, p.z - p._thz); p._hd += clamp(wrap(away - p._hd), -0.4, 0.4); if (sim.t - (p._bump ?? -9) < 0.2) p._hd += p.id & 1 ? 0.9 : -0.9; if (sim.env.isWater(p.x + Math.sin(p._hd) * 3, p.z - Math.cos(p._hd) * 3, p.y)) p._hd += 1.8; }
        const s = p._spdF ?? 5; p.vx = Math.sin(p._hd) * s; p.vz = -Math.cos(p._hd) * s; this.slide(p, dt); p.heading = turnTo(p.heading, p._hd, 8 * dt); p.speed = s; p.anim = 'run'; p._road = true; if ((p._tm -= dt * (p._report ? 2.5 : 1)) < 0) { if (this.report(p)) break; if (this.canGoBack(p)) { p._st = 'back'; p._tm = 20; p.mood = 'calm'; } else this.toWalk(p); } break; }
      case 'cower': case 'hands': p.vx = p.vz = 0; p.speed = 0; if ((p._tm -= dt) < 0) { if (p._st === 'hands') { p._st = 'walk'; this.alarm(p, sim.state.player.x, sim.state.player.z, 'gun'); if (p._st === 'walk') this.toWalk(p); } else this.toWalk(p); } break;
      case 'film': p.vx = p.vz = 0; p.speed = 0; p.heading = turnTo(p.heading, headingOf(p._thx - p.x, p._thz - p.z), 6 * dt); if ((p._tm -= dt) < 0) { sim.phone.filmed(p); this.toWalk(p); } break;
      case 'call': { const w = p._wit; if (!w || w.done) { p._wit = null; this.toWalk(p); break; } p.heading = turnTo(p.heading, headingOf(w.x - p.x, w.z - p.z), 4 * dt); break; } // countdown lives in police.js
      case 'down': { p.vx *= 1 - 2.6 * dt; p.vz *= 1 - 2.6 * dt; this.slide(p, dt); p.anim = 'fall'; if ((p._tm -= dt) < 0) { if (p._keep) { p._st = 'scripted'; break; } if (p._after === 'fight') { p._st = 'fight'; p._tm = 10; } else { p._st = 'walk'; this.alarm(p, sim.state.player.x, sim.state.player.z, 'hurt'); if (p._st === 'walk') this.toWalk(p); } p._after = null; } break; }
      case 'dead': p.vx *= 1 - 3 * dt; p.vz *= 1 - 3 * dt; if (p.vx * p.vx + p.vz * p.vz > 0.01) this.slide(p, dt); p.speed = 0; break;
      case 'fight': { if (p._stag > 0) { p._stag -= dt; p._atk = Math.max(p._atk ?? 0, 0.45); p.speed = 0; p.vx *= 1 - 6 * dt; p.vz *= 1 - 6 * dt; this.slide(p, dt); p.anim = 'hit'; break; } const t = p._foe && !p._foe._gone ? p._foe : sim.state.player, inCar = t === sim.state.player && t.vehicle, d = dist(p.x, p.z, t.x, t.z); p._road = true; if ((p._tm -= dt) < 0 || d > 40 || t.mode === 'dead' || t._st === 'dead' || t._st === 'back') { p.mood = 'calm'; p._foe = null; if (this.report(p)) break; if (this.canGoBack(p)) { p._st = 'back'; p._tm = 14; } else this.toWalk(p); break; }
        if (d > (inCar ? 2.2 : 1.1)) { this.go(p, t.x, t.z, 4.8, dt); p.anim = 'run'; } else { p.speed = 0; p.vx = p.vz = 0; p.heading = turnTo(p.heading, headingOf(t.x - p.x, t.z - p.z), 9 * dt); p.anim = 'punch'; if ((p._atk -= dt) < 0) { p._atk = 0.9; if (t === sim.state.player) { if (inCar) sim.vehicles.damage(sim.playerVehicle, 6, null); else sim.hurtPlayer(6, p); } else { t.health = Math.max(40, t.health - 5); if (sim.rng.chance(0.2)) this.say(t, 'mad'); } sim.emit('melee', { x: p.x, y: p.y + 1.2, z: p.z }); } } break; }
      case 'back': { const v = p._own; if (!this.canGoBack(p) || (p._tm -= dt) < 0) { this.toWalk(p); break; } p._road = true; p.anim = 'walk'; if (this.go(p, v.x - Math.cos(v.heading) * (v._t.width / 2 + 0.4), v.z - Math.sin(v.heading) * (v._t.width / 2 + 0.4), 2.2, dt) < 0.7) this.backToCar(p); break; }
      default: break; // scripted: clerk, mission and police peds are moved by their owners
    }
  }
  canGoBack(p) { const v = p._own; return !!v && !v._gone && !v.driver && !v.wreck && !v._stolen && dist(p.x, p.z, v.x, v.z) < 40; }
  backToCar(p) { const v = p._own; v.driver = 'npc'; v.occupants = 1; v._stay = false; const T = this.sim.traffic; T.adopt(v); this.remove(p); }
  /** Moving vehicles against people. */
  contacts() {
    const sim = this.sim, V = sim.vehicles.loose, H = this.hash;
    for (let i = 0; i < V.length; i++) {
      const v = V[i], sp2 = v.vx * v.vx + v.vz * v.vz; if (sp2 < 1) continue; const c = H.query(v.x, v.z, v._t.rad + 0.6), sh = Math.sin(v.heading), ch = Math.cos(v.heading);
      for (let k = 0; k < c; k++) {
        const p = H.out[k]; if (p._st === 'dead' || Math.abs(p.y - v.y) > 1.8 || sim.t - p._seen < 0.5 || p._inCar) continue; const dx = p.x - v.x, dz = p.z - v.z, f = dx * sh - dz * ch, r = dx * ch + dz * sh; if (Math.abs(f) > v._t.length / 2 + 0.3 || Math.abs(r) > v._t.width / 2 + 0.3) continue;
        const s = Math.sqrt(sp2); if (s < 2.5) { p.x += (r > 0 ? ch : -ch) * 0.1; p.z += (r > 0 ? sh : -sh) * 0.1; continue; } p._seen = sim.t; const by = v.driver === 'player' ? 'player' : 'car';
        sim.emit('pedHit', { x: p.x, y: p.y + 1, z: p.z, force: Math.min(1, s / 20), player: by === 'player' }); this.hurt(p, Math.max(5, (s - 3) * 9), by, v.vx * 0.75 + ch * r * 2, v.vz * 0.75 + sh * r * 2, 'car'); v.vx *= 1 - 60 / (v._t.mass + 60); v.vz *= 1 - 60 / (v._t.mass + 60); if (by === 'player') { sim.vehicles.damage(v, s * 0.8, null); this.film(p.x, p.z); }
      }
    }
  }
  step(dt) {
    const T = ++this.tick, L = this.list, pl = this.sim.state.player, R = this.inRoad, l = this.sim.load, near = 2500 * l * l + 400 * (1 - l), far = 14400 * l * l + 2500 * (1 - l), slow = l < 0.5 ? 6 : 4; R.length = 0;
    for (let i = L.length - 1; i >= 0; i--) {
      const p = L[i], dx = p.x - pl.x, dz = p.z - pl.z, d2 = dx * dx + dz * dz, k = this.noLOD || p.kind !== 'civ' ? 1 : d2 < near ? 1 : d2 < far ? 2 : slow; if ((T + p.id) % (k * 4) === 0 && p._st !== 'dead') this.think(p, k * 4 * dt); if ((T + p.id) % k === 0) this.act(p, k * dt); if (p._road && p._st !== 'dead' || p._st === 'down') R.push(p);
    }
  }
}
