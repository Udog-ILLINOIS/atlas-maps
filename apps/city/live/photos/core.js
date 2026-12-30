// Turns street photos with a known position into flat pictures of building fronts. Pure arithmetic: runs in a worker and in tests.
// World here: x east, y north, z up, metres. An image: { e, n, rot, pano, cam, w, h, top, data }: data holds rows top .. top + h of a picture w wide and full high.

/** Angle-axis -> 3 x 3 matrix, row by row; it turns a direction in the world into one of the camera (x right, y down, z ahead). */
export function rotation(v) {
  const t = Math.hypot(v[0], v[1], v[2]) || 1e-12, x = v[0] / t, y = v[1] / t, z = v[2] / t, c = Math.cos(t), s = Math.sin(t), k = 1 - c;
  return [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k];
}
/** Where a direction (camera frame) lands in the full picture, in pixels -> writes out[0], out[1]; false when it is not in the picture. */
export function project(im, X, Y, Z, out) {
  const w = im.w, H = im.full; if (im.pano) { let u = Math.atan2(X, Z) / 6.283185307179586 + .5; out[0] = (u - Math.floor(u)) * w; out[1] = Math.atan2(Y, Math.hypot(X, Z)) / 6.283185307179586 * w + H / 2; return true; }
  if (Z < .1) return false; const x = X / Z, y = Y / Z, r = x * x + y * y, [f, a, b] = im.cam; if (r > 2.2) return false; const m = f * (1 + r * (a + r * b)) * Math.max(w, H); out[0] = x * m + w / 2; out[1] = y * m + H / 2; return out[0] >= 0 && out[0] < w && out[1] >= 0 && out[1] < H;
}
export const CAMERA = 2.3; // metres above the pavement: cameras of this kind stand on a car roof
/** One wall as seen in one picture. wall: { l: [e, n] left end seen from the street, r: right end, h: top }. o: metres the wall really stands behind its mapped line.
 *  -> Float32Array rgb of W x H, rows from the top; pixels outside the picture are negative */
