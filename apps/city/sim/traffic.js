// Civilian traffic: cars ride lane paths with IDM + MOBIL, reserve junction connectors, and only become rigid bodies when touched.
import { clamp, wrap, dist, headingOf, removeOf, approach, settle } from './util.js';
import { LANE_W, DENSITY, RED, AMBER, GREEN } from './roadnet.js';
import { TYPES, pickType, RAIL, LOOSE, PARKED } from './vehicles.js';
import { drivePath, resetDrive } from './driver.js';
import { Lots } from './lots.js';

const EDGE_WEIGHT = [6, 6, 5, 3.5, 2, 0.7, 0.05];
const _p = { seg: 0, px: 0, pz: 0, py: 0, ph: 0 }, _q = { seg: 0, px: 0, pz: 0, py: 0, ph: 0 }, _lead = { gap: 0, v: 0, npc: null }, _n = {};
export const SPAWN_MAX = 270, DESPAWN = 330, HELD = 1e12;
const PARK_TYPES = ['sedan', 'compact', 'suv', 'pickup', 'sports', 'sedan', 'compact', 'scooter', 'moto', 'van'], KERB = ['sedan', 'suv', 'compact', 'suv', 'sedan', 'suv', 'compact', 'pickup', 'sedan', 'suv'], SIG = ['r', 'y', 'g'];

const PUSH = { pushy: true, grip: 0.5 };
export class Traffic {
  constructor(sim) {
    this.sim = sim; this.net = sim.net; this.cars = []; this.target = 52; this.cx = 1e9; this.cz = 1e9; this.edges = []; this.wts = []; this.wsum = 0; this.tick = 0; this.noLOD = false; this.cap = 0;
    this.stats = { redStops: 0, redRuns: 0, spawns: 0, despawns: 0, laneChanges: 0, maxFollowerBrake: 0, rage: 0, visSpawn: 0, visDespawn: 0, unstick: 0 }; this.parked = []; this.spots = new Set(); this.lots = new Lots(sim);
  }
  /** 24 h demand curve for moving traffic. */
  /** Under load, cars nobody looks at move at 15 Hz. */
  unseen(n, pl) { const d = dist(n.v.x, n.v.z, pl.x, pl.z); return d > 45 && !this.sim.visible(n.v.x, n.v.z, d, 1e9); }
  timeFactor() { const h = this.sim.state.time / 3600, g = (c, w, a) => a * Math.exp(-(((((h - c + 36) % 24) - 12) / w) ** 2)); return clamp(0.32 + g(8, 2, 0.6) + g(17.5, 3, 0.72) + g(13, 3.5, 0.42) + g(22, 2.6, 0.38), 0.2, 1.1); }
  create(path, s, type, speed) {
    const sim = this.sim, r = sim.rng, t = TYPES[type]; path.at(s, _p); const v = sim.vehicles.create(type, _p.px, _p.pz, _p.ph, _p.py); v._mode = RAIL; v.driver = 'npc'; v.occupants = 1; if (type === 'taxi') v.color = 0xf2b51d;
    // s is the front axle; ov is the front overhang
    const n = { v, id: v.id, path, s, seg: 0, spd: speed, acc: 0, thinkA: 0, dtT: 0, q: [], ci: 0, held: [], heldAt: [], odo: 0, lat: 0, latT: 0, a: r.range(1.7, 2.5), b: 2.6, T: r.range(1.0, 1.5), s0: r.range(2.0, 2.7), v0: r.range(0.88, 1.12), wait: 0, block: 0, reason: '', red: false, stopRed: false, mood: 'calm', moodT: 0, temper: r.next(), stopped: null, state: 'rail', stun: 0, rx: 0, rz: 0, len: t.length, ov: (t.length - t.L) / 2 + 0.05, px: 0, pz: 0, py: 0, ph: 0, lcT: r.range(1, 5), laneT: 0, dodge: 0, hit: null, hold: false, old: null, drv: null, stuck: 0, plan: [], hornT: 0, dead: false, boot: false, reacted: -99, rjT: 0, left: false, dy: undefined, dyT: 0, owe: 0, freeT: 0, siren: -99, deadT: undefined };
    v._npc = settle('driver', n); n.rx = _p.px - Math.sin(_p.ph) * t.L; n.rz = _p.pz + Math.cos(_p.ph) * t.L; this.insert(n); this.extend(n); this.place(n, 0); this.cars.push(n); this.stats.spawns++; return n;
  }
  insert(n) { const c = n.path.cars; let i = c.length; c.push(n); while (i > 0 && c[i - 1].s > n.s) { c[i] = c[i - 1]; i--; } c[i] = n; }
  leave(n) { const c = n.path.cars, i = c.indexOf(n); if (i >= 0) { for (let k = i; k < c.length - 1; k++) c[k] = c[k + 1]; c.length--; } }
  release(n) { for (let i = 0; i < n.held.length; i++) n.held[i].resv--; n.held.length = 0; n.heldAt.length = 0; n.ci = 0; }
  detach(v) { const n = v._npc; if (!n) return; if (n.state === 'rail') { this.leave(n); this.release(n); } removeOf(this.cars, n); v._npc = null; if (v._mode === RAIL) v._mode = LOOSE; }
  despawn(n) { this.stats.despawns++; const v = n.v; this.detach(v); this.sim.vehicles.remove(v); }
  /** rail → rigid body */
  knock(v) { const n = v._npc; v._mode = LOOSE; if (!n || n.state !== 'rail') return; this.leave(n); this.release(n); n.state = 'loose'; n.ax = undefined; n.tryT = 0; n.stun = this.sim.rng.range(0.8, 2.2); n.drv = null; n.stuck = 0; v._sleep = 0; v._surfT = 0; v.w = 0; v._cx = 1e9; v._gy = v.y; }

