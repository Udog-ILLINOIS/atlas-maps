// From an aerial photo to what the ground and the roofs are really coloured: takes out haze and exposure, fills in what hides the ground
// (roofs, shade, cars, tree crowns) from the open ground around it. Pure number work, no browser API.
export const LIN = new Float32Array(256); for (let i = 0; i < 256; i++) { const v = i / 255; LIN[i] = v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }
export const srgb8 = v => { v = v <= 0 ? 0 : v >= 1 ? 1 : v; return Math.round(255 * (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055)); };
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, step = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
export const OPEN = 0, ROOF = 1, ROAD = 2, WATER = 4;
const WHITE_ROOF = .70, WARM = [1.02, 1, .96];
const SHADED_ROAD = [.165, .16, .153], SHADED_SOIL = [.20, .19, .165], UNDER_TREE = [.115, .145, .06];
const pct = (a, p) => { if (!a.length) return 0; a.sort((x, y) => x - y); return a[Math.min(a.length - 1, a.length * p | 0)]; };

/** How this photo was exposed, read off things whose real colour is known: worn streets are grey, the brightest roofs are white, the deepest shade is black.
 *  rgb: linear, 3 per pixel; mask: classes, lawn: 1 where the map says grass -> { dark: [r,g,b], gain: [r,g,b], ref, g, lush } */
const whole = g => { let r; while (!(r = g.next()).done); return r.value; };
export const calibrate = (...a) => whole(calibrateG(...a));
export function* calibrateG(rgb, mask, lawn = null) {
  const n = mask.length, st = Math.max(1, n / 60000 | 0), Y = [], roads = [], roofs = []; for (let i = 0; i < n; i += st) if (mask[i] !== WATER) Y.push(rgb[3 * i] + rgb[3 * i + 1] + rgb[3 * i + 2]);
  yield; const lo = pct(Y, .006), dark = [0, 0, 0]; let k = 0; for (let i = 0; i < n; i += st) if (mask[i] !== WATER && rgb[3 * i] + rgb[3 * i + 1] + rgb[3 * i + 2] <= lo) { for (let c = 0; c < 3; c++) dark[c] += rgb[3 * i + c]; k++; } for (let c = 0; c < 3; c++) dark[c] = k ? Math.min(.12, dark[c] / k * .9) : 0;
  yield; const lum = i => .2126 * (rgb[3 * i] - dark[0]) + .7152 * (rgb[3 * i + 1] - dark[1]) + .0722 * (rgb[3 * i + 2] - dark[2]);
  for (let i = 0; i < n; i += st) { if (mask[i] === ROAD) roads.push([lum(i), i]); else if (mask[i] === ROOF) roofs.push(lum(i)); }
  let all = roads.length > 150 ? roads : null; if (!all) { all = []; for (let i = 0; i < n; i += st) if (mask[i] !== WATER) all.push([lum(i), i]); }
  yield; all.sort((a, b) => a[0] - b[0]); yield; const p80 = all[all.length * .8 | 0]?.[0] || .2, sun = all.filter(q => q[0] > p80 * .45), gain = [1, 1, 1]; let ref = Math.max(sun[sun.length >> 1]?.[0] || .2, .02);
  if (all === roads) { const m = [0, 0, 0]; let w = 0; for (const [l, i] of sun) { const r = rgb[3 * i] - dark[0], g = rgb[3 * i + 1] - dark[1], b = rgb[3 * i + 2] - dark[2]; if (g > r * 1.12 && g > b * 1.12 || l > ref * 2) continue; m[0] += r / l; m[1] += g / l; m[2] += b / l; w++; } if (w > 40) for (let c = 0; c < 3; c++) gain[c] = clamp((WARM[c] / (m[c] / w)) ** .85, .72, 1.45); }
  yield; const top = Math.max(roofs.length > 300 ? pct(roofs, .97) : pct(all.map(q => q[0]), .985), ref * 1.3), g = 1.45, road = clamp(WHITE_ROOF * (ref / top) ** g, .13, .27); yield; let L = 0, open = 0, leafy = 0, grass = 0, green = 0; const turf = [0, 0, 0]; // pale concrete streets stay paler than asphalt
  for (let i = 0; i < n; i += st) if (mask[i] === OPEN) { const r = Math.max(0, rgb[3 * i] - dark[0]) * gain[0], q = Math.max(0, rgb[3 * i + 1] - dark[1]) * gain[1], b = Math.max(0, rgb[3 * i + 2] - dark[2]) * gain[2], y = .2126 * r + .7152 * q + .0722 * b, v = leaf(r, q, b); if (y > ref * .1) { open++; leafy += v; if (lawn?.[i]) { grass++; green += v; } } if (y < ref * .25 || v < .6) continue; L++; turf[0] += r / y; turf[1] += q / y; turf[2] += b / y; }
  const under = UNDER_TREE.map((v, c) => L > 60 ? v * .4 + .6 * .13 * turf[c] / L : v);
  /* how green this country is: half of all open ground in Chicago or Atlanta, a tenth in Phoenix. Only where things grow may a brown lawn be the photo's season */ const lush = Math.max(step(.22, .42, leafy / (open + 1)), grass > open * .03 ? step(.22, .42, green / grass) : 0); return { dark, gain, ref, g, road, under, lush };
}
/** Photo colours -> albedo, in place. */
export function correct(rgb, K) {
  const { dark: d, gain: a, ref, g, road } = K; for (let i = 0; i < rgb.length; i += 3) { const r = Math.max(0, rgb[i] - d[0]) * a[0], q = Math.max(0, rgb[i + 1] - d[1]) * a[1], b = Math.max(0, rgb[i + 2] - d[2]) * a[2], Y = .2126 * r + .7152 * q + .0722 * b, k = Y > 1e-5 ? road * (Y / ref) ** g / Y : 0; rgb[i] = Math.min(.92, r * k); rgb[i + 1] = Math.min(.92, q * k); rgb[i + 2] = Math.min(.92, b * k); }
  return rgb;
}

