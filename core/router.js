// Routing engine. Car: edge-based Customizable Contraction Hierarchy (turn restrictions + turn costs are exact, live traffic is
// a re-customization). Walk/bike: node-based CCH over one shared topology. Runs in Node, on the main thread or in a worker.
import { loadBin, loadJSON } from './load.js';
import { toLocal, fromLocal, haversine } from './geo.js';
import { encode } from './polyline.js';
import { CCH, INF } from './cch.js';
import { CLASSES, C, FLAG, readPack, buildCar, buildFoot, footArcs, footWeights, stateArcs, lon, lat, QX, QY, Q } from './roadgraph.js';
import { carSteps, footSteps, roadLabel, summarize } from './directions.js';
import { TrafficProfile } from './traffic.js';

export class RouteError extends Error { constructor(code, msg) { super(msg || code); this.name = 'RouteError'; this.code = code; } }
const now = () => performance.now();
const KX = (toLocal(1, 0)[0] - toLocal(0, 0)[0]) / Q, KY = (toLocal(0, 1)[1] - toLocal(0, 0)[1]) / Q, [OX, OY] = toLocal(QX, QY);
const AVOID = 30;     // avoided roads cost 30x: used only if there is no reasonable other way

class Grid {          // spatial hash of link geometry, cell size in stored units
  constructor(t, size = 120) {
    this.t = t; const cx = this.cx = size / KX, cy = this.cy = size / KY; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < t.px.length; i++) { const x = t.px[i], y = t.py[i]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    this.x0 = x0; this.y0 = y0; const W = this.W = Math.floor((x1 - x0) / cx) + 1, H = this.H = Math.floor((y1 - y0) / cy) + 1;
    const visit = fn => { for (let l = 0; l < t.linkCount; l++) for (let k = t.ptFirst[l]; k < t.ptFirst[l + 1] - 1; k++) { const ax = t.px[k], ay = t.py[k], bx = t.px[k + 1], by = t.py[k + 1]; const gx0 = Math.floor((Math.min(ax, bx) - x0) / cx), gx1 = Math.floor((Math.max(ax, bx) - x0) / cx), gy0 = Math.floor((Math.min(ay, by) - y0) / cy), gy1 = Math.floor((Math.max(ay, by) - y0) / cy); for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) fn(gy * W + gx, l); } };
    const last = new Int32Array(W * H).fill(-1), first = this.first = new Uint32Array(W * H + 1);
    visit((c, l) => { if (last[c] !== l) { last[c] = l; first[c + 1]++; } }); for (let i = 0; i < W * H; i++) first[i + 1] += first[i];
    const pos = first.slice(), items = this.items = new Uint32Array(first[W * H]); last.fill(-1); visit((c, l) => { if (last[c] !== l) { last[c] = l; items[pos[c]++] = l; } });
    this.stamp = new Uint32Array(t.linkCount); this.tick = 0; this.size = size;
  }
  // k nearest links (by dist + extra(link)) within maxDist
  near(x, y, maxDist, accept, extra, k = 1) {
    const { t, x0, y0, cx, cy, W, H, first, items, stamp } = this, tick = ++this.tick, gx = Math.floor((x - x0) / cx), gy = Math.floor((y - y0) / cy), res = [], R = Math.ceil(maxDist / this.size) + 1;
    for (let r = 0; r <= R; r++) {
      if (res.length >= k && res[k - 1].key < (r - 1) * this.size) break;
      for (let j = gy - r; j <= gy + r; j++) { if (j < 0 || j >= H) continue; const edge = j === gy - r || j === gy + r; for (let i = gx - r; i <= gx + r; i += edge ? 1 : 2 * r || 1) { if (i < 0 || i >= W) continue; for (let q = first[j * W + i], qe = first[j * W + i + 1]; q < qe; q++) {
        const l = items[q]; if (stamp[l] === tick) continue; stamp[l] = tick; if (!accept(l)) continue;
        const h = project(t, l, x, y); if (h.dist > maxDist) continue; h.key = h.dist + (extra ? extra(l) : 0);
        let p = res.length; while (p > 0 && res[p - 1].key > h.key) p--; if (p < k) { res.splice(p, 0, h); if (res.length > k) res.pop(); }
      } } }
    }
    return res;
  }
}
function project(t, l, x, y) {     // nearest point of a link: distance, metres along, fraction, bearing
  let best = Infinity, ba = 0, bx = 0, by = 0, brg = 0, acc = 0;
  for (let k = t.ptFirst[l]; k < t.ptFirst[l + 1] - 1; k++) {
    const ax = t.px[k], ay = t.py[k], dx = (t.px[k + 1] - ax) * KX, dy = (t.py[k + 1] - ay) * KY, L = Math.hypot(dx, dy), ex = (x - ax) * KX, ey = (y - ay) * KY;
    const f = L ? Math.max(0, Math.min(1, (ex * dx + ey * dy) / (L * L))) : 0, d = Math.hypot(ex - dx * f, ey - dy * f);
    if (d < best) { best = d; ba = acc + L * f; bx = ax + dx * f / KX; by = ay + dy * f / KY; brg = Math.atan2(dx, dy); }
    acc += L;
  }
  return { link: l, dist: best, t: acc ? Math.min(1, ba / acc) : 0, x: bx, y: by, bearing: brg };
}
const deg = r => ((r * 180 / Math.PI) % 360 + 360) % 360;