  w(c) { return (c.step ? 0.004 : 1) * EDGE_WEIGHT[this.net.cls[c.to.edge]] * (c.turn === 0 ? 2.2 : c.turn === 2 ? 0.05 : 1) * (this.net.next(c.to.edge).length ? 1 : 0.02); }
  /** A one-way street that leads nowhere we know of: nobody turns into it who has a choice. */
  sink(e, depth = 3) { const N = this.net.next(e); if (!N.length) return true; if (!depth) return false; for (let i = 0; i < N.length; i++) if (!this.sink(N[i], depth - 1)) return false; return true; }
  go(c) { const w = this.w(c); return this.sim.live && (this.sink(c.to.edge) || this.net.single(c.to.edge)) ? w * 1e-4 : w; }
  extend(n) { // keep a planned chain of connectors covering the braking distance
    let last = n.q.length ? n.q[n.q.length - 1].to : n.path.kind === 1 ? n.path.to : n.path, len = n.path.len - n.s; for (let i = 0; i < n.q.length; i++) len += n.q[i].len + n.q[i].to.len;
    while (n.q.length < 6 && len < 90) {
      const cs = this.net.connectors(last); if (!cs.length) return; let c = cs[0];
      if (cs.length > 1) { let w = 0; for (let i = 0; i < cs.length; i++) w += this.go(cs[i]); let r = this.sim.rng.next() * w; for (let i = 0; i < cs.length; i++) { r -= this.go(cs[i]); if (r <= 0) { c = cs[i]; break; } } }
      n.q.push(c); last = c.to; len += c.len + last.len;
    }
  }
  /** Position f metres ahead of the front axle along the planned chain. */
  ahead(n, f, o) {
    let p = n.path, s = n.s + f, i = 0; o.seg = n.seg;
    while (s > p.len) { const nx = p.kind === 1 ? p.to : n.q[i++]; if (!nx) { s = p.len; break; } s -= p.len; p = nx; o.seg = 0; }
    return p.at(s, o);
  }
  idm(n, v, gap, dv, v0, s0 = n.s0) { const ss = s0 + Math.max(0, v * n.T + (v * dv) / (2 * Math.sqrt(n.a * n.b))), f = (v / v0) ** 4, g = Math.max(0.1, gap); return n.a * (1 - f - (ss / g) * (ss / g)); }
  /** Next car on our planned chain; fills _lead. Cars on a sibling connector count until their tail has cleared the fork. */
  leader(n, look) {
    let p = n.path, d = -n.s, i = 0, k = p.cars.indexOf(n) + 1, best = 1e9; _lead.npc = null;
    if (p.kind === 1) best = this.fork(n, p, d, n.s, best);
    else if (n.old && Math.abs(n.lat) > 0.9 && n.old.edge === p.edge) { const L = n.old.cars; for (let j = 0; j < L.length; j++) if (L[j].s > n.s) { const o = L[j], g = d + o.s - (o.len - o.ov) - n.ov; best = g; this.setLead(n, o, d); break; } } // still half in the lane we are leaving
    if (p.kind === 0) { const A = this.net._lanes[p.edge]; for (let l = p.lane - 1; l <= p.lane + 1; l += 2) { const q = A[l]; if (q) for (let j = 0; j < q.cars.length; j++) { const o = q.cars[j]; if (o.s <= n.s || o.lat * this.net.sd * (p.lane - l) < 0.8) continue; const g = d + o.s - (o.len - o.ov) - n.ov; if (g < best) { best = g; this.setLead(n, o, d); } break; } } } // someone still pulling out of our lane, or going round something and sticking into it
    for (;;) {
      if (k < p.cars.length) { const o = p.cars[k]; if (d + o.s - (o.len - o.ov) - n.ov < best) this.setLead(n, o, d); return true; }
      if (best < 1e9) return true; if (p.kind === 0 && n.q[i] && p.next) best = this.fork(n, n.q[i], d + p.len, -1, best);
      d += p.len; if (d > look) return best < 1e9; const nx = p.kind === 1 ? p.to : n.q[i++]; if (!nx) return best < 1e9; p = nx; k = 0;
    }
  }
  fork(n, c, d, from, best) {
    const L = c.from.next; if (!L) return best; /* the roads grew while this car was crossing */ for (let j = 0; j < L.length; j++) { const q = L[j]; if (q === c) continue; let at = c.fork?.get(q); if (at === undefined) at = this.net.forkAt(c, q); for (let k = 0; k < q.cars.length; k++) { const o = q.cars[k], tail = o.s - (o.len - o.ov); if (o.s <= from || tail > at) continue; const g = d + tail - n.ov; if (g < best) { best = g; this.setLead(n, o, d); } break; } const o = q.to !== c.to && q.to.cars[0]; if (o) { const tail = q.len + o.s - (o.len - o.ov), g = d + tail - n.ov; if (q.len > from && tail < at && g < best) { best = g; this.setLead(n, o, d + q.len); } } /* already on its next road, the tail still in the fork */ } return best;
  }
  setLead(n, o, d) { _lead.npc = o; _lead.gap = d + o.s - (o.len - o.ov) - n.ov; _lead.v = o.spd; return true; }

