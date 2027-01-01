// Draws one measured shape with the world's own facade styles: k comes from world/buildings.js, shape from measure.js. No three.js.
import { height } from './measure.js';
import { refit } from './refit.js';
const TARS = [[74, 71, 68], [87, 81, 75], [93, 77, 65], [64, 67, 70], [107, 102, 95], [78, 65, 57], [98, 100, 102]];
const GREY = [[186, 184, 178], [150, 146, 140], [206, 203, 196], [128, 126, 122]];
/** The outer walls of a measured building put exactly on the lines of its outline: the scan leaves them a hand off, enough to bury half a window in the brick */
function straight(s, rings) {
  const E = s?.edges; if (!E?.length || s.loft) return s; const L = []; for (const r of rings) for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, l = Math.hypot(r[j] - r[i], r[j + 1] - r[i + 1]) || 1; L.push([r[i], r[i + 1], (r[j] - r[i]) / l, (r[j + 1] - r[i + 1]) / l]); }
  const on = new Map(); for (let i = 0; i < E.length; i += 7) { const k = L[E[i + 4]]; if (!k) continue; for (const a of [E[i], E[i + 1]]) { const l = on.get(a); if (!l) on.set(a, [k]); else if (!l.includes(k)) l.push(k); } }
  const v = s.v.slice(); for (const [a, l] of on) { const x = v[2 * a], z = v[2 * a + 1]; let X = x, Z = z; const [p, q] = l, c = q ? p[2] * q[3] - p[3] * q[2] : 0; if (q && Math.abs(c) > .05) { const t = ((q[0] - p[0]) * q[3] - (q[1] - p[1]) * q[2]) / c; X = p[0] + p[2] * t; Z = p[1] + p[3] * t; } else { const t = (x - p[0]) * p[2] + (z - p[1]) * p[3]; X = p[0] + p[2] * t; Z = p[1] + p[3] * t; } if (Math.hypot(X - x, Z - z) < .6) { v[2 * a] = X; v[2 * a + 1] = Z; } } return { ...s, v };
}
/** Which faces of a stadium are open seating: they rise away from the field at the pitch of a stand, and nothing higher stands between them and the field. Everything else is roof. */
export function seating(s, rings = []) {
  const v = s.v, F = s.faces, out = new Set(), tri = [], mid = f => { let x = 0, z = 0, A = 0; for (let i = 0; i < f.t.length; i += 3) { const [a, b, c] = [f.t[i], f.t[i + 1], f.t[i + 2]], k = Math.abs((v[2 * b] - v[2 * a]) * (v[2 * c + 1] - v[2 * a + 1]) - (v[2 * c] - v[2 * a]) * (v[2 * b + 1] - v[2 * a + 1])) / 2 + 1e-9; A += k; x += k * (v[2 * a] + v[2 * b] + v[2 * c]) / 3; z += k * (v[2 * a + 1] + v[2 * b + 1] + v[2 * c + 1]) / 3; } return [x / A, z / A, A]; };
  let fx = 0, fz = 0, fa = 0; for (const f of F) if (!f.p) { const [x, z, A] = mid(f); fx += x * A; fz += z * A; fa += A; } for (const r of rings.slice(1)) { let a = 0, x = 0, z = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const k = (r[j] - r[0]) * (r[i + 1] - r[1]) - (r[i] - r[0]) * (r[j + 1] - r[1]); a += k; x += k * (r[j] + r[i] + r[0]) / 3; z += k * (r[j + 1] + r[i + 1] + r[1]) / 3; } if (Math.abs(a) > 1) { fx += x / a * Math.abs(a) / 2; fz += z / a * Math.abs(a) / 2; fa += Math.abs(a) / 2; } } // the field may be a hole in the outline
  if (s.field) [fx, fz] = s.field; else { if (fa < 500) return out; fx /= fa; fz /= fa; } // a stand mapped in pieces knows the field from the others
  for (const f of F) if (f.p) for (let i = 0; i < f.t.length; i += 3) tri.push([f.t[i], f.t[i + 1], f.t[i + 2], f]);
  const top = (x, z) => { let m = 0; for (const [a, b, c, f] of tri) { const ax = v[2 * a] - x, az = v[2 * a + 1] - z, bx = v[2 * b] - x, bz = v[2 * b + 1] - z, cx = v[2 * c] - x, cz = v[2 * c + 1] - z, p = ax * bz - az * bx, q = bx * cz - bz * cx, r = cx * az - cz * ax; if (p >= 0 && q >= 0 && r >= 0 || p <= 0 && q <= 0 && r <= 0) m = Math.max(m, Math.min(f.hi, f.p[0] * x + f.p[1] * z + f.p[2])); } return m; };
  for (const f of F) { if (!f.p) continue; const g = Math.hypot(f.p[0], f.p[1]); if (g < .14 || g > .95) continue; const [x, z, A] = mid(f), dx = x - fx, dz = z - fz, d = Math.hypot(dx, dz); if (A < 12 || (f.p[0] * dx + f.p[1] * dz) / (g * d) < .5) continue; const y = f.p[0] * x + f.p[1] * z + f.p[2]; let free = true; for (let t = 4; t < d && t < 90 && free; t += 3) if (top(x - dx / d * t, z - dz / d * t) > y + 1.2) free = false; if (free) out.add(f); }
  return out;
}
const SHADE = [74, 74, 76], S0 = k => k.S;
const ordered = r => { let A = 0; const m = r.length / 2; for (let i = 0, j = m - 1; i < m; j = i++) A += r[2 * j] * r[2 * i + 1] - r[2 * i] * r[2 * j + 1]; if (A > 0) return r; const o = []; for (let i = m - 1; i >= 0; i--) o.push(r[2 * i], r[2 * i + 1]); return o; };
const centre = r => { let x = 0, z = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; z += r[i + 1]; } return [2 * x / r.length, 2 * z / r.length]; };
const shrunk = (r, f) => { const [x, z] = centre(r); return Array.from(r, (v, i) => i % 2 ? z + (v - z) * f : x + (v - x) * f); };
/** A flat floor or ceiling over a ring that can be seen whole from its middle. */
function lid(b, k, ring, y, side, c) { const r = ordered(ring), m = r.length / 2, [x, z] = centre(r), P = (x, z) => b.v(x, y, z, 0, side, 0, x, z, side > 0 ? k.S.FLATROOF : k.S.PLAIN, k.seed, 0, 1, c[0], c[1], c[2], 0), o = P(x, z); for (let i = 0; i < m; i++) P(r[2 * i], r[2 * i + 1]); for (let i = 0; i < m; i++) { const a = o + 1 + i, e = o + 1 + (i + 1) % m; side > 0 ? b.t[0].push(o, e, a) : b.t[0].push(o, a, e); } }
/** Upright wall round a ring; round where the outline turns gently, sharp where scallops meet. */
function prism(b, k, nf, ring, y0, y1, st, c, fh = k.fh) {
  const r = ordered(ring), m = r.length / 2, F = []; for (let i = 0; i < m; i++) { const j = (i + 1) % m, dx = r[2 * j] - r[2 * i], dz = r[2 * j + 1] - r[2 * i + 1], l = Math.hypot(dx, dz) || 1; F.push([dz / l, -dx / l, l]); } let u = 0; const n = nf(y1), P = (i, y, u, N) => b.v(r[2 * i], y, r[2 * i + 1], N[0], 0, N[1], u, y / fh, st, k.seed, 0, n, c[0], c[1], c[2], 0), soft = (a, e) => { if (a[0] * e[0] + a[1] * e[1] < .8) return null; const x = a[0] + e[0], z = a[1] + e[1], l = Math.hypot(x, z); return [x / l, z / l]; };
  let o = -1; // two gentle neighbours share their corners
  for (let i = 0; i < m; i++) { const j = (i + 1) % m, f = F[i], A = soft(F[(i + m - 1) % m], f), E = soft(f, F[j]), w = u + f[2] / 3.2; if (!A || o < 0) { o = P(i, y0, u, A || f); P(i, y1, u, A || f); } const e = P(j, y0, w, E || f); P(j, y1, w, E || f); b.t[0].push(o, e + 1, e, o, o + 1, e + 1); o = e; u = w; }
}
/** Storeys open to the air all round: a parapet per floor on the outline, the ceiling behind it, and a wall set back in the shade (with windows when somebody lives there). */
function decks(b, k, nf, ring, y0, y1, fh, f, st, c, glass) {
  const r = ordered(ring), m = r.length / 2, In = shrunk(r, f), n = Math.max(1, Math.round((y1 - y0) / fh)), dy = (y1 - y0) / n, H = Math.min(1.25, dy * .42), dim = c.map(v => v * .55 | 0); prism(b, k, nf, In, y0, y1, st, glass || SHADE, dy);
  for (let e = 0; e <= n; e++) { const lo = e ? y0 + e * dy - .3 : y0, hi = e < n ? y0 + e * dy + H : y1 + .5; prism(b, k, nf, r, lo, hi, k.S.PLAIN, c); if (!e) continue; const o = b.n; for (let i = 0; i < m; i++) { b.v(r[2 * i], lo, r[2 * i + 1], 0, -1, 0, 0, 0, k.S.PLAIN, k.seed, 0, 1, dim[0], dim[1], dim[2], 0); b.v(In[2 * i], lo, In[2 * i + 1], 0, -1, 0, 0, 0, k.S.PLAIN, k.seed, 0, 1, dim[0], dim[1], dim[2], 0); } for (let i = 0; i < m; i++) { const a = o + 2 * i, q = o + 2 * ((i + 1) % m); b.t[0].push(a, q, q + 1, a, q + 1, a + 1); } }
  lid(b, k, r, y1, 1, c);
}
/** Rings joined by leaning walls, flat on top. Windows keep their number from the ground up, as on a building that narrows. */
function drawLoft(s, b, k, nf, st, c) {
  const pale = c[0] + c[1] + c[2] > 390 ? c : GREY[2], up = s.floor || k.fh;
  for (const { y, r, kind } of s.loft) {
    if (kind) { const y0 = y[0], y1 = y[y.length - 1]; if (y0 > 2) lid(b, k, r[0], y0, -1, SHADE); if (kind === 'open') { decks(b, k, nf, r[0], Math.max(0, y0), y1, 2.9, .84, S0(k).PLAIN, pale); continue; } if (kind === 'body' && s.balconies === 'ring') { decks(b, k, nf, r[0], Math.max(0, y0), y1, up, .84, st, pale, c); continue; } if (kind === 'neck' || kind === 'top') { prism(b, k, nf, r[0], y0, y1, S0(k).PLAIN, pale); lid(b, k, r[0], y1, 1, pale); continue; } }
    const m = r[0].length / 2, R = r[0]; let A = 0; for (let i = 0, j = m - 1; i < m; j = i++) A += R[2 * j] * R[2 * i + 1] - R[2 * i] * R[2 * j + 1]; const way = A > 0 ? 1 : -1, id = i => ((way > 0 ? i : m - i) % m + m) % m, smooth = m > 8, n = nf(y[y.length - 1]), U = [0]; // walked so that the outside is on the right hand
    for (let i = 0; i < m; i++) { const a = id(i), e = id(i + 1), l = Math.hypot(R[2 * e] - R[2 * a], R[2 * e + 1] - R[2 * a + 1]); U.push(U[i] + (smooth ? l / 3.2 : k.bays ? k.bays(l) : Math.round(l / 3))); }
    const V = (p, i, h, u, N) => b.v(p[2 * i], h, p[2 * i + 1], N[0], N[1], N[2], u, h / k.fh, st, k.seed, 0, n, c[0], c[1], c[2], 0);
    for (let e = 1; e < y.length; e++) { const lo = r[e - 1], hi = r[e], dy = y[e] - y[e - 1]; if (dy < .01) continue; const N = i => { const a = id(i), z = id(i + 1), ax = lo[2 * a], az = lo[2 * a + 1], bx = lo[2 * z], bz = lo[2 * z + 1], l = Math.hypot(bx - ax, bz - az) || 1, nx = (bz - az) / l, nz = -(bx - ax) / l, inn = ((ax + bx - hi[2 * a] - hi[2 * z]) * nx + (az + bz - hi[2 * a + 1] - hi[2 * z + 1]) * nz) / 2, t = Math.hypot(1, inn / dy); return [nx / t, inn / dy / t, nz / t]; }, F = Array.from({ length: m }, (_, i) => N(i)), W = i => { const p = F[(i + m - 1) % m], q = F[i % m], v = [p[0] + q[0], p[1] + q[1], p[2] + q[2]], l = Math.hypot(...v) || 1; return v.map(x => x / l); };
      for (let i = 0; i < m; i++) { const a = id(i), z = id(i + 1), Na = smooth ? W(i) : F[i], Nz = smooth ? W(i + 1) : F[i], o = V(lo, a, y[e - 1], U[i], Na); V(lo, z, y[e - 1], U[i + 1], Nz); V(hi, z, y[e], U[i + 1], Nz); V(hi, a, y[e], U[i], Na); b.t[0].push(o, o + 2, o + 1, o, o + 3, o + 2); } }
    const T = r[r.length - 1], h = y[y.length - 1]; let o = -1; for (let i = 0; i < m; i++) { const a = id(i), v = b.v(T[2 * a], h, T[2 * a + 1], 0, 1, 0, T[2 * a], T[2 * a + 1], k.S.FLATROOF, k.seed, 0, 1, c[0], c[1], c[2], 0); if (o < 0) o = v; else if (i > 1) b.t[0].push(o, v, v - 1); }
  }
}
/** Where every outer wall really ends: per edge of the outline [[t0, t1, height at t0, height at t1]..], t = share of the edge. null for lofts */
export function outerWalls(q) {
  const s = straight(refit(q.shape, q.rings), q.rings); if (!s?.edges?.length || s.loft) return null; const { v, faces: F, edges: E } = s, out = Array.from({ length: q.rings.reduce((a, r) => a + r.length / 2, 0) }, () => []);
  for (let i = 0; i < E.length; i += 7) { const src = E[i + 4]; if (src < 0 || !out[src]) continue; let y0 = -.25, y1 = -.25; for (const f of [F[E[i + 2]], F[E[i + 3]]]) if (f?.p) { y0 = Math.max(y0, height(f, v, E[i])); y1 = Math.max(y1, height(f, v, E[i + 1])); } const t0 = E[i + 5], t1 = E[i + 6]; if (y0 > .3 || y1 > .3) out[src].push(t0 < t1 ? [t0, t1, y0, y1] : [t1, t0, y1, y0]); } return out;
}
/** Walls and roof only. The street edges keep the building's facade; steps on the roof get it when they are tall enough to hold a window. */
export function drawShape(q, b, d, k) {
  const s = straight(refit(q.shape, q.rings), q.rings), v = s.v, F = s.faces, E = s.edges, S = k.S, nf = h => Math.max(1, Math.min(255, Math.round(h / k.fh))), small = k.A < 420, roof = q.o?.roof?.colour, rc = roof ? [1, 3, 5].map(i => parseInt(roof.slice(i, i + 2), 16)) : null, tint = GREY[k.r3 * 4 | 0], pitch = rc || k.roofC || TARS[k.r2 * TARS.length | 0], /* felt and shingles are dark */ base = -.25;
  if (s.loft) return drawLoft(s, b, k, nf, s.crown || s.bare ? S.PLAIN : k.st, s.crown ? rc || k.roofC || GREY[2] : k.col);
  const rings = q.rings, ex = []; for (const r of rings) for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, l = Math.hypot(r[j] - r[i], r[j + 1] - r[i + 1]); ex.push(l, Math.max(1, k.bays ? k.bays(l) : Math.round(l / 3))); }
  const seats = k.slope !== undefined ? seating(s, q.rings) : null, light = seats && !rc && !k.roofC ? GREY[2] : null;
  for (const f of F) {
    if (!f.p) continue; const [x, z] = f.p, g = Math.hypot(x, z), n = 1 / Math.hypot(x, 1, z), nx = -x * n, ny = n, nz = -z * n, tile = small && g > .16, c = tile ? pitch : light || rc || k.roofC || tint, st = tile ? S.SHINGLE : g > .12 ? seats?.has(f) ? k.slope : S.PLAIN : S.FLATROOF, at = new Map(), o = i => { let m = at.get(i); if (m === undefined) at.set(i, m = b.v(v[2 * i], height(f, v, i), v[2 * i + 1], nx, ny, nz, v[2 * i], v[2 * i + 1], st, k.seed, 0, 1, c[0], c[1], c[2], 0)); return m; };
    for (let i = 0; i < f.t.length; i += 3) { const A = f.t[i], B = f.t[i + 1], C = f.t[i + 2], up = (v[2 * B] - v[2 * A]) * (v[2 * C + 1] - v[2 * A + 1]) - (v[2 * B + 1] - v[2 * A + 1]) * (v[2 * C] - v[2 * A]) > 0; b.t[0].push(o(A), up ? o(C) : o(B), up ? o(B) : o(C)); }
  }
  const glassy = !/^(stadium|warehouse|church|mosque|temple|shrine|synagogue|parking|gas|garage|theatre|cinema)$/.test(q.use?.type || ''), bowl = s.open > .08 || !!s.field, DARK = [84, 84, 86]; // bowl: stands round an open field
  const quad = (ax, az, bx, bz, l0, l1, h0, h1, nx, nz, c) => { const m = b.v(ax, l0, az, nx, 0, nz, 0, 0, S.PLAIN, k.seed, 0, 1, c[0], c[1], c[2], 0); b.v(bx, l1, bz, nx, 0, nz, 1, 0, S.PLAIN, k.seed, 0, 1, c[0], c[1], c[2], 0); b.v(bx, h1, bz, nx, 0, nz, 1, 1, S.PLAIN, k.seed, 0, 1, c[0], c[1], c[2], 0); b.v(ax, h0, az, nx, 0, nz, 0, 1, S.PLAIN, k.seed, 0, 1, c[0], c[1], c[2], 0); b.t[0].push(m, m + 2, m + 1, m, m + 3, m + 2); };
  const rake = (ax, az, bx, bz, nx, nz, len, y0, la, le, c) => {
    const h = Math.min(la, le), P = t => [ax + (bx - ax) * t, az + (bz - az) * t], D = .3, slab = (y, t0, t1, w, cc) => { const p = P(t0), e = P(t1); quad(p[0] + nx * D, p[1] + nz * D, e[0] + nx * D, e[1] + nz * D, y, y, y + w, y + w, nx, nz, cc); };
    quad(ax, az, bx, bz, y0, y0, la, le, nx, nz, DARK); quad(ax + nx * D, az + nz * D, bx + nx * D, bz + nz * D, la - 1.5, le - 1.5, la + .2, le + .2, nx, nz, c);
    const m = Math.max(1, Math.round((h - y0) / 6)); for (let j = 1; j < m; j++) slab(y0 + (h - y0) * j / m, 0, 1, .9, c);
    const n = Math.max(1, Math.round(len / 7.5)), w = .45 / len; for (let j = 0; j < n; j++) { const t = (j + .5) / n, y = la + (le - la) * t - 1.5, p = P(t - w), e = P(t + w), tx = (bx - ax) / len, tz = (bz - az) / len; slab(y0, t - w, t + w, y - y0, c); quad(p[0], p[1], p[0] + nx * D, p[1] + nz * D, y0, y0, y, y, -tx, -tz, c); quad(e[0] + nx * D, e[1] + nz * D, e[0], e[1], y0, y0, y, y, tx, tz, c); }
  };
  for (let i = 0; i < E.length; i += 7) {
    let a = E[i], e = E[i + 1], l = F[E[i + 2]], r = F[E[i + 3]], src = E[i + 4], t0 = E[i + 5], t1 = E[i + 6]; let la = l ? height(l, v, a) : base, le = l ? height(l, v, e) : base, ra = r ? height(r, v, a) : base, re = r ? height(r, v, e) : base; if (l && !l.p) la = le = base; if (r && !r.p) ra = re = base;
    if (Math.abs(la - ra) < .02 && Math.abs(le - re) < .02) continue; if (la + le < ra + re) { [a, e] = [e, a]; [la, le, ra, re] = [re, ra, le, la]; [t0, t1] = [t1, t0]; [l, r] = [r, l]; } // now the high side is left of a -> e
    const ax = v[2 * a], az = v[2 * a + 1], bx = v[2 * e], bz = v[2 * e + 1], len = Math.hypot(bx - ax, bz - az); if (len < .01) continue; const top = Math.max(la, le), low = Math.min(ra, re), out = src >= 0, W = out && k.wallOf ? k.wallOf(src) : null, even = Math.min(la, le) - Math.max(ra, re), face = out || glassy && top - low > 2 * k.fh && even > 2.6 && l && l.A > 90, st = W?.sty ?? (face ? k.st : seats && !out && top - low > 2.6 && k.inner !== undefined && (seats.has(l) || seats.has(r)) && bowl ? k.inner : S.PLAIN), nx = (bz - az) / len, nz = -(bx - ax) / len, c = W?.col || k.col, w = src >= 0 ? ex[2 * src + 1] : 0, u0 = out ? t0 * w : 0, u1 = out ? t1 * w : k.bays ? k.bays(len) : 0;
    // a wall that rises from a roof has storeys of its own between that roof and its edge; an outer one those of its plan
    const own = !out && face && k.wallOf ? Math.max(1, Math.floor(even / k.fh + .25)) : 0, fh = W ? W.fh : own ? even / own : k.fh, foot = own ? Math.max(ra, re) : 0, n = W ? k.nf : own || nf(top), y = h => (h - foot) / fh, V = (x, h, z, u, rows = own ? own + 1 : 0, g0 = 0, g = 0) => { const i = b.v(x, h, z, nx, 0, nz, u, y(h), st, k.seed, st === S.BLIND ? W?.skin || k.skin || 5 : g << 2, n, c[0], c[1], c[2], g0); if (rows && b.a) b.a[i * 4 + 3] = rows; return i; };
    // a tier high above the next one in a stand is a roof over seats, not a solid wall: a bright rim and shade below it
    if (!out && bowl && la - ra > 5 && le - re > 5) { quad(ax, az, bx, bz, ra, re, la - 1.4, le - 1.4, nx, nz, DARK); quad(ax, az, bx, bz, la - 1.4, le - 1.4, la, le, nx, nz, c); continue; }
    // seats right up to the outline: nothing but their frame and walkways below, no front with windows
    if (out && seats && (seats.has(l) || s.field && s.stands) && Math.min(la - ra, le - re) > 5) { rake(ax, az, bx, bz, nx, nz, len, ra, la, le, c); continue; }
    if ((la - ra) * (le - re) < -1e-4) { const t = (la - ra) / (la - ra - le + re), mx = ax + (bx - ax) * t, mz = az + (bz - az) * t, my = la + (le - la) * t, um = u0 + (u1 - u0) * t, m = V(ax, ra, az, u0), p = V(ax, la, az, u0), o = V(mx, my, mz, um), f = V(bx, re, bz, u1), g = V(bx, le, bz, u1); b.t[0].push(m, p, o, o, f, g); continue; }
    for (const [p, r1, rows, g0, g] of W && (st === k.st || W.sty !== undefined) ? u0 < u1 ? W.cut(u0, u1) : W.cut(u1, u0).reverse().map(p => [p[1], p[0], p[2], p[3], p[4]]) : [[u0, u1]]) { const f = u1 === u0 ? 0 : (p - u0) / (u1 - u0), e = u1 === u0 ? 1 : (r1 - u0) / (u1 - u0), X = t => ax + (bx - ax) * t, Z = t => az + (bz - az) * t, m = V(X(f), ra + (re - ra) * f, Z(f), p, rows, g0, g); V(X(e), ra + (re - ra) * e, Z(e), r1, rows, g0, g); V(X(e), la + (le - la) * e, Z(e), r1, rows, g0, g); V(X(f), la + (le - la) * f, Z(f), p, rows, g0, g); b.t[0].push(m, m + 2, m + 1, m, m + 3, m + 2); }
  }
}
