// Uses the same spherical radius as core/geo.js (6371008.8 m) and the same local tangent frame.
// Road graph tables shared by the offline pipeline and the browser: packing, edges, legal turns and static turn costs.
// Everything here is deterministic, so turn/state numbering computed at build time and at load time agree.

export const CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'service', 'alley', 'parking_aisle', 'driveway',
  'footway', 'sidewalk', 'crosswalk', 'pedestrian', 'cycleway', 'path', 'steps'];
export const C = Object.fromEntries(CLASSES.map((c, i) => [c, i]));
export const FLAG = { LINK: 1, TOLL: 2, BRIDGE: 4, TUNNEL: 8, PRIVATE: 16, ROUNDABOUT: 32, EXPRESS: 64, INFERRED: 128 };
export const CTL = { NONE: 0, YIELD: 1, STOP: 2, SIGNAL: 3 };
const MPH = 0.44704;
//                    mway trunk prim sec  tert resi uncl livi serv alley aisle drive
const DEFAULT_MPH = [55, 45, 35, 35, 30, 25, 25, 10, 12, 10, 8, 8], LINK_MPH = [40, 35, 25, 25, 25];
const FLOW = [1, .95, .9, .88, .85, .8, .8, .8, .85, .85, .85, .85];   // cruising speed as a share of the limit, before junction delays
const LANES1 = [3, 3, 3, 2, 2, 1, 1, 1, 1, 1, 1, 1], LANES2 = [2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1];   // one-way / each way
export const QX = -81, QY = 25, Q = 1e6;   // stored coordinates: integer micro-degrees from (QX, QY)

export function quantize(t) {
  if (!t.pts) return t;
  const n = t.pts.length, ptFirst = new Uint32Array(n + 1); for (let i = 0; i < n; i++) ptFirst[i + 1] = ptFirst[i] + t.pts[i].length;
  const px = new Int32Array(ptFirst[n]), py = new Int32Array(ptFirst[n]); let k = 0;
  for (const l of t.pts) for (const p of l) { px[k] = Math.round((p[0] - QX) * Q); py[k++] = Math.round((p[1] - QY) * Q); }
  return { ...t, pts: null, ptFirst, px, py };
}
export const lon = v => QX + v / Q, lat = v => QY + v / Q;
const D2 = Math.PI / 180;
// bearings (radians, clockwise from north) ~12 m into the link from its start, and ~12 m before its end; and length in metres
function linkShape(t) {
  const n = t.linkCount, len = new Float32Array(n), b0 = new Float32Array(n), b1 = new Float32Array(n), kx = Math.cos((t.lat0 ?? 25.785) * D2) * D2 / Q * 6371008.8, ky = D2 / Q * 6371008.8;
  const { px, py, ptFirst } = t;
  for (let i = 0; i < n; i++) {
    const s = ptFirst[i], e = ptFirst[i + 1] - 1; let L = 0;
    for (let k = s; k < e; k++) L += Math.hypot((px[k + 1] - px[k]) * kx, (py[k + 1] - py[k]) * ky);
    len[i] = Math.max(L, 0.05);
    let k = s + 1; while (k < e && Math.hypot((px[k] - px[s]) * kx, (py[k] - py[s]) * ky) < 12) k++;
    b0[i] = Math.atan2((px[k] - px[s]) * kx, (py[k] - py[s]) * ky);
    k = e - 1; while (k > s && Math.hypot((px[k] - px[e]) * kx, (py[k] - py[e]) * ky) < 12) k--;
    b1[i] = Math.atan2((px[e] - px[k]) * kx, (py[e] - py[k]) * ky);
  }
  return { len, b0, b1 };
}
export const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a <= -Math.PI) a += 2 * Math.PI; return a; };

