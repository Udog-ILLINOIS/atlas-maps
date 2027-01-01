// Streets as wide as they were surveyed. Where a city publishes its kerb lines, every block gets its own width (seen.js, made by tools/curbs.mjs); elsewhere streets.js estimates it.
import SEEN from './seen.js';
/** The City of Chicago asks applications to carry this text: whole in the menu and on the map, the short third part while driving. */
export const CURB_CREDIT = ['Street widths: City of Chicago. This site provides applications using data that has been modified for use from its original source, www.cityofchicago.org, the official website of the City of Chicago. The City of Chicago makes no claims as to the content, accuracy, timeliness, or completeness of any of the data provided at this site. The data provided at this site is subject to change at any time. It is understood that the data provided at this site is being used at one’s own risk.', 'https://www.cityofchicago.org/', 'Street widths: City of Chicago, modified'];
/** Is surveyed data in use at this spot? */
export const curbsAt = (lon, lat) => { const N = 2 ** 14; return !!SEEN[Math.floor((lon + 180) / 360 * N) + '/' + Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * N)]; };
const TOL = 5, SAME = .4; // in 1/4096 of a tile (about 0.45 m); metres
/** Cuts the lines of the decoded z14 tile where the surveyed width changes and notes it: feature.halves = [metres or 0 per line]. Lines elsewhere stay whole. */
export function cutByCurbs(L, x, y, data = SEEN) {
  const B = data[x + '/' + y], T = L.transportation; if (!B || !T) return false; const k = 4096 / (T.extent || 4096), C = 64, H = new Map(), key = (a, b) => Math.floor(a / C) * 4096 + Math.floor(b / C);
  for (let i = 0; i < B.length; i += 5) { const q = key(B[i], B[i + 1]), a = H.get(q); a ? a.push(i) : H.set(q, [i]); }
  for (const F of T.features) {
    const c = F.props.class; if (F.type !== 2 || F.props.ramp || F.props.brunnel || !/^(primary|secondary|tertiary|minor)$/.test(c)) continue; const geom = [], halves = [];
    for (const g of F.geom) {
      const n = g.length >> 1, A = [0]; for (let i = 1; i < n; i++) A.push(A[i - 1] + Math.hypot(g[2 * i] - g[2 * i - 2], g[2 * i + 1] - g[2 * i - 1]) * k); const on = (px, py) => { let b = TOL, s = -1; for (let i = 0; i + 1 < n; i++) { const l = A[i + 1] - A[i]; if (!l) continue; const ax = g[2 * i] * k, ay = g[2 * i + 1] * k, ux = (g[2 * i + 2] * k - ax) / l, uy = (g[2 * i + 3] * k - ay) / l, t = Math.max(0, Math.min(l, (px - ax) * ux + (py - ay) * uy)), d = Math.hypot(ax + ux * t - px, ay + uy * t - py); if (d < b) { b = d; s = A[i] + t; } } return s; };
      const P = [], tried = new Set(); for (let i = 0; i + 1 < n; i++) for (let t = 0, m = Math.ceil((A[i + 1] - A[i]) / C); t <= m; t++) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const o of H.get(key((g[2 * i] + (g[2 * i + 2] - g[2 * i]) * t / (m || 1)) * k + a * C, (g[2 * i + 1] + (g[2 * i + 3] - g[2 * i + 1]) * t / (m || 1)) * k + b * C)) || []) { if (tried.has(o)) continue; tried.add(o); const s = on(B[o], B[o + 1]), e = on(B[o + 2], B[o + 3]), l = Math.hypot(B[o + 2] - B[o], B[o + 3] - B[o + 1]); if (s >= 0 && e >= 0 && Math.abs(Math.abs(e - s) - l) < 8 + l * .15) P.push([Math.min(s, e), Math.max(s, e), B[o + 4] / 10]); }
      if (!P.length) { geom.push(g); halves.push(0); continue; } P.sort((a, b) => a[0] - b[0]);
      const Q = [P[0].slice()]; for (const q of P.slice(1)) { const w = Q.at(-1), near = q[0] - w[1] < 70; if (Math.abs(q[2] - w[2]) < SAME && near) w[1] = Math.max(w[1], q[1]); else if (q[1] > w[1] + 8) Q.push(q.slice()); } // a short gap is a crossing
      const cuts = []; for (let i = 1; i < Q.length; i++) { const a = Q[i - 1][1], b = Math.max(a, Q[i][0]); if (b - a < 70) cuts.push([(a + b) / 2, Q[i][2]]); else cuts.push([a, 0], [b, Q[i][2]]); } const first = Q[0][0] > 70 ? [[Q[0][0], Q[0][2]]] : []; let h = first.length ? 0 : Q[0][2]; cuts.unshift(...first); if (A[n - 1] - Q.at(-1)[1] > 70) cuts.push([Q.at(-1)[1], 0]);
      let cur = [g[0], g[1]], i = 1; for (const [s, nh] of cuts) { while (i < n && A[i] <= s + .5) { cur.push(g[2 * i], g[2 * i + 1]); i++; } if (i >= n) break; const f = (s - A[i - 1]) / (A[i] - A[i - 1]); let qx = cur.at(-2), qy = cur.at(-1); if (f * (A[i] - A[i - 1]) > .5) { qx = Math.round(g[2 * i - 2] + (g[2 * i] - g[2 * i - 2]) * f); qy = Math.round(g[2 * i - 1] + (g[2 * i + 1] - g[2 * i - 1]) * f); cur.push(qx, qy); } if (cur.length >= 4) { geom.push(cur); halves.push(h); cur = [qx, qy]; } h = nh; }
      while (i < n) { cur.push(g[2 * i], g[2 * i + 1]); i++; } if (cur.length >= 4) { geom.push(cur); halves.push(h); }
    } F.geom = geom; F.halves = halves;
  } return true;
}
