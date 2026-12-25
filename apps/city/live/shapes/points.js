// Points of downloaded octree nodes, moved into the local frame once and binned, so that a building picks its own quickly.
import { fromLocal, toLocal } from '../../../../core/geo.js';
import { merc, unmerc } from './ept.js';
const G = 12;
/** Decoded node (mercator) -> local x east, z south, y metres + bins */
export function localise(p, zScale = 1) {
  const n = p.n, x = new Float32Array(n), z = new Float32Array(n), y = new Float32Array(n); let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; if (!n) return { n: 0 };
  const lx = p.x[0], ly = p.y[0], o = toLocal(...unmerc(lx, ly)), k = toLocal(...unmerc(lx + 100, ly)), kx = (k[0] - o[0]) / 100; // x is linear; y is almost linear within a node: fit a parabola
  let lo = 1e18, hi = -1e18; for (let i = 0; i < n; i++) { if (p.y[i] < lo) lo = p.y[i]; if (p.y[i] > hi) hi = p.y[i]; } const mid = (lo + hi) / 2, h = Math.max(1, (hi - lo) / 2), f = v => toLocal(0, unmerc(0, v)[1])[1], a = f(mid - h), b = f(mid), c = f(mid + h), q1 = (c - a) / 2, q2 = (a + c) / 2 - b;
  for (let i = 0; i < n; i++) { const t = (p.y[i] - mid) / h, X = x[i] = o[0] + (p.x[i] - lx) * kx, Z = z[i] = -(b + q1 * t + q2 * t * t); y[i] = p.z[i] * zScale; if (X < x0) x0 = X; if (X > x1) x1 = X; if (Z < z0) z0 = Z; if (Z > z1) z1 = Z; }
  x0 -= .01; z0 -= .01; const w = Math.floor((x1 - x0) / G) + 2, H = Math.floor((z1 - z0) / G) + 2, s = new Uint32Array(w * H + 1), at = i => Math.floor((z[i] - z0) / G) * w + Math.floor((x[i] - x0) / G); for (let i = 0; i < n; i++) s[at(i) + 1]++; for (let i = 0; i < w * H; i++) s[i + 1] += s[i]; const l = new Uint32Array(n), c2 = s.slice(); for (let i = 0; i < n; i++) l[c2[at(i)]++] = i;
  return { n, x, z, y, cls: p.cls, ret: p.ret, x0, z0, x1, z1, w, h: H, s, l };
}
/** All points of the nodes inside a local box. */
export function gather(nodes, b) {
  const out = { x: [], z: [], y: [], cls: [], ret: [], n: 0 };
  for (const p of nodes) { if (!p || !p.n || p.x0 > b[2] || p.x1 < b[0] || p.z0 > b[3] || p.z1 < b[1]) continue; const i0 = Math.max(0, Math.floor((b[0] - p.x0) / G)), i1 = Math.min(p.w - 1, Math.floor((b[2] - p.x0) / G)), j0 = Math.max(0, Math.floor((b[1] - p.z0) / G)), j1 = Math.min(p.h - 1, Math.floor((b[3] - p.z0) / G)); for (let j = j0; j <= j1; j++) for (let m = p.s[j * p.w + i0]; m < p.s[j * p.w + i1 + 1]; m++) { const i = p.l[m], x = p.x[i], z = p.z[i]; if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) continue; out.x.push(x); out.z.push(z); out.y.push(p.y[i]); out.cls.push(p.cls[i]); out.ret.push(p.ret[i]); } }
  out.n = out.x.length; return out;
}
/** Local box -> mercator box */
export const mercBox = b => [...merc(...fromLocal(b[0], -b[3])), ...merc(...fromLocal(b[2], -b[1]))];
