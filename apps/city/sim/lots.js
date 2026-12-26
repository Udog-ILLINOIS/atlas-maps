// Cars standing in parking lots. The world says where the marked bays are (sim.stalls(x, z, r) -> flat [x, z, heading], nose first); a hash and the hour say which are taken.
// Far ones are plain motionless entries in state.lots; the nearest become real parked cars, sharing the cap of the kerbside ones, and go back to plain when left behind untouched.
import { dist, hash32, removeAt } from './util.js';
import { TYPES, COLORS, PARKED } from './vehicles.js';

const KINDS = ['sedan', 'sedan', 'compact', 'compact', 'suv', 'suv', 'suv', 'pickup', 'sports', 'van'], SEE = 210, DROP = 240, NEAR = 30, BACK = 42, MOST = 300, REAL = 60;
/** Busiest hour of a lot by what stands around it: shops, work, homes. */
const PEAK = [16, 11, 1];
const keyOf = (x, z) => (Math.round(x * 2) + 60000) * 131072 + Math.round(z * 2) + 60000, hashOf = (k) => hash32((k % 4294967296 | 0) ^ hash32(Math.floor(k / 131072)));
export class Lots {
  constructor(sim) { this.sim = sim; this.list = sim.state.lots = []; this.seen = new Map(); this.x = this.z = 1e9; this.at = -9; this.i = this.j = 0; this.todo = []; this.bays = null; }
  clear() { this.list.length = this.todo.length = 0; this.seen.clear(); this.x = 1e9; }
  /** Share of bays taken around here now, 0.3 to 0.7. */
  share(x, z, hour = this.sim.state.time / 3600) { const h = hash32(Math.floor(x / 120) * 7919 + Math.floor(z / 120) * 104729), d = hour - PEAK[h % 3] - ((h >>> 4) % 100) / 100; return 0.5 + 0.17 * Math.cos((d / 24) * 6.283) + (((h >>> 12) % 100) / 100 - 0.5) * 0.06; }
  scan(x, z) {
    const sim = this.sim, L = this.list, S = this.seen, spots = sim.traffic.spots, V = sim.vehicles.list; this.x = x; this.z = z; this.at = sim.t;
    for (let i = L.length - 1; i >= 0; i--) if (dist(L[i].x, L[i].z, x, z) > DROP) { spots.delete(L[i]._spot); removeAt(L, i); }
    for (const [k, b] of S) if (dist(b.x, b.z, x, z) > DROP) S.delete(k);
    const B = sim.stalls(x, z, SEE), C = [], H = new Map(), full = (X, Z) => { const c = Math.floor(X / 120) * 4096 + Math.floor(Z / 120); let v = H.get(c); if (v === undefined) H.set(c, (v = this.share(X, Z))); return v; };
    for (let i = 0; i < B.length; i += 3) { const k = keyOf(B[i], B[i + 1]), o = S.get(k); if (!o || o.on !== o.u < full(o.x, o.z)) C.push([dist(B[i], B[i + 1], x, z), i, k, (hashOf(k) % 1000) / 1000 < full(B[i], B[i + 1])]); } C.sort((a, b) => b[0] - a[0]); // known and unchanged bays cost nothing more; the nearest last, to be taken first
    this.bays = B; this.todo = C; if (sim.warp) this.fill(C.length);
  }
  /** So many of the bays that scan() found: a big lot is dealt with over a second, not in one step. */
  fill(some) {
    const sim = this.sim, L = this.list, S = this.seen, spots = sim.traffic.spots, V = sim.vehicles.list, B = this.bays, C = this.todo, most = Math.round(MOST * (0.35 + 0.65 * sim.load));
    while (some-- > 0 && C.length) {
      const [d, i, k, on] = C.pop(), X = B[i], Z = B[i + 1], old = S.get(k), h = hashOf(k), u = (h % 1000) / 1000; if (!old && !sim.env.ready(X, Z)) continue; if (old && old.on === on) continue; if (old && sim.visible(X, Z, d, DROP)) continue; /* the hour changed: only where nobody looks */ S.set(k, { x: X, z: Z, u, on });
      if (!on) { const j = L.findIndex((o) => o._spot === k); if (j >= 0) { removeAt(L, j); spots.delete(k); } continue; } if (spots.has(k)) continue; if (L.length >= most && !this.room(d + 10)) { S.delete(k); C.length = 0; break; }
      const type = KINDS[(h >>> 10) % KINDS.length], t = TYPES[type], j = ((h >>> 14) % 100) / 100 - 0.5, x1 = X + Math.cos(B[i + 2]) * j * 0.24, z1 = Z + Math.sin(B[i + 2]) * j * 0.24; let free = !sim.env.inside(x1, z1) && !sim.env.isWater(x1, z1); for (let q = 0; free && q < V.length; q++) if (V[q]._spot === undefined && dist(V[q].x, V[q].z, x1, z1) < 1.8 + V[q]._t.length / 2) free = false; if (!free || !this.bodyFree(L, x1, z1, B[i + 2], t) || !this.bodyFree(sim.traffic.parked, x1, z1, B[i + 2], t)) continue;
      const o = { id: sim.vehicles.nid++, type, x: x1, y: 0, z: z1, heading: B[i + 2] + ((h >>> 21) % 6 === 0 ? Math.PI : 0) + j * 0.05, pitch: 0, roll: 0, steer: 0, color: COLORS[(h >>> 24) % COLORS.length], dents: [0, 0, 0, 0], _t: t, _spot: k }; o.y = sim.env.floor(o.x, o.z, sim.env.height(o.x, o.z, 0) + 0.7); sim.vehicles.lean(o); o.pitch = o._gp; o.roll = o._gq; spots.add(k); L.push(o);
    }
  }
  /** At most so many plain cars: the farthest makes way for a nearer one. */
  room(d) { const L = this.list; let far = -1, fd = d; for (let i = 0; i < L.length; i++) { const e = dist(L[i].x, L[i].z, this.x, this.z); if (e > fd) { fd = e; far = i; } } if (far < 0) return false; this.seen.delete(L[far]._spot); this.sim.traffic.spots.delete(L[far]._spot); removeAt(L, far); return true; }
  /** Less load asked for: the farthest cars nobody looks at go. */
  thin(x, z) { const L = this.list; let far = -1, fd = 60; for (let i = 0; i < L.length; i++) { const d = dist(L[i].x, L[i].z, x, z); if (d > fd && !this.sim.visible(L[i].x, L[i].z, d, DROP)) { fd = d; far = i; } } if (far >= 0) { this.sim.traffic.spots.delete(L[far]._spot); this.seen.delete(L[far]._spot); removeAt(L, far); } }
  /** Bays of two crossing aisles can lie over each other: no car where another one's body is. */
  bodyFree(L, x, z, h, t) {
    const s = Math.sin(h), c = Math.cos(h); for (let i = 0; i < L.length; i++) {
      const o = L[i], dx = o.x - x, dz = o.z - z; if (dx * dx + dz * dz > 40) continue; const S = Math.sin(o.heading), C = Math.cos(o.heading), k = Math.abs(s * S + c * C), n = Math.abs(s * C - c * S), l = t.length / 2, w = t.width / 2, L2 = o._t.length / 2, W2 = o._t.width / 2;
      if (Math.abs(dx * s - dz * c) < l + L2 * k + W2 * n + 0.1 && Math.abs(dx * c + dz * s) < w + W2 * k + L2 * n + 0.1 && Math.abs(dx * S - dz * C) < L2 + l * k + w * n + 0.1 && Math.abs(dx * C + dz * S) < W2 + w * k + l * n + 0.1) return false;
    } return true;
  }
  /** The plain car becomes one you can hit, shoot, break into and drive. */
  wake(i) { const o = this.list[i], V = this.sim.vehicles, v = V.create(o.type, o.x, o.z, o.heading, o.y); V.nid--; v.id = o.id; v.color = o.color; v._mode = PARKED; v._sleep = 99; v._stay = true; v._spot = o._spot; removeAt(this.list, i); this.sim.traffic.parked.push(v); }
  plain(v) { return v._mode === PARKED && v.health === v.maxHealth && !v._broken && !v._stolen && !v.driver && !v.alarm && !(this.sim.state.player._enter?.v === v); }
  rest(i) { const P = this.sim.traffic.parked, v = P[i]; removeAt(P, i); this.sim.vehicles.remove(v); this.list.push({ id: v.id, type: v.type, x: v.x, y: v.y, z: v.z, heading: v.heading, pitch: v.pitch, roll: v.roll, steer: 0, color: v.color, dents: v.dents, _t: v._t, _spot: v._spot }); }
  /** Every tick a slice of the list, so that no single tick is dear: a round takes about a quarter of a second. */
  step(x, z) {
    const sim = this.sim; if (!sim.stalls) return; const far = dist(x, z, this.x, this.z), L = this.list, P = sim.traffic.parked; if (far > 28 || sim.warp || sim.t - this.at > (far > 10 || !this.seen.size ? 3 : 8)) this.scan(x, z); if (this.todo.length) this.fill(8); if (sim.tick % 8 === 0 && L.length > Math.round(MOST * (0.35 + 0.65 * sim.load))) this.thin(x, z);
    if (P.length) { this.j = (this.j + 1) % P.length; const v = P[this.j]; if (v._spot > 1e9 && dist(v.x, v.z, x, z) > BACK && this.plain(v)) this.rest(this.j); }
    let edge = -1, fd = 0; const farthest = () => { edge = -1; fd = 0; for (let i = 0; i < P.length; i++) { const d = dist(P[i].x, P[i].z, x, z); if (d > fd && this.plain(P[i])) { fd = d; edge = i; } } };
    for (let n = sim.warp ? L.length * 2 : 12, swaps = 0; n > 0 && L.length && (sim.warp || swaps < 3); n--) {
      if (--this.i < 0 || this.i >= L.length) this.i = L.length - 1; const o = L[this.i], d = dist(o.x, o.z, x, z); if (d > NEAR) continue; if (P.length >= REAL) { if (!fd) farthest(); if (edge < 0 || fd < d + 6) continue; this.rest(edge); fd = 0; } this.wake(this.i); swaps++;
    }
  }
}
