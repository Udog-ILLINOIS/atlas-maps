// Buildings: footprint + height + neighbourhood -> facade style, roof, balconies, ledges, signs, neon. No three.js.
import { earcut } from './earcut.js';
import { D, look, clamp, hash1, inPoly, ringArea, offsetLine, segDist } from './worlddata.js';
import { S, SIGN_N } from './geo.js';
import { hooks } from '../live/hooks.js';
import { useStyle, region, plan, dress, crown } from './fronts.js';

const hex = h => [h >> 16 & 255, h >> 8 & 255, h & 255];
const PASTEL = [0xf6d5c3, 0xf3e3b8, 0xbfe0d3, 0xc9dcee, 0xf2c4c9, 0xf7efe2, 0xe9d3e6, 0xf4c9a0, 0xd4e6b8, 0xfaf3ea, 0xaad7d8, 0xf5e9d0].map(hex), ACCENT = [0x2fa8a0, 0xe8657a, 0xf08a4b, 0x5b8fd0, 0xd9a441, 0x8d6bb5, 0x3f9c7a, 0xd24d57].map(hex);
const STUCCO = [0xf1e8da, 0xe9d8bf, 0xf4ead7, 0xe6cdb0, 0xd9e2dc, 0xf0d9c6, 0xf6f1e8, 0xe3c7a4, 0xcfd9e0, 0xefe0b6].map(hex), CUBAN = [0xf2c879, 0xe88f6f, 0x8fc6b7, 0xf0e2c4, 0x9dbfd8, 0xe7a6a0, 0xf4efe4, 0xc8d59b, 0xe6b25e].map(hex);
const TINTS = [0xeee9df, 0xe6dccb, 0xdfe0dc, 0xf2eee6, 0xd9cdbb, 0xcdd3d4, 0xe9dfcf, 0xc9c3b6, 0xdcd3c4, 0xb9c1bd, 0xe4d2bd, 0xf0ece4, 0xd3c0a8, 0xc7cfd6].map(hex), TOWER = [0xf5f4f0, 0xe9e7e1, 0xf7f3ea, 0xdcdedd, 0xe7ddd0, 0xeef1f2, 0xd2d5d6].map(hex), OFFICE = [0xc9b9a2, 0xd8d1c4, 0xb9bec2, 0xa99a88, 0xe0dcd3, 0x9aa3a8].map(hex), WARE = [0xe9e4da, 0xc9c5bd, 0xb8683f, 0xd9d2c3, 0x8e9aa3, 0xf2eee6, 0x5d646b, 0xd7b98a].map(hex);
const ROOFT = [0xb5653f, 0xa8553a, 0xc27a50, 0x9c5a45, 0xd0c8bb, 0x8d8a86].map(hex), NEON = [[255, 40, 130], [30, 220, 255], [255, 120, 30], [150, 70, 255], [40, 255, 170], [255, 70, 60], [255, 210, 80]], WHITE = [246, 246, 243];

