// Real hills: height of the ground from the public "terrarium" elevation tiles (AWS open data, whole world, no key), smoothed for driving.
// The same place gives the same number in every worker: a value depends only on the frame's origin and on raw tiles that load() has made sure of.
// Sources and credits: https://github.com/tilezen/joerd/blob/master/docs/attribution.md
import { fromLocal, lonLatToWorld } from '../../../../core/geo.js';
import { hooks } from '../hooks.js';
import { Backoff } from '../backoff.js';
import { once } from '../cache.js';
export const CREDIT = 'Terrain Tiles: Mapzen/Tilezen on AWS; 3DEP, SRTM, GMTED (USGS), ETOPO1, GEBCO, EU-DEM (Copernicus) and national data';
const Z = 13, S = 2 ** Z * 256;
export const io = { // replaced in Node
  async tile(z, x, y) { const u = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`, d = await once('dem|' + u, async () => { const r = await fetch(u, { credentials: 'omit', signal: AbortSignal.timeout?.(15000) }); if (r.status === 404 || r.status === 403) return null; if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); }); if (!d) return null; const b = await createImageBitmap(new Blob([d], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), c = new OffscreenCanvas(256, 256), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0); b.close(); return g.getImageData(0, 0, 256, 256).data; },
  /** the workers of one page tell each other which ground is already flat */
  channel: name => typeof WorkerGlobalScope !== 'undefined' && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(name) : null,
};
/** 256 x 256 RGBA -> metres above sea level */
export const heights = d => { const o = new Float32Array(65536); for (let i = 0; i < 65536; i++) o[i] = d[4 * i] * 256 + d[4 * i + 1] + d[4 * i + 2] / 256 - 32768; return o; };
const spline = t => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6];
const RING = [6, 0, -6, 0, 0, 6, 0, -6, 4, 4, -4, 4, 4, -4, -4, -4], SORT = new Float64Array(64), SORT2 = new Float64Array(64), insert = (L, n, v) => { let i = n; while (i > 0 && L[i - 1] > v) { L[i] = L[i - 1]; i--; } L[i] = v; return n + 1; };
export class Terrain {
  // A height tile that could not be fetched is not 'no data': it is asked for again (one probe at a time, see Backoff). Ground that was already built level
  // without it stays level, block by block (16 grid points, about 220 m), and the hills rise gently from its edge, so nothing moves under anybody.
  constructor() { this.host = new Backoff(); this.flat = new Set(); this.raw = new Map(); this.fine = new Map(); this.full = new Map(); this.top = new Map(); this.reset(); }
  reset() { this.datum = 0; this.on = false; this.rank = .5; this.k = 1; this.F = 2; this.c = null; this.raw.clear(); this.fine.clear(); this.full.clear(); this.top.clear(); this.flat.clear(); this.host = new Backoff(); this.late = false; clearTimeout(this.timer); this.timer = null; this.gen = (this.gen || 0) + 1; this.ch?.close(); this.ch = null; this.told = null; }
  async get(z, x, y) { const n = 2 ** z, k = z + '/' + x + '/' + y; if (y < 0 || y >= n) return null; let p = this.raw.get(k); if (!p) { p = { h: null, at: [z, (x % n + n) % n, y] }; this.raw.set(k, p); this.c = null; p.job = this.fetch(p, 4); } await p.job; return p; }
  /** One tile, with a few quick tries while the server otherwise answers. */
  async fetch(p, tries) {
    const g = this.gen, H = this.host; for (let i = 0; i < tries && !H.n; i++) try { const d = await io.tile(...p.at); if (g !== this.gen) return; p.h = d ? heights(d) : null; return; } catch { if (g !== this.gen) return; if (i + 1 >= tries && !H.n) H.fail(); if (i + 1 < tries && !H.n) await new Promise(r => setTimeout(r, 400 << i)); if (g !== this.gen) return; }
    p.failed = true; this.plan();
  }
  plan() { if (this.timer || this.sweeping) return; if (!this.host.n) this.host.fail(); this.timer = setTimeout(() => { this.timer = null; this.sweep(); }, this.host.wait); this.timer.unref?.(); }
  /** Asks again for all that is missing: one tile first, the rest only when that worked. What came is put to use in one go. */
  async sweep() {
    const g = this.gen, L = [...this.raw.values()].filter(p => p.failed), got = []; if (!L.length) { this.host.good(); return; } this.sweeping = true; let bad = 0;
    const ask = async p => { try { const d = await io.tile(...p.at); got.push([p, d ? heights(d) : null]); } catch { bad++; } }; await ask(L[0]);
    if (!bad) for (let i = 1; i < L.length && g === this.gen && bad < 3; i += 4) await Promise.all(L.slice(i, i + 4).map(ask)); if (g !== this.gen) return; this.sweeping = false;
    for (const [p, h] of got) { p.h = h; p.failed = false; } if (bad) this.host.fail(); else this.host.good(); if (got.length && this.late) this.zero(); if ([...this.raw.values()].some(p => p.failed)) this.plan();
  }
  mark(i, j) { const k = (i >> 4) * 131072 + (j >> 4); if (this.flat.has(k)) return; this.flat.add(k); if (!this.ch) return; if (!this.told) { this.told = []; queueMicrotask(() => { this.ch?.postMessage(this.told); this.told = null; }); } this.told.push(k); }
  /** 0 on ground that was built level, 1 from 650 m (48 grid points) away from it */
  rise(i, j) { if (!this.flat.size && !this.host.n) return 1; const level = (u, v) => { if (this.flat.has(u * 131072 + v)) return true; if (!this.raw.get(Z + '/' + (u >> 4) + '/' + (v >> 4))?.failed) return false; this.mark(u * 16, v * 16); return true; }; /* what the slope was fitted to must stay */ const a = i >> 4, b = j >> 4, R = 48; if (level(a, b)) return 0; let m = R; for (let u = a - 3; u <= a + 3; u++) for (let v = b - 3; v <= b + 3; v++) if (level(u, v)) m = Math.min(m, Math.hypot(Math.max(u * 16 - i, 0, i - u * 16 - 15), Math.max(v * 16 - j, 0, j - v * 16 - 15))); const t = m / R; return t * t * (3 - 2 * t); }
  /** origin: [lon, lat]; big: BigWater of the frame or null. Finds the zero level: the shore of the big water, or the valley floor around the start. */
  async init([lon, lat], big = null) {
    this.reset(); this.ch = io.channel('atlas-level-' + lon + ',' + lat); if (this.ch) this.ch.onmessage = e => { for (const k of e.data) this.flat.add(k); }; const bare = lon > -170 && lon < -52 && lat > 18 && lat < 72; this.rank = bare ? .5 : .28; this.k = bare ? 1 : 2; this.F = bare ? 2 : 3; // the median where the source is bare ground, lower and wider where roofs are still in it
    this.start = [lon, lat, big]; return this.zero();
  }
  /** The zero level, from all the coarse tiles or not at all: every worker must arrive at the same one. */
  async zero() {
    const [lon, lat, big] = this.start, gen = this.gen, w = lonLatToWorld(lon, lat), z = 10, n = 2 ** z * 256, js = []; let miss = false; const tx = Math.floor(w[0] * n / 256), ty = Math.floor(w[1] * n / 256), g = new Map(), A = this.px(-9000, -9000, n), B = this.px(9000, 9000, n); /* only what 9 km around touches: one to four tiles */ for (let x = Math.floor(A[0] / 256); x <= Math.floor(B[0] / 256); x++) for (let y = Math.floor(A[1] / 256); y <= Math.floor(B[1] / 256); y++) js.push(this.get(z, x, y).then(p => { if (p) { g.set((x - tx) + ',' + (y - ty), p.h); if (p.failed) miss = true; } })); await Promise.all(js); if (gen !== this.gen) return this; this.late = miss; if (miss) return this;
    const near = [], shore = [], pick = (L, f) => { L.sort((p, q) => p - q); return L[L.length * f | 0]; };
    for (let a = -9000; a <= 9000; a += 120) for (let b = -9000; b <= 9000; b += 120) { const q = this.px(a, b, n), i = Math.floor(q[0]), j = Math.floor(q[1]), t = g.get((i >> 8) - tx + ',' + ((j >> 8) - ty)); if (!t) continue; const h = t[(j & 255) * 256 + (i & 255)]; if (big?.any && !big.at(a, b) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([u, v]) => big.at(a + u * 260, b + v * 260))) shore.push(h); if (a * a + b * b < 16e6) near.push(h); }
    if (shore.length > 12) { this.datum = pick(shore, .25); if (Math.abs(this.datum) < 4) this.datum = Math.max(0, Math.min(this.datum, 1)); } else if (near.length) this.datum = pick(near, .04); else return this; this.on = true; return this;
  }
  /** Everything at() needs inside a local box [x0, z0, x1, z1]. */
  async load(b) {
    if (!this.on) return; const m = 2 * this.F + 2 * this.k + 1 + (this.F === 2 ? 7 : 0) + (this.host.n || this.flat.size ? 64 : 0), /* near level ground the edge must be known */ [ax, ay] = this.px(b[0] - 30, b[1] - 30), [bx, by] = this.px(b[2] + 30, b[3] + 30), js = []; for (let x = Math.floor((ax - m) / 256); x <= Math.floor((bx + m) / 256); x++) for (let y = Math.floor((ay - m) / 256); y <= Math.floor((by + m) / 256); y++) js.push(this.get(Z, x, y));
    await Promise.all(js); for (const k of this.raw.keys()) { if (this.raw.size <= 60) break; this.raw.delete(k); this.fine.delete(k); this.full.delete(k); this.c = null; }
  }
  px(x, z, s = S) { const [lon, lat] = fromLocal(x, -z), w = lonLatToWorld(lon, lat); return [w[0] * s, w[1] * s]; }
  /** What is known of one height tile: { raw, fine, full }. The last one is remembered: neighbouring points ask for it over and over. */
  tileOf(x, y) { const c = this.c; if (c && c.x === x && c.y === y) return c; const k = Z + '/' + x + '/' + y; return this.c = { x, y, k, raw: this.raw.get(k), fine: this.fine.get(k), full: this.full.get(k) }; }
  /** One grid point, filtered by rank over its neighbours: takes out roofs, embankments and cuttings */
  point(i, j) {
    const c = this.tileOf(i >> 8, j >> 8), F = this.F; let f = c.fine; if (!f) this.fine.set(c.k, f = c.fine = new Float32Array(65536).fill(NaN)); const q = (j & 255) * 256 + (i & 255); if (f[q] === f[q]) return f[q];
    if (c.raw?.failed) { this.mark(i, j); return this.datum; } const up = this.rise(i, j); if (!up) return this.datum;
    const L = SORT; let n = 0; for (let b = j - F; b <= j + F; b++) for (let a = i - F; a <= i + F; a++) { const t = a >> 8 === c.x && b >> 8 === c.y ? c.raw : this.raw.get(Z + '/' + (a >> 8) + '/' + (b >> 8)); if (t?.failed) { this.mark(i, j); return this.datum; } if (t?.h) n = insert(L, n, t.h[(b & 255) * 256 + (a & 255)]); } if (!n) return this.datum; return f[q] = this.datum + (L[Math.round(this.rank * (n - 1))] - this.datum) * up;
  }
  /** The same with broad humps put back: the filter cuts the top off a park hill as it does an embankment, but only the hill still stands out over most of the window. */
  peak(i, j) {
    const p = this.point(i, j); if (this.F !== 2 || p === this.datum) return p; const c = this.tileOf(i >> 8, j >> 8); let f = c.full; if (!f) this.full.set(c.k, f = c.full = new Float32Array(65536).fill(NaN)); const q = (j & 255) * 256 + (i & 255); if (f[q] === f[q]) return f[q];
    const L = SORT2; let n = 0; for (let b = j - 2; b <= j + 2; b++) for (let a = i - 2; a <= i + 2; a++) { const t = a >> 8 === c.x && b >> 8 === c.y ? c.raw : this.raw.get(Z + '/' + (a >> 8) + '/' + (b >> 8)); if (!t?.h || t.failed || this.rise(a, b) < 1) return p; n = insert(L, n, t.h[(b & 255) * 256 + (a & 255)] - this.point(a, b)); } return f[q] = p + L[12];
  }
  /** And the very top of a mound: where the ground falls away on all sides within 85 m, what both filters took off comes back. A road's bank falls away on two sides only. */
  crest(i, j) {
    const p = this.peak(i, j); if (this.F !== 2 || p === this.datum) return p; const o = this.raw.get(Z + '/' + (i >> 8) + '/' + (j >> 8)); if (!o?.h || !(o.h[(j & 255) * 256 + (i & 255)] - p > .15)) return p; const k = i * 4194304 + j; let v = this.top.get(k); if (v !== undefined) return v;
    let drop = 1e9; for (let q = 0; q < 8 && drop > .8; q++) drop = Math.min(drop, p - this.peak(i + RING[2 * q], j + RING[2 * q + 1])); if (drop > .8) { let s = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const t = this.raw.get(Z + '/' + (i + a >> 8) + '/' + (j + b >> 8)); if (!t?.h || t.failed || this.rise(i + a, j + b) < 1) return p; s += Math.max(-.3, t.h[(j + b & 255) * 256 + (i + a & 255)] - this.peak(i + a, j + b)) * (2 - Math.abs(a)) * (2 - Math.abs(b)) / 16; } const t = Math.min(1, (drop - .8) / 1.4); v = p + t * t * (3 - 2 * t) * Math.max(0, Math.min(o.h[(j & 255) * 256 + (i & 255)] - p, s * 1.5)); } else v = p;
    if (this.top.size > 20000) this.top.clear(); this.top.set(k, v); return v;
  }
  /** Metres above the local datum, never below it: the water plane lies there. */
  at(x, z) {
    if (!this.on && !this.late) return 0; const k = this.k, [u, v] = this.px(x, z, S / k), i = Math.floor(u - .5), j = Math.floor(v - .5), X = spline(u - .5 - i), Y = spline(v - .5 - j); if (!this.on) { for (const a of [-1, 2]) for (const b of [-1, 2]) this.mark((i + a) * k, (j + b) * k); return 0; } let s = -this.datum; for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) s += this.crest((i + a - 1) * k, (j + b - 1) * k) * X[a] * Y[b]; // no kinks to drive over
    return s < 1e-6 ? 0 : s < 1 ? s * s * (2 - s) : s; // eases into the flat instead of meeting it at an edge
  }
}
export const terrain = new Terrain();
hooks.terrain = terrain;
export const terrainReady = true;
