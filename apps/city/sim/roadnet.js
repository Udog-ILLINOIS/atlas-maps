// Road network for the game: lanes, junction connectors, signals, sidewalks and an own A* — built lazily from the router's raw graph.
import { clamp, headingOf, wrap, dist, hash32, segHit, PI, settle } from './util.js';

import { indexRoads } from './roadindex.js';
import { NODES, EDGES, DATA } from './widths.js';
export const LANE_W = 3.3;
export const CLS = { motorway: 0, trunk: 1, primary: 2, secondary: 3, tertiary: 4, residential: 5, service: 6 };
// target moving cars per 100 m of one direction, by class
export const DENSITY = [1.5, 1.6, 1.5, 1.2, 0.9, 0.35, 0.08];
export const PED_DENSITY = [0, 0.1, 0.9, 1.0, 1.0, 0.55, 0.15];
const GREEN_A = 17, GREEN_B = 12, YELLOW = 3.2, ALLRED = 1.8;
export const CYCLE = GREEN_A + GREEN_B + 2 * (YELLOW + ALLRED);
export const RED = 0, AMBER = 1, GREEN = 2;

function densify(xs, zs, m) { const a = [xs[0]], b = [zs[0]]; for (let i = 1; i < xs.length; i++) { const d = Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]), k = Math.max(1, Math.ceil(d / m)); for (let j = 1; j <= k; j++) { a.push(xs[i - 1] + ((xs[i] - xs[i - 1]) * j) / k); b.push(zs[i - 1] + ((zs[i] - zs[i - 1]) * j) / k); } } return [a, b]; }
let pathId = 1;
/** A polyline followed by cars or peds, with arc length. */
export class Path {
  constructor(kind, xs, zs) {
    this.id = pathId++; this.kind = kind; // 0 lane, 1 connector
    const n = xs.length; this.n = n;
    this.x = Float32Array.from(xs); this.z = Float32Array.from(zs); this.y = new Float32Array(n); this.cum = new Float32Array(n);
    for (let i = 1; i < n; i++) this.cum[i] = this.cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
    this.len = Math.max(0.01, this.cum[n - 1]);
    this.edge = -1; this.lane = 0; this.node = -1; this.next = null; this.conf = null; this.cars = []; this.speed = 10; this.turn = 0; this.level = 0; this.resv = 0; this.to = null; this.from = null; this.touched = 0; this.stale = false; this.ang = 0; this.step = false; this.stop = undefined; this.fork = null; this.foul = null; this.inWay = undefined; settle('path', this);
  }
  /** Position at s written into o.{px,py,pz,ph}; o.seg is a search hint. */
  at(s, o) {
    const c = this.cum, n = this.n; let i = o.seg; if (i >= n - 1 || i < 0) i = 0;
    while (i > 0 && c[i] > s) i--;
    while (i < n - 2 && c[i + 1] < s) i++;
    o.seg = i;
    const d = c[i + 1] - c[i], t = d > 1e-6 ? (s - c[i]) / d : 0;
    const dx = this.x[i + 1] - this.x[i], dz = this.z[i + 1] - this.z[i];
    o.px = this.x[i] + dx * t; o.pz = this.z[i] + dz * t; o.py = this.y[i] + (this.y[i + 1] - this.y[i]) * t;
    // heading interpolated near vertices so cars do not snap round corners
    let h = headingOf(dx, dz);
    if (t > 0.5 && i < n - 2) h += wrap(headingOf(this.x[i + 2] - this.x[i + 1], this.z[i + 2] - this.z[i + 1]) - h) * (t - 0.5);
    else if (t < 0.5 && i > 0) h += wrap(headingOf(this.x[i] - this.x[i - 1], this.z[i] - this.z[i - 1]) - h) * (0.5 - t);
    o.ph = h; return o;
  }
}

