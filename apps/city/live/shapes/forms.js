// Small roofs: with a dozen to a few hundred points on them, a whole roof form (flat, shed, gable, hip) fitted at once beats finding planes one by one.
const med = a => { a.sort((x, y) => x - y); return a[a.length >> 1]; };
/** o: the raster of measure.js (its frame and rings), P: { u, v, y } points on the building in that frame -> null or { kind, planes: [p, ..], lines, lab } with planes numbered from 1 */
export function form(o, P) {
  const n = P.u.length, R = o.R[0]; if (n < 14) return null; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (let i = 0; i < R.length; i += 2) { u0 = Math.min(u0, R[i]); u1 = Math.max(u1, R[i]); v0 = Math.min(v0, R[i + 1]); v1 = Math.max(v1, R[i + 1]); }
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, hu = (u1 - u0) / 2, hv = (v1 - v0) / 2, W = new Float64Array(n), D = new Float64Array(n);
  /** y = a - s * D, outliers (chimneys, twigs) count little -> mean error, capped at a metre a point */
  const fit = () => { let a = 0, s = 0, e = 0; W.fill(1); for (let it = 0; it < 5; it++) { let w = 0, d = 0, y = 0, dd = 0, dy = 0; for (let i = 0; i < n; i++) { w += W[i]; d += W[i] * D[i]; y += W[i] * P.y[i]; dd += W[i] * D[i] * D[i]; dy += W[i] * D[i] * P.y[i]; } const q = w * dd - d * d; s = q > 1e-6 ? -(w * dy - d * y) / q : 0; a = (y + s * d) / w; for (let i = 0; i < n; i++) { const r = P.y[i] - a + s * D[i]; W[i] = 1 / (1 + (r / .3) ** 2); } } for (let i = 0; i < n; i++) e += Math.min(1, Math.abs(P.y[i] - a + s * D[i])); return { a, s, e: e / n }; };
  const m = med([...P.y]); let flat = 0; for (const y of P.y) flat += Math.min(1, Math.abs(y - m)); flat /= n; if (flat < .17) return { kind: 'flat', planes: [[0, 0, m]], lines: [], lab: () => 1 };
  let best = null; const take = (kind, f, more, cost = 1) => { if (f.s < .12 || f.s > 1.8) return; const c = f.e * cost; if (!best || c < best.c) best = { kind, c, ...f, ...more }; };
  for (const ax of [0, 1]) { // ax 0: ridge along u, the roof falls along v
    const X = ax ? P.u : P.v, Y = ax ? P.v : P.u, c = ax ? cu : cv, h = ax ? hu : hv, d = ax ? cv : cu, l = ax ? hv : hu; if (h < 1.8) continue; const step = Math.max(.25, h / 16);
    for (let t = -h * .35; t <= h * .35 + 1e-6; t += step) { for (let i = 0; i < n; i++) D[i] = Math.abs(X[i] - c - t); take('gable', fit(), { ax, t: c + t }); }
    const L = l - h; if (L > -.1) { for (let i = 0; i < n; i++) D[i] = Math.max(Math.abs(X[i] - c), Math.abs(Y[i] - d) - L); take('hip', fit(), { ax, t: c, L: Math.max(.05, L), d }, 1.05); }
    for (const g of [1, -1]) { for (let i = 0; i < n; i++) D[i] = g * (X[i] - c); take('shed', fit(), { ax, t: c, g }, .95); }
  }
  if (!best || best.e > .32 || best.e > flat * .62) return null; const { a, s, t, ax } = best, pl = (g, along) => { const p = [0, 0, 0]; p[along ? ax : ax ^ 1] = -g * s; return p; }, plane = (g, x0, along, k) => { const p = pl(g, along); p[2] = a + g * s * x0 + s * k; return p; }, far = 60;
  const pt = (x, y) => ax ? [x, y] : [y, x]; // x across the ridge, y along it
  if (best.kind === 'shed') return { kind: 'shed', planes: [plane(best.g, t, false, 0)], lines: [], lab: () => 1 };
  const G = [plane(1, t, false, 0), plane(-1, t, false, 0)]; if (best.kind === 'gable') return { kind: 'gable', planes: G, lines: [[...pt(t, -far), ...pt(t, far)]], lab: (u, v) => (ax ? u : v) >= t ? 1 : 2 };
  const { L, d } = best, y0 = d - L, y1 = d + L; return { kind: 'hip', planes: [...G, plane(1, d, true, L), plane(-1, d, true, L)], lines: [[...pt(t, y0), ...pt(t, y1)], ...[[y0, -1], [y1, 1]].flatMap(([y, g]) => [1, -1].map(k => [...pt(t, y), ...pt(t + k * far, y + g * far)]))], lab: (u, v) => { const x = ax ? u : v, y = ax ? v : u, D = Math.abs(y - d) - L; return D > Math.abs(x - t) ? y > d ? 3 : 4 : x >= t ? 1 : 2; } };
}
