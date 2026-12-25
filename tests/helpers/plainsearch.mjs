// Baselines on the same turn-expanded graph and integer costs: Dijkstra and A* with typed arrays, binary heap, early exit.
import { Heap, INF } from '../../core/router.js';
export function plainSearch(R) {
  const g = R.car, T = g.turns, n = g.stateCount, D = new Int32Array(n), stamp = new Uint32Array(n), H = new Int32Array(g.nodeCount), hs = new Uint32Array(g.nodeCount), xy = R.graph.nodeXY; let tick = 0; const stat = { settled: 0 };
  function search(m, src, dst, astar) {
    tick++; let best = INF, vmax = 0; const heap = new Heap(), goal = new Map(); if (astar) vmax = search.vmax ??= g.edgeSpeed.reduce((a, b) => Math.max(a, b), 0) / 1000;   // metres per ms; free flow only
    for (const t of dst) { goal.set(t.edge, Math.round(t.t * m.ec[t.edge])); for (const s of src) if (s.edge === t.edge && t.t >= s.t) best = Math.min(best, Math.round((t.t - s.t) * m.ec[t.edge])); }
    const ends = dst.map(t => g.edgeFrom[t.edge]);
    const h = s => { if (!astar) return 0; const v = g.edgeFrom[g.stateEdge[s]]; if (hs[v] === tick) return H[v]; let b = Infinity; for (const u of ends) b = Math.min(b, Math.hypot(xy[2 * v] - xy[2 * u], xy[2 * v + 1] - xy[2 * u + 1])); hs[v] = tick; return H[v] = Math.max(0, Math.floor(b * .995 / vmax) - 300); };   // 300 ms covers per-edge rounding
    const relax = (s, end) => { for (let i = T.first[s]; i < T.first[s + 1]; i++) { const u = T.to[i], d = end + T.delay[i] + T.pen[i] * 100; if (stamp[u] !== tick || d < D[u]) { stamp[u] = tick; D[u] = d; heap.push(d + h(u), u); } } };
    for (const s of src) relax(s.edge, Math.round((1 - s.t) * m.ec[s.edge]));
    while (heap.n) { const k = heap.top(), s = heap.pop(); if (k >= best) break; if (k > D[s] + h(s)) continue; stat.settled++; const e = g.stateEdge[s], t = goal.get(e); if (t !== undefined) best = Math.min(best, D[s] + t); relax(s, D[s] + m.ec[e]); }
    return best;
  }
  search.stat = stat; return search;
}
