// Search and routing behind one async call interface. Runs in a worker (brain-worker.js) so neither can block a frame;
// falls back to the main thread if a module worker cannot start.
import { setBase, getBase, loader } from '../../core/load.js';
import { openPack } from '../../core/source.js';
let R, S, rP, sP, LR, LRK;
const router = () => rP ??= import('../../core/router.js').then(m => m.Router.load()).then(r => R = r);
const search = () => sP ??= import('../../core/search.js').then(m => m.Search.load()).then(s => S = s);
const ll2ov = (lon, lat) => { const X = (lon + 180) / 360, s = Math.sin(lat * Math.PI / 180), Y = .5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); return [(X - OV[0]) * 2 ** 27, (Y - OV[1]) * 2 ** 27]; }; let OV = [0, 0];
const local = (e, n) => { const lon = LL.a + e * LL.b, lat = LL.c + n * LL.d; return ll2ov(lon, lat); }; let LL;
async function geo() { if (LL) return; const g = await import('../../core/geo.js'), a = g.fromLocal(0, 0), b = g.fromLocal(1000, 1000); LL = { a: a[0], b: (b[0] - a[0]) / 1000, c: a[1], d: (b[1] - a[1]) / 1000 }; }
const err = e => ({ error: { code: e.code || 'ERROR', message: String(e.message || e) } });
const slim = r => { const o = {}; for (const k of ['distance_m', 'duration_s', 'duration_typical_s', 'geometry', 'summary', 'steps', 'congestion', 'mode']) o[k] = r[k]; o.legs = r.legs?.map(l => ({ distance_m: l.distance_m, duration_s: l.duration_s, index: l.index })); return o; };
export const api = {
  async init({ base, ov }) { if (base) setBase(base); OV = ov; return true; },
  async loadRouter() { const t = performance.now(); await router(); return performance.now() - t; },
  async loadSearch() { const t = performance.now(); const s = await search(); return { ms: performance.now() - t, categories: s.categories }; },
  async search({ q, near, limit = 5, bounds }) { const s = await search(), t = performance.now(), r = s.search(q, { near, limit, bounds }); return { r, ms: performance.now() - t }; },
  async reverse({ at }) { return (await search()).reverse(at); },
  async nearby({ cat, at, limit = 30, bounds }) { return (await search()).nearby(cat, at, limit, { bounds }); },
  async route({ from, to, opts = {} }) { try { const r = await router(); if (opts.depart) opts.depart = new Date(opts.depart); const o = r.route(from, to, opts); return { routes: o.routes.map(slim), ms: o.ms, simulated: o.simulated, warnings: o.warnings }; } catch (e) { return err(e); } },
  /** directions outside our own area: a graph made on the spot from the live street tiles (`live` = while dragging: only what is already here) */
  async routeAnywhere({ from, to, opts = {}, tiles, live }) {
    try {
      const m = await import('./localroute.js'); if (LRK !== JSON.stringify(tiles)) { LRK = JSON.stringify(tiles); if (tiles.pack) { const p = await openPack('streets', tiles.pack), l = loader(tiles.pack); LR = new m.LocalRouter(async (z, x, y) => l.loadBin(`tiles/${z}/${x}/${y}.bin`)); LR.limit = (x, y) => p.list.has(`14/${x}/${y}`); } else LR = new m.LocalRouter(async (z, x, y) => { const u = tiles.tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y); for (let k = 0; ; k++) { let r; try { r = await fetch(u, { credentials: 'omit' }); if (r.ok) return await r.arrayBuffer(); if (r.status === 404 || r.status === 204) return null; } catch { } if (k > 1) throw Object.assign(new Error('street tiles did not load'), { code: 'NETWORK' }); await new Promise(o => setTimeout(o, 500 * 3 ** k)); } }); }
      const o = await LR.route(from, to, { ...opts, live }); return { routes: o.routes.map(slim), ms: o.ms, buildMs: o.buildMs, tiles: o.tiles, simulated: false, estimated: true, warnings: o.warnings };
    } catch (e) { const r = err(e); if (e.max) r.error.max = e.max; return r; }
  },
  async snap({ at, mode }) { try { return (await router()).snap(at, { mode, maxDist: 2000 }); } catch (e) { return null; } },
  /** Simulated congestion on the bigger roads as overlay segments */
  async traffic({ date, styles }) {
    const r = await router(); await geo(); const g = r.graph, f = r.trafficAt(new Date(date)), out = [], C = g.classNames, big = C.map(c => ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'].includes(c)); let n = 0;
    for (let e = 0; e < g.edgeCount; e++) { if (!big[g.edgeClass[e]]) continue; const k = f[e], lv = k < 1.25 ? 0 : k < 1.6 ? 1 : k < 2.3 ? 2 : 3, p = g.geom(e), one = g.edgeReverse[e] < 0; let a = local(p[0], p[1]); for (let i = 2; i < p.length; i += 2) { const b = local(p[i], p[i + 1]); out.push(a[0], a[1], b[0], b[1], styles[lv], 0, 0, 0); a = b; n++; } }
    return new Float32Array(out);
  },
  /** Everything reachable by car within `minutes`, coloured in four bands */
  async reach({ at, minutes, styles }) {
    try { const r = await router(); await geo(); const g = r.graph, L = r.isochrone(at, minutes * 60), out = [], T = minutes * 60; let km = 0;
      L.sort((a, b) => b.enter_s - a.enter_s);
      for (const q of L) { const p = g.geom(q.edge), s = styles[Math.min(3, Math.floor(q.enter_s / T * 4))]; let tot = 0; for (let i = 2; i < p.length; i += 2) tot += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); const lim = tot * q.reach, st = tot * (q.from || 0); km += (lim - st) / 1000; let d = 0; for (let i = 2; i < p.length; i += 2) { const l = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) || 1e-6, u = Math.max(0, (st - d) / l), v = Math.min(1, (lim - d) / l); if (v > u && u < 1) { const P = t => local(p[i - 2] + (p[i] - p[i - 2]) * t, p[i - 1] + (p[i + 1] - p[i - 1]) * t), a = P(u), b = P(v); out.push(a[0], a[1], b[0], b[1], s, 0, 0, 0); } d += l; } }
      return { segs: new Float32Array(out), km, edges: L.length }; } catch (e) { return err(e); }
  },
  /** Drive off the route: the first junction ahead where another street leaves; returns the wrong path */
  async wrongTurn({ at, heading, geometry }) {
    const r = await router(), g = r.graph, G = await import('../../core/geo.js'); const h = r.snapAll(at, { mode: 'car', maxDist: 60, k: 4 }), diff = (a, b) => Math.abs((a - b + 540) % 360 - 180);
    const on = new Set(geometry.map(p => p[0].toFixed(5) + p[1].toFixed(5))), ends = e => { const p = g.geom(e), n = p.length; return { a: Math.atan2(p[2] - p[0], p[3] - p[1]) * 180 / Math.PI, b: Math.atan2(p[n - 2] - p[n - 4], p[n - 1] - p[n - 3]) * 180 / Math.PI, p }; };
    let edge = -1, best = 1e9; for (const q of h) for (const d of q.dirs) { const x = diff(ends(d.edge).a, heading) + q.dist * 3; if (x < best) { best = x; edge = d.edge; } } if (edge < 0) return null;
    const seen = new Set(), path = []; let len = 0, off = 0; const add = (e, first) => { const p = g.geom(e); for (let i = first ? 0 : 2; i < p.length; i += 2) { const q = G.fromLocal(p[i], p[i + 1]); path.push(q); } len += g.edgeLen[e]; }; const cur0 = edge; add(edge, true); let cur = edge;
    const onRoute = e => { const p = g.geom(e), q = G.fromLocal(p[p.length - 2], p[p.length - 1]); return on.has(q[0].toFixed(5) + q[1].toFixed(5)); };
    for (let i = 0; i < 80 && off < 420; i++) { seen.add(cur); const E = ends(cur).b; const nx = g.allowedNext(cur).filter(e => !seen.has(e) && diff(ends(e).a, E) < 130); if (!nx.length) break; const away = nx.filter(e => !onRoute(e) && g.classNames[g.edgeClass[e]] !== 'driveway'); let e; if (away.length && (off || len > 60)) { away.sort((a, b) => diff(ends(a).a, E) - diff(ends(b).a, E)); e = away[0]; off += g.edgeLen[e]; } else { if (off) break; nx.sort((a, b) => onRoute(b) - onRoute(a)); e = nx[0]; } add(e); cur = e; }
    return off > 60 ? { path, off } : null;
  }
};
// overlay lines made here are relative to the middle of Miami (see setLine's ox, oy)
export const MIA = [(-80.2 + 180) / 360, .5 - Math.log((1 + Math.sin(25.785 * Math.PI / 180)) / (1 - Math.sin(25.785 * Math.PI / 180))) / (4 * Math.PI)];
export class Brain {
  constructor(worker = true) { this.id = 1; this.wait = new Map(); this.seq = {}; this.can = worker; this.init = { base: getBase(), ov: MIA }; if (!worker) api.init(this.init); }
  /** the worker starts with the first question and leaves after two idle minutes, unless it holds Miami's search index or road graph */
  start() {
    try { const t = this.w = new Worker(new URL('./brain-worker.js', import.meta.url), { type: 'module' }); t.onmessage = ({ data: m }) => { const p = this.wait.get(m.id); this.wait.delete(m.id); p && (m.err ? p[1](Object.assign(new Error(m.err), { code: m.code })) : p[0](m.v)); this.rest(); }; t.onerror = () => { const w = [...this.wait.values()]; this.wait.clear(); this.can = false; this.w = null; api.init(this.init); for (const [ok, no, f, a] of w) api[f](a).then(ok, no); }; t.postMessage({ id: 0, f: 'init', a: this.init }); }
    catch { this.can = false; this.w = null; api.init(this.init); }
  }
  rest() { clearTimeout(this.t); if (!this.held) this.t = setTimeout(() => { if (this.w && !this.wait.size) { this.w.terminate(); this.w = null; } }, 120000); }
  call(f, a = {}) { if (!this.w && this.can) this.start(); if (!this.w) return api[f](a); if (f === 'loadSearch' || f === 'loadRouter') this.held = true; clearTimeout(this.t); return new Promise((ok, no) => { const id = this.id++; this.wait.set(id, [ok, no, f, a]); this.w.postMessage({ id, f, a }); }); }
  /** like call, but resolves to undefined when a newer request on the same channel has been made: stale answers never win */
  async latest(ch, f, a) { const n = this.seq[ch] = (this.seq[ch] || 0) + 1; const v = await this.call(f, a); return this.seq[ch] === n ? v : undefined; }
  drop(ch) { this.seq[ch] = (this.seq[ch] || 0) + 1; }
}
