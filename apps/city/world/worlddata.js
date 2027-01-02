// World data without three.js or the DOM: vector tiles -> local metres, road elevation, colliders, water, ground height.
// Shared by the mesh workers, the main thread and headless Node tests, so that what is drawn and what is driven on agree.
// Coordinates: x east, z south (= -north), y up, metres from the world origin.
import { decodeTile } from '../../../core/mvt.js';
import { hooks } from '../live/hooks.js';
import { findFences } from './fences.js';
import { tileToLocal, lonLatToWorld, fromLocal, tileBounds, toLocal } from '../../../core/geo.js';

export const WATER_Y = -1.3, KERB = 0.13, TZ = 14, CZ = 17, DIV = 8, HF_N = 48;
const SLOPE = 0.07, MARGIN = 640, SUB = 14;
const CAR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'service', 'track', 'busway', 'unknown']);
export const BIG = new Set(['motorway', 'trunk']);
const STREET = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'trunk']);
export const isCar = k => CAR.has(k);

/** Heavy builders are generators so that the main thread can run them in slices when workers are not allowed. */
export const drain = g => { let r; while (!(r = g.next()).done); return r.value; };
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
export const hash1 = n => { n = Math.imul(n ^ n >>> 16, 0x45d9f3b); n = Math.imul(n ^ n >>> 16, 0x45d9f3b); return ((n ^ n >>> 16) >>> 0) / 4294967296; };

// ---------- plane geometry ----------
export function inRing(p, x, z) {
  let c = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
    if ((p[i + 1] > z) !== (p[j + 1] > z) && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c;
  return c;
}
export const inPoly = (rings, x, z) => { let c = false; for (const r of rings) if (inRing(r, x, z)) c = !c; return c; };
export function ringArea(p) { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return a / 2; }
export function ringBox(p, b = [1e9, 1e9, -1e9, -1e9]) { for (let i = 0; i < p.length; i += 2) { if (p[i] < b[0]) b[0] = p[i]; if (p[i] > b[2]) b[2] = p[i]; if (p[i + 1] < b[1]) b[1] = p[i + 1]; if (p[i + 1] > b[3]) b[3] = p[i + 1]; } return b; }
export const hit = (a, b, m = 0) => a[0] <= b[2] + m && a[2] >= b[0] - m && a[1] <= b[3] + m && a[3] >= b[1] - m;
export function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz; let t = l ? ((px - ax) * dx + (pz - az) * dz) / l : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}
function clipHalf(p, ax, v, keepLess) {
  const out = [], n = p.length;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n, a = p[i + ax], b = p[j + ax], ia = keepLess ? a <= v : a >= v, ib = keepLess ? b <= v : b >= v;
    if (ia) out.push(p[i], p[i + 1]);
    if (ia !== ib) { const t = (v - a) / (b - a), o = p[i + 1 - ax] + (p[j + 1 - ax] - p[i + 1 - ax]) * t; if (ax) out.push(o, v); else out.push(v, o); }
  }
  return out;
}
/** Clip one ring to a box [x0,z0,x1,z1]. */
export function clipRing(p, b) {
  const q = ringBox(p); if (!hit(q, b)) return [];
  if (q[0] >= b[0] && q[1] >= b[1] && q[2] <= b[2] && q[3] <= b[3]) return p;
  let r = p; if (q[0] < b[0]) r = clipHalf(r, 0, b[0], false); if (r.length && q[2] > b[2]) r = clipHalf(r, 0, b[2], true);
  if (r.length && q[1] < b[1]) r = clipHalf(r, 1, b[1], false); if (r.length && q[3] > b[3]) r = clipHalf(r, 1, b[3], true);
  return r.length >= 6 ? r : [];
}
export function clipPoly(rings, b) { const o = clipRing(rings[0], b); if (!o.length) return null; const out = [o]; for (let i = 1; i < rings.length; i++) { const h = clipRing(rings[i], b); if (h.length) out.push(h); } return out; }
/** Clip a polyline (flat x,z) to a box; returns pieces. */
export function clipLine(p, b) {
  const out = []; let cur = null;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i], az = p[i + 1], dx = p[i + 2] - ax, dz = p[i + 3] - az; let t0 = 0, t1 = 1, ok = true;
    for (const [d, q0, q1] of [[dx, b[0] - ax, b[2] - ax], [dz, b[1] - az, b[3] - az]]) {
      if (d === 0) { if (q0 > 0 || q1 < 0) ok = false; continue; }
      let a = q0 / d, c = q1 / d; if (a > c) [a, c] = [c, a]; if (a > t0) t0 = a; if (c < t1) t1 = c;
    }
    if (!ok || t0 >= t1) { cur = null; continue; }
    if (!cur || t0 > 0) out.push(cur = [ax + dx * t0, az + dz * t0]);
    cur.push(ax + dx * t1, az + dz * t1); if (t1 < 1) cur = null;
  }
  return out;
}
/** MVT polygon rings (outer positive, holes negative) -> [[outer, hole...], ...]. */
function polys(geom, f) {
  const out = [];
  for (const g of geom) {
    let r = new Array(g.length); for (let i = 0; i < g.length; i += 2) { const p = f(g[i], g[i + 1]); r[i] = p[0]; r[i + 1] = -p[1]; }
    if (r.length < 6) continue;
    if (ringArea(r) > 0 || !out.length) out.push([r]); else out[out.length - 1].push(r);
  }
  return out;
}

// ---------- districts: what a neighbourhood looks like (our reading of public geography) ----------
export const D = { HOUSES: 0, DECO: 1, DOWNTOWN: 2, EDGE: 3, ARTS: 4, HAVANA: 5, LITTLEHAITI: 6, INDUSTRY: 7, BEACHN: 8, PORT: 9, ISLAND: 10, GROVE: 11, FLATS: 12 };
/** Outside Miami the look comes from the map data (live/tiles.js): { climate, wall, district(lon, lat) }. null = our Miami table. */
let LOOK = null; export const setLook = v => { LOOK = v; }; export const look = () => LOOK;
export function district(x, z) {
  const [lon, lat] = fromLocal(x, -z); return LOOK ? LOOK.district(lon, lat) : miamiDistrict(lon, lat);
}
/** Is this greater Miami, where the streets follow the rules in tropic.js? */
export const inMiami = (lon, lat) => lon > -80.5 && lon < -80.05 && lat > 25.4 && lat < 26.4;
/** The part of it whose neighbourhoods we know by name */
export const miamiKnown = (lon, lat) => lon > -80.3 && lon < -80.1 && lat > 25.69 && lat < 25.88;
/** The look of the story's own map. Real places elsewhere get theirs from live/tiles.js */
export const MIAMI = { climate: 0, wall: 'stucco', region: 'sunbelt', home: 'miami', na: true, miami: true, district: (lon, lat) => miamiDistrict(lon, lat) };
export function miamiDistrict(lon, lat) {
  if (lon > -80.1465) { if (lat < 25.7985 && lat > 25.757 && lon > -80.1435) return D.DECO; if (lat < 25.757) return D.ISLAND; return D.BEACHN; }
  if (lon > -80.1835 && lat > 25.763 && lat < 25.7815 && lon < -80.15) return D.PORT;
  if (lon > -80.1835 && lat > 25.7815) return D.ISLAND;
  if (lon > -80.1845 && lat < 25.763) return D.ISLAND;
  if (lon > -80.201 && lat > 25.752 && lat <= 25.7925) return D.DOWNTOWN;
  if (lon > -80.1945 && lat > 25.7925 && lat < 25.8135) return D.EDGE;
  if (lon > -80.2065 && lat > 25.7925 && lat < 25.8135) return D.ARTS;
  if (lat > 25.7905 && lat < 25.8135 && lon < -80.2065) return D.INDUSTRY;
  if (lat <= 25.7905 && lat > 25.756) return D.HAVANA;
  if (lat <= 25.756) return D.GROVE;
  if (lon > -80.205) return D.LITTLEHAITI;
  return D.HOUSES;
}

