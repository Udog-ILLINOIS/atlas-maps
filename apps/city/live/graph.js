// The road graph of the free-roam game, anywhere on earth, from the same open street tiles the map draws. Two halves:
//   Roads      (worker): tiles -> a flat table of nodes and links in local metres ("raw"), nothing kept but decoded tiles
//   LiveGraph  raw -> the R.graph shape of core/router.js, and GROWS (in the worker; the page adopts a snapshot of it): a road that is already there keeps its number, so cars,
//              police and missions on it never notice. Only the far rim changes. grow() says what did, RoadNet.grow() follows.
// The origin of the local frame (core/geo.js setOrigin) must be set, to the same value, in both places before anything is built.
import { decodeTile } from '../../../core/mvt.js';
import { toLocal, fromLocal, setOrigin, LON0, LAT0 } from '../../../core/geo.js';
import { C, CLASSES, FLAG } from '../../../core/roadgraph.js';
import { roadsOf, network, tables } from '../../maps/localroute.js';
import { roadStyle } from './roadstyle.js';
import { measureStreets } from './ground/streets.js';
import { drivesLeft } from './driving-side.js';
import { indexRoads } from '../sim/roadindex.js';
import { RoadNet } from '../sim/roadnet.js';
const Z = 14, E = 4096, N = 2 ** Z, W = N * E, D = Math.PI / 180, MPH = 0.44704;
const lonOf = (x) => (x / W) * 360 - 180, latOf = (y) => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / W))) / D;
export const tileAt = (lon, lat) => [((lon + 180) / 360) * N, (0.5 - Math.asinh(Math.tan(lat * D)) / (2 * Math.PI)) * N];
export const tileMetres = (lat) => (40030173 / N) * Math.cos(lat * D);
const OMT = []; for (const c in C) OMT[C[c]] = c === 'residential' || c === 'unclassified' || c === 'living_street' ? 'minor' : C[c] >= C.service ? 'service' : c;
/** Tiles touching a circle, nearest first: [[x,y],...] */
export function tilesAround(lon, lat, radius) {
  const [fx, fy] = tileAt(lon, lat), r = radius / tileMetres(lat), o = []; for (let y = Math.floor(fy - r); y <= Math.floor(fy + r); y++) for (let x = Math.floor(fx - r); x <= Math.floor(fx + r); x++) { const dx = Math.max(x - fx, 0, fx - x - 1), dy = Math.max(y - fy, 0, fy - y - 1), d = Math.hypot(dx, dy); if (d <= r && y >= 0 && y < N) o.push([(x + N) % N, y, d]); } return o.sort((a, b) => a[2] - b[2]).map((t) => [t[0], t[1]]);
}
const POI = { hospital: 'hospital', clinic: 'hospital', police: 'police', clothing_store: 'clothes', fuel: 'respray', car: 'respray', car_repair: 'respray', shop: 'store', grocery: 'store', convenience: 'store', supermarket: 'store', alcohol_shop: 'store', bakery: 'store', kiosk: 'store', lodging: 'stay', restaurant: 'food', fast_food: 'food', cafe: 'food', bar: 'food', railway: 'stop', bus: 'stop', park: 'park', attraction: 'sight', museum: 'sight', stadium: 'sight' };

