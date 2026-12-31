// Turns one cell of world data into geometry. Pure JS (no three.js, no DOM): runs in a Worker, on the main thread or in Node.
import { earcut } from './earcut.js';
import { drain, look, WATER_Y, KERB, HF_N, D, district, clamp, hash1, inPoly, ringArea, ringBox, clipPoly, hit, offsetLine, outside, segDist, nearestSeg, walkWidth, clipLine, footOf, pondOf, BIG } from './worlddata.js';
import { Geo, M, P, TREE } from './geo.js';
import { building, lite } from './buildings.js';
import { liftCell, liftFar } from './relief.js';
import { hooks } from '../live/hooks.js';
import { WHAT, whatOf, squeeze } from './what.js';

// landuse kind -> [material, layer, occupancy]
const LU = { field: [M.FAIR, 2, 5], park: [M.PARK, 1, 8], grass: [M.PARK, 1, 8], garden: [M.PARK, 2, 8], golf: [M.FAIR, 1, 8], golf_course: [M.FAIR, 1, 8], fairway: [M.FAIR, 2, 8], rough: [M.PARK, 1, 8], tee: [M.GREEN, 2, 8], green: [M.GREEN, 2, 8], bunker: [M.SAND, 2, 5], pitch: [M.COURT, 2, 5], playground: [M.COURT, 2, 5], track: [M.TRACK, 2, 5], beach: [M.SAND, 1, 6], sand: [M.SAND, 1, 6], wood: [M.WOOD, 1, 9], forest: [M.WOOD, 1, 9], scrub: [M.WOOD, 1, 9], cemetery: [M.PARK, 1, 8], parking: [M.LOT, 2, 5], pool: [M.POOL, 4, 5], swimming_pool: [M.POOL, 4, 5], basin: [M.POOL, 4, 5], pier: [M.DECK, 3, 5], plaza: [M.PAVE, 2, 5], pedestrian: [M.PAVE, 2, 5], industrial: [M.LOT, 1, 0], airport: [M.PARK, 1, 5], construction: [M.DIRT, 1, 5], brownfield: [M.DIRT, 1, 0], greenfield: [M.PARK, 1, 0], recreation_ground: [M.PARK, 1, 8], dog_park: [M.PARK, 2, 8], flowerbed: [M.PARK, 2, 8], wetland: [M.WOOD, 1, 9], meadow: [M.PARK, 1, 8], apron: [M.LOT, 2, 5], helipad: [M.LOT, 2, 5], runway: [M.ASPHALT, 3, 5], taxiway: [M.ASPHALT, 3, 5] };
const strip = (ax, az, bx, bz, w) => { const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1, nx = -dz / l * w, nz = dx / l * w; return [ax - nx, az - nz, ax + nx, az + nz, bx + nx, bz + nz, bx - nx, bz - nz]; };
const MARK = { motorway: 3, trunk: 3, primary: 3, secondary: 3, tertiary: 2, unclassified: 1, residential: 0 };
const minor = r => r.kind === 'service' || r.kind === 'track' || r.kind === 'unknown';