// ---------- tile parsing ----------
export const tileBox = (z, x, y) => { const b = tileBounds(z, x, y), a = toLocal(b[0], b[1]), c = toLocal(b[2], b[3]); return [a[0], -c[1], c[0], -a[1]]; };
export function cellAt(x, z) { const [lon, lat] = fromLocal(x, -z), w = lonLatToWorld(lon, lat), n = 2 ** CZ; return [Math.floor(w[0] * n), Math.floor(w[1] * n)]; }
// ---------- relief: one surface per cell, 8 x 8 squares of two triangles (split north-east to south-west), shared by drawing, colliders and driving
export const RN = 8; const RC = new Map(); let rl = null;
export const resetRelief = () => { RC.clear(); rl = null; };
export function gridAt(g, b, x, z) { const u = (x - b[0]) / (b[2] - b[0]) * RN, v = (z - b[1]) / (b[3] - b[1]) * RN, i = clamp(Math.floor(u), 0, RN - 1), j = clamp(Math.floor(v), 0, RN - 1), f = u - i, e = v - j, k = j * (RN + 1) + i, a = g[k], c = g[k + 1], d = g[k + RN + 1], h = g[k + RN + 2]; return f + e < 1 ? a + (c - a) * f + (d - a) * e : h + (d - h) * (1 - f) + (c - h) * (1 - e); }
/** { box, g } of a cell; g is null where the ground is level. hooks.terrain.load must have run for the area. */
export function reliefOf(cx, cy) {
  const k = cx * 1048576 + cy; let r = RC.get(k); if (r) return r; const b = tileBox(CZ, cx, cy), g = new Float32Array((RN + 1) ** 2); let m = 0; for (let j = 0; j <= RN; j++) for (let i = 0; i <= RN; i++) { const h = hooks.terrain.at(i === RN ? b[2] : b[0] + (b[2] - b[0]) * i / RN, j === RN ? b[3] : b[1] + (b[3] - b[1]) * j / RN) || 0; g[j * (RN + 1) + i] = h; m = Math.max(m, Math.abs(h)); }
  if (RC.size > 3000) RC.clear(); RC.set(k, r = { box: b, g: m > .004 ? g : null }); return r;
}
/** Height of the bare ground; everything else in the world is built relative to it. */
export function surf(x, z) { if (!hooks.terrain) return 0; if (!rl || x < rl.box[0] || x >= rl.box[2] || z < rl.box[1] || z >= rl.box[3]) rl = reliefOf(...cellAt(x, z)); return rl.g ? gridAt(rl.g, rl.box, x, z) : 0; }
const lowest = r => { let m = 1e9; for (let i = 0; i < r.length; i += 2) m = Math.min(m, surf(r[i], r[i + 1])); return m; };
/** A palace or a hall reaches over ground of many heights: it stands at the middle height along its outline and gets a plinth down to the lowest (q.sunk metres). */
const middle = q => { const r = q.rings[0], H = []; let all = 0; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, l = Math.hypot(r[j] - r[i], r[j + 1] - r[i + 1]), n = Math.max(1, Math.ceil(l / 12)); for (let k = 0; k < n; k++) H.push([surf(r[i] + (r[j] - r[i]) * k / n, r[i + 1] + (r[j + 1] - r[i + 1]) * k / n), l / n]); all += l; } H.sort((a, b) => a[0] - b[0]); let s = 0; for (const [h, l] of H) if ((s += l) >= all * .5) { q.sunk = Math.max(0, h - H[0][0]); return h; } return H[0][0]; };
/** Other buildings stand level on their lowest corner, ponds and rivers lie level at their lowest bank (0 near the big water). */
export const footOf = q => !hooks.terrain ? 0 : q.foot ??= Math.hypot(q.box[2] - q.box[0], q.box[3] - q.box[1]) > 90 && q.mh < 1 ? middle(q) : lowest(q.rings[0]);
export const pondOf = p => { if (!hooks.terrain) return 0; if (p.pond === undefined) { const h = lowest(p.rings[0]); p.pond = h < .8 ? 0 : h; } return p.pond; };
/** Ground height under the centre line of the bridge or tunnel that passes (x, y, z), so that a deck does not roll with the slope beside it. */
export function deckLift(T, x, y, z) { let b = null, bd = 1e9; if (hooks.terrain && (y > .3 || y < -.6)) for (const r of T.solved.near(x, z)) { if (!r.lev || !r.g) continue; const p = r.pts; for (let i = 0; i + 3 < p.length; i += 2) { const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l = dx * dx + dz * dz || 1, t = clamp(((x - p[i]) * dx + (z - p[i + 1]) * dz) / l, 0, 1), d = Math.hypot(p[i] + dx * t - x, p[i + 1] + dz * t - z); if (d > r.w / 2 + 2.5) continue; const k = i / 2, Y = r.y[k] + (r.y[k + 1] - r.y[k]) * t, e = d + Math.abs(Y - y) * 3; if (e < bd) { bd = e; b = r.g[k] + (r.g[k + 1] - r.g[k]) * t; } } } return b === null ? surf(x, z) : b; }
export function parseTile(buf, tx, ty, tz = TZ) {
  const L = buf ? decodeTile(new Uint8Array(buf)) : {}, box = tileBox(tz, tx, ty), out = { tx, ty, box, earth: [], water: [], landuse: [], roads: [], paths: [], buildings: [], trees: [], lamps: [], signals: [], pois: [] };
  const f = n => tileToLocal(tz, tx, ty, L[n].extent), feats = n => L[n] ? L[n].features : [];
  const inBox = (x, z) => x >= box[0] && x < box[2] && z >= box[1] && z < box[3];
  for (const n of ['earth', 'water', 'landuse']) for (const F of feats(n)) if (F.type === 3) for (const rings of polys(F.geom, f(n))) { const b = ringBox(rings[0]); out[n].push({ rings, box: b, kind: F.props.kind || n, name: F.props.name }); }
  let id = 0;
  for (const F of feats('roads')) {
    if (F.type !== 2) continue; const P = F.props, t = f('roads');
    for (const g of F.geom) {
      const p = []; for (let i = 0; i < g.length; i += 2) { const q = t(g[i], g[i + 1]); p.push(q[0], -q[1]); }
      for (const pts of clipLine(p, box)) {
        const r = { pts, box: ringBox(pts), kind: P.kind, link: !!P.link, bridge: +P.bridge || 0, tunnel: !!P.tunnel, oneway: P.oneway | 0, lanes: P.lanes || 0, w: P.w || 0, name: P.name || '', id: tx * 7919 + ty * 104729 + id++ };
        if (CAR.has(r.kind)) { if (!r.w) r.w = r.kind === 'service' ? 4.5 : 7; if (!r.lanes) r.lanes = Math.max(1, Math.round(r.w / 3.4)); out.roads.push(r); } else out.paths.push(r);
      }
    }
  }
  for (const F of feats('buildings')) if (F.type === 3) for (const rings of polys(F.geom, f('buildings'))) {
    const p = F.props, b = ringBox(rings[0]); if (Math.abs(ringArea(rings[0])) < 6) continue;
    out.buildings.push({ rings, box: b, cx: (b[0] + b[2]) / 2, cz: (b[1] + b[3]) / 2, h: p.h || 4.5, mh: p.mh || 0, kind: p.kind || '', id: (F.id ?? p.id ?? 0) >>> 0, A: Math.abs(ringArea(rings[0])) });
  }
  for (const n of ['trees', 'lamps', 'signals', 'pois']) for (const F of feats(n)) for (const g of F.geom) for (let i = 0; i < g.length; i += 2) { const q = f(n)(g[i], g[i + 1]), x = q[0], z = -q[1]; if (inBox(x, z)) out[n].push(n === 'pois' ? { x, z, name: F.props.name, cat: F.props.cat, rank: F.props.rank } : { x, z }); }
  return out;
}

