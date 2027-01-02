// Any place on earth: OpenMapTiles vector tiles (OpenFreeMap) -> the structure world/worlddata.js parseTile returns, so that solver, mesher,
// colliders and water work unchanged. What the tiles do not say (street width, missing heights, trees, what the houses look like) is estimated from
// the feature itself and its surroundings, never at random, so every client sees the same city. No three.js, no DOM: runs in Node too.
import { decodeTileG } from '../../../core/mvt.js';
import { tileToLocal, setOrigin, lonLatToTile, fromLocal } from '../../../core/geo.js';
import { D, WorldData, tileBox, clipLine, clipPoly, ringBox, ringArea, inPoly, hash1, clamp, setLook, drain, inMiami, miamiKnown, miamiDistrict } from '../world/worlddata.js';
import { identifyG } from './identity.js';
import { claim } from '../world/special/index.js';
import { rebrand } from '../world/brands.js';
import { hooks } from './hooks.js';
import { slices } from './budget.js';
import { mapTile } from './cache.js';
import { drivesLeft } from './driving-side.js';
import { roadStyle } from './roadstyle.js';
import { measureStreets } from './ground/streets.js';
import { cutByCurbs } from './curbs/index.js';

const WANT = new Set(['building', 'landcover', 'landuse', 'transportation', 'transportation_name', 'water', 'aeroway', 'poi']), DEC = new TextDecoder();
/** Shop names and house numbers are most of a city tile: cut out layers we never read before decoding. */
export function strip(u, want = WANT) {
  const out = []; let p = 0, n = 0; const vi = () => { let r = 0, s = 1, b; do { b = u[p++]; r += (b & 127) * s; s *= 128; } while (b & 128); return r; };
  while (p < u.length) { const a = p, t = vi(); if (t !== 26) return u; const l = vi(), e = p + l; let name = ''; while (p < e) { const k = vi(); if (k === 10) { const m = vi(); name = DEC.decode(u.subarray(p, p + m)); break; } if ((k & 7) === 2) { const m = vi(); p += m; } else if ((k & 7) === 0) vi(); else if ((k & 7) === 5) p += 4; else p += 8; } p = e; if (want.has(name)) { out.push(u.subarray(a, e)); n += e - a; } }
  const r = new Uint8Array(n); n = 0; for (const s of out) { r.set(s, n); n += s.length; } return r;
}

