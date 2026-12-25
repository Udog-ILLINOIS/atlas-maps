// Map matching along a route + off-route detection. Pure JS, no clock of its own: feed it fixes, act on the returned state.
//   const nav = createNavigator(route, { R });  const s = nav.update({ lonlat, time /*ms*/, speed /*m/s*/, heading /*deg*/ });
//   if (s.state === 'REROUTING') { nav.reroute() } or your own R.route(...) + nav.setRoute(newRoute)
import { toLocal, fromLocal, R as EARTH } from './geo.js';
const D = Math.PI / 180;
export function createNavigator(route, { R = null, offDistance = 40, offFixes = 3, arriveDistance = 25, autoReroute = false, routeOptions = {} } = {}) {
  // metres in a flat frame of the route's own latitude, so guidance is right anywhere on earth
  let O = [0, 0], kx = 1; const ky = D * EARTH, frame = (o, lat) => { O = o; kx = ky * Math.cos(lat * D); }, toLocal = (lon, lat) => [(lon - O[0]) * kx, (lat - O[1]) * ky], fromLocal = (x, y) => [O[0] + x / kx, O[1] + y / ky];
  let P, cum, stepAt, total, along, off, state, lastTime, rt, bad, ends, finalTo, secAt;
  function setRoute(r) {
    rt = r; const m = r.geometry.reduce((s, p) => s + p[1], 0) / r.geometry.length; frame(r.geometry[0], m); P = r.geometry.map(p => toLocal(p[0], p[1])); cum = new Float64Array(P.length); for (let i = 1; i < P.length; i++) cum[i] = cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
    total = cum.at(-1); stepAt = r.steps.map(s => cum[s.index]); secAt = [0]; r.steps.forEach((s, i) => secAt.push(secAt[i] + s.duration_s)); along = 0; bad = 0; off = 0; state = 'ON_ROUTE'; lastTime = null; ends = P.at(-1); finalTo = r.geometry.at(-1);
  }
  // best position on the polyline within [lo, hi] metres: distance plus heading disagreement plus implausible jumps along the route
  function match(x, y, heading, lo, hi, expect) {
    let best = null;
    for (let i = 1; i < P.length; i++) {
      if (cum[i] < lo || cum[i - 1] > hi) continue; const [ax, ay] = P[i - 1], dx = P[i][0] - ax, dy = P[i][1] - ay, L = cum[i] - cum[i - 1]; if (L < 1e-6) continue;
      const f = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (L * L))), d = Math.hypot(x - ax - dx * f, y - ay - dy * f), s = cum[i - 1] + L * f; if (s < lo - 1 || s > hi + 1) continue;
      let c = d + Math.abs(s - expect) * 0.05; if (heading !== null) { const t = Math.abs(((Math.atan2(dx, dy) / D - heading) % 360 + 540) % 360 - 180); if (t > 60) c += (t - 60) * 0.25; }
      if (!best || c < best.c) best = { c, d, s, x: ax + dx * f, y: ay + dy * f, brg: (Math.atan2(dx, dy) / D + 360) % 360 };
    }
    return best;
  }
  function update({ lonlat, time = null, speed = null, heading = null }) {
    const [x, y] = toLocal(lonlat[0], lonlat[1]), h = heading === null || Number.isNaN(heading) || speed !== null && speed < 1 ? null : heading, dt = time !== null && lastTime !== null ? Math.max(0, Math.min(30, (time - lastTime) / 1000)) : 1; lastTime = time;
    const go = (speed ?? 14) * dt; let m = match(x, y, h, along - 40, along + Math.max(120, go * 3 + 60), along + go);
    if (!m || m.d > offDistance) { const w = match(x, y, h, 0, total, along + go); if (w && w.d <= 20 && (h === null || Math.abs((w.brg - h + 540) % 360 - 180) < 60)) m = w; }   // resumed further along
    const dist = m ? m.d : Infinity;
    if (state !== 'ARRIVED') {
      if (dist > offDistance) { bad++; if (bad >= offFixes) state = state === 'REROUTING' ? state : 'REROUTING'; else if (state !== 'REROUTING') state = 'OFF_ROUTE'; }
      else { bad = 0; state = 'ON_ROUTE'; along = m.s >= along - 15 ? Math.max(along, m.s) : m.s; if (total - along < arriveDistance && Math.hypot(x - ends[0], y - ends[1]) < arriveDistance + 15) state = 'ARRIVED'; }
    }
    let k = 0; while (k + 1 < stepAt.length && stepAt[k + 1] <= along + 0.5) k++;                      // step being driven
    const nextAt = k + 1 < stepAt.length ? stepAt[k + 1] : total, len = nextAt - stepAt[k], left = len > 0 ? (nextAt - along) / len : 0, on = state === 'ON_ROUTE' || state === 'ARRIVED';
    const out = { state, offset_m: dist, snapped: on && m ? fromLocal(m.x, m.y) : lonlat, bearing: on && m ? m.brg : heading, along_m: along, stepIndex: k, nextStep: rt.steps[Math.min(k + 1, rt.steps.length - 1)], distToManeuver: Math.max(0, nextAt - along), remaining_m: Math.max(0, total - along), remaining_s: state === 'ARRIVED' ? 0 : Math.max(0, secAt[rt.steps.length] - secAt[k + 1] + left * rt.steps[k].duration_s), route: rt };
    if (state === 'REROUTING' && autoReroute && R) { const nr = reroute({ lonlat, heading: h }); if (nr) { out.route = nr; out.rerouted = true; } }
    last = { lonlat, heading: h }; return out;
  }
  let last = null;
  function reroute(from = last, opts = {}) {      // computes and installs a new route from the current fix; returns it (null if none)
    if (!R || !from) return null; try { const to = opts.to || finalTo, r = R.route(from.lonlat, to, { mode: rt.mode || 'car', heading: from.heading, ...routeOptions, ...opts }).routes[0]; setRoute(r); return r; } catch { return null; }
  }
  setRoute(route);
  return { update, reroute, setRoute, get route() { return rt; }, get state() { return state; } };
}