// ---------- road network + elevation ----------
class Heap { // binary heap of (key, value)
  constructor() { this.k = []; this.v = []; }
  push(k, v) { const K = this.k, V = this.v; let i = K.length; K.push(k); V.push(v); while (i) { const p = i - 1 >> 1; if (K[p] <= k) break; K[i] = K[p]; V[i] = V[p]; i = p; } K[i] = k; V[i] = v; }
  pop() { const K = this.k, V = this.v, r = [K[0], V[0]], k = K.pop(), v = V.pop(), n = K.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; V[i] = V[c]; i = c; } K[i] = k; V[i] = v; } return r; }
  get size() { return this.k.length; }
}
/** Tile simplification can drop the vertex two streets share. Put it back wherever same-level roads cross or end on each other, so that junctions are solved to one height. */
function* weldG(roads) {
  const G = 48, m = new Map(), lev = r => r.tunnel ? -1 : r.bridge, add = new Map();
  roads.forEach((r, a) => { const p = r.pts; for (let i = 0; i + 3 < p.length; i += 2) for (let x = Math.floor((Math.min(p[i], p[i + 2]) - 1) / G); x <= Math.floor((Math.max(p[i], p[i + 2]) + 1) / G); x++) for (let z = Math.floor((Math.min(p[i + 1], p[i + 3]) - 1) / G); z <= Math.floor((Math.max(p[i + 1], p[i + 3]) + 1) / G); z++) { const k = x * 65536 + z, c = m.get(k); if (c) c.push(a, i); else m.set(k, [a, i]); } });
  const put = (a, i, t, x, z) => { const k = a * 65536 + i; let l = add.get(k); if (!l) add.set(k, l = []); for (const q of l) if (Math.hypot(q[1] - x, q[2] - z) < .8) return; l.push([t, x, z]); };
  yield; for (const c of m.values()) for (let u = 0; u < c.length; u += 2) for (let v = u + 2; v < c.length; v += 2) { yield;
    const A = roads[c[u]], B = roads[c[v]]; if (A === B || lev(A) !== lev(B)) continue; const p = A.pts, q = B.pts, i = c[u + 1], j = c[v + 1], ax = p[i], az = p[i + 1], bx = p[i + 2] - ax, bz = p[i + 3] - az, cx = q[j], cz = q[j + 1], dx = q[j + 2] - cx, dz = q[j + 3] - cz, la = Math.hypot(bx, bz), lb = Math.hypot(dx, dz), det = bx * dz - bz * dx; if (la < .1 || lb < .1) continue;
    let hitX = null; if (Math.abs(det) > .05 * la * lb) { const t = ((cx - ax) * dz - (cz - az) * dx) / det, s = ((cx - ax) * bz - (cz - az) * bx) / det; if (t > -.9 / la && t < 1 + .9 / la && s > -.9 / lb && s < 1 + .9 / lb) hitX = [clamp(t, 0, 1), clamp(s, 0, 1), ax + bx * t, az + bz * t]; } if (!hitX) continue;
    const [t, s, x, z] = hitX, ea = Math.min(t, 1 - t) * la, eb = Math.min(s, 1 - s) * lb; if (ea < .8 && eb < .8) continue; // both already have a vertex there
    const sx = ea < .8 ? p[t < .5 ? i : i + 2] : eb < .8 ? q[s < .5 ? j : j + 2] : x, sz = ea < .8 ? p[t < .5 ? i + 1 : i + 3] : eb < .8 ? q[s < .5 ? j + 1 : j + 3] : z; if (ea >= .8) put(c[u], i, t, sx, sz); if (eb >= .8) put(c[v], j, s, sx, sz);
  }
  const by = new Map(); for (const [k, l] of add) { const a = Math.floor(k / 65536); let o = by.get(a); if (!o) by.set(a, o = new Map()); o.set(k % 65536, l.sort((x, y) => x[0] - y[0])); }
  yield; for (const [a, o] of by) { yield; const r = roads[a], p = r.pts, n = []; for (let i = 0; i < p.length; i += 2) { n.push(p[i], p[i + 1]); const l = o.get(i); if (l) for (const q of l) n.push(q[1], q[2]); } roads[a] = { ...r, pts: n }; }
}
export const weld = (...a) => drain(weldG(...a));
/** Metres every bridge node must rise above the line between its ends, so that what is mapped below can pass. */
function* headroom(net, around, X, Z, fl, line, g, ends) {
  const W = new Float32Array(X.length), C = 40, m = new Map(), key = (x, z) => Math.floor(x / C) * 65536 + Math.floor(z / C), segs = [];
  const put = (x0, z0, x1, z1, lev, a, b, room, name = '') => { const n = segs.length; segs.push([x0, z0, x1, z1, lev, a, b, room, name]); for (let x = Math.floor(Math.min(x0, x1) / C); x <= Math.floor(Math.max(x0, x1) / C); x++) for (let z = Math.floor(Math.min(z0, z1) / C); z <= Math.floor(Math.max(z0, z1) / C); z++) { const k = x * 65536 + z, c = m.get(k); if (c) c.push(n); else m.set(k, [n]); } };
  for (const r of net) if (r.lev >= 0) for (let i = 1; i < r.ids.length; i++) { const a = r.ids[i - 1], b = r.ids[i]; put(X[a], Z[a], X[b], Z[b], r.lev, a, b, 5, r.name); }
  yield; for (const t of around) for (const r of t.paths || []) if (r.kind === 'rail' && !r.tunnel && !r.bridge) for (let i = 0; i + 3 < r.pts.length; i += 2) put(r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3], 0, -1, -1, 6.4);
  const wet = (x, z) => { for (const t of around) if (x >= t.box[0] && x < t.box[2] && z >= t.box[1] && z < t.box[3]) for (const p of t.water) if (x >= p.box[0] && x <= p.box[2] && z >= p.box[1] && z <= p.box[3] && inPoly(p.rings, x, z)) return p; return null; };
  for (let lev = 1; lev <= 4; lev++) for (const r of net) if (r.lev === lev) { yield; for (let i = 0; i < r.ids.length; i++) {
    const a = r.ids[i], w = wet(X[a], Z[a]); if (w) W[a] = Math.max(W[a], Math.min(pondOf(w) + WATER_Y + 5.2 - line(a), Math.min(...ends(a)) * .03)); // over water a gentle arch that leaves the banks alone
    if (!i) continue; const b = r.ids[i - 1], ax = X[a], az = Z[a], bx = X[b] - ax, bz = Z[b] - az, la = Math.hypot(bx, bz); if (la < .5) continue; const seen = new Set();
    for (const [qx, qz] of [[ax, az], [X[b], Z[b]], [ax + bx / 2, az + bz / 2]]) for (const n of m.get(key(qx, qz)) || []) { if (seen.has(n)) continue; seen.add(n); const q = segs[n]; if (q[4] >= lev || q[5] >= 0 && (q[5] === a || q[5] === b || q[6] === a || q[6] === b)) continue;
      const dx = q[2] - q[0], dz = q[3] - q[1], lb = Math.hypot(dx, dz), det = bx * dz - bz * dx; if (Math.abs(det) < .3 * la * lb) continue; const t = ((q[0] - ax) * dz - (q[1] - az) * dx) / det, s = ((q[0] - ax) * bz - (q[1] - az) * bx) / det; if (t < 0 || t > 1 || s < 0 || s > 1) continue; const [a0, a1] = ends(a), [b0, b1] = ends(b), e0 = a0 + (b0 - a0) * t, e1 = a1 + (b1 - a1) * t, de = Math.min(e0, e1); /* at the crossing itself */ if (de < 16 && de < (e0 + e1) * .3 && lb < 40 && q[8] === r.name) continue; // a slip lane at the head of the bridge does not pass under it
      const x = q[0] + dx * s, z = q[1] + dz * s, under = q[4] && q[5] >= 0 ? (line(q[5]) + W[q[5]]) * (1 - s) + (line(q[6]) + W[q[6]]) * s : hooks.terrain ? surf(x, z) : 0; for (const e of [a, b]) W[e] = Math.max(W[e], under + q[7] - line(e)); }
  } }
  return W;
}
/**
 * Heights for every road near one tile. Depends only on data within MARGIN metres, so neighbouring tiles agree at the seam.
 * 1. a deck follows the line between the ground at its two ends; street junctions are pinned to the ground;
 * 2. it rises above that line only where a road, a railway or water below needs headroom, limited by a maximum gradient from the pins;
 * 3. approaches fall away from the bridges at the same gradient (rendered as embankments with retaining walls).
 */