export function view(im, wall, W, H, o = 0, dst = new Float32Array(W * H * 3)) {
  const { l, r, h } = wall, len = Math.hypot(r[0] - l[0], r[1] - l[1]), nx = (l[1] - r[1]) / len, ny = (r[0] - l[0]) / len, R = im.R, p = [0, 0], d = im.data; let k = 0;
  // looking from the street, left to right is l -> r and (nx, ny) leads into the house. Where a point lands is worked out on a net of 8 x 8 pixels and is straight in between
  const G = 8, gw = Math.ceil(W / G) + 1, gh = Math.ceil(H / G) + 1, U = new Float32Array(gw * gh), Q = new Float32Array(gw * gh); let seam = 0;
  for (let j = 0, g = 0; j < gh; j++) { const z = h * (1 - (j * G + .5) / H) - CAMERA; for (let i = 0; i < gw; i++, g++) { const t = (i * G + .5) / W, x = l[0] + (r[0] - l[0]) * t + nx * o - im.e, y = l[1] + (r[1] - l[1]) * t + ny * o - im.n; if (!project(im, R[0] * x + R[1] * y + R[2] * z, R[3] * x + R[4] * y + R[5] * z, R[6] * x + R[7] * y + R[8] * z, p)) { U[g] = NaN; continue; } if (im.pano) { if (!g) seam = p[0]; if (p[0] - seam > im.w / 2) p[0] -= im.w; else if (seam - p[0] > im.w / 2) p[0] += im.w; } U[g] = p[0]; Q[g] = p[1] - im.top; } }
  for (let j = 0; j < H; j++) { const gj = j >> 3, b1 = (j & 7) / 8, a1 = 1 - b1; for (let gi = 0; gi < gw - 1; gi++) { const g = gj * gw + gi, uL = U[g] * a1 + U[g + gw] * b1, uR = U[g + 1] * a1 + U[g + gw + 1] * b1, qL = Q[g] * a1 + Q[g + gw] * b1, qR = Q[g + 1] * a1 + Q[g + gw + 1] * b1, du = (uR - uL) / 8, dq = (qR - qL) / 8; for (let e0 = 0, end = Math.min(8, W - gi * 8); e0 < end; e0++, k += 3) {
    let u = uL + du * e0; const q = qL + dq * e0; if (!(q >= 0 && q < im.h - 1)) { dst[k] = -1; continue; } if (im.pano) { if (u < 0) u += im.w; else if (u >= im.w) u -= im.w; } else if (!(u >= 0 && u < im.w)) { dst[k] = -1; continue; }
    const x0 = u | 0, y0 = q | 0, fx = u - x0, fy = q - y0, x1 = x0 + 1 < im.w ? x0 + 1 : im.pano ? 0 : x0, a = (y0 * im.w + x0) * 4, b = (y0 * im.w + x1) * 4, c = a + im.w * 4, e = b + im.w * 4, A = (1 - fx) * (1 - fy), B = fx * (1 - fy), C = (1 - fx) * fy, D = fx * fy;
    dst[k] = d[a] * A + d[b] * B + d[c] * C + d[e] * D; dst[k + 1] = d[a + 1] * A + d[b + 1] * B + d[c + 1] * C + d[e + 1] * D; dst[k + 2] = d[a + 2] * A + d[b + 2] * B + d[c + 2] * C + d[e + 2] * D;
  }   } } return dst;
}
/** Is the wall seen from there: in front of it, not too slantwise, not too far? -> a cost, lower is better, or Infinity */
export function cost(wall, e, n) {
  const { l, r } = wall, len = Math.hypot(r[0] - l[0], r[1] - l[1]), nx = -(l[1] - r[1]) / len, ny = -(r[0] - l[0]) / len, dx = e - (l[0] + r[0]) / 2, dy = n - (l[1] + r[1]) / 2, d = dx * nx + dy * ny, s = Math.abs(dx * ny - dy * nx); return d < 4 || d > 30 || s > d * 1.1 ? Infinity : Math.hypot(d, s * 1.7);
}
/** Does something stand between the camera and the middle of the wall? walls: [ax, ay, bx, by, ...] in world metres */
export function hidden(wall, e, n, walls) {
  const mx = (wall.l[0] + wall.r[0]) / 2, my = (wall.l[1] + wall.r[1]) / 2, px = e + (mx - e) * .88, py = n + (my - n) * .88, dx = px - e, dy = py - n;
  for (let i = 0; i < walls.length; i += 4) { const ax = walls[i], ay = walls[i + 1], bx = walls[i + 2] - ax, by = walls[i + 3] - ay, q = dx * by - dy * bx; if (Math.abs(q) < 1e-6) continue; const t = ((ax - e) * by - (ay - n) * bx) / q, u = ((ax - e) * dy - (ay - n) * dx) / q; if (t > .02 && t < 1 && u > .02 && u < .98) return true; } return false;
}
const luma = (a, k) => a[k] * .3 + a[k + 1] * .59 + a[k + 2] * .11;
/** Edges of a small picture, scaled to its own contrast: what must agree between two views of the same wall */
function edges(v, W, H) { const o = new Float32Array((W - 1) * (H - 1) * 2); let k = 0, s = 0; for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) { const a = (j * W + i) * 3, L = luma(v, a); let x = 0, y = 0; if (v[a] >= 0 && v[a + 3] >= 0 && v[a + W * 3] >= 0) { x = luma(v, a + 3) - L; y = luma(v, a + W * 3) - L; } x = Math.max(-40, Math.min(40, x)); y = Math.max(-40, Math.min(40, y)); o[k++] = x; o[k++] = y; s += x * x + y * y; } s = 1 / Math.sqrt(s + 1); for (let i = 0; i < o.length; i++) o[i] *= s; return o; }
/** How far the real wall stands behind the mapped line: the depth at which all views show the same. -> [metres, agreement 0..1] */
export function depth(ims, wall, len) {
  if (ims.length > 4) ims = ims.slice(0, 4);
  if (ims.length < 2) return [0, 0]; const W = Math.max(8, Math.round(len * 7)), H = Math.max(8, Math.round(wall.h * 7)); let best = [0, -1]; const at = o => { const E = ims.map(im => edges(view(im, wall, W, H, o), W, H)), s = []; for (let i = 0; i < E.length; i++) for (let j = i + 1; j < E.length; j++) { let d = 0; for (let k = 0; k < E[i].length; k++) d += E[i][k] * E[j][k]; s.push(d); } s.sort((a, b) => b - a); const n = Math.max(1, Math.ceil(s.length / 2)); let t = 0; for (let i = 0; i < n; i++) t += s[i]; return t / n; };
  for (let o = -2.4; o <= 4.01; o += .4) { const s = at(o) - Math.abs(o) * .002; if (s > best[1]) best = [o, s]; } const c = best[0]; for (const o of [c - .2, c + .2]) { const s = at(o) - Math.abs(o) * .002; if (s > best[1]) best = [o, s]; } return best;
}
const mid = (a, n) => { for (let i = 1; i < n; i++) { const v = a[i]; let j = i - 1; while (j >= 0 && a[j] > v) { a[j + 1] = a[j]; j--; } a[j + 1] = v; } return n & 1 ? a[n >> 1] : (a[n / 2 - 1] + a[n / 2]) / 2; };
const blur = (a, W, H, r) => { const t = new Float32Array(a.length), n = 2 * r + 1; for (let j = 0; j < H; j++) { let s = 0; for (let i = -r; i <= r; i++) s += a[j * W + Math.max(0, Math.min(W - 1, i))]; for (let i = 0; i < W; i++) { t[j * W + i] = s / n; s += a[j * W + Math.min(W - 1, i + r + 1)] - a[j * W + Math.max(0, i - r)]; } } for (let i = 0; i < W; i++) { let s = 0; for (let j = -r; j <= r; j++) s += t[Math.max(0, Math.min(H - 1, j)) * W + i]; for (let j = 0; j < H; j++) { a[j * W + i] = s / n; s += t[Math.min(H - 1, j + r + 1) * W + i] - t[Math.max(0, j - r) * W + i]; } } return a; };
/** Several views of one wall, the straightest first -> one picture without most of what stood in front of it. -> { px: rgba W x H, colour: [r, g, b], green, sharp } or null */
export function blend(ims, wall, W, H, o) {
  // all views at half size are compared; one of them then carries the picture at full size, and the median of all only fills in where that one is blocked
  const N = ims.length, w2 = W >> 1, h2 = H >> 1, m2 = w2 * h2, V = ims.map(im => view(im, wall, w2, h2, o)), n = W * H, med = new Float32Array(m2 * 3), dis = new Float32Array(m2), t = new Float32Array(N); let empty = 0;
  // the light of each picture: brightness, and half of its tint (a low sun turns everything orange)
  const light = ims.map(({ mean: m }) => m ? m.map(c => { const l = (m[0] + m[1] + m[2]) / 3; return Math.max(.6, Math.min(1.8, 112 / (l + (c - l) * .6))); }) : [1, 1, 1]), lit = (v, f) => { for (let k = 0; k < v.length; k += 3) if (v[k] >= 0) { v[k] *= f[0]; v[k + 1] *= f[1]; v[k + 2] *= f[2]; } return v; }; V.forEach((v, i) => lit(v, light[i]));
  // then each is matched to the first one where both see the wall, so a cloud between two pictures is no difference
  for (let a = 1; a < N; a++) for (let c = 0; c < 3; c++) { const R = []; for (let k = 0; k < m2 * 3; k += 51) if (V[0][k] > 12 && V[a][k] > 12) R.push((V[0][k + c] + 8) / (V[a][k + c] + 8)); if (R.length < 40) continue; R.sort((x, y) => x - y); const g = Math.max(.6, Math.min(1.7, R[R.length >> 1])); for (let k = c; k < m2 * 3; k += 3) if (V[a][k - c] >= 0) V[a][k] *= g; light[a][c] *= g; }
  for (let i = 0; i < m2; i++) { let d = 0, ok = true; for (let c = 0; c < 3; c++) { const k = i * 3 + c; let m = 0; for (let a = 0; a < N; a++) if (V[a][i * 3] >= 0) t[m++] = V[a][k]; if (!m) { med[k] = -1; ok = false; continue; } med[k] = mid(t, m); for (let a = 0; a < m; a++) t[a] = Math.abs(t[a] - med[k]); d += mid(t, m); } if (!ok) empty++; dis[i] = d / 3; } if (empty > m2 * .9) return null;
  // the straightest three compete, and the one that agrees best with the rest wins
  let best = 0, bs = 1e9; if (N > 2) for (let a = 0; a < Math.min(3, N); a++) { let s = 0, c = 0; for (let k = 0; k < m2 * 3; k += 3) if (V[a][k] >= 0 && med[k] >= 0) { s += Math.min(60, Math.abs(V[a][k + 1] - med[k + 1])); c++; } s = c > m2 * .7 ? s / c + a * 1.5 : 1e8 - c; if (s < bs) { bs = s; best = a; } }
  let off = 0, on = 0; for (let k = 0; k < m2 * 3; k += 3) if (V[best][k] >= 0 && med[k] >= 0) { off += Math.min(60, Math.abs(V[best][k + 1] - med[k + 1])); on++; }
  const L = V[best], fix = new Float32Array(m2); for (let i = 0, k = 0; i < m2; i++, k += 3) fix[i] = L[k] < 0 ? 1 : N > 2 && Math.abs(L[k] - med[k]) + Math.abs(L[k + 1] - med[k + 1]) + Math.abs(L[k + 2] - med[k + 2]) > 80 && dis[i] < 30 ? 1 : 0; blur(fix, w2, h2, 2); // an area, not single points: only where the others agree among themselves
  const B = lit(view(ims[best], wall, W, H, o), light[best]);
  const out = new Uint8ClampedArray(n * 4), sum = []; let green = 0, sharp = 0, seen = 0;
  for (let j = 0, k = 0, q = 0; j < H; j++) { const y = Math.min(h2 - 1.001, Math.max(0, (j - .5) / 2)), y0 = y | 0, fy = y - y0; for (let i = 0; i < W; i++, k += 3, q += 4) { const g = ((j >> 1) * w2 + (i >> 1)), f = fix[g], w = B[k] < 0 ? 1 : Math.max(0, Math.min(1, (f - .3) * 4)); if (!w) { out[q] = B[k]; out[q + 1] = B[k + 1]; out[q + 2] = B[k + 2]; out[q + 3] = 255; continue; } if (med[g * 3] < 0) { if (B[k] < 0) continue; for (let c = 0; c < 3; c++) out[q + c] = B[k + c]; out[q + 3] = 255; continue; }
    const x = Math.min(w2 - 1.001, Math.max(0, (i - .5) / 2)), x0 = x | 0, fx = x - x0, e = (y0 * w2 + x0) * 3, near = Math.min(med[e], med[e + 3], med[e + w2 * 3], med[e + w2 * 3 + 3]) < 0; for (let c = 0; c < 3; c++) { const m = near ? med[g * 3 + c] : (med[e + c] * (1 - fx) + med[e + 3 + c] * fx) * (1 - fy) + (med[e + w2 * 3 + c] * (1 - fx) + med[e + w2 * 3 + 3 + c] * fx) * fy; out[q + c] = B[k] < 0 ? m : B[k + c] * (1 - w) + m * w; } out[q + 3] = 255; } }
  sky(out, W, H); for (let j = (H * .2) | 0; j < H * .85; j++) for (let i = 1; i < W; i++) { const q = (j * W + i) * 4; if (out[q + 3] < 128) continue; seen++; const r = out[q], a = out[q + 1], b = out[q + 2]; if (a > r * 1.04 && a > b * 1.12) green++; const l = r * .3 + a * .59 + b * .11, m = out[q - 4] * .3 + out[q - 3] * .59 + out[q - 2] * .11; sharp += Math.min(40, Math.abs(l - m)); if (!((i + j * 7) % 5)) sum.push(q); }
  if (seen < n * .4) return null; const at = c => { const a = sum.map(q => out[q + c]).sort((x, y) => x - y); return a[a.length * .55 | 0]; }; let C = [at(0), at(1), at(2)]; const l = C[0] * .3 + C[1] * .59 + C[2] * .11, g = Math.max(.75, Math.min(1.9, (108 / Math.max(20, l)) ** .55)); for (let q = 0; q < out.length; q += 4) for (let c = 0; c < 3; c++) out[q + c] *= g; C = C.map(v => Math.min(245, Math.round(v * g))); // a wall in the shade is not a black wall
  return { px: out, seen: seen / (n * .65), off: on ? off / on : 0, patched: fix.reduce((a, v) => a + (v > .3), 0) / m2, colour: C, green: green / seen, sharp: sharp / seen };
}
/** Is it a picture of this wall? Photos from several spots that agree show the wall; a tree, a yard or the house next door looks different from each. -> 2 the picture, 1 only its colour, 0 nothing */
export function trust(r) {
  if (r.green > .3 || r.sharp < 2) return 0; const few = r.views < 3, clear = r.seen > .85 && r.green < .12 && r.patched < .2;
  if (r.agree >= .13 && r.seen > .55 && r.patched < .3 || clear && (few ? r.sharp >= 4 : r.off <= 21 && r.sharp >= 3)) return 2; return r.green < .1 && r.seen > .55 && r.patched < .3 ? 1 : 0;
}
/** Clears the sky above a gable: what is bright, bluish or white, and joined to the top edge. Only in the upper half: a pale wall below is a wall. */
export function sky(px, W, H) {
  const lim = H * .5 | 0, ok = q => { const r = px[q], g = px[q + 1], b = px[q + 2], l = r * .3 + g * .59 + b * .11; return px[q + 3] === 0 || l > 105 && b > r + 14 && b >= g - 4 || l > 214 && Math.abs(r - b) < 26; }; const st = [], seen = new Uint8Array(W * H); for (let i = 0; i < W; i++) if (ok(i * 4)) { st.push(i); seen[i] = 1; }
  while (st.length) { const i = st.pop(), x = i % W, y = i / W | 0; px[i * 4 + 3] = 0; for (const [a, b] of [[x - 1, y], [x + 1, y], [x, y + 1], [x, y - 1]]) if (a >= 0 && b >= 0 && a < W && b < lim) { const j = b * W + a; if (!seen[j] && ok(j * 4)) { seen[j] = 1; st.push(j); } } }
}
/** rgba -> itself and its smaller versions; colour does not leak from cleared pixels */
export function mips(px, W, H, n) { const L = [new Uint8Array(px.buffer, px.byteOffset, px.byteLength)]; let a = L[0], w = W, h = H; for (let l = 1; l < n; l++) { const W2 = w >> 1, H2 = h >> 1, b = new Uint8Array(W2 * H2 * 4); for (let j = 0; j < H2; j++) for (let i = 0; i < W2; i++) { let r = 0, g = 0, c = 0, s = 0; for (const q of [(2 * j * w + 2 * i) * 4, (2 * j * w + 2 * i + 1) * 4, ((2 * j + 1) * w + 2 * i) * 4, ((2 * j + 1) * w + 2 * i + 1) * 4]) { const f = a[q + 3]; r += a[q] * f; g += a[q + 1] * f; c += a[q + 2] * f; s += f; } const q = (j * W2 + i) * 4; if (s) { b[q] = r / s; b[q + 1] = g / s; b[q + 2] = c / s; } b[q + 3] = s / 4; } L.push(b); a = b; w = W2; h = H2; } return L; }
/** A long wall falls into parts of at most 13 m; walls: records of WALL numbers [building, ax, y, az, cx, cz, height, nx, nz] -> [key, left x, z, right x, z, y, h, nx, nz, building] */
export const WALL = 9; const PART = 13, MAXH = 14;
export function parts(W, i) { const [id, ax, y, az, cx, cz, h, nx, nz] = W.subarray ? W.subarray(i, i + WALL) : W.slice(i, i + WALL), l = Math.hypot(cx - ax, cz - az), n = Math.max(1, Math.ceil(l / PART)), out = []; for (let k = 0; k < n; k++) { const a = k / n, b = (k + 1) / n, rx = ax + (cx - ax) * a, rz = az + (cz - az) * a, lx = ax + (cx - ax) * b, lz = az + (cz - az) * b; out.push({ k: [lx, lz, rx, rz].map(v => Math.round(v * 5)).join(), lx, lz, rx, rz, y, h: Math.min(h, MAXH), nx, nz, id, w: l / n }); } return out; }