// ---------- what a region looks like: our own broad-brush reading of climate and building customs ----------
/** climate 0 tropical, 1 warm, 2 temperate, 3 cold, 4 dry; wall: usual house front */
export function lookOf(lon, lat) {
  const a = Math.abs(lat), eu = lon > -11 && lon < 32 && lat > 36 && lat < 71, na = lon < -50 && lat > 24, ea = lon > 100 && lon < 150 && lat > 20 && lat < 46;
  const dry = na && lon < -103 && lon > -119 && lat < 40 || lon > -16 && lon < 62 && lat > 14 && lat < 34 || lat < -20 && lat > -31 && lon > 118 && lon < 145;
  const climate = dry ? 4 : a < 24 || na && lat < 28.5 ? 0 : a < (eu ? 43 : na && lon < -115 ? 38 : 34.5) ? 1 : a < 57 ? 2 : 3;
  const uk = lon > -11 && lon < 2 && lat > 49.8 && lat < 60, south = na && lon > -103 && lat > 28.5 && lat <= 37, mount = na && lat > 37.4 && lon <= -100 && !(lon < -119.5 && lat < 42), adobe = na && lon > -109.1 && lon < -103 && lat > 31.2 && lat < 37, wall = mount || na && lat > 34 && lon > -100 || south || uk || eu && lon > 3 && lon < 9 && lat > 50.7 ? 'brick' : eu && lat > 43 && lat < 50 && lon < 8 ? 'stone' : eu ? 'plaster' : ea ? 'tile' : 'stucco';
  const region = na ? climate === 2 || climate === 3 ? 'midwest' : 'sunbelt' : uk ? 'uk' : wall === 'stone' ? 'paris' : lon > 128 && ea ? 'tokyo' : eu ? 'euro' : 'generic';
  const home = south && region === 'sunbelt' ? 'south' : region === 'midwest' && lon > -76.5 ? 'northeast' : region === 'midwest' && lon > -85 && lon < -74.5 && lat < 40.3 ? 'northeast' : na && lon < -116.5 && lat > 36.5 ? 'pacific' : eu && lat > 57 || lon < -52 && lat > 46 && lon > -60 ? 'nordic' : region; // how its homes are built (world/homes.js)
  const miami = inMiami(lon, lat); return { climate, adobe, wall, region, home: miami ? 'miami' : home, miami, na, eu, ea, uk, left: drivesLeft(lon, lat) };
}
let LOOK = lookOf(-87.65, 41.94), grid = new Map(), big = null;
/** District of a point, from the statistics of its z17 cell. */
const district = (lon, lat) => { if (LOOK.miami && miamiKnown(lon, lat)) return miamiDistrict(lon, lat); const n = 131072, wx = Math.floor((lon / 360 + .5) * n), s = Math.sin(lat * Math.PI / 180), wy = Math.floor((.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n), g = grid.get((wx >> 3) * 65536 + (wy >> 3)); return g ? g[(wy & 7) * 8 + (wx & 7)] : D.HOUSES; };

// ---------- land = tile minus water ----------
/** inPoly for many points in one polygon: the corners are sorted into bands of y, so a long shore costs no more than what lies at that height. The same answer, to the bit. */
export function tester(rings) {
  let n = 0, lo = 1e9, hi = -1e9; for (const r of rings) { n += r.length >> 1; for (let i = 1; i < r.length; i += 2) { const y = r[i]; if (y < lo) lo = y; if (y > hi) hi = y; } } if (n < 24) return (x, y) => inPoly(rings, x, y);
  const K = Math.min(512, Math.ceil(n / 4)), s = (hi - lo) / K || 1, at = y => Math.max(0, Math.min(K - 1, Math.floor((y - lo) / s))), start = new Uint32Array(K + 1), X = new Float64Array(n * 4); let e = 0;
  for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { if (r[i + 1] === r[j + 1]) continue; X[e] = r[i]; X[e + 1] = r[i + 1]; X[e + 2] = r[j]; X[e + 3] = r[j + 1]; e += 4; for (let k = at(Math.min(r[i + 1], r[j + 1])), b = at(Math.max(r[i + 1], r[j + 1])); k <= b; k++) start[k + 1]++; }
  for (let k = 0; k < K; k++) start[k + 1] += start[k]; const L = new Uint32Array(start[K]), c = start.slice(); for (let q = 0; q < e; q += 4) for (let k = at(Math.min(X[q + 1], X[q + 3])), b = at(Math.max(X[q + 1], X[q + 3])); k <= b; k++) L[c[k]++] = q;
  return (x, y) => { if (y < lo || y > hi) return false; let o = false; const k = at(y); for (let i = start[k]; i < start[k + 1]; i++) { const q = L[i], a = X[q], b = X[q + 1], u = X[q + 2], v = X[q + 3]; if ((b > y) !== (v > y) && x < (u - a) * (y - b) / (v - b) + a) o = !o; } return o; };
}
const kept = new WeakMap(), testerOf = w => { let t = kept.get(w); if (!t) kept.set(w, t = { in: tester(w), box: ringBox(w[0]) }); return t; };
/** box 0..E minus polygons whose rings keep water on their left (positive outer rings, negative holes) -> [[outer, hole...], ...] with positive outers */
export function complement(waters, E) {
  const box = [0, 0, E, E], loops = [], chains = [], side = (x, y, u, v) => x === u && (x === 0 || x === E) || y === v && (y === 0 || y === E); 
  const par = (x, y) => y <= 0 ? x : x >= E ? E + y : y >= E ? 3 * E - x : 4 * E - y; // perimeter position, positive direction
  for (const w of waters) for (const r of w) {
    const n = r.length, p = []; for (let i = n - 2; i >= 0; i -= 2) p.push(r[i], r[i + 1]); // reversed: land on the left
    let s = -1; for (let i = 0; i < n; i += 2) if (p[i] <= 0 || p[i] >= E || p[i + 1] <= 0 || p[i + 1] >= E) { s = i; break; }
    if (s < 0) { loops.push(p); continue; }
    const q = [...p.slice(s), ...p.slice(0, s), p[s], p[s + 1]], snap = v => Math.abs(v) < 1e-6 ? 0 : Math.abs(v - E) < 1e-6 ? E : v;
    for (const c of clipLine(q, box)) { for (let i = 0; i < c.length; i++) c[i] = snap(c[i]); let cur = [c[0], c[1]]; const flush = () => { if (cur.length > 2) chains.push(cur); }; for (let i = 2; i < c.length; i += 2) { if (side(c[i - 2], c[i - 1], c[i], c[i + 1])) { flush(); cur = [c[i], c[i + 1]]; } else { cur.push(c[i], c[i + 1]); const x = c[i], y = c[i + 1]; if ((x === 0 || x === E || y === 0 || y === E) && i < c.length - 2) { flush(); cur = [x, y]; } } } flush(); }
  }
  const outers = [], holes = []; for (const l of loops) (ringArea(l) > 0 ? outers : holes).push(l);
  const C = chains.map(c => ({ c, a: par(c[0], c[1]), b: par(c[c.length - 2], c[c.length - 1]), used: false })), P = 4 * E;
  if (!C.length) { if (!waters.some(w => inPoly(w, 1e-3, 1e-3) && inPoly(w, E - 1e-3, E - 1e-3) && inPoly(w, E / 2, 1e-3))) outers.push([0, 0, E, 0, E, E, 0, E]); }
  else for (const s of C) {
    if (s.used) continue; const ring = []; let k = s, guard = 0;
    while (k && !k.used && guard++ < 4000) { k.used = true; for (const v of k.c) ring.push(v); let best = null, bd = 1e9; for (const q of C) { if (q.used && q !== s) continue; let d = q.a - k.b; if (d < -1e-6) d += P; if (d < bd) { bd = d; best = q; } } const cs = []; for (let i = 0; i < 4; i++) { let d = i * E - k.b; if (d < -1e-6) d += P; if (d < bd && d > 1e-6) cs.push([d, i]); } cs.sort((x, y) => x[0] - y[0]); for (const [, i] of cs) ring.push(i === 1 || i === 2 ? E : 0, i >= 2 ? E : 0); if (best === s) break; k = best; }
    const o = []; for (let i = 0; i < ring.length; i += 2) if (!o.length || Math.abs(ring[i] - o[o.length - 2]) + Math.abs(ring[i + 1] - o[o.length - 1]) > 1e-6) o.push(ring[i], ring[i + 1]); if (o.length > 4 && ringArea(o) > E * E * 2e-7) outers.push(o);
  }
  const out = outers.map(o => [o]); for (const h of holes) { let b = null; for (const o of out) if (inPoly([o[0]], h[0] + 1e-3, h[1] + 1e-3) && (!b || ringArea(o[0]) < ringArea(b[0]))) b = o; if (b) b.push(h); } return out;
}
/** The same for any input (overlapping, touching, repeated polygons): split every edge at every crossing, keep the pieces with land on exactly one side, join them up. */
export function complementAny(waters, E) {
  const Q = 1024, sn = v => Math.round(v * Q) / Q, G = 128, W = waters.map(w => ({ t: testerOf(w).in, b: testerOf(w).box })), S = [], cells = new Map();
  const add = (ax, ay, bx, by) => { if (ax !== bx || ay !== by) S.push({ ax, ay, bx, by, t: [] }); }; add(0, 0, E, 0); add(E, 0, E, E); add(E, E, 0, E); add(0, E, 0, 0);
  for (const w of waters) for (const r of w) for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; for (const c of clipLine([r[i], r[i + 1], r[j], r[j + 1]], [0, 0, E, E])) add(sn(c[0]), sn(c[1]), sn(c[2]), sn(c[3])); }
  S.forEach((s, i) => { for (let x = Math.floor(Math.min(s.ax, s.bx) / G); x <= Math.floor(Math.max(s.ax, s.bx) / G); x++) for (let y = Math.floor(Math.min(s.ay, s.by) / G); y <= Math.floor(Math.max(s.ay, s.by) / G); y++) { const k = x * 512 + y, c = cells.get(k); if (c) c.push(i); else cells.set(k, [i]); } });
  for (const c of cells.values()) for (let u = 0; u < c.length; u++) for (let v = u + 1; v < c.length; v++) {
    const a = S[c[u]], b = S[c[v]], dx = a.bx - a.ax, dy = a.by - a.ay, ex = b.bx - b.ax, ey = b.by - b.ay, d = dx * ey - dy * ex, la = dx * dx + dy * dy, lb = ex * ex + ey * ey, onA = (x, y) => { const t = ((x - a.ax) * dx + (y - a.ay) * dy) / la; if (t > 0 && t < 1 && Math.abs((x - a.ax) * dy - (y - a.ay) * dx) / Math.sqrt(la) < .0011) a.t.push([t, x, y]); }, onB = (x, y) => { const t = ((x - b.ax) * ex + (y - b.ay) * ey) / lb; if (t > 0 && t < 1 && Math.abs((x - b.ax) * ey - (y - b.ay) * ex) / Math.sqrt(lb) < .0011) b.t.push([t, x, y]); };
    onA(b.ax, b.ay); onA(b.bx, b.by); onB(a.ax, a.ay); onB(a.bx, a.by); if (!d) continue; const t = ((b.ax - a.ax) * ey - (b.ay - a.ay) * ex) / d, q = ((b.ax - a.ax) * dy - (b.ay - a.ay) * dx) / d; if (t > 0 && t < 1 && q > 0 && q < 1) { const x = sn(a.ax + dx * t), y = sn(a.ay + dy * t); a.t.push([t, x, y]); b.t.push([q, x, y]); }
  }
  const wet = (x, y) => { if (x < 0 || y < 0 || x > E || y > E) return true; for (const w of W) if (x >= w.b[0] && x <= w.b[2] && y >= w.b[1] && y <= w.b[3] && w.t(x, y)) return true; return false; }, edges = new Map(), out = new Map(), key = (x, y) => Math.round(x * Q) * 16777216 + Math.round(y * Q);
  for (const s of S) { const p = [[0, s.ax, s.ay], ...s.t.sort((a, b) => a[0] - b[0]), [1, s.bx, s.by]]; for (let i = 1; i < p.length; i++) { const [, ax, ay] = p[i - 1], [, bx, by] = p[i]; if (ax === bx && ay === by) continue; const ka = key(ax, ay), kb = key(bx, by), k = ka < kb ? ka + ',' + kb : kb + ',' + ka; if (edges.has(k)) continue; edges.set(k, 1); const l = Math.hypot(bx - ax, by - ay), nx = -(by - ay) / l * .003, ny = (bx - ax) / l * .003, mx = (ax + bx) / 2, my = (ay + by) / 2, L = wet(mx + nx, my + ny), R = wet(mx - nx, my - ny); if (L === R) continue; const e = L ? [bx, by, ax, ay] : [ax, ay, bx, by], q = key(e[0], e[1]), c = out.get(q); if (c) c.push(e); else out.set(q, [e]); } }
  const outers = [], holes = []; for (const c of out.values()) while (c.length) { const st = c.pop(), ring = [st[0], st[1]]; let e = st, n = 0; while (n++ < 20000) { if (e[2] === st[0] && e[3] === st[1]) break; ring.push(e[2], e[3]); let o = out.get(key(e[2], e[3])); if (!o || !o.length) { let bd = (e[2] - st[0]) ** 2 + (e[3] - st[1]) ** 2; if (bd > 9) bd = 9; else o = null; for (const v of out.values()) if (v.length) { const d = (v[0][0] - e[2]) ** 2 + (v[0][1] - e[3]) ** 2; if (d < bd) { bd = d; o = v; } } if (!o || !o.length) { if ((e[2] - st[0]) ** 2 + (e[3] - st[1]) ** 2 > 9) n = 1e9; break; } } /* rounding can leave a gap of a few centimetres: step over it */ let bi = 0, ba = 1e9; const a0 = Math.atan2(e[1] - e[3], e[0] - e[2]); for (let i = 0; i < o.length; i++) { let a = a0 - Math.atan2(o[i][3] - o[i][1], o[i][2] - o[i][0]); if (a <= 1e-9) a += 2 * Math.PI; if (a < ba) { ba = a; bi = i; } } e = o.splice(bi, 1)[0]; } if (n >= 1e8 || ring.length < 6) continue; const A = ringArea(ring); if (Math.abs(A) < 1) continue; (A > 0 ? outers : holes).push(ring); }
  const res = outers.map(o => [o]); for (const h of holes) { let b = null; const x = (h[0] + h[2]) / 2, y = (h[1] + h[3]) / 2; for (const o of res) if (inPoly([o[0]], x, y) && (!b || ringArea(o[0]) < ringArea(b[0]))) b = o; if (b) b.push(h); } return res;
}
/** quick method, checked on a sample grid; the thorough one when they disagree */
export function landOf(waters, E) {
  const L = complement(waters, E); if (!waters.length) return L; const N = 40, B = waters.map(testerOf), C = L.map(testerOf); let bad = 0; const any = (P, x, y) => P.some(p => x >= p.box[0] && x <= p.box[2] && y >= p.box[1] && y <= p.box[3] && p.in(x, y));
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = (i + .37) * E / N, y = (j + .41) * E / N; if (any(B, x, y) === any(C, x, y)) bad++; } return bad > 1 ? complementAny(waters, E) : L;
}
/** A park's outline often takes in its harbour, lagoon or river: what is left of polygon c without the waters. Same corner units, inside 0..E. */
export function dry(c, waters, E) {
  const b = ringBox(c[0]), over = []; let inC = null; for (const w of waters) {
    const { in: inW, box: q } = testerOf(w), u0 = Math.max(b[0], q[0]), v0 = Math.max(b[1], q[1]), u1 = Math.min(b[2], q[2]), v1 = Math.min(b[3], q[3]); if (u1 - u0 < 1 || v1 - v0 < 1) continue; inC ||= tester(c);
    let n = 0; for (let k = 0; k < 256 && n < 2; k++) { const x = u0 + ((k * .618034 + .31) % 1) * (u1 - u0), y = v0 + (k + .5) / 256 * (v1 - v0); if (inC(x, y) && inW(x, y)) n++; } if (n > 1) over.push(w);
  }
  if (!over.length) return [c]; const P = 300, x0 = Math.max(0, b[0] - P), y0 = Math.max(0, b[1] - P), x1 = Math.min(E, b[2] + P), y1 = Math.min(E, b[3] + P), W = [[[-P, -P, E + P, -P, E + P, E + P, -P, E + P], c[0]], ...c.slice(1).map(h => [h]), ...over], inside = (o, x, y) => o.some(p => p(x, y));
  const L = complement(W, E), tL = L.map(tester), tO = over.map(w => testerOf(w).in); let bad = 0; for (let k = 0; k < 400; k++) { const x = x0 + ((k * .618034 + .17) % 1) * (x1 - x0), y = y0 + (k + .5) / 400 * (y1 - y0); if (inside(tL, x, y) !== (inC(x, y) && !inside(tO, x, y))) bad++; }
  const size = P => P.reduce((a, [o, ...h]) => a + h.reduce((q, r) => q - Math.abs(ringArea(r)), Math.abs(ringArea(o))), 0), most = size([c]) * 1.05 + 50; let out = bad > 1 ? complementAny(W, E) : L;
  if (size(out) <= most) return out; /* nothing left (a pond mapped twice) turns the sum inside out: the whole tile. What is left is never more than there was */
  let left = 0, all = 0; for (let k = 0; k < 600; k++) { const x = b[0] + ((k * .618034 + .17) % 1) * (b[2] - b[0]), y = b[1] + (k + .5) / 600 * (b[3] - b[1]); if (inC(x, y)) { all++; if (!inside(tO, x, y)) left++; } } return left < all * .1 ? [] : [c];
}
const rings = geom => { const out = []; for (const g of geom) { if (g.length < 6) continue; const r = Array.from(g), a = ringArea(r); if (!a) continue; if (a > 0 || !out.length) out.push([a > 0 ? r : r.reverse()]); else out[out.length - 1].push(r); } return out; };