export function* solveRoadsG(tile, around) {
  const R = [tile.box[0] - MARGIN, tile.box[1] - MARGIN, tile.box[2] + MARGIN, tile.box[3] + MARGIN], roads = [];
  const isLand = (x, z) => { for (const t of around) if (x >= t.box[0] && x < t.box[2] && z >= t.box[1] && z < t.box[3]) { let e = false; for (const p of t.earth) if (x >= p.box[0] && x <= p.box[2] && z >= p.box[1] && z <= p.box[3] && inPoly(p.rings, x, z)) { e = true; break; } if (e) for (const p of t.water) if (x >= p.box[0] && x <= p.box[2] && z >= p.box[1] && z <= p.box[3] && inPoly(p.rings, x, z)) return false; return e; } return false; };
  yield; for (const t of around) for (const r of t.roads) if (hit(r.box, R)) roads.push(r);
  yield* weldG(roads);
  const X = [], Z = [], grid = new Map(), adj = [], EPS = 0.75;
  const pass = []; const node = (x, z, lev = null) => { // merge vertices closer than EPS (tile cuts are quantised separately on each side). lev: level of a road that runs on through this vertex; two such on different levels cross, they do not meet
    const gx = Math.floor(x), gz = Math.floor(z);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const c = grid.get((gx + i) * 65536 + gz + j); if (c) for (const n of c) if (Math.abs(X[n] - x) < EPS && Math.abs(Z[n] - z) < EPS && (lev === null || pass[n] === null || pass[n] === lev)) { if (lev !== null) pass[n] = lev; return n; } }
    const n = X.length; X.push(x); Z.push(z); adj.push([]); pass[n] = lev; const k = gx * 65536 + gz, c = grid.get(k); if (c) c.push(n); else grid.set(k, [n]); return n;
  };
  const main = [], fl = [], street = [], net = [], sAdj = new Map(), sDeck = [], sLink = (a, b, l) => { const c = sAdj.get(a); if (c) c.push(b, l); else sAdj.set(a, [b, l]); };
  yield; for (const r of roads) { yield;
    const p = r.pts, ids = [], q = [];
    const lev = r.tunnel ? -1 : r.bridge;
    for (let i = 0; i < p.length; i += 2) {
      if (i) { const ax = p[i - 2], az = p[i - 1], l = Math.hypot(p[i] - ax, p[i + 1] - az), n = Math.ceil(l / SUB); for (let k = 1; k < n; k++) { const x = ax + (p[i] - ax) * k / n, z = az + (p[i + 1] - az) * k / n, id = X.length; X.push(x); Z.push(z); adj.push([]); ids.push(id); } }
      const id = node(p[i], p[i + 1], i && i < p.length - 2 ? lev : null); if (ids[ids.length - 1] !== id) ids.push(id);
    }
    if (ids.length < 2) continue;
    for (let i = 0; i < ids.length; i++) { const a = ids[i]; q.push(X[a], Z[a]); if (lev) fl[a] = Math.abs(lev) > Math.abs(fl[a] || 0) ? lev : fl[a]; if (i) { const b = ids[i - 1], l = Math.hypot(X[a] - X[b], Z[a] - Z[b]); adj[a].push(b, l); adj[b].push(a, l); if ((STREET.has(r.kind) || r.kind === 'motorway') && !r.link) { if (!lev) main[a] = main[b] = 1; sLink(a, b, l); sLink(b, a, l); if (lev) sDeck.push(a, b); } if (!lev && STREET.has(r.kind) && !r.link) { street[a] = (street[a] || 0) + 1; street[b] = (street[b] || 0) + 1; } } }
    net.push({ ...r, pts: q, ids, box: ringBox(q), lev, y: null });
  }
  const N = X.length, inf = 1e9, /* 64 bit: compared with the heap's keys, and a rounded copy would drop the node from the search */ U = new Float64Array(N).fill(inf), H = new Float64Array(N), near = new Float64Array(N).fill(inf), h = new Heap();
  // nodes that a bridge can influence
  yield; for (let i = 0; i < N; i++) if (fl[i]) { near[i] = 0; h.push(0, i); }
  const LIM = 330, reach = [];
  yield; while (h.size) { const [d, i] = h.pop(); if (d > near[i]) continue; reach.push(i); const a = adj[i]; for (let k = 0; k < a.length; k += 2) { const e = d + a[k + 1]; if (e < near[a[k]] && e < LIM) { near[a[k]] = e; h.push(e, a[k]); } } }
  const hard = i => !fl[i] && (street[i] || 0) >= 3;
  yield; for (const i of reach) if (hard(i)) { U[i] = 0; h.push(0, i); }
  yield; while (h.size) { const [d, i] = h.pop(); if (d > U[i]) continue; const a = adj[i]; for (let k = 0; k < a.length; k += 2) { const e = d + a[k + 1] * SLOPE; if (e < U[a[k]] && e < 24) { U[a[k]] = e; h.push(e, a[k]); } } }
  // over a valley a deck keeps the line between its two ends, a tunnel does the same under a hill
  const G = hooks.terrain ? new Float32Array(N) : null; if (G) for (let i = 0; i < N; i++) { G[i] = surf(X[i], Z[i]); if (!(i & 7)) yield; } const g = i => G ? G[i] : 0, L = new Map(), LB = 560, s1 = new Map(), s2 = new Map(); yield; {
    const q = new Heap(), lab = []; for (let i = 0; i < N; i++) if (fl[i]) { const a = adj[i]; for (let k = 0; k < a.length; k += 2) if (!fl[a[k]]) { lab.push([i, i]); q.push(0, lab.length - 1); break; } }
    while (q.size) { const [d, v] = q.pop(), [i, s] = lab[v]; if (d > LB) continue; const a1 = s1.get(i); if (!a1) s1.set(i, [d, s]); else if (a1[1] !== s && !s2.has(i)) s2.set(i, [d, s]); else continue; const a = adj[i]; for (let k = 0; k < a.length; k += 2) if (fl[a[k]] && !s2.has(a[k])) { lab.push([a[k], s]); q.push(d + a[k + 1], lab.length - 1); } }
    yield; for (const [i, [d1, a]] of s1) { const c = s2.get(i); L.set(i, c ? (g(a) * c[0] + g(c[1]) * d1) / (d1 + c[0]) : g(a) + (g(i) - g(a)) * d1 / LB); }
    if (G) for (let it = 0; it < 4; it++) for (const [i, v] of L) { if (s1.get(i)[1] === i) continue; /* the ends stay on the ground */ const a = adj[i]; let s = 0, w = 0; for (let k = 0; k < a.length; k += 2) { const e = 1 / (a[k + 1] + 1); s += (L.get(a[k]) ?? G[a[k]]) * e; w += e; } if (w) L.set(i, v * .5 + s / w * .5); }
  }
  const lineOf = i => L.get(i) ?? g(i), wants = yield* headroom(net, around, X, Z, fl, lineOf, g, i => [s1.get(i)?.[0] ?? LB, s2.get(i)?.[0] ?? LB]), long = i => fl[i] > 0 && (!s2.has(i) || s1.get(i)[0] + s2.get(i)[0] > 380);
  // streets first, along streets only: they rise towards a bridge that carries a street, and then stay as they are. A service way, a slip road or a station passage which comes down to a street has to fit it, not lift it
  const fixed = new Uint8Array(N); { const q = new Heap(), Hs = new Map(), up = (i, v) => { if (v > (Hs.get(i) || 0) + 1e-6) { Hs.set(i, v); q.push(-v, i); } }; for (const i of sDeck) if (fl[i] > 0) up(i, wants[i]); /* the full headroom, even if a junction close by has to rise with the ramp: a deck too low would close the road below */ while (q.size) { const [d, i] = q.pop(); if (-d < Hs.get(i) - 1e-6) continue; const a = sAdj.get(i); for (let k = 0; k < a.length; k += 2) if (!(fl[a[k]] < 0)) up(a[k], -d - a[k + 1] * (long(i) && long(a[k]) ? .012 : SLOPE)); }
    yield; U.fill(inf); for (const [i, v] of Hs) if (fl[i]) H[i] = v; for (const i of reach) if (main[i] && !fl[i]) { fixed[i] = 1; H[i] = U[i] = Hs.get(i) || 0; q.push(U[i], i); } while (q.size) { const [d, i] = q.pop(); if (d > U[i]) continue; const a = adj[i]; for (let k = 0; k < a.length; k += 2) { const e = d + a[k + 1] * SLOPE; if (e < U[a[k]] && e < 24) { U[a[k]] = e; q.push(e, a[k]); } } } }
  yield; for (const s of [1, -1]) { yield;
    for (const i of reach) if (fl[i] && Math.sign(fl[i]) === s) { const want = s > 0 ? wants[i] : 7; const v = Math.min(want, U[i]); if (v > Math.abs(H[i])) { H[i] = v; } h.push(-Math.abs(H[i]), i); }
    while (h.size) { const [d, i] = h.pop(); if (-d < Math.abs(H[i]) - 1e-6) continue; const a = adj[i]; for (let k = 0; k < a.length; k += 2) { if (fixed[a[k]] && s > 0) continue; const e = Math.min(U[a[k]], -d - a[k + 1] * (s > 0 && long(i) && long(a[k]) ? .012 : SLOPE)); /* a long viaduct stays up between its crossings */ if (e > Math.abs(H[a[k]]) + 1e-6) { H[a[k]] = e; h.push(-e, a[k]); } } }
    if (s < 0) break; for (let i = 0; i < N; i++) if (H[i] === 0) continue;
  }
  yield; for (const i of reach) if (fl[i] === -1) H[i] = -Math.abs(H[i]); // tunnels go down
  yield; for (let it = 0; it < 6; it++) for (const i of reach) { const a = fixed[i] ? sAdj.get(i) : adj[i]; if (a.length < 4 || hard(i)) continue; let s = 0, w = 0; for (let k = 0; k < a.length; k += 2) { const g = 1 / (a[k + 1] + 1); s += H[a[k]] * g; w += g; } H[i] = H[i] * .5 + s / w * .5; }
  for (const r of net) if (!r.lev) for (const i of r.ids) if (H[i] < 0) H[i] = 0; // the ground is not cut open for a street beside a tunnel mouth, so it stays on top, its end in the mouth too
  if (G) for (const [i, v] of L) H[i] += fl[i] > 0 ? Math.max(0, v - G[i]) : Math.min(0, v - G[i]);
  const T = [tile.box[0] - 60, tile.box[1] - 60, tile.box[2] + 60, tile.box[3] + 60], out = [];
  yield; for (const r of net) if (hit(r.box, T)) { r.y = Float32Array.from(r.ids, i => Math.abs(H[i]) < .02 ? 0 : H[i]); if (G) r.g = Float32Array.from(r.ids, i => G[i]); r.deg = r.ids.map(i => adj[i].length >> 1); out.push(r); }
  // junctions: ground-level nodes where three or more street arms meet
  const at = new Map(); for (const r of out) if (!r.lev && r.kind !== 'service' && r.kind !== 'track' && r.kind !== 'unknown') r.ids.forEach((n, i) => { let a = at.get(n); if (!a) at.set(n, a = []); if (i) a.push([r, i, -1]); if (i < r.ids.length - 1) a.push([r, i, 1]); });
  const joints = []; for (const [n, arms] of at) if (arms.length >= 3) joints.push({ x: X[n], z: Z[n], arms });
  return { roads: out, isLand, near: roadIndex(out), joints };
}
export const solveRoads = (...a) => drain(solveRoadsG(...a));

