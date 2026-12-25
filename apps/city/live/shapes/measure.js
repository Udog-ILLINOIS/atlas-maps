// Laser points over one footprint -> a light, closed building shape: planar roof pieces with exact shared edges, clipped to the footprint.
// raster (robust height per cell) -> regions of cells that share a plane -> straight borders between them -> planar arrangement.
import { arrange, area, inRings } from './arrange.js';
export const LOW = 1.6, OPEN = .7; // inside a footprint: below LOW a thin strip is a wall's misplaced foot; below OPEN it is open ground (field, courtyard)
const med = a => { if (!a.length) return NaN; a.sort((x, y) => x - y); return a[a.length >> 1]; }, clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const NOISE = c => c === 7 || c === 18, VEG = c => c >= 3 && c <= 5, single = r => (r & 15) >= (r >> 4 & 15);

/** Main direction of a footprint (its edges, by length, modulo a right angle). */
export function axis(rings) { let x = 0, y = 0; for (const r of rings) for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, dx = r[j] - r[i], dy = r[j + 1] - r[i + 1], l = Math.hypot(dx, dy); if (l < .05) continue; const a = 4 * Math.atan2(dy, dx); x += Math.cos(a) * l * l; y += Math.sin(a) * l * l; } return Math.atan2(y, x) / 4; }
/** Street level around the footprint, from ground returns just outside it. */
export function groundLevel(q, pts, reach = 9) {
  const b = [1e9, 1e9, -1e9, -1e9], r = q.rings[0]; for (let i = 0; i < r.length; i += 2) { b[0] = Math.min(b[0], r[i]); b[1] = Math.min(b[1], r[i + 1]); b[2] = Math.max(b[2], r[i]); b[3] = Math.max(b[3], r[i + 1]); }
  const g = [], all = []; for (let i = 0; i < pts.n; i++) { const x = pts.x[i], z = pts.z[i]; if (x < b[0] - reach || x > b[2] + reach || z < b[1] - reach || z > b[3] + reach || NOISE(pts.cls[i])) continue; all.push(pts.y[i]); if (pts.cls[i] === 2 && !(x > b[0] && x < b[2] && z > b[1] && z < b[3] && inRings([r], x, z))) g.push(pts.y[i]); }
  if (g.length > 8) return med(g); all.sort((a, c) => a - c); return all.length ? all[all.length * .04 | 0] : NaN;
}
class Fit { // least squares plane h = a x + b y + c from running sums
  constructor() { this.n = this.x = this.y = this.xx = this.xy = this.yy = this.h = this.xh = this.yh = this.hh = 0; }
  add(x, y, h) { this.n++; this.x += x; this.y += y; this.xx += x * x; this.xy += x * y; this.yy += y * y; this.h += h; this.xh += x * h; this.yh += y * h; this.hh += h * h; return this; }
  static sum(p, q) { const o = new Fit(); for (const k in o) o[k] = p[k] + q[k]; return o; }
  solve() { const n = this.n, mx = this.x / n, my = this.y / n, mh = this.h / n, a = this.xx - n * mx * mx, b = this.xy - n * mx * my, d = this.yy - n * my * my, e = this.xh - n * mx * mh, f = this.yh - n * my * mh, D = a * d - b * b; let u = 0, v = 0; if (n > 5 && D > 1e-3 * n * n) { u = (e * d - b * f) / D; v = (a * f - b * e) / D; const s = Math.hypot(u, v); if (s > 1.9) { u = v = 0; } else if (s < .035) { u = v = 0; } } this.p = [u, v, mh - u * mx - v * my]; this.sse = Math.max(0, this.hh - n * mh * mh - 2 * (u * e + v * f) + u * u * a + 2 * u * v * b + v * v * d); return this; }
}
/** Height raster in the footprint's own frame. */
export function raster(q, pts, base, g) {
  const th = axis(q.rings), c = Math.cos(th), s = Math.sin(th), ox = q.rings[0][0], oz = q.rings[0][1], R = q.rings.map(r => { const o = new Array(r.length); for (let i = 0; i < r.length; i += 2) { const x = r[i] - ox, z = r[i + 1] - oz; o[i] = x * c + z * s; o[i + 1] = -x * s + z * c; } return o; });
  let u0 = 1e9, v0 = 1e9, u1 = -1e9, v1 = -1e9; for (let i = 0; i < R[0].length; i += 2) { u0 = Math.min(u0, R[0][i]); u1 = Math.max(u1, R[0][i]); v0 = Math.min(v0, R[0][i + 1]); v1 = Math.max(v1, R[0][i + 1]); }
  const M = 3; u0 -= M * g; v0 -= M * g; const w = Math.ceil((u1 - u0) / g) + M, h = Math.ceil((v1 - v0) / g) + M, N = w * h, inside = new Uint8Array(N);
  for (let j = 0; j < h; j++) { const y = v0 + (j + .5) * g, xs = []; for (const r of R) for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) if ((r[i + 1] > y) !== (r[k + 1] > y)) xs.push(r[i] + (y - r[i + 1]) * (r[k] - r[i]) / (r[k + 1] - r[i + 1])); xs.sort((a, b) => a - b); for (let i = 0; i + 1 < xs.length; i += 2) for (let k = Math.max(0, Math.ceil((xs[i] - u0) / g - .5)); k < w && u0 + (k + .5) * g < xs[i + 1]; k++) inside[j * w + k] = 1; }
  const near = inside.slice(); for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) { const k = j * w + i; if (!inside[k] && (inside[k - 1] || inside[k + 1] || inside[k - w] || inside[k + w])) near[k] = 2; }
  const cnt = new Uint32Array(N + 1), idx = new Int32Array(pts.n).fill(-1); let six = 0, tot = 0;
  for (let i = 0; i < pts.n; i++) { if (NOISE(pts.cls[i])) continue; const x = pts.x[i] - ox, z = pts.z[i] - oz, a = Math.floor((x * c + z * s - u0) / g), b = Math.floor((-x * s + z * c - v0) / g); if (a < 0 || b < 0 || a >= w || b >= h) continue; const k = b * w + a; if (!near[k]) continue; idx[i] = k; cnt[k + 1]++; tot++; if (pts.cls[i] === 6) six++; }
  for (let k = 0; k < N; k++) cnt[k + 1] += cnt[k]; const list = new Int32Array(tot), put = cnt.slice(); for (let i = 0; i < pts.n; i++) if (idx[i] >= 0) list[put[idx[i]]++] = i;
  const has6 = six > tot * .02, H = new Float32Array(N).fill(NaN), tree = new Uint8Array(N); let filled = 0, cells = 0;
  for (let k = 0; k < N; k++) {
    if (inside[k]) cells++; if (!near[k] || cnt[k] === cnt[k + 1]) continue; const a = [], t = []; let n6 = 0, one = 0, vg = 0;
    for (let m = cnt[k]; m < cnt[k + 1]; m++) if (pts.cls[list[m]] === 6) n6++; const roof = has6 && n6 * 4 >= cnt[k + 1] - cnt[k];
    for (let m = cnt[k]; m < cnt[k + 1]; m++) { const i = list[m], e = pts.cls[i], y = pts.y[i] - base; if (roof && e !== 6 && e !== 2) continue; if (VEG(e) || e < 2) { if (!roof) { vg++; if (single(pts.ret[i])) { one++; a.push(y); } else t.push(y); } } else if (e === 2 && roof) continue; else a.push(y); }
    if (vg && one < vg * .55 && t.length) { tree[k] = 1; if (!a.length) continue; } if (!a.length) continue; a.sort((x, y) => x - y); H[k] = a[Math.min(a.length - 1, a.length * .62 | 0)]; if (inside[k]) filled++;
  }
  return { w, h, g, u0, v0, c, s, ox, oz, R, H, inside, near, tree, cells, filled };
}
/** Fill gaps from their surroundings; remove thin slivers of ground along the walls (footprint and scan are never aligned to the centimetre). */
function clean(o) {
  const { w, h, H, near, inside, g } = o, N = w * h, low = new Uint8Array(N); for (let k = 0; k < N; k++) if (near[k] && H[k] < LOW) low[k] = 1;
  const r = Math.max(1, Math.round(1.6 / g)), dist = new Int16Array(N).fill(99), q = []; for (let k = 0; k < N; k++) if (!low[k] && near[k]) { dist[k] = 0; q.push(k); } else if (!near[k]) dist[k] = 99;
  for (let i = 0; i < q.length; i++) { const k = q[i]; for (const m of [k - 1, k + 1, k - w, k + w]) if (m >= 0 && m < N && near[m] && dist[m] > dist[k] + 1) { dist[m] = dist[k] + 1; q.push(m); } } // steps from the nearest roof cell
  const core = new Uint8Array(N), q2 = []; for (let k = 0; k < N; k++) if (low[k] && dist[k] > r) { core[k] = r + 1; q2.push(k); } for (let i = 0; i < q2.length; i++) { const k = q2[i]; if (core[k] > 1) for (const m of [k - 1, k + 1, k - w, k + w]) if (low[m] && !core[m]) { core[m] = core[k] - 1; q2.push(m); } }
  let open = 0, ins = 0; for (let k = 0; k < N; k++) { if (low[k] && !core[k]) H[k] = NaN; if (inside[k]) { ins++; if (core[k]) open++; } }
  const fill = () => { let miss = []; for (let k = 0; k < N; k++) if (near[k] && !(H[k] === H[k])) miss.push(k); for (let it = 0; miss.length && it < 200; it++) { const set = [], rest = []; for (const k of miss) { const a = []; for (const d of [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1]) { const v = H[k + d]; if (v === v && near[k + d]) a.push(v); } if (a.length) set.push(k, med(a)); else rest.push(k); } if (!set.length) break; for (let i = 0; i < set.length; i += 2) H[set[i]] = set[i + 1]; miss = rest; } }; fill();
  const F = H.slice(); for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) { const k = j * w + i; if (!near[k]) continue; const a = []; for (let y = -w; y <= w; y += w) for (let x = -1; x <= 1; x++) if (near[k + x + y] && H[k + x + y] === H[k + x + y]) a.push(H[k + x + y]); F[k] = med(a); } o.H = F; o.open = open / (ins || 1); return o;
}
/** Regions of cells that lie on one plane. label -1 = no data; label 0 = open ground. */
function segment(o, tol, most, minCells) {
  const { w, h, H, near, g, u0, v0 } = o, N = w * h, L = new Int32Array(N).fill(-1), X = i => u0 + (i % w + .5) * g, Y = i => v0 + ((i / w | 0) + .5) * g, F = [new Fit()]; F[0].p = [0, 0, 0];
  const rough = new Float32Array(N).fill(1e9), order = []; for (let k = 0; k < N; k++) { if (!near[k] || !(H[k] === H[k])) continue; if (H[k] < OPEN) { L[k] = 0; continue; } const a = H[k], u = H[k - 1], v = H[k + 1], y = H[k - w], z = H[k + w], n = (p, r) => p === p && r === r ? Math.abs(p + r - 2 * a) : 3; rough[k] = n(u, v) + n(y, z); order.push(k); }
  order.sort((a, b) => rough[a] - rough[b]);
  for (const s of order) { if (L[s] >= 0) continue; const id = F.length, f = new Fit(); let p = [0, 0, H[s]], next = 6; const q = [s]; L[s] = id; f.add(X(s), Y(s), H[s]); for (let i = 0; i < q.length; i++) { const k = q[i]; for (const m of [k - 1, k + 1, k - w, k + w]) if (m >= 0 && m < N && near[m] && L[m] < 0 && H[m] === H[m] && Math.abs(H[m] - p[0] * X(m) - p[1] * Y(m) - p[2]) < tol) { L[m] = id; q.push(m); f.add(X(m), Y(m), H[m]); if (f.n >= next) { f.solve(); p = f.p; next = Math.ceil(f.n * 1.35) + 2; } } } F.push(f.solve()); }
  // borders move to the plane that explains a cell best, then planes are refitted
  const relax = n => { for (let it = 0; it < n; it++) { for (let k = 0; k < N; k++) { const a = L[k]; if (a <= 0) continue; const nb = [k - 1, k + 1, k - w, k + w]; let mix = false; for (const m of nb) if (L[m] > 0 && L[m] !== a) mix = true; if (!mix) continue; let best = a, bc = 1e9; for (const m of [k, ...nb]) { const l = L[m]; if (l <= 0) continue; let same = 0; for (const e of nb) if (L[e] === l) same++; const p = F[l].p, c = Math.min(4 * tol, Math.abs(H[k] - p[0] * X(k) - p[1] * Y(k) - p[2])) - same * tol * .45; if (c < bc) { bc = c; best = l; } } L[k] = best; } for (let i = 1; i < F.length; i++) if (F[i]) F[i] = new Fit(); for (let k = 0; k < N; k++) if (L[k] > 0) F[L[k]].add(X(k), Y(k), H[k]); for (let i = 1; i < F.length; i++) if (F[i]) F[i] = F[i].n ? F[i].solve() : null; } };
  const merge = () => {
    const adj = F.map(() => new Map()), up = F.map((_, i) => i), find = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }; let live = 0; for (let i = 1; i < F.length; i++) if (F[i]) live++;
    for (let k = 0; k < N; k++) if (L[k] > 0) for (const m of [k + 1, k + w]) if (L[m] > 0 && L[m] !== L[k]) { const a = L[k], b = L[m]; adj[a].set(b, (adj[a].get(b) || 0) + 1); adj[b].set(a, (adj[b].get(a) || 0) + 1); }
    const heap = [], ver = F.map(() => 0), push = e => { let i = heap.push(e) - 1; while (i) { const p = i - 1 >> 1; if (heap[p][0] <= e[0]) break; heap[i] = heap[p]; i = p; } heap[i] = e; }, pop = () => { const r = heap[0], e = heap.pop(), n = heap.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= e[0]) break; heap[i] = heap[c]; i = c; } heap[i] = e; } return r; };
    // price of joining two pieces: the extra error per cell of the smaller one; long shared borders are cheaper
    const price = (a, b) => { const f = Fit.sum(F[a], F[b]).solve(), n = Math.min(F[a].n, F[b].n), d = Math.max(0, f.sse - F[a].sse - F[b].sse) / n; return d * (n < minCells ? n / minCells * .5 : 1) ** 2; };
    for (let a = 1; a < F.length; a++) for (const b of adj[a].keys()) if (b > a) push([price(a, b), a, b, 0, 0]);
    while (heap.length) { const [c, a, b, va, vb] = pop(); if (ver[a] !== va || ver[b] !== vb || find(a) !== a || find(b) !== b) continue; if (c > tol * tol * 1.1 && live <= most && F[a].n >= minCells && F[b].n >= minCells) continue; if (c > tol * tol * 1.1 && live <= most && Math.min(F[a].n, F[b].n) >= minCells) continue; F[a] = Fit.sum(F[a], F[b]).solve(); F[b] = null; up[b] = a; live--; ver[a]++; for (const [e, n] of adj[b]) { const x = find(e); if (x === a) continue; adj[a].set(x, (adj[a].get(x) || 0) + n); adj[x].set(a, (adj[x].get(a) || 0) + n); adj[x].delete(b); } adj[a].delete(b); adj[a].delete(a); for (const e of [...adj[a].keys()]) { const x = find(e); if (x !== a && F[x]) push([price(a, x), a, x, ver[a], ver[x]]); } }
    for (let k = 0; k < N; k++) if (L[k] > 0) L[k] = find(L[k]);
  };
  merge(); relax(4); merge(); // pieces may have fallen apart: that only costs a few triangles
  let left = 0; for (let i = 1; i < F.length; i++) if (F[i]) left++; return { L, F, X, Y, left };
}
/** Borders between regions as simplified lines in the raster frame. */
function borders(o, S, tol) {
  const { w, h, g, u0, v0 } = o, { L, F } = S, W = w + 1, E = new Map(), add = (a, b, l, r) => { const e = { a, b, l, r, used: false }; for (const v of [a, b]) { const c = E.get(v); if (c) c.push(e); else E.set(v, [e]); } };
  for (let j = 1; j < h; j++) for (let i = 1; i < w; i++) { const k = j * w + i, a = L[k]; if (a >= 0) { const l = L[k - 1], u = L[k - w]; if (l >= 0 && l !== a) add(j * W + i, (j + 1) * W + i, l, a); if (u >= 0 && u !== a) add(j * W + i, j * W + i + 1, a, u); } }
  const node = v => { const c = E.get(v); if (c.length !== 2) return true; const [p, q] = c; return !(p.l === q.l && p.r === q.r || p.l === q.r && p.r === q.l); }, arcs = [], walk = (v, e) => { const a = [v]; e.used = true; let c = e.a === v ? e.b : e.a; a.push(c); while (c !== v && !node(c)) { const n = E.get(c).find(q => !q.used); if (!n) break; n.used = true; c = n.a === c ? n.b : n.a; a.push(c); } return { v: a, l: e.l, r: e.r }; };
  for (const v of E.keys()) if (node(v)) for (const e of E.get(v)) if (!e.used) arcs.push(walk(v, e)); for (const [v, c] of E) for (const e of c) if (!e.used) arcs.push(walk(v, e));
  const P = new Map(), pt = v => { let p = P.get(v); if (!p) P.set(v, p = { x: u0 + v % W * g, y: v0 + (v / W | 0) * g }); return p; };
  const dp = (A, i, j, keep) => { if (j - i < 2) return; const a = A[i], b = A[j], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy); let m = -1, md = tol; for (let k = i + 1; k < j; k++) { const d = l < 1e-6 ? Math.hypot(A[k].x - a.x, A[k].y - a.y) : Math.abs((A[k].x - a.x) * dy - (A[k].y - a.y) * dx) / l; if (d > md) { md = d; m = k; } } if (m < 0) return; keep[m] = 1; dp(A, i, m, keep); dp(A, m, j, keep); };
  const lines = arcs.map(a => { const A = a.v.map(pt), keep = new Uint8Array(A.length); keep[0] = keep[A.length - 1] = 1; if (a.v[0] === a.v[a.v.length - 1]) { let m = 0, md = 0; A.forEach((p, i) => { const d = Math.hypot(p.x - A[0].x, p.y - A[0].y); if (d > md) { md = d; m = i; } }); keep[m] = 1; dp(A, 0, m, keep); dp(A, m, A.length - 1, keep); } else dp(A, 0, A.length - 1, keep); return { l: a.l, r: a.r, p: A.filter((_, i) => keep[i]) }; });
  // true ridges and valleys: move the line to where the two planes meet
  for (const a of lines) { if (!a.l || !a.r) continue; const p = F[a.l].p, q = F[a.r].p, du = p[0] - q[0], dv = p[1] - q[1], n = Math.hypot(du, dv); if (n < .12) continue; const ds = a.p.map(v => (du * v.x + dv * v.y + p[2] - q[2]) / n); if (ds.every(d => Math.abs(d) < 1.7 * g)) { a.ridge = true; a.p.forEach((v, i) => { v.x -= du / n * ds[i]; v.y -= dv / n * ds[i]; }); } }
  // near-axis pieces become exactly parallel to the walls
  const all = [...new Set(lines.flatMap(a => a.p))]; for (const [m, n] of [['x', 'y'], ['y', 'x']]) { const up = new Map(all.map(p => [p, p])), find = p => { while (up.get(p) !== p) p = up.get(p); return p; }; for (const a of lines) for (let i = 1; i < a.p.length; i++) { const p = a.p[i - 1], q = a.p[i], d = Math.abs(p[m] - q[m]), l = Math.abs(p[n] - q[n]); if (d < l * .22 && d < 1.8 * g) up.set(find(p), find(q)); } const G = new Map(); for (const p of all) { const f = find(p), c = G.get(f); if (c) c.push(p); else G.set(f, [p]); } for (const c of G.values()) if (c.length > 1) { let lo = 1e9, hi = -1e9, s = 0; for (const p of c) { lo = Math.min(lo, p[m]); hi = Math.max(hi, p[m]); s += p[m]; } if (hi - lo < 3 * g) for (const p of c) p[m] = s / c.length; } }
  return lines.map(a => a.p.flatMap(p => [p.x, p.y]));
}
/** q: { rings (x, z metres), A, h? }, pts: { n, x, z, y, cls, ret } (y in metres, any datum) -> shape or null when the scan says nothing usable.
 *  shape: { v: Float32Array x,z.., faces: [{ p:[a,b,c] top = a x + b z + c, lo, hi, t:[...] }], edges: Float32Array rows (a, b, left face, right face, footprint edge, t0, t1), h, top, colliders } */