/** Fills pixels of little weight from their surroundings (weighted averages over ever larger squares, then back down). c: 3 per pixel, w: weight 0..1. */
export function fill(c, w, W, H) {
  const L = [{ c, w, W, H }];
  for (let t = L[0]; t.W > 1 || t.H > 1; t = L[L.length - 1]) { const a = t.W + 1 >> 1, b = t.H + 1 >> 1, C = new Float32Array(a * b * 3), V = new Float32Array(a * b); for (let j = 0; j < t.H; j++) for (let i = 0; i < t.W; i++) { const p = j * t.W + i, q = (j >> 1) * a + (i >> 1), v = t.w[p]; V[q] += v; C[3 * q] += t.c[3 * p] * v; C[3 * q + 1] += t.c[3 * p + 1] * v; C[3 * q + 2] += t.c[3 * p + 2] * v; } for (let q = 0; q < V.length; q++) { const v = V[q]; if (v > 0) { C[3 * q] /= v; C[3 * q + 1] /= v; C[3 * q + 2] /= v; } V[q] = Math.min(1, v); } L.push({ c: C, w: V, W: a, H: b }); }
  L[L.length - 1].o = L[L.length - 1].c;
  for (let l = L.length - 2; l >= 0; l--) {
    const t = L[l], u = L[l + 1], o = t.o = new Float32Array(t.c.length), dn = u.H > 1 ? u.W : 0, rt = u.W > 1 ? 1 : 0;
    for (let j = 0; j < t.H; j++) { const y = clamp((j + .5) / 2 - .5, 0, u.H - 1), b = Math.min(y | 0, Math.max(0, u.H - 2)), f = y - b; for (let i = 0; i < t.W; i++) { const p = j * t.W + i, x = clamp((i + .5) / 2 - .5, 0, u.W - 1), a = Math.min(x | 0, Math.max(0, u.W - 2)), e = x - a, q = b * u.W + a, v = t.w[p]; for (let k = 0; k < 3; k++) { const s = (u.o[3 * q + k] * (1 - e) + u.o[3 * (q + rt) + k] * e) * (1 - f) + (u.o[3 * (q + dn) + k] * (1 - e) + u.o[3 * (q + dn + rt) + k] * e) * f; o[3 * p + k] = t.c[3 * p + k] * v + s * (1 - v); } } }
  }
  return L[0].o;
}
/** 0..1: how leafy a colour is */
export const leaf = (r, g, b) => step(.352, .385, g / (r + g + b + 1e-6)) * step(.9, 1.02, g / (r + 1e-6));