// ---------- per-cell physics ----------
/** Sidewalks: strips beside streets, cut where another carriageway crosses. Returns [x0,z0,y0,x1,z1,y1,halfWidth, ...] */
/** Width of the pavement along the kerb: side -1 left, 1 right of the line, none given: the wider one. 0 where a strip of grass lies between kerb and pavement (the mapped footway is drawn there) or no pavement fits. */
export const walkWidth = (r, d, side = 0) => { const w = kerbWalk(r, d); if (!w || !r.verge) return w; const one = i => r.verge[i] > .8 ? 0 : r.walk?.[i] == null ? w : r.walk[i] < .6 ? 0 : clamp(r.walk[i], .8, 6); return side ? one(side > 0 ? 1 : 0) : Math.max(one(0), one(1)); };
const kerbWalk = (r, d) => r.kind === 'service' || r.kind === 'track' || r.kind === 'unknown' || r.link || BIG.has(r.kind) && !r.bridge ? 0 : (d === D.DOWNTOWN || d === D.EDGE ? 3.2 : d === D.DECO || d === D.ARTS ? 3 : d === D.HOUSES || d === D.GROVE || d === D.ISLAND ? 1.7 : 2.3);
/** Parameter intervals of segment a-b that lie OUTSIDE all given roads (capsules inflated by pad). self excluded; only roads at a similar height count. */
export function outside(ax, az, bx, bz, y, list, self, pad, dy = 1.6) {
  let iv = [[0, 1]]; const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz); if (L < 1e-3) return [];
  const bb = [Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz)];
  for (const r of list) {
    if (r === self) continue; const w = r.w / 2 + pad; if (!hit(r.box, bb, w)) continue; const p = r.pts;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const cx = p[i], cz = p[i + 1], ex = p[i + 2], ez = p[i + 3];
      if (Math.min(cx, ex) > bb[2] + w || Math.max(cx, ex) < bb[0] - w || Math.min(cz, ez) > bb[3] + w || Math.max(cz, ez) < bb[1] - w) continue;
      if (Math.abs((r.y ? (r.y[i / 2] + r.y[i / 2 + 1]) / 2 : 0) - y) > dy) continue;
      const g = capsuleSpan(ax, az, dx, dz, L, cx, cz, ex, ez, w); if (!g) continue;
      const n = []; for (const [s, t] of iv) { if (g[1] <= s || g[0] >= t) n.push([s, t]); else { if (g[0] > s) n.push([s, g[0]]); if (g[1] < t) n.push([g[1], t]); } } iv = n; if (!iv.length) return iv;
    }
  }
  return iv.filter(s => (s[1] - s[0]) * L > .15);
}
function capsuleSpan(ax, az, dx, dz, L, cx, cz, ex, ez, w) { // where a+t*d is within w of segment c-e
  let lo = 2, hi = -1; const fx = ex - cx, fz = ez - cz, l = Math.hypot(fx, fz);
  if (l > 1e-6) { // slab part
    const ux = fx / l, uz = fz / l, px = ax - cx, pz = az - cz; let t0 = 0, t1 = 1;
    for (const [o, d, a, b] of [[px * ux + pz * uz, dx * ux + dz * uz, 0, l], [px * -uz + pz * ux, dx * -uz + dz * ux, -w, w]]) {
      if (Math.abs(d) < 1e-9) { if (o < a || o > b) { t0 = 2; } continue; } let s = (a - o) / d, t = (b - o) / d; if (s > t) [s, t] = [t, s]; if (s > t0) t0 = s; if (t < t1) t1 = t;
    }
    if (t0 < t1) { lo = t0; hi = t1; }
  }
  for (const [qx, qz] of [[cx, cz], [ex, ez]]) { const mx = ax - qx, mz = az - qz, b = (mx * dx + mz * dz) / (L * L), c = (mx * mx + mz * mz - w * w) / (L * L), q = b * b - c; if (q <= 0) continue; const s = Math.sqrt(q), t0 = Math.max(0, -b - s), t1 = Math.min(1, -b + s); if (t0 < t1) { lo = Math.min(lo, t0); hi = Math.max(hi, t1); } }
  return hi > lo ? [lo, hi] : null;
}
/** offset polyline with mitred joints; d>0 = right-hand side in (x east, z south) looking along the line */
export function offsetLine(p, d) {
  const n = p.length / 2, o = new Array(p.length);
  for (let i = 0; i < n; i++) {
    let nx = 0, nz = 0, k = 0, ax, az;
    if (i > 0) { const x = p[2 * i] - p[2 * i - 2], z = p[2 * i + 1] - p[2 * i - 1], l = Math.hypot(x, z) || 1; ax = -z / l; az = x / l; nx += ax; nz += az; k++; }
    if (i < n - 1) { const x = p[2 * i + 2] - p[2 * i], z = p[2 * i + 3] - p[2 * i + 1], l = Math.hypot(x, z) || 1; nx += -z / l; nz += x / l; k++; }
    const m = nx * nx + nz * nz, s = k === 2 ? Math.min(2 / Math.max(m, .2), 2.2) : 1;
    o[2 * i] = p[2 * i] + nx * s * d; o[2 * i + 1] = p[2 * i + 1] + nz * s * d;
  }
  return o;
}
/** Spatial index of roads: near(x,z) lists every road that can touch the 64 m square around the point. */
export function roadIndex(roads) {
  const G = 64, m = new Map(), none = [];
  for (const r of roads) { const w = r.w / 2 + 24, seen = new Set(), p = r.pts; for (let i = 0; i + 3 < p.length; i += 2) for (let a = Math.floor((Math.min(p[i], p[i + 2]) - w) / G); a <= Math.floor((Math.max(p[i], p[i + 2]) + w) / G); a++) for (let b = Math.floor((Math.min(p[i + 1], p[i + 3]) - w) / G); b <= Math.floor((Math.max(p[i + 1], p[i + 3]) + w) / G); b++) { const k = a * 65536 + b; if (seen.has(k)) continue; seen.add(k); const c = m.get(k); if (c) c.push(r); else m.set(k, [r]); } }
  return (x, z) => m.get(Math.floor(x / G) * 65536 + Math.floor(z / G)) || none;
}
function* buildWalksG(solved) {
  const W = [], patch = [];
  // whatever made it, a slab is laid only where its whole width is clear of every street, its own round a bend included
  const lay = q => { const dx = q[3] - q[0], dz = q[4] - q[1], l = Math.hypot(dx, dz) || 1, n = Math.max(1, Math.round(l / 1.5)), nx = -dz / l * q[6] * .82, nz = dx / l * q[6] * .82, near = solved.near((q[0] + q[3]) / 2, (q[1] + q[4]) / 2), R = near.filter(o => !o.lev), at = (t, k) => q[k] + (q[k + 3] - q[k]) * t; let from = -1;
    for (let i = 0; i <= n; i++) { let ok = i < n; for (let e = 0; ok && e < 3; e++) for (let o = -1; ok && o < 2; o++) { const t = (i + [.15, .5, .85][e]) / n, x = at(t, 0) + nx * o, z = at(t, 1) + nz * o; ok = !R.some(r => { for (let k = 0; k + 3 < r.pts.length; k += 2) if (segDist(x, z, r.pts[k], r.pts[k + 1], r.pts[k + 2], r.pts[k + 3]) < r.w / 2 - .12) return true; return false; }); }
      if (ok && from < 0) from = i; if (!ok && from >= 0) { const a = from / n, b = i / n; W.push(at(a, 0), at(a, 1), at(a, 2), at(b, 0), at(b, 1), at(b, 2), q[6], q[7]); from = -1; } } };
  yield; for (const r of solved.roads) { yield;
    if (r.lev) continue; const m = r.pts.length >> 2 << 1, d = district(r.pts[m], r.pts[m + 1]), any = walkWidth(r, d); if (!any) continue;
    for (const s of [-1, 1]) { const ww = walkWidth(r, d, s); if (!ww) continue;
      const a = offsetLine(r.pts, s * (r.w / 2 + ww / 2));
      // A pavement has the room there is between its street and the next one, never more. Between two carriageways it is the median, as wide as the gap; a scrap of one inside a junction is street
      let run = [], len = 0, end = -1; const flush = () => { const scrap = len < 12 && run.some(q => q[8]); for (const q of run) { if (scrap && q[8]) patch.push(q[0], q[1], q[3], q[4], q[6] + .3); else lay(q); } run = []; len = 0; };
      for (let i = 0; i + 3 < a.length; i += 2) {
        const y = (r.y[i / 2] + r.y[i / 2 + 1]) / 2; if (y > .35) continue; // embankments carry a parapet instead
        const near = solved.near((a[i] + a[i + 2]) / 2, (a[i + 1] + a[i + 3]) / 2), dx = a[i + 2] - a[i], dz = a[i + 3] - a[i + 1], l = Math.hypot(dx, dz) || 1, nx = -dz / l * s, nz = dx / l * s; // n: away from the street
        for (const [t0, t1] of outside(a[i], a[i + 1], a[i + 2], a[i + 3], y, near, null, .05)) {
          let gap = 1e9, main = false; for (const t of [t0 + (t1 - t0) * .1, (t0 + t1) / 2, t1 - (t1 - t0) * .1]) { const x = a[i] + dx * t, z = a[i + 1] + dz * t; for (let f = .1; f < ww / 2 + .01 && f + ww / 2 < gap; f += .2) { const o = near.find(q => { if (q === r || q.lev) return false; for (let k = 0; k + 3 < q.pts.length; k += 2) if (segDist(x + nx * f, z + nz * f, q.pts[k], q.pts[k + 1], q.pts[k + 2], q.pts[k + 3]) < q.w / 2) return true; return false; }); if (o) { gap = f + ww / 2; main = !!walkWidth(o, d) || BIG.has(o.kind); break; } } }
          const tight = gap < ww, w = tight ? gap : ww, o = tight ? (gap - ww) / 2 : 0; if (end < 0 || t0 > .001 || end !== i) flush(); run.push([a[i] + dx * t0 + nx * o, a[i + 1] + dz * t0 + nz * o, r.y[i / 2] + KERB, a[i] + dx * t1 + nx * o, a[i + 1] + dz * t1 + nz * o, r.y[i / 2 + 1] + KERB, w / 2, s, tight && main]); len += (t1 - t0) * l; end = t1 > .999 ? i + 2 : -1;
        }
      } flush();
    }
  }
  solved.patch = patch;
  return W;
}
export const buildWalks = (...a) => drain(buildWalksG(...a));
const SEG = 9; // x0,y0,z0,x1,y1,z1,half width, level, type(0 road, 1 bridge, 2 sidewalk, 3 pier)
const BN = 16;
/** Physics for one cell as flat transferable arrays. */
export function* buildCellPhysG(cx, cy, T) {
  const box = tileBox(CZ, cx, cy), segs = [], B = { v: [], off: [0], h: [], mh: [], kind: [] };
  const M = 14, big = [box[0] - M, box[1] - M, box[2] + M, box[3] + M];
  yield; for (const r of T.solved.roads) if (hit(r.box, big)) for (let i = 0; i + 3 < r.pts.length; i += 2) { const p = r.pts, k = i / 2, w = r.w / 2; if (Math.min(p[i], p[i + 2]) < box[2] + w && Math.max(p[i], p[i + 2]) > box[0] - w && Math.min(p[i + 1], p[i + 3]) < box[3] + w && Math.max(p[i + 1], p[i + 3]) > box[1] - w) { const u = r.lev && r.g ? 1 : 0; segs.push(p[i], r.y[k] + (u && r.g[k]), p[i + 1], p[i + 2], r.y[k + 1] + (u && r.g[k + 1]), p[i + 3], w, r.lev, r.lev ? 1 : 0); } }
  const W = T.walks; for (let i = 0; i < W.length; i += 8) if (Math.min(W[i], W[i + 3]) < big[2] && Math.max(W[i], W[i + 3]) > big[0] && Math.min(W[i + 1], W[i + 4]) < big[3] && Math.max(W[i + 1], W[i + 4]) > big[1]) segs.push(W[i], W[i + 2], W[i + 1], W[i + 3], W[i + 5], W[i + 4], W[i + 6], 0, 2);
  const addPoly = (r, h, mh, kind) => { for (const v of r) B.v.push(v); B.off.push(B.v.length); B.h.push(h); B.mh.push(mh); B.kind.push(kind); };
  yield; for (const t of T.around) for (const b of t.buildings) if (hit(b.box, box, 0)) { const f = footOf(b), low = m => (m || 0) + f - (m ? 0 : b.sunk || 0); const cs = b.hull || b.shape?.colliders; if (cs) for (const c of cs) addPoly(c.ring, c.h + f, low(c.mh), 0); else addPoly(b.rings[0], b.h + f, low(b.mh), 0); }
  // parapets on elevated roads, as thin quads (same intervals as the mesh)
  yield; for (const q of T.parapets) if (hit([Math.min(q[0], q[3]), Math.min(q[2], q[5]), Math.max(q[0], q[3]), Math.max(q[2], q[5])], box, 1)) { const dx = q[3] - q[0], dz = q[5] - q[2], l = Math.hypot(dx, dz) || 1, nx = -dz / l * .15, nz = dx / l * .15, ga = deckLift(T, q[0], q[1], q[2]), gb = deckLift(T, q[3], q[4], q[5]), lo = Math.min(q[1] + ga, q[4] + gb), hi = Math.max(q[1] + ga, q[4] + gb); addPoly([q[0] - nx, q[2] - nz, q[3] - nx, q[5] - nz, q[3] + nx, q[5] + nz, q[0] + nx, q[2] + nz], hi + 1, lo - .6, 1); }
  for (const q of T.fences || []) if (hit([Math.min(q[0], q[2]), Math.min(q[1], q[3]), Math.max(q[0], q[2]), Math.max(q[1], q[3])], box, 1)) { const dx = q[2] - q[0], dz = q[3] - q[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l * .12, nz = dx / l * .12, ya = surf(q[0], q[1]), yb = surf(q[2], q[3]); addPoly([q[0] - nx, q[1] - nz, q[2] - nx, q[3] - nz, q[2] + nx, q[3] + nz, q[0] + nx, q[1] + nz], Math.max(ya, yb) + q[4], Math.min(ya, yb) - .3, 1); }
  const land = [], wat = [], wl = [], piers = [], put = (dst, rings) => { const c = clipPoly(rings, [box[0] - 1, box[1] - 1, box[2] + 1, box[3] + 1]); if (c) dst.push(c.map(r => Float32Array.from(r))); };
  yield; for (const t of T.around) { yield; if (!hit(t.box, box, 2)) continue; for (const p of t.earth) if (hit(p.box, box)) put(land, p.rings); for (const p of t.water) if (p.kind !== 'ocean' && hit(p.box, box)) { const n = wat.length; put(wat, p.rings); if (wat.length > n) wl.push(pondOf(p)); } for (const p of t.landuse) if (p.kind === 'pier' && hit(p.box, box)) put(piers, p.rings); }
  const hf = yield* beachFieldG(box, T);
  const nw = wat.length; for (const t of T.around) if (hit(t.box, box, 2)) for (const p of t.water) if (p.kind === 'ocean' && hit(p.box, box)) put(wat, p.rings); // the bay itself is drawn by the sea surface
  const phys = { cx, cy, box, nw, segs: Float32Array.from(segs), bv: Float32Array.from(B.v), bo: Uint32Array.from(B.off), bh: Float32Array.from(B.h), bmh: Float32Array.from(B.mh), bk: Uint8Array.from(B.kind), land, wat, wl, piers, hf, rel: hooks.terrain ? reliefOf(cx, cy).g?.slice() || null : null };
  return index(phys);
}
export const buildCellPhys = (...a) => drain(buildCellPhysG(...a));
function index(p) { // bins as CSR
  const { box } = p, sx = BN / (box[2] - box[0]), sz = BN / (box[3] - box[1]), c = v => clamp(Math.floor(v), 0, BN - 1);
  const bin = (n, get) => { const L = Array.from({ length: BN * BN }, () => []); for (let i = 0; i < n; i++) { const b = get(i); if (b[0] > box[2] || b[2] < box[0] || b[1] > box[3] || b[3] < box[1]) continue; for (let a = c((b[0] - box[0]) * sx); a <= c((b[2] - box[0]) * sx); a++) for (let d = c((b[1] - box[1]) * sz); d <= c((b[3] - box[1]) * sz); d++) L[d * BN + a].push(i); } const o = new Uint32Array(BN * BN + 1); let t = 0; for (let i = 0; i < L.length; i++) { o[i] = t; t += L[i].length; } o[BN * BN] = t; const l = new Uint16Array(t); t = 0; for (const a of L) for (const i of a) l[t++] = i; return [o, l]; };
  const s = p.segs; [p.so, p.sl] = bin(s.length / SEG, i => { i *= SEG; const w = s[i + 6]; return [Math.min(s[i], s[i + 3]) - w, Math.min(s[i + 2], s[i + 5]) - w, Math.max(s[i], s[i + 3]) + w, Math.max(s[i + 2], s[i + 5]) + w]; });
  [p.po, p.pl] = bin(p.bh.length, i => ringBox(p.bv.subarray(p.bo[i], p.bo[i + 1])));
  return p;
}
/** Distance to the nearest of many segments [ax, az, bx, bz, ...], for many points close together: only what can be nearest within a 32 m block is looked at. Exact. */
export function nearestSeg(L) {
  const S = 32, r = S * Math.SQRT1_2 + .01, d = new Float64Array(L.length >> 2); let bx = NaN, bz = NaN, C = [];
  return (x, z) => {
    const u = Math.floor(x / S), v = Math.floor(z / S); if (u !== bx || v !== bz) { bx = u; bz = v; const cx = (u + .5) * S, cz = (v + .5) * S; let m = 1e9; for (let i = 0; i < L.length; i += 4) { const e = d[i >> 2] = segDist(cx, cz, L[i], L[i + 1], L[i + 2], L[i + 3]); if (e < m) m = e; } C = []; for (let i = 0; i < L.length; i += 4) if (d[i >> 2] <= m + 2 * r) C.push(L[i], L[i + 1], L[i + 2], L[i + 3]); }
    let m = 1e9; for (let i = 0; i < C.length; i += 4) { const e = segDist(x, z, C[i], C[i + 1], C[i + 2], C[i + 3]); if (e < m) m = e; } return m;
  };
}
/** Beach and near-shore sea bed: a height grid shared by mesh and physics. null where the land is flat. */
export function* beachFieldG(box, T) {
  const reach = [box[0] - 170, box[1] - 170, box[2] + 170, box[3] + 170], bs = [], sh = [];
  yield; for (const t of T.around) for (const p of t.landuse) if ((p.kind === 'beach' || p.kind === 'sand') && hit(p.box, reach)) bs.push(p);
  if (!bs.length) return null;
  // ocean shoreline: earth boundary, minus the artificial edges where polygons were cut at the tile border
  yield; for (const t of T.around) if (hit(t.box, reach)) for (const p of t.earth) for (const r of p.rings) for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, ax = r[i], az = r[i + 1], bx = r[j], bz = r[j + 1]; if (Math.max(ax, bx) < reach[0] || Math.min(ax, bx) > reach[2] || Math.max(az, bz) < reach[1] || Math.min(az, bz) > reach[3]) continue; const e = 1.0; const edge = (v0, v1, lim, s) => s > 0 ? v0 > lim - e && v1 > lim - e : v0 < lim + e && v1 < lim + e; if (edge(ax, bx, t.box[0], -1) || edge(ax, bx, t.box[2], 1) || edge(az, bz, t.box[1], -1) || edge(az, bz, t.box[3], 1)) continue; sh.push(ax, az, bx, bz); }
  if (!sh.length) return null;
  const n = HF_N + 1, H = new Float32Array(n * n), be = []; let any = false;
  yield; for (const p of bs) for (const r of p.rings) for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; be.push(r[i], r[i + 1], r[j], r[j + 1]); }
  const toShore = nearestSeg(sh), toEdge = nearestSeg(be);
  yield; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { if (!(i & 15)) yield;
    const x = box[0] + (box[2] - box[0]) * i / HF_N, z = box[1] + (box[3] - box[1]) * j / HF_N;
    let land = false; for (const t of T.around) { if (land) break; if (x < t.box[0] || x >= t.box[2] || z < t.box[1] || z >= t.box[3]) continue; for (const p of t.earth) if (inPoly(p.rings, x, z)) { land = true; break; } }
    const ds = toShore(x, z), inB = bs.some(p => inPoly(p.rings, x, z)), db = toEdge(x, z);
    let h; if (land) { const slope = Math.min(.5, WATER_Y - .15 + ds * .062 - Math.max(0, ds - 34) * .012), b = inB ? smooth(0, 9, Math.max(0, Math.min(db, 40)) + 0) : 0; h = inB ? (ds < 30 ? slope * Math.max(b, smooth(40, 14, ds)) : slope * b) : 0; if (inB) any = true; }
    else h = WATER_Y - .15 - Math.min(4.5, ds * .055);
    H[j * n + i] = h;
  }
  return any || true ? H : null;
}
export const beachField = (...a) => drain(beachFieldG(...a));

