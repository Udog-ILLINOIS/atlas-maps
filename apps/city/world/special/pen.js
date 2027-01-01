// Drawing tools for hand-made buildings: surfaces, beams, rows, letters and curves, in metres about the building's own origin (x east, y up, z south). No three.js.
import { Geo, S, K } from '../geo.js';
import { earcut } from '../earcut.js';
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], len = a => Math.hypot(...a), unit = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// Letters as strokes on a grid 4 wide and 6 high
const F = { A: '0,0 0,4 1,6 3,6 4,4 4,0|0,2.6 4,2.6', B: '0,0 0,6 3,6 4,5 4,4 3,3.2 0,3.2|3,3.2 4,2.2 4,1 3,0 0,0', C: '4,1.3 3,0 1,0 0,1.3 0,4.7 1,6 3,6 4,4.7', D: '0,0 0,6 2.6,6 4,4.5 4,1.5 2.6,0 0,0', E: '4,0 0,0 0,6 4,6|0,3.1 3.2,3.1', F: '0,0 0,6 4,6|0,3.1 3.2,3.1', G: '4,4.7 3,6 1,6 0,4.7 0,1.3 1,0 3,0 4,1.3 4,2.8 2.3,2.8', H: '0,0 0,6|4,0 4,6|0,3.1 4,3.1', I: '2,0 2,6', J: '4,6 4,1.3 3,0 1,0 0,1.3', K: '0,0 0,6|4,6 .2,2.7|1.4,3.6 4,0', L: '0,6 0,0 4,0', M: '0,0 0,6 2,2.4 4,6 4,0', N: '0,0 0,6 4,0 4,6', O: '1,0 0,1.3 0,4.7 1,6 3,6 4,4.7 4,1.3 3,0 1,0', P: '0,0 0,6 3,6 4,5 4,3.7 3,2.7 0,2.7', R: '0,0 0,6 3,6 4,5 4,3.9 3,3 0,3|2.2,3 4,0', S: '4,4.9 3,6 1,6 0,4.9 0,4 1,3.1 3,2.9 4,2 4,1.1 3,0 1,0 0,1.1', T: '2,0 2,6|0,6 4,6', U: '0,6 0,1.3 1,0 3,0 4,1.3 4,6', V: '0,6 2,0 4,6', W: '0,6 1,0 2,4 3,0 4,6', X: '0,0 4,6|0,6 4,0', Y: '0,6 2,3 4,6|2,3 2,0', Z: '0,6 4,6 0,0 4,0',
  0: '1,0 0,1.3 0,4.7 1,6 3,6 4,4.7 4,1.3 3,0 1,0', 1: '.8,4.8 2,6 2,0', 2: '0,4.8 1,6 3,6 4,4.8 4,3.8 0,0 4,0', 3: '0,5 1,6 3,6 4,5 4,4 3,3.1 1.6,3.1|3,3.1 4,2.2 4,1 3,0 1,0 0,1', 4: '3,0 3,6 0,1.8 4,1.8', 5: '4,6 0,6 0,3.4 3,3.4 4,2.4 4,1.1 3,0 1,0 0,1', 6: '4,5 3,6 1,6 0,4.7 0,1.3 1,0 3,0 4,1.1 4,2.3 3,3.4 0,3.4', 7: '0,6 4,6 1.6,0', 8: '1,3.2 0,4.1 0,5.1 1,6 3,6 4,5.1 4,4.1 3,3.2 1,3.2 0,2.2 0,1 1,0 3,0 4,1 4,2.2 3,3.2', 9: '4,2.6 1,2.6 0,3.7 0,4.9 1,6 3,6 4,4.7 4,1.3 3,0 1,0 0,1', '&': '4,0 .8,4.4 .8,5.3 1.4,6 2.3,6 2.8,5.3 2.6,4.4 .6,2.6 0,1.4 .8,0 2.2,0 4,2', '-': '.8,3 3.2,3', '!': '2,6 2,2|2,.7 2,0' };
const STROKES = {}; for (const k in F) STROKES[k] = F[k].split('|').map(s => s.split(' ').map(p => p.split(',').map(Number)));

