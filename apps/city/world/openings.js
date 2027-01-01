// A window or a door at its own place and size: one quad in the near detail, drawn crisply by the building shader (style S.SASH). No three.js.
import { S } from './geo.js';
/** kinds: what stands in the opening */
export const W = { SASH: 0, PAIR: 1, WIDE: 2, CASEMENT: 3, BLOCK: 4, PANES: 5, FIXED: 6, DOOR: 7 };
/** surrounds: brick on end over it and a stone sill, stone sill and lintel, painted boards, bare metal, stone all round, only a sill */
export const TRIM = { BRICK: 0, STONE: 1, WOOD: 2, METAL: 3, FULL: 4, SILL: 5 };
/** From (ax, az) towards (cx, cz), outside on the right hand: the opening m0..m1 metres along, y0..y1 high, `out` metres before the wall. The opening and the strips of its surround are quads of their own, so nothing has to be cut out */
export function opening(d, ax, az, cx, cz, m0, m1, y0, y1, { kind = W.SASH, trim = TRIM.STONE, arch = 0, seed = 0, frame = [236, 234, 228], out = .03 } = {}) {
  const l = Math.hypot(cx - ax, cz - az) || 1, ux = (cx - ax) / l, uz = (cz - az) / l, nx = uz, nz = -ux, w = Math.min(5.1, m1 - m0), h = Math.min(5.1, y1 - y0), k = kind | arch << 3 | trim << 5, dw = Math.round(w * 50), dh = Math.round(h * 50), door = kind === W.DOOR;
  const Q = (a, b, lo, hi, o = out) => { const V = (u, v) => d.v(ax + ux * (m0 + u) + nx * o, y0 + v, az + uz * (m0 + u) + nz * o, nx, 0, nz, u, v, S.SASH, seed, k, dw, frame[0], frame[1], frame[2], dh), i = V(a, lo); V(b, lo); V(b, hi); V(a, hi); d.t[0].push(i, i + 2, i + 1, i, i + 3, i + 2); };
  if (trim === TRIM.WOOD || trim === TRIM.FULL) { Q(-.12, w + .12, door ? 0 : -.13, h + (trim === TRIM.WOOD ? .16 : .21)); return; }
  Q(0, w, 0, h); if (!door && trim !== TRIM.METAL) Q(-.09, w + .09, -.13, 0, out + .03); if (trim === TRIM.STONE || trim === TRIM.BRICK) Q(-.12, w + .12, h, h + .21, out + .01);
}
/** Iron or wooden railing from a to c, h metres high: pointed bars and two rails; ye: its foot at the far end, on a stair; gap: metres between the bars */
export function picket(d, ax, az, cx, cz, y, h, c = [22, 23, 24], ye = y, gap = .15) {
  const l = Math.hypot(cx - ax, cz - az); if (l < .2) return; const ux = (cx - ax) / l, uz = (cz - az) / l, nx = uz, nz = -ux, V = (m, v) => d.v(ax + ux * m, y + (ye - y) * m / l + v, az + uz * m, nx, 0, nz, 0, 0, S.PLAIN, 0, 0, 0, c[0], c[1], c[2], 0), T = d.t[0];
  for (const v of [.1, h - .12]) { const i = V(0, v); V(l, v); V(l, v + .04); V(0, v + .04); T.push(i, i + 2, i + 1, i, i + 3, i + 2); }
  const n = Math.max(1, Math.round(l / gap)); for (let i = 0; i <= n; i++) { const m = l * i / n, post = i === 0 || i === n || i % 14 === 0, b = post ? .03 : .014, k = V(m - b, 0); V(m + b, 0); V(m, h + (post ? .12 : 0)); T.push(k, k + 2, k + 1); }
}