/** Answers ground/collider/water questions from loaded cells. Pure lookups, no allocation except query results. */
export class PhysIndex {
  constructor() {
    this.cells = new Map(); this.last = null; this.stamp = 0;
    this.colliders = { query: (x, z, r) => this.query(x, z, r) };
    this.water = { isWater: (x, z, y) => this.isWater(x, z, y), level: WATER_Y };
    this.ground = { height: (x, z, level, y) => this.height(x, z, level, y), ready: (x, z) => !!this.cell(x, z), surface: (x, z, y) => this.surface(x, z, y) };
  }
  add(p) { p.polys = null; this.cells.set(p.cx * 1048576 + p.cy, p); this.last = null; }
  remove(cx, cy) { this.cells.delete(cx * 1048576 + cy); this.last = null; }
  cell(x, z) {
    const l = this.last; if (l && x >= l.box[0] && x < l.box[2] && z >= l.box[1] && z < l.box[3]) return l;
    const [a, b] = cellAt(x, z), p = this.cells.get(a * 1048576 + b); if (p) this.last = p; return p;
  }
  land(p, x, z) { // height of terrain, or null over water
    if (p.hf) { const b = p.box, n = HF_N + 1, u = clamp((x - b[0]) / (b[2] - b[0]) * HF_N, 0, HF_N - 1e-6), v = clamp((z - b[1]) / (b[3] - b[1]) * HF_N, 0, HF_N - 1e-6), i = u | 0, j = v | 0, f = u - i, g = v - j, H = p.hf, k = j * n + i, a = H[k], c = H[k + 1], d = H[k + n], e = H[k + n + 1]; return f + g < 1 ? a + (c - a) * f + (d - a) * g : e + (d - e) * (1 - f) + (c - e) * (1 - g); }
    return null;
  }
  /** Bare ground of a loaded cell. */
  rel(p, x, z) { return p.rel ? gridAt(p.rel, p.box, x, z) : 0; }
  /** Ground level of the pond at a point (0: the sea), or null when there is none. */
  pond(p, x, z) { for (let i = 0; i < p.wat.length; i++) if (inPoly(p.wat[i], x, z)) return p.wl?.[i] || 0; return null; }
  isWater(x, z, y) {
    const p = this.cell(x, z); if (!p) return false; if (y !== undefined && y > WATER_Y + .9) { if (!p.rel) return false; const w = this.pond(p, x, z); if (!w || y > w + WATER_Y + .9) return false; }
    for (const r of p.piers) if (inPoly(r, x, z)) return false;
    if (p.hf) return this.land(p, x, z) < WATER_Y - .45;
    let e = false; for (const r of p.land) if (inPoly(r, x, z)) { e = true; break; } if (!e) return true;
    for (const r of p.wat) if (inPoly(r, x, z)) return true; return false;
  }
  /** Height of the surface on a road level (0 = ground). With y given, the highest surface not more than 1.3 m (a deck: 0.5 m) above y wins (use this for free movement). */
  height(x, z, level = 0, y) {
    const p = this.cell(x, z); if (!p) return 0;
    const R = this.rel(p, x, z); let base = this.land(p, x, z); if (base === null) base = this.isWater(x, z) ? WATER_Y - 2.5 + (p.rel ? this.pond(p, x, z) || 0 : 0) : R; else base += R;
    const b = p.box, k = Math.min(BN - 1, (z - b[1]) / (b[3] - b[1]) * BN | 0) * BN + Math.min(BN - 1, (x - b[0]) / (b[2] - b[0]) * BN | 0), s = p.segs;
    let g = base, gd = 1e9, br = null, bd = 1e9, bl = -99, best = base, any = null;
    for (let q = p.so[k]; q < p.so[k + 1]; q++) {
      const i = p.sl[q] * SEG, ax = s[i], az = s[i + 2], dx = s[i + 3] - ax, dz = s[i + 5] - az, l2 = dx * dx + dz * dz, w = s[i + 6], ty = s[i + 8];
      let t = l2 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0; if (ty === 2) { if (t < 0 || t > 1) continue; } else t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = x - ax - dx * t, ez = z - az - dz * t, d = Math.sqrt(ex * ex + ez * ez); if (d > w) continue;
      const h = s[i + 1] + (s[i + 4] - s[i + 1]) * t + (ty === 1 ? 0 : R);
      if (y !== undefined) { if (h <= y + (ty === 1 ? .5 : 1.3) && h > best) best = h; /* below a low deck the car stays below */ if (h < R && y < h + 1.3 && y < R - 1) best = h; continue; }
      if (ty === 1) { const v = s[i + 7]; any = any === null ? h : Math.max(any, h); if (v === level ? bl !== level || d < bd : bl !== level && v < level && v > bl) { br = h; bl = v; bd = d; } }
      else if (ty === 2) { if (h > g) g = h; } else if (d < gd) { gd = d; if (h > g || g === base) g = Math.max(h, base < WATER_Y ? h : base); }
    }
    if (p.piers.length && best < .6 + R) for (const r of p.piers) if (inPoly(r, x, z)) { if (y !== undefined) best = Math.max(best, .25 + R); g = Math.max(g, .25 + R); }
    if (y !== undefined) return best;
    if (level !== 0 && br !== null) return br;
    if (g < WATER_Y && any !== null) return any; // asked for the ground, but only a bridge spans the water here
    return g;
  }
  /** What is underfoot, for sound and grip: 'road'|'walk'|'bridge'|'sand'|'water'|'pier'|'land' */
  surface(x, z, y = 0) {
    const p = this.cell(x, z); if (!p) return 'land'; const b = p.box, k = Math.min(BN - 1, (z - b[1]) / (b[3] - b[1]) * BN | 0) * BN + Math.min(BN - 1, (x - b[0]) / (b[2] - b[0]) * BN | 0), s = p.segs; let r = null; const R = this.rel(p, x, z);
    for (let q = p.so[k]; q < p.so[k + 1]; q++) { const i = p.sl[q] * SEG; if (segDist(x, z, s[i], s[i + 2], s[i + 3], s[i + 5]) <= s[i + 6] && Math.abs((s[i + 1] + s[i + 4]) / 2 + (s[i + 8] === 1 ? 0 : R) - y) < 2) { if (s[i + 8] === 2) return 'walk'; r = s[i + 8] === 1 ? 'bridge' : 'road'; } }
    if (r) return r; for (const q of p.piers) if (inPoly(q, x, z)) return 'pier'; if (this.isWater(x, z)) return 'water'; return p.hf && this.land(p, x, z) !== 0 ? 'sand' : 'land';
  }
  /** Buildings and bridge parapets near a point: [{poly:Float32Array, h, mh, kind:'building'|'parapet'}], h and mh are absolute heights. */
  query(x, z, r = 0) {
    const out = [], st = ++this.stamp, c0 = cellAt(x - r, z - r), c1 = cellAt(x + r, z + r);
    for (let cx = c0[0]; cx <= c1[0]; cx++) for (let cy = c0[1]; cy <= c1[1]; cy++) {
      const p = this.cells.get(cx * 1048576 + cy); if (!p) continue;
      if (!p.polys) { p.polys = Array.from(p.bh, (h, i) => { const poly = p.bv.subarray(p.bo[i], p.bo[i + 1]); return { poly, h, mh: p.bmh[i], kind: p.bk[i] ? 'parapet' : 'building', box: ringBox(poly), s: 0 }; }); }
      const b = p.box, f = (v, a, e) => clamp((v - a) / (e - a) * BN | 0, 0, BN - 1);
      for (let j = f(z - r, b[1], b[3]); j <= f(z + r, b[1], b[3]); j++) for (let i = f(x - r, b[0], b[2]); i <= f(x + r, b[0], b[2]); i++) for (let q = p.po[j * BN + i]; q < p.po[j * BN + i + 1]; q++) {
        const o = p.polys[p.pl[q]]; if (o.s === st) continue; o.s = st; const e = o.box; if (e[0] > x + r || e[2] < x - r || e[1] > z + r || e[3] < z - r) continue;
        let dup = false; if (e[0] < b[0] || e[1] < b[1]) for (const w of out) if (w.poly.length === o.poly.length && w.poly[0] === o.poly[0] && w.poly[1] === o.poly[1]) { dup = true; break; } // building listed by two cells
        if (!dup) out.push(o);
      }
    }
    return out;
  }
}