  /** Two streams may turn into neighbouring lanes of one road side by side, but not when one of them is a bus or a truck: it needs both. */
  wide(n, c) {
    const net = this.net, u = c.node, big = n.len > 8; for (let i = net.firstIn[u]; i < net.firstIn[u + 1]; i++) { const e = net.inEdges[i]; if (e === c.edge) continue; for (let l = net.lanes(e) - 1; l >= 0; l--) { const N = net.lane(e, l).next; if (N) for (const k of N) if (k.resv > 0 && k.to.edge === c.to.edge && (big || this.cars.some((m) => m.len > 8 && m.held.includes(k)))) return true; } } return false;
  }
  rolling(c, n) { for (let i = 0; i < this.cars.length; i++) { const m = this.cars[i]; if (m !== n && m.spd > 1 && m.held.includes(c)) return true; } return false; }
  canEnter(n, c, depth) {
    const net = this.net, to = c.to, late = n.wait, sig = net.phase[c.edge], conf = net.conflicts(c), cl = net.cls[c.edge]; n.reason = '';
    if (late < 30 && to.cars.length) { const l0 = to.cars[0], rear = l0.s - (l0.len - l0.ov); if (l0.spd < 2.5 && rear < n.len + 2.5) { n.reason = 'exit'; return false; } } // never block the box
    for (let i = 0; i < conf.length; i++) { const o = conf[i]; let held = o.resv; if (held) for (let h = 0; h < n.held.length; h++) if (n.held[h] === o) held--; if (held > 0 && (late < 38 || this.rolling(o, n))) { n.reason = 'resv'; return false; } } // patience ends only in a standoff
    if (late < 38) { const F = net.fouls(c); for (let i = 0; i < F.length; i++) { const f = F[i], L = f.cars, m = L[L.length - 1]; if ((m && m !== n && m.ci === 0 && f.len - m.s < 3) || (f.len < 8 && this.feeding(f))) { n.reason = 'resv'; return false; } } } // someone waits, or is about to, at a line so close that we would scrape along them
    if (late < 38 && net.lanes(to.edge) > 1 && this.wide(n, c)) { n.reason = 'wide'; return false; }
    if (late < 14) for (let i = 0; i < conf.length; i++) {
      const o = conf[i]; if (o.edge === c.edge) continue; let yieldTo;
      if (sig === 0 || sig === 1) yieldTo = net.phase[o.edge] === sig && (c.turn < 0 || c.turn === 2) && o.turn >= 0 && o.turn !== 2;
      else if (sig === 2) yieldTo = false; else if (net.phase[o.edge] === 2) yieldTo = true;
      else { const oc = net.cls[o.edge]; yieldTo = oc < cl || (oc === cl && c.turn !== 0 && o.turn === 0); }
      if (!yieldTo) continue; const need = c.len / Math.max(3, Math.min(c.speed, n.spd + 3)) + 1.6, L = o.from.cars;
      for (let k = L.length - 1; k >= 0; k--) { const m = L[k]; if (m === n || m.q[0] !== o) continue; const d = o.from.len - m.s; if (d > 60) break; if ((m.spd < 1 && d > 4) || (m.spd < 0.5 && m.reason === 'exit')) continue; if (d / Math.max(2, m.spd) < need) { n.reason = 'yield'; return false; } }
    }
    if (depth && to.len < n.len + 4) { const nx = n.q[n.q.indexOf(c) + 1]; if (nx) { if (late < (net.inWay(to) ? 38 : 12) && net.signal(nx.edge, this.sim.t) !== GREEN) { n.reason = 'red2'; return false; } if (!this.canEnter(n, nx, depth - 1)) return false; } }
    return true;
  }
  uncommit(n, i) { for (let k = i; k < n.ci; k++) { const h = n.held.lastIndexOf(n.q[k]); if (h >= 0 && n.heldAt[h] === HELD) { n.held[h].resv--; n.held.splice(h, 1); n.heldAt.splice(h, 1); } } n.ci = i; }
  stopSign(c) { // stop on the minor road; all-way stop where four equal small streets meet
    if (c.stop !== undefined) return c.stop; const net = this.net, node = c.node; let s = false;
    if (net.phase[c.edge] < 0 && net.roadsAt(node) > 2) { const cl = net.cls[c.edge]; let mn = 9, eq = 0; for (let i = net.firstIn[node]; i < net.firstIn[node + 1]; i++) { const k = net.cls[net.inEdges[i]]; mn = Math.min(mn, k); if (k === cl) eq++; } s = cl > mn || (cl >= 4 && eq >= 4); } return (c.stop = s);
  }