// outside Miami: wall and roof colours by building custom
const BRICKS = [0x8f5544, 0x82493b, 0x9c6351, 0x73443a, 0xa87b5e, 0xbd9a78, 0x8a5c4a, 0xb9a386, 0x694038, 0x995443, 0xc7b699, 0x87604f].map(hex), LIME = [0xe6dcc6, 0xded2ba, 0xece4d3, 0xd8cbb2, 0xe9dfc9].map(hex), SIDING = [0xeceae4, 0xcfd6d6, 0xb9c4b2, 0xa9b8c4, 0xd9cdb8, 0x8f9da3, 0xf3f0e8, 0xb7a58d, 0x9fb0a0, 0xe3d9c2].map(hex);
const PLASTER = [0xe9cf9f, 0xe2b98a, 0xf0e2c6, 0xd9a07c, 0xe8d8b8, 0xf2e9d8, 0xcfae8c, 0xe6c6a8].map(hex), GREYS = [0xd9d8d3, 0xc7c6c0, 0xe8e6e0, 0xb7b2a8, 0xa9a59c, 0xcfc4b2, 0xdedad0, 0x9b9a96].map(hex), SLATE = [0x4c4a48, 0x5a5550, 0x6a5c50, 0x3f4245, 0x73695f].map(hex);
function flats(q, r, a, h, wall) { // streets of adjoining houses
  if (q.kind === 'industrial') return S.WAREHOUSE; if (h > 48) return r < .3 ? S.GLASS : S.CONDO; if (a < 62) return S.PLAIN;
  if (wall === 'brick') return h > 19 ? r < .62 ? S.BRICK : r < .85 ? S.CONDO : S.OFFICE : r < .9 || h > 8 ? S.BRICK : S.HOUSE;
  if (wall === 'stone') return h > 32 ? S.CONDO : h > 8 ? r < .86 ? S.STONE : S.MIDRISE : S.MIDRISE;
  if (wall === 'plaster') return h > 24 ? S.CONDO : r < .93 ? S.MIDRISE : S.OFFICE;
  if (wall === 'tile') return h > 24 ? r < .5 ? S.CONDO : S.OFFICE : h < 8.5 && a < 160 ? S.HOUSE : r < .75 ? S.MIDRISE : S.OFFICE;
  return h > 22 ? S.CONDO : q.kind === 'commercial' && h < 9 ? S.SHOP : r < .8 ? S.MIDRISE : S.SHOP;
}
/** Facade material from the data beats the district's usual wall. */
const MAT = { brick: 'brick', stone: 'stone', sandstone: 'stone', limestone: 'stone', marble: 'stone', glass: 'glass', mirror: 'glass', plaster: 'plaster', stucco: 'stucco', concrete: 'plaster', cement_block: 'plaster', tiles: 'tile' };
/** Mapped colours are often plain colour names (#FF0000): keep the hue, drop to what paint and brick reach outdoors. */
export const calm = c => { if (!c) return c; const m = Math.max(...c), n = Math.min(...c), s = m ? (m - n) / m : 0; if (s < .55) return c; const k = .55 / s, t = m > 200 ? .86 : 1; return c.map(v => Math.round((m - (m - v) * k) * t)); };
const TALL = new Set(['office', 'apartments', 'hotel', 'flats', 'shop', '', 'hospital', 'university', 'civic']);
/** Glass: tone from the mapped colour, else dark bronze or black for the highest towers and blue or green for the others. -> [seed 0..255, wall colour] */
function glass(q, r) {
  const c = calm(q.fac?.col || q.col), H = q.fac?.H || q.h; let k = c ? Math.max(...c) < 90 ? 3 : c[2] > c[0] * 1.12 ? 0 : c[1] > c[0] * 1.08 ? 1 : c[0] > c[2] * 1.2 ? 2 : 4 : H > 150 ? r < .45 ? 3 : r < .7 ? 2 : r < .9 ? 0 : 1 : r < .35 ? 0 : r < .6 ? 1 : r < .7 ? 2 : r < .85 ? 3 : 4;
  return [[50, 120, 180, 235, 250][k], k === 3 ? [34, 34, 37] : k === 4 ? c || [226, 228, 228] : k === 2 ? [70, 58, 46] : [120, 134, 142]];
}
export function styleOf(q, dist) {
  { const f = q.fac, H = f ? f.H : q.h, t = f ? f.type : q.use?.type || '', lk = look(), m = f?.material || q.o?.material; if (lk && f?.bare) return S.PLAIN; /* tall, in parts, and nobody mapped a use or a storey: a structure, not a house */ if (lk && H > 30 && q.A > 60 && TALL.has(t)) { const w = MAT[m], r = hash1((f ? f.id : q.id) ^ 0x3c6), home = /apartments|flats|hotel/.test(t); if (w === 'glass') return S.GLASS; if (w === 'brick' || w === 'stone') return S.BRICK; if (w || m === 'metal') return home ? S.CONDO : S.OFFICE; const c = f?.col || q.col; if (c && Math.max(...c) < 90) return S.GLASS; if (H > 60) return home ? r < .3 ? S.GLASS : r < .5 && H < 160 ? S.BRICK : S.CONDO : r < .5 ? S.GLASS : r < .8 ? S.OFFICE : H < 160 ? S.BRICK : S.OFFICE; } }
  const h = q.h - q.mh, a = Math.abs(ringArea(q.rings[0])), r = hash1(q.id ^ 0x5bd1), k = q.kind;
  if (k === 'parking' || k === 'garage' && h > 6) return S.GARAGE; if (k === 'roof' || k === 'shed' || k === 'carport' || k === 'shelter') return S.PLAIN; if (k === 'warehouse' || k === 'industrial' || k === 'hangar') return S.WAREHOUSE;
  const lk = look(), wm = lk && (MAT[q.o?.material] || lk.wall); if (lk && q.use) { const s = useStyle(q, h, wm, r); if (s !== null) return s; if (wm === 'glass' && h > 9) return S.GLASS; return q.use.type === 'row' && lk.wall !== 'brick' && lk.wall !== 'stone' && h < 9 ? S.HOUSE : flats(q, r, a, h, wm); }
  if (lk && dist !== D.INDUSTRY) { if (dist === D.FLATS || dist === D.DOWNTOWN && h < 40 && r < .55) return flats(q, r, a, h, lk.wall); if (dist === D.HOUSES && a < 420 && h < 12 && q.kind !== 'commercial') return S.HOUSE; if (dist === D.HOUSES && h > 6 && h < 20 && /brick|stone/.test(lk.wall)) return S.BRICK; }
  if (lk && h > 40 && lk.climate > 1) return r < .32 ? S.GLASS : r < .56 ? S.OFFICE : r < .80 ? /brick|stone/.test(lk.wall) && h < 160 ? S.BRICK : S.OFFICE : S.CONDO;
  if (h > 48) return dist === D.DOWNTOWN ? r < .42 ? S.GLASS : r < .85 ? S.CONDO : S.OFFICE : r < .24 ? S.GLASS : r < .94 ? S.CONDO : S.OFFICE;
  if (h > 19) { if (k === 'office' || dist === D.DOWNTOWN) return r < .3 ? S.GLASS : r < .75 ? S.OFFICE : S.CONDO; return r < .7 ? S.CONDO : r < .85 ? S.MIDRISE : S.OFFICE; }
  if (dist === D.DECO) return a < 45 ? S.HOUSE : S.DECO; if (dist === D.BEACHN && h > 7) return r < .55 ? S.DECO : S.MIDRISE;
  if (h > 8.5) return dist === D.ARTS && r < .5 ? S.WAREHOUSE : S.MIDRISE; if (a > 1400) return k === 'retail' || k === 'commercial' ? S.SHOP : S.WAREHOUSE;
  if (dist === D.ARTS || dist === D.INDUSTRY) return a > 190 ? r < .72 ? S.WAREHOUSE : S.SHOP : S.HOUSE; if (dist === D.DOWNTOWN || dist === D.EDGE || k === 'retail' || k === 'commercial') return S.SHOP;
  return a > 420 ? r < .5 ? S.MIDRISE : S.SHOP : S.HOUSE;
}
const STAND = [[232, 228, 214], [214, 206, 188], [206, 210, 212], [190, 178, 158]];
const FH = { [S.HOUSE]: 3.2, [S.DECO]: 3.5, [S.GLASS]: 3.9, [S.CONDO]: 3.15, [S.OFFICE]: 3.8, [S.WAREHOUSE]: 5.5, [S.SHOP]: 4.6, [S.GARAGE]: 3.1, [S.PLAIN]: 3, [S.MIDRISE]: 3.2, [S.BRICK]: 3.4, [S.STONE]: 3.4, [S.GOTHIC]: 9, [S.SCHOOL]: 3.9, [S.STADIUM]: 6.2, [S.SEATS]: 3 }, BAY = { [S.HOUSE]: 3.4, [S.DECO]: 3.1, [S.GLASS]: 1.6, [S.CONDO]: 3.6, [S.OFFICE]: 2.9, [S.WAREHOUSE]: 6, [S.SHOP]: 4.2, [S.GARAGE]: 5.4, [S.PLAIN]: 3, [S.MIDRISE]: 3.3, [S.BRICK]: 2.5, [S.STONE]: 2.3, [S.GOTHIC]: 3.4, [S.SCHOOL]: 3.6, [S.STADIUM]: 5, [S.SEATS]: 3 };

