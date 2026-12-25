// Independent shortest-path oracles: textbook label-setting Dijkstra over the raw tables. They share the COST DEFINITION
// (turnDelay/turnPenalty, edge times) with the engine but none of its state graph, order, shortcuts or query code.
import { turnDelay, turnPenalty } from '../../core/roadgraph.js';
class PQ { constructor() { this.a = []; } get size() { return this.a.length; } push(x) { const a = this.a; let i = a.push(x) - 1; while (i) { const p = i - 1 >> 1; if (a[p][0] <= x[0]) break; a[i] = a[p]; i = p; } a[i] = x; } pop() { const a = this.a, r = a[0], x = a.pop(); if (a.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= a.length) break; if (c + 1 < a.length && a[c + 1][0] < a[c][0]) c++; if (a[c][0] >= x[0]) break; a[i] = a[c]; i = c; } a[i] = x; } return r; } }
export const INF = 1e9;
export function carOracle(g) {
  const out = Array.from({ length: g.nodeCount }, () => []); for (let e = 0; e < g.edgeCount; e++) out[g.edgeFrom[e]].push(e);
  const bans = g.base.bans, byLast = new Map(), interior = new Set();
  for (const b of bans) { const k = b.at(-1); if (!byLast.has(k)) byLast.set(k, []); byLast.get(k).push(b); for (let i = 1; i < b.length - 1; i++) interior.add(b[i]); }
  const rev = e => { const l = g.edgeLink[e]; for (const f of out[g.edgeTo[e]]) if (g.edgeLink[f] === (l ^ 1)) return f; return -1; };
  // label = [cost, edge, previousLabel]; history is compared with full restriction sequences, so via-way restrictions are exact
  const forbidden = (lab, f) => { for (const b of byLast.get(f) || []) { let l = lab, i = b.length - 2; while (i >= 0 && l && l[1] === b[i]) { l = l[2]; i--; } if (i < 0) return true; } return false; };
  const pairForbidden = (e, f) => (byLast.get(f) || []).some(b => b.length === 2 && b[0] === e);
  const key = l => interior.has(l[1]) && l[2] ? l[1] + '<' + key(l[2]) : l[1];
  const next = lab => { const e = lab[1], r = rev(e), n = out[g.edgeTo[e]].filter(f => f !== r && !pairForbidden(e, f)); if (!n.length && r >= 0 && !pairForbidden(e, r)) n.push(r); return n.filter(f => !forbidden(lab, f)); };
  const memo = new Map(), plain = e => { let r = memo.get(e); if (!r) { r = next([0, e, null]).map(f => [f, turnDelay(g, e, f) + turnPenalty(g, e, f) * 100]); memo.set(e, r); } return r; };
  // cost to reach the START of every edge from source positions; ec = integer edge costs
  function from(src, ec) {
    const D = new Map(), start = new Float64Array(g.edgeCount).fill(INF), q = new PQ();
    const relax = (lab, end) => { const list = interior.has(lab[1]) ? next(lab).map(f => [f, turnDelay(g, lab[1], f) + turnPenalty(g, lab[1], f) * 100]) : plain(lab[1]); for (const [f, w] of list) { if (ec[f] >= INF) continue; const l = [end + w, f, lab], k = key(l); if (l[0] < (D.get(k) ?? INF)) { D.set(k, l[0]); q.push(l); } } };
    for (const s of src) if (ec[s.edge] < INF) relax([0, s.edge, null], Math.round((1 - s.t) * ec[s.edge]));
    while (q.size) { const l = q.pop(); if (l[0] > D.get(key(l))) continue; if (l[0] < start[l[1]]) start[l[1]] = l[0]; relax(l, l[0] + ec[l[1]]); }
    return start;
  }
  const answer = (start, src, dst, ec) => { let b = INF; for (const t of dst) { if (ec[t.edge] >= INF) continue; b = Math.min(b, start[t.edge] + Math.round(t.t * ec[t.edge])); for (const s of src) if (s.edge === t.edge && t.t >= s.t) b = Math.min(b, Math.round((t.t - s.t) * ec[t.edge])); } return b; };
  // checks a list of directed edges against the raw tables; returns a list of violations
  const validate = edges => { const bad = []; let lab = [0, edges[0], null]; for (let i = 1; i < edges.length; i++) { const f = edges[i], e = edges[i - 1]; if (g.edgeFrom[f] !== g.edgeTo[e]) bad.push('gap'); const l = g.edgeLink[f]; if (!(g.base.dirs[l >> 1] & (1 << (l & 1)))) bad.push('wrong way'); if (forbidden(lab, f)) bad.push('restriction'); if (f === rev(e) && next([0, e, null])[0] !== f) bad.push('illegal U-turn'); lab = [0, f, lab]; } return bad; };
  return { from, answer, validate };
}
export function footOracle(t, w) {       // t: raw link table, w: cost per arc (2i forward, 2i+1 backward)
  const adj = Array.from({ length: t.nodeCount }, () => []); for (let i = 0; i < t.linkCount; i++) { adj[t.from[i]].push([t.to[i], 2 * i]); adj[t.to[i]].push([t.from[i], 2 * i + 1]); }
  const head = a => a & 1 ? t.from[a >> 1] : t.to[a >> 1], tail = a => a & 1 ? t.to[a >> 1] : t.from[a >> 1];
  return { from(src) { const D = new Float64Array(t.nodeCount).fill(INF), q = new PQ(); for (const s of src) { const v = head(s.edge), c = Math.round((1 - s.t) * w[s.edge]); if (c < D[v]) { D[v] = c; q.push([c, v]); } } while (q.size) { const [d, v] = q.pop(); if (d > D[v]) continue; for (const [u, a] of adj[v]) if (w[a] < INF && d + w[a] < D[u]) { D[u] = d + w[a]; q.push([D[u], u]); } } return D; },
    answer(D, src, dst) { let b = INF; for (const x of dst) { b = Math.min(b, D[tail(x.edge)] + Math.round(x.t * w[x.edge])); for (const s of src) if (s.edge === x.edge && x.t >= s.t) b = Math.min(b, Math.round((x.t - s.t) * w[x.edge])); } return b; }, head, tail };
}
