// Round and scalloped towers: the outline of the map drawn as it is, as many sides as it has or more, and floors that the scan finds under a tower whose mapped body starts higher up.
import { groundLevel } from './measure.js';
const NB = 72, TAU = 2 * Math.PI, pct = (a, f) => a[Math.min(a.length - 1, a.length * f | 0)], med = a => a.sort((x, y) => x - y)[a.length >> 1];
/** Distance from the centre to the outline in 72 directions, or null when it is not round: a square gives .71 between its nearest and farthest wall, a circle 1. */
export function roundness(ring) {
  const n = ring.length / 2; if (n < 12) return null; let A = 0, cx = 0, cz = 0; const x0 = ring[0], z0 = ring[1]; for (let i = 0, j = n - 1; i < n; j = i++) { const k = (ring[2 * j] - x0) * (ring[2 * i + 1] - z0) - (ring[2 * i] - x0) * (ring[2 * j + 1] - z0); A += k; cx += k * (ring[2 * j] + ring[2 * i] - 2 * x0) / 3; cz += k * (ring[2 * j + 1] + ring[2 * i + 1] - 2 * z0) / 3; } cx = x0 + cx / A; cz = z0 + cz / A; A = Math.abs(A) / 2; if (!(A > 100)) return null;
  const R = new Float64Array(NB); for (let b = 0; b < NB; b++) { const dx = Math.cos(b / NB * TAU), dz = Math.sin(b / NB * TAU); let m = 0; for (let i = 0, j = n - 1; i < n; j = i++) { const ax = ring[2 * j] - cx, az = ring[2 * j + 1] - cz, ex = ring[2 * i] - ring[2 * j], ez = ring[2 * i + 1] - ring[2 * j + 1], D = dx * ez - dz * ex; if (Math.abs(D) < 1e-9) continue; const t = (ax * ez - az * ex) / D, u = (ax * dz - az * dx) / D; if (t > 0 && u >= -1e-6 && u <= 1 + 1e-6) m = Math.max(m, t); } if (!m) return null; R[b] = m; }
  const lo = Math.min(...R), hi = Math.max(...R), fit = lo / hi; if (fit < .78) return null;
  let lobes = 0, up = false, lo1 = R[0], hi1 = R[0]; for (let b = 0; b < NB * 2; b++) { const r = R[b % NB]; if (up) { hi1 = Math.max(hi1, r); if (r < hi1 * .95) { up = false; lo1 = r; if (b >= NB) lobes++; } } else { lo1 = Math.min(lo1, r); if (r > lo1 * 1.05) { up = true; hi1 = r; } } }
  return { cx, cz, A, R, fit, lobes };
}
const at = (R, a) => { const t = ((a / TAU * NB) % NB + NB) % NB, i = t | 0, f = t - i; return R[i] * (1 - f) + R[(i + 1) % NB] * f; };
const circle = (cx, cz, r, n = 32) => { const o = new Float32Array(2 * n); for (let i = 0; i < n; i++) { o[2 * i] = cx + Math.cos(i / n * TAU) * r; o[2 * i + 1] = cz + Math.sin(i / n * TAU) * r; } return o; };
/** q: a building or part with a round outline, pts as for measure(). -> null, or a shape in the form of loft() with
 *  round: true, lobes: how many scallops, balconies: 'ring' | undefined, openFloors: [from, to] | undefined (decks open to the air), floor: metres per storey or 0; every track has kind 'open' | 'body' | 'top' */
