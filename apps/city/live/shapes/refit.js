// A shape names walls by their place in the outline it was measured on. The same building can come with another outline later (the map's own
// instead of Overture's, another start corner, the other way round): then its walls are matched again by where they stand.
import { height } from './measure.js';
export const mark = rings => [rings.reduce((a, r) => a + r.length / 2, 0), rings[0][0], rings[0][1], rings[0][2], rings[0][3]];
/** Makes s.edges (src, t0, t1) and s.tops fit `rings`. Costs nothing when the outline is the one measured. -> s */
export function refit(s, rings) {
  if (!s?.mark || !s.edges.length || !rings?.length) return s; const m = mark(rings), o = s.mark; if (m[0] === o[0] && m.every((x, i) => !i || Math.abs(x - o[i]) < .3)) return s;
  const G = []; for (const r of rings) for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, dx = r[j] - r[i], dz = r[j + 1] - r[i + 1], l = Math.hypot(dx, dz) || 1e-6; G.push([r[i], r[i + 1], dx / l, dz / l, l]); }
  const E = s.edges, v = s.v, tops = new Float32Array(G.length), w = new Float32Array(G.length);
  for (let i = 0; i < E.length; i += 7) {
    if (E[i + 4] < 0) continue; const a = E[i], e = E[i + 1], ax = v[2 * a], az = v[2 * a + 1], bx = v[2 * e], bz = v[2 * e + 1], len = Math.hypot(bx - ax, bz - az) || 1e-6, mx = (ax + bx) / 2, mz = (az + bz) / 2; let k = 0, best = Infinity;
    for (let g = 0; g < G.length; g++) { const [x, z, dx, dz, l] = G[g], t = Math.max(0, Math.min(l, (mx - x) * dx + (mz - z) * dz)), turn = Math.abs((bx - ax) * dz - (bz - az) * dx) / len, d = Math.hypot(x + dx * t - mx, z + dz * t - mz) + 6 * turn + Math.max(0, len - l) * .1; if (d < best) { best = d; k = g; } }
    const [x, z, dx, dz, l] = G[k]; E[i + 4] = k; E[i + 5] = ((ax - x) * dx + (az - z) * dz) / l; E[i + 6] = ((bx - x) * dx + (bz - z) * dz) / l; const f = s.faces[Math.max(E[i + 2], E[i + 3])]; tops[k] += len * (height(f, v, a) + height(f, v, e)) / 2; w[k] += len;
  }
  for (let i = 0; i < tops.length; i++) tops[i] = w[i] ? tops[i] / w[i] : s.h; s.tops = tops; s.mark = m; return s;
}