/** Rectangles (at most four, along the main axis c,s) which together cover an L, T or U plan, or null. -> [u0, v0, u1, v1, open gable low, high, ridge along u] */
export function wings(ring, c, s, A) {
  const n = ring.length / 2; if (n > 40) return null; const P = []; for (let i = 0; i < ring.length; i += 2) P.push(ring[i] * c + ring[i + 1] * s, -ring[i] * s + ring[i + 1] * c);
  const cuts = o => { const v = []; for (let i = o; i < P.length; i += 2) v.push(P[i]); v.sort((a, b) => a - b); const r = [v[0]]; for (const x of v) if (x - r[r.length - 1] > .7) r.push(x); return r; }, U = cuts(0), V = cuts(1), nu = U.length - 1, nv = V.length - 1; if (nu < 1 || nv < 1 || nu * nv > 400) return null;
  const inn = new Uint8Array(nu * nv), used = new Uint8Array(nu * nv); for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) inn[j * nu + i] = inPoly([P], (U[i] + U[i + 1]) / 2, (V[j] + V[j + 1]) / 2) ? 1 : 0;
  const R = []; let cov = 0; for (let t = 0; t < 4 && cov < A * .94; t++) { let best = null, bg = 0;
    for (let j0 = 0; j0 < nv; j0++) for (let i0 = 0; i0 < nu; i0++) { let lim = nu; for (let j1 = j0; j1 < nv && lim > i0; j1++) { let i = i0; while (i < lim && inn[j1 * nu + i]) i++; lim = i; if (lim <= i0) break; let gain = 0; for (let j = j0; j <= j1; j++) for (let k = i0; k < lim; k++) if (!used[j * nu + k]) gain += (U[k + 1] - U[k]) * (V[j + 1] - V[j]); const w = Math.min(U[lim] - U[i0], V[j1 + 1] - V[j0]), sc = gain * 1000 + (U[lim] - U[i0]) * (V[j1 + 1] - V[j0]); if (w > 2.2 && gain > 5 && sc > bg) { bg = sc; best = [i0, j0, lim, j1 + 1, gain]; } } }
    if (!best) break; const [i0, j0, i1, j1, gain] = best; cov += gain; const du = U[i1] - U[i0], dv = V[j1] - V[j0], along = du >= dv, free = lo => { let a = 0, b = 0; if (along) for (let j = j0; j < j1; j++) { const i = lo ? i0 - 1 : i1, l = V[j + 1] - V[j]; a += l; if (i < 0 || i >= nu || !inn[j * nu + i]) b += l; } else for (let i = i0; i < i1; i++) { const j = lo ? j0 - 1 : j1, l = U[i + 1] - U[i]; a += l; if (j < 0 || j >= nv || !inn[j * nu + i]) b += l; } return b > a * .5; };
    R.push([U[i0], V[j0], U[i1], V[j1], free(true), free(false), along]); for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) used[j * nu + i] = 1; }
  return cov > A * .85 && cov < A * 1.15 ? R : null;
}
/** One building into base geometry `b` and, when `d` is given, near-only detail. Walls: u = window bays, v = floors. */
/** Where a long trading front falls into separate houses: between its shops, 6.5 to 17 m each. -> [from, to, kind] metres along the edge */
export function rows(e, id) {
  const U = (e.units || []).filter(u => u.name).sort((a, b) => a.c - b.c), cut = [0]; for (let i = 1; i < U.length; i++) { const m = (U[i - 1].c + U[i].c) / 2; if (m - cut[cut.length - 1] > 6.5 && e.l - m > 6.5) cut.push(m); } cut.push(e.l);
  const out = []; for (let i = 0; i + 1 < cut.length; i++) { const a = cut[i], g = cut[i + 1] - a, n = Math.max(1, Math.round(g / 12.5)), k = n > 1 ? .12 * (hash1(id + i * 5) - .5) : 0; for (let j = 0; j < n; j++) { const p = a + g * (j ? j / n + k / n : 0), r = a + g * (j + 1 < n ? (j + 1) / n + k / n : 1); out.push([p, r, U.find(u => u.c >= p && u.c < r && /cinema|theatre/.test(u.t)) ? 'show' : '']); } } return out;
}
export function building(q, b, d, o) {
  const { dist, T, lamps } = o, use = q.use, rg = use && region();
  const id = q.fac?.id ?? q.id, r1 = hash1(id), r2 = hash1(id + 77), r3 = hash1(id + 991), st = styleOf(q, dist); let ring = q.shape?.outline || q.rings[0];
  if (ringArea(ring) < 0) { const o = []; for (let i = ring.length - 2; i >= 0; i -= 2) o.push(ring[i], ring[i + 1]); ring = o; }
  const A = ringArea(ring), n = ring.length / 2, y0 = q.mh || -.25, pick = a => a[r2 * a.length | 0], GL = st === S.GLASS && look() ? glass(q, r2) : null, seed = GL ? GL[0] : r1 * 255 | 0, qcol = calm(q.fac?.col || q.col);
  const lk = look(), masonry = st === S.BRICK || st === S.STONE, col = GL ? GL[1] : st === S.STADIUM ? calm(q.col) || pick(STAND) : use && st === S.SCHOOL ? q.col || (use.type === 'hospital' || use.type === 'station' ? pick(GREYS) : pick(lk.wall === 'brick' ? BRICKS.slice(0, 5) : PLASTER)) : use && st === S.GOTHIC ? calm(q.col) || pick(use.type === 'mosque' || lk.wall !== 'brick' ? LIME : r3 < .5 ? BRICKS : LIME) : lk && qcol ? Math.max(...qcol) > 60 ? qcol : [58, 56, 55] : lk && q.fac?.bare ? [112, 98, 84] : lk && st === S.BRICK && MAT[q.fac?.material || q.o?.material] === 'stone' ? pick(LIME) : lk && st === S.BRICK ? r3 < .2 ? pick(LIME) : pick(BRICKS) : lk && st === S.STONE ? pick(LIME) : lk && (st === S.HOUSE || st === S.MIDRISE || st === S.SHOP) ? pick(lk.wall === 'brick' ? st === S.HOUSE ? r1 < .3 ? BRICKS : SIDING : r1 < .5 ? BRICKS : GREYS : lk.wall === 'tile' ? GREYS : lk.wall === 'stucco' ? TINTS : PLASTER) : st === S.DECO ? pick(PASTEL) : st === S.CONDO || st === S.GLASS ? pick(TOWER) : st === S.OFFICE || st === S.GARAGE ? pick(OFFICE) : st === S.WAREHOUSE ? pick(WARE) : dist === D.HAVANA || dist === D.LITTLEHAITI || dist === D.ARTS ? pick(CUBAN) : dist === D.BEACHN || dist === D.EDGE ? pick(PASTEL) : pick(STUCCO), ac = r3 * ACCENT.length | 0;
  let h = Math.max(q.shape?.h || q.h, q.mh + 2.4); const span = h - q.mh, nf = Math.max(1, Math.round(span / FH[st])); if (st === S.HOUSE && nf === 1) h = q.mh + clamp(span, 2.7, 3.6); const fh = (h - q.mh) / nf, nfb = Math.min(255, nf);
  // a wall runs a -> b with its outside on the right-hand side of (dz,-dx)
  const wall = (G, ax, az, bx, bz, ya, yb, u0, u1, v0, v1, s, c, p2 = 0, a3 = ac) => { const l = Math.hypot(bx - ax, bz - az) || 1, nx = (bz - az) / l, nz = -(bx - ax) / l, i = G.v(ax, ya, az, nx, 0, nz, u0, v0, s, seed, p2, nfb, c[0], c[1], c[2], a3); G.v(bx, ya, bz, nx, 0, nz, u1, v0, s, seed, p2, nfb, c[0], c[1], c[2], a3); G.v(bx, yb, bz, nx, 0, nz, u1, v1, s, seed, p2, nfb, c[0], c[1], c[2], a3); G.v(ax, yb, az, nx, 0, nz, u0, v1, s, seed, p2, nfb, c[0], c[1], c[2], a3); G.t[0].push(i, i + 2, i + 1, i, i + 3, i + 2); };
  const cap = (G, rings, y, s, c, up = 1) => { const f = [], hs = []; for (const r of rings) { if (f.length) hs.push(f.length / 2); for (const v of r) f.push(v); } const t = earcut(f, hs.length ? hs : null), o = G.n; for (let i = 0; i < f.length; i += 2) G.v(f[i], y, f[i + 1], 0, up, 0, f[i], f[i + 1], s, seed, 0, nfb, c[0], c[1], c[2], ac); for (let i = 0; i < t.length; i += 3) { const a = t[i], e = t[i + 1], k = t[i + 2], ar = (f[2 * e] - f[2 * a]) * (f[2 * k + 1] - f[2 * a + 1]) - (f[2 * e + 1] - f[2 * a + 1]) * (f[2 * k] - f[2 * a]); if (ar > 0 === up > 0) G.t[0].push(o + a, o + k, o + e); else G.t[0].push(o + a, o + e, o + k); } };
  const bx = (G, cx, cz, hx, hz, c, s, ya, yb, sty, colr, under = false) => { const k = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([a, e]) => [cx + a * c - e * s, cz + a * s + e * c]); for (let i = 0; i < 4; i++) { const a = k[i], e = k[(i + 1) % 4]; wall(G, a[0], a[1], e[0], e[1], ya, yb, 0, Math.hypot(e[0] - a[0], e[1] - a[1]), 0, yb - ya, sty, colr); } cap(G, [k.flat()], yb, sty, colr); if (under) cap(G, [k.flat()], ya, sty, colr, -1); };
  // edges, and which of them face a street
  const E = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = ring[2 * i], az = ring[2 * i + 1], cx = ring[2 * j], cz = ring[2 * j + 1], l = Math.hypot(cx - ax, cz - az); if (l < .02) continue;
    const nx = (cz - az) / l, nz = -(cx - ax) / l, mx = (ax + cx) / 2, mz = (az + cz) / 2; let face = 0, main = false, gap = 40;
    if (T && l > 3.5 && q.mh < 1) for (const r of T.solved.near(mx, mz)) { if (r.lev) continue; const p = r.pts, lim = r.w / 2 + (r.kind === 'service' ? 5 : 15); for (let k = 0; k + 3 < p.length; k += 2) { const e = segDist(mx + nx * 2, mz + nz * 2, p[k], p[k + 1], p[k + 2], p[k + 3]); if (e < lim && segDist(mx, mz, p[k], p[k + 1], p[k + 2], p[k + 3]) > e + 1.2) { gap = Math.min(gap, e + 2 - r.w / 2); face = Math.max(face, r.kind === 'service' ? 1 : 2); if (/^(prim|seco|tert)/.test(r.kind)) main = true; break; } } if (face === 2 && (main || !masonry) && !use) break; }
    E.push({ gap, main, shop: masonry && face === 2 && l > 4 && (use ? !use.type || use.above ? false : main && r1 < .2 && use.type === 'flats' : q.kind === 'commercial' ? r1 < .85 : main && r1 < (st === S.STONE ? .7 : .45)), ax, az, cx, cz, l, nx, nz, mx, mz, face });
  }
  let best = null; for (const e of E) if (!best || e.face * 1000 + e.l > best.face * 1000 + best.l) best = e; if (!best) return; if (use && T) { plan(q, E); for (const e of E) if (e.units && (masonry || st === S.SHOP)) e.shop = e.units.reduce((a, x) => a + x.w, 0) > e.l * .5; }
  const mans = st === S.STONE && h > 9 && A > 60, pitch = use && (st === S.GOTHIC && use.type !== 'mosque' && A < 2600 || use.type === 'garage' && r1 < .6 || /flats|row/.test(use.type) && lk.uk && h < 15), tiled = pitch || lk && lk.wall === 'plaster' && st === S.MIDRISE && A < 700, flatTop = st !== S.HOUSE && !tiled, par = !flatTop || mans || st === S.PLAIN ? 0 : h > 40 ? 1.4 : st === S.DECO ? .9 : .7, mural = st === S.WAREHOUSE && (dist === D.ARTS ? r3 < .8 : r3 < .12) || dist === D.ARTS && st === S.SHOP && r3 < .5;
  const bays = l => l < BAY[st] * .7 ? 0 : Math.max(1, Math.round(l / BAY[st]));
  const real = q.shape && hooks.draw; // measured walls and roof replace ours; the dressing below stays
  if (!real) for (const e of E) { const mu = mural && e.l > 7 && (e.face === 2 || r1 < .6); wall(b, e.ax, e.az, e.cx, e.cz, y0, h + par, 0, mu ? e.l : bays(e.l), (y0 - q.mh) / fh, nf + par / fh, mu ? S.MURAL : st, col, e.shop ? 2 : use ? 0 : e.face ? 1 : 0); }
  if (!real) for (let k = 1; k < q.rings.length; k++) { const r = q.rings[k]; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, l = Math.hypot(r[j] - r[i], r[j + 1] - r[i + 1]); if (l > .05) wall(b, r[i], r[i + 1], r[j], r[j + 1], y0, h + par, 0, bays(l), 0, nf + par / fh, st, col); } }
  if (q.mh > .5) cap(b, [ring, ...q.rings.slice(1)], q.mh, S.PLAIN, col, -1);
  // oriented box round the footprint, u = long axis
  const roofC = q.roof ? [q.roof >> 16 & 255, q.roof >> 8 & 255, q.roof & 255] : lk && lk.wall !== 'plaster' && lk.wall !== 'stucco' ? pick(SLATE) : pick(ROOFT); let lg = E[0]; for (const e of E) if (e.l > lg.l) lg = e; let c = (lg.cx - lg.ax) / lg.l, s = (lg.cz - lg.az) / lg.l, a0 = 1e9, a1 = -1e9, e0 = 1e9, e1 = -1e9;
  for (let i = 0; i < ring.length; i += 2) { const u = ring[i] * c + ring[i + 1] * s, v = -ring[i] * s + ring[i + 1] * c; a0 = Math.min(a0, u); a1 = Math.max(a1, u); e0 = Math.min(e0, v); e1 = Math.max(e1, v); }
  const swap = rg?.street && pitch && st !== S.GOTHIC && use.type !== 'garage' ? Math.abs(best.nx * c + best.nz * s) > .7 : a1 - a0 < e1 - e0;
  if (swap) { [c, s] = [-s, c]; [a0, a1, e0, e1] = [e0, e1, -a1, -a0]; }
  const L = a1 - a0, W = e1 - e0, W2 = (u, v) => [u * c - v * s, u * s + v * c], cu = (a0 + a1) / 2, cv = (e0 + e1) / 2, inside = (x, z) => inPoly([ring], x, z);
  if (real) hooks.draw(q, b, d, { st, col, seed, nf, fh, h, E, best, wall, cap, bx, bays, S, inside, W2, a0, a1, e0, e1, cu, cv, c, s, L, W, A, r1, r2, r3, look: lk, region: rg, roofC: q.roof ? roofC : null, T, ...(st === S.STADIUM ? { inner: S.SEATS, slope: S.SEATS } : null) });
  else if (!flatTop && A > 28 && q.rings.length === 1) {
    const parts = A / (L * W) > .86 ? null : wings(ring, c, s, A);
    const tile = r3 < (lk ? lk.wall === 'brick' ? 0 : lk.wall === 'tile' ? .5 : .95 : .74) ? S.TILE : S.SHINGLE, o = use?.type === 'temple' || use?.type === 'shrine' ? 1.5 : .55;
    const face = (p, y, nx, ny, nz, sty = tile, cc = roofC) => { const i = b.n; p.forEach((v, k) => b.v(v[0], y[k], v[1], nx, ny, nz, v[0] * c + v[1] * s, -v[0] * s + v[1] * c, sty, seed, 0, nfb, cc[0], cc[1], cc[2], ac)); for (let k = 2; k < p.length; k++) { const X = (a, e) => p[e][0] - p[a][0], Y = (a, e) => y[e] - y[a], Z = (a, e) => p[e][1] - p[a][1], cy = Z(0, k - 1) * X(0, k) - X(0, k - 1) * Z(0, k), cx = Y(0, k - 1) * Z(0, k) - Z(0, k - 1) * Y(0, k), cz = X(0, k - 1) * Y(0, k) - Y(0, k - 1) * X(0, k); if (cx * nx + cy * ny + cz * nz > 0) b.t[0].push(i, i + k - 1, i + k); else b.t[0].push(i, i + k, i + k - 1); } };
    if (A / (L * W) > .86) {
      const rise = W * (!use ? .21 : st === S.GOTHIC ? .5 : use.type === 'temple' || use.type === 'shrine' ? .38 : rg.rise), A0 = a0 - o, A1 = a1 + o, B0 = e0 - o, B1 = e1 + o, hw = (B1 - B0) / 2, hip = st === S.GOTHIC ? false : r1 < (rg ? rg.hip : .72), ins = hip ? Math.min(hw, (A1 - A0) / 2 - .05) : 0, yb = h - .08, yt = h + rise, k = 1 / Math.hypot(hw, rise), ny = hw * k, nn = rise * k, R0 = W2(A0 + ins, cv), R1 = W2(A1 - ins, cv), n1 = W2(0, -nn), n2 = W2(0, nn), n3 = W2(-nn, 0), n4 = W2(nn, 0);
      face([W2(A0, B0), W2(A1, B0), R1, R0], [yb, yb, yt, yt], n1[0], ny, n1[1]); face([W2(A1, B1), W2(A0, B1), R0, R1], [yb, yb, yt, yt], n2[0], ny, n2[1]);
      if (hip) { face([W2(A0, B1), W2(A0, B0), R0], [yb, yb, yt], n3[0], ny, n3[1]); face([W2(A1, B0), W2(A1, B1), R1], [yb, yb, yt], n4[0], ny, n4[1]); }
      else for (const [u, sg] of [[a0, -1], [a1, 1]]) { const m = W2(sg, 0); face([W2(u, e0), W2(u, e1), W2(u, cv)], [h - .05, h - .05, yt - .15], m[0], 0, m[1], S.PLAIN, col); }
      cap(b, [[...W2(A0, B0), ...W2(A1, B0), ...W2(A1, B1), ...W2(A0, B1)]], yb - .02, S.PLAIN, [235, 230, 222], -1);
    } else if (parts) { // L, T and U plans: a gable over each wing, the ridges run into each other
      for (const [u0, v0, u1, v1, F0, F1, along] of parts) { // F: open gable at the low and high end of the ridge
        const P = along ? W2 : (x, y) => W2(y, x), [r0, r1b, w0, w1] = along ? [u0, u1, v0, v1] : [v0, v1, u0, u1], wd = w1 - w0, hw = wd / 2 + o, rise = Math.min(wd, 11) * (use && rg ? rg.rise : .21), yb = h - .08, yt = h + rise, k = 1 / Math.hypot(hw, rise), ny = hw * k, nn = rise * k, m = (w0 + w1) / 2, R0 = P(r0 - (F0 ? o : 0), m), R1 = P(r1b + (F1 ? o : 0), m), A0 = r0 - (F0 ? o : 0), A1 = r1b + (F1 ? o : 0), O = P(0, 0), q1 = P(0, -nn), q2 = P(0, nn);
        face([P(A0, w0 - o), P(A1, w0 - o), R1, R0], [yb, yb, yt, yt], q1[0] - O[0], ny, q1[1] - O[1]); face([P(A1, w1 + o), P(A0, w1 + o), R0, R1], [yb, yb, yt, yt], q2[0] - O[0], ny, q2[1] - O[1]);
        for (const [f, x, sg] of [[F0, r0, -1], [F1, r1b, 1]]) if (f) { const n = P(sg, 0); face([P(x, w0), P(x, w1), P(x, m)], [h - .05, h - .05, yt - .12], n[0] - O[0], 0, n[1] - O[1], S.PLAIN, col); }
      }
      cap(b, [ring], h, S.FLATROOF, roofC);
    } else { // any outline: eaves pushed out, a hipped skirt, a shallow top
      const wrap = [...ring.slice(-2), ...ring, ...ring.slice(0, 2)], out = offsetLine(wrap, -o).slice(2, -2); let ok = false;
      for (let k = .46; k > .1 && !ok; k *= .7) {
        const dd = Math.min(W * k, 4.2), inn = offsetLine(wrap, dd).slice(2, -2); if (ringArea(inn) < A * .04) continue; let bad = false; for (let i = 0; i < ring.length && !bad; i += 2) { const j = (i + 2) % ring.length; if ((ring[j] - ring[i]) * (inn[j] - inn[i]) + (ring[j + 1] - ring[i + 1]) * (inn[j + 1] - inn[i + 1]) < 0) bad = true; } if (bad) continue; ok = true; const yb = h - .08, yt = yb + dd * .42;
        for (let i = 0; i < ring.length; i += 2) { const j = (i + 2) % ring.length, l = Math.hypot(ring[j] - ring[i], ring[j + 1] - ring[i + 1]); if (l < .05) continue; const nx = (ring[j + 1] - ring[i + 1]) / l, nz = -(ring[j] - ring[i]) / l; face([[out[i], out[i + 1]], [out[j], out[j + 1]], [inn[j], inn[j + 1]], [inn[i], inn[i + 1]]], [yb, yb, yt, yt], nx * .39, .92, nz * .39); }
        cap(b, [inn], yt, tile, roofC); cap(b, [out], yb - .02, S.PLAIN, [235, 230, 222], -1);
      }
      if (!ok) cap(b, [ring], h, S.FLATROOF, [225, 222, 214]);
    }
  } else {
    let done = false; if (mans && q.rings.length === 1) { const wrap = [...ring.slice(-2), ...ring, ...ring.slice(0, 2)]; for (const dd of [1.5, .8]) { const inn = offsetLine(wrap, dd).slice(2, -2); if (done || ringArea(inn) < A * .3) continue; let bad = false; for (let i = 0; i < ring.length; i += 2) { const j = (i + 2) % ring.length; if ((ring[j] - ring[i]) * (inn[j] - inn[i]) + (ring[j + 1] - ring[i + 1]) * (inn[j + 1] - inn[i + 1]) < 0) bad = true; } if (bad) continue; done = true; const zc = [126, 134, 142];
      for (let i = 0; i < ring.length; i += 2) { const j = (i + 2) % ring.length, l = Math.hypot(ring[j] - ring[i], ring[j + 1] - ring[i + 1]); if (l < .05) continue; const nx = (ring[j + 1] - ring[i + 1]) / l, nz = -(ring[j] - ring[i]) / l, k = b.n; for (const [x, y, z] of [[ring[i], h, ring[i + 1]], [ring[j], h, ring[j + 1]], [inn[j], h + 2.7, inn[j + 1]], [inn[i], h + 2.7, inn[i + 1]]]) b.v(x, y, z, nx * .86, .5, nz * .86, x, z, S.PLAIN, seed, 0, nfb, ...zc, ac); b.t[0].push(k, k + 2, k + 1, k, k + 3, k + 2); } cap(b, [inn], h + 2.7, S.FLATROOF, zc); } }
    if (!done) cap(b, [ring, ...q.rings.slice(1)], h, st === S.PLAIN ? S.PLAIN : S.FLATROOF, q.roof ? roofC : st === S.PLAIN ? col : r3 < .6 ? [214, 212, 206] : r3 < .8 ? [150, 146, 140] : [186, 176, 160]);
    if (par) for (const e of E) wall(b, e.cx, e.cz, e.ax, e.az, h - .05, h + par, 0, 0, nf, nf, S.PLAIN, col);
  }
  // a long low block with several businesses was built, or rebuilt, house by house: every stretch gets its own brick, window rhythm and roof line
  if (lk && use && masonry && !lk.eu && nf > 1 && nf < 6 && q.mh < 1 && /^(flats|shop|apartments|cinema|theatre|restaurant|bar|cafe|office|)$/.test(use.type)) for (const [i, e] of E.entries()) if (e.face === 2 && e.l > 26 && e.units && e.units.filter(u => u.name).length > 1) {
    const at = E.length * 2 === ring.length && ring === q.rings[0] ? q.shape?.tops?.[i] : 0, top = real && at > 5 ? at : h + (real ? 0 : par), y1 = Math.min(3.85, fh + .6), ux = (e.cx - e.ax) / e.l, uz = (e.cz - e.az) / e.l; if (top < y1 + 2.5) continue;
    for (const [p, r, kind] of rows(e, id)) { const hh = hash1(id + p * 17 | 0), h2 = hash1(id + p * 29 + 7 | 0), cc = kind ? LIME[hh * LIME.length | 0] : hh < .34 ? col : hh < .5 ? LIME[h2 * LIME.length | 0] : BRICKS[h2 * BRICKS.length | 0], up = kind ? 1.7 : h2 * 1.1 + .1, g = r - p, nb = Math.max(1, Math.round(g / BAY[S.BRICK] * (.82 + .3 * h2))), sd = hh * 255 | 0, yt = top + up, m = b.n, off = .13;
      for (const [t, y, u] of [[p, y1, 0], [r, y1, nb], [r, yt, nb], [p, yt, 0]]) b.v(e.ax + ux * t + e.nx * off, y, e.az + uz * t + e.nz * off, e.nx, 0, e.nz, u, (y - q.mh) / fh, S.BRICK, sd, 0, nfb, cc[0], cc[1], cc[2], ac); b.t[0].push(m, m + 2, m + 1, m, m + 3, m + 2);
      const mx = e.ax + ux * (p + r) / 2, mz = e.az + uz * (p + r) / 2; bx(b, mx - e.nx * .06, mz - e.nz * .06, g / 2, .18, ux, uz, top - .1, yt, S.PLAIN, cc); if (d) bx(d, mx + e.nx * .2, mz + e.nz * .2, g / 2 - .05, .2, ux, uz, yt - (h2 < .5 ? .5 : .85), yt - .18, S.PLAIN, h2 < .6 ? [200, 190, 170] : [84, 62, 52]); }
  }
  // lift cores, crowns, masts: seen from far away, so part of the base mesh
  if (!real && flatTop && h > 15 && A > 160 && !q.fac?.bare) { const m = W2(cu, cv); if (inside(m[0], m[1])) {
    const hh = h > 60 ? 6 + r1 * 5 : 3.6; bx(b, m[0], m[1], Math.min(L * .2, 9), Math.min(W * .22, 6), c, s, h, h + hh, h > 60 && r2 < .5 ? S.METAL : S.PLAIN, h > 60 ? [205, 208, 210] : col);
    if (h > 90) { const t = h + hh + 9 + r3 * 14; bx(b, m[0], m[1], .35, .35, c, s, h + hh, t, S.METAL, [190, 190, 195]); bx(b, m[0], m[1], .5, .5, c, s, t, t + .9, S.BEACON, [255, 30, 20]); }
    if (h > 60 && r3 < .6) { const nc = NEON[r1 * 7 | 0]; for (const e of E) if (e.l > 3) wall(b, e.ax + e.nx * .12, e.az + e.nz * .12, e.cx + e.nx * .12, e.cz + e.nz * .12, h + par - .75, h + par - .1, 0, 1, 0, 1, S.NEON, nc, 0, 90); }
  } }
  const kit = use && T ? { T, b, d, E, best, W2, a0, a1, e0, e1, cu, cv, L, W, h, fh, col, A, r1, r2, r3, seed, c, s, par, inside, bx, wall, cap, st, o, cx: q.cx, cz: q.cz, pitched: !flatTop } : null; if (kit && !real) crown(q, kit);
  if (!d) return;
  // ---- near detail
  const X = (e, t, k = 0) => e.ax + (e.cx - e.ax) * t + e.nx * k, Z = (e, t, k = 0) => e.az + (e.cz - e.az) * t + e.nz * k;
  const ledge = (e, y, out, th, ins, colr, t0 = 0, t1 = 1) => { t0 += ins / e.l; t1 -= ins / e.l; if ((t1 - t0) * e.l < .4) return false; const p = [X(e, t0), Z(e, t0), X(e, t1), Z(e, t1), X(e, t1, out), Z(e, t1, out), X(e, t0, out), Z(e, t0, out)]; wall(d, p[6], p[7], p[4], p[5], y, y + th, 0, e.l, 0, th, S.PLAIN, colr); cap(d, [p], y + th, S.PLAIN, colr); cap(d, [p], y, S.PLAIN, colr, -1); wall(d, p[0], p[1], p[6], p[7], y, y + th, 0, 1, 0, 1, S.PLAIN, colr); wall(d, p[4], p[5], p[2], p[3], y, y + th, 0, 1, 0, 1, S.PLAIN, colr); return p; };
  const neon = (ax, az, cx, cz, ya, yb, nx, nz, colr, o = .06) => wall(d, ax + nx * o, az + nz * o, cx + nx * o, cz + nz * o, ya, yb, 0, 1, 0, 1, S.NEON, colr, 0, 200);
  const spill = (x, y, z, k, r, p) => lamps.push(x, y, z, k[0] / 255 * p, k[1] / 255 * p, k[2] / 255 * p, r, 1);
  const signH = (e, t, y, w, hh, slot, colr, o) => { const k = w / 2 / e.l; wall(d, X(e, t - k, o), Z(e, t - k, o), X(e, t + k, o), Z(e, t + k, o), y, y + hh, 0, 1, 0, 1, S.SIGN, colr, slot, 0); };
  const signV = (e, x, z, ya, yb, slot, colr) => { const w = 1.05, x1 = x + e.nx * w, z1 = z + e.nz * w; wall(d, x, z, x1, z1, ya, yb, 0, 1, 0, 1, S.SIGN, colr, slot + 64, 1); wall(d, x1, z1, x, z, ya, yb, 0, 1, 0, 1, S.SIGN, colr, slot + 64, 1); };
  const awning = (e, t0, t1, y, o, colr) => { const l = e.l * (t1 - t0), v = (t, k, yy, nx, ny, nz, u, w) => d.v(X(e, t, k), yy, Z(e, t, k), nx, ny, nz, u, w, S.AWNING, seed, 0, nfb, colr[0], colr[1], colr[2], ac), nx = e.nx * .45, nz = e.nz * .45; let i = v(t0, .02, y + .75, nx, .89, nz, 0, 1); v(t1, .02, y + .75, nx, .89, nz, l, 1); v(t1, o, y, nx, .89, nz, l, 0); v(t0, o, y, nx, .89, nz, 0, 0); d.t[0].push(i, i + 1, i + 2, i, i + 2, i + 3, i, i + 2, i + 1, i, i + 3, i + 2); i = v(t0, o, y - .28, e.nx, 0, e.nz, 0, 0); v(t1, o, y - .28, e.nx, 0, e.nz, l, 0); v(t1, o, y, e.nx, 0, e.nz, l, 0); v(t0, o, y, e.nx, 0, e.nz, 0, 0); d.t[0].push(i, i + 2, i + 1, i, i + 3, i + 2, i, i + 1, i + 2, i, i + 2, i + 3); };
  if (real) { /* ledges, bays and balconies would float off measured walls */ } else if (masonry) {
    const trim = st === S.STONE ? [236, 228, 208] : r2 < .5 ? [206, 196, 176] : [92, 58, 46];
    for (const e of E) { if (!e.face || e.l < 3) continue; ledge(e, h + par - .55, .38, .32, 0, trim); if (e.shop) ledge(e, q.mh + fh - .3, .22, .24, 0, trim);
      if (st === S.STONE && e.face === 2) for (const f of [e.units ? 2 : 1, nf - 1]) if (f > 0 && f < nf) { const y = q.mh + f * fh, p = ledge(e, y - .1, .7, .14, .3, trim); if (p) wall(d, p[6], p[7], p[4], p[5], y + .04, y + .95, 0, e.l / .9, 0, 1, S.RAILGLASS, [40, 42, 44]); }
      if (st === S.BRICK && e.face === 2 && !e.shop && !e.units && (!use || use.type === 'flats' || use.type === 'row' && !lk.uk) && nf > 1 && nf < 6 && e.l > 5 && r1 > .25 && q.mh < 1) { // bay windows and a stoop
        const n = Math.max(1, Math.round(e.l / 9)); for (let k = 0; k < n; k++) { const t = (k + (r2 < .5 ? .30 : .70)) / n, o = .95, w = Math.min(1.55, e.l / n * .24) / e.l, P = [[X(e, t - w), Z(e, t - w)], [X(e, t - w * .55, o), Z(e, t - w * .55, o)], [X(e, t + w * .55, o), Z(e, t + w * .55, o)], [X(e, t + w), Z(e, t + w)]], top = h + par * .4; for (let i = 0; i < 3; i++) wall(d, P[i][0], P[i][1], P[i + 1][0], P[i + 1][1], y0, top, 0, 1, (y0 - q.mh) / fh, nf - .02, st, col); cap(d, [P.flat()], top, S.PLAIN, trim);
          const s = (k + (r2 < .5 ? .72 : .28)) / n, ux = (e.cx - e.ax) / e.l, uz = (e.cz - e.az) / e.l; for (let i = 0; i < 4; i++) bx(d, X(e, s, .3 + i * .16), Z(e, s, .3 + i * .16), .85, .3 + i * .16, ux, uz, 0, .8 - i * .2, S.PLAIN, [176, 170, 158]); bx(d, X(e, s, .02), Z(e, s, .02), .55, .07, ux, uz, .8, 3.0, S.PLAIN, ACCENT[ac].map(v => v * .55)); } } }
  } else if (st === S.CONDO) {
    const white = r2 < .7 ? WHITE : col, big = E.filter(e => e.l > 7).sort((a, e) => e.l - a.l).slice(0, 6), spans = r3 < .45 ? () => [[0, 1]] : r3 < .75 ? () => [[.04, .46], [.54, .96]] : f => f % 2 ? [[0, .62]] : [[.38, 1]];
    for (const e of big) for (let f = 1; f < nf; f++) for (const [t0, t1] of spans(f)) { const y = q.mh + f * fh, p = ledge(e, y - .1, 1.55, .2, .35, white, t0, t1); if (p) wall(d, p[6], p[7], p[4], p[5], y + .1, y + 1.12, 0, e.l * (t1 - t0) / 1.5, 0, 1, S.RAILGLASS, white); }
  } else if (st === S.DECO) {
    const trim = r1 < .5 ? [250, 247, 240] : ACCENT[ac], nc = NEON[r2 * 7 | 0], nc2 = NEON[(r2 * 7 + 2 | 0) % 7], hotel = h > 8;
    for (const e of E) { if (!e.face || e.l < 5) continue; for (let f = 1; f <= nf; f++) ledge(e, q.mh + f * fh - .42, .55, .14, .25, trim); ledge(e, h + par, .14, .16, 0, trim); if (e.face < 2) continue; neon(e.ax, e.az, e.cx, e.cz, h + par - .32, h + par - .22, e.nx, e.nz, nc); if (r3 < .6) neon(X(e, 0), Z(e, 0), X(e, 1), Z(e, 1), q.mh + fh - .39, q.mh + fh - .31, e.nx, e.nz, nc2, .57); for (let k = 5; k < e.l; k += 9) spill(X(e, k / e.l, 2.2), 3, Z(e, k / e.l, 2.2), nc, 9, .55); }
    if (best.face && best.l > 8) {
      const e = best, ux = (e.cx - e.ax) / e.l, uz = (e.cz - e.az) / e.l, top = h + par + (hotel ? 2.8 : 1.6), fw = clamp(e.l * .09, .8, 1.8), mx = e.mx + e.nx * .45, mz = e.mz + e.nz * .45; bx(d, mx, mz, fw, .55, ux, uz, hotel ? fh * .95 : h - .6, top, S.PLAIN, trim);
      for (const o of [-1, 1]) { bx(d, mx + ux * o * fw * 1.55 - e.nx * .2, mz + uz * o * fw * 1.55 - e.nz * .2, fw * .6, .4, ux, uz, h, top - 1.1, S.PLAIN, col); for (let k = 0; k < 2; k++) { const px = mx + ux * o * (fw - .12 - k * .28), pz = mz + uz * o * (fw - .12 - k * .28); neon(px - ux * .04, pz - uz * .04, px + ux * .04, pz + uz * .04, hotel ? fh * 1.1 : h, top - .2, e.nx, e.nz, k ? nc2 : nc, .6); } }
      if (hotel) signV(e, mx + ux * (fw + .5) + e.nx * .3, mz + uz * (fw + .5) + e.nz * .3, fh * 1.3, Math.min(h * .85, fh * 1.3 + 7), id % SIGN_N, nc); signH(e, .5, fh * .98, Math.min(5.5, e.l * .4), 1.0, (id >> 3) % SIGN_N, nc2, 1.1);
    }
  } else if (st === S.GLASS && r2 < .5) for (const e of E) if (e.l > 10) for (let k = 1; k * 8 < e.l; k++) bx(d, X(e, k * 8 / e.l, .15), Z(e, k * 8 / e.l, .15), .16, .25, (e.cx - e.ax) / e.l, (e.cz - e.az) / e.l, q.mh, h + par, S.METAL, [225, 228, 230]);
  if (kit) { Object.assign(kit, { X, Z, ledge, awning, spill }); dress(q, kit); } else if (E.some(e => e.shop) || st === S.SHOP || st === S.DECO && r3 > .3 || (st === S.MIDRISE || st === S.WAREHOUSE) && r3 < .35 || dist === D.DOWNTOWN && st !== S.GARAGE && h < 60) for (const e of E) {
    if (e.face !== 2 || e.l < 6 || masonry && !e.shop) continue; const nb = Math.max(1, Math.round(e.l / 6.5)), y = Math.min(fh, 4.4) * .73;
    for (let k = 0; k < nb; k++) { const hh = hash1(id + k * 131), t0 = (k + .08) / nb, t1 = (k + .92) / nb, m = (t0 + t1) / 2, sc = NEON[(hh * 53 | 0) % 7]; if (hh < .62) awning(e, t0, t1, y, 1.5, ACCENT[(hh * 97 | 0) % 8]); if (hh < .85 && st !== S.DECO) signH(e, m, y + .82, Math.min(e.l * (t1 - t0) * .8, 4.6), .8, (id + k * 7) % SIGN_N, sc, .14); spill(X(e, m, 2), 2.4, Z(e, m, 2), hh < .5 ? [255, 205, 140] : sc, 7.5, .55); }
  }
  if (!kit && st === S.HOUSE && best.l > 5) { const e = best, ux = (e.cx - e.ax) / e.l, uz = (e.cz - e.az) / e.l, t = .3 + r1 * .4, x = X(e, t), z = Z(e, t); if (r2 < .55) { bx(d, x + e.nx * 1.2, z + e.nz * 1.2, 1.7, 1.2, ux, uz, 2.45, 2.62, S.PLAIN, [240, 236, 228], true); for (const o of [-1.5, 1.5]) bx(d, x + e.nx * 2.2 + ux * o, z + e.nz * 2.2 + uz * o, .1, .1, ux, uz, 0, 2.45, S.PLAIN, WHITE); } bx(d, x + e.nx * .02, z + e.nz * .02, .5, .06, ux, uz, 0, 2.15, S.PLAIN, ACCENT[ac]); }
  if (!real && flatTop && A > 120 && st !== S.PLAIN) for (let i = 0, k = Math.min(9, 1 + A / 260 | 0); i < k; i++) { const u = a0 + L * (.12 + .76 * hash1(id + i * 17)), v = e0 + W * (.12 + .76 * hash1(id + i * 29)), m = W2(u, v); if (!inside(m[0], m[1]) || Math.abs(u - cu) < L * .24 && Math.abs(v - cv) < W * .27 && h > 15) continue; const z = .7 + hash1(id + i) * 1.1; bx(d, m[0], m[1], z, z * .7, c, s, h, h + .8 + z * .4, S.METAL, [196, 198, 198]); }
}