export function buildCar(base) {
  const t = quantize(base), { linkCount: L, nodeCount: N } = t, { len, b0, b1 } = linkShape(t);
  let E = 0; for (let i = 0; i < L; i++) E += (t.dirs[i] & 1) + (t.dirs[i] >> 1);
  const g = { base: t, nodeCount: N, edgeCount: E, edgeLink: new Uint32Array(E), edgeFrom: new Uint32Array(E), edgeTo: new Uint32Array(E), edgeLen: new Float32Array(E), edgeSpeed: new Float32Array(E), edgeClass: new Uint8Array(E), edgeFlags: new Uint8Array(E), edgeLanes: new Uint8Array(E), edgeReverse: new Int32Array(E).fill(-1), edgeNameIdx: new Uint16Array(E), edgeRefIdx: new Uint16Array(E), edgeLevel: new Int8Array(E), edgeControl: new Uint8Array(E), nodeSignal: t.nodeSignal, bearIn: new Float32Array(E), bearOut: new Float32Array(E), edgeMs: new Int32Array(E) };
  let e = 0;
  for (let i = 0; i < L; i++) for (let d = 0; d < 2; d++) {
    if (!(t.dirs[i] & (1 << d))) continue;
    const c = t.cls[i], fl = t.flags[i], both = t.dirs[i] === 3, link = fl & FLAG.LINK, lim = (d ? t.sb[i] : t.sf[i]) || (link ? LINK_MPH[c] ?? DEFAULT_MPH[c] : DEFAULT_MPH[c]);
    g.edgeLink[e] = i * 2 + d; g.edgeFrom[e] = d ? t.to[i] : t.from[i]; g.edgeTo[e] = d ? t.from[i] : t.to[i]; g.edgeLen[e] = len[i];
    g.edgeSpeed[e] = lim * MPH * (fl & FLAG.ROUNDABOUT ? Math.min(FLOW[c], 15 / lim) : link ? 0.9 : FLOW[c]); g.edgeClass[e] = c; g.edgeFlags[e] = fl;
    g.edgeLanes[e] = link || fl & FLAG.ROUNDABOUT ? 1 : (both ? LANES2 : LANES1)[c]; g.edgeNameIdx[e] = t.name[i]; g.edgeRefIdx[e] = t.ref[i]; g.edgeLevel[e] = t.level[i]; g.edgeControl[e] = d ? t.ctlB[i] : t.ctlF[i];
    g.bearOut[e] = d ? wrap(b1[i] + Math.PI) : b0[i]; g.bearIn[e] = d ? wrap(b0[i] + Math.PI) : b1[i];
    g.edgeMs[e] = Math.max(1, Math.round(g.edgeLen[e] / g.edgeSpeed[e] * 1000));
    if (d && both) { g.edgeReverse[e] = e - 1; g.edgeReverse[e - 1] = e; }
    e++;
  }
  const fo = g.firstOut = new Uint32Array(N + 1); for (let i = 0; i < E; i++) fo[g.edgeFrom[i] + 1]++; for (let i = 0; i < N; i++) fo[i + 1] += fo[i];
  g.outEdges = new Uint32Array(E); const pos = fo.slice(); for (let i = 0; i < E; i++) g.outEdges[pos[g.edgeFrom[i]]++] = i;
  g.arms = new Uint8Array(N); for (let i = 0; i < L; i++) { g.arms[t.from[i]]++; g.arms[t.to[i]]++; }
  buildTurns(g); return g;
}