  think(n) {
    const sim = this.sim, net = this.net, v = n.spd, panic = n.mood === 'panic', p = n.path, lim = (p.kind ? p.speed : p.speed * n.v0) * (panic ? 1.5 : 1) * (1 - 0.15 * sim.env.wet) * (n.siren > sim.t ? 0.45 : 1), look = 14 + v * 2 + (v * v) / 4, v0 = Math.max(lim, v); let a = n.a * (1 - (v / lim) ** 4); if (v > lim * 1.05) a = Math.max(a, -2.2);
    this.extend(n);
    if (this.leader(n, look)) a = Math.min(a, _lead.gap < 0.6 ? -8 : this.idm(n, v, _lead.gap, v - _lead.v, v0));
    // stop lines and corner speeds along the plan
    let d = p.len - n.s, red = false; if (p.kind === 1) d += p.to.len;
    for (let i = 0; i < n.q.length && d < look + 6; i++) {
      const c = n.q[i];
      if (v > c.speed && !panic) { const need = (v * v - c.speed * c.speed) / (2 * Math.max(0.5, d)); if (need > 1.3) a = Math.min(a, -Math.min(need * 1.1, 5)); }
      if (i < n.ci && !panic && d - n.ov - 0.5 > (v * v) / 6 + 0.6 && net.signal(c.edge, sim.t) === RED) this.uncommit(n, i); // it went red while we were still well short of the line
      if (i >= n.ci) {
        const col = panic ? GREEN : net.signal(c.edge, sim.t), dl = d - n.ov - 0.5, bd = (v * v) / (2 * 3.2); let stop = false;
        if (col === RED) stop = red = !(dl < -0.2 && v > 1); else if (col === AMBER) stop = red = dl > bd;
        if (!stop) {
          if (!panic && n.stopped !== c && this.stopSign(c)) { if (v < 0.5 && dl < 4) n.stopped = c; stop = true; }
          else if (dl < bd + 5 + v * 0.8) { if (this.canEnter(n, c, 2)) { n.held.push(c); n.heldAt.push(HELD); c.resv++; n.ci = i + 1; } else stop = true; }
          else break;
        }
        if (stop) { a = Math.min(a, dl < 0.4 ? -6 : this.idm(n, v, dl + 0.3, v, v0, 0.8)); break; }
      }
      d += c.len + c.to.len;
    }
    if (!n.q.length && p.kind === 0) { const g = p.len - n.s - n.ov; a = Math.min(a, this.idm(n, v, g, v, v0)); if (g < 5) n.dead = true; }
    if (n.dead && v < 0.3 && sim.live && (n.deadT = (n.deadT ?? 0) + n.dtT) > 5) { this.bail(n, 'park'); return; } n.red = red; if (n.hold) a = Math.min(a, -2.2); a = this.obstacles(n, v, a, look, v0); n.thinkA = clamp(a, -8.5, n.a * (panic ? 1.6 : 1));
    if (v < 0.35 && !red) n.wait += n.dtT; else if (v > 1.5) n.wait = 0;
    if (n.moodT > 0 && (n.moodT -= n.dtT) <= 0) n.mood = 'calm';
    if ((n.lcT -= n.dtT) <= 0) { n.lcT = 1.2 + (n.id % 5) * 0.2; if (v > 3 || n.block > 1.2) this.mobil(n, lim); }
  }
  /** A siren behind or coming the other way: moving cars edge to their own kerb and slow down until it is past. */
  giveWay(v) {
    const sh = Math.sin(v.heading), ch = Math.cos(v.heading); for (const n of this.cars) { if (n.state !== 'rail' || n.path.kind !== 0 || n.spd < 1.5 || n.mood === 'panic' || (n.dodge > 0 && !(n.siren > this.sim.t))) continue; const dx = n.px - v.x, dz = n.pz - v.z, f = dx * sh - dz * ch; if (f < 3 || f > 48 || Math.abs(dx * ch + dz * sh) > 7 || Math.abs(n.v.y - v.y) > 2.5) continue; if (Math.abs(Math.sin(n.ph - v.heading)) > 0.4) continue;
      n.siren = this.sim.t + 1; if (n.path.lane === this.net.lanes(n.path.edge) - 1 && n.path.len - n.s > 14) { n.latT = (this.net.park(n.path.edge) ? 0.45 : 0.9) * this.net.sd; n.dodge = 1; } }
  }
  honk(n, next, dur) { if (n.hornT > 0) return; n.hornT = next; n.v.horn = dur; this.sim.emit('horn', { x: n.v.x, y: n.v.y, z: n.v.z, vehicle: n.id }); }
  /** Rigid bodies, people and the player in our way. */
  obstacles(n, v, a, look, v0) {
    const sim = this.sim, car = n.v, L = sim.roadUsers, hx = Math.sin(car.heading), hz = -Math.cos(car.heading), hw = car._t.width / 2, maxF = Math.min(look, 60); let hit = null, hg = 1e9; n.hornT -= n.dtT;
    for (let i = 0; i < L.length; i++) {
      const o = L[i], dx = o.x - n.px, dz = o.z - n.pz, d2 = dx * dx + dz * dz; if (o === car || d2 > maxF * maxF || dx * hx + dz * hz < -1 || Math.abs(o.y - car.y) > 2.5) continue;
      const f = Math.sqrt(d2); this.ahead(n, f, _q); const ex = o.x - _q.px, ez = o.z - _q.pz, ch = Math.cos(_q.ph), sh = Math.sin(_q.ph), lat = ex * ch + ez * sh - (n.dodge > 0 || n.laneT > 0 ? n.latT : n.lat), t = o._t; let ow = 0.4, ol = 0.4;
      if (t) { const c = Math.abs(Math.cos(o.heading - _q.ph)), s = Math.abs(Math.sin(o.heading - _q.ph)); ow = (t.width * c + t.length * s) / 2; ol = (t.length * c + t.width * s) / 2; }
      const m = hw + ow + (t ? 0.25 : 0.5), al = Math.abs(lat); if (al > m) { if (t && al > m + 3) continue; const fut = lat + ((o.vx || 0) * ch + (o.vz || 0) * sh) * clamp(f / Math.max(4, v), 0, 1.5); if (Math.abs(fut) > m && fut * lat > 0) continue; }
      const g = f - ol - n.ov; if (g < hg) { hg = g; hit = o; }
    }
    n.hit = hit; if (!hit) { n.block = 0; return a; }
    const vo = Math.max(0, (hit.vx || 0) * hx + (hit.vz || 0) * hz); a = Math.min(a, hg < 0.8 ? -9 : this.idm(n, v, hg, v - vo, v0));
    if (a < -5 && v > 3) this.honk(n, 4, 0.4);
    if (v < 0.5 && !n.red) {
      n.block += n.dtT; if (n.block > 2 + n.temper * 3) this.honk(n, 2.5 + n.temper * 4, 0.5);
      if (n.block > 4 && n.dodge <= 0) this.tryDodge(n, hit); if (n.wait > 28 && n.block > 1 && hg < 12 && sim.live) { this.knock(car); n.stun = 0; n.freeT = 7; n.wait = n.block = 0; return a; } // no way round on the rails: shove past
      if (n.block > 14 && n.temper > 0.75 && n.mood === 'calm' && (hit === sim.playerVehicle || hit === sim.state.player)) this.rage(n);
    }
    return a;
  }
  tryDodge(n, o) { // go round a stationary obstruction when the other side is free
    const p = n.path, late = this.sim.live && n.block > 9, t1 = n.v._t; if (p.kind !== 0) return; const rev = this.net.g.edgeReverse[p.edge], ch = Math.cos(n.ph), sh = Math.sin(n.ph), c0 = o._t ? Math.abs(Math.cos(o.heading - n.ph)) : 1, s0 = o._t ? Math.sqrt(1 - c0 * c0) : 0, need = ((o._t ? o._t.width * c0 + o._t.length * s0 : 1) + t1.width) / 2 + (late ? 0.35 : 0.6), max = late ? 5.4 : 3.8, lat = (o.x - n.px) * ch + (o.z - n.pz) * sh, l = lat - need, r = lat + need;
    for (const t of Math.abs(l) < Math.abs(r) ? [l, r] : [r, l]) if (Math.abs(t) <= max && this.passable(n, o, t, t - lat, rev, late)) { n.latT = t; n.dodge = late ? 7 : 5; n.block = 0; return; }
  }
  /** Room for car n beside obstacle o, `side` metres to its right (t: from the lane's middle)? */
  passable(n, o, t, side, rev, late) {
    const p = n.path, ch = Math.cos(n.ph), sh = Math.sin(n.ph), w = n.v._t.width; if (t * this.net.sd < -1 && rev >= 0 && p.lane === 0) for (const m of this.net.lane(rev, 0).cars) { const d = dist(m.px, m.pz, n.px, n.pz); if (late ? d < 14 || (m.spd > 1 && d < 40) : d < 45) return false; }
    const fo = (o.x - n.px) * sh - (o.z - n.pz) * ch; for (const m of this.cars) { if (m === n || m.state !== 'rail') continue; const dx = m.v.x - n.px, dz = m.v.z - n.pz, l = dx * ch + dz * sh, f = dx * sh - dz * ch; if (f > -16 && f < fo + 12 && Math.abs(l) > 1.2 && Math.abs(l - t) < (w + m.v._t.width) / 2 + 0.3 && Math.abs(m.v.y - n.v.y) < 2.5) return false; }
    const x = o.x + ch * side, z = o.z + sh * side; for (const m of this.sim.vehicles.loose) { if (m === o || m === n.v || dist(m.x, m.z, x, z) > 9) continue; const dx = m.x - x, dz = m.z - z, c = Math.abs(Math.cos(m.heading - n.ph)), s = Math.sqrt(1 - c * c); if (Math.abs(dx * ch + dz * sh) < (w + m._t.width * c + m._t.length * s) / 2 + (late ? 0.1 : 0.25) && Math.abs(dx * sh - dz * ch) < (m._t.length * c + m._t.width * s) / 2 + 3) return false; }
    return !this.sim.env.inside(x, z);
  }
  /** Station on another lane of the same road right beside the car (not the same share of its length: lanes differ in bends); _p.off: how far to the side the car is of it. */
  beside(n, q) {
    const p = n.path; let s = (n.s / p.len) * q.len; _p.seg = 0; p.at(n.s, _p); const x = _p.px + Math.cos(_p.ph) * n.lat, z = _p.pz + Math.sin(_p.ph) * n.lat;
    for (let k = 0; k < 4; k++) { _p.seg = 0; q.at(s, _p); s = clamp(s + (x - _p.px) * Math.sin(_p.ph) - (z - _p.pz) * Math.cos(_p.ph), 0.1, q.len - 0.1); } _p.seg = 0; q.at(s, _p); _p.off = (x - _p.px) * Math.cos(_p.ph) + (z - _p.pz) * Math.sin(_p.ph); return s;
  }
  mobil(n, lim) {
    const p = n.path, e = p.edge; if (p.kind !== 0 || n.ci > 0 || n.dodge > 0 || p.len - n.s < (n.block > 1.2 ? 12 : 30) || n.s < 6 || Math.abs(n.lat) > 0.2) return; const N = this.net.lanes(e); if (N < 2) return;
    const free = n.a * (1 - (n.spd / lim) ** 4), cur = n.block > 1.2 ? -4 : this.leader(n, 80) ? this.idm(n, n.spd, _lead.gap, n.spd - _lead.v, lim) : free; let best = 0.25 + (n.temper < 0.3 ? 0.4 : 0), bl = null, bf = 0;
    for (let d = -1; d <= 1; d += 2) {
      const l = p.lane + d; if (l < 0 || l >= N) continue; const q = this.net.lane(e, l), s = this.beside(n, q); let f = null, a = null; for (let i = 0; i < q.cars.length; i++) { if (q.cars[i].s <= s) f = q.cars[i]; else { a = q.cars[i]; break; } }
      let mine = free, theirs = 0; if (a) { const g = a.s - (a.len - a.ov) - s - n.ov; if (g < 4) continue; mine = Math.min(mine, this.idm(n, n.spd, g, n.spd - a.spd, lim)); }
      if (f) { const g = s - (n.len - n.ov) - f.s - f.ov; if (g < 4) continue; theirs = this.idm(f, f.spd, g, f.spd - n.spd, Math.max(f.path.speed * f.v0, f.spd)); if (theirs < -3) continue; }
      else if (s < 40 && this.feeding(q)) continue;
      if (mine < -2.5) continue; const gain = mine - cur + 0.15 * Math.min(0, theirs); if (gain > best) { best = gain; bl = q; bf = theirs; }
    }
    if (!bl) return; this.stats.laneChanges++; this.stats.maxFollowerBrake = Math.max(this.stats.maxFollowerBrake, -bf); const d = bl.lane - p.lane, s = this.beside(n, bl), side = _p.off; this.leave(n); n.old = p; n.path = bl; n.s = s; n.seg = 0; n.lat = side; n.latT = 0; n.q.length = 0; this.insert(n); this.extend(n); n.v.indicator = d * this.net.sd; n.laneT = 2.5;
  }
  feeding(q) { // is a car on a connector that ends in lane q?
    const net = this.net, u = net.g.edgeFrom[q.edge]; for (let i = net.firstIn[u]; i < net.firstIn[u + 1]; i++) { const ls = net._lanes[net.inEdges[i]]; if (ls) for (let l = 0; l < ls.length; l++) { const nx = ls[l]?.next; if (nx) for (let k = 0; k < nx.length; k++) if (nx[k].to === q && nx[k].resv > 0) return true; } } return false;
  }