export function* buildCellMeshG(cell, T, { detail = true } = {}) {
  const box = cell.box, [x0, z0, x1, z1] = box, W = x1 - x0, H = z1 - z0, cxm = (x0 + x1) / 2, czm = (z0 + z1) / 2;
  let rs = (cell.cx * 73856093 ^ cell.cy * 19349663) | 0; const rnd = () => { rs = rs + 0x6d2b79f5 | 0; let t = Math.imul(rs ^ rs >>> 15, rs | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const signs = [], texts = [], g = new Geo(6000), b = new Geo(6000), d = new Geo(4000), trees = [], props = [], lamps = [], sigs = [], spans = [], decks = [];
  const own = (x, z) => x >= x0 && x < x1 && z >= z0 && z < z1, dist = district(cxm, czm), around = T.around.filter(t => hit(t.box, box, 30)), near = T.solved.near;

  // ---- occupancy raster (2 m) keeps trees and props off roads, buildings and water: 1 building 2 road 3 walk 4 water 5 lot/pool/court 6 sand 7 path 8 grass 9 wood
  const ON = 140, os = ON / W, oz = ON / H, occ = new Uint8Array(ON * ON);
  const stampSeg = (ax, az, bx, bz, w, v) => { const i0 = clamp(Math.floor((Math.min(ax, bx) - w - x0) * os), 0, ON), i1 = clamp(Math.floor((Math.max(ax, bx) + w - x0) * os), -1, ON - 1), j0 = clamp(Math.floor((Math.min(az, bz) - w - z0) * oz), 0, ON), j1 = clamp(Math.floor((Math.max(az, bz) + w - z0) * oz), -1, ON - 1); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (segDist(x0 + (i + .5) / os, z0 + (j + .5) / oz, ax, az, bx, bz) < w) occ[j * ON + i] = v; };
  const stampPoly = (rings, v, under) => { const q = ringBox(rings[0]), j0 = clamp(Math.floor((q[1] - z0) * oz), 0, ON), j1 = clamp(Math.ceil((q[3] - z0) * oz), 0, ON); for (let j = j0; j < j1; j++) { const z = z0 + (j + .5) / oz, xs = []; for (const r of rings) for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) if ((r[i + 1] > z) !== (r[k + 1] > z)) xs.push(r[i] + (z - r[i + 1]) * (r[k] - r[i]) / (r[k + 1] - r[i + 1])); xs.sort((a, c) => a - c); for (let i = 0; i + 1 < xs.length; i += 2) for (let k = clamp(Math.ceil((xs[i] - x0) * os - .5), 0, ON), e = clamp(Math.ceil((xs[i + 1] - x0) * os - .5), 0, ON); k < e; k++) if (!under || occ[j * ON + k] !== 2 && occ[j * ON + k] !== 3) occ[j * ON + k] = v; } };
  const at = (x, z) => own(x, z) ? occ[Math.min(ON - 1, Math.floor((z - z0) * oz)) * ON + Math.min(ON - 1, Math.floor((x - x0) * os))] : 255;
  const free = (x, z) => { const o = at(x, z); return o === 0 || o === 8; };
  occ.fill(4); for (const p of cell.land) stampPoly(p, 0);
  const lus = []; for (const t of around) for (const p of t.landuse) if (LU[p.kind] && hit(p.box, box)) { const c = clipPoly(p.rings, box); if (c) { lus.push([p, c]); stampPoly(c, LU[p.kind][2]); } }
  for (const t of around) for (const q of t.buildings) if (q.use && hit(q.box, box, 16)) { const u = q.use, m = u.type === 'gas' ? 13 : u.type === 'supermarket' && q.h < 9 ? 12 : u.type === 'fastfood' && q.h < 7.6 && q.A > 110 && u.shops.length < 2 ? 7 : 0; if (!m) continue; const r = q.rings[0]; let l = 0, c = 1, s = 0; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, x = r[j] - r[i], z = r[j + 1] - r[i + 1], k = Math.hypot(x, z); if (k > l) { l = k; c = x / k; s = z / k; } } let a0 = 1e9, a1 = -1e9, e0 = 1e9, e1 = -1e9; for (let i = 0; i < r.length; i += 2) { const a = r[i] * c + r[i + 1] * s, e = -r[i] * s + r[i + 1] * c; a0 = Math.min(a0, a); a1 = Math.max(a1, a); e0 = Math.min(e0, e); e1 = Math.max(e1, e); } const pt = (a, e) => [a * c - e * s, a * s + e * c], C = clipPoly([[...pt(a0 - m, e0 - m), ...pt(a1 + m, e0 - m), ...pt(a1 + m, e1 + m), ...pt(a0 - m, e1 + m)]], box); if (C) { lus.push([{ kind: 'parking', rings: C, box: ringBox(C[0]) }, C]); stampPoly(C, 5); } } // customers' yard
  yield; for (const p of cell.wat) stampPoly(p, 4);
  const roads = T.solved.roads.filter(r => hit(r.box, box, r.w / 2 + 8)), paths = []; for (const t of around) for (const r of t.paths) if (hit(r.box, box, 4)) paths.push(r);
  yield; for (const r of paths) if (r.kind !== 'rail' && !r.bridge && !r.tunnel) for (let i = 0; i + 3 < r.pts.length; i += 2) stampSeg(r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3], r.side ? 1 : 1.6, r.side ? 3 : 7);
  yield; for (const pass of [1, 0]) for (const r of roads) if (r.lev >= 0) { const wl = r.lev ? 0 : walkWidth(r, dist, -1), wr = r.lev ? 0 : walkWidth(r, dist, 1), o = pass ? (wr - wl) / 2 : 0, hw = r.w / 2 + (pass ? (wl + wr) / 2 : .3); if (pass && !wl && !wr) continue; const Q = Math.abs(o) > .2 ? offsetLine(r.pts, o) : r.pts; for (let i = 0; i + 3 < Q.length; i += 2) stampSeg(Q[i], Q[i + 1], Q[i + 2], Q[i + 3], hw, pass ? 3 : 2); }
  const blds = []; for (const t of around) for (const q of t.buildings) if (hit(q.box, box)) { const y = q.use?.type; if (y === 'canopy') stampPoly(q.rings, 5, true); /* a street may pass below */ else if (y !== 'entrance' && y !== 'kiosk' && y !== 'none') stampPoly(q.rings, 1); if (own(q.cx, q.cz)) blds.push(q); }

  // parking lots: bays on both sides of every mapped aisle, two at a time, where nothing stands
  const bays = [], stalls = []; for (const r of roads) if (r.aisle && !r.lev) { let acc = 0; for (let i = 0; i + 3 < r.pts.length; i += 2) {
    const ax = r.pts[i], az = r.pts[i + 1], l = Math.hypot(r.pts[i + 2] - ax, r.pts[i + 3] - az); if (l < .1) continue; const ux = (r.pts[i + 2] - ax) / l, uz = (r.pts[i + 3] - az) / l;
    for (let s = Math.ceil(acc / 5.4 - 1e-6) * 5.4; s + 5.4 <= acc + l + .6; s += 5.4) { const cx = ax + ux * (s + 2.7 - acc), cz = az + uz * (s + 2.7 - acc); if (!own(cx, cz)) continue;
      for (const g of [1, -1]) { let ok = true; for (const v of [3.8, 5.8, 7.8]) for (const e of [-2, 2]) { const o = at(cx + ux * e - uz * v * g, cz + uz * e + ux * v * g); if (o === 1 || o === 2 || o === 3 || o === 4) ok = false; } if (!ok) continue; bays.push([cx, cz, ux, uz, g, s]); for (const e of [-1.35, 1.35]) stalls.push(cx + ux * e - uz * 5.6 * g, cz + uz * e + ux * 5.6 * g, Math.atan2(-uz * g, -ux * g)); } } acc += l; } }
  for (const [cx, cz, ux, uz, g] of bays) stampSeg(cx - uz * 3 * g, cz + ux * 3 * g, cx - uz * 7 * g, cz + ux * 7 * g, 2.8, 5);
  // the fine answer to "what is here", for everything that puts something on the ground and for whoever reads the aerial photo
  yield; const curbs = []; for (let i = 0, A = T.walks; i < A.length; i += 8) if (Math.min(A[i], A[i + 3]) < x1 + 4 && Math.max(A[i], A[i + 3]) > x0 - 4 && Math.min(A[i + 1], A[i + 4]) < z1 + 4 && Math.max(A[i + 1], A[i + 4]) > z0 - 4) curbs.push([A[i], A[i + 1], A[i + 3], A[i + 4], A[i + 6]]);
  const what = whatOf({ box, land: cell.land, water: cell.wat, lus, roads, paths, walks: curbs, around, bays, hit }), is = (x, z) => what.at(x, z);
  /** May a thing of the street (post, lamp, bench) stand here? On the pavement or the strip beside it: never on a carriageway, in a building, or on land behind a wall. */
  const street = (x, z) => { const o = is(x, z), k = o & 31; return o === 255 || !(o & WHAT.INNER) && (k === WHAT.WALK || k === WHAT.OPEN || k === WHAT.GREEN); };

  // where the aerial photo has been read, cars stand where it shows them, in the bays it shows
  const SEEN = T.known?.seen; if (SEEN) { const C = []; for (let i = 0; i + 9 < SEEN.length; i += 10) { const [x, z, a, l, w] = SEEN.slice(i, i + 5); if (l !== 4.6 || w !== 1.9 || !own(x, z)) continue; const k = is(x, z) & 31; if (k !== WHAT.LOT && k !== WHAT.OPEN) continue; C.push(x, z, Math.atan2(Math.cos(a), -Math.sin(a))); } if (C.length) { stalls.length = 0; stalls.push(...C); } }

  const LK = T.tile?.live ? look() : null, species = (h, street) => { const c = LK.climate; return c === 0 ? h < .3 ? TREE.ROYAL : h < .55 ? TREE.COCO : h < .7 ? TREE.SABAL : TREE.OAK : c === 1 ? h < .55 ? TREE.ELM : h < .85 ? TREE.OAK : TREE.SABAL : c === 4 ? h < .5 ? TREE.SABAL : TREE.OAK : c === 3 && !street ? h < .6 ? TREE.PINE : TREE.ELM : street ? TREE.ELM : h < .62 ? TREE.ELM : h < .9 ? TREE.OAK : TREE.PINE; };
  // ---- ground primitives
  const gv = (x, y, z, u, v, mat, lay, p1 = 0, p2 = 0, nx = 0, ny = 1, nz = 0) => g.v(x, y, z, nx, ny, nz, u, v, mat, lay, p1, p2);
  const quad = (q, y, mat, lay, p1, p2, uv, up = 1) => { const i = g.n; for (let k = 0; k < 4; k++) gv(q[2 * k], y[k], q[2 * k + 1], uv[2 * k], uv[2 * k + 1], mat, lay, p1, p2, 0, up, 0); const ar = (q[4] - q[0]) * (q[7] - q[3]) - (q[5] - q[1]) * (q[6] - q[2]), t = g.t[lay]; if (ar > 0 === up > 0) t.push(i, i + 2, i + 1, i, i + 3, i + 2); else t.push(i, i + 1, i + 2, i, i + 2, i + 3); };
  const flat = (rings, mat, lay, y = 0, p1 = 0, p2 = 0) => {
    const f = [], holes = []; for (const r of rings) { if (f.length) holes.push(f.length / 2); for (const v of r) f.push(v); }
    const id = earcut(f, holes.length ? holes : null, 2), s = g.n; if (!id.length) return; for (let i = 0; i < f.length; i += 2) gv(f[i], y, f[i + 1], f[i], f[i + 1], mat, lay, typeof p1 === 'function' ? p1(f[i], f[i + 1]) : p1, p2);
    for (let i = 0; i < id.length; i += 3) { const a = id[i], c = id[i + 1], e = id[i + 2]; if ((f[2 * c] - f[2 * a]) * (f[2 * e + 1] - f[2 * a + 1]) - (f[2 * c + 1] - f[2 * a + 1]) * (f[2 * e] - f[2 * a]) > 0) g.t[lay].push(s + a, s + e, s + c); else g.t[lay].push(s + a, s + c, s + e); }
  };
  const wall = (ax, az, bx, bz, ya, yb, la, lb, nx, nz, mat, p1 = 0) => { const l = Math.hypot(bx - ax, bz - az), i = gv(ax, ya, az, 0, ya, mat, 0, p1, 0, nx, 0, nz); gv(bx, yb, bz, l, yb, mat, 0, p1, 0, nx, 0, nz); gv(bx, lb, bz, l, lb, mat, 0, p1, 0, nx, 0, nz); gv(ax, la, az, 0, la, mat, 0, p1, 0, nx, 0, nz); if ((bx - ax) * nz - (bz - az) * nx > 0) g.t[0].push(i, i + 3, i + 2, i, i + 2, i + 1); else g.t[0].push(i, i + 2, i + 3, i, i + 1, i + 2); };
  const boxG = (cx, cz, hx, hz, ang, lo, hi, mat, p1 = 0) => { const c = Math.cos(ang), s = Math.sin(ang), k = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([a, e]) => [cx + a * c - e * s, cz + a * s + e * c]); for (let i = 0; i < 4; i++) { const a = k[i], e = k[(i + 1) % 4], mx = (a[0] + e[0]) / 2 - cx, mz = (a[1] + e[1]) / 2 - cz, l = Math.hypot(mx, mz); wall(a[0], a[1], e[0], e[1], hi, hi, lo, lo, mx / l, mz / l, mat, p1); } quad(k.flat(), [hi, hi, hi, hi], mat, 0, p1, 0, k.flat()); };
  const hfAt = (x, z) => { const n = HF_N + 1, u = clamp((x - x0) / W * HF_N, 0, HF_N - 1e-6), v = clamp((z - z0) / H * HF_N, 0, HF_N - 1e-6), i = u | 0, j = v | 0, f = u - i, e = v - j, h = cell.hf, k = j * n + i; return f + e < 1 ? h[k] + (h[k + 1] - h[k]) * f + (h[k + n] - h[k]) * e : h[k + n + 1] + (h[k + n] - h[k + n + 1]) * (1 - f) + (h[k + 1] - h[k + n + 1]) * (1 - e); };

  // ---- terrain. How paved it is follows building coverage and district
  const UN = 9, urb = new Float32Array(UN * UN), baseU = [.12, .8, .97, .85, .72, .42, .35, .7, .55, .85, .1, .1, .5][dist] * (T.tile?.live && (dist === D.HOUSES || dist === D.FLATS) ? .5 : 1);
  yield; for (let j = 0; j < UN; j++) for (let i = 0; i < UN; i++) { let n = 0, c = 0; for (let q = -9; q <= 9; q += 2) for (let k = -9; k <= 9; k += 2) { const a = Math.round(i * (ON - 1) / 8) + k, e = Math.round(j * (ON - 1) / 8) + q; if (a < 0 || e < 0 || a >= ON || e >= ON) continue; n++; const o = occ[e * ON + a]; c += o === 1 ? 1 : o === 5 ? .4 : 0; } const wx = x0 + W * i / 8, wz = z0 + H * j / 8, verge = roads.some(r => (BIG.has(r.kind) || r.link) && near(wx, wz).includes(r)); /* embankments and the ground under ramps */ urb[j * UN + i] = clamp(baseU * (.55 + 1.5 * c / Math.max(1, n)), 0, 1) * (verge ? .4 : 1); }
  for (const [cx, cz, ux, uz, g, s] of bays) { const P = (a, v) => [cx + ux * a - uz * v * g, cz + uz * a + ux * v * g], k = [...P(-2.7, 0), ...P(2.7, 0), ...P(2.7, 8.2), ...P(-2.7, 8.2)]; quad(k, [0, 0, 0, 0], M.LOT, 4, 255, 0, [s, 0, s + 5.4, 0, s + 5.4, 8.2, s, 8.2]); }
  const uAt = (x, z) => { const u = clamp((x - x0) / W * 8, 0, 7.999), v = clamp((z - z0) / H * 8, 0, 7.999), i = u | 0, j = v | 0, f = u - i, e = v - j; return 255 * ((urb[j * UN + i] * (1 - f) + urb[j * UN + i + 1] * f) * (1 - e) + (urb[(j + 1) * UN + i] * (1 - f) + urb[(j + 1) * UN + i + 1] * f) * e); };
  if (cell.hf) {
    const n = HF_N + 1, h = cell.hf, s = g.n, be = []; for (const t of around) for (const p of t.landuse) if ((p.kind === 'beach' || p.kind === 'sand') && hit(p.box, box, 40)) be.push(p.rings);
    const sg = []; for (const q of be) for (const r of q) for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; sg.push(r[i], r[i + 1], r[j], r[j + 1]); } const near2 = nearestSeg(sg), sd = (x, z) => { const m = near2(x, z); return be.some(q => inPoly(q, x, z)) ? m : -m; };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      if (!(i & 15)) yield; const k = j * n + i, x = x0 + W * i / HF_N, z = z0 + H * j / HF_N, hx = (h[k + (i < HF_N ? 1 : 0)] - h[k - (i ? 1 : 0)]) / (W / HF_N * (i && i < HF_N ? 2 : 1)), hz = (h[k + (j < HF_N ? n : 0)] - h[k - (j ? n : 0)]) / (H / HF_N * (j && j < HF_N ? 2 : 1)), l = Math.hypot(hx, 1, hz), e = h[k] < -.05 ? Math.max(sd(x, z), 1) : sd(x, z);
      gv(x, h[k], z, x, z, M.BEACH, 0, uAt(x, z), clamp(128 + e * 10, 0, 255), -hx / l, 1 / l, -hz / l);
    }
    for (let j = 0; j < HF_N; j++) for (let i = 0; i < HF_N; i++) { const a = s + j * n + i; g.t[0].push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
  } else {
    const N = 8; for (const poly of cell.land) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const c = clipPoly(poly, [x0 + W * i / N, z0 + H * j / N, x0 + W * (i + 1) / N, z0 + H * (j + 1) / N]); if (c) flat(c, M.LAND, 0, 0, uAt); }
    for (const t of around) for (const p of t.earth) if (hit(p.box, box)) for (const r of p.rings) for (let i = 0; i < r.length; i += 2) { // sea walls
      const j = (i + 2) % r.length, e = .8, E = t.box; if (r[i] < E[0] + e && r[j] < E[0] + e || r[i] > E[2] - e && r[j] > E[2] - e || r[i + 1] < E[1] + e && r[j + 1] < E[1] + e || r[i + 1] > E[3] - e && r[j + 1] > E[3] - e) continue;
      for (const s of clipLine([r[i], r[i + 1], r[j], r[j + 1]], box)) { const l = Math.hypot(s[2] - s[0], s[3] - s[1]); if (l < .05) continue; const nx = (s[3] - s[1]) / l, nz = -(s[2] - s[0]) / l, w = .5; wall(s[0], s[1], s[2], s[3], 0, 0, -4.2, -4.2, nx, nz, M.SEAWALL); quad([s[0], s[1], s[2], s[3], s[2] - nx * w, s[3] - nz * w, s[0] - nx * w, s[1] - nz * w], [0, 0, 0, 0], M.KERB, 3, 0, 0, [0, 0, l, 0, l, w, 0, w]); docks(s, nx, nz, l); }
    }
  }
  function docks(s, nx, nz, l) {
    if (![D.ISLAND, D.BEACHN, D.GROVE, D.DECO].includes(dist) || l < 9 || rnd() > Math.min(1, l / 42)) return; const n = Math.max(1, Math.round(l / 42)), an = Math.atan2(nz, nx);
    for (let k = 0; k < n; k++) {
      const t = (k + .3 + .4 * rnd()) / n, x = s[0] + (s[2] - s[0]) * t, z = s[1] + (s[3] - s[1]) * t, Ld = 6 + 6 * rnd(); if (T.solved.isLand(x + nx * (Ld + 26), z + nz * (Ld + 26)) || T.solved.isLand(x + nx * 6, z + nz * 6)) continue;
      boxG(x + nx * Ld / 2, z + nz * Ld / 2, Ld / 2, .9, an, -.45, -.22, M.DECK); for (let q = 2; q < Ld; q += 3.4) for (const e of [-.85, .85]) boxG(x + nx * q - nz * e, z + nz * q + nx * e, .13, .13, an, -3.5, .45, M.DECK, 90);
      if (rnd() < .72) { const big = Ld > 9.5 && rnd() < .55, o = big ? 3.6 : 2.6; props.push(x + nx * (Ld * .55 + 1) - nz * o, WATER_Y, z + nz * (Ld * .55 + 1) + nx * o, an + Math.PI / 2, .9 + .2 * rnd(), big ? P.YACHT : P.BOAT, rnd() * 255 | 0); }
    }
  }
  yield; for (const [p, c] of lus) { yield;
    const [mat, lay, , p1] = p.mat || LU[p.kind]; if (cell.hf && (p.kind === 'beach' || p.kind === 'sand')) continue; const pier = p.kind === 'pier';
    flat(c, mat, lay, pier ? .25 : 0, p1 ?? hash1(ringBox(p.rings[0])[0] * 7 | 0) * 255);
    if (pier) for (const r of c) for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, l = Math.hypot(r[j] - r[i], r[j + 1] - r[i + 1]); if (l > .1) wall(r[i], r[i + 1], r[j], r[j + 1], .25, .25, -.35, -.35, (r[j + 1] - r[i + 1]) / l, -(r[j] - r[i]) / l, M.DECK, 60); }
  }
  if (hooks.fields) for (const t of around) for (const f of t.fields || []) if (hit(f.box, box, 3)) { yield; hooks.fields(f, { g, d: detail ? d : null, box, at, seen: T.known?.seen }); }
  if (hooks.fields && detail) for (const h of T.known?.hoops || []) { const [x, z, ux, uz] = h, free = at(x + ux * 4, z + uz * 4); if (at(x, z) !== 1 && free !== 1 && free !== 2 && around.some(t => (t.fields || []).some(f => f.kind === 'yard' && inPoly([f.pts], x, z)))) hooks.fields({ kind: 'hoop', id: 7, at: h }, { g, d, box, at }); } // seen in the aerial photo; only on school grounds, for a roof can look like a court
  yield; cell.wat.slice(0, cell.nw).forEach((p, i) => { const c = clipPoly(p, box); if (c) flat(c, M.CANAL, 3, (cell.wl?.[i] || 0) + (T.tile?.live ? WATER_Y - .03 : 0)); });
  const zeb = [], twin = (x, z) => { for (let q = 0; q < zeb.length; q += 2) if (Math.hypot(zeb[q] - x, zeb[q + 1] - z) < 4) return true; return false; }; // one crossing, though the map may draw its path twice
  // paths and rail (the elevated people mover gets its own concrete guideway)
  const posts = [];
  yield; for (const r of paths) { yield;
    const rail = r.kind === 'rail'; if (r.tunnel || r.bridge && !rail) continue; const w = (rail ? 3 : r.kind === 'cycleway' ? 2.6 : r.kind === 'pedestrian' ? Math.max(4, r.w) : Math.max(1.8, r.w || 0)) / 2, L = offsetLine(r.pts, -w), R = offsetLine(r.pts, w), el = r.bridge ? 6.4 * r.bridge : 0, p1 = r.kind === 'cycleway' ? 1 : 0; let s = 0;
    for (let i = 0; i + 3 < r.pts.length; i += 2) {
      const l = Math.hypot(r.pts[i + 2] - r.pts[i], r.pts[i + 3] - r.pts[i + 1]);
      const A = r.pts.slice(i, i + 4), vx = A[2] - A[0], vz = A[3] - A[1], cut = rail || r.kind === 'pedestrian' && r.w > 6 ? [[0, 1]] : outside(...A, 0, near((A[0] + A[2]) / 2, (A[1] + A[3]) / 2).filter(q => !q.lev), null, .1), segs = []; for (const [t0, t1] of cut) segs.push([A[0] + vx * t0, A[1] + vz * t0, A[0] + vx * t1, A[1] + vz * t1]);
      if (!rail && cut.length < 4 && l > 3) { let t = 0; for (const [t0, t1] of [...cut, [1, 1]]) { const g = (t0 - t) * l, m0 = (t0 + t) / 2, cxx = A[0] + vx * m0, czz = A[1] + vz * m0; if (t > 0 && t0 < 1 && g > 4.5 && g < 24 && near(cxx, czz).some(q => !minor(q) && !q.lev && q.kind !== 'motorway' && !q.link) && !twin(cxx, czz)) { zeb.push(cxx, czz); /* also those of the next cell, so that the junction does not paint a second one */ const q = strip(A[0] + vx * t, A[1] + vz * t, A[0] + vx * t0, A[1] + vz * t0, 1.5); if (own(cxx, czz)) quad(q, [0, 0, 0, 0], M.ZEBRA, 8, 0, 0, [-1.5, 0, 1.5, 0, 1.5, g, -1.5, g]); } t = t1; } }
      for (const sg of segs) for (const c of clipLine(sg, box)) {
        const m = Math.hypot(c[2] - c[0], c[3] - c[1]); if (m < .01) continue;
        if (cell.hf && !el) { const n = Math.max(1, Math.ceil(m / 4)); for (let k = 0; k < n; k++) { const q = strip(c[0] + (c[2] - c[0]) * k / n, c[1] + (c[3] - c[1]) * k / n, c[0] + (c[2] - c[0]) * (k + 1) / n, c[1] + (c[3] - c[1]) * (k + 1) / n, w), y = [0, 1, 2, 3].map(v => hfAt(q[2 * v], q[2 * v + 1]) + .04); if (Math.min(...y) > WATER_Y) quad(q, y, rail ? M.RAIL : M.PATH, 2, p1, 0, [0, -w, 0, w, 1, w, 1, -w]); } continue; }
        const whole = Math.abs(m - l) < 1e-6, q = whole ? [L[i], L[i + 1], R[i], R[i + 1], R[i + 2], R[i + 3], L[i + 2], L[i + 3]] : strip(c[0], c[1], c[2], c[3], w); quad(q, [el, el, el, el], rail ? M.RAIL : r.side ? M.WALK : M.PATH, 2, r.side ? 0 : p1, 0, [s, -w, s, w, s + m, w, s + m, -w]);
        if (el && r.steel) { steel(c, m, el, w); continue; }
        if (el) { const nx = -(c[3] - c[1]) / m, nz = (c[2] - c[0]) / m; wall(q[0], q[1], q[6], q[7], el + .5, el + .5, el - 1.3, el - 1.3, -nx, -nz, M.CONC); wall(q[2], q[3], q[4], q[5], el + .5, el + .5, el - 1.3, el - 1.3, nx, nz, M.CONC); under(q, el - 1.3, el - 1.3); const n = Math.floor(m / 26); for (let k = 0; k <= n; k++) { const px = c[0] + (c[2] - c[0]) * (k + .5) / (n + 1), pz = c[1] + (c[3] - c[1]) * (k + .5) / (n + 1); if (m > 8 && at(px, pz) !== 2 && at(px, pz) !== 1) boxG(px, pz, .6, .6, Math.atan2(nz, nx), -3, el - 1.3, M.CONC); } }
      } s += l;
    }
  }
  // elevated railway on a riveted steel frame, as over streets and alleys in older American cities
  function steel(c, m, el, w) {
    const ux = (c[2] - c[0]) / m, uz = (c[3] - c[1]) / m, nx = -uz, nz = ux, an = Math.atan2(uz, ux);
    for (const o of [-w - .15, w + .15]) { const ax = c[0] + nx * o, az = c[1] + nz * o, bx = c[2] + nx * o, bz = c[3] + nz * o; for (const s of [-1, 1]) wall(ax + nx * .13 * s, az + nz * .13 * s, bx + nx * .13 * s, bz + nz * .13 * s, el - .12, el - .12, el - 1.15, el - 1.15, nx * s, nz * s, M.STEEL); quad(strip(ax, az, bx, bz, .17), [el - .1, el - .1, el - .1, el - .1], M.STEEL, 0, 0, 0, [0, 0, 0, .3, m, .3, m, 0]); }
    quad([c[0] - nx * w, c[1] - nz * w, c[0] + nx * w, c[1] + nz * w, c[2] + nx * w, c[3] + nz * w, c[2] - nx * w, c[3] - nz * w], [el - .3, el - .3, el - .3, el - .3], M.STEEL, 0, 0, 0, [0, 0, 0, 3, m, 3, m, 0], -1);
    // tie ends and a handrail along both walkways
    for (const s of [-1, 1]) { const o = s * (w + .62), ax = c[0] + nx * o, az = c[1] + nz * o, bx = c[2] + nx * o, bz = c[3] + nz * o; quad(strip(ax - nx * .3 * s, az - nz * .3 * s, bx - nx * .3 * s, bz - nz * .3 * s, .32), [el - .02, el - .02, el - .02, el - .02], M.DECK, 0, 0, 0, [0, 0, 0, .6, m, .6, m, 0]); wall(ax, az, bx, bz, el, el, el - .16, el - .16, nx * s, nz * s, M.DECK); const k0 = g.t[0].length; for (const y of [.55, 1.05]) for (const f of [-1, 1]) wall(ax, az, bx, bz, el + y, el + y, el + y - .06, el + y - .06, nx * f, nz * f, M.STEEL); if (detail) for (let t = 1.7; t < m; t += 3.4) boxG(ax + ux * t, az + uz * t, .04, .04, an, el - .1, el + 1.05, M.STEEL); for (const i of g.t[0].splice(k0)) g.t[9].push(i); /* thin things: see from in geo.js */ }
    // legs: every 14 m, on the first free ground outside the track, which over a street is the pavement on either side: the cross girder reaches from kerb to kerb
    const leg = (t, s) => { for (let o = w + 1.2; o < 13; o += .8) { const x = c[0] + ux * t + nx * o * s, z = c[1] + uz * t + nz * o * s, q = at(x, z); if (q === 255 || q === 1 || q === 4) return null; if (q !== 2 && at(x + nx * 1.6 * s, z + nz * 1.6 * s) !== 2) return [x, z, o]; /* not on a sliver between two carriageways */ } return null; };
    if (m > 5) for (let k = 0, n = Math.max(1, Math.round(m / 14)); k < n; k++) { let t = 0, A = null, B = null, best = 0; for (const e of [0, 2, -2, 4, -4, 6, -6]) { const v = m * (k + .5) / n + e; if (v < .5 || v > m - .5) continue; const a = leg(v, -1), b = leg(v, 1), q = (a ? 1 : 0) + (b ? 1 : 0); if (q > best) { best = q; t = v; A = a; B = b; if (q === 2) break; } }
      if (!best) continue; for (const p of [A, B]) if (p && !posts.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 5)) { posts.push(p); boxG(p[0], p[1], .22, .22, an, 0, el - 1.1, M.STEEL); boxG(p[0], p[1], .45, .45, an, 0, .45, M.CONC); }
      const l = A ? -A[2] - .3 : -w - .4, h = B ? B[2] + .3 : w + .4, o = (l + h) / 2, W2 = h - l > 9 ? .3 : 0; boxG(c[0] + ux * t + nx * o, c[1] + uz * t + nz * o, .24, (h - l) / 2, an, el - 1.8 - W2, el - 1.1, M.STEEL); }
  }
  function under(q, y, y2) { quad(q, [y, y, y2, y2], M.CONC, 0, 0, 0, q, -1); }

  // ---- roads
  yield; for (const r of roads) { yield;
    const p = r.pts, y = r.y, w = r.w / 2, svc = minor(r), lay = svc ? 5 : 6, n = p.length / 2; if (decks.length & 1) decks.push(g.n); if (r.lev) decks.push(g.n); if (r.lev < 0) { tunnel(r); decks.push(g.n); continue; }
    const L = offsetLine(p, -w), R = offsetLine(p, w), acc = [0]; for (let i = 1; i < n; i++) acc.push(acc[i - 1] + Math.hypot(p[2 * i] - p[2 * i - 2], p[2 * i + 1] - p[2 * i - 1]));
    const lanes = clamp(r.lanes, 1, 10), mk = MARK[r.kind] ?? 0, big = r.kind === 'motorway' || r.kind === 'trunk' || r.link, side = svc ? 1 : big ? 2 : 0 /* the same for the joints: one road is one surface */; let stripes = null, cont;
    for (let i = 0; i < n - 1; i++) {
      const a = 2 * i, e = a + 2; if (!own((p[a] + p[e]) / 2, (p[a + 1] + p[e + 1]) / 2)) continue; const ya = y[i], yb = y[i + 1], el = r.lev > 0 || Math.max(ya, yb) > .35, yo = cell.hf && !el ? Math.max(0, hfAt((p[a] + p[e]) / 2, (p[a + 1] + p[e + 1]) / 2)) : 0;
      quad([L[a], L[a + 1], R[a], R[a + 1], R[e], R[e + 1], L[e], L[e + 1]], [ya + yo, ya + yo, yb + yo, yb + yo], M.ASPHALT, lay, lanes, side, [acc[i], -w, acc[i], w, acc[i + 1], w, acc[i + 1], -w]);
      if (el) {
        const dx = p[e] - p[a], dz = p[e + 1] - p[a + 1], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l, br = r.lev > 0, th = br ? 1.05 : 0, q = .3, A = [L[a] - nx * q, L[a + 1] - nz * q, L[e] - nx * q, L[e + 1] - nz * q], B = [R[a] + nx * q, R[a + 1] + nz * q, R[e] + nx * q, R[e + 1] + nz * q], la = br ? ya - th : -.2, lb = br ? yb - th : -.2;
        wall(A[0], A[1], A[2], A[3], ya, yb, la, lb, -nx, -nz, M.CONC, 1); wall(B[0], B[1], B[2], B[3], ya, yb, la, lb, nx, nz, M.CONC, 1);
        for (const [o, k] of [[A, L], [B, R]]) quad([o[0], o[1], k[a], k[a + 1], k[e], k[e + 1], o[2], o[3]], [ya, ya, yb, yb], M.CONC, 0, 1, 0, [0, 0, 0, .3, l, .3, l, 0]);
        if (br) { under([A[0], A[1], B[0], B[1], B[2], B[3], A[2], A[3]], la, lb);
          if (Math.floor(acc[i] / 28) !== Math.floor(acc[i + 1] / 28)) { const mx = (p[a] + p[e]) / 2, mz = (p[a + 1] + p[e + 1]) / 2, ym = (la + lb) / 2, wet = !T.solved.isLand(mx, mz); if (ym > (wet ? -.6 : 2.2)) { const an = Math.atan2(nz, nx); let any = false; for (const o of w > 6 ? [-w * .55, w * .55] : [0]) { const cx = mx + nx * o, cz = mz + nz * o; let ok = true; for (const s of near(cx, cz)) if (s !== r && s.lev >= 0) for (let k = 0; k + 3 < s.pts.length && ok; k += 2) if (ya - s.y[k / 2] > 2 && segDist(cx, cz, s.pts[k], s.pts[k + 1], s.pts[k + 2], s.pts[k + 3]) < s.w / 2 + 1) ok = false; if (ok) { boxG(cx, cz, .7, .7, an, -4, ym + .1, M.CONC); any = true; } } if (any) boxG(mx, mz, w * .9, .85, an, ym - .8, ym + .02, M.CONC); } }
        }
      }
      if (mk || big) {
        if (!stripes) {
          stripes = []; const [pl, pr] = r.parking || [0, 0], iw = r.w - pl - pr, lw = iw / lanes, mid = (pl - pr) / 2, wi = iw / 2;
          if (r.oneway || r.link) { if (iw > 5.5) for (let k = 1; k < lanes; k++) stripes.push([-w + pl + lw * k, M.DASH, .13]); if (big || mk > 2) { const o = (r.oneway < 0 ? 1 : -1) * (w - .3); stripes.push([o, M.YELLOW, .13], [-o, M.WHITE, .13]); } }
          else { stripes.push([mid - .14, M.YELLOW, .11], [mid + .14, M.YELLOW, .11]); const half = Math.floor(lanes / 2); for (let k = 1; k < half; k++) stripes.push([mid + wi * k / half, M.DASH, .13], [mid - wi * k / half, M.DASH, .13]); if (mk > 2) stripes.push([mid + wi - .25, M.WHITE, .11], [mid + .25 - wi, M.WHITE, .11]); }
          stripes = stripes.map(s => [...s, offsetLine(p, s[0])]);
          const ends = [[p[0], p[1], p[2] - p[0], p[3] - p[1]], [p[2 * n - 2], p[2 * n - 1], p[2 * n - 2] - p[2 * n - 4], p[2 * n - 1] - p[2 * n - 3]]];
          cont = s => { const q = s.pts, m = q.length; for (const [px, pz, dx, dz] of ends) for (const [k, qx, qz] of [[0, q[2] - q[0], q[3] - q[1]], [m - 2, q[m - 2] - q[m - 4], q[m - 1] - q[m - 3]]]) if (Math.abs(q[k] - px) < 1 && Math.abs(q[k + 1] - pz) < 1 && Math.abs(dx * qx + dz * qz) / (Math.hypot(dx, dz) * Math.hypot(qx, qz) || 1) > .88) return true; return false; }; // the next piece of the same carriageway
        }
        const cross = near((p[a] + p[e]) / 2, (p[a + 1] + p[e + 1]) / 2).filter(s => s !== r && !minor(s) && !cont(s)), pad = big || r.lev ? .1 : 5.6;
        for (const [, mat, hw, l] of stripes) for (const [t0, t1] of outside(l[a], l[a + 1], l[e], l[e + 1], (ya + yb) / 2, cross, r, pad)) { const Xx = t => l[a] + (l[e] - l[a]) * t, Zz = t => l[a + 1] + (l[e + 1] - l[a + 1]) * t, s0 = acc[i] + (acc[i + 1] - acc[i]) * t0, s1 = acc[i] + (acc[i + 1] - acc[i]) * t1, y0 = ya + (yb - ya) * t0 + yo, y1 = ya + (yb - ya) * t1 + yo; quad(strip(Xx(t0), Zz(t0), Xx(t1), Zz(t1), hw), [y0, y0, y1, y1], mat, 8, 0, 0, [s0, -hw, s0, hw, s1, hw, s1, -hw]); }
      }
    }
    for (const [k, e] of [[0, 1], [n - 1, n - 2]]) if (r.deg[k] > 1 && own(p[2 * k], p[2 * k + 1])) { // round caps fill the joints
      const an = Math.atan2(p[2 * k + 1] - p[2 * e + 1], p[2 * k] - p[2 * e]), yo = cell.hf && y[k] < .35 ? Math.max(0, hfAt(p[2 * k], p[2 * k + 1])) : 0, c = gv(p[2 * k], y[k] + yo, p[2 * k + 1], acc[k], 0, M.ASPHALT, lay, lanes, side), N = svc ? 5 : 8; for (let j = 0; j <= N; j++) { const t = an - Math.PI / 2 + Math.PI * j / N; gv(p[2 * k] + Math.cos(t) * w, y[k] + yo, p[2 * k + 1] + Math.sin(t) * w, acc[k], 0, M.ASPHALT, lay, lanes, side); if (j) g.t[lay].push(c, c + 1 + j, c + j); }
    }
  }
  function tunnel(r) { const p = r.pts, w = r.w / 2 + .5, L = offsetLine(p, -w), R = offsetLine(p, w); for (let i = 0; i + 3 < p.length; i += 2) { const e = i + 2; if (!own((p[i] + p[e]) / 2, (p[i + 1] + p[e + 1]) / 2)) continue; const ya = r.y[i / 2], yb = r.y[i / 2 + 1], dx = p[e] - p[i], dz = p[e + 1] - p[i + 1], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l, q = [L[i], L[i + 1], R[i], R[i + 1], R[e], R[e + 1], L[e], L[e + 1]], ha = Math.min(-.1, ya + 5), hb = Math.min(-.1, yb + 5); quad(q, [ya, ya, yb, yb], M.ASPHALT, 6, 2, 0, [0, -w, 0, w, l, w, l, -w]); if (Math.max(ya, yb) < -.3) { wall(q[0], q[1], q[6], q[7], ha, hb, ya, yb, nx, nz, M.CONC, 2); wall(q[2], q[3], q[4], q[5], ha, hb, ya, yb, -nx, -nz, M.CONC, 2); under(q, ha, hb); } } }
  if (decks.length & 1) decks.push(g.n); decks.push(g.n);
  yield; for (const q of T.parapets) if (own((q[0] + q[3]) / 2, (q[2] + q[5]) / 2)) { const dx = q[3] - q[0], dz = q[5] - q[2], l = Math.hypot(dx, dz) || 1, nx = -dz / l * .14, nz = dx / l * .14, h = .92; for (const o of [1, -1]) wall(q[0] + nx * o, q[2] + nz * o, q[3] + nx * o, q[5] + nz * o, q[1] + h, q[4] + h, q[1] - .05, q[4] - .05, nx / .14 * o, nz / .14 * o, M.CONC, 3); quad([q[0] - nx, q[2] - nz, q[0] + nx, q[2] + nz, q[3] + nx, q[5] + nz, q[3] - nx, q[5] - nz], [q[1] + h, q[1] + h, q[4] + h, q[4] + h], M.CONC, 0, 3, 0, [0, 0, 0, .3, l, .3, l, 0]); }
  decks.push(g.n);
  // sidewalks: a slab with kerb faces
  yield; for (let i = 0, A = T.walks; i < A.length; i += 8) { yield;
    let ax = A[i], az = A[i + 1], ya = A[i + 2], bx = A[i + 3], bz = A[i + 4], yb = A[i + 5]; const w = A[i + 6], sd = A[i + 7]; if (!own((ax + bx) / 2, (az + bz) / 2)) continue; const l = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / l, uz = (bz - az) / l, nx = -uz, nz = ux; ax -= ux * .12; az -= uz * .12; bx += ux * .12; bz += uz * .12; if (cell.hf) { const o = Math.max(0, hfAt((ax + bx) / 2, (az + bz) / 2)); ya += o; yb += o; }
    const q = strip(ax, az, bx, bz, w); quad(q, [ya, ya, yb, yb], M.WALK, 7, dist === D.DECO ? 1 : dist === D.DOWNTOWN ? 2 : 0, 0, [0, -w * sd, 0, w * sd, l, w * sd, l, -w * sd]);
    wall(q[0], q[1], q[6], q[7], ya, yb, ya - KERB, yb - KERB, -nx, -nz, M.KERB); wall(q[2], q[3], q[4], q[5], ya, yb, ya - KERB, yb - KERB, nx, nz, M.KERB); wall(q[0], q[1], q[2], q[3], ya, ya, ya - KERB, ya - KERB, -ux, -uz, M.KERB); wall(q[4], q[5], q[6], q[7], yb, yb, yb - KERB, yb - KERB, ux, uz, M.KERB);
  }
  // junctions: crosswalks, stop lines, signal masts
  const sigPts = T.signals ? T.signals.filter(s => hit([s.x, s.z, s.x, s.z], box, 40)) : []; if (!T.signals) for (const t of around) for (const s of t.signals) if (hit([s.x, s.z, s.x, s.z], box, 40)) sigPts.push(s);
  const remaining = (p, k, dir) => { let s = 0; for (let i = k; dir > 0 ? i < p.length / 2 - 1 : i > 0; i += dir) { s += Math.hypot(p[2 * (i + dir)] - p[2 * i], p[2 * (i + dir) + 1] - p[2 * i + 1]); if (s > 60) break; } return s; };
  const onRoad = (x, z) => { for (const t of around) for (const r of t.roads) { if (r.bridge || r.tunnel || r.kind === 'service' && r.w < 3) continue; const p = r.pts, e = r.box; if (e && (x < e[0] - 14 || x > e[2] + 14 || z < e[1] - 14 || z > e[3] + 14)) continue; for (let i = 0; i + 3 < p.length; i += 2) if (segDist(x, z, p[i], p[i + 1], p[i + 2], p[i + 3]) < r.w / 2 + .35) return true; } return false; };
  yield; for (const J of T.solved.joints) { yield;
    if (!own(J.x, J.z)) continue; const lit = sigPts.some(s => Math.hypot(s.x - J.x, s.z - J.z) < 26); let main = 0; for (const [r] of J.arms) main = Math.max(main, MARK[r.kind] ?? 0); const walky = [D.DECO, D.DOWNTOWN, D.ARTS, D.EDGE, D.FLATS].includes(dist); if (!lit && !(walky && main > 1)) continue;
    for (const [r, k, dir] of J.arms) {
      const p = r.pts, n = p.length / 2, kn = clamp(k + dir * 2, 0, n - 1); let dx = p[2 * kn] - J.x, dz = p[2 * kn + 1] - J.z; const l = Math.hypot(dx, dz); if (l < 9 || r.y[k] > .3) continue; dx /= l; dz /= l;
      let c = 1.5; for (const [o, ok, od] of J.arms) { if (o === r && od === dir) continue; const kk = clamp(ok + od, 0, o.pts.length / 2 - 1), ex = o.pts[2 * kk] - J.x, ez = o.pts[2 * kk + 1] - J.z, s = Math.abs(ex * dz - ez * dx) / (Math.hypot(ex, ez) || 1); if (s > .35) c = Math.max(c, o.w / 2 / s); } c = Math.min(c, 22); if (remaining(p, k, dir) < c + 9) continue;
      const nx = -dz, nz = dx, w = r.w / 2 - .25, band = (s0, s1, mat, wa, wb) => quad([J.x + dx * s0 + nx * wa, J.z + dz * s0 + nz * wa, J.x + dx * s0 + nx * wb, J.z + dz * s0 + nz * wb, J.x + dx * s1 + nx * wb, J.z + dz * s1 + nz * wb, J.x + dx * s1 + nx * wa, J.z + dz * s1 + nz * wa], [0, 0, 0, 0], mat, 8, 0, 0, [s0, wa, s0, wb, s1, wb, s1, wa]);
      { const zx = J.x + dx * (c + 2.6), zz = J.z + dz * (c + 2.6); let dup = false; for (let q = 0; q < zeb.length; q += 2) if (Math.hypot(zeb[q] - zx, zeb[q + 1] - zz) < Math.max(9, w + 5)) dup = true; if (!dup) band(c + 1.1, c + 4.1, M.ZEBRA, -w, w); } if (!lit || r.oneway && r.oneway * dir > 0) continue;
      band(c + 5, c + 5.45, M.WHITE, -w, r.oneway ? w : -.1); // traffic arrives travelling (-dx,-dz); its right-hand side is (dz,-dx) = -n
      // the post stands on the driver's side: beyond the junction on a mast, or beside the stop line in Europe; moved out until it is off every carriageway
      const eur = LK && (LK.eu || LK.uk || !LK.na && !LK.ea), sd = LK?.left ? -1 : 1, reach = clamp(r.w * (r.oneway ? .8 : .45) + 1.3, 3.5, 12), hd = Math.atan2(-dx, dz), ds = eur ? c + 4.9 : -(c + 1.4); let px, pz, out, side = sd, clear = false;
      // the usual corner first, then the other side of the street, then the corners on this side of the junction: where none is free, the lights hang without a post of ours
      for (const [d2, s2] of [[ds, sd], [ds, -sd], [c + 1, sd], [c + 1, -sd]]) { out = r.w / 2 + (eur ? .7 : 1.3); for (let g = 0; g < 4 && !clear; g++, out += .9) { px = J.x + dx * d2 - nx * out * s2; pz = J.z + dz * d2 - nz * out * s2; clear = street(px, pz) && !onRoad(px, pz); side = s2; if (clear) { out -= .9; } } if (clear) break; }
      if (!clear) { out = r.w / 2 + 1.3; px = J.x + dx * ds - nx * out * sd; pz = J.z + dz * ds - nz * out * sd; }
      sigs.push(px, pz, hd, reach, J.x + dx * (c + 5), J.z + dz * (c + 5)); if (clear) props.push(px, 0, pz, hd, eur ? 1 : side * (reach + out - r.w / 2 - 1.3) / 6, eur ? P.SIGNAL_POST : LK?.ea ? P.SIGNAL_ARM : P.SIGNAL, 0);
    }
  }

  const walls = []; yield; for (const q of blds) { yield; const s = [b.n, 0, d.n, 0, signs.length, 0, lamps.length, 0, footOf(q), walls.length, 0]; try { building(q, b, detail ? d : null, { dist: district(q.cx, q.cz), T, lamps, signs, texts, props, trees, at, walls }); } catch (e) { console.error('building ' + q.id, e); if (!globalThis.document && !globalThis.WorkerGlobalScope) throw e; } /* one bad building must not empty the block; under Node it still fails the test */ s[1] = b.n; s[3] = d.n; s[5] = signs.length; s[7] = lamps.length; s[10] = walls.length; spans.push(s); }
  yield; for (const t of around) for (const p of t.rest || []) if (p.t === 'gas') yield* forecourt(p.x, p.z, p.name); for (const q of blds) if (q.use?.type === 'gas') yield* forecourt(...(q.use.gas || [q.cx, q.cz]), q.use.name);

  /** Petrol station: canopy with pumps on the nearest free ground beside the road, and a name board at the kerb. */
  function* forecourt(x, z, name) {
    if (!own(x, z)) return; let roof = null, rd = 45; for (const t of around) for (const q of t.buildings) if (q.use?.type === 'canopy' && q.use.gas) { const m = Math.hypot(q.cx - x, q.cz - z); if (m < rd) { rd = m; roof = q; } } let bd = 60, rr = null; for (const r of near(x, z)) if (!r.lev && r.kind !== 'service') for (let i = 0; i + 3 < r.pts.length; i += 2) { const dx = r.pts[i + 2] - r.pts[i], dz = r.pts[i + 3] - r.pts[i + 1], l = Math.hypot(dx, dz) || 1, t = clamp(((x - r.pts[i]) * dx + (z - r.pts[i + 1]) * dz) / l / l, 0, 1), px = r.pts[i] + dx * t, pz = r.pts[i + 1] + dz * t, m = Math.hypot(px - x, pz - z); if (m < bd) { bd = m; rr = { px, pz, ux: dx / l, uz: dz / l, w: r.w }; } }
    if (!rr) return; const { ux, uz } = rr, onStreet = (a, e) => near(a, e).some(r => { if (r.lev || r.kind === 'service') return false; for (let i = 0; i + 3 < r.pts.length; i += 2) if (segDist(a, e, r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3]) < r.w / 2) return true; return false; }); let bs = 1e9, B = null, h = Math.atan2(ux, -uz), ok2 = (cx, cz) => { let n = 0; for (let a = -7; a <= 7; a += 2) for (let e = -4.5; e <= 4.5; e += 1.5) { const o = at(cx + ux * a - uz * e, cz + uz * a + ux * e); if (o === 1 || o === 4 || o === 255) return 99; if (o === 2) n += onStreet(cx + ux * a - uz * e, cz + uz * a + ux * e) ? 9 : 0; else if (o === 3) n++; } return n; };
    if (!roof) for (let a = -24; a <= 24; a += 2) { yield; for (let e = -24; e <= 24; e += 2) { const cx = x + a, cz = z + e, n = ok2(cx, cz), s = n * 4 + Math.hypot(a, e) + Math.hypot(cx - rr.px, cz - rr.pz) * .4; if (n < 9 && s < bs) { bs = s; B = [cx, cz]; } } }
    if (roof) { B = [roof.cx, roof.cz]; const r = roof.rings[0]; let l = 0; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, dx = r[j] - r[i], dz = r[j + 1] - r[i + 1], m = Math.hypot(dx, dz); if (m > l) { l = m; h = Math.atan2(dx, -dz); } } }
    if (!B) return; for (let i = 0; i < props.length; i += 7) if ((props[i + 5] === P.CANOPY || props[i + 5] === P.PUMPS) && Math.hypot(props[i] - B[0], props[i + 2] - B[1]) < 24) return; props.push(B[0], 0, B[1], h, 1, roof ? P.PUMPS : P.CANOPY, hash1(x * 7 | 0) * 255 | 0); lamps.push(B[0], 4.2, B[1], .95, .98, 1.05, 16, 1);
    const sd = Math.sign((B[0] - rr.px) * -uz + (B[1] - rr.pz) * ux) || 1, off = rr.w / 2 + 3; let tx = rr.px - uz * sd * off + ux * 9, tz = rr.pz + ux * sd * off + uz * 9; const o = at(tx, tz); if (o === 1 || o === 2 || o === 255) { tx -= ux * 18; tz -= uz * 18; } if (at(tx, tz) !== 1 && at(tx, tz) !== 2 && at(tx, tz) !== 255) { props.push(tx, 0, tz, Math.atan2(ux, -uz), 1, P.TOTEM, 0); signs.push(tx + ux * .21, 4.7, tz + uz * .21, Math.atan2(ux, -uz), 1.9, .8, 0xb02a24, 0xfaf6ec, 5); texts.push(name || '\u0001pump'); signs.push(tx + ux * .21, 3.6, tz + uz * .21, Math.atan2(ux, -uz), 1.1, 1.1, -1, 0xfaf6ec, 5); texts.push('\u0001pump'); }
  }
  // ---- street furniture and planting
  const lampAt = (x, z, h, deco, y = 0) => { props.push(x, y, z, h, 1, deco ? P.DECOLAMP : P.LAMP, rnd() * 255 | 0); if (deco) lamps.push(x, y + 4.1, z, 1.0, .74, .45, 10, 0); else lamps.push(x + Math.sin(h) * 2.1, y + 8.1, z - Math.cos(h) * 2.1, 1.0, .80, .56, 17, 0); };
  yield; for (const t of around) for (const l of t.lamps) if (own(l.x, l.z) && at(l.x, l.z) !== 1 && at(l.x, l.z) !== 2) { let h = 0, m = 40; for (const r of near(l.x, l.z)) for (let i = 0; i + 3 < r.pts.length; i += 2) { const ax = r.pts[i], az = r.pts[i + 1], dx = r.pts[i + 2] - ax, dz = r.pts[i + 3] - az, tt = clamp(((l.x - ax) * dx + (l.z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1), ex = ax + dx * tt - l.x, ez = az + dz * tt - l.z, e = Math.hypot(ex, ez); if (e < m) { m = e; h = Math.atan2(ex, -ez); } } lampAt(l.x, l.z, h, m > 14); }
  yield; for (const r of roads) { yield;
    if (r.lev < 0) continue; const el = r.lev > 0, st = !el && !r.link && !minor(r) && r.kind !== 'motorway', hw = r.kind === 'motorway' || r.kind === 'trunk' || el; if (!st && !hw) continue;
    const p = r.pts, dd = district(p[0], p[1]), palmy = [D.DECO, D.BEACHN, D.DOWNTOWN, D.EDGE, D.ISLAND].includes(dd) || r.kind === 'primary' || r.kind === 'secondary', deco = dd === D.DECO && r.kind !== 'primary' && !el, gap = deco ? 24 : r.kind === 'residential' ? 44 : 34, tg = LK && LK.climate < 4 ? dd === D.DOWNTOWN ? 14 : 9 : palmy ? 11 : 15; let s = hash1(r.id) * 20;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l = Math.hypot(dx, dz); if (l < .1) continue; const ux = dx / l, uz = dz / l;
      for (let q = Math.ceil(s) - s; q < l; q++) {
        const c = Math.round(s + q), x = p[i] + ux * q, z = p[i + 1] + uz * q; if (!own(x, z)) continue; const y = r.y[i / 2] + (r.y[i / 2 + 1] - r.y[i / 2]) * q / l;
        for (const sd of [-1, 1]) {
          const nx = -uz * sd, nz = ux * sd, off = r.w / 2, ww = walkWidth(r, dd, sd), vg = r.verge?.[sd > 0 ? 1 : 0] || 0, hd = Math.atan2(-nx, nz);
          if (c % gap === (sd > 0 ? 0 : gap >> 1) && (r.kind !== 'residential' || sd > 0 || deco)) { const X = x + nx * (off + (el ? .12 : .55)), Z = z + nz * (off + (el ? .12 : .55)), o = at(X, Z); if (el || y > .35 || (o === 3 || o === 0 || o === 8) && street(X, Z)) lampAt(X, Z, hd, deco, y); }
          if (!st || y > .3) continue; const in2 = vg > .8 ? Math.min(vg / 2, 2) : ww > 2.2 ? .9 : ww + 1.2, X = x + nx * (off + in2), Z = z + nz * (off + in2), h = hash1(r.id * 31 + c * 7 + sd), o = at(X, Z);
          if (!T.known?.trees && c % tg === (sd > 0 ? 5 : 3)) { const g0 = c % gap; if (h < (LK ? LK.climate > 3 ? .3 : LK.region === 'tokyo' && r.kind === 'residential' ? .1 : LK.region === 'uk' && r.kind === 'residential' ? .3 : dd === D.DOWNTOWN ? .5 : .74 : palmy ? .82 : .5) && (o === 3 || o === 0 || o === 8) && Math.min(g0, gap - g0) > 1.5) trees.push(X, 0, Z, h * 40, .8 + .45 * hash1(c + r.id), LK ? species(hash1(r.id * 3), true) : dd === D.DECO || dd === D.BEACHN ? TREE.COCO : palmy ? (hash1(r.id) < .5 ? TREE.ROYAL : TREE.SABAL) : h < .32 ? TREE.OAK : TREE.SABAL, h * 977 % 1); continue; }
          if (ww > 1.6 && o === 3) { const k = c % 97; let t = -1, y2 = .4; if (k === 20 && h < .5) { t = P.HYDRANT; y2 = 0; } else if (k === 40 && h < .7) t = P.BENCH; else if (k === 43 && h < .8) { t = P.BIN; y2 = 0; } else if (k === 62 && h < .35 && ww > 2.2) { t = P.NEWS; y2 = 0; } else if (k === 75 && h < .3 && r.kind !== 'residential') { t = P.SHELTER; y2 = .7; } else if (k % 24 === 9 && dd === D.DOWNTOWN && h < .4) { t = P.PLANTER; y2 = 0; } if (t >= 0 && street(X + nx * y2, Z + nz * y2)) props.push(X + nx * y2, KERB, Z + nz * y2, hd, 1, t, h * 255 | 0); }
          if (ww && c % 41 === 11 && sd > 0 && r.kind === 'residential' && [...(LK?.region === 'tokyo' ? [D.FLATS] : []), D.HAVANA, D.HOUSES, D.INDUSTRY, D.LITTLEHAITI, D.ARTS].includes(dd)) { const X2 = x + nx * (off + ww + .4), Z2 = z + nz * (off + ww + .4), v = at(X2, Z2); if ((v === 0 || v === 3 || v === 8) && street(X2, Z2)) props.push(X2, 0, Z2, Math.atan2(ux, -uz), 1, P.POLE, 0); }
        }
      } s += l;
    }
  }
  // trees on the map stand where they are mapped; measured ones fill in between, but never on fields, courts, sand, paths or parked cars
  const map = new Map(), near4 = (x, z) => { const i = Math.floor(x / 4), j = Math.floor(z / 4); for (let a = -1; a <= 1; a++) for (let e = -1; e <= 1; e++) for (const q of map.get((i + a) * 65536 + j + e) || []) if (Math.hypot(q.x - x, q.z - z) < 4) return true; return false; };
  yield; for (const t of around) if (t.mapped) for (const q of t.trees) if (own(q.x, q.z)) { const o = at(q.x, q.z); if (o === 1 || o === 2 || o === 4) continue; const k = Math.floor(q.x / 4) * 65536 + Math.floor(q.z / 4); if (map.has(k)) map.get(k).push(q); else map.set(k, [q]); const h = hash1(q.x * 13 + q.z * 7 | 0), t = q.kind === 1 ? TREE.PINE : q.kind === 2 ? h < .6 ? TREE.SABAL : TREE.ROYAL : LK ? species(h * .88) : TREE.OAK, H = { [TREE.PINE]: 10, [TREE.SABAL]: 6.6, [TREE.ROYAL]: 13, [TREE.ELM]: 10, [TREE.OAK]: 7.2 }[t] || 8; trees.push(q.x, 0, q.z, h * 40, clamp(q.h ? q.h / H : .75 + h * .5, .3, 2.6), t, h); }
  const TR = T.known?.trees, edges = [], ovals = []; for (const t of around) for (const f of t.fields || []) if ((f.kind === 'pitch' || f.kind === 'track') && f.rings[0]) { const q = ringBox(f.rings[0]); if (!hit(q, box, 6)) continue; edges.push(f.rings[0]); if (f.kind === 'track') ovals.push(f.rings[0]); }
  const mast = (x, z) => { let by = 0; for (const r of edges) { for (let i = 0, n = r.length; i < n; i += 2) { const a = r[i], b = r[i + 1], u = r[(i + 2) % n] - a, v = r[(i + 3) % n] - b, k = clamp(((x - a) * u + (z - b) * v) / (u * u + v * v || 1), 0, 1); if (Math.hypot(a + u * k - x, b + v * k - z) < 5) { by++; break; } } } if (!by) return false; if (by > 1) return true; let n = 0; for (let i = 0; i + 4 < TR.length; i += 5) if (Math.hypot(TR[i] - x, TR[i + 1] - z) < 11) n++; return n < 3; }; // alone at the edge of a field, or in the gap between two: a floodlight, not a tree
  if (TR) for (let i = 0; i + 4 < TR.length; i += 5) { // seen from the air
    const x = TR[i], z = TR[i + 1], H = TR[i + 2], R = TR[i + 3], o = own(x, z) ? at(x, z) : 1; if (o === 1 || o === 2 || o > 3 && o < 8 || !(H > 1.2) || map.size && near4(x, z) || edges.length && mast(x, z)) continue; const h = hash1(x * 13 + z * 7 | 0), t = H < 2.4 ? TREE.BUSH : TR[i + 4] === 1 ? TREE.PINE : TR[i + 4] === 2 && LK && LK.climate < 2 ? (h < .6 ? TREE.SABAL : TREE.ROYAL) : H > R * 2.7 ? TREE.ELM : TREE.OAK, N = { [TREE.BUSH]: [1.4, 1], [TREE.PINE]: [10, 2.6], [TREE.SABAL]: [6.6, 2], [TREE.ROYAL]: [13, 3], [TREE.ELM]: [10, 3.5], [TREE.OAK]: [7.2, 3.5] }[t]; trees.push(x, 0, z, h * 40, clamp(.5 * H / N[0] + .5 * R / N[1], .45, 2.6), t, h);
  }
  /** Where a tree stands the photo shows leaves, not ground */
  const crowned = () => { const over = o => o | WHAT.CROWN; if (TR) for (let i = 0; i + 4 < TR.length; i += 5) if (TR[i + 2] > 1.2) what.disc(TR[i], TR[i + 1], TR[i + 3] * 1.15 + .3, over); for (const t of around) if (t.mapped) for (const q of t.trees) what.disc(q.x, q.z, clamp((q.h || 8) * .35, 1.5, 5), over); return what.a; };
  const graves = lus.filter(u => u[0].kind === 'cemetery'), made = !T.tile?.mapped || T.tile.trees.length <= 120; // where people mapped the trees of a district, an open lawn is open: nothing is made up there, except under the old trees of a cemetery
  yield; if (!TR) for (const t of around) if (!t.mapped) for (const q of t.trees) if (own(q.x, q.z)) { const o = at(q.x, q.z); if (o === 1 || o === 2 || o === 4) continue; const h = hash1(q.x * 13 + q.z * 7 | 0); trees.push(q.x, 0, q.z, h * 40, .8 + h * .5, LK ? species(h) : [D.DECO, D.BEACHN, D.DOWNTOWN].includes(dist) ? (h < .7 ? TREE.COCO : TREE.ROYAL) : h < .5 ? TREE.OAK : h < .75 ? TREE.SABAL : TREE.COCO, h); }
  const dens = [1, .5, .22, .4, .22, .7, .8, .25, .8, .1, 1.25, 1.5, .55][dist] * 300, golf = lus.some(u => /golf|fairway/.test(u[0].kind)); // gardens, parks, woods
  yield; for (let k = 0; k < 1400; k++) { yield;
    const x = x0 + W * rnd(), z = z0 + H * rnd(), o = at(x, z), h = rnd(), sc = .7 + rnd() * .6; if (TR) break; if (o === 9) { trees.push(x, cell.hf ? hfAt(x, z) : 0, z, h * 40, sc, LK ? h < .8 ? species(h) : TREE.BUSH : h < .6 ? TREE.OAK : h < .8 ? TREE.BUSH : TREE.SABAL, h); continue; }
    if (o !== 0 && (o !== 8 || T.tile?.mapped && (k > 60 || !made && !graves.some(u => inPoly(u[1], x, z)))) || k > (o === 8 ? golf ? 420 : 640 : dens)) continue; if (!free(x + 2, z) || !free(x - 2, z) || !free(x, z + 2) || !free(x, z - 2)) { if (o === 0 && h < .7) trees.push(x, 0, z, h * 40, .6 + h, TREE.BUSH, h); continue; }
    if (o === 8 && edges.length && (![[5, 0], [-5, 0], [0, 5], [0, -5]].every(([a, b]) => { const v = at(x + a, z + b); return v === 8 || v === 9 || v === 255; }) || ovals.some(r => inPoly([r], x, z)))) continue;
    trees.push(x, 0, z, h * 40, sc, LK ? h < .55 ? species(h / .55) : TREE.BUSH : h < .34 ? TREE.OAK : h < .5 ? TREE.COCO : h < .66 ? TREE.SABAL : h < .72 ? TREE.ROYAL : TREE.BUSH, rnd());
  }
  if (cell.hf) { // beach life
    for (let j = 0; j < 26; j++) for (let i = 0; i < 26; i++) { const x = x0 + W * (i + .2 + .6 * rnd()) / 26, z = z0 + H * (j + .2 + .6 * rnd()) / 26; if (at(x, z) !== 6) continue; const y = hfAt(x, z); if (y > -.75 && y < .45 && rnd() < .42) props.push(x, y, z, Math.PI / 2 + (rnd() - .5) * .5, 1, P.UMBRELLA, rnd() * 255 | 0); }
    const zt = Math.ceil(z0 / 330) * 330; if (zt < z1) for (let i = 1; i < 120; i++) { const x = x1 - W * i / 120; if (at(x, zt) === 6 && hfAt(x, zt) > -.35) { props.push(x, hfAt(x, zt), zt, Math.PI / 2, 1, P.TOWER, hash1(zt | 0) * 255 | 0); break; } }
  }
  if (dist === D.PORT) for (let j = 0; j < 80; j++) for (let i = 0; i < 16; i++) { const gz = Math.floor(z0 / 3.1) + j, gx = Math.floor(x0 / 13.4) + i, x = (gx + .5) * 13.4, z = (gz + .5) * 3.1; if (x < x0 || x >= x1 || z < z0 || z >= z1 || gz % 9 === 0 || gz % 9 === 1 || gx % 6 === 0 || hash1((gz / 9 | 0) * 31 + (gx / 6 | 0) * 7) < .38) continue; let ok = hash1(gx * 97 + gz) < .93; for (const [a, e] of [[-6.5, 0], [6.5, 0], [0, -1.5], [0, 1.5], [0, 0]]) { const o = at(x + a, z + e); if (o !== 0 && o !== 5) ok = false; } if (ok) props.push(x, 0, z, Math.PI / 2, 1, P.BOX, hash1(gx * 13 + gz * 57) * 255 | 0); }
  yield* liftCell(T, box, cell.cx, cell.cy, { g, b, d, trees, props, lamps, signs, walls, spans, decks });
  return { cx: cell.cx, cy: cell.cy, box, ground: g.done(false, !!cell.hf), build: b.done(true), detail: d.done(true), trees: Float32Array.from(trees), props: Float32Array.from(props), signs: Float64Array.from(signs), walls: Float64Array.from(walls), texts, lamps: Float32Array.from(lamps), stalls: Float32Array.from(stalls), what: squeeze(crowned()), sigs: Float32Array.from(sigs) };
}
export const buildCellMesh = (...a) => drain(buildCellMeshG(...a));

