// Directions anywhere on earth, worked out on this device: the street-level tiles along the way (the same ones the map draws) are turned
// into a road graph on demand, and core/roadgraph.js + core/directions.js do the rest. What the tiles do not hold is missing here too:
// turn restrictions, speed limits and traffic lights. Speeds are typical ones per kind of road, waits at crossings are estimated.
import { buildCar, buildFoot, footWeights, C, FLAG, CTL, Q, QX, QY } from '../../core/roadgraph.js';
import { carSteps, footSteps, summarize } from '../../core/directions.js';
import { decodeTile } from '../../core/mvt.js';
import { pick } from './engine/omt.js';
export const Z = 14, E = 4096, MAXTILES = 160, MAXKM = { car: 45, bike: 30, walk: 25 };
const N = 2 ** Z, D = Math.PI / 180, RAD = 6371008.8, INF = 1e9, W = N * E;
const wx = lon => (lon + 180) / 360 * W, wy = lat => { const s = Math.sin(lat * D); return (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * W; };
const lonOf = x => x / W * 360 - 180, latOf = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / W))) / D;
const metres = (a, b) => Math.hypot((b[0] - a[0]) * Math.cos((a[1] + b[1]) / 2 * D), b[1] - a[1]) * D * RAD;
const fail = (code, msg, more) => Object.assign(new Error(msg), { code, ...more });
const CLS = { motorway: C.motorway, trunk: C.trunk, primary: C.primary, secondary: C.secondary, tertiary: C.tertiary, minor: C.residential, service: C.service, track: C.path, path: C.path }, SUB = { footway: C.footway, pedestrian: C.pedestrian, cycleway: C.cycleway, steps: C.steps, sidewalk: C.sidewalk, crossing: C.crosswalk, crosswalk: C.crosswalk }, SRV = { alley: C.alley, driveway: C.driveway, parking_aisle: C.parking_aisle, 'drive-through': C.driveway };
const no = v => v === false || v === 'no' || v === 0, NET = { 'us-interstate': 'I-', 'us-highway': 'US-' };

