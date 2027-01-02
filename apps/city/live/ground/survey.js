// Colours of one map cell: puts photo and map on the same pixel grid (z16 photo pixels, 128 x 128 to a cell) and asks colour.js.
import { tileBox, inPoly, drain } from '../../world/worlddata.js';
import { fromLocal, lonLatToWorld } from '../../../../core/geo.js';
import { LIN, srgb8, leaf, ROOF, ROAD, WATER, calibrate, calibrateG, correct, groundTintG, roofColour, crowns } from './colour.js';
export const N = 128, M = 28;
const Z = 65536 * 256, zPix = z => lonLatToWorld(0, fromLocal(0, -z)[1])[1] * Z, xPix = x => lonLatToWorld(fromLocal(x, 0)[0], 0)[0] * Z;
/** Local metres <-> pixels of a window that starts at global z16 pixel (gx, gy). Linear within a z16 tile's worth of ground. */
export function frame(gx, gy) { const a = tileBox(16, gx / 256, gy / 256), kx = 256 / (a[2] - a[0]), kz = 256 / (a[3] - a[1]); return { x: v => (v - a[0]) * kx, y: v => (v - a[1]) * kz, lx: p => a[0] + p / kx, lz: p => a[1] + p / kz }; }
/** Fills polygon rings (local metres) into a class raster */
export function fillPoly(mask, W, H, rings, f, v) {
  const R = rings.map(r => { const o = new Float64Array(r.length); for (let i = 0; i < r.length; i += 2) { o[i] = f.x(r[i]); o[i + 1] = f.y(r[i + 1]); } return o; }); let lo = 1e9, hi = -1e9; for (let i = 1; i < R[0].length; i += 2) { lo = Math.min(lo, R[0][i]); hi = Math.max(hi, R[0][i]); }
  for (let j = Math.max(0, Math.ceil(lo - .5)); j < H && j + .5 <= hi; j++) { const y = j + .5, xs = []; for (const r of R) for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) if ((r[i + 1] > y) !== (r[k + 1] > y)) xs.push(r[i] + (y - r[i + 1]) * (r[k] - r[i]) / (r[k + 1] - r[i + 1])); xs.sort((a, b) => a - b); for (let i = 0; i + 1 < xs.length; i += 2) for (let k = Math.max(0, Math.ceil(xs[i] - .5)), e = Math.min(W, Math.ceil(xs[i + 1] - .5)); k < e; k++) mask[j * W + k] = v; }
}
export function fillLine(mask, W, H, p, w, f, v) { for (let i = 0; i + 3 < p.length; i += 2) { const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3], l = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / l * w, uz = (bz - az) / l * w; fillPoly(mask, W, H, [[ax - uz, az + ux, bx - uz, bz + ux, bx + uz, bz - ux, ax + uz, az - ux]], f, v); } }
/** Window of W x H photo pixels from global z16 pixel (gx, gy), with linear colours and map classes. px(tx, ty) -> { data } | null; tiles: parsed z14 tiles touching it */
export function windowOf(gx, gy, W, H, px, tiles) {
  const rgb = new Float32Array(W * H * 3), mask = new Uint8Array(W * H), lost = new Uint8Array(W * H); let got = 0, trust = 1;
  for (let ty = gy >> 8; ty <= gy + H - 1 >> 8; ty++) for (let tx = gx >> 8; tx <= gx + W - 1 >> 8; tx++) {
    const t = px(tx, ty), i0 = Math.max(0, tx * 256 - gx), i1 = Math.min(W, tx * 256 + 256 - gx), j0 = Math.max(0, ty * 256 - gy), j1 = Math.min(H, ty * 256 + 256 - gy); if (!t) { for (let j = j0; j < j1; j++) lost.fill(1, j * W + i0, j * W + i1); continue; }
    trust = Math.min(trust, t.trust); got += (i1 - i0) * (j1 - j0); for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) { const s = ((gy + j - ty * 256) * 256 + gx + i - tx * 256) * 4, d = (j * W + i) * 3; rgb[d] = LIN[t.data[s]]; rgb[d + 1] = LIN[t.data[s + 1]]; rgb[d + 2] = LIN[t.data[s + 2]]; }
  }
  const f = frame(gx, gy), box = [f.lx(0), f.lz(0), f.lx(W), f.lz(H)], hit = b => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1];
  if (got) { for (const t of tiles) for (const q of t.water) if (hit(q.box)) fillPoly(mask, W, H, q.rings, f, WATER); for (const t of tiles) for (const r of t.roads) if (!r.tunnel && hit(r.box)) fillLine(mask, W, H, r.pts, r.w / 2, f, ROAD); for (const t of tiles) for (const q of t.buildings) if (hit(q.box)) fillPoly(mask, W, H, q.rings, f, ROOF); }
  const lawn = new Uint8Array(W * H); if (got) for (const v of [1, 0]) for (const t of tiles) for (const q of t.landuse || []) if (hit(q.box) && +(LAWN.test(q.kind) && !q.mat) === v && !/wood|earth/.test(q.kind)) fillPoly(lawn, W, H, q.rings, f, v);
  for (let i = 0; i < mask.length; i++) if (lost[i]) mask[i] = WATER; return { W, H, rgb, mask, lawn, trust, share: got / (W * H) };
}
const LAWN = /^(park|grass|garden|golf|fairway|green|tee|cemetery|field)$/;
export const calibrateWindowG = w => calibrateG(w.rgb, w.mask, w.lawn), calibrateWindow = w => drain(calibrateWindowG(w));
/** -> { tint: { n, data }, roofs: { id: 0xrrggbb }, trees? } for cell (cx, cy), or null without a photo; K from calibrateWindow */
export const surveyCell = (...a) => drain(surveyCellG(...a));
export function* surveyCellG(cx, cy, px, tiles, K) {
  const w = windowOf(cx * N - M, cy * N - M, N + 2 * M, N + 2 * M, px, tiles); if (w.share < .3) return null; correct(w.rgb, K); if (w.trust < .8) soften(w.rgb); yield;
  const trees = w.trust > .8 ? yield* photoTrees(w, cx, cy, crownTest(px)) : null; yield; const tint = { n: N, data: yield* groundTintG({ ...w, m: M, n: N }, w.trust, K.under, K.lush) }, roofs = {}, hid = [], b = tileBox(17, cx, cy);
  for (const t of tiles) for (const q of t.buildings) if (q.cx >= b[0] && q.cx < b[2] && q.cz >= b[1] && q.cz < b[3] && w.trust > .8) { yield; const c = roof(q, px, K); if (c >= 0) roofs[q.id] = c; else hid.push(q.id); }
  const seen = Object.values(roofs); if (seen.length > 5) for (const id of hid) roofs[id] = seen[id % seen.length]; // under trees or in deep shade: like some other roof of the block
  yield; const o = { tint, roofs, cover: coverOf(tint.data) }; if (trees) o.trees = trees; return o;
}
/** Trees as seen from above: position and crown width from the photo, height from the crown as is usual for its width. */
function* photoTrees(w, cx, cy, crown) { const f = frame(cx * N - M, cy * N - M), m = f.lx(1) - f.lx(0), L = crowns(w, m), out = []; for (const [i, j, r] of L) { if (i < M || j < M || i >= N + M || j >= N + M) continue; yield; if (!crown(f.lx(i), f.lz(j))) continue; const e = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453, h = 2.6 + r * (2 + .7 * (e - Math.floor(e))); out.push(f.lx(i), f.lz(j), Math.min(h, 22), r, 0); } return Float32Array.from(out.slice(0, 1100)); }
/** 10 m pixels mix roofs, shade and trees: only a leaning towards green, sand or grey is taken from them. */
function soften(a) { for (let i = 0; i < a.length; i += 3) { const y = .2126 * a[i] + .7152 * a[i + 1] + .0722 * a[i + 2] + .004, k = .16 * (y / .16) ** .35 / y, m = .16 * (y / .16) ** .35 * .25; for (let c = 0; c < 3; c++) a[i + c] = a[i + c] * k * .75 + m; } }
function roof(q, px, K) {
  const b = q.box, x0 = xPix(b[0]), x1 = xPix(b[2]), y0 = zPix(b[1]), y1 = zPix(b[3]), st = Math.max(1, Math.round(Math.sqrt((x1 - x0) * (y1 - y0) / 500))), out = []; let tk = -1, t = null;
  for (let j = Math.floor(y0); j < y1; j += st) for (let i = Math.floor(x0); i < x1; i += st) { const x = b[0] + (i + .5 - x0) / (x1 - x0) * (b[2] - b[0]), z = b[1] + (j + .5 - y0) / (y1 - y0) * (b[3] - b[1]); if (!inside(q, x, z)) continue; const k = (i >> 8) * 65536 + (j >> 8); if (k !== tk) { tk = k; t = px(i >> 8, j >> 8); } if (!t) continue; const s = ((j & 255) * 256 + (i & 255)) * 4; out.push(LIN[t.data[s]], LIN[t.data[s + 1]], LIN[t.data[s + 2]]); }
  return roofColour(correct(Float32Array.from(out), K));
}
/** Keeps off the edges, where a pixel holds some gutter, wall or yard; small roofs give up less. */
function inside(q, x, z) { if (!inPoly(q.rings, x, z)) return false; if (q.A < 60) return true; const e = q.A < 150 ? .6 : 1.1; return inPoly(q.rings, x + e, z) && inPoly(q.rings, x - e, z) && inPoly(q.rings, x, z + e) && inPoly(q.rings, x, z - e); }
/** Is there really a crown at (x, z)? */
function crownTest(px) {
  const lum = (i, j) => { const t = px(i >> 8, j >> 8); if (!t || t.trust < .8) return -1; const s = ((j & 255) * 256 + (i & 255)) * 4; return .2126 * LIN[t.data[s]] + .7152 * LIN[t.data[s + 1]] + .0722 * LIN[t.data[s + 2]]; };
  /* a crown is darker than what lies around it; an old scan's felled tree, a mast or a goal on a lawn is not (Montrose: keeps 96 % of 369 mapped trees, none of 12 that are gone) */
  return (x, z) => { const i = Math.floor(xPix(x)), j = Math.floor(zPix(z)), m = Math.abs(xPix(x + 100) - xPix(x)) / 100; let dark = 9; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { let s = 0; for (const [u, v] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const l = lum(i + a + u, j + b + v); if (l < 0) return true; s += l; } dark = Math.min(dark, s / 5); } if (dark < .05) return true;
    const L = []; for (let q = 0; q < 16; q++) for (const d of [9, 13]) { const l = lum(Math.round(i + Math.cos(q * Math.PI / 8) * d * m), Math.round(j + Math.sin(q * Math.PI / 8) * d * m)); if (l >= 0) L.push(l); } L.sort((a, b) => a - b); return L.length < 16 || dark < .7 * L[L.length * .6 | 0]; };
}
/** Leaves out "trees" that are not green in the photo (awnings, wires, scaffolds). trees: x, z, height, radius, kind; outlines may be off by some metres, so the best of a few shifts counts. */
export function greenOnly(trees, px, K) {
  const out = [], one = new Float32Array(3), green = (x, z) => { const i = Math.floor(xPix(x)), j = Math.floor(zPix(z)), t = px(i >> 8, j >> 8); if (!t || t.trust < .8) return 1; const s = ((j & 255) * 256 + (i & 255)) * 4; for (let c = 0; c < 3; c++) one[c] = LIN[t.data[s + c]]; correct(one, K); return leaf(one[0], one[1], one[2]); };
  /* a photo taken in winter shows hardly any tree of a wooded block green: then it says nothing about single ones, and every tall round crown of the scan stands */
  const crown = crownTest(px), pass = []; let big = 0, lost = 0;
  for (let i = 0; i < trees.length; i += 5) { const x = trees[i], z = trees[i + 1], r = Math.max(1.2, trees[i + 3] * .6); let best = 0; for (const [a, b] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]]) { let s = 0; for (const [u, v] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) s += green(x + a + u, z + b + v); best = Math.max(best, s / 5); } const ok = best >= .36 && crown(x, z), tall = trees[i + 2] >= 6 && trees[i + 3] >= 1.8; pass.push(ok ? 1 : tall ? 2 : 0); if (tall) { big++; if (best < .36) lost++; } }
  const bare = big >= 8 && lost > big * .4; pass.forEach((p, n) => { if (p === 1 || p === 2 && bare) for (let k = 0; k < 5; k++) out.push(trees[5 * n + k]); });
  return Float32Array.from(out);
}
/** The land out to the horizon from coarse tiles: colours only. w: Photos.wide() result -> Uint8Array RGBA, A = 0 where there is no photo */
export const wideTint = (...a) => drain(wideTintG(...a));
export function* wideTintG(w, K) {
  const n = w.size * w.size, rgb = new Float32Array(n * 3), o = new Uint8Array(n * 4), own = w.trust < .8; for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) rgb[3 * i + c] = LIN[w.data[4 * i + c]]; yield; const k2 = own ? yield* calibrateG(rgb, new Uint8Array(n)) : { ...K, g: 1.15 }; for (let i = 0; i < rgb.length; i += 98304) { yield; correct(rgb.subarray(i, i + 98304), k2); } if (own) for (let i = 0; i < rgb.length; i += 98304) { yield; soften(rgb.subarray(i, i + 98304)); } yield;
  // the coarse tiles are often another photo with another cast: what is built (neither green, dark nor water) is grey on the whole
  const L = [[], []]; for (let i = 0; i < n; i += 7) { const r = rgb[3 * i], g = rgb[3 * i + 1], b = rgb[3 * i + 2], y = .2126 * r + .7152 * g + .0722 * b; if (w.data[4 * i + 3] && y > .05 && y < .5 && g < 1.06 * Math.max(r, b) && b < 2 * r) { L[0].push(r / (g + 1e-3)); L[1].push(b / (g + 1e-3)); } }
  yield; if (L[0].length > 500) { const [r, b] = L.map(l => l.sort((p, q) => p - q)[l.length >> 1]), kr = Math.min(1.6, Math.max(.6, 1.05 / r)), kb = Math.min(1.6, Math.max(.6, .92 / b)); for (let i = 0; i < n; i++) { rgb[3 * i] *= kr; rgb[3 * i + 2] *= kb; } }
  for (let i = 0; i < n; i++) { if (!(i & 32767)) yield; for (let c = 0; c < 3; c++) o[4 * i + c] = srgb8(rgb[3 * i + c]); o[4 * i + 3] = w.data[4 * i + 3] ? 255 * (own ? .8 : 1) : 0; } return o;
}
/** What the open ground is, 64 x 64 spots a cell (3-4 m), row 0 = north: 0 unknown, 1 grass or plants, 2 paving, 3 soil or sand. Read off the cleaned tint. */
export function coverOf(tint) {
  const n = N / 2, k = new Uint8Array(n * n), o = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let r = 0, g = 0, b = 0, A = 0; for (const e of [0, 1, N, N + 1]) { const q = 4 * (2 * j * N + 2 * i + e), a = tint[q + 3]; r += LIN[tint[q]] * a; g += LIN[tint[q + 1]] * a; b += LIN[tint[q + 2]] * a; A += a; } if (A < 160) continue; r /= A; g /= A; b /= A; k[j * n + i] = leaf(r, g, b) > .3 ? 1 : r > b * 1.42 && r > g * 1.08 ? 3 : 2; }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const c = [0, 0, 0, 0]; for (let y = Math.max(0, j - 1); y <= Math.min(n - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(n - 1, i + 1); x++) c[k[y * n + x]] += x === i && y === j ? 2.5 : 1; const m = k[j * n + i]; o[j * n + i] = m && c[m] >= 4 ? m : c.indexOf(Math.max(...c)); } return { n, data: o };
}