// Legal movements as a state graph. State s < edgeCount means "on edge s". Extra states represent being inside a multi-edge
// restriction (no entering A, via B, then C), so those are enforced exactly as well.
function buildTurns(g) {
  const E = g.edgeCount, pair = new Set(), seqs = [], starts = new Map();
  for (const b of g.base.bans) if (b.length === 2) pair.add(b[0] * E + b[1]); else { const r = seqs.push(b) - 1; const a = starts.get(b[0]); if (a) a.push(r * 64); else starts.set(b[0], [r * 64]); }
  g.pairBans = pair; g.seqBans = seqs;
  const { firstOut, outEdges, edgeTo, edgeReverse } = g;
  g.pairNext = e => {        // pairwise-legal successors of an edge; U-turn only where there is no other way on
    const v = edgeTo[e], rev = edgeReverse[e], r = [];
    for (let i = firstOut[v]; i < firstOut[v + 1]; i++) { const f = outEdges[i]; if (f !== rev && !(pair.size && pair.has(e * E + f))) r.push(f); }
    if (!r.length && rev >= 0 && !pair.has(e * E + rev)) r.push(rev);
    return r;
  };
  const stateEdge = [], sets = [], ids = new Map(), extra = new Map();
  for (let e = 0; e < E; e++) { stateEdge.push(e); sets.push(starts.get(e) || null); }
  let cap = E * 4, to = new Uint32Array(cap), n = 0; const first = [0];
  for (let s = 0; s < stateEdge.length; s++) {
    const e = stateEdge[s], set = sets[s];
    for (const f of g.pairNext(e)) {
      let target = f;
      if (set) {
        let ns = null, banned = false;
        for (const x of set) { const r = x >> 6, i = x & 63, q = seqs[r]; if (q[i + 1] !== f) continue; if (i + 2 === q.length) banned = true; else (ns ??= []).push(x + 1); }
        if (banned) continue;
        if (ns) {
          const base = sets[f] && f < E ? sets[f] : null, all = [...new Set([...ns, ...(base || [])])].sort((a, b) => a - b), key = f + ':' + all.join();
          target = ids.get(key); if (target === undefined) { target = stateEdge.length; ids.set(key, target); stateEdge.push(f); sets.push(all); (extra.get(f) || extra.set(f, []).get(f)).push(target); }
        }
      }
      if (n === cap) { cap *= 2; const u = new Uint32Array(cap); u.set(to); to = u; }
      to[n++] = target;
    }
    first.push(n);
  }
  g.stateCount = stateEdge.length; g.stateEdge = Uint32Array.from(stateEdge); g.extraStates = extra;
  const T = g.turns = { first: Uint32Array.from(first), to: to.slice(0, n), delay: new Uint16Array(n), pen: new Uint16Array(n) };   // delay in ms, pen in 1/10 s
  for (let s = 0; s < g.stateCount; s++) for (let i = T.first[s]; i < T.first[s + 1]; i++) { const f = g.stateEdge[T.to[i]], e = g.stateEdge[s]; T.delay[i] = turnDelay(g, e, f); T.pen[i] = turnPenalty(g, e, f); }
}
export const turnAngle = (g, e, f) => g.edgeReverse[e] === f ? Math.PI : wrap(g.bearOut[f] - g.bearIn[e]);   // positive = right
// Expected delay in ms at the junction between e and f (right-hand traffic). Our own round numbers, not calibrated on observations.
export function turnDelay(g, e, f) {
  if (g.edgeReverse[e] === f) return 20000;
  const a = turnAngle(g, e, f) * 180 / Math.PI, ctl = g.edgeControl[e], v = g.edgeTo[e], ce = g.edgeClass[e], cf = g.edgeClass[f], fe = g.edgeFlags[e], ff = g.edgeFlags[f];
  if (g.arms[v] <= 2) return ctl === CTL.SIGNAL ? 5000 : ctl === CTL.STOP ? 3000 : 0;
  const right = a > 40, left = a < -40, major = ce <= C.secondary;
  if (ctl === CTL.SIGNAL) return left ? 24000 : right ? 10000 : major ? 10000 : 15000;
  if (ctl === CTL.STOP) return left ? 9000 : right ? 6000 : 7000;
  if (ctl === CTL.YIELD) return left ? 6000 : 3000;
  if (ce === C.motorway && cf === C.motorway) return 0;
  if (ff & FLAG.ROUNDABOUT) return fe & FLAG.ROUNDABOUT ? 0 : 2500;
  if (fe & FLAG.ROUNDABOUT) return 500;
  const minorIn = ce > cf && ce > C.secondary ? 4000 : 0;
  return left ? 5000 + minorIn + (cf <= C.secondary || major ? 4000 : 0) : right ? 2500 + minorIn : ce > C.tertiary && minorIn && Math.abs(a) > 20 ? 1500 : 0;
}
// Routing-only penalties in 1/10 s (never part of an ETA): private/gated roads only when needed, no short cuts through car parks.
export function turnPenalty(g, e, f) {
  let p = 0; const fe = g.edgeFlags[e], ff = g.edgeFlags[f];
  if (ff & FLAG.PRIVATE && !(fe & FLAG.PRIVATE)) p += 3000;
  if (g.edgeClass[f] >= C.service && g.edgeClass[e] < C.service) p += 100;
  return p;
}
export function stateArcs(g) { const T = g.turns, tail = new Uint32Array(T.to.length); for (let s = 0; s < g.stateCount; s++) tail.fill(s, T.first[s], T.first[s + 1]); return { tail, head: T.to }; }