/** Distant low building: a box with the footprint's area along its longest side, and a flat roof. 20 vertices. */
export function lite(q, b, dist) {
  const p = q.rings[0], st = styleOf(q, dist), r2 = hash1(q.id + 77), lk = look(), pal = st === S.BRICK ? BRICKS : st === S.STONE ? LIME : lk && lk.wall === 'brick' ? SIDING : lk && lk.wall === 'tile' ? GREYS : lk && lk.wall === 'stucco' ? TINTS : PLASTER, GL = st === S.GLASS && lk ? glass(q, hash1((q.fac?.id ?? q.id) + 77)) : null, qc = calm(q.fac?.col || q.col), col = GL ? GL[1] : qc ? Math.max(...qc) > 60 ? qc : [58, 56, 55] : pal[r2 * pal.length | 0]; let bl = 0, c = 1, s = 0; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length, x = p[j] - p[i], z = p[j + 1] - p[i + 1], l = Math.hypot(x, z); if (l > bl) { bl = l; c = x / l; s = z / l; } }
  let a0 = 1e9, a1 = -1e9, e0 = 1e9, e1 = -1e9; for (let i = 0; i < p.length; i += 2) { const u = p[i] * c + p[i + 1] * s, v = -p[i] * s + p[i + 1] * c; a0 = Math.min(a0, u); a1 = Math.max(a1, u); e0 = Math.min(e0, v); e1 = Math.max(e1, v); }
  const k = Math.sqrt(Math.min(1, q.A / ((a1 - a0) * (e1 - e0) || 1))), cu = (a0 + a1) / 2, cv = (e0 + e1) / 2, hx = (a1 - a0) / 2 * k, hz = (e1 - e0) / 2 * k, P = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([u, v]) => [(cu + u) * c - (cv + v) * s, (cu + u) * s + (cv + v) * c]), nf = Math.max(1, Math.round((q.h - q.mh) / (FH[st] || 3.3))), seed = GL ? GL[0] : hash1(q.fac?.id ?? q.id) * 255 | 0, sg = Math.min(255, nf);
  for (let i = 0; i < 4; i++) { const A = P[i], B = P[(i + 1) % 4], x = B[0] - A[0], z = B[1] - A[1], l = Math.hypot(x, z) || 1, u = Math.max(1, Math.round(l / (BAY[st] || 3))), n = b.n; for (const [v, y, uu, w] of [[A, q.mh, 0, 0], [B, q.mh, u, 0], [B, q.h, u, nf], [A, q.h, 0, nf]]) b.v(v[0], y, v[1], z / l, 0, -x / l, uu, w, st, seed, 0, sg, col[0], col[1], col[2], 0); b.t[0].push(n, n + 2, n + 1, n, n + 3, n + 2); }
  const n = b.n, g = GL && Math.max(...GL[1]) < 60 ? 70 : st === S.HOUSE ? 95 : 150 + r2 * 60; for (const v of P) b.v(v[0], q.h, v[1], 0, 1, 0, v[0], v[1], S.FLATROOF, seed, 0, sg, g, g * .97, g * .92, 0); b.t[0].push(n, n + 2, n + 1, n, n + 3, n + 2);
}