export class RoadNet {
  constructor(graph, ground) {
    this.g = graph; this.ground = ground; this.live = !!graph.live; this.sd = graph.leftHand ? -1 : 1; // +1: traffic keeps right
    this.bad = new Set(); this.stale = []; this.si = 0; this._geom = []; this._lanes = []; this._next = []; this._walk = new Map(); this._ends = new Map(); this.widthsStale = false; this.clusters = []; this.gen = 0; this._seenGen = 0; this.near = [];
    this.heap = new Int32Array(8192); this.hk = new Float32Array(8192); this.hn = 0; this._s = { seg: 0, px: 0, pz: 0, py: 0, ph: 0 };
    this._size(); const E = graph.edgeCount, N = graph.nodeCount;
    if (!this.live) { if (N === NODES && E === EDGES) { let e = 0; for (const t of DATA.split(' ')) { const i = t.indexOf('.'); e += parseInt(t.slice(0, i), 36); this.hw[e] = parseInt(t.slice(i + 1), 36) / 10; } } else if ((this.widthsStale = N > 5000)) console.warn('sim: road widths are older than the road graph; run node apps/city/sim/build-widths.mjs'); }
    this._index(); this._signals();
  }
  /** Tables per edge and node, at the graph's present size. Per-edge caches keep what they hold. */
  _size() {
    const g = this.g, E = g.edgeCount, N = g.nodeCount, T = g.net, keep = (A, old, n, v = 0) => { const a = new A(n); if (v) a.fill(v); if (old) a.set(old.length > n ? old.subarray(0, n) : old); return a; };
    this._sq = keep(Float32Array, this._sq, E); this._ln = keep(Uint8Array, this._ln, E); this.hw = g.edgeHalf ? g.edgeHalf : new Float32Array(E); this._trims = keep(Float32Array, this._trims, E * 2, -1); this._geom.length = this._lanes.length = this._next.length = E;
    if (T) { this.cls = T.cls; this.nx = T.nx; this.nz = T.nz; } else {
    const cmap = g.classNames.map((c) => { const b = String(c).replace(/_link$/, ''); return CLS[b] ?? (b === 'unclassified' || b === 'living_street' ? 5 : 6); }); this.cls = new Uint8Array(E); for (let e = 0; e < E; e++) this.cls[e] = cmap[g.edgeClass[e]];
    this.nx = new Float32Array(N); this.nz = new Float32Array(N); for (let i = 0; i < N; i++) { this.nx[i] = g.nodeXY[i * 2]; this.nz[i] = -g.nodeXY[i * 2 + 1]; }
    }
    if (g.firstIn) { this.firstIn = g.firstIn; this.inEdges = g.inEdges; } else { const fi = (this.firstIn = new Uint32Array(N + 1)); for (let e = 0; e < E; e++) fi[g.edgeTo[e] + 1]++; for (let i = 0; i < N; i++) fi[i + 1] += fi[i]; this.inEdges = new Uint32Array(E); const c = fi.slice(0, N); for (let e = 0; e < E; e++) this.inEdges[c[g.edgeTo[e]]++] = e; }
    this.gs = new Float32Array(E); this.par = new Int32Array(E); this.stamp = new Uint32Array(E); this.closed = new Uint32Array(E); this.gen = 0; this._seen = new Uint32Array(E); this._seenGen = 0;
  }
  /** The live graph has grown: forget what was worked out for changed roads, keep every lane that did not change (cars are on them). */
  grow(dirty) {
    for (const e of dirty) { if (e >= this._lanes.length) continue; this._geom[e] = this._lanes[e] = this._next[e] = undefined; this._sq[e] = 0; this._ln[e] = 0; this._trims[2 * e] = this._trims[2 * e + 1] = -1; this._walk.delete(e); }
    if (this.bad.size) for (const k of this.bad) if (dirty.has(Math.floor(k / 2e5)) || dirty.has(k % 2e5)) this.bad.delete(k);
    this.stale = this.stale.filter((p) => !dirty.has(p.edge) && !(p.to && dirty.has(p.to.edge)));
    // connectors and conflicts that lead onto a changed road (its kept neighbours) are worked out again on demand
    for (const L of this._lanes) if (L) for (const p of L) if (p?.next) { if (p.next.some((c) => dirty.has(c.to.edge))) p.next = null; else for (const c of p.next) if (c.conf && c.conf.some((o) => dirty.has(o.edge) || dirty.has(o.to.edge))) { c.conf = c.foul = null; p.inWay = undefined; } }
    const old = this.clusters; this._ends.clear(); this._size(); this._index(); this._signals(old, dirty);
  }
  /** Centreline of an edge as Float32Array of x,z in travel direction. */
  geom(e) {
    let p = this._geom[e]; if (p) return p;
    const s = this.g.geom(e), out = []; 
    for (let i = 0; i < s.length; i += 2) { const x = s[i], z = -s[i + 1], n = out.length; if (n && Math.hypot(x - out[n - 2], z - out[n - 1]) < 0.05) continue; out.push(x, z); }
    if (out.length < 4) { const f = this.g.edgeFrom[e], t = this.g.edgeTo[e]; out.length = 0; out.push(this.nx[f], this.nz[f], this.nx[t] + (f === t ? 0.1 : 0), this.nz[t] + 0.01); }
    return (this._geom[e] = Float32Array.from(out));
  }
  oneway(e) { return this.g.edgeReverse[e] < 0; }
  /** Lanes that fit the drawn road: map tags sometimes promise more than the street has. */
  lanes(e) {
    const c = this._ln[e]; if (c) return c; const w = (this.room(e) || this.tagged(e) * LANE_W) * this.squeeze(e), n = Math.min(this.tagged(e), Math.max(1, Math.floor((w + 0.3) / 2.65))); return (this._ln[e] = n);
  }
  tagged(e) { return Math.max(1, Math.min(6, this.g.edgeLanes[e])); }
  /** Width for one direction of travel, 0 if never measured. */
  room(e) { const w = this.hw[e]; return w ? (this.oneway(e) ? 2 * w - this.park(e) - this.parkOff(e) : w - this.park(e)) : 0; }
  /** Width of the parking strip at the kerb one drives along, and on a one-way street at the other kerb. */
  park(e) { return this.g.edgePark ? this.g.edgePark[e] : 0; }
  parkOff(e) { return this.g.edgeParkOff ? this.g.edgeParkOff[e] : 0; }
  /** Distance from centreline to kerb on the right-hand side of the travel direction. */
  halfR(e) { if (this.hw[e]) return this.hw[e]; const n = this.tagged(e); return this.oneway(e) ? (n * LANE_W) / 2 + (n === 1 ? 0.8 : 0.3) : n * LANE_W + 0.2; }
  halfL(e) { const r = this.g.edgeReverse[e]; return r < 0 ? this.halfR(e) : this.halfR(r); }
  laneOffset(e, l) { const n = this.lanes(e), one = this.oneway(e), w = (this.room(e) || n * LANE_W) * this.squeeze(e), k = Math.min(this.g.edgePark ? 1.22 : 1, w / (n * LANE_W)), o = k * (one ? l - (n - 1) / 2 : l + 0.5) * LANE_W + (one ? (this.parkOff(e) - this.park(e)) / 2 : 0); return this.sd * (this.single(e) ? Math.max(0.15, this.g.edgeHalf[e] - 1.15) : l === 0 && !one ? Math.max(1.15, o) : o); }
  /** A two-way alley with room for one car: you drive in the middle, and nobody goes through who need not. */
  single(e) { return !!this.g.edgeHalf && this.live && this.g.edgeHalf[e] < 2.25 && !this.oneway(e); }
  /** Parallel carriageways mapped closer together than their lanes need: narrow both so that cars do not overlap. */
  squeeze(e) {
    let q = this._sq[e]; if (q) return q; q = 1; const g = this.g, p = this.geom(e), n = p.length; if (g.edgeLen[e] > 12) {
      const rev = g.edgeReverse[e], w = this.oneway(e) ? this.halfR(e) - 0.3 : this.halfR(e);
      for (let k = 0; k < 3; k++) {
        const i = Math.min(n - 4, (((n / 2 - 1) * k) / 3 | 0) * 2), t = k === 1 ? 0.5 : 0.35 + k * 0.15, dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], x = p[i] + dx * t, z = p[i + 1] + dz * t, h = headingOf(dx, dz), C = this.icell, c = Math.floor((z - this.iz0) / C) * this.iw + Math.floor((x - this.ix0) / C);
        for (let j = this.cellStart[c]; j < this.cellStart[c + 1]; j++) {
          const o = this.segE[j]; if (o === e || o === rev || g.edgeLevel[o] !== g.edgeLevel[e] || this.cls[o] > 5) continue; const ax = this.segA[j * 4], az = this.segA[j * 4 + 1], ex = this.segA[j * 4 + 2] - ax, ez = this.segA[j * 4 + 3] - az, L = ex * ex + ez * ez; if (L < 9) continue; const s = ((x - ax) * ex + (z - az) * ez) / L; if (s < 0 || s > 1 || Math.abs(Math.sin(headingOf(ex, ez) - h)) > 0.12) continue;
          const qx = ax + ex * s - x, qz = az + ez * s - z, d = Math.hypot(qx, qz); if (d < 1) continue; const right = (qx * -dz + qz * dx) * this.sd > 0; if (!right && !this.oneway(e)) continue; const same = ex * dx + ez * dz > 0, back = right === same ? this.halfL(o) : this.halfR(o), need = w + (this.oneway(o) || back === this.halfR(o) ? back : back); if (d < need) q = Math.min(q, Math.max(0.5, d / need));
        }
      }
    } this._sq[e] = q; return q;
  }

  // ---- segment index (static hash in CSR form) -------------------------------------------------
  _index() { const o = this.g.index ?? indexRoads(this.g); this.icell = 40; this.ix0 = o.x0; this.iz0 = o.z0; this.iw = o.w; this.ih = o.h; this.bounds = { x0: o.x0, z0: o.z0, x1: o.x0 + o.w * 40, z1: o.z0 + o.h * 40 }; this.cellStart = o.start; this.segE = o.segE; this.segA = o.segA; }
  /** Nearest road edge (direction chosen by heading if given). Result object reused: {edge,d,x,z,h,side}. maxCls limits class. */
  yAt(x, z, level) { return this.ground.height(x, z, level) || 0; }
  nearest(x, z, maxD, res, heading = null, maxCls = 6, level = null, y = null) {
    const C = this.icell, r = Math.max(maxD - 12, 0); let best = maxD + 46, bd = 0, be = -1, bx = 0, bz = 0, bh = 0, bs = 0;
    const cx0 = Math.max(0, Math.floor((x - r - this.ix0) / C)), cx1 = Math.min(this.iw - 1, Math.floor((x + r - this.ix0) / C)), cz0 = Math.max(0, Math.floor((z - r - this.iz0) / C)), cz1 = Math.min(this.ih - 1, Math.floor((z + r - this.iz0) / C));
    for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
      const c = cz * this.iw + cx;
      for (let j = this.cellStart[c]; j < this.cellStart[c + 1]; j++) {
        const e = this.segE[j]; if (this.cls[e] > maxCls || (level !== null && this.g.edgeLevel[e] !== level)) continue;
        const ax = this.segA[j * 4], az = this.segA[j * 4 + 1], dx = this.segA[j * 4 + 2] - ax, dz = this.segA[j * 4 + 3] - az, L = dx * dx + dz * dz;
        const t = L > 0 ? clamp(((x - ax) * dx + (z - az) * dz) / L, 0, 1) : 0, qx = ax + dx * t, qz = az + dz * t, dd = Math.hypot(x - qx, z - qz); if (dd >= maxD || dd >= best) continue;
        let d = dd; if (heading !== null && L > 0) { const k = Math.cos(headingOf(dx, dz) - heading); d += 3 * (1 - Math.abs(k)); if (k < -0.3 && this.g.edgeReverse[e] < 0) d += 5; } if (y !== null && d < best && Math.abs(this.yAt(qx, qz, this.g.edgeLevel[e]) - y) > 2.6) d += 40; // wrong deck
        if (d < best) { best = d; bd = dd; be = e; bx = qx; bz = qz; bh = headingOf(dx, dz); bs = ((x - qx) * -dz + (z - qz) * dx) * this.sd; }
      }
    }
    res.edge = be; if (be < 0) return false;
    const rev = this.g.edgeReverse[be];
    if (rev >= 0 && heading !== null && Math.cos(heading - bh) < 0) { res.edge = rev; bh = wrap(bh + PI); bs = -bs; }
    else if (rev >= 0 && heading === null && bs < 0) { res.edge = rev; bh = wrap(bh + PI); bs = -bs; }
    res.d = bd; res.x = bx; res.z = bz; res.h = bh; res.side = bs; return true;
  }
  /** Road surface under a point. Picks the highest deck not above y+1.6. res: {edge, h, on}. */
  surface(x, z, y, res) {
    const cx = Math.floor((x - this.ix0) / this.icell), cz = Math.floor((z - this.iz0) / this.icell); res.edge = -1; res.on = false; res.level = 0;
    if (cx < 0 || cz < 0 || cx >= this.iw || cz >= this.ih) return false;
    const c = cz * this.iw + cx, g = this.g; let bl = -1e9;
    for (let j = this.cellStart[c]; j < this.cellStart[c + 1]; j++) {
      const e = this.segE[j], ax = this.segA[j * 4], az = this.segA[j * 4 + 1], dx = this.segA[j * 4 + 2] - ax, dz = this.segA[j * 4 + 3] - az, L = dx * dx + dz * dz;
      const t = L > 0 ? clamp(((x - ax) * dx + (z - az) * dz) / L, 0, 1) : 0, ex = x - ax - dx * t, ez = z - az - dz * t, d2 = ex * ex + ez * ez;
      const right = (ex * -dz + ez * dx) * this.sd > 0, hw = (right ? this.halfR(e) : this.halfL(e)) + 0.5;
      if (d2 > hw * hw) continue;
      const lv = g.edgeLevel[e]; if (lv < 0) continue;
      if (lv > 0) { const gy = this.ground.height(x, z, lv); if (gy > y + 1.6 || gy <= bl) continue; bl = gy; res.edge = e; res.level = lv; res.on = true; }
      else if (bl < -1e8) { bl = -1e8; res.edge = e; res.level = 0; res.on = true; }
    }
    return res.on;
  }
  /** Edges with any segment within the cells touched by radius r; fills this.near (deduplicated, both directions). */
  edgesNear(x, z, r) {
    const C = this.icell, out = this.near; out.length = 0; const gen = ++this._seenGen;
    const cx0 = Math.max(0, Math.floor((x - r - this.ix0) / C)), cx1 = Math.min(this.iw - 1, Math.floor((x + r - this.ix0) / C)), cz0 = Math.max(0, Math.floor((z - r - this.iz0) / C)), cz1 = Math.min(this.ih - 1, Math.floor((z + r - this.iz0) / C));
    for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
      const c = cz * this.iw + cx;
      for (let j = this.cellStart[c]; j < this.cellStart[c + 1]; j++) { const e = this.segE[j]; if (this._seen[e] === gen) continue; this._seen[e] = gen; out.push(e); const rv = this.g.edgeReverse[e]; if (rv >= 0) { this._seen[rv] = gen; out.push(rv); } }
    }
    return out;
  }

  // ---- junctions --------------------------------------------------------------------------------
  /** Legal following edges; U-turns only at dead ends. */
  next(e) {
    let n = this._next[e]; if (n) return n;
    n = Array.from(this.g.allowedNext(e)); const rev = this.g.edgeReverse[e], f = n.filter((k) => k !== rev);
    if (f.length) n = f; else if (rev >= 0) n = [rev]; else n = [];
    return (this._next[e] = n);
  }
  roadsAt(node) { // distinct undirected roads
    const g = this.g; let c = 0;
    for (let i = g.firstOut[node]; i < g.firstOut[node + 1]; i++) c++;
    for (let i = this.firstIn[node]; i < this.firstIn[node + 1]; i++) if (g.edgeReverse[this.inEdges[i]] < 0) c++;
    return c;
  }
  /** How much of edge e is cut away at its end (at=1) or start (at=0) to make room for the junction. */
  trim(e, at) {
    const k = e * 2 + at; if (this._trims[k] >= 0) return this._trims[k];
    const g = this.g, node = at ? g.edgeTo[e] : g.edgeFrom[e]; let need = 0.6; const rev = g.edgeReverse[e];
    const p = this.geom(e), n = p.length, h = at ? headingOf(p[n - 2] - p[n - 4], p[n - 1] - p[n - 3]) : headingOf(p[0] - p[2], p[1] - p[3]); // pointing into the node
    const deg = this.roadsAt(node);
    const visit = (o, hOut, into = false) => { // hOut: heading leaving the node
      if (o === e || o === rev) return; const a = Math.abs(wrap(hOut - h)); if (into && at) { const m = PI - a; if (m > 0.05 && m < 0.7) need = Math.max(need, Math.min(20, 1.35 / Math.tan(m / 2))); } // slip roads: hold the line back to where two cars still fit side by side
      const w = Math.max(this.halfR(o), this.halfL(o));
      if (deg <= 2) need = Math.max(need, Math.min(9, Math.tan(Math.min(a, 2.4) / 2) * Math.max(this.halfR(e), 3)));
      else { const s = Math.abs(Math.sin(a)); if (a < 0.5) return; if (Math.abs(a - PI) < 0.35) return; need = Math.max(need, Math.min(16, w / Math.max(0.6, s) + 1.2)); if (g.edgePark && s < 0.85) need = Math.max(need, Math.min(22, (w + (this.halfR(e) - this.park(e)) * Math.abs(Math.cos(a))) / Math.max(0.42, s) + 0.6)); /* a sharp corner: the near flank reaches the other street first */ }
    };
    for (let i = g.firstOut[node]; i < g.firstOut[node + 1]; i++) { const o = g.outEdges[i], q = this.geom(o); visit(o, headingOf(q[2] - q[0], q[3] - q[1])); }
    for (let i = this.firstIn[node]; i < this.firstIn[node + 1]; i++) { const o = this.inEdges[i]; if (g.edgeReverse[o] >= 0) continue; const q = this.geom(o), m = q.length; visit(o, headingOf(q[m - 4] - q[m - 2], q[m - 3] - q[m - 1]), true); }
    if (this.sigOf[node] >= 0 && deg > 2) need += 2.5; // room for the crosswalk
    const L = this.length(e); return (this._trims[k] = Math.min(need, L * 0.42));
  }
  length(e) { const p = this.geom(e); let L = 0; for (let i = 2; i < p.length; i += 2) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return L; }
  /** Offset polyline to the right by off, trimmed by a at the start, b at the end. */
  offset(e, off, a, b) {
    const p = this.geom(e), n = p.length / 2, L = this.length(e), xs = [], zs = []; let s = 0; const end = L - b;
    const push = (x, z, nx, nz) => { xs.push(x + nx * off); zs.push(z + nz * off); };
    for (let i = 0; i < n - 1; i++) {
      const ax = p[i * 2], az = p[i * 2 + 1], bx = p[i * 2 + 2], bz = p[i * 2 + 3], d = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / d, uz = (bz - az) / d, nx = -uz, nz = ux;
      const s1 = s + d;
      if (!xs.length && a < s1 + 1e-6) push(ax + ux * (a - s), az + uz * (a - s), nx, nz);
      if (s1 >= end - 1e-6) { push(ax + ux * (end - s), az + uz * (end - s), nx, nz); break; }
      if (xs.length && i < n - 2 && s1 > a + 0.05 && s1 < end - 0.05) {
        const cx = p[i * 2 + 4] - bx, cz = p[i * 2 + 5] - bz, dl = Math.hypot(cx, cz) || 1, mx = nx - cz / dl, mz = nz + cx / dl, ml = Math.hypot(mx, mz) || 1, c = Math.max(0.5, (mx * nx + mz * nz) / ml);
        push(bx, bz, mx / ml / c, mz / ml / c);
      }
      s = s1;
    }
    if (xs.length < 2) { xs.push(xs[0] + 0.05); zs.push(zs[0]); }
    // an offset curve can fold back on tight bends; drop points which go backwards
    for (let i = 1; i < xs.length - 1; i++) { const k = Math.min(i, n - 1); const dx = xs[i] - xs[i - 1], dz = zs[i] - zs[i - 1]; const ex = xs[i + 1] - xs[i - 1], ez = zs[i + 1] - zs[i - 1]; if (dx * ex + dz * ez < 0) { xs.splice(i, 1); zs.splice(i, 1); i = Math.max(0, i - 2); } }
    return [xs, zs];
  }
  /** Heights come from streamed world cells; paths built before their cells arrive are repaired later. */
  _heights(p, lv) { const G = this.ground; if (G.ready && !(G.ready(p.x[0], p.z[0]) && G.ready(p.x[p.n - 1], p.z[p.n - 1]))) { p.stale = true; this.stale.push(p); return; } p.stale = false; if (p.kind === 2 && this.fixWalk) this.fixWalk(p); for (let i = 0; i < p.n; i++) p.y[i] = this.ground.height(p.x[i], p.z[i], lv); }
  lane(e, l) {
    const a = (this._lanes[e] ??= []); if (a[l]) return a[l];
    const [xs, zs] = this.offset(e, this.laneOffset(e, l), this.trim(e, 0), this.trim(e, 1));
    // densify bridges so that vertical curves are followed
    const lv = this.g.edgeLevel[e];
    if (lv > 0 || this.length(e) > 60) for (let i = 0; i < xs.length - 1; i++) { const d = Math.hypot(xs[i + 1] - xs[i], zs[i + 1] - zs[i]); if (d > 24) { const k = Math.ceil(d / 20), nx = [], nz = []; for (let j = 1; j < k; j++) { nx.push(xs[i] + ((xs[i + 1] - xs[i]) * j) / k); nz.push(zs[i] + ((zs[i + 1] - zs[i]) * j) / k); } xs.splice(i + 1, 0, ...nx); zs.splice(i + 1, 0, ...nz); i += k - 1; } }
    const p = new Path(0, xs, zs); p.edge = e; p.lane = l; p.node = this.g.edgeTo[e]; p.level = lv; p.speed = Math.max(4, this.g.edgeSpeed[e]); this._heights(p, lv); return (a[l] = p);
  }
  repair(max) { const L = this.stale; for (let k = 0; k < max && L.length; k++) { this.si = (this.si + 1) % L.length; const p = L[this.si]; if (p.kind === 2 && this.walkReady && !this.walkReady(p)) continue; if (p.kind === 1) { if (!p.from.stale && !p.to.stale) { p.stale = false; for (let i = 0; i < p.n; i++) p.y[i] = p.from.y[p.from.n - 1] + (p.to.y[0] - p.from.y[p.from.n - 1]) * (i / (p.n - 1)); this._step(p); } } else { L[this.si] = L[L.length - 1]; L.length--; this._heights(p, p.level); continue; } if (!p.stale) { L[this.si] = L[L.length - 1]; L.length--; } } }
  /** Connectors leaving a lane: one per legal next edge reachable from it. */
  connectors(p) {
    if (p.next) return p.next;
    const out = (p.next = []), e = p.edge, n = this.lanes(e), l = p.lane, nx = this.next(e), h0 = headingOf(p.x[p.n - 1] - p.x[p.n - 2], p.z[p.n - 1] - p.z[p.n - 2]);
    const cand = nx.map((k) => { const q = this.geom(k), h = headingOf(q[2] - q[0], q[3] - q[1]); return { k, a: wrap(h - h0) * this.sd }; }); // a > 0: towards the kerb side
    // straightest continuation gets every lane
    let best = null; for (const c of cand) if (!best || Math.abs(c.a) < Math.abs(best.a)) best = c;
    for (const c of cand) {
      const m = this.lanes(c.k), turn = c === best && Math.abs(c.a) < 0.9 ? 0 : c.a < -2.7 || c.a > 2.7 ? 2 : c.a < -0.45 ? -1 : c.a > 0.45 ? 1 : 0; let ok, t;
      if (n === 1) { ok = true; t = turn === 1 ? m - 1 : turn === 0 ? Math.min(m - 1, m >> 1) : 0; }
      else if (turn === 0) { ok = true; t = n <= m ? l : Math.min(l, m - 1); if (Math.abs(c.a) > 0.2 && c !== best) ok = c.a > 0 ? l === n - 1 : l === 0; if (n > m && l >= m && cand.length > 1 && c !== best) ok = false; }
      else if (turn === 1) { ok = l === n - 1; t = m - 1; }
      else { ok = l === 0; t = 0; }
      if (!ok) continue;
      out.push(this._connector(p, this.lane(c.k, t), turn, Math.abs(c.a)));
    }
    if (!out.length && best) out.push(this._connector(p, this.lane(best.k, Math.min(l, this.lanes(best.k) - 1)), 0, Math.abs(best.a)));
    return out;
  }
  _connector(a, b, turn, ang) {
    const x0 = a.x[a.n - 1], z0 = a.z[a.n - 1], x3 = b.x[0], z3 = b.z[0], h0 = headingOf(x0 - a.x[a.n - 2], z0 - a.z[a.n - 2]), h1 = headingOf(b.x[1] - x3, b.z[1] - z3), d = Math.hypot(x3 - x0, z3 - z0), k = turn === 2 ? Math.max(5, d) : d * (ang > 0.2 ? 0.4 : 0.33);
    const x1 = x0 + Math.sin(h0) * k, z1 = z0 - Math.cos(h0) * k, x2 = x3 - Math.sin(h1) * k, z2 = z3 + Math.cos(h1) * k, n = d < 2 && ang < 0.3 ? 2 : ang < 0.15 ? 3 : 10, xs = [], zs = [];
    for (let i = 0; i < n; i++) { const t = i / (n - 1), u = 1 - t, A = u * u * u, B = 3 * u * u * t, C = 3 * u * t * t, D = t * t * t; xs.push(A * x0 + B * x1 + C * x2 + D * x3); zs.push(A * z0 + B * z1 + C * z2 + D * z3); }
    const c = new Path(1, xs, zs); c.edge = a.edge; c.lane = a.lane; c.node = a.node; c.from = a; c.to = b; c.turn = turn; c.level = Math.max(a.level, b.level);
    for (let i = 0; i < n; i++) c.y[i] = a.y[a.n - 1] + (b.y[0] - a.y[a.n - 1]) * (i / (n - 1));
    // corner speed from radius: lateral 2.6 m/s2
    const R = ang > 0.12 ? c.len / ang : 1e4; if (a.stale || b.stale) { c.stale = true; this.stale.push(c); } c.speed = clamp(Math.sqrt(2.6 * R), 3.2, Math.min(a.speed, b.speed)); c.ang = ang; if (!c.stale) this._step(c); return c;
  }
  /** Decks that do not meet (map or height data): traffic and police avoid such a turn. */
  _step(c) { c.step = Math.abs(c.y[c.n - 1] - c.y[0]) > 1.2; if (c.step) this.bad.add(c.edge * 2e5 + c.to.edge); }
  /** Conflicting connectors at the same node (crossing or merging). Lazily computed: array of connector paths. */
  conflicts(c) {
    if (c.conf) return c.conf; const out = (c.conf = []), node = c.node; let roads = this.roadsAt(node);
    if (roads <= 2 && this.firstIn[node + 1] - this.firstIn[node] <= 1) { this._mergeConf(c, c.edge, out); return out; }
    for (let i = this.firstIn[node]; i < this.firstIn[node + 1]; i++) this._mergeConf(c, this.inEdges[i], out);
    // dual carriageways and staggered junctions: movements at neighbouring nodes can cross ours too
    const g = this.g, near = [node]; for (let q = 0; q < near.length && near.length < 9; q++) { const u = near[q], add = (e, v) => { if (g.edgeLen[e] < 30 && !near.includes(v) && dist(this.nx[v], this.nz[v], this.nx[node], this.nz[node]) < 34) near.push(v); }; for (let i = g.firstOut[u]; i < g.firstOut[u + 1]; i++) add(g.outEdges[i], g.edgeTo[g.outEdges[i]]); for (let i = this.firstIn[u]; i < this.firstIn[u + 1]; i++) add(this.inEdges[i], g.edgeFrom[this.inEdges[i]]); }
    for (let q = 1; q < near.length; q++) for (let i = this.firstIn[near[q]]; i < this.firstIn[near[q] + 1]; i++) { const e = this.inEdges[i]; if (e !== c.edge && e !== c.to.edge && g.edgeLevel[e] === c.level) this._mergeConf(c, e, out, true); }
    return out;
  }
  /** Any inner point of a nearer than r to path b (ends excluded: those are neighbouring stop lines). */
  _close(a, b, r) { const m = { seg: 0 }; for (let s = 1.5; s < a.len - 1; s += 1.5) { a.at(s, m); for (let j = 0; j < b.n - 1; j++) { const dx = b.x[j + 1] - b.x[j], dz = b.z[j + 1] - b.z[j], t = clamp(((m.px - b.x[j]) * dx + (m.pz - b.z[j]) * dz) / (dx * dx + dz * dz || 1), 0, 1); if (j === 0 && t < 0.02) continue; if ((b.x[j] + dx * t - m.px) ** 2 + (b.z[j] + dz * t - m.pz) ** 2 < r * r) return true; } } return false; }
  _mergeConf(c, e, out, far = false) {
    for (let l = 0; l < this.lanes(e); l++) {
      if (e === c.edge && l === c.lane) continue;
      for (const o of this.connectors(this.lane(e, l))) {
        if (o.to === c.to) { out.push(o); continue; } if (far && (o.n < 4 && o.len < 4 || o.to === c.from)) continue;
        if (e === c.edge && o.turn === c.turn) continue;
        // Vehicles have width: sample distances
        let hit = false;
        for (let i = 0; i < c.n - 1 && !hit; i++) for (let j = 0; j < o.n - 1; j++) if (segHit(c.x[i], c.z[i], c.x[i + 1], c.z[i + 1], o.x[j], o.z[j], o.x[j + 1], o.z[j + 1]) >= 0) { hit = true; break; }
        if (!hit && (e !== c.edge || !far)) hit = this._close(c, o, 1.95) || this._close(o, c, 1.95);
        if (hit) out.push(o);
      }
    }
  }

  /** Would a car waiting at the end of lane p stand in the way of another road's cars? */
  inWay(p) { if (p.inWay !== undefined) return p.inWay; let r = false; for (const c of this.connectors(p)) for (const o of this.conflicts(c)) if (o.edge !== p.edge && this.fouls(o).includes(p)) r = true; return (p.inWay = r); }
  /** Lanes of other roads whose waiting car would stand in the way of connector c (slip roads that meet at a flat angle). */
  fouls(c) {
    if (c.foul) return c.foul; const out = (c.foul = []), C = this.conflicts(c), m = { seg: 0 };
    for (const o of C) { const L = o.from; if (L.edge === c.edge || out.includes(L)) continue; m.seg = 0; L.at(L.len, m); const sx = Math.sin(m.ph), cz = Math.cos(m.ph); let hit = false; for (let k = 0.5; k < 5 && !hit; k += 1) { const x = m.px - sx * k, z = m.pz + cz * k; for (let j = 0; j < c.n - 1; j++) { const dx = c.x[j + 1] - c.x[j], dz = c.z[j + 1] - c.z[j], t = clamp(((x - c.x[j]) * dx + (z - c.z[j]) * dz) / (dx * dx + dz * dz || 1), 0, 1); if ((c.x[j] + dx * t - x) ** 2 + (c.z[j] + dz * t - z) ** 2 < 3.6) { hit = true; break; } } } if (hit) out.push(L); } return out;
  }

  /** Distance along connector c at which connector q (from the same lane) is a car's width away. */
  forkAt(c, q) { const a = { seg: 0 }, b = { seg: 0 }; let s = 0; const m = Math.min(c.len, q.len); for (; s < m; s += 0.5) { c.at(s, a); q.at(s, b); if ((a.px - b.px) ** 2 + (a.pz - b.pz) ** 2 > 5.3) break; } (c.fork ??= new Map()).set(q, s); return s; }

  // ---- signals ----------------------------------------------------------------------------------
  /** Everything about nodes and signals that a worker can work out for us (live/graph.js), as flat arrays. */
  pack() {
    const C = this.clusters, cn = [], cf = [0], ci = [], ce = [0], n = C.length, xy = new Float32Array(2 * n), off = new Float64Array(n), one = new Uint8Array(n); C.forEach((c, i) => { cn.push(...c.nodes); cf.push(cn.length); ci.push(...c.inc); ce.push(ci.length); xy[2 * i] = c.x; xy[2 * i + 1] = c.z; off[i] = c.offset; one[i] = c.single ? 1 : 0; });
    return { cls: this.cls, nx: this.nx, nz: this.nz, phase: this.phase, sigOf: this.sigOf, cn: Int32Array.from(cn), cf: Uint32Array.from(cf), ci: Float64Array.from(ci), ce: Uint32Array.from(ce), xy, off, one };
  }
  _unpack(T, old, dirty) {
    this.phase = T.phase; this.sigOf = T.sigOf; const n = T.off.length, cl = (this.clusters = new Array(n)); for (let i = 0; i < n; i++) cl[i] = { id: i, nodes: T.cn.subarray(T.cf[i], T.cf[i + 1]), offset: T.off[i], x: T.xy[2 * i], z: T.xy[2 * i + 1], heads: null, inc: T.ci.subarray(T.ce[i], T.ce[i + 1]), single: T.one[i] === 1 };
    if (old) for (const o of old) { if (!o.heads) continue; const c = cl[T.sigOf[o.nodes[0]]]; if (!c || c.nodes.length !== o.nodes.length || !c.nodes.every((u, i) => u === o.nodes[i]) || c.inc.length !== o.inc.length || c.inc.some((e, i) => !(i & 1) && (e !== o.inc[i] || dirty.has(e)))) continue; c.heads = o.heads; for (const h of o.heads) h.cluster = c.id; }
  }
  _signals(old = null, dirty = null) {
    if (this.g.net) return this._unpack(this.g.net, old, dirty); // live roads: done in the worker
    const g = this.g, N = g.nodeCount, so = (this.sigOf = new Int32Array(N).fill(-1)), cl = (this.clusters = []);
    for (let s = 0; s < N; s++) {
      if (!g.nodeSignal[s] || so[s] >= 0) continue;
      const id = cl.length, nodes = [s]; so[s] = id;
      for (let q = 0; q < nodes.length && nodes.length < 14; q++) { // connected through short links
        const u = nodes[q];
        for (let i = g.firstOut[u]; i < g.firstOut[u + 1]; i++) { const e = g.outEdges[i], v = g.edgeTo[e]; if (so[v] < 0 && g.edgeLen[e] < 32 && dist(this.nx[v], this.nz[v], this.nx[s], this.nz[s]) < 48 && (g.nodeSignal[v] || g.edgeLen[e] < 20) && this.roadsAt(v) > 2) { so[v] = id; nodes.push(v); } }
        for (let i = this.firstIn[u]; i < this.firstIn[u + 1]; i++) { const e = this.inEdges[i], v = g.edgeFrom[e]; if (so[v] < 0 && g.edgeLen[e] < 32 && dist(this.nx[v], this.nz[v], this.nx[s], this.nz[s]) < 48 && (g.nodeSignal[v] || g.edgeLen[e] < 20) && this.roadsAt(v) > 2) { so[v] = id; nodes.push(v); } }
      }
      cl.push({ id, nodes, offset: hash32(s + 7) % 1000 / 1000 * CYCLE, x: this.nx[s], z: this.nz[s], heads: null });
    }
    this.phase = new Int8Array(g.edgeCount).fill(-1); // -1 not signalised, 0 main, 1 cross, 2 internal
    for (const c of cl) {
      let bx = 0, bz = 0; const inc = [];
      for (const u of c.nodes) for (let i = this.firstIn[u]; i < this.firstIn[u + 1]; i++) {
        const e = this.inEdges[i]; if (so[g.edgeFrom[e]] === c.id) { this.phase[e] = 2; continue; }
        const p = this.geom(e), n = p.length; let j = n - 4; while (j > 0 && Math.hypot(p[n - 2] - p[j], p[n - 1] - p[j + 1]) < 8) j -= 2;
        const h = headingOf(p[n - 2] - p[j], p[n - 1] - p[j + 1]), w = [4, 6, 5, 4, 3, 1, 0.5][this.cls[e]] * this.lanes(e); inc.push(e, h); bx += Math.cos(2 * h) * w; bz += Math.sin(2 * h) * w;
      }
      const ax = Math.atan2(bz, bx) / 2; let zero = 0;
      for (let i = 0; i < inc.length; i += 2) { const ph = Math.abs(Math.cos(inc[i + 1] - ax)) > 0.7 ? 0 : 1; this.phase[inc[i]] = ph; if (!ph) zero++; }
      c.inc = inc; c.single = zero === inc.length / 2 && inc.length <= 4;
    }
  }
  /** Colour for an approach edge at sim time t (seconds). GREEN if unsignalised. */
  signal(e, t) {
    const ph = this.phase[e]; if (ph < 0 || ph === 2) return GREEN; const c = this.clusters[this.sigOf[this.g.edgeTo[e]]];
    return this.sigColour(c, ph, t);
  }
  sigColour(c, ph, t) {
    let u = (t + c.offset) % CYCLE; if (ph === 1) { u -= GREEN_A + YELLOW + ALLRED; if (u < 0) return RED; return u < GREEN_B ? GREEN : u < GREEN_B + YELLOW ? AMBER : RED; }
    return u < GREEN_A ? GREEN : u < GREEN_A + YELLOW ? AMBER : RED;
  }
  /** Signal heads (for rendering), created once per cluster. */
  heads(c) {
    if (c.heads) return c.heads; c.heads = [];
    for (let i = 0; i < c.inc.length; i += 2) {
      const e = c.inc[i], n = this.lanes(e), p = this.lane(e, n - 1), h = headingOf(p.x[p.n - 1] - p.x[p.n - 2], p.z[p.n - 1] - p.z[p.n - 2]), r = this.sd * (this.halfR(e) - Math.abs(this.laneOffset(e, n - 1)) + 0.8);
      c.heads.push({ id: e, x: p.x[p.n - 1] + Math.cos(h) * r, y: p.y[p.n - 1], z: p.z[p.n - 1] + Math.sin(h) * r, heading: h, color: RED, state: 'r', phase: this.phase[e], lanes: n, cluster: c.id });
    }
    return c.heads;
  }

  // ---- sidewalks --------------------------------------------------------------------------------
  hasWalk(e) { const c = this.cls[e]; return c >= 1 && c <= 5 && this.g.edgeLevel[e] >= 0 && this.g.edgeLen[e] > 9 && !(c === 1 && this.g.edgeLevel[e] > 0); }
  /** Sidewalk on the right of edge e, walked in the travel direction or against it. Cached {path, e, a(node), b(node)}. */
  walk(e) {
    if (!this.hasWalk(e)) return null; let w = this._walk.get(e); if (w !== undefined) return w;
    const off = this.sd * (this.halfR(e) + 1.5), L = this.length(e), ta = Math.min(this.trim(e, 0) + 1.6, L * 0.45), tb = Math.min(this.trim(e, 1) + 1.6, L * 0.45);
    const [xs, zs] = this.offset(e, off, ta, tb), D = densify(xs, zs, 9), p = new Path(2, D[0], D[1]); p.edge = e; p.level = this.g.edgeLevel[e]; this._heights(p, p.level);
    w = { path: p, e, a: this.g.edgeFrom[e], b: this.g.edgeTo[e], n: 0 }; this._walk.set(e, w); return w;
  }
  /** Sidewalk ends meeting around a node (merging nodes joined by short links). Array of {w, end:0|1, x, z}. */
  ends(node) {
    let r = this._ends.get(node); if (r) return r; r = []; const g = this.g, nodes = [node];
    for (let q = 0; q < nodes.length && nodes.length < 10; q++) {
      const u = nodes[q], add = (e, v) => { if (g.edgeLen[e] < 28 && !nodes.includes(v) && dist(this.nx[v], this.nz[v], this.nx[node], this.nz[node]) < 40) nodes.push(v); };
      for (let i = g.firstOut[u]; i < g.firstOut[u + 1]; i++) { const e = g.outEdges[i], w = this.walk(e); if (w) r.push({ w, end: 0, x: w.path.x[0], z: w.path.z[0] }); add(e, g.edgeTo[e]); }
      for (let i = this.firstIn[u]; i < this.firstIn[u + 1]; i++) { const e = this.inEdges[i], w = this.walk(e); if (w) r.push({ w, end: 1, x: w.path.x[w.path.n - 1], z: w.path.z[w.path.n - 1] }); add(e, g.edgeFrom[e]); }
    }
    r.nodes = nodes; this._ends.set(node, r); return r;
  }
  /** Does the straight link a→b cross a carriageway at this node? returns the crossed edge or -1. */
  crossed(node, ax, az, bx, bz) {
    const g = this.g, ns = this.ends(node).nodes;
    for (const u of ns) {
      for (let k = 0; k < 2; k++) {
        const s = k ? this.firstIn[u] : g.firstOut[u], t = k ? this.firstIn[u + 1] : g.firstOut[u + 1];
        for (let i = s; i < t; i++) { const e = k ? this.inEdges[i] : g.outEdges[i], p = this.geom(e); for (let j = 0; j + 3 < p.length; j += 2) if (segHit(ax, az, bx, bz, p[j], p[j + 1], p[j + 2], p[j + 3]) >= 0) return e; }
      }
    }
    return -1;
  }

  // ---- A* over edges (junction graph; Euclidean time heuristic) ---------------------------------
  /** Fills out[] with edges from e0 (inclusive) to e1 (inclusive). Returns true on success. */
  route(e0, e1, out, cap = 140000, any = false) { return this._route(e0, e1, out, cap, any, 1500) || this._route(e0, e1, out, cap, any, 1e9); }
  /** Side streets are only looked at within `side` metres of either end: that is what keeps cross-town routes under 10 ms. */
  _route(e0, e1, out, cap, any, side) {
    const g = this.g, gen = ++this.gen, tx = this.nx[g.edgeTo[e1]], tz = this.nz[g.edgeTo[e1]], V = 30 / 1.04 /* at most 4% over optimal, a quarter fewer edges */, VM = 30; out.length = 0; this.hn = 0; const sx = this.nx[g.edgeFrom[e0]], sz = this.nz[g.edgeFrom[e0]];
    this.gs[e0] = 0; this.par[e0] = -1; this.stamp[e0] = gen; this._push(e0, 0); let it = 0;
    while (this.hn) {
      const e = this._pop(); if (this.closed[e] === gen) continue; this.closed[e] = gen;
      if (e === e1) { for (let k = e; k >= 0; k = this.par[k]) out.push(k); out.reverse(); this.iters = it; return true; }
      if (++it > cap) break; const nx = any ? this._anyNext(e) : this.next(e);
      for (let i = 0; i < nx.length; i++) {
        const k = nx[i]; if (this.closed[k] === gen) continue; const w = g.edgeTo[k]; if (this.cls[k] >= 5 && dist(this.nx[w], this.nz[w], sx, sz) > side && dist(this.nx[w], this.nz[w], tx, tz) > side) continue; const c = this.gs[e] + g.edgeLen[k] / Math.min(VM, Math.max(3, g.edgeSpeed[k])) + (k === g.edgeReverse[e] ? 8 : 1) + (this.bad.size && this.bad.has(e * 2e5 + k) ? 90 : 0);
        if (this.stamp[k] === gen && this.gs[k] <= c) continue; this.stamp[k] = gen; this.gs[k] = c; this.par[k] = e;
        const v = g.edgeTo[k]; this._push(k, c + dist(this.nx[v], this.nz[v], tx, tz) / V);
      }
    }
    this.iters = it; return false;
  }
  _anyNext(e) { const g = this.g, v = g.edgeTo[e], o = (this._an ??= []); o.length = 0; for (let i = g.firstOut[v]; i < g.firstOut[v + 1]; i++) o.push(g.outEdges[i]); return o; }
  _push(e, k) {
    if (this.hn === this.heap.length) { const h = new Int32Array(this.hn * 2), q = new Float32Array(this.hn * 2); h.set(this.heap); q.set(this.hk); this.heap = h; this.hk = q; }
    const H = this.heap, K = this.hk; let i = this.hn++; while (i > 0) { const p = (i - 1) >> 1; if (K[p] <= k) break; H[i] = H[p]; K[i] = K[p]; i = p; } H[i] = e; K[i] = k;
  }
  _pop() {
    const H = this.heap, K = this.hk, r = H[0], e = H[--this.hn], k = K[this.hn], n = this.hn; let i = 0;
    for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; H[i] = H[c]; K[i] = K[c]; i = c; } H[i] = e; K[i] = k; return r;
  }
  /** Append the drivable centre-of-lane points of an edge list to pts (flat x,z). */
  lanePoints(edges, pts, inset = 0) {
    pts.length = 0;
    for (let k = 0; k < edges.length; k++) { const e = edges[k], n = this.lanes(e), p = this.lane(e, Math.max(0, n - 1 - inset)); for (let i = 0; i < p.n; i++) { const m = pts.length; if (m && Math.hypot(p.x[i] - pts[m - 2], p.z[i] - pts[m - 1]) < 1) continue; pts.push(p.x[i], p.z[i]); } }
    return pts;
  }
}