const NEED = new Set(['transportation', 'transportation_name', 'traffic_signals', 'building']); // buildings: street widths are measured between them
/** The same tile without the layers we never read (land, labels are most of its weight): they are cut out unopened. */
function only(b) {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b), keep = []; let p = 0, n = 0; const vi = () => { let v = 0, m = 1, c; do { c = u[p++]; v += (c & 127) * m; m *= 128; } while (c > 127); return v; };
  while (p < u.length) { const a = p; if (vi() !== 26) return u; const l = vi(), e = p + l; let name = null; while (p < e && name === null) { const t = vi(), w = t & 7; if (t === 10) { const k = vi(); name = String.fromCharCode(...u.subarray(p, p + k)); } else if (w === 0) vi(); else if (w === 2) { const k = vi(); p += k; } else if (w === 5) p += 4; else if (w === 1) p += 8; else return u; } p = e; if (NEED.has(name)) { keep.push(u.subarray(a, e)); n += e - a; } }
  const o = new Uint8Array(n); n = 0; for (const k of keep) { o.set(k, n); n += k.length; } return o;
}
/** Points of interest as [class, subclass, x, y]: reads two tags and one point of each and leaves its name in fifty languages alone. */
export function poisOf(b) {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b), out = [], txt = new TextDecoder(); let p = 0; const vi = () => { let v = 0, m = 1, c; do { c = u[p++]; v += (c & 127) * m; m *= 128; } while (c > 127); return v; }, skip = (w) => { if (w === 0) vi(); else if (w === 2) { const k = vi(); p += k; } else p += w === 5 ? 4 : 8; };
  while (p < u.length) {
    const t0 = vi(); if (t0 !== 26) { skip(t0 & 7); continue; } const l = vi(), e = p + l, keys = [], vals = [], F = []; let name = ''; while (p < e) { const t = vi(); if ((t & 7) !== 2) { skip(t & 7); continue; } const k = vi(), a = p; p += k; if (t === 10) { name = txt.decode(u.subarray(a, p)); if (name !== 'poi') break; } else if (t === 18) F.push(a, p); else if (t === 26) keys.push(txt.decode(u.subarray(a, p))); else if (t === 34) vals.push(a, p); }
    if (name !== 'poi') { p = e; continue; } const kc = keys.indexOf('class'), ks = keys.indexOf('subclass'), seen = new Map(), str = (i) => { let v = seen.get(i); if (v === undefined) { p = vals[2 * i]; v = vi() === 10 ? txt.decode(u.subarray((vi(), p), vals[2 * i + 1])) : undefined; seen.set(i, v); } return v; };
    for (let f = 0; f < F.length; f += 2) { p = F[f]; const end = F[f + 1]; let c = -1, s = -1, type = 0, x = 0, y = 0, ok = false; while (p < end) { const t = vi(); if (t === 18) { const k = vi(), z = p + k; while (p < z) { const a = vi(), v = vi(); if (a === kc) c = v; else if (a === ks) s = v; } } else if (t === 24) type = vi(); else if (t === 34) { const k = vi(), z = p + k; vi(); x = vi(); y = vi(); x = x % 2 ? -(x + 1) / 2 : x / 2; y = y % 2 ? -(y + 1) / 2 : y / 2; ok = true; p = z; } else skip(t & 7); } if (ok && type === 1) out.push([c < 0 ? undefined : str(c), s < 0 ? undefined : str(s), x, y]); }
    p = e;
  }
  return out;
}
export class Roads {
  /** get(z,x,y) -> unpacked tile bytes or null. */
  constructor(get) { this.get = get; this.parts = new Map(); this.ms = {}; }
  async load(tiles) {
    let i = 0; const one = async () => { while (i < tiles.length) { const [x, y] = tiles[i++], k = x + '/' + y; if (!this.parts.has(k)) { const p = this.get(Z, x, y).then((b) => this.part(b, x, y)); this.parts.set(k, p); p.catch(() => this.parts.delete(k)); } await this.parts.get(k); } };
    await Promise.all([one(), one(), one(), one(), one(), one()]); // six at a time
    if (this.parts.size > 60) { const keep = new Set(tiles.map((t) => t[0] + '/' + t[1])); for (const k of this.parts.keys()) if (!keep.has(k) && this.parts.size > 40) this.parts.delete(k); }
  }
  part(b, x, y) {
    const t0 = performance.now(); if (!b) return { lines: [], names: [], pois: [] }; const T = decodeTile(only(b)), p = roadsOf(T, x, y), pois = []; const t1 = performance.now(); p.streets = measureStreets(T, Z, x, y); this.ms.widths = (this.ms.widths ?? 0) + performance.now() - t1;
    p.lines = p.lines.filter((l) => l.c <= C.alley && !(l.fl & FLAG.TUNNEL && l.layer < 0)); // the game has no underground, nor needs every parking aisle
    for (const [c, sub, gx, gy] of poisOf(b)) { const kind = POI[c] ?? POI[sub]; if (kind && gx >= 0 && gy >= 0 && gx < E && gy < E) pois.push({ kind, sub: sub || c, x: x * E + gx, y: y * E + gy }); }
    this.ms.decode = (this.ms.decode ?? 0) + performance.now() - t0; return { ...p, pois };
  }
  async build(tiles) { this.ms = {}; await this.load(tiles); const L = await Promise.all(tiles.map((t) => this.parts.get(t[0] + '/' + t[1]))); return this.table(L, tiles); }
  /** The drawn width of a chain: measured in the middle of every mapped piece of it, the narrowest counts (nobody drives on a pavement). */
  width(o, L, at) {
    let best = null; for (let k = 0; k < o.of.length; k += 2) {
      const q = L[o.of[k]].xy; let len = 0; for (let i = 1; i < q.length; i++) len += Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]); if (len < 5 && (best || k + 2 < o.of.length)) continue; let r = len / 2, i = 1, l = 0; for (; i < q.length; i++) { l = Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]); if (r <= l || i === q.length - 1) break; r -= l; } if (!l) continue;
      const ux = (q[i][0] - q[i - 1][0]) / l, uy = (q[i][1] - q[i - 1][1]) / l, x = q[i - 1][0] + ux * r, y = q[i - 1][1] + uy * r, tx = Math.floor(x / E), ty = Math.floor(y / E), m = at.get(tx + '/' + ty)?.at(x - tx * E, y - ty * E, ux, uy); if (!m || (best && best.half <= m.half)) continue;
      const s = o.of[k + 1] > 0; best = { half: m.half, lanes: m.lanes, pl: m.parking[s ? 0 : 1], pr: m.parking[s ? 1 : 0] };
    } return best;
  }
  table(parts, tiles) {
    const t0 = performance.now(), lat0 = latOf((tiles[0][1] + 0.5) * E), net = network(parts), t1 = performance.now(), { t, names } = tables(net, 'car', lat0), t2 = performance.now();
    // chains: a node with exactly two links of one kind is only a bend (tile edges, side paths that were left out)
    const L = net.links, n = L.length, deg = Array.from({ length: net.pts.length }, () => []); for (let i = 0; i < n; i++) { deg[t.from[i]].push(i); deg[t.to[i]].push(i); }
    const used = new Uint8Array(n), out = [], same = (a, b) => t.cls[a] === t.cls[b] && t.level[a] === t.level[b] && t.name[a] === t.name[b] && ((t.flags[a] ^ t.flags[b]) & (FLAG.LINK | FLAG.BRIDGE)) === 0;
    const join = (v, i) => { const d = deg[v]; if (d.length !== 2 || t.nodeSignal[v]) return -1; const j = d[0] === i ? d[1] : d[0]; if (j === i || used[j] || !same(i, j)) return -1; const inI = t.to[i] === v, inJ = t.to[j] === v; if (t.dirs[i] === 3 ? t.dirs[j] !== 3 : t.dirs[j] === 3 || (t.dirs[i] === 1) === inI === ((t.dirs[j] === 1) === inJ)) return -1; return j; };
    for (let s = 0; s < n; s++) {
      if (used[s]) continue; used[s] = 1; let a = t.from[s], b = t.to[s], xy = L[s].xy.slice(), i = s, len = 0; const of = [s, 1];
      for (let j; len < 40 && b !== a && (j = join(b, i)) >= 0; len++) { used[j] = 1; const f = t.from[j] === b, q = L[j].xy; of.push(j, f ? 1 : -1); xy = xy.concat(f ? q.slice(1) : q.slice(0, -1).reverse()); b = f ? t.to[j] : t.from[j]; i = j; }
      i = s; for (let j; len < 80 && b !== a && (j = join(a, i)) >= 0; len++) { used[j] = 1; const f = t.to[j] === a, q = L[j].xy; of.push(j, f ? 1 : -1); xy = (f ? q.slice(0, -1) : q.slice(1).reverse()).concat(xy); a = f ? t.from[j] : t.to[j]; i = j; }
      out.push({ s, a, b, dirs: t.dirs[s], xy, of });
    }
    const m = out.length, ix = new Int32Array(net.pts.length).fill(-1), nodes = [], id = (v) => { if (ix[v] < 0) { ix[v] = nodes.length; nodes.push(v); } return ix[v]; };
    const R = { links: m, a: new Uint32Array(m), b: new Uint32Array(m), dirs: new Uint8Array(m), cls: new Uint8Array(m), flags: new Uint8Array(m), level: new Int8Array(m), name: new Uint16Array(m), ref: new Uint16Array(m), mph: new Uint8Array(m), half: new Float32Array(m), lanes: new Uint8Array(m), pl: new Float32Array(m), pr: new Float32Array(m), first: new Uint32Array(m + 1), names, tiles: tiles.map((q) => q[0] + '/' + q[1]) }, P = [], K = [];
    const at = new Map(tiles.map((q, i) => [q[0] + '/' + q[1], parts[i].streets])); out.forEach((o, i) => { const w = this.width(o, L, at); if (w) { R.half[i] = w.half; R.lanes[i] = w.lanes; R.pl[i] = w.pl; R.pr[i] = w.pr; } }); // 0: not measured
    out.forEach((o, i) => { R.a[i] = id(o.a); R.b[i] = id(o.b); R.dirs[i] = o.dirs; R.cls[i] = t.cls[o.s]; R.flags[i] = t.flags[o.s]; R.level[i] = t.level[o.s]; R.name[i] = t.name[o.s]; R.ref[i] = t.ref[o.s]; R.mph[i] = t.sf[o.s] || [62, 40, 35, 32, 28, 22][R.cls[i]] || 13; for (const p of o.xy) { const [e, nn] = toLocal(lonOf(p[0]), latOf(p[1])); P.push(e, nn); K.push(Math.round(p[0]), Math.round(p[1])); } R.first[i + 1] = P.length / 2; });
    R.pts = Float32Array.from(P); R.key = Int32Array.from(K); R.nodes = nodes.length; R.signal = Uint8Array.from(nodes, (v) => t.nodeSignal[v]); const nx = (R.nxy = new Float32Array(nodes.length * 2)), nk = (R.nkey = new Int32Array(nodes.length * 2)); nodes.forEach((v, i) => { const p = net.pts[v], q = toLocal(lonOf(p[0]), latOf(p[1])); nx[2 * i] = q[0]; nx[2 * i + 1] = q[1]; nk[2 * i] = Math.round(p[0]); nk[2 * i + 1] = Math.round(p[1]); });
    R.pois = parts.flatMap((p) => p.pois ?? []).map((p) => { const [e, nn] = toLocal(lonOf(p.x), latOf(p.y)); return { kind: p.kind, sub: p.sub, x: e, z: -nn }; });
    this.ms = { ...this.ms, network: t1 - t0, tables: t2 - t1, chains: performance.now() - t2 }; R.ms = this.ms; return R;
  }
}
/** Everything typed in a snapshot, for postMessage's transfer list. */
export const buffers = (R) => [...Object.values(R), ...Object.values(R.index ?? {}), ...Object.values(R.net ?? {}), ...Object.values(R.poi ?? {})].filter((a) => ArrayBuffer.isView(a)).map((a) => a.buffer);

