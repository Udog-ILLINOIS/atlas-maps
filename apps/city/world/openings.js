// A window or a door at its own place and size: one quad in the near detail, drawn crisply by the building shader (style S.SASH). No three.js.
import { S } from './geo.js';
/** kinds: what stands in the opening */
export const W = { SASH: 0, PAIR: 1, WIDE: 2, CASEMENT: 3, BLOCK: 4, PANES: 5, FIXED: 6, DOOR: 7 };
/** surrounds: brick on end over it and a stone sill, stone sill and lintel, painted boards, bare metal, stone all round, only a sill */
export const TRIM = { BRICK: 0, STONE: 1, WOOD: 2, METAL: 3, FULL: 4, SILL: 5 };
/** Part of a detail buffer for what is thinner than a pixel from 90 m on */
export const FINE = 6;
/** From (ax, az) towards (cx, cz), outside on the right hand: the opening m0..m1 metres along, y0..y1 high, `out` metres before the wall. The opening and the strips of its surround are quads of their own, so nothing has to be cut out */
export function opening(d, ax, az, cx, cz, m0, m1, y0, y1, { kind = W.SASH, trim = TRIM.STONE, arch = 0, seed = 0, frame = [236, 234, 228], out = .03 } = {}) {
  const l = Math.hypot(cx - ax, cz - az) || 1, ux = (cx - ax) / l, uz = (cz - az) / l, nx = uz, nz = -ux, w = Math.min(5.1, m1 - m0), h = Math.min(5.1, y1 - y0), k = kind | arch << 3 | trim << 5, dw = Math.round(w * 50), dh = Math.round(h * 50), door = kind === W.DOOR;
  const Q = (a, b, lo, hi, o = out) => { const V = (u, v) => d.v(ax + ux * (m0 + u) + nx * o, y0 + v, az + uz * (m0 + u) + nz * o, nx, 0, nz, u, v, S.SASH, seed, k, dw, frame[0], frame[1], frame[2], dh), i = V(a, lo); V(b, lo); V(b, hi); V(a, hi); d.t[0].push(i, i + 2, i + 1, i, i + 3, i + 2); };
  if (arch > 1) { // round head (2) or full circle (3): the pane itself has that shape, so no corner has to be hidden
    const R = w / 2, c = arch === 3 ? h / 2 : h - R, n = 14, o = d.n, V = (u, v) => d.v(ax + ux * (m0 + u) + nx * out, y0 + v, az + uz * (m0 + u) + nz * out, nx, 0, nz, u, v, S.SASH, seed, k, dw, frame[0], frame[1], frame[2], dh); V(R, c); const P = []; if (arch === 2) P.push([0, 0], [w, 0]); for (let i = 0; i <= (arch === 3 ? n * 2 - 1 : n); i++) { const a = Math.PI * i / n; P.push([R + R * Math.cos(a), c + (arch === 3 ? h / 2 : R) * Math.sin(a)]); }
    for (const [u, v] of P) V(u, v); for (let i = 0; i < P.length; i++) d.t[0].push(o, o + 1 + (i + 1) % P.length, o + 1 + i); if (arch === 2 && !door) Q(-.09, w + .09, -.13, 0, out + .03); return; }
  if (trim === TRIM.WOOD || trim === TRIM.FULL) { Q(-.12, w + .12, door ? 0 : -.13, h + (trim === TRIM.WOOD ? .16 : .21)); return; }
  if (trim === TRIM.SILL && !door) { Q(0, w, -.13, h); return; }
  Q(0, w, 0, h); if (!door && trim !== TRIM.METAL) Q(-.09, w + .09, -.13, 0, out + .03); if (trim === TRIM.STONE || trim === TRIM.BRICK) Q(-.12, w + .12, h, h + .21, out + .01);
}
/** Iron or wooden railing from a to c, h metres high: pointed bars and two rails; ye: its foot at the far end, on a stair; gap: metres between the bars, wide: half a bar. All of it goes into the FINE part of the buffer, which is not drawn from afar */
export function picket(d, ax, az, cx, cz, y, h, c = [22, 23, 24], ye = y, gap = .2, wide = .014) {
  const l = Math.hypot(cx - ax, cz - az); if (l < .2) return; const ux = (cx - ax) / l, uz = (cz - az) / l, nx = uz, nz = -ux, V = (m, v) => d.v(ax + ux * m, y + (ye - y) * m / l + v, az + uz * m, nx, 0, nz, 0, 0, S.PLAIN, 0, 0, 0, c[0], c[1], c[2], 0), T = d.t[FINE];
  for (const v of [.1, h - .12]) { const i = V(0, v); V(l, v); V(l, v + .04); V(0, v + .04); T.push(i, i + 2, i + 1, i, i + 3, i + 2); }
  const n = Math.max(1, Math.round(l / gap)); for (let i = 0; i <= n; i++) { const m = l * i / n, post = i === 0 || i === n || i % 11 === 0, b = post ? .03 : wide, k = V(m - b, 0); V(m + b, 0); V(m, h + (post ? .12 : 0)); T.push(k, k + 2, k + 1); }
}
/** Steps from (x, z) outwards along (nx, nz): n of them, each `run` deep, from height y down to the ground, `half` metres to either side. Only what can be seen: treads, fronts and the two flanks */
export function steps(d, x, z, nx, nz, half, n, run, y, c, open = false) {
  const sx = -nz, sz = nx, T = d.t[0], V = (k, s, h, a, b, e) => d.v(x + nx * k + sx * s, h, z + nz * k + sz * s, a, b, e, 0, 0, S.PLAIN, 0, 0, 1, c[0], c[1], c[2], 0), P = (i, j) => d.p[i * 3 + j], quad = (a, b, e, f) => { let k = 0; for (let j = 0; j < 3; j++) { const u = (j + 1) % 3, v = (j + 2) % 3; k += ((P(b, u) - P(a, u)) * (P(e, v) - P(a, v)) - (P(b, v) - P(a, v)) * (P(e, u) - P(a, u))) * d.a[a * 4 + j]; } if (k > 0) T.push(a, b, e, a, e, f); else T.push(a, e, b, a, f, e); };
  for (let i = 1; i < n; i++) { const k0 = (i - 1) * run, k1 = k0 + run, h = y - i * y / n, lo = open ? h - .07 : h - y / n; let a = V(k0, -half, h, 0, 1, 0), b = V(k0, half, h, 0, 1, 0), e = V(k1, half, h, 0, 1, 0), f = V(k1, -half, h, 0, 1, 0); quad(a, b, e, f); a = V(k1, -half, h, nx, 0, nz); b = V(k1, half, h, nx, 0, nz); e = V(k1, half, lo, nx, 0, nz); f = V(k1, -half, lo, nx, 0, nz); quad(a, b, e, f);
    for (const s of [-1, 1]) { const g = open ? h - .22 : 0, A = V(k0, s * half, h, sx * s, 0, sz * s), B = V(k1, s * half, h, sx * s, 0, sz * s), C = V(k1, s * half, g, sx * s, 0, sz * s), D = V(k0, s * half, g, sx * s, 0, sz * s); quad(A, B, C, D); } }
}