const COVER = { park: 'park', recreation_ground: 'park', village_green: 'park', garden: 'garden', flowerbed: 'garden', allotments: 'garden', golf_course: 'golf', wetland: 'wetland', scrub: 'scrub', heath: 'grass', grass: 'grass', grassland: 'grass', meadow: 'grass', orchard: 'garden', vineyard: 'garden', beach: 'beach', sand: 'sand', dune: 'sand', bunker: 'bunker', fairway: 'fairway', green: 'green', tee: 'tee' };
const USE = { pitch: 'pitch', playground: 'playground', track: 'track', cemetery: 'cemetery', railway: 'brownfield', industrial: 'yard' };
const KIND = { motorway: 'motorway', trunk: 'trunk', primary: 'primary', secondary: 'secondary', tertiary: 'tertiary', minor: 'residential', service: 'service', busway: 'service', track: 'track' };
const hexOf = s => { const m = /^#([0-9a-f]{6})$/i.exec(s || ''); if (!m) return null; const v = parseInt(m[1], 16); return [v >> 16, v >> 8 & 255, v & 255]; };

/** lazy: names and types are worked out when out.identify() is called (a neighbour tile often never needs them) */
export const parseLive = (...a) => drain(parseLiveG(...a));
/** The same in small steps (live/budget.js) */
export function* parseLiveG(buf, tx, ty, tz = 14, better = null, lazy = false, extra = null) {
  const box = tileBox(tz, tx, ty), out = { tx, ty, box, earth: [], water: [], landuse: [], roads: [], paths: [], buildings: [], trees: [], lamps: [], signals: [], pois: [], live: true };
  let L = {}; if (buf && buf.byteLength) try { L = yield* decodeTileG(strip(new Uint8Array(buf))); } catch (e) { console.warn('tile', tz, tx, ty, e.message); } yield;
  const E = 4096, T = tileToLocal(tz, tx, ty, E), feats = n => L[n] ? L[n].features : [], loc = r => { const o = new Array(r.length); for (let i = 0; i < r.length; i += 2) { const q = T(r[i], r[i + 1]); o[i] = q[0]; o[i + 1] = -q[1]; } return o; };
  // water: pools stay on the ground, everything else is cut out of the land
  const cut = []; for (const F of feats('water')) { if (F.type !== 3 || F.props.brunnel === 'tunnel') continue; const pool = F.props.class === 'swimming_pool'; for (const w of rings(F.geom)) { const c = clipPoly(w, [0, 0, E, E]); if (!c) continue; const R = c.map(loc), b = ringBox(R[0]); if (pool) { if (Math.abs(ringArea(R[0])) > 8) out.landuse.push({ rings: R, box: b, kind: 'swimming_pool' }); continue; } const wa = Math.abs(ringArea(R[0])); if (wa < 60) continue; if (wa < 9000 && b[0] > out.box[0] + 1 && b[1] > out.box[1] + 1 && b[2] < out.box[2] - 1 && b[3] < out.box[3] - 1 && !/river|canal|dock|ocean/.test(F.props.class)) { out.landuse.push({ rings: R, box: b, kind: 'basin' }); continue; } /* a fountain or pond lies level in the ground; only rivers, docks and lakes are cut into it */ cut.push(w); out.water.push({ rings: R, box: b, kind: F.props.class === 'ocean' || big && big.share(R, b) > .6 ? 'ocean' : 'river' }); } }
  yield; for (const e of landOf(cut, E)) { const R = e.map(loc); out.earth.push({ rings: R, box: ringBox(R[0]), kind: 'earth' }); }
  const lu = (F, kind) => { for (const w of rings(F.geom)) { const c = clipPoly(w, [0, 0, E, E]); if (c) for (const e of kind === 'pier' ? [c] : dry(c, cut, E)) { const R = e.map(loc); out.landuse.push({ rings: R, box: ringBox(R[0]), kind }); } } }, zone = [];
  for (const F of feats('landcover')) if (F.type === 3) { yield; const p = F.props; lu(F, COVER[p.subclass] || (p.class === 'wood' ? 'wood' : p.class === 'sand' ? 'sand' : p.class === 'rock' ? 'rock' : p.class === 'farmland' ? 'grass' : p.class === 'ice' ? 'ice' : 'grass')); }
  for (const F of feats('landuse')) if (F.type === 3) { yield; const p = F.props; if (extra && /^(pitch|track|playground|cemetery)$/.test(p.class)) continue; if (p.class === 'pitch') for (const w of rings(F.geom)) { const c = clipPoly(w, [0, 0, E, E]); if (c) { const R = c.map(loc), q = ringBox(R[0]); out.landuse.push({ rings: R, box: q, kind: Math.abs(ringArea(loc(w[0]))) > 1100 ? 'field' : 'pitch' }); } } else if (USE[p.class]) lu(F, USE[p.class]); if (/^(retail|commercial|industrial|garages|railway)$/.test(p.class)) for (const w of rings(F.geom)) { const R = w.map(loc); zone.push({ rings: R, box: ringBox(R[0]), k: /retail|commercial/.test(p.class) ? 'commercial' : 'industrial' }); } }
  if (extra) { // fields with their sport, courts, tracks, golf, lots, docks, fences and trees from live/ground/places.js, all in units of this tile
    for (const a of extra.areas) { yield; for (const e of a.kind === 'pier' ? [a.rings] : dry(a.rings, cut, E)) { const R = e.map(loc); out.landuse.push({ rings: R, box: ringBox(R[0]), kind: a.kind, mat: a.mat }); } }
    out.fields = extra.fields.map(f => { const R = f.rings.map(loc); return { ...f, rings: R, box: ringBox(R[0]) }; }); for (const l of extra.lines) { const pts = loc(l.pts); out.fields.push({ ...l, line: true, pts, box: ringBox(pts) }); }
    for (const t of extra.trees) { const q = loc([t[0], t[1]]); out.trees.push({ x: q[0], z: q[1], h: t[2], r: t[3], kind: t[4] }); } out.mapped = true;
  }
  for (const F of feats('aeroway')) if (F.type === 3) lu(F, /runway|taxiway|apron|helipad/.test(F.props.class) ? F.props.class : 'airport');
  // names travel in their own layer: find the one lying on the line
  const G = 64, names = new Map(); if (tz === 14) for (const F of feats('transportation_name')) if (F.type === 2 && F.props.name && F.props.class !== 'path') for (const g of F.geom) for (let i = 2; i < g.length; i += 2) { const n = Math.max(1, Math.ceil(Math.hypot(g[i] - g[i - 2], g[i + 1] - g[i - 1]) / 24)); for (let k = 0; k <= n; k++) { const x = g[i - 2] + (g[i] - g[i - 2]) * k / n, y = g[i - 1] + (g[i + 1] - g[i - 1]) * k / n, q = Math.floor(x / G) * 1024 + Math.floor(y / G); let c = names.get(q); if (!c) names.set(q, c = []); c.push(x, y, F.props.name); } }
  const nameAt = (x, y) => { let b = 900, s = ''; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const c = names.get((Math.floor(x / G) + i) * 1024 + Math.floor(y / G) + j); if (c) for (let k = 0; k < c.length; k += 3) { const d = (c[k] - x) ** 2 + (c[k + 1] - y) ** 2; if (d < b) { b = d; s = c[k + 2]; } } } return s; };
  yield; if (tz === 14) cutByCurbs(L, tx, ty); const SW = tz === 14 ? measureStreets(L, tz, tx, ty) : null; let id = 0, fi = -1; for (const F of feats('transportation')) {
    if (!(++fi & 31)) yield; const p = F.props, c = p.class; if (F.type === 3) { if (c === 'pier' || p.subclass === 'pier') { if (!extra) lu(F, 'pier'); } else if (c === 'path' && !p.brunnel) lu(F, 'plaza'); continue; }
    if (F.type !== 2 || p.indoor || p.subclass === 'corridor' || p.subclass === 'platform') continue; const rail = c === 'rail' || c === 'transit', kind = KIND[c] || (rail ? 'rail' : c === 'path' ? p.subclass || 'footway' : c === 'pier' ? 'pier' : null); if (!kind) continue;
    if (rail && (p.brunnel === 'tunnel' || p.service === 'yard') || kind === 'pier') continue; const lev = p.brunnel === 'bridge' ? clamp(p.layer || 1, 1, 4) : 0;
    let gi = -1; for (const g of F.geom) { const m0 = SW?.get(fi, ++gi); for (const s of clipLine(g, [0, 0, E, E])) {
      const m = Math.max(2, s.length >> 2 << 1), pts = loc(s), r = { pts, box: ringBox(pts), kind, link: !!p.ramp, bridge: lev, tunnel: p.brunnel === 'tunnel', oneway: +p.oneway || 0, aisle: p.service === 'parking_aisle' ? 1 : 0, lanes: 0, w: 0, name: KIND[c] ? nameAt((s[m] + s[m - 2]) / 2, (s[m + 1] + s[m - 1]) / 2) : '', id: tx * 7919 + ty * 104729 + id++ };
      if (KIND[c]) { const st = roadStyle(c, r.oneway, r.link); r.w = st.half * 2; r.lanes = r.oneway || r.link ? st.lanes : st.lanes * 2; if (m0) { r.w = m0.w; r.lanes = r.oneway ? m0.lanes : m0.lanes * 2; r.parking = m0.parking; r.walk = m0.walk; r.verge = m0.verge; } if (c === 'service' && r.tunnel) continue; out.roads.push(r); } else { r.steel = rail && lev && c === 'transit'; if (SW && kind === 'footway' && !lev) { const a = s[m - 2], b = s[m - 1], x = s[m] - a, y = s[m + 1] - b, l = Math.hypot(x, y); if (l && SW.beside(a + x / 2, b + y / 2, x / l, y / l)) { r.side = true; r.w = 1.8; } } out.paths.push(r); }
    } }
  }
  if (tz === 14) {
    yield; yield* buildings(better || feats('building'), out, zone, loc, E); if (tz === 14) hooks.homes?.give(out.buildings, tx, ty, loc, E); const lands = [];
    for (const F of feats('landuse')) if (F.type === 3) for (const w of rings(F.geom)) { const R = w.map(loc); lands.push({ rings: R, box: ringBox(R[0]), A: Math.abs(ringArea(R[0])), c: F.props.class, name: F.props.name }); }
    for (const F of feats('poi')) for (const g of F.geom) { if (g[0] < -200 || g[1] < -200 || g[0] > E + 200 || g[1] > E + 200) continue; const q = T(g[0], g[1]), a = F.props; out.pois.push({ x: q[0], z: -q[1], c: a.class, s: a.subclass, name: a.name || '' }); }
    askNames(out, lands); claim(out); if (lazy) { out.rich = 0; out.rest = []; } else yield* out.identify();
  } return out;
}
/** Out here on purpose: a function made inside parseLiveG would keep the whole decoded tile in memory for as long as nobody asks for the names. */
function askNames(out, lands) { out.identify = function* () { out.identify = null; const r = yield* identifyG(out.buildings, out.pois, lands, out.roads); if (LOOK.miami) rebrand(out.buildings); out.rich = r.rich; out.rest = r.rest; }; }
function* buildings(fs, out, zone, loc, E) {
  const B = 64, L = [], W = out.box[2] - out.box[0], H = out.box[3] - out.box[1], known = [], outer = [], ids = new Set(), unk = new Set(); /* height not known. Sets, not marks on the building: taking a property off an object makes it three times as large and slow to read */
  let step = 0; for (const F of fs) { if (!(++step & 31)) yield;
    const p = F.props; if (F.type !== 3) continue; const col = hexOf(p.colour);
    for (let w of rings(F.geom)) {
      const b = ringBox(w[0]); if (b[2] <= 0 || b[0] >= E || b[3] <= 0 || b[1] >= E) continue;
      // a house on the tile edge is in both tiles: the one holding its middle draws it; if either tile holds only a part, both draw their own side
      const ox = b[0] < 0 || b[2] > E, oy = b[1] < 0 || b[3] > E; if (ox || oy) { let whole = ox !== oy, mine = true; if (whole) { const a = ox ? 0 : 1, lo = b[a], hi = b[a + 2], inn = lo < 0 ? hi : E - lo, over = lo < 0 ? -lo : hi - E; if (over >= B - 1) whole = false; else mine = lo < 0 ? inn > over : inn >= over; } if (!whole) { w = clipPoly(w, [0, 0, E, E]); if (!w) continue; } else if (!mine) continue; }
      const R = w.map(loc), q = ringBox(R[0]), A = Math.abs(ringArea(R[0])); if (A < 12) continue; const cx = (q[0] + q[2]) / 2, cz = (q[1] + q[3]) / 2, po = p.o, hall = po && po.h === undefined && po.floors && A > 3000 && /civic|entertainment|religious/.test(po.subtype), h = hall ? po.floors * 5.5 : +p.render_height || 0, mh = +p.render_min_height || (/^(roof|shelter|carport|canopy)$/.test(po?.class) && h > 2.6 ? h - .5 : 0); // palaces and halls count storeys of five metres and more; a `roof` stands on posts
      const o = { rings: R, box: q, cx, cz, h, mh, kind: '', col, id: (Math.round(b[0] + b[2]) * 73856093 ^ Math.round(b[1] + b[3]) * 19349663) >>> 0, A }; while (ids.has(o.id)) o.id = o.id + 1 >>> 0; ids.add(o.id); /* concentric parts of a tower have the same middle */ if (p.o) o.o = p.o; if (h <= 5 && h !== 4 && !mh && !p.o?.mapH) unk.add(o); for (const z of zone) if (cx > z.box[0] && cx < z.box[2] && cz > z.box[1] && cz < z.box[3] && inPoly(z.rings, cx, cz)) { o.kind = z.k; if (z.k === 'commercial') break; } if (p.hide_3d) { outer.push(o); continue; } if (!unk.has(o) && A > 45) known.push(o); L.push(o);
    }
  }
  // The map hides an outline as soon as anything inside it is mapped as a part, though the parts may be only its towers or a dome (the Louvre).
  // Keep the outline when the parts leave more than two fifths of it open; a hair lower, so that a part of equal height wins.
  yield; const parts = L.length; for (const o of outer) { yield;
    const b = o.box, near = []; for (let i = 0; i < parts; i++) { const q = L[i], c = q.box; if (q.mh < 6 && c[0] < b[2] && c[2] > b[0] && c[1] < b[3] && c[3] > b[1]) near.push(q); }
    let n = 0, free = 0; for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) { const x = b[0] + (b[2] - b[0]) * (i + .5) / 12, z = b[1] + (b[3] - b[1]) * (j + .5) / 12; if (!inPoly(o.rings, x, z)) continue; n++; if (!near.some(q => inPoly(q.rings, x, z))) free++; }
    if (free <= n * .4) continue; if (!unk.has(o)) { o.h = Math.max(3, o.h - .2); if (o.A > 45) known.push(o); } L.push(o);
  }
  // height unknown (more than half of all houses): borrow one from the six nearest houses of similar size that have one
  const S = 80, g = new Map(), k = (x, z) => Math.floor(x / S) * 65536 + Math.floor(z / S); for (const o of known) if (!o.mh && o.h < 26) { const q = k(o.cx, o.cz), c = g.get(q); if (c) c.push(o); else g.set(q, [o]); }
  const cell = new Float64Array(64 * 5), ci = o => clamp((o.cz - out.box[1]) / H * 8 | 0, 0, 7) * 8 + clamp((o.cx - out.box[0]) / W * 8 | 0, 0, 7); for (const o of L) cell[ci(o) * 5] += o.A;
  yield; const cA = W * H / 64; for (const o of L) if (unk.has(o)) { if (!(++step & 31)) yield;
    const r = hash1(o.id ^ 0x2f1), near = []; if (o.A < 62) { o.h = 3 + r * .6; o.low = true; continue; } /* low: nobody measured it */
    for (let R = 0; R < 4 && (near.length < 6 || R < 2); R++) for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) if (Math.max(Math.abs(i), Math.abs(j)) === R) for (const q of g.get(k(o.cx + i * S, o.cz + j * S)) || []) if (q.A > o.A * .55 && q.A < o.A * 1.8) near.push([(q.cx - o.cx) ** 2 + (q.cz - o.cz) ** 2, q.h]); near.sort((a, b) => a[0] - b[0]);
    const cov = cell[ci(o) * 5] / cA; o.h = o.kind === 'industrial' ? 6 + r * 3 : near.length > 2 ? near[Math.min(near.length, 6) * r | 0][1] : cov > .3 ? LOOK.wall === 'stone' ? 15 + r * 6 : LOOK.wall === 'tile' ? 6.5 + r * 7 : 7 + r * 5 : cov > .16 && o.A > 90 ? 6 + r * 2 : 4 + r * 2.4;
  }
  /* small houses with gardens around them that all stand 9 m or more: somebody entered feet (Tampa) */
  if (LOOK.na && LOOK.region === 'sunbelt' && !LOOK.miami && LOOK.home !== 'pacific') { const S = new Map(), small = o => o.A > 60 && o.A < 300 && !(o.mh > 1); for (const o of L) if (small(o)) { const c = ci(o); if (S.has(c)) S.get(c).push(o.h); else S.set(c, [o.h]); } const feet = new Set(); for (const [c, l] of S) if (l.length > 7 && cell[c * 5] / cA < .28 && l.sort((p, q) => p - q)[l.length * .3 | 0] > 8) feet.add(c); if (feet.size) for (const o of L) if (o.A < 420 && o.h > 7.5 && o.h < 21 && !(o.mh > 1) && feet.has(ci(o))) o.h = Math.max(3.2, o.h * .3048 + 1.1); }
  for (const o of L) { const c = ci(o) * 5; if (o.A > 45) { cell[c + 1] += o.A * o.h; cell[c + 2] += o.A; } if (o.h > 45 && !o.mh) cell[c + 3]++; if (o.kind === 'industrial') cell[c + 4] += o.A; }
  const G = new Uint8Array(64); for (let i = 0; i < 64; i++) { const [a, ah, ab, tall, ind] = cell.subarray(i * 5, i * 5 + 5), cov = a / cA, hm = ab ? ah / ab : 0; G[i] = tall > 3 || hm > 32 && cov > .18 ? D.DOWNTOWN : ind > a * .5 && a > 400 ? D.INDUSTRY : cov > .17 && hm > 6.2 || cov > .3 ? D.FLATS : D.HOUSES; }
  if (grid.size > 400) grid.clear(); grid.set(out.tx * 65536 + out.ty, G); out.buildings = L; out.grid = G;
}

