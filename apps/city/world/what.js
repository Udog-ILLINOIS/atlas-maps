// What lies at a spot. One fine raster per block, made from the very shapes the block is drawn from, and the only answer everything else asks:
// the photo reader (what is ground, what is a roof), whatever puts a post, a car or a bench somewhere, and the check that looks for contradictions.
export const WHAT = { OPEN: 0, HOUSE: 1, ROAD: 2, WALK: 3, WATER: 4, LOT: 5, SAND: 6, PATH: 7, GREEN: 8, WOOD: 9, PITCH: 10, PLAY: 11, CROWN: 32 /* a tree stands over it */, GRAVES: 128 /* burial ground, off its paths */, INNER: 64 /* land with an owner: behind a wall, a fence or a gate, not part of the street */ };
export const STEP = .5; // metres
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export class What {
  constructor(box, n = Math.round((box[2] - box[0]) / STEP), data = null) { this.box = box; this.n = n; this.kx = n / (box[2] - box[0]); this.kz = n / (box[3] - box[1]); this.a = data || new Uint8Array(n * n); }
  /** Fills rings (outer and holes together). over(old) -> new value */
  poly(rings, over) {
    const { n, kx, kz, a } = this, [x0, z0] = this.box, f = typeof over === 'function' ? over : () => over; let lo = 1e9, hi = -1e9; for (const r of rings) for (let i = 1; i < r.length; i += 2) { lo = Math.min(lo, r[i]); hi = Math.max(hi, r[i]); }
    for (let j = clamp(Math.floor((lo - z0) * kz), 0, n), e = clamp(Math.ceil((hi - z0) * kz), 0, n); j < e; j++) { const z = z0 + (j + .5) / kz, xs = []; for (const r of rings) for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) if ((r[i + 1] > z) !== (r[k + 1] > z)) xs.push(r[i] + (z - r[i + 1]) * (r[k] - r[i]) / (r[k + 1] - r[i + 1])); xs.sort((p, q) => p - q);
      for (let i = 0; i + 1 < xs.length; i += 2) for (let k = clamp(Math.ceil((xs[i] - x0) * kx - .5), 0, n), l = clamp(Math.ceil((xs[i + 1] - x0) * kx - .5), 0, n); k < l; k++) a[j * n + k] = f(a[j * n + k]); }
  }
  disc(x, z, r, over) { const { n, kx, kz, a } = this, [x0, z0] = this.box, f = typeof over === 'function' ? over : () => over; for (let j = clamp(Math.floor((z - r - z0) * kz), 0, n), e = clamp(Math.ceil((z + r - z0) * kz), 0, n); j < e; j++) for (let i = clamp(Math.floor((x - r - x0) * kx), 0, n), l = clamp(Math.ceil((x + r - x0) * kx), 0, n); i < l; i++) { const u = x0 + (i + .5) / kx - x, v = z0 + (j + .5) / kz - z; if (u * u + v * v <= r * r) a[j * n + i] = f(a[j * n + i]); } }
  /** A band of half width w along a line, its joints closed */
  band(p, w, over) { for (let i = 0; i + 3 < p.length; i += 2) { const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l = Math.hypot(dx, dz); if (l < .01) continue; const nx = -dz / l * w, nz = dx / l * w; this.poly([[p[i] - nx, p[i + 1] - nz, p[i] + nx, p[i + 1] + nz, p[i + 2] + nx, p[i + 3] + nz, p[i + 2] - nx, p[i + 3] - nz]], over); if (i) this.disc(p[i], p[i + 1], w, over); } }
  at(x, z) { const { n, box } = this, i = Math.floor((x - box[0]) * this.kx), j = Math.floor((z - box[1]) * this.kz); return i < 0 || j < 0 || i >= n || j >= n ? 255 : this.a[j * n + i]; }
}
/** Runs of equal values: [value, count (two bytes)]... small enough to keep with a block */
export function squeeze(a) { const o = []; for (let i = 0; i < a.length;) { let e = i + 1; while (e < a.length && a[e] === a[i] && e - i < 65535) e++; o.push(a[i], e - i & 255, e - i >> 8); i = e; } return Uint8Array.from(o); }
export function unsqueeze(r, n) { const a = new Uint8Array(n * n); let k = 0; for (let i = 0; i + 2 < r.length; i += 3) { const e = k + r[i + 1] + (r[i + 2] << 8); a.fill(r[i], k, e); k = e; } return a; }
/** The raster of one block. roads, walks, water, lus as the mesher draws them; around: tiles with buildings, paths, fields */
export function whatOf({ patch = [], box, land, water, lus, roads, paths, walks, around, bays = [], hit }) {
  const w = new What(box), W = WHAT, keep = W.INNER; w.a.fill(W.WATER); for (const p of land) w.poly(p, W.OPEN);
  for (const [p, c] of lus) { const v = LAND[p.kind]; if (v === undefined) continue; const n = v | (OWNED.has(p.kind) ? keep : 0) | (p.kind === 'cemetery' ? W.GRAVES : 0); w.poly(c, v === W.GREEN || v === W.WOOD ? o => n | o & W.GRAVES : n); }
  for (const t of around) for (const f of t.fields || []) if (hit(f.box, box, 3)) { if (f.kind === 'yard' && f.pts) w.poly([f.pts], o => (o & 63) === W.WATER ? o : o | keep); else if (f.rings && FIELD[f.kind] !== undefined) w.poly(f.rings, FIELD[f.kind] | keep); }
  for (const p of water) w.poly(p, W.WATER);
  for (const r of paths) if (r.kind !== 'rail' && !r.bridge && !r.tunnel) w.band(r.pts, r.side ? 1 : 1.3, o => o & keep | (r.side ? W.WALK : W.PATH));
  for (const [cx, cz, ux, uz, g] of bays) { const P = (a, v) => [cx + ux * a - uz * v * g, cz + uz * a + ux * v * g]; w.poly([[...P(-2.7, 0), ...P(2.7, 0), ...P(2.7, 8.2), ...P(-2.7, 8.2)]], W.LOT); }
  const small = r => r.kind === 'service' || r.kind === 'track' || r.kind === 'unknown'; for (const r of roads) if (!r.lev && small(r)) w.band(r.pts, r.w / 2, W.LOT);
  for (const [ax, az, bx, bz, hw] of walks) w.band([ax, az, bx, bz], hw, W.WALK); for (const r of roads) if (!r.lev && !small(r)) w.band(r.pts, r.w / 2, W.ROAD); for (let i = 0; i < patch.length; i += 5) w.band(patch.slice(i, i + 4), patch[i + 4], W.ROAD);
  for (const t of around) for (const q of t.buildings) if (hit(q.box, box) && !/^(canopy|entrance|kiosk|none)$/.test(q.use?.type || '') && !(q.mh > 2.5)) w.poly(q.rings, W.HOUSE);
  return w;
}
const LAND = { field: WHAT.PITCH, pitch: WHAT.PITCH, track: WHAT.PITCH, playground: WHAT.PLAY, bunker: WHAT.SAND, beach: WHAT.SAND, sand: WHAT.SAND, wood: WHAT.WOOD, forest: WHAT.WOOD, scrub: WHAT.WOOD, wetland: WHAT.WOOD, parking: WHAT.LOT, apron: WHAT.LOT, helipad: WHAT.LOT, runway: WHAT.LOT, taxiway: WHAT.LOT, pool: WHAT.WATER, swimming_pool: WHAT.WATER, basin: WHAT.WATER, plaza: WHAT.OPEN, pedestrian: WHAT.OPEN, park: WHAT.GREEN, grass: WHAT.GREEN, garden: WHAT.GREEN, golf: WHAT.GREEN, golf_course: WHAT.GREEN, fairway: WHAT.GREEN, rough: WHAT.GREEN, tee: WHAT.GREEN, green: WHAT.GREEN, cemetery: WHAT.GREEN, recreation_ground: WHAT.GREEN, dog_park: WHAT.GREEN, flowerbed: WHAT.GREEN, frontyard: WHAT.GREEN, meadow: WHAT.GREEN };
const FIELD = { pitch: WHAT.PITCH, track: WHAT.PITCH, playground: WHAT.PLAY }, OWNED = new Set(['frontyard', 'cemetery', 'pitch', 'field', 'track', 'playground', 'golf', 'golf_course', 'pool', 'swimming_pool', 'dog_park']);