export function pen(near) {
  const g = new Geo(near ? 120000 : 20000); let layer = 0, seed = 90, dim = 0;
  const vert = (p, n, u, v, k, c) => g.v(p[0], p[1], p[2], n[0], n[1], n[2], u, v, S.SPECIAL, seed, k, 0, c[0], c[1], c[2], dim);
  const o = {
    g, near,
    /** Whatever fn draws is a small part: no shadow of its own, left out from afar */ fine(fn) { const l = layer; layer = 6; fn(); layer = l; },
    /** ... lies in the dark under a deck, 0..1 */ shade(k, fn) { const d = dim; dim = Math.round(k * 255); fn(); dim = d; },
    seed(s) { seed = s; },
    /** Four corners around; uv runs along a-b and a-d from (u, v) */
    quad(a, b, c, d, k, col, u = 0, v = 0) { let n = cross(sub(b, a), sub(c, a)); if (len(n) < 1e-9) n = cross(sub(c, a), sub(d, a)); if (len(n) < 1e-9) return; n = unit(n); const w = len(sub(b, a)) || len(sub(c, d)), h = len(sub(d, a)) || len(sub(c, b)), i = vert(a, n, u, v, k, col); vert(b, n, u + w, v, k, col); vert(c, n, u + w, v + h, k, col); vert(d, n, u, v + h, k, col); g.t[layer].push(i, i + 1, i + 2, i, i + 2, i + 3); },
    /** Upright face from (x, z) to (x, z) */
    wall(a, b, y0, y1, k, col, u = 0) { o.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], k, col, u, y0); },
    /** Flat polygon [[x, z], ...] at height y, uv = position */
    flat(R, y, k, col, holes = []) { const f = [], hs = []; for (const r of [R, ...holes]) { if (f.length) hs.push(f.length / 2); for (const p of r) f.push(p[0], p[1]); } const t = earcut(f, hs.length ? hs : null, 2), s = g.n; for (let i = 0; i < f.length; i += 2) vert([f[i], typeof y === 'function' ? y(f[i], f[i + 1]) : y, f[i + 1]], [0, 1, 0], f[i], f[i + 1], k, col); for (let i = 0; i < t.length; i += 3) g.t[layer].push(s + t[i], s + t[i + 1], s + t[i + 2]); },
    /** Straight member of w x h between two points; ends: closed */
    beam(a, b, w, h, k, col, ends = false) { const t = unit(sub(b, a)); let s = Math.abs(t[1]) > .98 ? [1, 0, 0] : unit(cross(t, [0, 1, 0])); const e = unit(cross(s, t)), P = (p, i) => { const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]][i & 3]; return add(add(p, s, q[0] * w / 2), e, q[1] * h / 2); }; for (let i = 0; i < 4; i++) o.quad(P(a, i), P(b, i), P(b, i + 1), P(a, i + 1), k, col); if (ends) { o.quad(P(a, 0), P(a, 1), P(a, 2), P(a, 3), k, col); o.quad(P(b, 0), P(b, 1), P(b, 2), P(b, 3), k, col); } },
    /** Upright post turned to (ux, uz) */
    post(x, z, y0, y1, w, d, ux, uz, k, col) { const P = (i, y) => { const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]][i & 3], a = q[0] * w / 2, e = q[1] * d / 2; return [x + ux * a - uz * e, y, z + uz * a + ux * e]; }; for (let i = 0; i < 4; i++) o.quad(P(i, y0), P(i + 1, y0), P(i + 1, y1), P(i, y1), k, col, 0, y0); },
    /** Closed block: walls on a ring [[x, z]] and a lid */
    block(R, y0, y1, k, col, lid = K.CONC, top = col) { let u = 0; for (let i = 0; i < R.length; i++) { const a = R[i], b = R[(i + 1) % R.length]; o.wall(a, b, y0, y1, k, col, u); u += Math.hypot(b[0] - a[0], b[1] - a[1]); } if (lid !== null) o.flat(R, y1, lid, top); },
    /** Surface through a list of lines of equally many points */
    skin(L, k, col, uOf) { for (let j = 0; j + 1 < L.length; j++) { let u = 0; for (let i = 0; i + 1 < L[j].length; i++) { const a = L[j][i], b = L[j][i + 1]; o.quad(a, b, L[j + 1][i + 1], L[j + 1][i], k, col, uOf ? uOf(i, j) : u, uOf ? 0 : j); u += len(sub(b, a)); } } },
    /** Text on a plane: p its lower left corner, r to the right, up; size: height of a letter; bow: how far the middle rises. fit: width it is set to. Centred when `mid` */
    text(s, p, r, up, size, k, col, { w = .17, gap = .34, wide = .72, bow = 0, mid = true, lift = 0, fit = 0 } = {}) {
      if (fit) { const W1 = (s.length * (4 * wide + 6 * gap) - 6 * gap) * size / 6; wide *= fit / W1; gap *= fit / W1; }
      const u = size / 6, adv = (4 * wide + 6 * gap) * u, W = s.length * adv - 6 * gap * u, n = unit(cross(r, up)), x0 = mid ? -W / 2 : 0, t = w * size / 2; let at = x0;
      for (const ch of s) { for (const line of STROKES[ch] || []) for (let i = 0; i + 1 < line.length; i++) { const q = e => { const x = at + e[0] * u * wide, f = W ? 2 * x / W : 0; return add(add(add(p, r, x), up, e[1] * u + bow * (1 - f * f)), n, lift); }, a = q(line[i]), b = q(line[i + 1]), d = unit(sub(b, a)), m = unit(cross(n, d)), a2 = add(a, d, -t * .8), b2 = add(b, d, t * .8); o.quad(add(a2, m, -t), add(b2, m, -t), add(b2, m, t), add(a2, m, t), k, col); } at += adv; }
    },
  }; return o;
}