// ---------- big water: the sea, great lakes, wide rivers. They get waves; smaller water stays calm ----------
export class BigWater {
  constructor(tiles, half, n) { if (tiles) drain(this.make(tiles, half, n)); }
  *make(tiles, half = 17000, n = 768) {
    this.n = n; this.S = 2 * half; this.x0 = this.z0 = -half; const px = this.S / n, m = new Uint8Array(n * n), all = new Uint8Array(n * n);
    for (const t of tiles) for (const p of t.water) { yield; const q = p.box, j0 = Math.max(0, Math.floor((q[1] + half) / px)), j1 = Math.min(n, Math.ceil((q[3] + half) / px)); for (let j = j0; j < j1; j++) { const z = -half + (j + .5) * px, xs = []; for (const r of p.rings) for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) if ((r[i + 1] > z) !== (r[k + 1] > z)) xs.push(r[i] + (z - r[i + 1]) * (r[k] - r[i]) / (r[k + 1] - r[i + 1])); xs.sort((a, b) => a - b); for (let i = 0; i + 1 < xs.length; i += 2) for (let k = Math.max(0, Math.ceil((xs[i] + half) / px - .5)), e = Math.min(n, Math.ceil((xs[i + 1] + half) / px - .5)); k < e; k++) all[j * n + k] = 1; } }
    const R = 2; for (let j = 0; j < n; j++) { if (!(j & 31)) yield; for (let i = 0; i < n; i++) { let ok = all[j * n + i]; for (let a = -R; a <= R && ok; a++) for (let b = -R; b <= R && ok; b++) { const x = i + a, y = j + b; if (x >= 0 && y >= 0 && x < n && y < n && !all[y * n + x]) ok = 0; } m[j * n + i] = ok; } } yield;
    const seen = new Uint8Array(n * n), keep = new Uint8Array(n * n), min = 2e6 / (px * px); for (let s = 0; s < m.length; s++) if (m[s] && !seen[s]) { const q = [s]; seen[s] = 1; for (let h = 0; h < q.length; h++) { const v = q[h], x = v % n; for (const w of [x ? v - 1 : -1, x < n - 1 ? v + 1 : -1, v - n, v + n]) if (w >= 0 && w < m.length && m[w] && !seen[w]) { seen[w] = 1; q.push(w); } } if (q.length > min) for (const v of q) keep[v] = 1; }
    this.m = new Uint8Array(n * n); for (let j = 0; j < n; j++) { if (!(j & 31)) yield; for (let i = 0; i < n; i++) if (keep[j * n + i]) for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) { const x = i + a, y = j + b; if (x >= 0 && y >= 0 && x < n && y < n && all[y * n + x]) this.m[y * n + x] = 1; } }
    this.px = px; this.any = keep.some(v => v);
  }
  at(x, z) { const i = clamp(Math.floor((x - this.x0) / this.px), 0, this.n - 1), j = clamp(Math.floor((z - this.z0) / this.px), 0, this.n - 1); return this.m[j * this.n + i]; }
  share(R, b) { let n = 0, k = 0; const N = 20; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = b[0] + (b[2] - b[0]) * (i + .5) / N, z = b[1] + (b[3] - b[1]) * (j + .5) / N; if (inPoly(R, x, z)) { n++; k += this.at(x, z); } } return n ? k / n : 0; }
}