/** Mapped grass as in summer, like the trees and fields around it: photos are often taken in spring or after a dry month. Light and dark, fresh and dry stay
 *  apart, within what a mown lawn can look like; bare earth and paving stay as they are. */
export function summer(r, g, b, lush = 1) {
  const y = .2126 * r + .7152 * g + .0722 * b, a = r / (g + 1e-6), u = b / (g + 1e-6), w = lush * (1 - step(1.1, 1.24, a)) * (1 - step(.74, .9, u)) * step(.01, .04, y); if (w <= 0) return [r, g, b];
  const A = .65 + .19 * clamp((a - .68) / .42, 0, 1), B = .36 + .12 * clamp((u - .4) / .4, 0, 1), q = clamp(.155 * (y / .148) ** .6, .105, .21) / (.2126 * A + .7152 + .0722 * B); return [r + (A * q - r) * w, g + (q - g) * w, b + (B * q - b) * w];
}
/** Window of albedo + classes -> ground colour of its inner part. win: { W, H, rgb, mask, m: margin, n: inner size }; trust 0..1 -> Uint8Array n*n*4 */
export const groundTint = (...a) => whole(groundTintG(...a));
export function* groundTintG({ W, H, rgb, mask, lawn, m, n }, trust = 1, under = UNDER_TREE, lush = 0) {
  const N = W * H, wg = new Float32Array(N), wr = new Float32Array(N), c = new Float32Array(rgb), next = (p, i, j, k) => i && mask[p - 1] === k || i < W - 1 && mask[p + 1] === k || j && mask[p - W] === k || j < H - 1 && mask[p + W] === k;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    if (!i && !(j & 31)) yield; const p = j * W + i, k = mask[p]; if (k === ROOF || k === WATER) continue; const r = rgb[3 * p], g = rgb[3 * p + 1], b = rgb[3 * p + 2], y = .2126 * r + .7152 * g + .0722 * b, gr = leaf(r, g, b); let v = 1;
    const shade = (1 - step(.04, .10, y)) * (1 - gr); if (shade > .05) { const T = k === ROAD ? SHADED_ROAD : SHADED_SOIL, s = (1 + shade * 2.2) * .4; for (let q = 0; q < 3; q++) c[3 * p + q] += (rgb[3 * p + q] * s + T[q] * .6 - c[3 * p + q]) * shade; v *= 1 - .95 * shade; } // in the shade one sees little: mostly what such ground usually is
    const crown = gr && gr * (1 - step(.10, .20, y)) * step(.09, .24, rough(rgb, W, H, i, j)); if (crown > .05) { for (let q = 0; q < 3; q++) c[3 * p + q] += (under[q] - c[3 * p + q]) * crown * .85; v *= 1 - .8 * crown; }
    if (gr > .3 && y < .10) { const s = 1 + gr * (Math.sqrt(.11 / Math.max(y, .02)) - 1); c[3 * p] *= s; c[3 * p + 1] *= s; c[3 * p + 2] *= s; } // grass is never that dark: exposure
    if (k === ROAD) { wr[p] = v * (1 - gr) * (1 - step(.7, 1.6, Math.max(r, g, b) / (Math.min(r, g, b) + .02) - 1)); continue; } // no road is bright red: a car
    if (next(p, i, j, ROOF)) v *= .25; else if (next(p, i, j, ROAD)) v *= .1; else if (i > 1 && mask[p - 2] === ROAD || i < W - 2 && mask[p + 2] === ROAD || j > 1 && mask[p - 2 * W] === ROAD || j < H - 2 && mask[p + 2 * W] === ROAD) v *= .3 + .7 * gr; wg[p] = v; // beside a wall the pixel holds some roof, beside a road its kerb
  }
  yield; const G = yield* settle(c, wg, W, H, .55); yield; const R = yield* settle(c, wr, W, H, .3); yield; const o = new Uint8Array(n * n * 4), sg = spread(wg, W, H, 6), sr = spread(wr, W, H, 6);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const p = (j + m) * W + i + m, q = (j * n + i) * 4, road = mask[p] === ROAD, S = road ? R : G, y = .2126 * S[3 * p] + .7152 * S[3 * p + 1] + .0722 * S[3 * p + 2], e = y > .3 ? (.3 + (y - .3) * .3) / y : 1; /* gravel and concrete in the sun burn out in a photo */ let r = S[3 * p] * e, g = S[3 * p + 1] * e, b = S[3 * p + 2] * e; if (lush > 0 && lawn?.[p] && !road) [r, g, b] = summer(r, g, b, lush); o[q] = srgb8(r); o[q + 1] = srgb8(g); o[q + 2] = srgb8(b); o[q + 3] = 255 * trust * step(.01, .14, (road ? sr : sg)[p]); }
  return o;
}
/** How uneven the brightness is around a pixel: tree crowns are, lawns are not. */
function rough(a, W, H, i, j) { let s = 0, q = 0, n = 0; for (let y = Math.max(0, j - 1); y <= Math.min(H - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(W - 1, i + 1); x++) { const v = a[3 * (y * W + x) + 1]; s += v; q += v * v; n++; } return Math.sqrt(Math.max(0, q / n - (s / n) ** 2)) / (s / n + .01); }
/** Tree crowns in a window of albedo: leafy, dark and uneven. m: metres per pixel -> [[x, y (pixels), radius (m)], ...] */
export function crowns({ W, H, rgb, mask }, m) {
  const a = new Float32Array(W * H * 3), out = []; for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { const p = j * W + i, k = mask[p]; if (k === WATER) continue; const r = rgb[3 * p], g = rgb[3 * p + 1], b = rgb[3 * p + 2], y = .2126 * r + .7152 * g + .0722 * b; a[3 * p] = leaf(r, g, b) * (1 - step(.11, .2, y)) * step(.07, .2, rough(rgb, W, H, i, j)) * (k === ROOF ? .5 : 1); }
  const s = blur(a, W, H, 1), S = blur(a, W, H, 3), v = (i, j) => i < 0 || j < 0 || i >= W || j >= H ? 0 : S[3 * (j * W + i)] * .6 + s[3 * (j * W + i)] * .4, C = [];
  for (let j = 2; j < H - 2; j++) for (let i = 2; i < W - 2; i++) { const c = s[3 * (j * W + i)]; if (c < .48 || mask[j * W + i] === ROOF) continue; let R = 0; for (let q = 0; q < 8; q++) { const x = Math.cos(q * .7854), y = Math.sin(q * .7854); let d = 1; while (d < 5 && v(Math.round(i + x * d), Math.round(j + y * d)) > .3) d++; R += Math.min(d, 4); } R /= 8; C.push([c * .5 + R + .3 * (Math.sin(i * 12.9 + j * 78.2) * 43758.5 % 1), i, j, R]); }
  C.sort((p, q) => q[0] - p[0]); const G = 4, gw = Math.ceil(W / G), grid = Array.from({ length: gw * Math.ceil(H / G) }, () => []); for (const [, i, j, R] of C) { const r = Math.min(5.6, Math.max(1.9, R * m * 1.05)), a0 = i / G | 0, b0 = j / G | 0; let ok = true; for (let b = Math.max(0, b0 - 2); b <= Math.min(Math.ceil(H / G) - 1, b0 + 2) && ok; b++) for (let c = Math.max(0, a0 - 2); c <= Math.min(gw - 1, a0 + 2) && ok; c++) for (const t of grid[b * gw + c]) if (Math.hypot(t[0] - .5 - i, t[1] - .5 - j) * m < .97 * (t[2] + r)) { ok = false; break; } if (!ok) continue; const t = [i + .5, j + .5, r]; grid[b0 * gw + a0 | 0].push(t); out.push(t); }
  return out;
}
/** Two passes: what differs a lot from the colour around it (a car, a painted line, a van's roof) loses its weight in the second. Lawns next to paving stay. */
function* settle(c, w, W, H, tol) {
  const f = fill(c, w, W, H); yield; const S = blur(f, W, H, 4), v = w.slice(); yield;
  for (let p = 0; p < v.length; p++) if (v[p] > 0) { const a = c[3 * p], b = c[3 * p + 1], d = c[3 * p + 2], A = S[3 * p], B = S[3 * p + 1], C = S[3 * p + 2], e = Math.abs(Math.log((a + b + d + .02) / (A + B + C + .02))), sat = Math.max(a, b, d) / (Math.min(a, b, d) + .02) - Math.max(A, B, C) / (Math.min(A, B, C) + .02); v[p] *= 1 - (1 - leaf(a, b, d)) * .95 * Math.max(step(tol * .6, tol * 1.5, e), step(.8, 1.8, sat)); }
  yield; const e = fill(c, v, W, H); yield; return blur(e, W, H, 1);
}
function blur(a, W, H, r) { // box, both ways, 3 channels
  const n = 2 * r + 1, t = new Float32Array(a.length), o = new Float32Array(a.length);
  for (let k = 0; k < 3; k++) {
    for (let j = 0; j < H; j++) { let s = 0; for (let i = -r; i <= r; i++) s += a[3 * (j * W + clamp(i, 0, W - 1)) + k]; for (let i = 0; i < W; i++) { t[3 * (j * W + i) + k] = s / n; s += a[3 * (j * W + Math.min(W - 1, i + r + 1)) + k] - a[3 * (j * W + Math.max(0, i - r)) + k]; } }
    for (let i = 0; i < W; i++) { let s = 0; for (let j = -r; j <= r; j++) s += t[3 * (clamp(j, 0, H - 1) * W + i) + k]; for (let j = 0; j < H; j++) { o[3 * (j * W + i) + k] = s / n; s += t[3 * (Math.min(H - 1, j + r + 1) * W + i) + k] - t[3 * (Math.max(0, j - r) * W + i) + k]; } }
  } return o;
}
function spread(w, W, H, r) { const a = new Float32Array(w.length * 3); for (let i = 0; i < w.length; i++) a[3 * i] = w[i]; const b = blur(a, W, H, r), o = new Float32Array(w.length); for (let i = 0; i < o.length; i++) o[i] = b[3 * i]; return o; }

/** Roof colour from its pixels (albedo, 3 per pixel): shade and overhanging trees left out. -> 0xrrggbb or -1 */
export function roofColour(px) {
  const L = [], n = px.length / 3; let green = 0; for (let i = 0; i < px.length; i += 3) { const y = .2126 * px[i] + .7152 * px[i + 1] + .0722 * px[i + 2]; if (leaf(px[i], px[i + 1], px[i + 2]) * step(.02, .05, y) > .5) { green++; continue; } L.push([y, i]); }
  if (n < 2 || L.length < Math.max(2, n * .25)) { if (!(green > n * .8 && n > 60)) return -1; const I = []; for (let i = 0; i < px.length; i += 3) I.push(i); return mean(px, I); } // a planted roof is green all over and large
  L.sort((a, b) => a[0] - b[0]); const k = L.length * .42 | 0; if (L[L.length * .7 | 0][0] < .09 && green > n * .25) return -1; /* a house under trees shows its shade, not its roof */ return mean(px, L.slice(k, Math.max(L.length * .92 | 0, k + 1)).map(q => q[1]));
}
function mean(px, I) { let r = 0, g = 0, b = 0; for (const i of I) { r += px[i]; g += px[i + 1]; b += px[i + 2]; } const n = I.length; r /= n; g /= n; b /= n; const y = .2126 * r + .7152 * g + .0722 * b, s = 1 - step(.03, .10, y); // a dark roof is dark grey: the blue is the sky's light in the shade, and tar is not a hole
  const k = Math.max(y, .045) * s, q = v => srgb8(v * (1 - s) + k); return q(r) << 16 | q(g) << 8 | q(b); }
