// Fences along American streets where no map has them, by rule: a wall where homes turn their backs on a main road, chain link round industrial yards.
// Found once per tile, so what is drawn is also what a car hits. Pure: no three.js.
import { S } from './geo.js';
/** what it is made of */
export const FENCE = { BLOCK: 0, BOARDS: 1, LINK: 2 };
const STEP = 4, MAIN = new Set(['trunk', 'primary', 'secondary', 'tertiary']), SMALL = new Set(['service', 'track', 'busway']);
/** -> [[ax, az, bx, bz, height, FENCE]]. w: { hash1, segDist, offsetLine, walkWidth, district, D, look } of worlddata.js */
export function* findFences(T, w) {
  const out = [], LK = w.look(), R = T.solved; if (!LK?.na || LK.miami) return out; const G = 32, grid = new Map(), key = (x, z) => Math.floor(x / G) * 65536 + Math.floor(z / G), B = [];
  for (const t of T.around) for (const q of t.buildings) { if (q.mh > 2 || !q.rings?.[0]) continue; const b = { q, x: (q.box[0] + q.box[2]) / 2, z: (q.box[1] + q.box[3]) / 2, A: q.A || (q.box[2] - q.box[0]) * (q.box[3] - q.box[1]), street: undefined }; B.push(b); for (let i = Math.floor(q.box[0] / G); i <= Math.floor(q.box[2] / G); i++) for (let j = Math.floor(q.box[1] / G); j <= Math.floor(q.box[3] / G); j++) { const k = i * 65536 + j; if (grid.has(k)) grid.get(k).push(b); else grid.set(k, [b]); } }
  const about = (x, z) => { const s = new Set(); for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const b of grid.get(key(x + i * G, z + j * G)) || []) s.add(b); return s; };
  const toRoad = (r, x, z) => { let m = 1e9; for (let i = 0; i + 3 < r.pts.length; i += 2) m = Math.min(m, w.segDist(x, z, r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3])); return m - r.w / 2; };
  const same = (a, b) => a === b || a.name && a.name === b.name;
  /** A home faces the quiet street, if it has one about as near as the main road */
  const turned = (b, r) => { if (b.street === undefined) { b.street = null; let m = 48; for (const o of R.near(b.x, b.z)) if (!o.lev && !o.link && !MAIN.has(o.kind) && !SMALL.has(o.kind) && o.kind !== 'motorway') { const d = toRoad(o, b.x, b.z); if (d < m) { m = d; b.street = o; b.dist = d; } } } return b.street && !same(b.street, r) && b.dist < toRoad(r, b.x, b.z) + 6; };
  const box = T.box; yield; for (const r of R.roads) { yield; if (r.lev || r.link || r.tunnel || SMALL.has(r.kind) || r.kind === 'motorway') continue; const main = MAIN.has(r.kind);
    for (const s of [-1, 1]) { const mid = r.pts.length >> 2 << 1, d = w.district(r.pts[mid], r.pts[mid + 1]), yard = d === w.D.INDUSTRY; if (!main && !yard) continue; const off = r.w / 2 + w.walkWidth(r, d, s) + .7, L = w.offsetLine(r.pts, s * off); let run = 0, piece = []; const close = () => { if (piece.length > 3) out.push(...piece); piece = []; }, add = q => { q.at = run; piece.push(q); }; /* a wall is as long as a lot at least: no stumps */
      for (let i = 0; i + 3 < L.length; i += 2) { if (Math.abs(r.y[i / 2]) > .3 || Math.abs(r.y[i / 2 + 1]) > .3) continue; const dx = L[i + 2] - L[i], dz = L[i + 3] - L[i + 1], l = Math.hypot(dx, dz); if (l < 1) continue; const n = Math.max(1, Math.round(l / STEP)), px = r.pts[i] + (r.pts[i + 2] - r.pts[i]) / 2, pz = r.pts[i + 1] + (r.pts[i + 3] - r.pts[i + 1]) / 2, mx = (L[i] + L[i + 2]) / 2 - px, mz = (L[i + 1] + L[i + 3]) / 2 - pz, ml = Math.hypot(mx, mz) || 1, nx = mx / ml, nz = mz / ml; // n: away from the street
        for (let k = 0; k < n; k++) { const last = piece[piece.length - 1]; if (last && last.at < run) close(); const ax = L[i] + dx * k / n, az = L[i + 1] + dz * k / n, bx = L[i] + dx * (k + 1) / n, bz = L[i + 1] + dz * (k + 1) / n, x = (ax + bx) / 2, z = (az + bz) / 2; if (x < box[0] || x >= box[2] || z < box[1] || z >= box[3]) continue; run++;
          if (R.near(x, z).some(o => o !== r && !o.lev && toRoad(o, x, z) < (SMALL.has(o.kind) ? 2.6 : 5))) continue; const H = about(x, z); let back = null, far = 34, hit = false, front = false;
          for (const b of H) { const q = b.q; if (x > q.box[0] - 1 && x < q.box[2] + 1 && z > q.box[1] - 1 && z < q.box[3] + 1) { hit = true; break; } const u = (b.x - x) * nx + (b.z - z) * nz, v = Math.abs((b.x - x) * nz - (b.z - z) * nx); if (u < 1 || u > 44 || v > 15) continue; if (b.A < 420 && b.A > 45 && (q.h || 5) < 10) { if (main && turned(b, r)) { if (u < far) { far = u; back = b; } } else if (b.A > 70 && v < 9 && u < 30) front = true; } else if (b.A >= 420 && u < 9) front = true; }
          if (hit || front) continue;
          if (back && main) { const h = w.hash1((back.street.id || 0) * 7 + 3); if (h < .86) add([ax, az, bx, bz, LK.climate === 4 ? 1.9 : 1.8, LK.climate === 4 || h < .12 ? FENCE.BLOCK : FENCE.BOARDS]); }
          else if (yard && w.hash1((r.id || 0) * 13 + (run >> 4) * 5 + s) < .6) add([ax, az, bx, bz, 2.2, FENCE.LINK]); } } close(); } }
  return out;
}
/** One length of fence into the detail buffer: both faces, and a cap on a solid one */
export function fence(d, ax, az, bx, bz, h, kind, y = 0, c = null, u0 = 0) {
  const l = Math.hypot(bx - ax, bz - az); if (l < .15) return; const nx = (bz - az) / l, nz = -(bx - ax) / l, t = kind === FENCE.BLOCK ? .1 : kind === FENCE.BOARDS ? .03 : 0, C = c || (kind === FENCE.BLOCK ? [176, 164, 150] : kind === FENCE.BOARDS ? [150, 118, 88] : [150, 156, 158]), T = d.t[0];
  const V = (x, yy, z, a, b, e, u, v) => d.v(x, yy, z, a, b, e, u, v, S.FENCE, 0, kind, 0, C[0], C[1], C[2], 0);
  for (const s of [1, -1]) { const ox = nx * t * s, oz = nz * t * s, i = V(ax + ox, y, az + oz, nx * s, 0, nz * s, u0, 0); V(bx + ox, y, bz + oz, nx * s, 0, nz * s, u0 + l, 0); V(bx + ox, y + h, bz + oz, nx * s, 0, nz * s, u0 + l, h); V(ax + ox, y + h, az + oz, nx * s, 0, nz * s, u0, h); if (s > 0) T.push(i, i + 2, i + 1, i, i + 3, i + 2); else T.push(i, i + 1, i + 2, i, i + 2, i + 3); }
  if (t) { const e = t + .02, i = V(ax + nx * e, y + h, az + nz * e, 0, 1, 0, u0, h); V(bx + nx * e, y + h, bz + nz * e, 0, 1, 0, u0 + l, h); V(bx - nx * e, y + h, bz - nz * e, 0, 1, 0, u0 + l, h); V(ax - nx * e, y + h, az - nz * e, 0, 1, 0, u0, h); T.push(i, i + 2, i + 1, i, i + 3, i + 2); }
}