const TOGETHER = new Map();
/** Where tiles come from. live: { origin:[lon,lat], tpl, minz, maxz }; get(url) may be replaced (tests, Node). */
export class LiveSource {
  constructor(live, get) { this.live = live; this.failed = 0; this.ok = 0; this.q = 0; this.wq = []; this.get = get || mapTile; /* one download for all workers, kept for the next visit */ }
  async raw(z, x, y) {
    const n = 2 ** z; if (y < 0 || y >= n) return null; const u = this.live.tpl.replace('{z}', z).replace('{x}', (x % n + n) % n).replace('{y}', y), max = this.live.parallel || 6; while (this.q >= max) await new Promise(r => this.wq.push(r)); this.q++;
    try { let err; for (let i = 0; i < 4; i++) { try { const b = await this.get(u); this.ok++; return b; } catch (e) { err = e; await new Promise(r => setTimeout(r, 300 << i)); } } this.failed++; throw Object.assign(new Error(`map tile ${z}/${x}/${y}: ${err.message}`), { code: 'TILES' }); } finally { this.q--; this.wq.shift()?.(); }
  }
  /** share: parts that live in one worker read a tile once */
  tile(z, x, y) { if (!this.live.share || z !== 14) return this.read(z, x, y); const k = `${this.live.tpl}|${this.live.origin}|${x}/${y}`; let p = TOGETHER.get(k); if (!p) { p = this.read(z, x, y); p.catch(() => TOGETHER.delete(k)); TOGETHER.set(k, p); if (TOGETHER.size > 8) TOGETHER.delete(TOGETHER.keys().next().value); } return p; }
  async read(z, x, y) { const [b, f] = await Promise.all([this.raw(z, x, y), z === 14 && hooks.buildings ? hooks.buildings(x, y) : null, z === 14 && hooks.homes ? hooks.homes.load(x, y) : null]); return slices(this.live.lane || 'street', parseLiveG(b, x, y, z, f, this.lazy, z === 14 && hooks.places ? hooks.places(x, y) : null)); }
  /** Moves the frame, chooses the look, finds the big water. Call before anything else, in every worker. */
  async init() {
    const [lon, lat] = this.live.origin; setOrigin(lon, lat); LOOK = lookOf(lon, lat); grid = new Map(); big = null; setLook({ ...LOOK, district });
    const a = fromLocal(-17000, -17000), b = fromLocal(17000, 17000), p = lonLatToTile(a[0], a[1], 10), q = lonLatToTile(b[0], b[1], 10), js = []; for (let x = p[0]; x <= q[0]; x++) for (let y = q[1]; y <= p[1]; y++) js.push(this.tile(10, x, y)); this.wide = await Promise.all(js); const w = new BigWater(null); await slices(this.live.lane || 'street', w.make(this.wide)); big = this.big = w; return this;
  }
}
/** Headless use: `const w = await liveWorldData({origin, tpl, get}); await w.ensure(x, z, r)` -> {colliders, water, ground}. */
export async function liveWorldData(live) { const s = await new LiveSource(live, live.get).init(), w = new WorldData({ tile: (x, y) => s.tile(14, x, y), run: live.run }); w.source = s; return w; }
