// Everything static the sim asks the world: heights, surfaces, water, building polygons, line of sight.
import { clamp, inPoly, segHit } from './util.js';
const NONE = [];
const SURF = { road: 'road', bridge: 'road', walk: 'sidewalk', pier: 'sidewalk', sand: 'sand', water: 'water', land: 'grass' };
export const MU = { road: 1, sidewalk: 0.98, grass: 0.74, sand: 0.5, water: 0.3, dirt: 0.7 };
let rayId = 0; // global: polygons are shared by every sim of a world
const RING = []; for (let a = -7; a <= 7; a++) for (let b = -7; b <= 7; b++) if (a * a + b * b < 50) RING.push([a, b]); RING.sort((p, q) => p[0] * p[0] + p[1] * p[1] - q[0] * q[0] - q[1] * q[1]); RING.splice(0, RING.length, ...RING.flat());
export class Env {
  constructor(sim, { colliders, water, ground }) {
    this.sim = sim; this.col = colliders ?? { query: () => NONE }; this.water = water ?? { isWater: () => false }; this.ground = ground ?? { height: () => 0 }; this.wet = 0; this.losQueries = 0;
    this._losKey = new Map(); this._cells = new Map(); this.uncached = false;
  }
  height(x, z, level) { return this.ground.height(x, z, level) || 0; }
  /** Highest walkable surface not much above y. */
  floor(x, z, y) { return this.ground.height(x, z, 0, y) || 0; }
  ready(x, z) { return this.ground.ready ? this.ground.ready(x, z) : true; }
  isWater(x, z, y) { return this.water.isWater(x, z, y); }
  /** Fills out {h, edge, on, kind}; returns the friction multiplier including rain. */
  surface(x, z, y, out) {
    let kind;
    if (this.ground.surface) { kind = SURF[this.ground.surface(x, z, y)] ?? 'grass'; if (kind === 'water' && !this.isWater(x, z, y)) kind = 'road'; }
    else { this.sim.net.surface(x, z, y, out); kind = out.on ? 'road' : this.isWater(x, z, y) ? 'water' : 'sidewalk'; }
    out.kind = kind; out.h = this.floor(x, z, y); return MU[kind] * (1 - (kind === 'road' || kind === 'sidewalk' ? 0.23 : 0.1) * this.wet);
  }
  /** Polygons near a point from 32 m cells, cached: the world query allocates, so it runs once per cell. */
  cell(ix, iz) {
    const k = ix * 65536 + iz; let c = this._cells.get(k); if (c && !this.uncached) return c;
    const raw = this.col.query(ix * 32 + 16, iz * 32 + 16, 23), list = [];
    for (const p of raw) { const q = this.boxed(p); if ((q.mh || 0) < 16 && !this.spans(q)) list.push(q); }
    if (this._cells.size > 3000) for (const j of this._cells.keys()) { this._cells.delete(j); if (this._cells.size <= 2400) break; } /* the oldest go, not all at once */ if (this.ready(ix * 32, iz * 32) && this.ready(ix * 32 + 32, iz * 32 + 32)) this._cells.set(k, list); return list;
  }
  boxed(p) { if (p._bb) return p; let a = 1e9, b = -1e9, d = 1e9, e = -1e9; const s = p.poly; for (let i = 0; i < s.length; i += 2) { if (s[i] < a) a = s[i]; if (s[i] > b) b = s[i]; if (s[i + 1] < d) d = s[i + 1]; if (s[i + 1] > e) e = s[i + 1]; } try { p._bb = [a, d, b, e]; return p; } catch { return { poly: s, h: p.h, mh: p.mh, _bb: [a, d, b, e] }; } }
  warmed(x, z) { return this._cells.has(Math.floor(x / 32) * 65536 + Math.floor(z / 32)); }
  /** Sorting out one cell can take milliseconds downtown (does this wall stand in a lane?). So the cells within 220 m are done ahead of time, nearest first, one wall a step. */
  warm(x, z) {
    const W = (this._warm ??= { x: 1e9, z: 1e9, i: 0, k: 0, raw: null, a: 0, b: 0, rest: 0 }), px = Math.floor(x / 32), pz = Math.floor(z / 32);
    if (W.raw) { while (W.k < W.raw.length) { const q = this.boxed(W.raw[W.k++]); if ((q.mh || 0) < 16 && q._span === undefined) { this.spans(q); return; } } W.raw = null; this.cell(W.a, W.b); return; }
    if (px !== W.x || pz !== W.z) { W.x = px; W.z = pz; W.i = W.rest = 0; } if (W.rest > 0) { W.rest--; return; }
    for (let n = 0; n < 12; n++) { if (W.i >= RING.length) { W.i = 0; W.rest = 30; return; } const a = px + RING[W.i], b = pz + RING[W.i + 1]; W.i += 2; if (this._cells.has(a * 65536 + b) || !this.ready(a * 32, b * 32) || !this.ready(a * 32 + 32, b * 32 + 32)) continue; W.raw = this.col.query(a * 32 + 16, b * 32 + 16, 23); W.k = 0; W.a = a; W.b = b; return; }
  }
  /** Map data has a few buildings over streets and parapets across ramps. Whatever a driving lane passes through is no obstacle. */
  spans(q) {
    if (q._span !== undefined) return q._span; const net = this.sim.net, b = q._bb, C = net?.icell; if (!C) return false; q._span = false; const p = q.poly, g = net.g; if (q.kind === 'parapet') return (q._span = this.pinch(q, net));
    for (let iz = Math.floor((b[1] - net.iz0) / C); iz <= Math.floor((b[3] - net.iz0) / C); iz++) for (let ix = Math.floor((b[0] - net.ix0) / C); ix <= Math.floor((b[2] - net.ix0) / C); ix++) {
      const c = iz * net.iw + ix; for (let j = net.cellStart[c]; j < net.cellStart[c + 1]; j++) {
        const e = net.segE[j]; if (net.cls[e] > 4) continue; const ax = net.segA[j * 4], az = net.segA[j * 4 + 1], bx = net.segA[j * 4 + 2], bz = net.segA[j * 4 + 3]; if (Math.max(ax, bx) < b[0] || Math.min(ax, bx) > b[2] || Math.max(az, bz) < b[1] || Math.min(az, bz) > b[3]) continue;
        let h = -1; for (let m = 0, k = p.length - 2; m < p.length && h < 0; k = m, m += 2) h = segHit(ax, az, bx, bz, p[k], p[k + 1], p[m], p[m + 1]); if (h < 0) continue; const y = this.height(ax + (bx - ax) * h, az + (bz - az) * h, g.edgeLevel[e]); if (y + 1.5 > (q.mh || 0) && y + 0.3 < q.h) return (q._span = true);
      }
    }
    return false;
  }
  /** Does this parapet stand within a car's half width of a lane at its own height (merging ramps, doubled carriageways)? */
  pinch(q, net) {
    const p = q.poly, C = net.icell, g = net.g, ax = (p[0] + p[6]) / 2, az = (p[1] + p[7]) / 2, bx = (p[2] + p[4]) / 2, bz = (p[3] + p[5]) / 2, seen = [];
    for (let iz = Math.floor((q._bb[1] - 12 - net.iz0) / C); iz <= Math.floor((q._bb[3] + 12 - net.iz0) / C); iz++) for (let ix = Math.floor((q._bb[0] - 12 - net.ix0) / C); ix <= Math.floor((q._bb[2] + 12 - net.ix0) / C); ix++) {
      const c = iz * net.iw + ix; for (let j = net.cellStart[c]; j < net.cellStart[c + 1]; j++) {
        const e = net.segE[j]; if (net.cls[e] > 6 || seen.includes(e)) continue; seen.push(e);
        for (const nd of [g.edgeFrom[e], g.edgeTo[e]]) { // long vehicles need the corner of a raised junction clear
          const x = net.nx[nd], z = net.nz[nd], dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1); if (Math.hypot(ax + dx * t - x, az + dz * t - z) > 12) continue; const nb = new Set(); for (let i = g.firstOut[nd]; i < g.firstOut[nd + 1]; i++) if (net.cls[g.outEdges[i]] <= 6) nb.add(g.edgeTo[g.outEdges[i]]); for (let i = net.firstIn[nd]; i < net.firstIn[nd + 1]; i++) if (net.cls[net.inEdges[i]] <= 6) nb.add(g.edgeFrom[net.inEdges[i]]); if (nb.size < 3) continue; const y = this.height(x, z, g.edgeLevel[e]); if (y + 1.5 > (q.mh || 0) && y + 0.3 < q.h) return true;
        }
        for (let l = 0, n = net.lanes(e); l < n; l++) { const P = net.lane(e, l); if (this.along(q, P, ax, az, bx, bz, 0.36)) return true; if (!q._soft && this.along(q, P, ax, az, bx, bz, 2.4)) q._soft = true; if (net.g.edgeLen[e] > 0) for (const c of net.connectors(P)) if (this.along(q, c, ax, az, bx, bz, c.turn ? 5.5 : 2.6)) return true; }
      }
    }
    return false;
  }
  /** Is a point of the parapet within sqrt(r2) of path P, at its height? */
  along(q, P, ax, az, bx, bz, r2) {
    for (let k = 0; k <= 6; k++) { const x = ax + ((bx - ax) * k) / 6, z = az + ((bz - az) * k) / 6; for (let i = 0; i < P.n - 1; i++) { const dx = P.x[i + 1] - P.x[i], dz = P.z[i + 1] - P.z[i], L = dx * dx + dz * dz || 1, t = clamp(((x - P.x[i]) * dx + (z - P.z[i]) * dz) / L, 0, 1), ex = P.x[i] + dx * t - x, ez = P.z[i] + dz * t - z; if (ex * ex + ez * ez > r2) continue; const y = this.height(x + ex, z + ez, P.level); if (y + 1.5 > (q.mh || 0) && y + 0.3 < q.h) return true; } }
    return false;
  }
  /** Candidate polygons for an entity with x,z; result cached on the entity until it moves 3 m. */
  polysNear(o, r) {
    const dx = o.x - o._cx, dz = o.z - o._cz; if (o._polys && dx * dx + dz * dz < 9 && !this.uncached) return o._polys;
    const R = r + 3.2, out = o._polys ?? (o._polys = []); out.length = 0; o._cx = o.x; o._cz = o.z; this._gather(o.x - R, o.z - R, o.x + R, o.z + R, out); return out;
  }
  _gather(x0, z0, x1, z1, out) {
    for (let ix = Math.floor(x0 / 32); ix <= Math.floor(x1 / 32); ix++) for (let iz = Math.floor(z0 / 32); iz <= Math.floor(z1 / 32); iz++) {
      const l = this.cell(ix, iz); for (let i = 0; i < l.length; i++) { const b = l[i]._bb; if (b[0] <= x1 && b[2] >= x0 && b[1] <= z1 && b[3] >= z0 && out.indexOf(l[i]) < 0) out.push(l[i]); }
    }
  }
  /** Deepest overlap of a circle with polygons. out {x,z contact, nx,nz push direction, pen}. */
  pushCircle(polys, cx, cz, r0, y0, y1, out) {
    let best = 0, r = r0;
    for (let k = 0; k < polys.length; k++) {
      const q = polys[k], b = q._bb; r = q._soft && r0 > 0.36 ? 0.36 : r0; /* a parapet closer to its lane than half a car: keep the car on the deck, let its flank overlap */ if (cx + r < b[0] || cx - r > b[2] || cz + r < b[1] || cz - r > b[3] || y0 + 0.3 > q.h || y1 < (q.mh || 0)) continue;
      const p = q.poly, n = p.length; let bd = 1e18, bx = 0, bz = 0, ex = 0, ez = 0;
      for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
        const ax = p[j], az = p[j + 1], dx = p[i] - ax, dz = p[i + 1] - az, L = dx * dx + dz * dz, t = L > 0 ? clamp(((cx - ax) * dx + (cz - az) * dz) / L, 0, 1) : 0, qx = ax + dx * t, qz = az + dz * t, d = (cx - qx) * (cx - qx) + (cz - qz) * (cz - qz); if (d < bd) { bd = d; bx = qx; bz = qz; ex = dx; ez = dz; }
      }
      const inside = inPoly(p, cx, cz), d = Math.sqrt(bd), pen = inside ? d + r : r - d; if (pen <= best) continue;
      let nx, nz; if (d > 1e-4) { nx = (cx - bx) / d; nz = (cz - bz) / d; if (inside) { nx = -nx; nz = -nz; } } else { const l = Math.hypot(ex, ez) || 1; nx = -ez / l; nz = ex / l; if (inPoly(p, bx + nx * 0.05, bz + nz * 0.05)) { nx = -nx; nz = -nz; } }
      best = pen; out.pen = pen; out.nx = nx; out.nz = nz; out.x = bx; out.z = bz;
    }
    return best > 0;
  }
  inside(x, z) { const l = this.cell(Math.floor(x / 32), Math.floor(z / 32)); for (let i = 0; i < l.length; i++) { const b = l[i]._bb; if (x > b[0] && x < b[2] && z > b[1] && z < b[3] && inPoly(l[i].poly, x, z)) return l[i]; } return null; }
  /** First hit parameter 0..1 of a ray against buildings, at height y (rising by dy over the ray). 2 = clear. */
  ray(ax, az, bx, bz, y = 1.5, dy = 0) {
    this.losQueries++; this.rayGround = false; const id = ++rayId; const out = (this._ray ??= []); out.length = 0; let best = 2;
    // walk 32 m cells along the ray
    const L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 16) + 1; let li = 1e9, lj = 1e9;
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, ix = Math.floor(x / 32), iz = Math.floor(z / 32); if (ix === li && iz === lj) continue; li = ix; lj = iz;
      const l = this.cell(ix, iz);
      for (let k = 0; k < l.length; k++) {
        const q = l[k], b = q._bb; if (Math.max(ax, bx) < b[0] || Math.min(ax, bx) > b[2] || Math.max(az, bz) < b[1] || Math.min(az, bz) > b[3] || q._rs === id) continue; q._rs = id;
        const p = q.poly; for (let m = 0, j = p.length - 2; m < p.length; j = m, m += 2) { const h = segHit(ax, az, bx, bz, p[j], p[j + 1], p[m], p[m + 1]); if (h >= 0 && h < best) { const hy = y + dy * h; if (hy < q.h && hy >= (q.mh || 0)) best = h; } }
      }
      if (best < t) break;
    }
    const g = this.hill(ax, az, bx, bz, y, dy, Math.min(1, best)); if (g < best) { this.rayGround = true; return g; } return best;
  }
  /** From eye to eye: heights above sea level at both ends. Without them: 1.5 m above the ground at either end. */
  los(ax, az, bx, bz, y = this.bare(ax, az) + 1.5, y2 = this.bare(bx, bz) + 1.5) { return this.ray(ax, az, bx, bz, y, y2 - y) > 1; }
  /** The natural ground, without decks and kerbs. */
  bare(x, z) { return this.ground.height(x, z, 0, -1e3) || 0; }
  /** Where a line goes into a hill: fraction of the way, or 2. Only in free roam; the Miami map is flat. */
  hill(ax, az, bx, bz, y, dy, max = 1) {
    if (!this.sim.live || !this.ground.surface) return 2; const L = Math.hypot(bx - ax, bz - az), n = Math.ceil((L * max) / 3); let t0 = 0, c0 = 1; for (let i = 1; i <= n; i++) { const t = Math.min(max, (i * 3) / L), x = ax + (bx - ax) * t, z = az + (bz - az) * t; if (!this.ready(x, z)) return 2; const c = y + dy * t - this.bare(x, z); if (c < -0.1) return t0 + ((t - t0) * c0) / (c0 - c || 1); t0 = t; c0 = Math.max(0, c); } return 2;
  }
}