/** Free-drive map matching (no route) for a trace of [{lonlat, time? ms, heading? deg, speed? m/s}].
 *  Hidden Markov model over positions every ~2 m on the directed road graph (Newson & Krumm 2009, but with positions instead of one projection
 *  per road): a fix says how far away you are (sigma), the driven speed says how far you moved since the last one. Forward-backward gives the
 *  probability of every road at every fix, so a fix next to a junction is decided by its neighbours in time, not by its own noise.
 *  `lag` = later fixes used per fix (Infinity: whole trace; 0: live, no look-ahead).
 *  Returns one {edge, t, lonlat, dist, p} (or null: no road near) per point; dist = metres from fix to matched position, p = probability of the edge. */
export function matchTrace(R, trace, { sigma = 5, radius = 45, k = 16, lag = Infinity, step = 2 } = {}) {
  const g = R.car, T = g.turns, n = trace.length, xy = trace.map(p => toLocal(p.lonlat[0], p.lonlat[1])), bins = new Map(), trees = new Map(), res = new Array(n).fill(null);
  const tm = trace.map((p, i) => p.time != null ? p.time / 1000 : i);
  const own = trace.every(p => Number.isFinite(p.speed)), speed = trace.map((p, i) => { if (own) return p.speed; const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2); return b > a ? Math.hypot(xy[b][0] - xy[a][0], xy[b][1] - xy[a][1]) / Math.max(.1, tm[b] - tm[a]) : 0; });
  // sample points of an edge: [s, x, y, bearing]
  const binsOf = e => { let b = bins.get(e); if (b) return b; const G = R.graph.geom(e), cum = [0]; for (let v = 2; v < G.length; v += 2) cum.push(cum.at(-1) + Math.hypot(G[v] - G[v - 2], G[v + 1] - G[v - 1])); const L = cum.at(-1), m = Math.max(1, Math.round(L / step)), len = g.edgeLen[e]; b = []; for (let q = 0, v = 1; q < m; q++) { const f = (q + .5) / m, s = f * L; while (v < cum.length - 1 && cum[v] < s) v++; const h = (s - cum[v - 1]) / (cum[v] - cum[v - 1] || 1), dx = G[2 * v] - G[2 * v - 2], dy = G[2 * v + 1] - G[2 * v - 1]; b.push([f * len, G[2 * v - 2] + dx * h, G[2 * v - 1] + dy * h, Math.atan2(dx, dy) / D]); } bins.set(e, b); return b; };
  // metres from the end of an edge to the start of every edge ahead, bounded
  const tree = (e, lim) => { const c = trees.get(e); if (c && c.lim >= lim) return c.out; const q = [[0, e]], out = new Map(); while (q.length) { let b = 0; for (let i = 1; i < q.length; i++) if (q[i][0] < q[b][0]) b = i; const [d, x] = q.splice(b, 1)[0]; if (d > lim) continue; for (let i = T.first[x]; i < T.first[x + 1]; i++) { const f = g.stateEdge[T.to[i]], o = out.get(f); if (o !== undefined && o <= d) continue; out.set(f, d); q.push([d + g.edgeLen[f], f]); } } trees.set(e, { lim, out }); return out; };
  // per fix: candidate edges, each a run of positions with their likelihood
  const F = trace.map((p, i) => {
    const seen = new Set(), E = [], pos = [], w = []; const hits = R.snapAll(p.lonlat, { maxDist: radius, k }); if (!hits.length) return null; const reach = Math.max(6 * sigma, hits[0].dist + 3 * sigma), useH = p.heading != null && !(speed[i] < 1.5);
    for (const h of hits) if (h.dist <= reach) for (const { edge } of h.dirs) { if (seen.has(edge)) continue; seen.add(edge); const from = pos.length; for (const b of binsOf(edge)) { const d2 = (b[1] - xy[i][0]) ** 2 + (b[2] - xy[i][1]) ** 2; if (d2 > (reach + step) ** 2) continue; let e = d2 / (2 * sigma * sigma); if (useH) { const t = Math.abs(((b[3] - p.heading) % 360 + 540) % 360 - 180); e += Math.min(8, (t / 30) ** 2 / 2); } pos.push(b); w.push(Math.exp(-e)); } if (pos.length > from) E.push({ edge, from, to: pos.length }); }
    if (!E.length) return null; return { i, E, pos, w, alpha: null, next: null };
  });
  let prev = null; const norm = a => { let s = 0; for (const x of a) s += x; if (!(s > 0)) return false; for (let q = 0; q < a.length; q++) a[q] /= s; return true; };
  for (const f of F) {
    if (!f) continue; let ok = false;
    if (prev) {
      const gap = tm[f.i] - tm[prev.i], u = (speed[prev.i] + speed[f.i]) / 2 * gap, sd = Math.hypot(1, (own ? .5 : 2) * gap, .3 * (speed[f.i] - speed[prev.i]) * gap), wide = u + 4 * sd + 30, a = new Float64Array(f.w.length), arcs = [];
      if (gap <= 60) for (const A of prev.E) { const len = g.edgeLen[A.edge], ahead = tree(A.edge, wide); for (const B of f.E) for (const base of [B.edge === A.edge ? -len : null, ahead.get(B.edge)]) { if (base == null) continue; for (let x = A.from; x < A.to; x++) { const c = len - prev.pos[x][0] + base; for (let y = B.from; y < B.to; y++) { const d = c + f.pos[y][0]; if (d < 0) continue; const z = (d - u) / sd, pr = Math.exp(-z * z / 2) + 1e-4 * Math.exp(-Math.abs(d - u) / 15); if (pr < 1e-7) continue; a[y] += prev.alpha[x] * pr; arcs.push(x, y, pr); } } } }
      for (let q = 0; q < a.length; q++) a[q] *= f.w[q]; ok = norm(a); if (ok) { f.alpha = a; prev.next = { f, arcs }; }
    }
    if (!ok) { f.alpha = Float64Array.from(f.w); if (!norm(f.alpha)) f.alpha.fill(1 / f.w.length); }      // first fix, or no way to have driven here: start afresh
    prev = f;
  }
  const backward = (f, beta) => { const { f: q, arcs } = f.next, b = new Float64Array(f.w.length); for (let i = 0; i < arcs.length; i += 3) b[arcs[i]] += arcs[i + 2] * q.w[arcs[i + 1]] * beta[arcs[i + 1]]; norm(b); return b; };
  const L = F.filter(Boolean); let run = null;
  for (let q = L.length - 1; q >= 0; q--) {
    const f = L[q]; let beta; if (lag === Infinity) beta = run = f.next ? backward(f, run) : new Float64Array(f.w.length).fill(1); else { let e = q; while (e - q < lag && L[e].next) e++; beta = new Float64Array(L[e].w.length).fill(1); for (let z = e - 1; z >= q; z--) beta = backward(L[z], beta); }
    let best = null, all = 0; for (const c of f.E) { let m = 0, s = 0; for (let x = c.from; x < c.to; x++) { const p = f.alpha[x] * beta[x]; m += p; s += p * f.pos[x][0]; } all += m; if (!best || m > best.m) best = { m, s: s / (m || 1), c }; }
    const P = f.pos; let y = best.c.from; for (let x = y; x < best.c.to; x++) if (Math.abs(P[x][0] - best.s) < Math.abs(P[y][0] - best.s)) y = x;
    res[f.i] = { edge: best.c.edge, t: Math.min(1, best.s / g.edgeLen[best.c.edge]), lonlat: fromLocal(P[y][1], P[y][2]), dist: Math.hypot(P[y][1] - xy[f.i][0], P[y][2] - xy[f.i][1]), p: all ? best.m / all : 0 };
  }
  return res;
}