  place(n, dt) {
    const v = n.v, t = v._t; n.path.at(n.s, n); if (n.lat !== 0) { n.px += Math.cos(n.ph) * n.lat; n.pz += Math.sin(n.ph) * n.lat; }
    // the rear axle trails the front one, so long vehicles cut corners as real ones do
    let dx = n.px - n.rx, dz = n.pz - n.rz, d = Math.sqrt(dx * dx + dz * dz); if (d < 0.01) { dx = Math.sin(n.ph); dz = -Math.cos(n.ph); d = 1; } dx /= d; dz /= d; n.rx = n.px - dx * t.L; n.rz = n.pz - dz * t.L; const h = headingOf(dx, dz), rate = 9 * dt * (1 + n.spd / 5); v.x = n.px - dx * t.a; v.z = n.pz - dz * t.a;
    if (!dt || (this.sim.tick + v.id) % 8 === 0) { const y = n.py, q = this.sim.env.floor(v.x, v.z, y + 0.7) - y; n.dyT = q > -2.5 && q < 0.7 ? q : 0; if (!dt) n.dy = n.dyT; } /* the street bends between the points of the path */ n.dy = (n.dy ?? 0) + (n.dyT - (n.dy ?? 0)) * Math.min(1, dt * 9); const Y = n.py + n.dy; v.y = dt ? v.y + clamp(Y - v.y, -rate, rate) : Y; v.w = dt ? wrap(h - v.heading) / dt : 0; v.heading = h; v.speed = n.spd; v.vx = dx * n.spd; v.vz = dz * n.spd; if (!dt) { this.sim.vehicles.lean(v); v.pitch = v._gp; v.roll = v._gq; return; } if ((this.sim.tick + v.id) % 8 === 0) this.sim.vehicles.lean(v);
    v.steer += (clamp(wrap(n.ph - h) * 1.2, -0.6, 0.6) - v.steer) * 0.3; v.pitch += (clamp(n.acc * 0.007, -0.05, 0.04) + v._gp - v.pitch) * Math.min(1, dt * 7); const lat = n.spd * v.w; v.roll += ((t.two ? clamp(lat / 9.81, -0.7, 0.7) : clamp(-lat * 0.009, -0.06, 0.06)) + v._gq - v.roll) * Math.min(1, dt * 6); v.wheelSpin = (v.wheelSpin + (n.spd * dt) / 0.33) % 6.2831853; v.rpm = clamp(0.2 + ((n.spd / t.top) * 5 % 1) * 0.4 + (n.acc > 0 ? 0.15 : 0), 0, 1);
  }
  move(n, dt) {
    const v = n.v, net = this.net; n.acc = approach(n.acc, n.thinkA, dt * (n.thinkA < n.acc ? 28 : 7)); let ns = n.spd + n.acc * dt; if (ns < 0) { ns = 0; if (n.acc < 0) n.acc = 0; } const ds = (n.spd + ns) * 0.5 * dt; n.spd = ns; n.s += ds; n.odo += ds; v.brake = n.acc < -0.6 || (ns < 0.1 && n.thinkA <= 0.1);
    while (n.s > n.path.len) {
      const p = n.path, nx = p.kind === 1 ? p.to : n.q[0]; if (!nx) { n.s = p.len; n.spd = 0; n.dead = true; break; } this.leave(n);
      if (p.kind === 0) { // crossing a stop line
        if (n.ci > 0) n.ci--; else { nx.resv++; n.held.push(nx); n.heldAt.push(HELD); } const ph = net.phase[p.edge];
        if (ph === 0 || ph === 1) { if (net.signal(p.edge, this.sim.t) === RED && n.mood !== 'panic') this.stats.redRuns++; else if (n.stopRed) this.stats.redStops++; } n.stopRed = false; n.q.shift(); n.wait = 0;
      } else for (let i = 0; i < n.held.length; i++) if (n.held[i] === p && n.heldAt[i] === HELD) { n.heldAt[i] = n.odo + n.len - n.ov + 0.6; break; }
      n.s -= p.len; n.path = nx; n.seg = 0; this.insert(n);
    }
    if (n.red && n.spd < 0.3) n.stopRed = true;
    for (let i = 0; i < n.held.length; i++) if (n.heldAt[i] <= n.odo) { n.held[i].resv--; for (let k = i; k < n.held.length - 1; k++) { n.held[k] = n.held[k + 1]; n.heldAt[k] = n.heldAt[k + 1]; } n.held.length--; n.heldAt.length--; i--; }
    if (n.dodge > 0 && (n.dodge -= dt) <= 0) n.latT = 0; if (n.lat !== n.latT) n.lat = approach(n.lat, n.latT, (n.dodge > 0 || n.hit ? n.spd * 0.55 : Math.min(1.7, n.spd * 0.25)) * dt); // only while rolling: a standing car cannot slide sideways
    if (n.laneT > 0) { n.laneT -= dt; if (n.laneT <= 0) v.indicator = 0; } else { const c = n.path.kind === 1 ? n.path : n.path.len - n.s < 35 ? n.q[0] : null; v.indicator = c && (c.turn === 1 || c.turn === -1) ? c.turn * net.sd : 0; }
    this.place(n, dt);
  }