// ---- walking and cycling: node based, link i gives arcs 2i (from->to) and 2i+1 ----
export function buildFoot(base) { const t = quantize(base), s = linkShape(t); return { base: t, nodeCount: t.nodeCount, linkCount: t.linkCount, len: s.len, b0: s.b0, b1: s.b1 }; }
export function footArcs(t) { const n = t.linkCount, tail = new Uint32Array(2 * n), head = new Uint32Array(2 * n); for (let i = 0; i < n; i++) { tail[2 * i] = head[2 * i + 1] = t.from[i]; head[2 * i] = tail[2 * i + 1] = t.to[i]; } return { tail, head }; }
//                      mway tru  pri  sec  ter  res unc liv srv all ais drv foot side cross ped cyc path steps
const WALK_PREF = [9, 2.2, 1.6, 1.4, 1.2, 1.05, 1.1, 1, 1.05, 1.1, 1.15, 1.2, 1, 1, 1, 1, 1.02, 1.05, 1.15];
const BIKE_MS = [4, 5, 5, 5, 5, 5, 5, 4, 3.6, 3.6, 2.8, 3, 2.8, 2.8, 1.5, 2.2, 5.2, 4, 1];
const BIKE_PREF = [9, 3, 2.2, 1.7, 1.25, 1, 1, 1, 1.15, 1.2, 1.3, 1.3, 1.25, 1.25, 1.1, 1.3, 0.8, 0.95, 5];
// { ms: time per arc, cost: preference-weighted integer cost per arc }; INF where the mode may not go
export function footWeights(g, mode, INF) {
  const t = g.base, n = t.linkCount, ms = new Int32Array(2 * n), cost = new Int32Array(2 * n), bike = mode === 'bike';
  for (let i = 0; i < n; i++) {
    const c = t.cls[i], v = bike ? BIKE_MS[c] : c === C.steps ? 0.7 : 1.35, wait = c === C.crosswalk ? 8000 : 0, time = Math.max(1, Math.round(g.len[i] / v * 1000 + wait)), k = (bike ? BIKE_PREF : WALK_PREF)[c] * (t.flags[i] & FLAG.PRIVATE ? 4 : 1);
    const w = Math.max(1, Math.round(time * k)), d = t.dirs[i];
    ms[2 * i] = ms[2 * i + 1] = time; cost[2 * i] = (bike ? d & 2 : d & 1) ? w : INF; cost[2 * i + 1] = (bike ? d & 4 : d & 1) ? w : INF;
  }
  return { ms, cost };
}