export function drum(q, pts, { floors = q.o?.floors, info } = {}) {
  const O = roundness(q.rings[0]); if (!O || q.rings.length > 1) return null; const base = groundLevel(q, pts); if (!isFinite(base)) return null;
  const { cx, cz, R } = O, rm = Math.max(...R), G = Math.max(1, rm / 12), W = Math.ceil(rm * 2.4 / G), top = new Float32Array(W * W), P = [];
  for (let i = 0; i < pts.n; i++) { const c = pts.cls[i]; if (c === 7 || c === 18) continue; const x = pts.x[i] - cx, z = pts.z[i] - cz, d = Math.hypot(x, z), y = pts.y[i] - base; if (d > rm * 1.2 || y < 1) continue; const a = Math.atan2(z, x), t = d / at(R, a); P.push([y, d, t, a]); const k = (Math.floor(z / G + W / 2)) * W + Math.floor(x / G + W / 2); if (y > top[k]) top[k] = y; }
  const cells = []; for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { const x = (i + .5 - W / 2) * G, z = (j + .5 - W / 2) * G, d = Math.hypot(x, z), a = Math.atan2(z, x), t = d / at(R, a); if (t < 1 && top[j * W + i]) cells.push([top[j * W + i], t, d, a]); }
  const ring = cells.filter(c => c[1] > .55 && c[1] < .9).map(c => c[0]); if (ring.length < 20) return null; const h = med(ring); if (h < 30 || q.mapH && (h < q.h * .6 || h > q.h * 1.6)) return null; const flat = ring.filter(v => Math.abs(v - h) < 3.5).length / ring.length; info?.({ fit: O.fit, lobes: O.lobes, h, flat, cells: cells.length }); if (flat < .6) return null;
  // the body as mapped; what the scan shows under it, where the map starts it above the ground, are decks one can look into
  const mh = q.mh > 6 ? q.mh : 0, loft = [], own = Float32Array.from(O.fit > .93 && q.rings[0].length < 48 ? smooth(O) : q.rings[0]); let openFloors, low = 0;
  if (mh) { const st = 3, B = []; for (let y = 0; y < mh; y += st) { const S = P.filter(p => p[0] >= y && p[0] < y + st), sec = new Set(S.filter(p => p[1] > rm * .8).map(p => (p[3] / TAU * 12 + 12 | 0) % 12)); B.push({ y, S, wide: sec.size >= 5 }); }
    let k = B.length; while (k > 0 && !B[k - 1].wide) k--; const seen = B.slice(1, k).filter(b => b.wide).length; info?.({ mh, k, wide: B.map(b => +b.wide).join('') });
    if (k * st >= mh * .4 && k > 2 && seen >= (k - 1) * .6) { const y1 = Math.min(mh, k * st), D = B.slice(Math.min(4, k - 2), k).flatMap(b => b.S.map(p => p[1])).filter(d => d < rm * 1.12).sort((a, b) => a - b), r = Math.min(rm * 1.06, Math.max(rm * .9, pct(D, .93))); openFloors = [0, y1]; loft.push({ y: [-.25, y1], r: [circle(cx, cz, r), circle(cx, cz, r)], kind: 'open' }); low = y1; if (mh - y1 > 1) { const n = circle(cx, cz, Math.min(...R) * .92); loft.push({ y: [y1, mh], r: [n, n], kind: 'neck' }); } low = mh; }
    else { const n = circle(cx, cz, Math.min(...R) * .92); loft.push({ y: [-.25, mh], r: [n, n], kind: 'neck' }); low = mh; } }
  loft.push({ y: [low || -.25, h], r: [own, own], kind: 'body' });
  // whatever stands on the roof, step by step
  let H = h; for (let s = 0; s < 3; s++) { const C = cells.filter(c => c[0] > H + 2.5 && c[1] < .8); if (C.length * G * G < 25) break; const y = med(C.map(c => c[0])), up = C.filter(c => c[0] > y - 2.5), r = pct(up.map(c => c[2]).sort((a, b) => a - b), .9) + G / 2; if (up.length * G * G < Math.PI * r * r * .5) break; const n = circle(cx, cz, r, 24); loft.push({ y: [H, y], r: [n, n], kind: 'top' }); H = y; }
  return { v: new Float32Array(0), faces: [], edges: new Float32Array(0), loft, bare: false, box: false, crown: 0, round: true, lobes: O.lobes, balconies: O.lobes >= 6 ? 'ring' : undefined, openFloors, floor: floors > 5 ? Math.max(2.6, Math.min(4.2, (q.mapH ? Math.max(q.h, h) : h) / floors)) : 0, base, h: H, mid: h, top: H, open: 0, regions: loft.length, g: G, cover: 1, shift: [0, 0], tops: new Float32Array(q.rings[0].length / 2).fill(h), colliders: [{ ring: loft[0].r[0], h: H, mh: 0 }] };
}
/** 32 sides through an outline drawn with few. */
function smooth({ cx, cz, R }) { const o = []; for (let i = 0; i < 32; i++) { const a = i / 32 * TAU, r = (at(R, a - .1) + at(R, a) * 2 + at(R, a + .1)) / 4; o.push(cx + Math.cos(a) * r, cz + Math.sin(a) * r); } return o; }
