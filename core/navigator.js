// Map matching along a route + off-route detection. Pure JS, no clock of its own: feed it fixes, act on the returned state.
//   const nav = createNavigator(route, { R });  const s = nav.update({ lonlat, time /*ms*/, speed /*m/s*/, heading /*deg*/ });
//   if (s.state === 'REROUTING') { nav.reroute() } or your own R.route(...) + nav.setRoute(newRoute)
import { toLocal, fromLocal } from './geo.js';
const D = Math.PI / 180;
export function createNavigator(route, { R = null, offDistance = 40, offFixes = 3, arriveDistance = 25, autoReroute = false, routeOptions = {} } = {}) {
  let P, cum, stepAt, total, along, off, state, lastTime, rt, bad, ends, finalTo, secAt;
  function setRoute(r) {
    rt = r; P = r.geometry.map(p => toLocal(p[0], p[1])); cum = new Float64Array(P.length); for (let i = 1; i < P.length; i++) cum[i] = cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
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

/** Free-drive map matching (no route): Viterbi over candidate edges (Newson & Krumm 2009 style) for a whole trace of
 *  [{lonlat, time?, heading?}]. Returns one {edge, t, lonlat, dist} (or null) per point. */
export function matchTrace(R, trace, { sigma = 6, radius = 45, k = 8, beta = 6 } = {}) {
  const g = R.car, T = g.turns, back = [], cands = []; let prev = null;
  // network distance from (edge,t) to (edge,t), bounded: small forward search over edges
  const reach = (e, t, lim) => { const D2 = new Map(), q = [[(1 - t) * g.edgeLen[e], e]]; const out = new Map(); while (q.length) { let b = 0; for (let i = 1; i < q.length; i++) if (q[i][0] < q[b][0]) b = i; const [d, x] = q.splice(b, 1)[0]; if (d > lim) continue; for (let i = T.first[x]; i < T.first[x + 1]; i++) { const f = g.stateEdge[T.to[i]]; if (D2.has(f) && D2.get(f) <= d) continue; D2.set(f, d); out.set(f, d); q.push([d + g.edgeLen[f], f]); } } return out; };
  trace.forEach((p, i) => {
    const c = []; for (const h of R.snapAll(p.lonlat, { maxDist: radius, k })) for (const d of h.dirs) { let e = h.dist * h.dist / (2 * sigma * sigma); if (p.heading != null) { const b = (h.brg / D + (g.edgeLink[d.edge] & 1 ? 180 : 0) + 720) % 360, t = Math.abs((b - p.heading + 540) % 360 - 180); e += (t / 35) ** 2 / 2; } c.push({ edge: d.edge, t: d.t, lonlat: h.lonlat, dist: h.dist, e, cost: e, from: -1 }); }
    if (prev && c.length) {
      const pl = toLocal(...trace[prev.i].lonlat), ql = toLocal(...p.lonlat), air = Math.hypot(pl[0] - ql[0], pl[1] - ql[1]), lim = air * 2 + 80, best = c.map(() => [Infinity, -1]);
      prev.c.forEach((a, ai) => { if (!(a.cost < Infinity)) return; const r = reach(a.edge, a.t, lim); c.forEach((b, bi) => { let d = Infinity; if (a.edge === b.edge && b.t >= a.t - 12 / g.edgeLen[a.edge]) d = Math.max(0, b.t - a.t) * g.edgeLen[a.edge]; const q = r.get(b.edge); if (q !== undefined) d = Math.min(d, q + b.t * g.edgeLen[b.edge]); if (d > lim) return; const w = a.cost + Math.abs(d - air) / beta; if (w < best[bi][0]) best[bi] = [w, ai]; }); });
      if (best.some(b => b[0] < Infinity)) c.forEach((b, bi) => { b.cost = best[bi][0] + b.e; b.from = best[bi][1]; }); else c.forEach(b => { b.from = -2; });     // broken chain: restart here
    }
    cands.push(c); back.push(prev ? prev.i : -1); if (c.length) prev = { i, c };
  });
  const res = new Array(trace.length).fill(null); let i = prev ? prev.i : -1, j = -1;
  while (i >= 0) { const c = cands[i]; if (j < 0) { j = 0; for (let q = 1; q < c.length; q++) if (c[q].cost < c[j].cost) j = q; } const { edge, t, lonlat, dist, from } = c[j]; res[i] = { edge, t, lonlat, dist }; j = from; i = back[i]; }
  return res;
}