const ARRAYS = ['nodeXY', 'nodeSignal', 'edgeFrom', 'edgeTo', 'edgeLen', 'edgeSpeed', 'edgeHalf', 'edgeClass', 'edgeLanes', 'edgeFlags', 'edgeLevel', 'edgeNameIdx', 'edgeReverse', 'edgePark', 'edgeParkOff', 'alive', 'firstOut', 'outEdges', 'firstIn', 'inEdges'];
const FLAT = { height: () => 0 };
/** A list of edges that can be asked about in no time. */
class Marked { constructor(list, mask) { this.list = list; this.mask = mask; this.size = list.length; } has(e) { return this.mask[e] === 1; } [Symbol.iterator]() { return this.list[Symbol.iterator](); } }
export const POIKIND = [...new Set(Object.values(POI))], POICELL = 800;
/** Points of interest without an object each: sorted by 800 m square, so that a square's own are found at once. */
function packPois(L) {
  const key = (p) => Math.floor(p.x / POICELL) * 65536 + Math.floor(p.z / POICELL), o = L.map((p) => [key(p), p]).sort((a, b) => a[0] - b[0]), n = o.length, xz = new Float32Array(2 * n), kind = new Uint8Array(n), cells = [], first = []; o.forEach(([k, p], i) => { if (cells.at(-1) !== k) { cells.push(k); first.push(i); } xz[2 * i] = p.x; xz[2 * i + 1] = p.z; kind[i] = POIKIND.indexOf(p.kind); }); first.push(n);
  return { xz, kind, cells: Float64Array.from(cells), first: Uint32Array.from(first) };
}
export class LiveGraph {
  constructor() { this.nodeId = new Map(); this.edgeId = new Map(); this.freeN = []; this.freeE = []; this.nodeCount = this.edgeCount = 0; this.classNames = CLASSES; this.FLAG = FLAG; this.names = ['']; this.nameId = new Map([['', 0]]); this._geom = []; this.version = 0; this.tiles = []; this.live = true; this.pois = []; }
  geom(e) { return this._geom[e]; }
  /** no turn bans in these tiles: everything but a U-turn, and that only at a dead end */
  allowedNext(e) { const v = this.edgeTo[e], rv = this.edgeReverse[e], r = []; for (let i = this.firstOut[v]; i < this.firstOut[v + 1]; i++) if (this.outEdges[i] !== rv) r.push(this.outEdges[i]); if (!r.length && rv >= 0) r.push(rv); return r; }
  roadName(e) { return this.names[this.edgeNameIdx[e]] || ''; }
  /** Everything another thread needs to stand where this graph stands after a growth. All arrays are copies, free to be transferred. */
  snapshot(P, ms) {
    const E = this.edgeCount, first = new Uint32Array(E + 1); let n = 0; for (let e = 0; e < E; e++) { if (this.alive[e]) n += this._geom[e].length; first[e + 1] = n; } const pts = new Float32Array(n); for (let e = 0; e < E; e++) if (this.alive[e]) pts.set(this._geom[e], first[e]);
    const o = { nodeCount: this.nodeCount, edgeCount: E, count: this.count, tiles: this.tiles, names: this.names, gfirst: first, gpts: pts, dirty: Uint32Array.from(P.dirty), dead: Uint32Array.from(P.dead), first: P.first, kept: P.kept, index: indexRoads(this) }; for (const k of ARRAYS) o[k] = this[k].slice(); o.mask = new Uint8Array(E); for (const e of P.dirty) o.mask[e] = 1; o.poi = packPois(this.pois); this.index = o.index; o.net = new RoadNet(this, FLAT).pack(); this.index = null; o.ms = ms; return o;
  }
  /** The other side of snapshot(): cheap, and the only part the game thread pays for. */
  adopt(S) {
    const t0 = performance.now(); for (const k of ARRAYS) this[k] = S[k]; for (const k of ['nodeCount', 'edgeCount', 'count', 'tiles', 'poi', 'net', 'index', 'gfirst', 'gpts']) this[k] = S[k]; this.names.length = 0; for (const s of S.names) this.names.push(s); this.geom = this.cut; this.version++;
    return { dirty: new Marked(S.dirty, S.mask), dead: S.dead, first: S.first, kept: S.kept, ms: performance.now() - t0 };
  }
  /** f(x, z, kind) for every point of interest in one 800 m square. */
  poisIn(a, b, f) { const P = this.poi, i = P ? P.cells.indexOf(a * 65536 + b) : -1; if (i >= 0) for (let k = P.first[i]; k < P.first[i + 1]; k++) f(P.xz[2 * k], P.xz[2 * k + 1], POIKIND[P.kind[k]]); }
  cut(e) { return this.gpts.subarray(this.gfirst[e], this.gfirst[e + 1]); }
  /** Take over a new table. Returns {dirty: Set of edges new, gone or with a changed junction nearby, dead: Set, first, kept, ms}. */
  grow(R) {
    const t0 = performance.now(), first = this.version === 0, M = R.links, nodeOf = new Uint32Array(R.nodes), oldFrom = this.edgeFrom, oldTo = this.edgeTo, oldXY = this.nodeXY, freeE = [], goneN = [];
    // nodes and edges are recognised by where they are (rounded tile units), numbers are handed on
    const nk = new Set(), take = (free, count) => (free.length ? free.pop() : this[count]++), newN = [];
    for (let i = 0; i < R.nodes; i++) { let k = R.nkey[2 * i] + ',' + R.nkey[2 * i + 1]; while (nk.has(k)) k += "'"; nk.add(k); const v = this.nodeId.get(k); if (v === undefined) newN.push(k, i); else nodeOf[i] = v; }
    for (const [k, v] of this.nodeId) if (!nk.has(k)) { goneN.push(v); this.nodeId.delete(k); }
    for (let q = 0; q < newN.length; q += 2) { const v = take(this.freeN, 'nodeCount'); nodeOf[newN[q + 1]] = v; this.nodeId.set(newN[q], v); }
    const ek = new Set(), idF = new Int32Array(M).fill(-1), idB = new Int32Array(M).fill(-1), fresh = [], K = R.key;
    for (let i = 0; i < M; i++) {
      const s = R.first[i] * 2, t = R.first[i + 1] * 2 - 2, cnt = (t - s) / 2, lo = s + (cnt >> 1) * 2, hi = s + ((cnt + 1) >> 1) * 2, base = `${R.cls[i]}.${R.level[i]}.${cnt}.${K[lo] + K[hi]}.${K[lo + 1] + K[hi + 1]}.`;
      for (let d = 0; d < 2; d++) { if (!(R.dirs[i] & (1 << d))) continue; let k = base + (d ? `${K[t]}.${K[t + 1]}.${K[s]}.${K[s + 1]}` : `${K[s]}.${K[s + 1]}.${K[t]}.${K[t + 1]}`) + (R.dirs[i] === 3 ? '' : 'o'); while (ek.has(k)) k += "'"; ek.add(k); const e = this.edgeId.get(k); if (e === undefined) fresh.push(k, i, d); else (d ? idB : idF)[i] = e; }
    }
    const dead = new Set(), dirty = new Set(), spots = []; for (const [k, e] of this.edgeId) if (!ek.has(k)) { dead.add(e); dirty.add(e); freeE.push(e); this.edgeId.delete(k); this.alive[e] = 0; for (const v of [oldFrom[e], oldTo[e]]) spots.push(oldXY[2 * v], oldXY[2 * v + 1]); }
    for (let q = 0; q < fresh.length; q += 3) { const e = take(this.freeE, 'edgeCount'); this.edgeId.set(fresh[q], e); (fresh[q + 2] ? idB : idF)[fresh[q + 1]] = e; dirty.add(e); }
    this.freeE.push(...freeE); this.freeN.push(...goneN); // numbers freed now are given out at the next growth at the earliest
    const n = this.nodeCount, m = this.edgeCount, more = (A, old, len, v = 0) => { const a = new A(len); if (v) a.fill(v); if (old) a.set(old); return a; };
    this.nodeXY = more(Float32Array, oldXY, n * 2); this.nodeSignal = new Uint8Array(n); for (let i = 0; i < R.nodes; i++) { const v = nodeOf[i]; this.nodeXY[2 * v] = R.nxy[2 * i]; this.nodeXY[2 * v + 1] = R.nxy[2 * i + 1]; this.nodeSignal[v] = R.signal[i]; }
    this.edgeReverse = more(Int32Array, this.edgeReverse, m, -1); for (const [k, A] of [['edgeFrom', Uint32Array], ['edgeTo', Uint32Array], ['edgeLen', Float32Array], ['edgeSpeed', Float32Array], ['edgeHalf', Float32Array], ['edgePark', Float32Array], ['edgeParkOff', Float32Array], ['alive', Uint8Array], ['edgeClass', Uint8Array], ['edgeLanes', Uint8Array], ['edgeFlags', Uint8Array], ['edgeLevel', Int8Array], ['edgeNameIdx', Uint16Array]]) this[k] = more(A, this[k], m);
    const nm = R.names.map((s) => { let i = this.nameId.get(s); if (i === undefined) { i = this.names.push(s) - 1; this.nameId.set(s, i); } return i; });
    for (let i = 0; i < M; i++) for (let d = 0; d < 2; d++) {
      const e = d ? idB[i] : idF[i]; if (e < 0 || !dirty.has(e)) continue; this.alive[e] = 1; // an old road keeps its speed and name too
      const c = R.cls[i], one = R.dirs[i] !== 3, st = roadStyle(OMT[c], one, R.flags[i] & FLAG.LINK), s = R.first[i], q = R.first[i + 1] - s, g = new Float32Array(2 * q); let len = 0; for (let j = 0; j < q; j++) { const k = d ? s + q - 1 - j : s + j; g[2 * j] = R.pts[2 * k]; g[2 * j + 1] = R.pts[2 * k + 1]; if (j) len += Math.hypot(g[2 * j] - g[2 * j - 2], g[2 * j + 1] - g[2 * j - 1]); }
      this._geom[e] = g; this.edgeFrom[e] = nodeOf[d ? R.b[i] : R.a[i]]; this.edgeTo[e] = nodeOf[d ? R.a[i] : R.b[i]]; this.edgeReverse[e] = one ? -1 : d ? idF[i] : idB[i]; this.edgeLen[e] = Math.max(0.1, len); this.edgeClass[e] = c; this.edgeFlags[e] = R.flags[i]; this.edgeLevel[e] = R.level[i]; this.edgeLanes[e] = R.half[i] ? R.lanes[i] : st.lanes; this.edgeHalf[e] = R.half[i] || st.half; { const near = !!d === !!this.leftHand; this.edgePark[e] = near ? R.pr[i] : R.pl[i]; this.edgeParkOff[e] = near ? R.pl[i] : R.pr[i]; } /* parked cars at the kerb one drives along, and at the other one */ this.edgeNameIdx[e] = nm[R.name[i]] || nm[R.ref[i]]; this.edgeSpeed[e] = R.mph[i] * MPH;
    }
    for (const e of dead) this.edgeReverse[e] = -1;
    const fo = (this.firstOut = new Uint32Array(n + 1)), fi = (this.firstIn = new Uint32Array(n + 1)); let A = 0; for (let e = 0; e < m; e++) if (this.alive[e]) { fo[this.edgeFrom[e] + 1]++; fi[this.edgeTo[e] + 1]++; A++; } for (let i = 0; i < n; i++) { fo[i + 1] += fo[i]; fi[i + 1] += fi[i]; }
    this.outEdges = new Uint32Array(A); this.inEdges = new Uint32Array(A); const po = fo.slice(), pi = fi.slice(); for (let e = 0; e < m; e++) if (this.alive[e]) { this.outEdges[po[this.edgeFrom[e]]++] = e; this.inEdges[pi[this.edgeTo[e]]++] = e; }
    // junctions near anything that changed are laid out afresh: every road with an end within about 90 m of a changed place
    if (!first) { const C = 90, cell = new Set(), key = (x, y) => Math.floor(x / C) * 65536 + Math.floor(y / C), X = this.nodeXY; for (const e of dirty) if (!dead.has(e)) for (const v of [this.edgeFrom[e], this.edgeTo[e]]) spots.push(X[2 * v], X[2 * v + 1]); for (let i = 0; i < spots.length; i += 2) for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) cell.add(key(spots[i] + a * C, spots[i + 1] + b * C)); const hit = (v) => cell.has(key(X[2 * v], X[2 * v + 1])); for (let e = 0; e < m; e++) if (this.alive[e] && !dirty.has(e) && (hit(this.edgeFrom[e]) || hit(this.edgeTo[e]))) dirty.add(e); }
    this.tiles = R.tiles; this.pois = R.pois; this.version++; this.count = A; return { dirty, dead, first, kept: A - (dirty.size - dead.size), ms: performance.now() - t0 };
  }
}
const fetchTile = (tpl) => async (z, x, y) => { let err; for (let i = 0; i < 4; i++) { try { const r = await fetch(tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y), { credentials: 'omit' }); if (r.status === 404 || r.status === 204) return null; if (r.ok) return await r.arrayBuffer(); err = new Error('HTTP ' + r.status); } catch (e) { err = e; } await new Promise((r) => setTimeout(r, 300 << i)); } throw err; };
/** What the worker answers to (graph-worker.js) and what runs here when there is no worker. */
export function roadServer(get = null) { let R = get && new Roads(get), g = new LiveGraph(); return async (q) => { if (q.origin) { setOrigin(q.origin[0], q.origin[1]); R = new Roads(fetchTile(q.tpl)); g = new LiveGraph(); return null; } g.leftHand = !!q.left; const raw = await R.build(q.tiles), P = g.grow(raw), t0 = performance.now(), S = g.snapshot(P, raw.ms); S.ms = { ...raw.ms, grow: P.ms, pack: performance.now() - t0 }; return S; }; }
/** The road graph around a place, and the means to keep it around a moving player.
 *  setOrigin first. live {tpl}: address of street tiles; or get(z,x,y) -> bytes (tests). worker: () => Worker running graph-worker.js; null: stay on this thread.
 *  -> { graph, names, pois, follow(sim), ms } */