/** Whole-city backdrop: land, large landuse, main roads and tall buildings from coarse tiles. */
export function* buildFarG(tiles, box, { low = true, tallFrom = 0, drop = 0 } = {}) {
  const g = new Geo(8000), b = new Geo(16000), own = [], FL = { field: M.FAIR, park: M.PARK, grass: M.PARK, golf: M.FAIR, beach: M.SAND, sand: M.SAND, wood: M.WOOD, forest: M.WOOD, scrub: M.WOOD, cemetery: M.PARK, airport: M.PARK };
  const put = (rings, mat, lay, y) => { const f = [], hs = []; for (const r of rings) { if (f.length) hs.push(f.length / 2); for (const v of r) f.push(v); } const t = earcut(f, hs.length ? hs : null), s = g.n; for (let i = 0; i < f.length; i += 2) g.v(f[i], y, f[i + 1], 0, 1, 0, f[i], f[i + 1], mat, lay, 110, 0); for (let i = 0; i < t.length; i += 3) { const a = t[i], e = t[i + 1], k = t[i + 2]; if ((f[2 * e] - f[2 * a]) * (f[2 * k + 1] - f[2 * a + 1]) - (f[2 * e + 1] - f[2 * a + 1]) * (f[2 * k] - f[2 * a]) > 0) g.t[lay].push(s + a, s + k, s + e); else g.t[lay].push(s + a, s + e, s + k); } };
  let tall = 0; yield; for (const t of tiles) { yield;
    for (const p of t.earth) put(p.rings, M.LAND, 0, -.06 - drop); for (const p of t.water) if (p.kind !== 'ocean' && Math.abs(ringArea(p.rings[0])) > 3000) put(p.rings, M.CANAL, 3, (tallFrom ? pondOf(p) : 0) + (t.live ? WATER_Y - .12 : -.05));
    for (const p of t.landuse) if (FL[p.kind] !== undefined && Math.abs(ringArea(p.rings[0])) > 9000) put(p.rings, FL[p.kind], 1, -.05 - drop);
    for (const r of t.roads) { if (!/motorway|trunk|primary|secondary|tertiary/.test(r.kind) || r.tunnel) continue; const w = Math.max(r.w / 2, 4), L = offsetLine(r.pts, -w), R = offsetLine(r.pts, w), y = r.bridge ? 5 * r.bridge : 0; for (let i = 0; i + 3 < r.pts.length; i += 2) { const s = g.n, q = [L[i], L[i + 1], R[i], R[i + 1], R[i + 2], R[i + 3], L[i + 2], L[i + 3]]; for (let k = 0; k < 4; k++) g.v(q[2 * k], y, q[2 * k + 1], 0, 1, 0, q[2 * k], q[2 * k + 1], M.ASPHALT, 5, 2, 1); g.t[5].push(s, s + 2, s + 1, s, s + 3, s + 2); } }
    if (!tallFrom) for (const q of t.buildings) { const s = b.n; building(q, b, null, { dist: district(q.cx, q.cz) }); own.push(s, b.n, q.cx, q.cz); }
    else { // live city: highest first. The few that stand out get full fronts, the others are boxes; seen from the street only the top part is drawn
      const L = t.buildings.filter(q => q.A > 75 && (low || q.h > 12)).sort((a, c) => c.h - a.h), top = Math.max(tallFrom, L[L.length * .2 | 0]?.h || 0), full = Math.max(34, top * 1.3); let k = 0;
      for (const q of L) { yield; const s = b.n; if (!tall && q.h < top) tall = b.t[0].length; if (q.h > full && k++ < 260) building(q, b, null, { dist: district(q.cx, q.cz) }); else lite(q, b, district(q.cx, q.cz)); own.push(s, b.n, q.cx, q.cz); } tall ||= b.t[0].length; }
  }
  if (tallFrom) yield* liftFar(g, b, own, box);
  const B = b.done(true), cen = new Float32Array(B.n * 2); for (let i = 0; i < own.length; i += 4) for (let k = own[i]; k < own[i + 1]; k++) { cen[2 * k] = own[i + 2]; cen[2 * k + 1] = own[i + 3]; } B.cen = cen; return { box, tall, ground: g.done(false), build: B };
}
export const buildFar = (...a) => drain(buildFarG(...a));
