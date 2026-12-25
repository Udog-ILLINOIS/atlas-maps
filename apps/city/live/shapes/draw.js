// Draws one measured shape with the world's own facade styles: k comes from world/buildings.js, shape from measure.js. No three.js.
import { height } from './measure.js';
import { refit } from './refit.js';
const GREY = [[186, 184, 178], [150, 146, 140], [206, 203, 196], [128, 126, 122]];
/** Which faces of a stadium are open seating: they rise away from the field at the pitch of a stand, and nothing higher stands between them and the field. Everything else is roof. */
export function seating(s, rings = []) {
  const v = s.v, F = s.faces, out = new Set(), tri = [], mid = f => { let x = 0, z = 0, A = 0; for (let i = 0; i < f.t.length; i += 3) { const [a, b, c] = [f.t[i], f.t[i + 1], f.t[i + 2]], k = Math.abs((v[2 * b] - v[2 * a]) * (v[2 * c + 1] - v[2 * a + 1]) - (v[2 * c] - v[2 * a]) * (v[2 * b + 1] - v[2 * a + 1])) / 2 + 1e-9; A += k; x += k * (v[2 * a] + v[2 * b] + v[2 * c]) / 3; z += k * (v[2 * a + 1] + v[2 * b + 1] + v[2 * c + 1]) / 3; } return [x / A, z / A, A]; };
  let fx = 0, fz = 0, fa = 0; for (const f of F) if (!f.p) { const [x, z, A] = mid(f); fx += x * A; fz += z * A; fa += A; } for (const r of rings.slice(1)) { let a = 0, x = 0, z = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const k = (r[j] - r[0]) * (r[i + 1] - r[1]) - (r[i] - r[0]) * (r[j + 1] - r[1]); a += k; x += k * (r[j] + r[i] + r[0]) / 3; z += k * (r[j + 1] + r[i + 1] + r[1]) / 3; } if (Math.abs(a) > 1) { fx += x / a * Math.abs(a) / 2; fz += z / a * Math.abs(a) / 2; fa += Math.abs(a) / 2; } } // the field may be a hole in the outline
  if (fa < 500) return out; fx /= fa; fz /= fa;
  for (const f of F) if (f.p) for (let i = 0; i < f.t.length; i += 3) tri.push([f.t[i], f.t[i + 1], f.t[i + 2], f]);
  const top = (x, z) => { let m = 0; for (const [a, b, c, f] of tri) { const ax = v[2 * a] - x, az = v[2 * a + 1] - z, bx = v[2 * b] - x, bz = v[2 * b + 1] - z, cx = v[2 * c] - x, cz = v[2 * c + 1] - z, p = ax * bz - az * bx, q = bx * cz - bz * cx, r = cx * az - cz * ax; if (p >= 0 && q >= 0 && r >= 0 || p <= 0 && q <= 0 && r <= 0) m = Math.max(m, Math.min(f.hi, f.p[0] * x + f.p[1] * z + f.p[2])); } return m; };
  for (const f of F) { if (!f.p) continue; const g = Math.hypot(f.p[0], f.p[1]); if (g < .14 || g > .95) continue; const [x, z, A] = mid(f), dx = x - fx, dz = z - fz, d = Math.hypot(dx, dz); if (A < 12 || (f.p[0] * dx + f.p[1] * dz) / (g * d) < .5) continue; const y = f.p[0] * x + f.p[1] * z + f.p[2]; let free = true; for (let t = 4; t < d && t < 90 && free; t += 3) if (top(x - dx / d * t, z - dz / d * t) > y + 1.2) free = false; if (free) out.add(f); }
  return out;
}
/** Walls and roof only. The street edges keep the building's facade; steps on the roof get it when they are tall enough to hold a window. */
export function drawShape(q, b, d, k) {
  const s = refit(q.shape, q.rings), v = s.v, F = s.faces, E = s.edges, S = k.S, nf = h => Math.max(1, Math.min(255, Math.round(h / k.fh))), small = k.A < 420, roof = q.o?.roof?.colour, rc = roof ? [1, 3, 5].map(i => parseInt(roof.slice(i, i + 2), 16)) : null, tint = GREY[k.r3 * 4 | 0], pitch = rc || k.roofC || tint, base = -.25;
  const rings = q.rings, ex = []; for (const r of rings) for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, l = Math.hypot(r[j] - r[i], r[j + 1] - r[i + 1]); ex.push(l, Math.max(1, k.bays ? k.bays(l) : Math.round(l / 3))); }
  const seats = k.slope !== undefined ? seating(s, q.rings) : null, light = seats && !rc && !k.roofC ? GREY[2] : null;
  for (const f of F) {
    if (!f.p) continue; const [x, z] = f.p, g = Math.hypot(x, z), n = 1 / Math.hypot(x, 1, z), nx = -x * n, ny = n, nz = -z * n, tile = small && g > .16, c = tile ? pitch : light || rc || k.roofC || tint, st = tile ? S.SHINGLE : g > .12 ? seats?.has(f) ? k.slope : S.PLAIN : S.FLATROOF, at = new Map(), o = i => { let m = at.get(i); if (m === undefined) at.set(i, m = b.v(v[2 * i], height(f, v, i), v[2 * i + 1], nx, ny, nz, v[2 * i], v[2 * i + 1], st, k.seed, 0, 1, c[0], c[1], c[2], 0)); return m; };
    for (let i = 0; i < f.t.length; i += 3) { const A = f.t[i], B = f.t[i + 1], C = f.t[i + 2], up = (v[2 * B] - v[2 * A]) * (v[2 * C + 1] - v[2 * A + 1]) - (v[2 * B + 1] - v[2 * A + 1]) * (v[2 * C] - v[2 * A]) > 0; b.t[0].push(o(A), up ? o(C) : o(B), up ? o(B) : o(C)); }
  }
  const glassy = !/^(stadium|warehouse|church|mosque|temple|shrine|synagogue|parking|gas|garage|theatre|cinema)$/.test(q.use?.type || ''), bowl = s.open > .08, DARK = [84, 84, 86]; // bowl: stands round an open field
  const quad = (ax, az, bx, bz, l0, l1, h0, h1, nx, nz, c) => { const m = b.v(ax, l0, az, nx, 0, nz, 0, 0, S.PLAIN, k.seed, 0, 1, c[0], c[1], c[2], 0); b.v(bx, l1, bz, nx, 0, nz, 1, 0, S.PLAIN, k.seed, 0, 1, c[0], c[1], c[2], 0); b.v(bx, h1, bz, nx, 0, nz, 1, 1, S.PLAIN, k.seed, 0, 1, c[0], c[1], c[2], 0); b.v(ax, h0, az, nx, 0, nz, 0, 1, S.PLAIN, k.seed, 0, 1, c[0], c[1], c[2], 0); b.t[0].push(m, m + 2, m + 1, m, m + 3, m + 2); };
  for (let i = 0; i < E.length; i += 7) {
    let a = E[i], e = E[i + 1], l = F[E[i + 2]], r = F[E[i + 3]], src = E[i + 4], t0 = E[i + 5], t1 = E[i + 6]; let la = l ? height(l, v, a) : base, le = l ? height(l, v, e) : base, ra = r ? height(r, v, a) : base, re = r ? height(r, v, e) : base; if (l && !l.p) la = le = base; if (r && !r.p) ra = re = base;
    if (Math.abs(la - ra) < .02 && Math.abs(le - re) < .02) continue; if (la + le < ra + re) { [a, e] = [e, a]; [la, le, ra, re] = [re, ra, le, la]; [t0, t1] = [t1, t0]; [l, r] = [r, l]; } // now the high side is left of a -> e
    const ax = v[2 * a], az = v[2 * a + 1], bx = v[2 * e], bz = v[2 * e + 1], len = Math.hypot(bx - ax, bz - az); if (len < .01) continue; const top = Math.max(la, le), low = Math.min(ra, re), out = src >= 0, face = out || glassy && top - low > 2 * k.fh && l && l.A > 90, st = face ? k.st : k.inner !== undefined && !out && top - low > 2.6 ? k.inner : S.PLAIN, nx = (bz - az) / len, nz = -(bx - ax) / len, n = nf(top), c = k.col, w = src >= 0 ? ex[2 * src + 1] : 0, u0 = out ? t0 * w : 0, u1 = out ? t1 * w : k.bays ? k.bays(len) : 0, y = h => h / k.fh, V = (x, h, z, u) => b.v(x, h, z, nx, 0, nz, u, y(h), st, k.seed, 0, n, c[0], c[1], c[2], 0);
    // a tier high above the next one in a stand is a roof over seats, not a solid wall: a bright rim and shade below it
    if (!out && bowl && la - ra > 5 && le - re > 5) { quad(ax, az, bx, bz, ra, re, la - 1.4, le - 1.4, nx, nz, DARK); quad(ax, az, bx, bz, la - 1.4, le - 1.4, la, le, nx, nz, c); continue; }
    if ((la - ra) * (le - re) < -1e-4) { const t = (la - ra) / (la - ra - le + re), mx = ax + (bx - ax) * t, mz = az + (bz - az) * t, my = la + (le - la) * t, um = u0 + (u1 - u0) * t, m = V(ax, ra, az, u0), p = V(ax, la, az, u0), o = V(mx, my, mz, um), f = V(bx, re, bz, u1), g = V(bx, le, bz, u1); b.t[0].push(m, p, o, o, f, g); continue; }
    const m = V(ax, ra, az, u0); V(bx, re, bz, u1); V(bx, le, bz, u1); V(ax, la, az, u0); b.t[0].push(m, m + 2, m + 1, m, m + 3, m + 2);
  }
}