const MAIN = new Set(['trunk', 'primary', 'secondary', 'tertiary']);
/** Where the tiles hold no traffic lights: junctions of two differently named main streets. */
export function guessSignals(solved) { const out = []; for (const J of solved.joints) { const n = new Set(); let dx = 0, dz = 0; for (const [r, k, d] of J.arms) if (MAIN.has(r.kind) && !r.link) { n.add(r.name || r.kind); const x = r.pts[2 * (k + d)] - J.x, z = r.pts[2 * (k + d) + 1] - J.z, l = Math.hypot(x, z) || 1; dx = Math.max(dx, Math.abs(x / l)); dz = Math.max(dz, Math.abs(z / l)); } if (n.size > 1 && dx > .4 && dz > .4) out.push({ x: J.x, z: J.z }); } return out; }
/** Loads tiles and derives cells. `read(path)` returns an ArrayBuffer (core/load.js loadBin by default). */
export class WorldData {
  constructor({ read, keep = 24, solved = 6, run, tile } = {}) { this.solved = solved; this.src = tile; this.run = run || drain; this.read = read; this.raw = new Map(); this.done = new Map(); this.keep = keep; this.phys = new PhysIndex(); this.loading = new Map(); }
  get colliders() { return this.phys.colliders; } get water() { return this.phys.water; } get ground() { return this.phys.ground; }
  async init() { if (this.src) return this; if (!this.read) { const m = await import('../../../core/load.js'); this.read = m.loadBin; } if (!this.index) { const m = await import('../../../core/load.js'); try { this.index = new Set((await m.loadJSON('tiles/index.json')).tiles); } catch { this.index = null; } } return this; }
  async rawTile(tx, ty) {
    const k = tx + '/' + ty; let p = this.raw.get(k); if (p) { this.raw.delete(k); this.raw.set(k, p); return p; }
    p = this.src ? this.src(tx, ty) : (async () => { let buf = null; const path = `tiles/${TZ}/${k}`; if (!this.index || this.index.has(`${TZ}/${k}`)) try { buf = await this.read(path + '.bin'); } catch { /* outside the data area: open sea */ } return parseTile(buf, tx, ty); })();
    p.catch?.(() => this.raw.delete(k)); this.raw.set(k, p); if (this.raw.size > this.keep) this.raw.delete(this.raw.keys().next().value); return p;
  }
  /** Tile with its neighbours, elevation solved. */
  async tile(tx, ty) {
    const k = tx + '/' + ty; let p = this.done.get(k); if (p) { this.done.delete(k); this.done.set(k, p); return p; }
    p = (async () => {
      const js = []; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) js.push(this.rawTile(tx + i, ty + j)); const around = await Promise.all(js), T = { tx, ty, box: around[4].box, tile: around[4], around }; if (hooks.terrain) { const a = around[0].box, b = around[8].box; await hooks.terrain.load([a[0], a[1], b[2], b[3]]); }
      T.solved = await this.run(solveRoadsG(around[4], around)); T.walks = await this.run(buildWalksG(T.solved)); if (T.tile.live) T.signals = guessSignals(T.solved); T.parapets = await this.run(buildParapetsG(T.solved)); T.fences = await this.run(findFences(T, { hash1, segDist, offsetLine, walkWidth, district, D, look })); return T;
    })();
    p.catch(() => this.done.delete(k)); this.done.set(k, p); if (this.done.size > this.solved) this.done.delete(this.done.keys().next().value); return p;
  }
  async cell(cx, cy) { const T = await this.tile(cx >> 3, cy >> 3); return buildCellPhys(cx, cy, T); }
  /** Make physics available within r metres of a point. */
  async ensure(x, z, r = 300) {
    await this.init(); const a = cellAt(x - r, z - r), b = cellAt(x + r, z + r), jobs = [];
    for (let i = a[0]; i <= b[0]; i++) for (let j = a[1]; j <= b[1]; j++) if (!this.phys.cells.has(i * 1048576 + j)) jobs.push([i, j]);
    jobs.sort((p, q) => (p[0] >> 3) - (q[0] >> 3) || (p[1] >> 3) - (q[1] >> 3));
    for (const [i, j] of jobs) this.phys.add(await this.cell(i, j)); return jobs.length;
  }
}
/** Convenience for headless users: `const w = await loadWorldData({x,z,r})` -> {colliders, water, ground, ensure}. */
export async function loadWorldData({ x = 0, z = 0, r = 800, read } = {}) { const w = new WorldData({ read }); await w.init(); await w.ensure(x, z, r); return w; }