/** A smooth line through points [[x, z], ...], measured along its length. at(s, d): d metres to its right-hand side (inwards); before the start and after the end it runs on straight. */
export function path(P, turn = 1) {
  const Q = []; for (let i = 0; i + 1 < P.length; i++) { const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)]; for (let k = 0; k < 12; k++) { const t = k / 12, t2 = t * t, t3 = t2 * t; Q.push([0, 1].map(j => .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t2 + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t3))); } } Q.push(P[P.length - 1]);
  const A = [0]; for (let i = 1; i < Q.length; i++) A.push(A[i - 1] + Math.hypot(Q[i][0] - Q[i - 1][0], Q[i][1] - Q[i - 1][1])); const L = A[A.length - 1];
  const raw = s => { let i = 0; if (s <= 0) i = 0; else if (s >= L) i = Q.length - 2; else { let lo = 0, hi = Q.length - 1; while (hi - lo > 1) { const m = lo + hi >> 1; if (A[m] <= s) lo = m; else hi = m; } i = lo; } const t = (s - A[i]) / (A[i + 1] - A[i]); return [Q[i][0] + (Q[i + 1][0] - Q[i][0]) * t, Q[i][1] + (Q[i + 1][1] - Q[i][1]) * t]; };
  const dir = s => { const a = raw(Math.min(Math.max(s, 0), L) - 3), b = raw(Math.min(Math.max(s, 0), L) + 3), l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  return { L, dir, normal: s => { const t = dir(s); return [t[1] * turn, -t[0] * turn]; }, at(s, d = 0) { const p = raw(s), t = dir(s); return [p[0] + t[1] * turn * d, p[1] - t[0] * turn * d]; }, /** where along the line a point lies */ find(x, z) { let b = 0, m = 1e9; for (let s = 0; s <= L; s += .5) { const p = raw(s), d = Math.hypot(p[0] - x, p[1] - z); if (d < m) { m = d; b = s; } } return b; } };
}
/** The point a share t (0..1) along a broken line [[x, z(, h)], ...] */
export function along(P, t) { const A = [0]; for (let i = 1; i < P.length; i++) A.push(A[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); const s = t * A[A.length - 1]; for (let i = 1; i < P.length; i++) if (s <= A[i] + 1e-9) { const f = (s - A[i - 1]) / (A[i] - A[i - 1] || 1); return P[i].map((v, k) => P[i - 1][k] + (v - P[i - 1][k]) * f); } return P[P.length - 1]; }
