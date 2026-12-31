// Lifts a cell that was built level onto the relief: ground is cut along the relief's triangles and laid on it, buildings move as a whole.
import { hooks } from '../live/hooks.js';
import { clamp, surf, deckLift, reliefOf, RN } from './worlddata.js';
import { M } from './geo.js';
import { WALL } from '../live/photos/core.js';

/** Cuts the triangles of g (a Geo) from index `from` on along a grid of n x n squares per box, and along their diagonals. skip(vertex) keeps a triangle whole. */
function* cut(g, box, n, skip) {
  const sx = n / (box[2] - box[0]), sz = n / (box[3] - box[1]), P = i => [(g.p[3 * i] - box[0]) * sx, (g.p[3 * i + 2] - box[1]) * sz];
  const mix = (a, b, t) => { const A = a.i, B = b.i, i = g.n, l = (o, k) => o[A * k.n + k.j] + (o[B * k.n + k.j] - o[A * k.n + k.j]) * t, q = { n: 0, j: 0 }, v = (o, m, j) => { q.n = m; q.j = j; return l(o, q); }; const x = v(g.p, 3, 0), y = v(g.p, 3, 1), z = v(g.p, 3, 2), u = v(g.u, 2, 0), w = v(g.u, 2, 1), a4 = [0, 1, 2].map(j => v(g.a, 4, j) / 127), b2 = v(g.b, 4, 2), b3 = v(g.b, 4, 3); g.v(x, y, z, ...a4, u, w, g.b[A * 4], g.b[A * 4 + 1], b2, b3); return { i, u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t }; };
  const split = (poly, f) => { let lo = false, hi = false; const d = poly.map(p => { const k = f(p); if (k > 1e-3) hi = true; else if (k < -1e-3) lo = true; return k; }); if (!hi) return [poly, null]; if (!lo) return [null, poly]; const A = [], C = []; for (let i = 0; i < poly.length; i++) { const j = (i + 1) % poly.length, p = poly[i], a = d[i], b = d[j]; if (a <= 1e-3) A.push(p); if (a >= -1e-3) C.push(p); if (a > 1e-3 && b < -1e-3 || a < -1e-3 && b > 1e-3) { const m = mix(p, poly[j], a / (a - b)); A.push(m); C.push(m); } } return [A.length > 2 ? A : null, C.length > 2 ? C : null]; };
  for (let l = 0; l < g.t.length; l++) { const T = g.t[l], out = []; for (let k = 0; k < T.length; k += 3) {
    if (!(k % 600)) yield; if (skip(T[k])) { out.push(T[k], T[k + 1], T[k + 2]); continue; } let L = [[0, 1, 2].map(e => { const q = P(T[k + e]); return { i: T[k + e], u: q[0], v: q[1] }; })];
    for (const f of [p => p.u, p => p.v, p => p.u + p.v]) { let a = 1e9, b = -1e9; for (const R of L) for (const p of R) { a = Math.min(a, f(p)); b = Math.max(b, f(p)); } for (let c = Math.floor(a + 1e-3) + 1; c < b - 1e-3; c++) { const N = []; for (const R of L) { const [A, C] = split(R, p => f(p) - c); if (A) N.push(A); if (C) N.push(C); } L = N; } }
    for (const R of L) for (let e = 2; e < R.length; e++) out.push(R[0].i, R[e - 1].i, R[e].i); }
    g.t[l] = out; }
}
/** spans: [first b, end b, first d, end d, first sign, end sign, first lamp, end lamp, foot] per building; decks: ranges of ground vertices that belong to bridges and tunnels */
export function* liftCell(T, box, cx, cy, { g, b, d, trees, props, lamps, signs, walls = [], spans, decks }) {
  if (!hooks.terrain) return; const rel = reliefOf(cx, cy); let any = !!rel.g; for (let i = -1; i <= 1 && !any; i++) for (let j = -1; j <= 1; j++) if (reliefOf(cx + i, cy + j).g) any = true; if (!any) return;
  const n0 = g.n, deck = new Uint8Array(n0); for (let i = 0; i < decks.length; i += 2) deck.fill(1, decks[i], decks[i + 1]); for (let i = 0; i < n0; i++) if (g.b[4 * i] === M.CANAL) deck[i] = 2;
  let bend = 0; const R = rel.g, m = RN + 1; if (R) for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const k = j * m + i; if (i && i < RN) bend = Math.max(bend, Math.abs(R[k - 1] + R[k + 1] - 2 * R[k])); if (j && j < RN) bend = Math.max(bend, Math.abs(R[k - m] + R[k + m] - 2 * R[k])); if (i < RN && j < RN) bend = Math.max(bend, Math.abs(R[k] + R[k + m + 1] - R[k + 1] - R[k + m])); }
  if (bend > .008) yield* cut(g, box, RN, i => i < n0 && deck[i]); /* a plane needs no cutting */ const E = 14, N = new Float32Array((RN + 1) ** 2 * 2), W = (box[2] - box[0]) / RN, H = (box[3] - box[1]) / RN; for (let j = 0; j <= RN; j++) for (let i = 0; i <= RN; i++) { const x = box[0] + W * i, z = box[1] + H * j, k = 2 * (j * (RN + 1) + i); N[k] = (surf(x - E, z) - surf(x + E, z)) / (2 * E); N[k + 1] = (surf(x, z - E) - surf(x, z + E)) / (2 * E); }
  yield; for (let i = 0; i < g.n; i++) { const k = 3 * i, x = g.p[k], y = g.p[k + 1], z = g.p[k + 2]; if (i < n0 && deck[i] === 2) continue; if (i < n0 && deck[i]) { g.p[k + 1] = y + deckLift(T, x, y, z); continue; }
    g.p[k + 1] = y + surf(x, z) - (y < -4.1 && g.b[4 * i] === M.SEAWALL ? 12 : 0); if (g.a[4 * i + 1] > 110) { const u = clamp((x - box[0]) / W, 0, RN - 1e-4), v = clamp((z - box[1]) / H, 0, RN - 1e-4), a = u | 0, c = v | 0, f = u - a, e = v - c, q = o => { const m = 2 * (c * (RN + 1) + a) + o; return (N[m] * (1 - f) + N[m + 2] * f) * (1 - e) + (N[m + 2 * RN + 2] * (1 - f) + N[m + 2 * RN + 4] * f) * e; }, nx = q(0) + g.a[4 * i] / 127, nz = q(1) + g.a[4 * i + 2] / 127, l = Math.hypot(nx, 1, nz); g.a[4 * i] = nx / l * 127; g.a[4 * i + 1] = 127 / l; g.a[4 * i + 2] = nz / l * 127; } }
  yield; const B = new Float32Array(b.n).fill(NaN), D = new Float32Array(d.n).fill(NaN), S = new Map(), Q = new Map(); for (const s of spans) { B.fill(s[8], s[0], s[1]); D.fill(s[8], s[2], s[3]); for (let i = s[4]; i < s[5]; i += 9) S.set(i, s[8]); for (let i = s[6]; i < s[7]; i += 8) Q.set(i, s[8]); for (let i = s[9]; i < s[10]; i += WALL) walls[i + 2] += s[8]; }
  for (const [o, F] of [[b, B], [d, D]]) for (let i = 0; i < o.n; i++) { const k = 3 * i, low = o === d && o.p[k + 1] < .06 && o.p[k + 1] > 0 && o.a[4 * i + 1] > 110; /* a path or drive lies on the ground, not at the level of the floor */ o.p[k + 1] += low ? surf(o.p[k], o.p[k + 2]) : F[i] === F[i] ? F[i] : deckLift(T, o.p[k], o.p[k + 1], o.p[k + 2]); }
  yield; for (const [A, st, F] of [[trees, 7], [props, 7], [lamps, 8, Q], [signs, 9, S]]) for (let i = 0; i < A.length; i += st) A[i + 1] += F?.get(i) ?? deckLift(T, A[i], A[i + 1], A[i + 2]);
}
/** The distant city on a coarser version of the same surface. own: [first, end, x, z] per building */
export function* liftFar(g, b, own, box, n = 16) {
  if (!hooks.terrain) return; yield; const at = (x, z) => hooks.terrain.at(x, z) || 0, c = new Map(), G = (i, j) => { const k = i * 4096 + j; let h = c.get(k); if (h === undefined) c.set(k, h = at(box[0] + (box[2] - box[0]) * i / n, box[1] + (box[3] - box[1]) * j / n)); return h; };
  let m = 0; for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) m = Math.max(m, G(i, j)); if (m < .3) return; const n0 = g.n; yield* cut(g, box, n, i => i < n0 && g.b[4 * i] === M.CANAL);
  const h = (x, z) => { const u = clamp((x - box[0]) / (box[2] - box[0]) * n, 0, n - 1e-4), v = clamp((z - box[1]) / (box[3] - box[1]) * n, 0, n - 1e-4), i = u | 0, j = v | 0, f = u - i, e = v - j, a = G(i, j), p = G(i + 1, j), q = G(i, j + 1), r = G(i + 1, j + 1); return f + e < 1 ? a + (p - a) * f + (q - a) * e : r + (q - r) * (1 - f) + (p - r) * (1 - e); };
  yield; for (let i = 0; i < g.n; i++) { const k = 3 * i; if (i < n0 && g.b[4 * i] === M.CANAL && g.p[k + 1] > -5) { continue; } g.p[k + 1] += h(g.p[k], g.p[k + 2]); }
  yield; for (let i = 0; i < own.length; i += 4) { const y = h(own[i + 2], own[i + 3]); for (let k = own[i]; k < own[i + 1]; k++) b.p[3 * k + 1] += y; }
}