/** Edges of elevated roads that need a parapet: [x0,y0,z0,x1,y1,z1,onBridge]. */
/** Paved shoulders of a motorway, metres: on the outside, beside the median */
export const SHOULDER = [3, 1.4];
/** Concrete barriers of a motorway at street level: between its two carriageways where the gap is narrow, and on the outside where another street runs close by. Ramps keep their opening */
function* motorwayWallsG(solved, out) {
  const big = r => r.kind === 'motorway' && r.oneway && !r.link, from = (x, z, r, list) => { let b = 1e9, o = null, side = 0; for (const q of list) { if (q === r || q.lev || q.link || q.kind === 'service' || q.kind === 'track') continue; for (let k = 0; k + 3 < q.pts.length; k += 2) { const d = segDist(x, z, q.pts[k], q.pts[k + 1], q.pts[k + 2], q.pts[k + 3]) - q.w / 2; if (d < b) { b = d; o = q; side = k; } } } return [b, o, side]; };
  yield; for (const r of solved.roads) { yield; if (!big(r) || r.lev) continue;
    for (const s of [-1, 1]) { const inner = s * r.oneway < 0, sh = SHOULDER[+inner], P = offsetLine(r.pts, s * (r.w / 2 + sh / 2 - .1)); for (let i = 0; i + 3 < P.length; i += 2) if (Math.abs(r.y[i / 2]) < .35 && Math.abs(r.y[i / 2 + 1]) < .35) solved.patch?.push(P[i], P[i + 1], P[i + 2], P[i + 3], sh / 2 + .1); const e = offsetLine(r.pts, s * (r.w / 2 + sh + .3)); // what lies left of the traffic is the other carriageway
      for (let i = 0; i + 3 < e.length; i += 2) { if (Math.abs(r.y[i / 2]) > .35 || Math.abs(r.y[i / 2 + 1]) > .35) continue; const dx = e[i + 2] - e[i], dz = e[i + 3] - e[i + 1], l = Math.hypot(dx, dz), n = Math.max(1, Math.round(l / 12)); if (l < .5) continue; const nx = -dz / l * s, nz = dx / l * s;
        for (let k = 0; k < n; k++) { const ax = e[i] + dx * k / n, az = e[i + 1] + dz * k / n, bx = e[i] + dx * (k + 1) / n, bz = e[i + 1] + dz * (k + 1) / n, mx = (ax + bx) / 2, mz = (az + bz) / 2, near = solved.near(mx, mz), [gap, o, q] = from(mx, mz, r, near); if (!o || gap > (inner ? 24 : 16)) continue;
          const back = o.kind === 'motorway' && o.oneway && ((o.pts[q + 2] - o.pts[q]) * dx + (o.pts[q + 3] - o.pts[q + 1]) * dz) * o.oneway * r.oneway < 0; if (inner !== back || back && gap < 4 && o.id < r.id) continue; /* a narrow gap holds one barrier, not two */ const m = back && gap < 4 ? Math.max(-sh, gap / 2 - .25) : 0;
          for (const [t0, t1] of outside(ax + nx * m, az + nz * m, bx + nx * m, bz + nz * m, 0, near, r, back && gap < 4 ? -.2 : .5)) out.push([ax + nx * m + (bx - ax) * t0, 0, az + nz * m + (bz - az) * t0, ax + nx * m + (bx - ax) * t1, 0, az + nz * m + (bz - az) * t1, 0]); } } } }
}
export function* buildParapetsG(solved) {
  const out = [];
  yield; for (const r of solved.roads) { yield;
    if (!r.y.some(v => v > .35)) continue;
    for (const s of [-1, 1]) {
      const a = offsetLine(r.pts, s * (r.w / 2 + .12));
      for (let i = 0; i + 3 < a.length; i += 2) {
        const y0 = r.y[i / 2], y1 = r.y[i / 2 + 1]; if (Math.max(y0, y1) < 1.6) continue; // low ramp feet stay open: other streets cross there
        for (const [t0, t1] of outside(a[i], a[i + 1], a[i + 2], a[i + 3], (y0 + y1) / 2, solved.near(a[i], a[i + 1]), r, 1.3, 2.6)) out.push([a[i] + (a[i + 2] - a[i]) * t0, y0 + (y1 - y0) * t0, a[i + 1] + (a[i + 3] - a[i + 1]) * t0, a[i] + (a[i + 2] - a[i]) * t1, y0 + (y1 - y0) * t1, a[i + 1] + (a[i + 3] - a[i + 1]) * t1, r.lev > 0 ? 1 : 0]);
      }
    }
  }
  yield* motorwayWallsG(solved, out); return out;
}
export const buildParapets = (...a) => drain(buildParapetsG(...a));