export async function growGraph({ lon, lat, radius = 1500, live = {}, get = null, worker }) {
  const graph = new LiveGraph(); graph.leftHand = drivesLeft(lon, lat); let ask = null, busy = false, hold = 0;
  if (!get && worker !== null && typeof Worker !== 'undefined') try {
    const w = worker ? await worker() : new Worker(new URL('./graph-worker.js', import.meta.url), { type: 'module' }), wait = new Map(); let id = 0;
    w.onmessage = ({ data }) => { const p = wait.get(data.id); wait.delete(data.id); if (data.err) p?.[1](new Error(data.err)); else p?.[0](data.v); }; w.onerror = (e) => { for (const p of wait.values()) p[1](new Error(e.message || 'road worker failed')); wait.clear(); };
    ask = (q) => new Promise((ok, no) => { wait.set(++id, [ok, no]); w.postMessage({ id, q }); }); await ask({ origin: [LON0, LAT0], tpl: live.tpl });
  } catch { ask = null; }
  if (!ask) ask = roadServer(get ?? fetchTile(live.tpl));
  const key = (t) => t[0] + '/' + t[1], left = graph.leftHand, raw = await ask({ left, tiles: tilesAround(lon, lat, radius) }), patch = graph.adopt(raw);
  const G = { graph, names: graph.names, get pois() { const P = graph.poi; return Array.from(P.kind, (k, i) => ({ kind: POIKIND[k], x: P.xz[2 * i], z: P.xz[2 * i + 1] })); }, ms: { ...raw.ms, adopt: patch.ms }, log: [],
    /** Call it now and then (once a second is plenty). Resolves to true when the roads have changed. */
    async follow(sim) {
      const p = sim.state.player, now = performance.now(); if (busy || now < hold) return false; const [lo, la] = fromLocal(p.x, -p.z), have = new Set(graph.tiles); if (tilesAround(lo, la, radius * 0.72).every((t) => have.has(key(t)))) return false;
      busy = true; try {
        const want = tilesAround(lo, la, radius * 1.1), W = new Set(want.map(key)), keep = new Set(tilesAround(lo, la, radius * 1.9).map(key)); // the ones we have come first and in the same order, so that nothing is numbered anew
        const tiles = graph.tiles.filter((k) => W.has(k) || keep.has(k)).map((k) => k.split('/').map(Number)); for (const t of want) if (!have.has(key(t))) tiles.push(t);
        const R = await ask({ left, tiles }); await new Promise((r) => setTimeout(r)); /* unpacking the message was one task, the swap is another */ const t0 = performance.now(), P = graph.adopt(R), moved = sim.growRoads(P); G.log.push({ ...R.ms, swap: performance.now() - t0, tiles: tiles.length, kept: P.kept, dirty: P.dirty.size, moved }); if (G.log.length > 50) G.log.shift(); return true;
      } catch (e) { G.error = e; hold = performance.now() + 4000; return false; } finally { busy = false; }
    } };
  return G;
}