export function measure(q, pts, { spacing = 1.2, base, detail = 1 } = {}) {
  base ??= groundLevel(q, pts); if (!isFinite(base)) return null; const A = Math.abs(area(q.rings[0])), g = Math.max(spacing * .95, .5, Math.sqrt(A) / 230), o = clean(raster(q, pts, base, g)); if (o.cells < 6) return null; const cover = o.filled / o.cells; if (cover < .3) return null;
  const roofs = []; for (let k = 0; k < o.H.length; k++) if (o.inside[k] && o.H[k] >= LOW) roofs.push(o.H[k]); if (roofs.length < o.cells * (A > 5000 ? .15 : .45)) return null; const mid = med(roofs), top = roofs[roofs.length * .98 | 0];
  if (q.mapH && q.h > 12 && (top < q.h * .45 || mid > q.h * 2.6)) return null; // built or torn down since the scan: believe the map
  const tol = clamp(.28 + top * .004, .3, .8) / detail, most = Math.round(clamp(6 + A / 45, 8, 260) * detail), minCells = Math.max(4, Math.round(clamp(A / 420, 3, 26) / (g * g))), S = segment(o, tol, most, minCells), lines = borders(o, S, g * .85);
  const lab = (x, y) => { const i = clamp(Math.floor((x - o.u0) / g), 0, o.w - 1), j = clamp(Math.floor((y - o.v0) / g), 0, o.h - 1); let l = S.L[j * o.w + i]; if (l >= 0) return l; let bd = 1e9; l = 0; for (let r = 1; r < 5 && bd > 1e8; r++) for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const x1 = i + a, y1 = j + b; if (x1 >= 0 && y1 >= 0 && x1 < o.w && y1 < o.h && S.L[y1 * o.w + x1] >= 0 && a * a + b * b < bd) { bd = a * a + b * b; l = S.L[y1 * o.w + x1]; } } return l; };
  const G = arrange(o.R, lines, lab); if (!G.faces.length) return null; const n = G.vx.length, v = new Float32Array(2 * n), lo = new Map(), hi = new Map(); for (let k = 0; k < S.L.length; k++) { const l = S.L[k]; if (l > 0) { const y = o.H[k]; if (!(lo.get(l) < y)) lo.set(l, y); if (!(hi.get(l) > y)) hi.set(l, y); } }
  for (let i = 0; i < n; i++) { v[2 * i] = G.vx[i] * o.c - G.vy[i] * o.s + o.ox; v[2 * i + 1] = G.vx[i] * o.s + G.vy[i] * o.c + o.oz; }
  const faces = G.faces.map(f => { if (!f.label) return { p: null, t: f.tris, A: f.A, loops: f.loops }; const [a, b, c] = S.F[f.label].p, pa = a * o.c - b * o.s, pb = a * o.s + b * o.c; return { p: [pa, pb, c - pa * o.ox - pb * o.oz], lo: Math.max(.3, lo.get(f.label) - .25), hi: hi.get(f.label) + .25, t: f.tris, A: f.A, loops: f.loops }; });
  const edges = new Float32Array(G.edges.length * 7); G.edges.forEach((e, i) => edges.set([e.a, e.b, e.l, e.r, e.src, e.t0, e.t1], i * 7)); const shape = { v, faces, edges, base, top, mid, open: o.open, regions: S.left, g, cover };
  const st = []; for (const e of G.edges) if (e.l < 0 !== e.r < 0) { const f = faces[Math.max(e.l, e.r)]; if (f.p) st.push([(height(f, v, e.a) + height(f, v, e.b)) / 2, Math.hypot(G.vx[e.a] - G.vx[e.b], G.vy[e.a] - G.vy[e.b])]); } st.sort((a, b) => a[0] - b[0]); let L = 0; for (const e of st) L += e[1]; let k = 0, c = 0; while (k < st.length - 1 && (c += st[k][1]) < L / 2) k++; shape.h = st.length ? st[k][0] : mid; shape.colliders = colliders(q, shape); for (const f of faces) delete f.loops; return shape;
}
export const height = (f, v, i) => f.p ? clamp(f.p[0] * v[2 * i] + f.p[1] * v[2 * i + 1] + f.p[2], f.lo, f.hi) : 0;
function colliders(q, s) {
  const mean = f => { let h = 0; for (const i of f.t) h += height(f, s.v, i); return h / f.t.length; }, ring = l => Float32Array.from(l.flatMap(i => [s.v[2 * i], s.v[2 * i + 1]])); if (!s.faces.some(f => !f.p)) return [{ ring: Float32Array.from(q.rings[0]), h: s.h, mh: 0 }]; const out = [];
  for (const f of s.faces) { if (!f.p) continue; if (f.loops.length === 1) out.push({ ring: ring(f.loops[0]), h: mean(f), mh: 0 }); else for (let i = 0; i < f.t.length; i += 3) out.push({ ring: ring(f.t.slice(i, i + 3)), h: mean(f), mh: 0 }); } return out;
}