  /** A civil driver whose car was shoved off its rails: stop, react, then rejoin the nearest lane. */
  looseThink(n, dt) {
    const v = n.v, sim = this.sim, net = this.net; if (n.stun > 0) { n.stun -= dt; v._thr = 0; v._brk = Math.abs(v.speed) > 0.4 ? 0.8 : 0; v._str = 0; v._stay = true; return; } v._stay = false;
    if (v._limp && v.health < v.maxHealth * 0.12) { this.bail(n, 'flee'); return; }
    // getting somewhere is what counts: a wedged car that rocks to and fro has speed, but stays where it is
    if (n.ax === undefined || dist(v.x, v.z, n.ax, n.az) > 12 /* past whatever it is stuck on */) { n.ax = v.x; n.az = v.z; n.atT = 0; } else if ((n.atT += dt) > 12) { n.stuck = Math.max(n.stuck, 9); /* out of sight it goes */ if (sim.live && n.atT > 32) { this.bail(n, 'park'); return; } /* the driver gives up and walks */ if (n.atT - (n.tryT ?? 0) > 10 || n.atT < (n.tryT ?? 0)) { n.tryT = n.atT; n.freeT = 7; n.drv = null; } } // another way, and pushing
    if (!n.drv) { if (!net.nearest(v.x, v.z, 40, _n, v.heading, 5, null, v.y)) { v._brk = 1; v._stay = true; n.stuck += dt; return; } n.plan.length = 0; n.plan.push(_n.edge); for (let i = 0; i < 4; i++) { const nx = net.next(n.plan[n.plan.length - 1]); if (nx.length) n.plan.push(nx[sim.rng.int(nx.length)]); } n.drv = resetDrive(null); net.lanePoints(n.plan, n.drv.pts); }
    const left = drivePath(sim, v, n.drv, n.freeT > 0 ? 5 : 9, dt, n.freeT > 0 ? PUSH : undefined); if (Math.abs(v.speed) < 0.6) n.stuck += dt; else n.stuck = Math.max(0, n.stuck - dt * 0.5); if (left < 6) n.drv = null;
    if ((n.freeT = (n.freeT ?? 0) - dt) > 0) return; if ((n.rjT -= dt) < 0) { n.rjT = 0.25; if (v.speed > 1.5 && net.nearest(v.x, v.z, 14, _n, v.heading, 6, null, v.y)) { const e = _n.edge; for (let l = 0; l < net.lanes(e); l++) if (this.rejoin(n, net.lane(e, l))) break; } }
  }
  rejoin(n, p) {
    const v = n.v, sh = Math.sin(v.heading), ch = Math.cos(v.heading), hx = v.x + sh * v._t.a, hz = v.z - ch * v._t.a; let bs = -1, bd = 1.1; _p.seg = 0; for (let s = 0; s < p.len; s += 1) { p.at(s, _p); const d = dist(_p.px, _p.pz, hx, hz); if (d < bd) { bd = d; bs = s; } } if (bs < 0) return false; p.at(bs, _p); if (Math.abs(wrap(_p.ph - v.heading)) > 0.3) return false; for (const m of p.cars) if (Math.abs(m.s - bs) < (m.len + n.len) / 2 + 3) return false;
    n.lat = (hx - _p.px) * Math.cos(_p.ph) + (hz - _p.pz) * Math.sin(_p.ph); n.latT = 0; n.path = p; n.s = bs; n.seg = 0; n.q.length = 0; n.spd = Math.max(0, v.speed); n.acc = 0; n.state = 'rail'; n.rx = hx - sh * v._t.L; n.rz = hz + ch * v._t.L; v._mode = RAIL; v._thr = v._brk = v._str = 0; this.insert(n); this.extend(n); n.stuck = 0; return true;
  }
  bail(n, how) { const v = n.v, p = this.sim.peds.driverOut(v, how); this.detach(v); v._mode = LOOSE; v.driver = null; v.occupants = 0; v._abandon = this.sim.t; v._stay = true; v._thr = 0; v._str = 0; v._brk = 1; return p; }
  rage(n) { this.stats.rage++; n.mood = 'rage'; this.sim.emit('roadRage', { x: n.v.x, y: n.v.y, z: n.v.z, vehicle: n.id }); if (n.state === 'rail') this.knock(n.v); return this.bail(n, 'rage'); }
  /** The player and an NPC car hit with velocity change dv; fault: the player drove into it, not it into the player. */
  bumped(v, by, dv, fault = true) {
    const n = v._npc, sim = this.sim; if (!n || n.reacted > sim.t - 6) return; n.reacted = sim.t; const r = sim.rng.next(); if (dv > 5 && fault) sim.police.crime('hitrun', v.x, v.z, dv);
    if (dv > 7) this.bail(n, 'flee'); else if (sim.live && dv > 1.2 && n.temper > 0.35 && r < 0.55) this.rage(n); else if (n.temper > 0.6 && r < 0.75) this.rage(n); else if (r < 0.5) { n.stun = 0.4; this.panic(n); }
  }
  panic(n) { n.mood = 'panic'; n.moodT = 14; }
  scare(x, z, r) { for (let i = this.cars.length - 1; i >= 0; i--) { const n = this.cars[i]; if (dist(n.v.x, n.v.z, x, z) < r && n.mood !== 'panic') { if (n.spd < 2 && n.wait > 1 && this.sim.rng.chance(0.3)) { if (n.state === 'rail') this.knock(n.v); this.bail(n, 'flee'); } else this.panic(n); } } }