/** tiles touching the way between the stops: a band whose width grows with the distance */
export function corridor(stops, mode, wider = 1) {
  const o = new Map(); let km = 0;
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1], b = stops[i], d = metres(a, b); km += d / 1000; const upm = W / (2 * Math.PI * RAD * Math.cos((a[1] + b[1]) / 2 * D)), pad = (mode === 'car' ? 900 + d * .16 : 500 + d * .12) * wider * upm, A = [wx(a[0]), wy(a[1])], B = [wx(b[0]), wy(b[1])];
    const dx = B[0] - A[0], dy = B[1] - A[1], L = dx * dx + dy * dy || 1; for (let ty = Math.floor((Math.min(A[1], B[1]) - pad) / E); ty <= Math.floor((Math.max(A[1], B[1]) + pad) / E); ty++) for (let tx = Math.floor((Math.min(A[0], B[0]) - pad) / E); tx <= Math.floor((Math.max(A[0], B[0]) + pad) / E); tx++) {
      let best = 1e18; for (let k = 0; k < 9; k++) { const px = (tx + (k % 3) / 2) * E, py = (ty + (k / 3 | 0) / 2) * E, f = Math.max(0, Math.min(1, ((px - A[0]) * dx + (py - A[1]) * dy) / L)); best = Math.min(best, Math.hypot(A[0] + dx * f - px, A[1] + dy * f - py)); }
      const inside = [A, B].some(p => Math.floor(p[0] / E) === tx && Math.floor(p[1] / E) === ty); if ((inside || best < pad) && ty >= 0 && ty < N && tx >= 0 && tx < N) o.set(`${tx}/${ty}`, Math.min(o.get(`${tx}/${ty}`) ?? 1e18, best)); }
  }
  return { km, tiles: [...o].sort((a, b) => a[1] - b[1]).map(k => k[0].split('/').map(Number)) };
}
/** one tile -> road lines cut at the tile edge, in planet-wide units, and the lines that carry names */
export function roadsOf(T, tx, ty) {
  const lines = [], names = [], ox = tx * E, oy = ty * E, f = T.transportation?.features || [];
  for (const q of f) {
    if (q.type !== 2) continue; const p = q.props; let c = CLS[p.class]; if (c === undefined) continue; if (p.indoor || p.subclass === 'platform' || p.subclass === 'corridor') continue; if (p.class === 'path') c = SUB[p.subclass] ?? C.path; else if (c === C.service) c = SRV[p.service] ?? c;
    const at = { c, ow: +p.oneway || 0, lv: `${p.brunnel || ''}${p.layer || 0}`, fl: (p.ramp ? FLAG.LINK : 0) | (p.toll ? FLAG.TOLL : 0) | (p.brunnel === 'bridge' ? FLAG.BRIDGE : p.brunnel === 'tunnel' ? FLAG.TUNNEL : 0) | (no(p.access) ? FLAG.PRIVATE : 0), layer: p.layer || 0, foot: p.foot, bike: p.bicycle, ms: +p.maxspeed || 0 };
    for (const g of q.geom) { let cur = []; const flush = () => { if (cur.length > 2) lines.push({ ...at, g: cur }); cur = []; };
      for (let i = 2; i < g.length; i += 2) { let a = 0, b = 1; const x0 = g[i - 2], y0 = g[i - 1], dx = g[i] - x0, dy = g[i + 1] - y0; let out = false; for (const [d, s] of [[dx, x0], [dy, y0]]) { if (!d) { if (s < 0 || s > E) out = true; continue; } const u = -s / d, v = (E - s) / d; a = Math.max(a, Math.min(u, v)); b = Math.min(b, Math.max(u, v)); } if (out || a >= b) { flush(); continue; }
        if (!cur.length || a > 0) { flush(); cur.push(ox + x0 + dx * a, oy + y0 + dy * a); } cur.push(ox + x0 + dx * b, oy + y0 + dy * b); if (b < 1) flush(); } flush(); }
  }
  for (const q of T.transportation_name?.features || []) { if (q.type !== 2) continue; const p = q.props, n = pick(p) || '', c = CLS[p.class], r = String(p.ref || '').split(';')[0].trim(), m = /^(?:I|US) ?(\d+\w*)$/.exec(r); if (c === undefined || !n && !r) continue; const ref = !r ? '' : NET[p.network] ? NET[p.network] + r.replace(/^\D+/, '') : m ? (r[0] === 'I' ? 'I-' : 'US-') + m[1] : r; for (const g of q.geom) names.push({ k: p.class, n, ref, g: Array.from(g, (v, i) => v + (i & 1 ? oy : ox)) }); }
  const sig = []; for (const q of T.traffic_signals?.features || []) for (const g of q.geom) for (let i = 0; i < g.length; i += 2) if (g[i] >= 0 && g[i + 1] >= 0 && g[i] < E && g[i + 1] < E) sig.push([g[i] + ox, g[i + 1] + oy]);
  return { lines, names, sig: T.traffic_signals ? sig : null };
}
class Cells { constructor(s) { this.s = s; this.m = new Map(); } k(x, y) { return Math.floor(x / this.s) * 1e7 + Math.floor(y / this.s); } add(x0, y0, x1, y1, v) { const s = this.s, m = this.m; for (let i = Math.floor(Math.min(x0, x1) / s); i <= Math.floor(Math.max(x0, x1) / s); i++) for (let j = Math.floor(Math.min(y0, y1) / s); j <= Math.floor(Math.max(y0, y1) / s); j++) { const k = i * 1e7 + j, a = m.get(k); if (a) a.push(v); else m.set(k, [v]); } } near(x, y, r) { const s = this.s, o = []; for (let i = Math.floor((x - r) / s); i <= Math.floor((x + r) / s); i++) for (let j = Math.floor((y - r) / s); j <= Math.floor((y + r) / s); j++) { const a = this.m.get(i * 1e7 + j); if (a) for (const v of a) o.push(v); } return o; } }
const TOUCH = 1.7;      // tile units (about 0.6 m at the equator, less elsewhere): lines are simplified by up to one unit
/** joins the lines into a network: line ends on other lines, and level crossings of two roads on the same level */
export function network(parts) {
  const L = parts.flatMap(p => p.lines), seg = new Cells(96), cuts = L.map(() => []), SI = [], SK = []; L.forEach((l, i) => { for (let k = 2; k < l.g.length; k += 2) { seg.add(l.g[k - 2], l.g[k - 1], l.g[k], l.g[k + 1], SI.length); SI.push(i); SK.push(k); } });
  const cut = (i, k, f, x, y) => cuts[i].push([k + f, x, y]);
  L.forEach((l, i) => {
    const g = l.g, n = g.length;
    for (const e of [0, n - 2]) { const x = g[e], y = g[e + 1], lim = x % E === 0 || y % E === 0 ? 2.6 : TOUCH; for (const s of seg.near(x, y, 3)) { const j = SI[s], k = SK[s]; if (j === i && Math.abs(k - 2 - e) < 4) continue; const h = L[j].g, ax = h[k - 2], ay = h[k - 1], dx = h[k] - ax, dy = h[k + 1] - ay, f = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); if (Math.hypot(ax + dx * f - x, ay + dy * f - y) <= lim) cut(j, k, f * 1.99, x, y); } }
    for (let k = 2; k < n; k += 2) { const ax = g[k - 2], ay = g[k - 1], dx = g[k] - ax, dy = g[k + 1] - ay, x0 = Math.min(ax, g[k]), x1 = Math.max(ax, g[k]), y0 = Math.min(ay, g[k + 1]), y1 = Math.max(ay, g[k + 1]); for (let u = Math.floor(Math.min(ax, g[k]) / 96); u <= Math.floor(Math.max(ax, g[k]) / 96); u++) for (let v = Math.floor(Math.min(ay, g[k + 1]) / 96); v <= Math.floor(Math.max(ay, g[k + 1]) / 96); v++) for (const s of seg.m.get(u * 1e7 + v) || []) {
      const j = SI[s]; if (j <= i) continue; const q = SK[s], o = L[j], h = o.g, bx = h[q - 2], by = h[q - 1], ex = h[q] - bx, ey = h[q + 1] - by; if (Math.max(bx, h[q]) < x0 || Math.min(bx, h[q]) > x1 || Math.max(by, h[q + 1]) < y0 || Math.min(by, h[q + 1]) > y1) continue; if (o.lv !== l.lv || (o.c === C.motorway) !== (l.c === C.motorway) && !((o.fl | l.fl) & FLAG.LINK)) continue; const d = dx * ey - dy * ex; if (!d) continue; const s1 = ((bx - ax) * ey - (by - ay) * ex) / d, s2 = ((bx - ax) * dy - (by - ay) * dx) / d; if (s1 < 0 || s1 > 1 || s2 < 0 || s2 > 1) continue; /* 0 and 1 count: two streets often cross at a point both lines own */ const x = ax + dx * s1, y = ay + dy * s1; cut(i, k, s1 * 1.99, x, y); cut(j, q, s2 * 1.99, x, y); } }
  });
  // nodes: points closer than TOUCH are one
  const pts = [], cell = new Cells(4), node = (x, y) => { let b = -1, bd = TOUCH + .9; for (const i of cell.near(x, y, 3)) { const d = Math.hypot(pts[i][0] - x, pts[i][1] - y); if (d < bd) { bd = d; b = i; } } if (b < 0) { b = pts.push([x, y]) - 1; cell.add(x, y, x, y, b); } return b; };
  const out = []; L.forEach((l, i) => {
    const g = l.g, P = []; for (let k = 0; k < g.length; k += 2) P.push([k ? k + 1.995 : 0, g[k], g[k + 1], k === 0 || k === g.length - 2]); for (const c of cuts[i]) P.push([c[0], c[1], c[2], true]); P.sort((a, b) => a[0] - b[0]);
    let run = [], a = -1; for (const p of P) { if (!p[3]) { run.push([p[1], p[2]]); continue; } const n = node(p[1], p[2]); if (a >= 0 && (n !== a || run.length > 1)) out.push({ l, a, b: n, xy: [pts[a], ...run, pts[n]] }); a = n; run = []; }
  });
  return { links: out, pts, names: parts.flatMap(p => p.names), sig: parts.some(p => p.sig) ? parts.flatMap(p => p.sig || []) : null };
}
const SPEED = { [C.motorway]: [66, 58, 50], [C.trunk]: [58, 40, 25], [C.primary]: [52, 29, 14], [C.secondary]: [47, 25, 14], [C.tertiary]: [40, 24, 15], [C.residential]: [28, 19, 13] };
const KIND = c => c === C.motorway ? 'motorway' : c === C.trunk ? 'trunk' : c === C.primary ? 'primary' : c === C.secondary ? 'secondary' : c === C.tertiary ? 'tertiary' : c === C.residential ? 'minor' : c >= C.service && c <= C.driveway ? 'service' : 'path';
/** network -> the tables of core/roadgraph.js for one mode */
export function tables(net, mode, lat0) {
  const car = mode === 'car', keep = net.links.filter(({ l }) => car ? l.c <= C.driveway : l.c !== C.motorway && !(l.fl & FLAG.LINK && l.c <= C.trunk) && !no(mode === 'bike' ? l.bike : l.foot) && !(mode === 'bike' && l.c === C.steps)), n = keep.length, names = [''], ix = new Map([['', 0]]), id = s => { let i = ix.get(s); if (i === undefined) ix.set(s, i = names.push(s) - 1); return i; };
  const nc = new Cells(128); for (const q of net.names) for (let k = 2; k < q.g.length; k += 2) nc.add(q.g[k - 2], q.g[k - 1], q.g[k], q.g[k + 1], [q, k]);
  const wide = 22 / (2 * Math.PI * RAD * Math.cos(lat0 * D) / W), label = ({ l, xy }, side) => { const kind = KIND(l.c), R = side ? wide : 3.2; let L = 0; const cum = [0]; for (let i = 1; i < xy.length; i++) cum.push(L += Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1])); const v = new Map(); for (const t of [.25, .5, .75]) { let i = 1; while (i < xy.length - 1 && cum[i] < L * t) i++; const f = (L * t - cum[i - 1]) / (cum[i] - cum[i - 1] || 1), ux = xy[i][0] - xy[i - 1][0], uy = xy[i][1] - xy[i - 1][1], ul = Math.hypot(ux, uy) || 1, x = xy[i - 1][0] + ux * f, y = xy[i - 1][1] + uy * f; let b = R, w = null; for (const [q, k] of nc.near(x, y, R + 1)) { if (side ? q.k === 'path' || q.k === 'motorway' || !q.n : q.k !== kind) continue; const ax = q.g[k - 2], ay = q.g[k - 1], dx = q.g[k] - ax, dy = q.g[k + 1] - ay, dl = Math.hypot(dx, dy) || 1; if (Math.abs(dx * ux + dy * uy) / dl / ul < .9) continue; const s = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dl * dl))), d = Math.hypot(ax + dx * s - x, ay + dy * s - y); if (d < b) { b = d; w = q; } } if (w) v.set(w, (v.get(w) || 0) + 1); } let best = null, bn = 0; for (const [q, c] of v) if (c > bn) { bn = c; best = q; } return best; };
  const t = { lat0, linkCount: n, nodeCount: net.pts.length, from: new Uint32Array(n), to: new Uint32Array(n), cls: new Uint8Array(n), flags: new Uint8Array(n), level: new Int8Array(n), name: new Uint16Array(n), ref: new Uint16Array(n), dirs: new Uint8Array(n), sf: new Uint8Array(n), sb: new Uint8Array(n), ctlF: new Uint8Array(n), ctlB: new Uint8Array(n), nodeSignal: new Uint8Array(net.pts.length), bans: [], pts: keep.map(k => k.xy.map(p => [lonOf(p[0]), latOf(p[1])])) };
  const arms = Array.from({ length: t.nodeCount }, () => []), one = new Uint8Array(n);
  keep.forEach((k, i) => { const { l } = k; let q = label(k); if (!q && !car && l.c >= C.footway && l.c !== C.steps) { q = label(k, true); if (q) t.flags[i] |= FLAG.INFERRED; } t.from[i] = k.a; t.to[i] = k.b; t.cls[i] = l.c; t.flags[i] |= l.fl; t.level[i] = l.layer; t.name[i] = id(q?.n || ''); t.ref[i] = id(q?.ref || ''); one[i] = l.ow ? 1 : 0; t.dirs[i] = car ? l.ow > 0 ? 1 : l.ow < 0 ? 2 : 3 : mode === 'bike' ? 1 | (l.ow > 0 ? 2 : l.ow < 0 ? 4 : 6) : 7; arms[k.a].push(i); arms[k.b].push(i); });
  if (car) { // cruising speeds (mph) from the open country to a dense centre: the more junctions per square kilometre, the slower
    const cell = 1500 / (2 * Math.PI * RAD * Math.cos(lat0 * D) / W), key = p => Math.floor(p[0] / cell) * 1e5 + Math.floor(p[1] / cell), J = new Map(); net.pts.forEach((p, v) => { if (arms[v].filter(i => t.cls[i] <= C.residential).length > 2) J.set(key(p), (J.get(key(p)) || 0) + 1); });
    keep.forEach((k, i) => { const c = t.cls[i], S = SPEED[c]; if (!S || t.flags[i] & FLAG.LINK) return; const m = k.xy[k.xy.length >> 1], d = (J.get(key(m)) || 0) / 2.25, u = Math.max(0, Math.min(2, d < 50 ? (d - 6) / 44 : 1 + (d - 50) / 150)); t.sf[i] = t.sb[i] = Math.round(u < 1 ? S[0] + (S[1] - S[0]) * u : S[1] + (S[2] - S[1]) * (u - 1)); if (k.l.ms) t.sf[i] = t.sb[i] = Math.min(255, k.l.ms); });
  }
  if (car) { // waits: lights where two named through roads meet, a stop where a side street meets one. Estimated from the kind of road only.
    const main = i => t.cls[i] <= C.tertiary && t.cls[i] !== C.motorway && !(t.flags[i] & FLAG.LINK), S = t.nodeSignal, stop = new Uint8Array(t.nodeCount), key = i => t.name[i] || t.ref[i] + 70000;
    if (net.sig) { const lit = new Cells(64), r = 24 / (2 * Math.PI * RAD * Math.cos(lat0 * D) / W); for (const p of net.sig) lit.add(p[0], p[1], p[0], p[1], p); net.pts.forEach((p, v) => { if (arms[v].filter(i => t.cls[i] <= C.residential).length > 2) for (const q of lit.near(p[0], p[1], r)) if (Math.hypot(q[0] - p[0], q[1] - p[1]) < r) { S[v] = 1; break; } }); }
    for (let v = 0; v < t.nodeCount; v++) { if (arms[v].length < 3 || S[v]) continue; if (net.sig) { const M = arms[v].filter(main); if (M.length && arms[v].some(i => !main(i) && t.cls[i] <= C.service)) stop[v] = 1; else if (!M.length && arms[v].filter(i => t.cls[i] === C.residential).length > 3) stop[v] = 2; continue; } const M = arms[v].filter(main); if (new Set(M.map(key)).size > 1 || M.length && arms[v].some(i => t.cls[i] === C.motorway || t.flags[i] & FLAG.LINK) && M.length > 1 && t.level[M[0]] === 0 && arms[v].some(i => t.flags[i] & FLAG.LINK)) S[v] = 1; else if (M.length && arms[v].some(i => !main(i) && t.cls[i] <= C.service)) stop[v] = 1; else if (!M.length && arms[v].filter(i => t.cls[i] === C.residential).length > 3) stop[v] = 2; }
    keep.forEach((k, i) => { const L = metres(t.pts[i][0], t.pts[i].at(-1)), inner = L < 40 && S[k.a] && S[k.b], g = v => S[v] ? CTL.SIGNAL : stop[v] === 2 || stop[v] === 1 && !main(i) ? CTL.STOP : 0; t.ctlF[i] = inner ? 0 : g(k.b); t.ctlB[i] = inner ? 0 : g(k.a); });
  }
  return { t, names };
}
class Heap { constructor() { this.k = []; this.v = []; this.n = 0; } push(k, v) { let i = this.n++; const K = this.k, V = this.v; while (i > 0) { const p = i - 1 >> 1; if (K[p] <= k) break; K[i] = K[p]; V[i] = V[p]; i = p; } K[i] = k; V[i] = v; } pop() { const K = this.k, V = this.v, r = V[0], n = --this.n, k = K[n], v = V[n]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; V[i] = V[c]; i = c; } K[i] = k; V[i] = v; return r; } }