export class Router {
  static async load(path = 'graph') {
    const t0 = now(), [meta, bin] = await Promise.all([loadJSON(path + '.json'), loadBin(path + '.bin')]), t1 = now();
    const r = new Router(meta, bin); r.timing.fetch = t1 - t0; return r;
  }
  constructor(meta, bin) {
    const t0 = now(), p = readPack(bin, meta); this.meta = meta; this.names = meta.names; this._footPack = p.foot;
    const g = this.car = buildCar(p.car), t1 = now();
    this.rank = p.carRank; this.stateOf = new Uint32Array(g.stateCount); for (let s = 0; s < g.stateCount; s++) this.stateOf[p.carRank[s]] = s;
    this.cch = new CCH(p.carTopo); const a = this.arcs = stateArcs(g);
    const tl = Uint32Array.from(a.tail, s => p.carRank[s]), hd = Uint32Array.from(a.head, s => p.carRank[s]); this.slot = this.cch.slots(tl, hd);
    this.traffic = null; this.metrics = new Map(); this.profile = new TrafficProfile(g); const t2 = now();
    this.metric('live'); this.timing = { graph: t1 - t0, topology: t2 - t1, customize: now() - t2, fetch: 0 };
  }
  // ---- metrics ----
  _customize(mult, avoid = {}, reuse) {
    const g = this.car, E = g.edgeCount, ec = new Int32Array(E), T = g.turns, n = T.to.length, w = new Int32Array(n);
    for (let e = 0; e < E; e++) {
      let m = mult ? mult[e] : 1; if (!(m > 0) || m === Infinity) { ec[e] = INF; continue; }
      if (avoid.motorway && g.edgeClass[e] === C.motorway || avoid.toll && g.edgeFlags[e] & FLAG.TOLL) m *= AVOID;
      ec[e] = Math.min(1e8, Math.max(1, Math.round(g.edgeMs[e] * m)));
    }
    for (let s = 0; s < g.stateCount; s++) { const c = ec[g.stateEdge[s]]; for (let i = T.first[s]; i < T.first[s + 1]; i++) w[i] = c === INF ? INF : c + T.delay[i] + T.pen[i] * 100; }
    return { w: this.cch.customize(this.slot, w, reuse), ec, mult };
  }
  metric(kind, avoid = {}, date = null) {
    const key = `${kind}|${avoid.motorway ? 1 : 0}${avoid.toll ? 1 : 0}|${date ? this.profile.bucketKey(date) : ''}`; let m = this.metrics.get(key);
    if (m) { this.metrics.delete(key); this.metrics.set(key, m); return m; }
    let reuse; if (this.metrics.size >= 4) for (const [k, v] of this.metrics) if (k !== 'live|00|') { this.metrics.delete(k); reuse = v.w; break; }
    m = this._customize(date ? this.trafficAt(date) : this.traffic, avoid, reuse); this.metrics.set(key, m); return m;
  }
  /** Multiply edge times: Float32Array per edge, fn(edge)->factor, or null for free flow. Infinity (or <= 0) closes an edge. Returns ms. */
  setTraffic(x) {
    const t0 = now(), E = this.car.edgeCount;
    if (typeof x === 'function') { const a = new Float32Array(E); for (let e = 0; e < E; e++) a[e] = x(e); x = a; }
    if (x && x.length !== E) throw new RangeError(`traffic needs ${E} values`);
    this.traffic = x ? Float32Array.from(x) : null;
    const old = this.metrics.get('live|00|'); for (const k of [...this.metrics.keys()]) if (k.startsWith('live')) this.metrics.delete(k);
    this.metrics.set('live|00|', this._customize(this.traffic, {}, old?.w)); return now() - t0;
  }
  /** SIMULATED time-of-day congestion (deterministic, invented shape, not observed data). Float32Array of factors >= 1. */
  trafficAt(date) { return this.profile.at(date); }