  // ---- population -------------------------------------------------------------------------------
  refreshEdges(x, z) {
    if (dist(x, z, this.cx, this.cz) < 25 && this.edges.length) return; this.cx = x; this.cz = z; const net = this.net, near = net.edgesNear(x, z, SPAWN_MAX); this.edges.length = 0; this.wts.length = 0; this.wsum = 0; let cap = 0;
    for (let i = 0; i < near.length; i++) { const e = near[i], k = net.cls[e]; if (net.g.edgeLen[e] < 14 || !net.next(e).length || (this.sim.live && (this.sink(e) || net.single(e)))) continue; const w = (DENSITY[k] * net.g.edgeLen[e]) / 100; cap += w; this.edges.push(e); this.wsum += w; this.wts.push(this.wsum); }
    this.cap = cap * 0.9; const S = this.sim.state.signals, C = net.clusters; S.length = 0; for (let i = 0; i < C.length; i++) { const c = C[i]; if (Math.abs(c.x - x) < 260 && Math.abs(c.z - z) < 260) { const h = net.heads(c); for (let k = 0; k < h.length; k++) S.push(h[k]); } } this.updateSignals();
  }
  updateSignals() { const S = this.sim.state.signals, net = this.net, t = this.sim.t; for (let i = 0; i < S.length; i++) { const c = net.sigColour(net.clusters[S[i].cluster], S[i].phase, t); S[i].color = c; S[i].state = SIG[c]; } }
  pickEdge() { const r = this.sim.rng.next() * this.wsum; let a = 0, b = this.wts.length - 1; while (a < b) { const m = (a + b) >> 1; if (this.wts[m] < r) a = m + 1; else b = m; } return this.edges[a]; }
  trySpawn(x, z, near) {
    const net = this.net, sim = this.sim, warp = sim.warp, e = this.pickEdge(); if (e === undefined) return false; const l = sim.rng.int(net.lanes(e)), p = net.lane(e, l), s = sim.rng.range(5, Math.max(5.1, p.len - 9)); if (s > p.len - 6 || p.stale) return false; _p.seg = 0; p.at(s, _p); const X = _p.px, Z = _p.pz, d = dist(X, Z, x, z); if (d > SPAWN_MAX || d < near || (!warp && sim.visible(X, Z, d, 150)) || !sim.env.ready(X, Z)) return false;
    const type = pickType(sim.rng), len = TYPES[type].length; if ((net.cls[e] >= 5 && len > 7) || len > p.len - 4) return false;
    // spacing is checked along the lane itself, never by radius, so a parallel street has no say
    const min = 7 + len + (warp ? 3 : 10); for (let k = 0; k < p.cars.length; k++) if (Math.abs(p.cars[k].s - s) < min) return false; if (s < 14 && this.feeding(p)) return false;
    for (const o of sim.vehicles.loose) if (dist(o.x, o.z, X, Z) < 7 + len / 2) return false; for (let k = 0; k < net.lanes(e); k++) if (k !== l) for (const c of net.lane(e, k).cars) if (Math.abs(c.lat) > 0.3 && Math.abs(c.s - s) < 12) return false;
    if (d < 80 && !warp && sim.visible(X, Z, d, 80)) this.stats.visSpawn++;
    const n = this.create(p, s, type, p.speed * (warp ? sim.rng.range(0.2, 0.8) : 0.8)); let g = p.len - s; if (this.leader(n, 60)) g = Math.min(g, _lead.gap - 2); n.spd = Math.min(n.spd, Math.sqrt(3.6 * Math.max(0, g - 3))); return true; // never faster than it can stop
  }
  /** In play the work is spread: k 0..9 is the step within a round of ten. */
  tend(x, z, k) { if (k === 0) this.populate(x, z, 0); else if (k & 1 && this.cars.length < this.want) this.trySpawn(x, z, 70); if (this.tick % 30 === 7) this.leaveKerb(x, z); this.parkedCars(x, z, 2); }
  populate(x, z, tries = this.sim.warp ? 600 : 5) {
    this.refreshEdges(x, z); const sim = this.sim, want = (this.want = Math.min(this.target, this.cap) * this.timeFactor() * (1 - 0.15 * sim.env.wet) * (0.35 + 0.65 * sim.load) * (sim.solo ? 0 : 1)), out = 80 + 90 * sim.load;
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const n = this.cars[i]; if (n.v._mission) continue; const d = dist(n.v.x, n.v.z, x, z), vis = sim.visible(n.v.x, n.v.z, d, DESPAWN - 30);
      if (d > DESPAWN || (!vis && d > (sim.live ? 30 : 60) && (n.wait > 42 || n.stuck > 8 || n.dead)) || (!vis && d > out && this.cars.length > want + 6)) { if (n.wait > 42) this.stats.unstick++; this.despawn(n); }
    }
    while (this.cars.length < want && tries-- > 0) this.trySpawn(x, z, sim.warp ? 14 : 70); if (sim.warp) { this.lots.step(x, z); this.leaveKerb(x, z); this.parkedCars(x, z, this.edges.length); }
  }
  /** Kerbside cars on small streets. A fixed hash decides which slots are taken, so they are there when you return. */
  leaveKerb(x, z) {
    const L = this.parked, V = this.sim.vehicles; for (let i = L.length - 1; i >= 0; i--) { const v = L[i]; if (v._gone || v._mode !== PARKED) { L.splice(i, 1); continue; } if (dist(v.x, v.z, x, z) > 190) { this.spots.delete(v._spot); V.remove(v); L.splice(i, 1); } }
    if (L.length <= this.kerbCap() || this.sim.warp) return; let far = -1, fd = 60; for (let i = 0; i < L.length; i++) { const d = dist(L[i].x, L[i].z, x, z); if (d > fd && !this.sim.visible(L[i].x, L[i].z, d, 1e9)) { fd = d; far = i; } } if (far >= 0) { const v = L[far]; this.spots.delete(v._spot); V.remove(v); L.splice(far, 1); } // less load asked for: one at a time, out of sight
  }
  kerbCap() { return Math.round((this.net.g.edgePark ? (this.sim.solo ? 130 : 60) : 34) * (0.4 + 0.6 * this.sim.load)); }
  parkedCars(x, z, some) {
    const net = this.net, sim = this.sim, L = this.parked, V = sim.vehicles, E = this.edges, warp = sim.warp;
    const G = net.g.edgePark, CAP = this.kerbCap(); let made = 0; for (let k = 0; k < Math.min(E.length, some) && L.length < CAP; k++) {
      const e = E[(this.kerbI = ((this.kerbI ?? 0) + 1) % E.length)], c = net.cls[e]; if ((c < 4 && !(G && G[e])) || net.g.edgeLen[e] < 40 || net.g.edgeLevel[e] !== 0) continue; const strip = G ? G[e] : 0; if (G && !strip && net.g.edgeHalf[e] > 0 && c < 6) continue; /* measured, and no room to park */ const w = warp ? net.walk(e) : net._walk.get(e); if (!w || w.path.stale) continue; const p = w.path, full = sim.solo && strip > 0, gap = full ? 6.6 : 8, n = Math.floor(p.len / gap); /* nothing moves but the player: kerbs as full as they are in life, four places in five */
      for (let j = 1; j < n && L.length < CAP; j++) {
        const key = e * 64 + (j & 63); let h = Math.imul(key ^ 0x9e37, 0x45d9f3b) >>> 0; h = (h ^ (h >>> 15)) >>> 0; if (h % 100 > (full ? 79 : strip ? 48 : 13) || this.spots.has(key)) continue; _p.seg = 0; p.at(j * gap, _p); const d = dist(_p.px, _p.pz, x, z); if (d > 170 || d < (warp ? 6 : 50) || (!warp && sim.visible(_p.px, _p.pz, d, 130))) continue;
        const inn = strip ? 1.5 + strip / 2 : 0.75, X = _p.px - Math.cos(_p.ph) * inn * net.sd, Z = _p.pz - Math.sin(_p.ph) * inn * net.sd; let ok = !sim.env.inside(X, Z) && !sim.env.isWater(X, Z); for (const o of V.list) if (ok && dist(o.x, o.z, X, Z) < (full ? 5.9 : 6.5)) ok = false; if (!ok) continue;
        const v = V.create((full ? KERB : PARK_TYPES)[(h >>> 8) % 10], X, Z, _p.ph, this.sim.env.floor(X, Z, _p.py + 0.7)); v._mode = PARKED; v._sleep = 99; v._spot = key; v._stay = true; this.spots.add(key); L.push(v); if (++made > (warp ? 99 : 3)) return;
      }
    }
  }
  step(dt) {
    const T = ++this.tick, C = this.cars, pl = this.sim.state.player; if (T % 6 === 0) this.updateSignals(); this.lots.step(pl.x, pl.z);
    const load = this.sim.load, near = 3600 * load + 900 * (1 - load), far = 22500 * load + 4900 * (1 - load);
    for (let i = 0; i < C.length; i++) { const n = C[i]; if (n.state !== 'rail') continue; const dx = n.v.x - pl.x, dz = n.v.z - pl.z, d2 = dx * dx + dz * dz, k = this.noLOD ? 1 : d2 < near ? 2 : d2 < far ? 4 : 8; n.dtT = k * dt; if ((T + n.id) % k === 0 || !n.boot) { n.boot = true; this.think(n); } }
    for (let i = C.length - 1; i >= 0; i--) { const n = C[i]; if (n.v.horn > 0) n.v.horn -= dt; if (n.state === 'rail') { if (load < 1 && !(n.owe > 0.045) && this.unseen(n, pl)) { n.owe = (n.owe || 0) + dt; continue; } this.move(n, dt + (n.owe || 0)); n.owe = 0; } else this.looseThink(n, dt); }
  }
}
/** Hand an occupied rigid car (driver back in his seat) to the traffic brain. */
Traffic.prototype.adopt = function (v) {
  const r = this.sim.rng, t = v._t; const n = { v, id: v.id, path: null, s: 0, seg: 0, spd: 0, acc: 0, thinkA: 0, dtT: 0, q: [], ci: 0, held: [], heldAt: [], odo: 0, lat: 0, latT: 0, a: 2, b: 2.6, T: 1.3, s0: 2.3, v0: 1, wait: 0, block: 0, reason: '', red: false, stopRed: false, mood: 'calm', moodT: 0, temper: r.next() * 0.5, stopped: null, state: 'loose', stun: 0.5, rx: 0, rz: 0, len: t.length, ov: (t.length - t.L) / 2 + 0.05, px: v.x, pz: v.z, py: v.y, ph: v.heading, lcT: 2, laneT: 0, dodge: 0, hit: null, hold: false, old: null, drv: null, stuck: 0, plan: [], hornT: 0, dead: false, boot: false, reacted: -99, rjT: 0, left: false, dy: undefined, dyT: 0, owe: 0, freeT: 0, siren: -99, deadT: undefined };
  v._npc = settle('driver', n); v._mode = LOOSE; v.driver = 'npc'; v._stay = false; this.cars.push(n); return n;
};