// ---- container: little-endian sections; 'v' = varint, 'z' = zigzag delta varint, otherwise raw typed array ----
const TYPES = { Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array };
function varint(a, delta) { const o = new Uint8Array(a.length * 5); let k = 0, prev = 0; for (let i = 0; i < a.length; i++) { let v = a[i]; if (delta) { const d = v - prev; prev = v; v = d < 0 ? -2 * d - 1 : 2 * d; } while (v > 127) { o[k++] = v & 127 | 128; v = Math.floor(v / 128); } o[k++] = v; } return o.slice(0, k); }
function unvarint(u, n, T, delta) { const o = new T(n); let k = 0, prev = 0; for (let i = 0; i < n; i++) { let v = 0, m = 1, b; do { b = u[k++]; v += (b & 127) * m; m *= 128; } while (b > 127); if (delta) { v = v & 1 ? -(v + 1) / 2 : v / 2; prev += v; o[i] = prev; } else o[i] = v; } return o; }
function topoOut(t) { const n = t.n, deg = new Uint32Array(n), par = new Uint32Array(n), h = new Uint32Array(t.head.length); for (let v = 0; v < n; v++) { deg[v] = t.firstUp[v + 1] - t.firstUp[v]; par[v] = t.parent[v] < 0 ? 0 : t.parent[v] - v; let p = v; for (let a = t.firstUp[v]; a < t.firstUp[v + 1]; a++) { h[a] = t.head[a] - p; p = t.head[a]; } } return { deg, par, h }; }
function topoIn(deg, par, h) { const n = deg.length, firstUp = new Uint32Array(n + 1), parent = new Int32Array(n); let a = 0; for (let v = 0; v < n; v++) { let p = v; for (const e = a + deg[v]; a < e; a++) p = h[a] += p; firstUp[v + 1] = a; parent[v] = par[v] ? v + par[v] : -1; } return { n, firstUp, head: h, parent }; }
const CAR = [['from', 'z'], ['to', 'z'], ['cls'], ['flags'], ['level'], ['name'], ['ref'], ['dirs'], ['sf'], ['sb'], ['ctlF'], ['ctlB'], ['nodeSignal']], FOOT = [['from', 'z'], ['to', 'z'], ['cls'], ['flags'], ['level'], ['name'], ['dirs']];
export function writePack(d) {
  const parts = [], sections = {}; let off = 0;
  const put = (k, a, enc) => { const T = a.constructor.name, b = enc ? varint(a, enc === 'z') : new Uint8Array(a.buffer, a.byteOffset, a.byteLength); sections[k] = { t: T, enc: enc || 'raw', n: a.length, off, bytes: b.length }; parts.push(b); off += b.length; const pad = -off & 3; if (pad) { parts.push(new Uint8Array(pad)); off += pad; } };
  const geo = (k, t) => { const cnt = new Uint32Array(t.linkCount); for (let i = 0; i < t.linkCount; i++) cnt[i] = t.ptFirst[i + 1] - t.ptFirst[i]; put(k + '.pn', cnt, 'v'); put(k + '.px', t.px, 'z'); put(k + '.py', t.py, 'z'); };
  const topo = (k, t) => { const o = topoOut(t); put(k + '.deg', o.deg, 'v'); put(k + '.par', o.par, 'v'); put(k + '.head', o.h, 'v'); };
  const car = quantize(d.car), foot = quantize(d.foot);
  for (const [f, e] of CAR) put('car.' + f, car[f], e); for (const [f, e] of FOOT) put('foot.' + f, foot[f], e);
  geo('car', car); geo('foot', foot); const bans = Uint32Array.from(car.bans.flatMap(b => [b.length, ...b])); put('car.bans', bans, 'v');
  put('car.rank', d.carRank, 'v'); topo('carT', d.carTopo); put('foot.rank', d.footRank, 'v'); topo('footT', d.footTopo);
  const bin = new Uint8Array(off); let p = 0; for (const b of parts) { bin.set(b, p); p += b.length; }
  return { bin, meta: { version: 1, carNodes: car.nodeCount, carLinks: car.linkCount, footNodes: foot.nodeCount, footLinks: foot.linkCount, sections } };
}
export function readPack(buf, meta) {
  const get = k => { const s = meta.sections[k], T = TYPES[s.t]; return s.enc === 'raw' ? new T(buf, s.off, s.n) : unvarint(new Uint8Array(buf, s.off, s.bytes), s.n, T, s.enc === 'z'); };
  const geo = (k, t) => { const c = get(k + '.pn'), f = t.ptFirst = new Uint32Array(c.length + 1); for (let i = 0; i < c.length; i++) f[i + 1] = f[i] + c[i]; t.px = get(k + '.px'); t.py = get(k + '.py'); };
  const car = { nodeCount: meta.carNodes, linkCount: meta.carLinks }; for (const [f] of CAR) car[f] = get('car.' + f); geo('car', car);
  const b = get('car.bans'); car.bans = []; for (let i = 0; i < b.length; i += b[i] + 1) car.bans.push(Array.from(b.subarray(i + 1, i + 1 + b[i])));
  return { car, carRank: get('car.rank'), carTopo: topoIn(get('carT.deg'), get('carT.par'), get('carT.head')),
    foot: () => { const foot = { nodeCount: meta.footNodes, linkCount: meta.footLinks }; for (const [f] of FOOT) foot[f] = get('foot.' + f); geo('foot', foot); return { foot, footRank: get('foot.rank'), footTopo: topoIn(get('footT.deg'), get('footT.par'), get('footT.head')) }; } };
}