/** the graph of one corridor and one mode */
export class Region {
  constructor(net, mode, lat0) {
    const { t, names } = tables(net, mode, lat0); this.mode = mode; this.names = names; this.kx = Math.cos(lat0 * D) * D * RAD; this.ky = D * RAD; const car = this.isCar = mode === 'car';
    if (car) { const g = this.car = buildCar(t); this.t = g.base; this.edgeAt = new Int32Array(2 * t.linkCount).fill(-1); g.edgeLink.forEach((v, e) => { this.edgeAt[v] = e; }); this.states = g.stateCount; this.vmax = 1 / (55 * .44704); }
    else { const g = buildFoot(t); this.ft = { g }; this.t = g.base; this.w = footWeights(g, mode, INF); const n = this.t.nodeCount, f = this.first = new Uint32Array(n + 1), T = this.t; for (let i = 0; i < T.linkCount; i++) { f[T.from[i] + 1]++; f[T.to[i] + 1]++; } for (let i = 0; i < n; i++) f[i + 1] += f[i]; const pos = f.slice(); this.out = new Uint32Array(2 * T.linkCount); for (let i = 0; i < T.linkCount; i++) { this.out[pos[T.from[i]]++] = 2 * i; this.out[pos[T.to[i]]++] = 2 * i + 1; } this.states = 2 * T.linkCount; this.vmax = 1 / (mode === 'bike' ? 5.2 / .8 : 1.35); }
  }
  link(e) { return this.isCar ? this.car.edgeLink[e] : e; }          // directed link
  pt(k) { return [QX + this.t.px[k] / Q, QY + this.t.py[k] / Q]; }
  /** up to k places where a point meets the network, nearest first */
  snap(p, max, k = 6) {
    const { t, kx, ky } = this, r = []; for (let l = 0; l < t.linkCount; l++) { let b = max, bf = 0, acc = 0, q = null, br = 0; for (let i = t.ptFirst[l]; i < t.ptFirst[l + 1] - 1; i++) { const ax = (QX + t.px[i] / Q - p[0]) * kx, ay = (QY + t.py[i] / Q - p[1]) * ky, dx = (t.px[i + 1] - t.px[i]) / Q * kx, dy = (t.py[i + 1] - t.py[i]) / Q * ky, L = Math.hypot(dx, dy), f = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (L * L))) : 0, d = Math.hypot(ax + dx * f, ay + dy * f); if (d < b) { b = d; bf = acc + L * f; q = [p[0] + (ax + dx * f) / kx, p[1] + (ay + dy * f) / ky]; br = Math.atan2(dx, dy) / D; } acc += L; } if (q) { const c = t.cls[l], extra = this.isCar ? (c === C.motorway ? 40 : 0) + (t.flags[l] & (FLAG.TUNNEL | FLAG.BRIDGE) ? 25 : 0) + (c >= C.parking_aisle ? 6 : 0) + (t.flags[l] & FLAG.LINK ? 8 : 0) : 0; r.push({ l, f: acc ? Math.min(1, bf / acc) : 0, d: b, key: b + extra, at: q, br }); } }
    r.sort((a, b) => a.key - b.key); return r.filter(x => x.key < r[0].key + 150).slice(0, k);
  }
  ends(h, heading) { const o = []; for (const d of [0, 1]) { const e = this.isCar ? this.edgeAt[2 * h.l + d] : 2 * h.l + d; if (e < 0 || !this.isCar && this.w.cost[e] >= INF) continue; o.push({ e, t: d ? 1 - h.f : h.f, h, turned: heading !== null && Math.abs((h.br + d * 180 - heading + 540) % 360 - 180) > 90 }); } const ok = o.filter(x => !x.turned); return ok.length ? ok : o; }
  /** best path between two sets of snapped places. mult: cost factor per directed edge (alternatives, avoided roads) */
  path(from, to, mult) {
    const car = this.isCar, g = this.car, T = car ? g.turns : null, n = this.states, D0 = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), h = new Heap(), tgt = to[0].h.at, { t, kx, ky } = this, cost = e => (car ? g.edgeMs[e] : this.w.cost[e]) * (mult ? mult[e] : 1), per = this.vmax * 1000, away = 1100;
    const est = s => { const l = this.link(car ? g.stateEdge[s] : s), k = l & 1 ? t.ptFirst[l >> 1] : t.ptFirst[(l >> 1) + 1] - 1; return Math.hypot((QX + t.px[k] / Q - tgt[0]) * kx, (QY + t.py[k] / Q - tgt[1]) * ky) * per; };
    const goal = new Map(); let best = Infinity, end = null; for (const x of to) (goal.get(x.e) || goal.set(x.e, []).get(x.e)).push(x); const slack = Math.max(...to.map(x => Math.hypot((x.h.at[0] - tgt[0]) * kx, (x.h.at[1] - tgt[1]) * ky))) * per;
    const base = Math.min(...to.map(x => x.h.key)), base0 = Math.min(...from.map(x => x.h.key)), arrive = (s, e, c, a, sd) => { for (const x of goal.get(e) || []) { if (x.t < a - 1e-9) continue; const v = c + cost(e) * (x.t - a) + (x.h.key - base) * away / 4; if (v < best) { best = v; end = { s, x, seed: sd }; } } };
    const seed = new Map(); for (const x of from) { const c0 = (x.h.key - base0) * away / 4; arrive(x.e, x.e, c0, x.t, x); const c = c0 + cost(x.e) * (1 - x.t); if (c < D0[x.e]) { D0[x.e] = c; seed.set(x.e, x); h.push(c + est(x.e), x.e); } }
    const done = new Uint8Array(n); while (h.n) { const top = h.k[0], s = h.pop(); if (top - slack >= best) break; if (done[s]) continue; done[s] = 1; const c = D0[s]; // D0 = cost at the END of the state's edge
      const go = (u, w) => { const e = car ? g.stateEdge[u] : u, k = cost(e); if (k >= INF) return; if (goal.has(e)) { const b = best; arrive(u, e, c + w, 0, null); if (best < b) end.via = s; } const v = c + w + k; if (v < D0[u] && !done[u]) { D0[u] = v; prev[u] = s; h.push(v + est(u), u); } };
      if (car) for (let i = T.first[s]; i < T.first[s + 1]; i++) go(T.to[i], T.delay[i] + T.pen[i] * 100); else { const l = s >> 1, v = s & 1 ? t.from[l] : t.to[l]; for (let i = this.first[v]; i < this.first[v + 1]; i++) if (this.out[i] !== (s ^ 1)) go(this.out[i], 0); } }
    if (!end) return null; if (end.seed) return { edges: [end.x.e], states: [], t0: end.seed.t, t1: end.x.t, a: end.seed, b: end.x, cost: best }; const S = [end.s]; let s = end.via; for (;;) { S.push(s); if (prev[s] < 0) break; s = prev[s]; } S.reverse(); const a = seed.get(S[0]); return { edges: S.map(s => car ? g.stateEdge[s] : s), states: S, t0: a.t, t1: end.x.t, a, b: end.x, cost: best };
  }
  /** same shape of answer as core/router.js */
  build(paths, stops) {
    const { t, kx, ky, isCar: car } = this, g = this.car, G = [], legs = [], steps = []; let clock = 0, dist = 0;
    paths.forEach((p, li) => {
      const n = p.edges.length, pos = new Uint32Array(n + 1), segLen = new Float64Array(n), segSec = new Float64Array(n), delay = new Float64Array(n), c0 = clock, d0 = dist, at = li ? G.length - 1 : 0; if (!li) G.push(p.a.h.at); pos[0] = at;
      p.edges.forEach((e, i) => {
        const dl = this.link(e), l = dl >> 1, back = dl & 1, s = t.ptFirst[l], m = t.ptFirst[l + 1] - 1 - s, P = []; for (let k = 0; k <= m; k++) P.push(this.pt(back ? s + m - k : s + k)); const cum = [0]; for (let k = 1; k <= m; k++) cum.push(cum[k - 1] + Math.hypot((P[k][0] - P[k - 1][0]) * kx, (P[k][1] - P[k - 1][1]) * ky)); const L = cum[m], a = i ? 0 : p.t0, b = i === n - 1 ? p.t1 : 1; for (let k = 1; k <= m; k++) if (cum[k] > a * L + .01 && cum[k] < b * L - .01) G.push(P[k]); G.push(i === n - 1 ? p.b.h.at : P[m]);
        pos[i + 1] = G.length - 1; segLen[i] = L * (b - a); dist += segLen[i]; segSec[i] = (car ? g.edgeMs[e] : this.w.ms[e]) / 1000 * (b - a); clock += segSec[i]; if (car && i < n - 1) { const T = g.turns, S = p.states[i]; for (let k = T.first[S]; k < T.first[S + 1]; k++) if (T.to[k] === p.states[i + 1]) { delay[i] = T.delay[k] / 1000; break; } clock += delay[i]; }
      });
      const q = { edges: p.edges, pos, segLen, segSec, delay, geometry: G, leg: li, legCount: paths.length, target: stops[li + 1] }, st = car ? carSteps(this, q) : footSteps(this, q, this.mode); steps.push(...st); legs.push({ distance_m: dist - d0, duration_s: clock - c0, index: at });
    });
    if (G.length === 1) G.push(G[0].slice()); return { mode: this.mode, distance_m: dist, duration_s: clock, duration_typical_s: clock, geometry: G, legs, steps, congestion: car ? [{ from: 0, to: G.length - 1, level: 0 }] : [], summary: '', edges: paths.flatMap(p => p.edges) };
  }
  route(stops, { alternatives = 0, avoid = {}, heading = null } = {}) {
    const max = 2000, hits = stops.map((p, i) => { const h = this.snap(p, max); if (!h.length) throw fail('OFF_NETWORK', 'no road near ' + (i === 0 ? 'the start' : i === stops.length - 1 ? 'the destination' : 'stop ' + i)); return h; }), n = this.isCar ? this.car.edgeCount : this.states;
    let mult = null; if (this.isCar && (avoid.motorway || avoid.toll)) { mult = new Float32Array(n).fill(1); for (let e = 0; e < n; e++) if (avoid.motorway && this.car.edgeClass[e] === C.motorway || avoid.toll && this.car.edgeFlags[e] & FLAG.TOLL) mult[e] = 30; }
    const run = mult => { const P = []; let from = hits[0].flatMap(h => this.ends(h, heading)); for (let i = 1; i < stops.length; i++) { const p = this.path(from, hits[i].flatMap(h => this.ends(h, null)), mult); if (!p) throw fail('NO_ROUTE', 'no way found'); P.push(p); from = this.isCar ? [p.b] : this.ends(p.b.h, null); } return P; };
    const best = run(mult), R = [this.build(best, stops)], km = r => { const m = new Map(); for (const e of r.edges) m.set(this.link(e) >> 1, 1); return m; }, len = this.isCar ? l => this.car.edgeLen[this.edgeAt[2 * l] >= 0 ? this.edgeAt[2 * l] : this.edgeAt[2 * l + 1]] : l => this.ft.g.len[l];
    if (stops.length === 2 && R[0].distance_m > 800) for (let k = 0, m = mult ? mult.slice() : new Float32Array(n).fill(1); k < 4 && R.length <= alternatives; k++) { const last = k ? cand : R[0]; for (const e of last.edges) { m[e] *= 1.45; } var cand = this.build(run(m), stops); const free = R.every(r => { const s = km(r); let both = 0, all = 0; for (const l of km(cand).keys()) { const x = len(l); all += x; if (s.has(l)) both += x; } return both < all * .65; }); if (free && cand.duration_s < R[0].duration_s * 1.4 + 60) R.push(cand); }
    const first = best[0].a.h, last = best.at(-1).b.h, all = [first, ...best.map(p => p.b.h)]; summarize(R); for (const r of R) delete r.edges;
    return { routes: R, snaps: all.map(h => ({ lonlat: h.at, distance_m: h.d })), warnings: all.flatMap((h, i) => h.d > 200 ? [{ code: 'FAR_FROM_ROAD', stop: i, distance_m: h.d, text: `${i === 0 ? 'The start' : i === all.length - 1 ? 'The destination' : 'Stop ' + i} is ${Math.round(h.d / 10) * 10} m from the nearest reachable ${this.isCar ? 'road' : 'path'}` }] : []) };
  }
}
export class LocalRouter {
  /** get(z, x, y) -> tile bytes (ArrayBuffer), already unpacked, or null where there is no tile */
  constructor(get) { this.get = get; this.parts = new Map(); this.regions = new Map(); }
  async part(x, y) { const k = x + '/' + y; let p = this.parts.get(k); if (p) { this.parts.delete(k); this.parts.set(k, p); return p; } p = this.get(Z, x, y).then(b => b ? roadsOf(decodeTile(b), x, y) : { lines: [], names: [], sig: null }); this.parts.set(k, p); p.catch(() => this.parts.delete(k)); if (this.parts.size > 400) this.parts.delete(this.parts.keys().next().value); return p; }
  async region(stops, mode, wider, live, reuse = live) {
    let { tiles } = corridor(stops, mode, wider); if (this.limit) tiles = tiles.filter(([x, y]) => this.limit(x, y)); if (tiles.length > MAXTILES) tiles.length = MAXTILES; const key = mode + tiles.map(t => t.join('.')).sort().join(); let r = this.regions.get(key); if (r) return r;
    // moving a pin inside an area already built must not rebuild it
    if (wider === 1) for (const [, q] of this.regions) if (q.mode === mode && (reuse ? stops.map(p => `${Math.floor(wx(p[0]) / E)}/${Math.floor(wy(p[1]) / E)}`) : tiles.map(t => t.join('/'))).every(t => q.has.has(t))) return q;
    if (live) throw fail('LATER', 'roads not loaded yet'); const parts = new Array(tiles.length); let i = 0; await Promise.all([0, 1, 2, 3].map(async () => { while (i < tiles.length) { const k = i++; parts[k] = await this.part(...tiles[k]); } })); const mid = stops.reduce((s, p) => s + p[1], 0) / stops.length;
    r = new Region(network(mode === 'car' ? parts.map(p => ({ ...p, lines: p.lines.filter(l => l.c <= C.driveway) })) : parts), mode, mid); r.has = new Set(tiles.map(t => t.join('/'))); this.regions.set(key, r); if (this.regions.size > 3) this.regions.delete(this.regions.keys().next().value); return r;
  }
  async route(from, to, o = {}) {
    const mode = o.mode || 'car', stops = [from, ...(o.vias || []), to]; if (!stops.every(p => Array.isArray(p) && p.every(Number.isFinite))) throw fail('OFF_NETWORK', 'bad coordinate'); const { km } = corridor(stops, mode); if (km > MAXKM[mode]) throw fail('TOO_FAR', 'too far', { km, max: MAXKM[mode] });
    const t0 = performance.now(); for (const w of [1, 2.4]) try { const r = await this.region(stops, mode, w, o.live, o.live || o.reuse), t1 = performance.now(), a = r.route(stops, o); return { ...a, ms: performance.now() - t1, buildMs: t1 - t0, tiles: r.has.size, simulated: false, estimated: true }; } catch (e) { if (w > 1 || e.code !== 'NO_ROUTE') throw e; }
  }
}