  // ---- foot/bike, prepared on first use ----
  _foot() {
    if (this.ft) return this.ft; const p = this._footPack(), g = buildFoot(p.foot), cch = new CCH(p.footTopo), a = footArcs(p.foot), rank = p.footRank, slot = cch.slots(Uint32Array.from(a.tail, v => rank[v]), Uint32Array.from(a.head, v => rank[v]));
    const nodeOf = new Uint32Array(g.nodeCount); for (let v = 0; v < g.nodeCount; v++) nodeOf[rank[v]] = v;
    const deg = new Uint32Array(g.nodeCount + 1); for (const v of a.tail) deg[v + 1]++; for (let i = 0; i < g.nodeCount; i++) deg[i + 1] += deg[i]; const out = new Uint32Array(a.tail.length), pos = deg.slice(); a.tail.forEach((v, i) => { out[pos[v]++] = i; });
    return this.ft = { g, cch, rank, slot, nodeOf, tail: a.tail, head: a.head, first: deg, out, metrics: {} };
  }
  _footMetric(mode) { const f = this._foot(); return f.metrics[mode] ??= (() => { const w = footWeights(f.g, mode, INF); return { ...w, w: f.cch.customize(f.slot, w.cost) }; })(); }

  // ---- snapping ----
  _tables(mode) { if (mode === 'car') { const t = this.car.base; return { t, grid: this.grid ??= new Grid(t), bits: 3 }; } if (mode !== 'walk' && mode !== 'bike') throw new RouteError('BAD_MODE', `unknown mode ${mode}`); const f = this._foot(); return { t: f.g.base, grid: f.grid ??= new Grid(f.g.base), bits: mode === 'bike' ? 6 : 1 }; }
  /** k nearest link hits; car hits carry directed edges [{edge,t}] */
  snapAll(p, { mode = 'car', maxDist = 400, k = 1, closed = null } = {}) {
    if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) throw new RouteError('OFF_NETWORK', 'bad coordinate');
    const { t, grid, bits } = this._tables(mode), x = (p[0] - QX) * Q, y = (p[1] - QY) * Q, car = mode === 'car';
    if (car && !this.linkEdge) { const a = this.linkEdge = new Int32Array(2 * t.linkCount).fill(-1); this.car.edgeLink.forEach((v, e) => { a[v] = e; }); }
    const open = l => { if (!(t.dirs[l] & bits)) return false; if (!closed) return true; const a = this.linkEdge[2 * l], b = this.linkEdge[2 * l + 1]; return a >= 0 && closed[a] < INF || b >= 0 && closed[b] < INF; };
    const extra = l => car ? (t.cls[l] === C.motorway ? 40 : 0) + (t.flags[l] & FLAG.TUNNEL ? 40 : 0) + (t.level[l] > 0 ? 12 : 0) + (t.cls[l] >= C.parking_aisle ? 4 : 0) + (t.flags[l] & FLAG.LINK ? 5 : 0) : t.cls[l] < C.residential ? 6 : 0;
    return grid.near(x, y, maxDist, open, extra, k).map(h => {
      const dirs = []; if (car) for (let d = 0; d < 2; d++) { const e = this.linkEdge[2 * h.link + d]; if (e >= 0 && !(closed && closed[e] >= INF)) dirs.push({ edge: e, t: d ? 1 - h.t : h.t }); } else { if (t.dirs[h.link] & (mode === 'bike' ? 2 : 1)) dirs.push({ edge: 2 * h.link, t: h.t }); if (t.dirs[h.link] & (mode === 'bike' ? 4 : 1)) dirs.push({ edge: 2 * h.link + 1, t: 1 - h.t }); }
      return { link: h.link, frac: h.t, dist: h.dist, lonlat: [QX + h.x / Q, QY + h.y / Q], brg: h.bearing, dirs };
    });
  }
  snap(p, { mode = 'car', maxDist = 400 } = {}) {
    const h = this.snapAll(p, { mode, maxDist })[0]; if (!h) return null; const d = h.dirs[0], { t } = this._tables(mode);
    const back = mode === 'car' ? this.car.edgeLink[d.edge] & 1 : d.edge & 1;
    return { edge: d.edge, t: d.t, lonlat: h.lonlat, dist: h.dist, bearing: deg(h.brg + (back ? Math.PI : 0)), name: this.names[t.name[h.link]] || (t.ref ? this.names[t.ref[h.link]] : '') || '', class: CLASSES[t.cls[h.link]], edges: h.dirs };
  }

  // ---- car query between directed positions ----
  // from/to: [{edge,t}] ; returns {cost, edges, t0, t1} plus alternatives' raw paths if asked
  _carQuery(m, from, to, alternatives = 0) {
    const g = this.car, T = g.turns, R = this.rank, ec = m.ec, src = [], sc = [], sFrom = [], dst = [], dc = [], dTo = [];
    let direct = null;
    for (const a of from) {
      if (ec[a.edge] >= INF) continue; const c = Math.round((1 - a.t) * ec[a.edge]);
      for (const b of to) if (a.edge === b.edge && b.t >= a.t) { const d = Math.round((b.t - a.t) * ec[a.edge]); if (!direct || d < direct.cost) direct = { cost: d, edges: [a.edge], t0: a.t, t1: b.t }; }
      for (let i = T.first[a.edge]; i < T.first[a.edge + 1]; i++) { const r = R[T.to[i]], w = c + T.delay[i] + T.pen[i] * 100, j = src.indexOf(r); if (j < 0) { src.push(r); sc.push(w); sFrom.push(a); } else if (w < sc[j]) { sc[j] = w; sFrom[j] = a; } }
    }
    for (const b of to) { if (ec[b.edge] >= INF) continue; const c = Math.round(b.t * ec[b.edge]); for (const s of [b.edge, ...(g.extraStates.get(b.edge) || [])]) { dst.push(R[s]); dc.push(c); dTo.push(b); } }
    if (!src.length || !dst.length) return direct ? { best: direct, alts: [] } : null;
    const q = this.cch.query(m.w, src, sc, dst, dc, alternatives ? 1.25 : 0);
    const wrapPath = (cost, ranks) => { const st = ranks.map(r => this.stateOf[r]), a = sFrom[src.indexOf(ranks[0])], b = dTo[dst.indexOf(ranks.at(-1))]; return { cost, states: st, edges: [a.edge, ...st.map(s => g.stateEdge[s])], t0: a.t, t1: b.t }; };
    if (!q) return direct ? { best: direct, alts: [] } : null;
    if (!alternatives) { const p = wrapPath(q.cost, q.ranks); return { best: direct && direct.cost <= p.cost ? direct : p, alts: [] }; }
    const best = wrapPath(q.cost, q.path(q.meet));
    if (direct && direct.cost <= best.cost) { this.cch.release(); return { best: direct, alts: [] }; }
    // via-vertex candidates: every vertex settled from both sides (Abraham et al. admissibility: limited sharing, stretch, local optimality)
    const c = []; for (let i = 0; i < q.cand.length; i += 2) if (q.cand[i + 1] <= q.cost * 1.25) c.push([q.cand[i], q.cand[i + 1]]);
    c.sort((a, b) => a[1] - b[1]); const raw = [], onPath = new Set(best.states); let tried = 0, lastKey = '';
    for (const [v, cost] of c) { const s = this.stateOf[v]; if (onPath.has(s)) continue; if (tried++ > 40) break; const ranks = q.path(v); for (const r of ranks) onPath.add(this.stateOf[r]); raw.push({ v, ...wrapPath(cost, ranks) }); }
    this.cch.release(); const chosen = [best];
    for (const a of raw) { if (chosen.length > alternatives) break; if (this._admissible(m, a, chosen)) chosen.push(a); }
    return { best, alts: chosen.slice(1) };
  }
  _arcCost(m, s, t) { const T = this.car.turns; for (let i = T.first[s]; i < T.first[s + 1]; i++) if (T.to[i] === t) return m.ec[this.car.stateEdge[s]] + T.delay[i] + T.pen[i] * 100; return INF; }
  _admissible(m, a, chosen) {
    const g = this.car, seen = new Set(); for (const e of a.edges.slice(0, -1)) { const v = g.edgeTo[e]; if (seen.has(v)) return false; seen.add(v); if (g.edgeReverse[e] >= 0 && a.edges.includes(g.edgeReverse[e])) return false; }
    let total = 0; for (const e of a.edges) total += m.ec[e];
    for (const b of chosen) { const S = new Set(b.edges); let sh = 0; for (const e of a.edges) if (S.has(e)) sh += m.ec[e]; if (sh > 0.7 * Math.min(total, b.edges.reduce((x, e) => x + m.ec[e], 0))) return false; }
    const S = new Set(chosen[0].edges); let det = 0; for (const e of a.edges) if (!S.has(e)) det += m.ec[e];
    const T = 0.25 * det, k = a.states.indexOf(this.stateOf[a.v]); let i = k, j = k, c = 0, d = 0;
    while (i > 0 && c < T) { c += this._arcCost(m, a.states[i - 1], a.states[i]); i--; } while (j < a.states.length - 1 && d < T) { d += this._arcCost(m, a.states[j], a.states[j + 1]); j++; }
    return i === j || this.cch.distance(m.w, [this.rank[a.states[i]]], [0], [this.rank[a.states[j]]], [0]) >= c + d;
  }
  _footQuery(mode, a, b) {
    const f = this._foot(), m = this._footMetric(mode), src = [], sc = [], dst = [], dc = [], sf = [], dt = []; let direct = null;
    for (const p of a) { for (const q of b) if (p.edge === q.edge && q.t >= p.t) { const c = Math.round((q.t - p.t) * m.cost[p.edge]); if (!direct || c < direct.cost) direct = { cost: c, edges: [p.edge], t0: p.t, t1: q.t }; } const r = f.rank[f.head[p.edge]], c = Math.round((1 - p.t) * m.cost[p.edge]), j = src.indexOf(r); if (j < 0) { src.push(r); sc.push(c); sf.push(p); } else if (c < sc[j]) { sc[j] = c; sf[j] = p; } }
    for (const q of b) { const r = f.rank[f.tail[q.edge]], c = Math.round(q.t * m.cost[q.edge]), j = dst.indexOf(r); if (j < 0) { dst.push(r); dc.push(c); dt.push(q); } else if (c < dc[j]) { dc[j] = c; dt[j] = q; } }
    const q = f.cch.query(m.w, src, sc, dst, dc); if (!q || direct && direct.cost <= q.cost) return direct ? { best: direct, alts: [] } : null;
    const s = sf[src.indexOf(q.ranks[0])], e = dt[dst.indexOf(q.ranks.at(-1))], edges = [s.edge];
    for (let i = 1; i < q.ranks.length; i++) { const u = f.nodeOf[q.ranks[i - 1]], v = f.nodeOf[q.ranks[i]]; let be = -1; for (let k = f.first[u]; k < f.first[u + 1]; k++) { const x = f.out[k]; if (f.head[x] === v && m.cost[x] < INF && (be < 0 || m.cost[x] < m.cost[be])) be = x; } edges.push(be); }
    edges.push(e.edge); return { best: { cost: q.cost, edges, t0: s.t, t1: e.t }, alts: [] };
  }

  // ---- public routing ----
  route(from, to, opts = {}) {
    const t0 = now(), { mode = 'car', alternatives = 0, avoid = {}, vias = [], depart = null, heading = null, maxSnap = 1500, trafficModel = null } = opts;
    if (depart && !(depart instanceof Date && !isNaN(depart))) throw new RouteError('BAD_DATE', 'depart must be a valid Date or null');
    const car = mode === 'car', m = car ? this.metric(depart ? 'date' : 'live', avoid, depart) : null, stops = [from, ...vias, to];
    const hits = stops.map((p, i) => { const h = this.snapAll(p, { mode, maxDist: maxSnap, closed: m?.ec })[0]; if (!h) throw new RouteError('OFF_NETWORK', `no ${mode} road within ${maxSnap} m of ${i === 0 ? 'the start' : i === stops.length - 1 ? 'the destination' : 'stop ' + i}`); return h; });
    const legs = []; let alts = [], dirs = hits[0].dirs;
    if (heading !== null && dirs.length > 1) { const ok = dirs.filter(d => { const b = deg(hits[0].brg + ((car ? this.car.edgeLink[d.edge] : d.edge) & 1 ? Math.PI : 0)); return Math.abs((b - heading + 540) % 360 - 180) < 90; }); if (ok.length) dirs = ok; }
    for (let i = 1; i < stops.length; i++) {
      const single = stops.length === 2, r = car ? this._carQuery(m, dirs, hits[i].dirs, single ? alternatives : 0) : this._footQuery(mode, dirs, hits[i].dirs);
      if (!r) throw new RouteError('NO_ROUTE', `no ${mode} route found`);
      legs.push(r.best); if (single) alts = r.alts;
      if (car) dirs = [{ edge: r.best.edges.at(-1), t: r.best.t1 }]; else dirs = hits[i].dirs;     // drive on after a stop, no mid-block U-turn
    }
    const ctx = { mode, depart, trafficModel, mult: m?.mult, stops, hits };
    const routes = [this._build(legs, ctx), ...alts.map(a => this._build([a], ctx))];
    summarize(routes);
    // where each stop really met the network; a far one (water, an island without a road link) is said aloud instead of silently moved
    const snaps = hits.map((h, i) => ({ lonlat: h.lonlat, distance_m: haversine(stops[i], h.lonlat) })), what = i => i === 0 ? 'The start' : i === stops.length - 1 ? 'The destination' : `Stop ${i}`;
    const warnings = snaps.flatMap((s, i) => s.distance_m > 200 ? [{ code: 'FAR_FROM_ROAD', stop: i, distance_m: s.distance_m, text: `${what(i)} is ${Math.round(s.distance_m / 10) * 10} m from the nearest reachable ${car ? 'road' : 'path'}` }] : []);
    return { routes, ms: now() - t0, simulated: car && !!depart, snaps, warnings };
  }
  // cost only: used by benchmarks, tests and the game when no geometry is needed
  cost(from, to, { mode = 'car' } = {}) { const a = this.snapAll(from, { mode })[0], b = this.snapAll(to, { mode })[0]; if (!a || !b) return Infinity; const r = mode === 'car' ? this._carQuery(this.metric('live'), a.dirs, b.dirs) : this._footQuery(mode, a.dirs, b.dirs); return r ? r.best.cost : Infinity; }

  _build(legPaths, ctx) {
    const car = ctx.mode === 'car', g = car ? this.car : this._foot().g, t = g.base, geometry = [], congestion = [], legs = [], steps = []; let clock = 0, typical = 0, dist = 0;
    const fm = car ? null : this._footMetric(ctx.mode), eta = car ? this._etaModel(ctx) : null;
    legPaths.forEach((p, li) => {
      const n = p.edges.length, pos = new Uint32Array(n + 1), segLen = new Float64Array(n), segSec = new Float64Array(n), delay = new Float64Array(n), c0 = clock, y0 = typical, d0 = dist, at = li ? geometry.length - 1 : 0;
      if (!li) geometry.push(this._pointOn(t, car ? g.edgeLink[p.edges[0]] : p.edges[0], p.t0)); pos[0] = at;
      for (let i = 0; i < n; i++) {
        const e = p.edges[i], a = i ? 0 : p.t0, b = i === n - 1 ? p.t1 : 1, link = car ? g.edgeLink[e] : e, L = (car ? g.edgeLen[e] : g.len[e >> 1]) * (b - a);
        this._append(t, link, a, b, geometry); pos[i + 1] = geometry.length - 1; segLen[i] = L; dist += L;
        if (car) {
          const free = g.edgeMs[e] / 1000 * (b - a), sec = eta(e, free, clock); segSec[i] = sec; clock += sec; typical += free;
          if (i < n - 1) { const d = this._turnDelay(p, i) / 1000; delay[i] = d; clock += d; typical += d; }
          const r = free > 0 ? sec / free : 1, level = r < 1.25 ? 0 : r < 1.6 ? 1 : r < 2.3 ? 2 : 3; if (pos[i + 1] > pos[i]) { const c = congestion.at(-1); if (c && c.level === level) c.to = pos[i + 1]; else congestion.push({ from: pos[i], to: pos[i + 1], level }); }
        } else { const sec = fm.ms[e] / 1000 * (b - a); segSec[i] = sec; clock += sec; typical += sec; }
      }
      const path = { ...p, pos, segLen, segSec, delay, geometry, leg: li, legCount: legPaths.length, target: ctx.stops[li + 1], snapped: ctx.hits[li + 1] };
      const st = car ? carSteps(this, path) : footSteps(this, path, ctx.mode); steps.push(...st);
      legs.push({ distance_m: dist - d0, duration_s: clock - c0, duration_typical_s: typical - y0, start: geometry[at], end: geometry.at(-1), index: at, steps: st });
    });
    if (geometry.length === 1) geometry.push(geometry[0].slice()); if (car && !congestion.length) congestion.push({ from: 0, to: geometry.length - 1, level: 0 });
    if (car) congestion.at(-1).to = geometry.length - 1;
    const r = { distance_m: dist, duration_s: clock, duration_typical_s: typical, geometry, polyline: encode(geometry.map(p => [p[1], p[0]])), summary: '', legs, steps, congestion, mode: ctx.mode };
    Object.defineProperty(r, 'path', { value: legPaths, enumerable: false }); return r;
  }
  _turnDelay(p, i) { const T = this.car.turns, s = i ? p.states[i - 1] : p.edges[0], to = p.states[i]; for (let k = T.first[s]; k < T.first[s + 1]; k++) if (T.to[k] === to) return T.delay[k]; return 0; }
  // seconds to drive an edge portion entered `clock` seconds after departure: speeds follow the profile as time passes (piecewise constant, FIFO)
  _etaModel(ctx) {
    if (!ctx.depart) { const m = ctx.mult; return (e, free) => free * (m ? m[e] : 1); }
    const B = this.profile.bucketMs, t0 = ctx.depart.getTime(), cache = new Map(), model = ctx.trafficModel;
    const mult = (e, k) => { if (!model) { let c = cache.get(k); if (!c) cache.set(k, c = this.profile.curve(new Date(k * B))); return this.profile.factor(e, c); } let a = cache.get(k); if (!a) cache.set(k, a = model(new Date(k * B))); return typeof a === 'function' ? a(e) : a[e]; };
    return (e, free, clock) => { let left = free, t = t0 + clock * 1000, spent = 0; for (let g = 0; g < 500 && left > 1e-9; g++) { const k = Math.floor(t / B), room = ((k + 1) * B - t) / 1000, f = mult(e, k), need = left * f; if (need <= room) return spent + need; spent += room; left -= room / f; t = (k + 1) * B; } return spent; };
  }
  _pointOn(t, dl, f) { const l = dl >> 1; if (dl & 1) f = 1 - f; const s = t.ptFirst[l], e = t.ptFirst[l + 1] - 1; let L = 0; for (let k = s; k < e; k++) L += Math.hypot((t.px[k + 1] - t.px[k]) * KX, (t.py[k + 1] - t.py[k]) * KY); let r = L * f; for (let k = s; k < e; k++) { const d = Math.hypot((t.px[k + 1] - t.px[k]) * KX, (t.py[k + 1] - t.py[k]) * KY); if (r <= d || k === e - 1) { const q = d ? Math.min(1, r / d) : 0; return [lon(t.px[k] + (t.px[k + 1] - t.px[k]) * q), lat(t.py[k] + (t.py[k + 1] - t.py[k]) * q)]; } r -= d; } return [lon(t.px[s]), lat(t.py[s])]; }
  _append(t, dl, a, b, out) {       // points of a directed link portion after its first point
    const l = dl >> 1, back = dl & 1, s = t.ptFirst[l], e = t.ptFirst[l + 1] - 1, n = e - s, at = i => back ? e - i : s + i; let L = 0; const full = a === 0 && b === 1;
    if (full) { for (let i = 1; i <= n; i++) out.push([lon(t.px[at(i)]), lat(t.py[at(i)])]); return; }
    const cum = [0]; for (let i = 1; i <= n; i++) { const p = at(i - 1), q = at(i); L += Math.hypot((t.px[q] - t.px[p]) * KX, (t.py[q] - t.py[p]) * KY); cum.push(L); }
    for (let i = 1; i < n; i++) if (cum[i] > a * L + 1e-6 && cum[i] < b * L - 1e-6) out.push([lon(t.px[at(i)]), lat(t.py[at(i)])]);
    out.push(this._pointOn(t, dl, b));
  }
  /** Edges reachable within `seconds` of driving under current traffic: [{edge, enter_s, reach}] with reach = driven share 0..1. */
  isochrone(from, seconds) {
    const g = this.car, T = g.turns, m = this.metric('live'), h = this.snapAll(from, { closed: m.ec })[0]; if (!h) throw new RouteError('OFF_NETWORK'); const lim = seconds * 1000, best = new Map(), D = new Map(), heap = new Heap();
    const reach = (e, t, a) => { const r = Math.min(1, a + (lim - t) / m.ec[e]), o = best.get(e); if (!o || o.reach < r) best.set(e, { edge: e, enter_s: t / 1000, from: a, reach: r }); };
    const relax = (s, end) => { for (let i = T.first[s]; i < T.first[s + 1]; i++) { const u = T.to[i], d = end + T.delay[i]; if (m.ec[g.stateEdge[u]] < INF && d < lim && d < (D.get(u) ?? INF)) { D.set(u, d); heap.push(d, u); } } };
    for (const a of h.dirs) { reach(a.edge, 0, a.t); const end = (1 - a.t) * m.ec[a.edge]; if (end < lim) relax(a.edge, end); }
    while (heap.n) { const d = heap.top(), s = heap.pop(); if (d > D.get(s)) continue; const e = g.stateEdge[s]; reach(e, d, 0); if (d + m.ec[e] < lim) relax(s, d + m.ec[e]); }
    return [...best.values()];
  }
  roadName(e) { return roadLabel(this, e); }
  // ---- read-only view for the game ----
  // allowedNext() knows every pairwise rule (one-way, banned turns, U-turns) but not bans over three roads ("no left after coming from X"); routes do honour those.
  get graph() {
    if (this._graph) return this._graph; const g = this.car, t = g.base, xy = new Float32Array(2 * g.nodeCount), X = v => OX + v * KX, Y = v => OY + v * KY;
    for (let l = 0; l < t.linkCount; l++) { const s = t.ptFirst[l], e = t.ptFirst[l + 1] - 1; xy[2 * t.from[l]] = X(t.px[s]); xy[2 * t.from[l] + 1] = Y(t.py[s]); xy[2 * t.to[l]] = X(t.px[e]); xy[2 * t.to[l] + 1] = Y(t.py[e]); }
    const geom = e => { const l = g.edgeLink[e] >> 1, s = t.ptFirst[l], n = t.ptFirst[l + 1] - s, a = new Float32Array(2 * n), b = g.edgeLink[e] & 1; for (let i = 0; i < n; i++) { const k = b ? s + n - 1 - i : s + i; a[2 * i] = X(t.px[k]); a[2 * i + 1] = Y(t.py[k]); } return a; };
    return this._graph = Object.freeze({ nodeCount: g.nodeCount, nodeXY: xy, edgeCount: g.edgeCount, edgeFrom: g.edgeFrom, edgeTo: g.edgeTo, edgeLen: g.edgeLen, edgeSpeed: g.edgeSpeed, edgeClass: g.edgeClass, classNames: CLASSES, edgeLanes: g.edgeLanes, edgeReverse: g.edgeReverse, edgeNameIdx: g.edgeNameIdx, names: this.names, edgeLevel: g.edgeLevel, edgeFlags: g.edgeFlags, FLAG, edgeControl: g.edgeControl, nodeSignal: g.nodeSignal, firstOut: g.firstOut, outEdges: g.outEdges, geom, allowedNext: e => g.pairNext(e) });
  }
}
export class Heap {
  constructor() { this.k = []; this.v = []; this.n = 0; }
  push(k, v) { let i = this.n++; const K = this.k, V = this.v; while (i > 0) { const p = (i - 1) >> 1; if (K[p] <= k) break; K[i] = K[p]; V[i] = V[p]; i = p; } K[i] = k; V[i] = v; }
  top() { return this.k[0]; }
  pop() { const K = this.k, V = this.v, r = V[0], n = --this.n, k = K[n], v = V[n]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; V[i] = V[c]; i = c; } K[i] = k; V[i] = v; return r; }
}
export { INF, FLAG, C, CLASSES, fromLocal };
