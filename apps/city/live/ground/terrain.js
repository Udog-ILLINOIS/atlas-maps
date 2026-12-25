// Real hills: height of the ground from the public "terrarium" elevation tiles (AWS open data, whole world, no key), smoothed for driving.
// The same place gives the same number in every worker: a value depends only on the frame's origin and on raw tiles that load() has made sure of.
// Sources and credits: https://github.com/tilezen/joerd/blob/master/docs/attribution.md
import { fromLocal, lonLatToWorld } from '../../../../core/geo.js';
import { hooks } from '../hooks.js';
export const CREDIT = 'Terrain Tiles: Mapzen/Tilezen on AWS; 3DEP, SRTM, GMTED (USGS), ETOPO1, GEBCO, EU-DEM (Copernicus) and national data';
const Z = 13, S = 2 ** Z * 256;
export const io = { // replaced in Node
  async tile(z, x, y) { const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`, { credentials: 'omit' }); if (r.status === 404 || r.status === 403) return null; if (!r.ok) throw new Error('HTTP ' + r.status); const b = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), c = new OffscreenCanvas(256, 256), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0); b.close(); return g.getImageData(0, 0, 256, 256).data; },
};
/** 256 x 256 RGBA -> metres above sea level */
export const heights = d => { const o = new Float32Array(65536); for (let i = 0; i < 65536; i++) o[i] = d[4 * i] * 256 + d[4 * i + 1] + d[4 * i + 2] / 256 - 32768; return o; };
const spline = t => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6];
export class Terrain {
  constructor() { this.raw = new Map(); this.fine = new Map(); this.reset(); }
  reset() { this.datum = 0; this.on = false; this.rank = .5; this.k = 1; this.F = 2; this.raw.clear(); this.fine.clear(); }
  async get(z, x, y) { const n = 2 ** z, k = z + '/' + x + '/' + y; if (y < 0 || y >= n) return null; let p = this.raw.get(k); if (!p) { p = { h: null }; this.raw.set(k, p); p.job = (async () => { for (let i = 0; i < 4; i++) try { const d = await io.tile(z, (x % n + n) % n, y); p.h = d ? heights(d) : null; return; } catch (e) { p.err = e; await new Promise(r => setTimeout(r, 400 << i)); } })(); } await p.job; return p; }
  /** origin: [lon, lat]; big: BigWater of the frame or null. Finds the zero level: the shore of the big water, or the valley floor around the start. */
  async init([lon, lat], big = null) {
    this.reset(); const bare = lon > -170 && lon < -52 && lat > 18 && lat < 72; this.rank = bare ? .5 : .28; this.k = bare ? 1 : 2; this.F = bare ? 2 : 3; // the median where the source is bare ground, lower and wider where roofs are still in it
    const w = lonLatToWorld(lon, lat), z = 10, n = 2 ** z * 256, js = [], tx = Math.floor(w[0] * n / 256), ty = Math.floor(w[1] * n / 256), g = new Map(), A = this.px(-9000, -9000, n), B = this.px(9000, 9000, n); /* only what 9 km around touches: one to four tiles */ for (let x = Math.floor(A[0] / 256); x <= Math.floor(B[0] / 256); x++) for (let y = Math.floor(A[1] / 256); y <= Math.floor(B[1] / 256); y++) js.push(this.get(z, x, y).then(p => g.set((x - tx) + ',' + (y - ty), p?.h))); await Promise.all(js);
    const near = [], shore = [], pick = (L, f) => { L.sort((p, q) => p - q); return L[L.length * f | 0]; };
    for (let a = -9000; a <= 9000; a += 120) for (let b = -9000; b <= 9000; b += 120) { const q = this.px(a, b, n), i = Math.floor(q[0]), j = Math.floor(q[1]), t = g.get((i >> 8) - tx + ',' + ((j >> 8) - ty)); if (!t) continue; const h = t[(j & 255) * 256 + (i & 255)]; if (big?.any && !big.at(a, b) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([u, v]) => big.at(a + u * 260, b + v * 260))) shore.push(h); if (a * a + b * b < 16e6) near.push(h); }
    if (shore.length > 12) { this.datum = pick(shore, .25); if (Math.abs(this.datum) < 4) this.datum = Math.max(0, Math.min(this.datum, 1)); } else if (near.length) this.datum = pick(near, .04); else return this; this.on = true; return this;
  }
  /** Everything at() needs inside a local box [x0, z0, x1, z1]. */
  async load(b) {
    if (!this.on) return; const m = this.F + 2 * this.k + 1, [ax, ay] = this.px(b[0] - 30, b[1] - 30), [bx, by] = this.px(b[2] + 30, b[3] + 30), js = []; for (let x = Math.floor((ax - m) / 256); x <= Math.floor((bx + m) / 256); x++) for (let y = Math.floor((ay - m) / 256); y <= Math.floor((by + m) / 256); y++) js.push(this.get(Z, x, y));
    await Promise.all(js); for (const k of this.raw.keys()) { if (this.raw.size <= 60) break; this.raw.delete(k); this.fine.delete(k); }
  }
  px(x, z, s = S) { const [lon, lat] = fromLocal(x, -z), w = lonLatToWorld(lon, lat); return [w[0] * s, w[1] * s]; }
  /** One grid point, filtered by rank over its neighbours: takes out roofs, embankments and cuttings */
  point(i, j) {
    const k = Z + '/' + (i >> 8) + '/' + (j >> 8); const F = this.F; let f = this.fine.get(k); if (!f) this.fine.set(k, f = new Float32Array(65536).fill(NaN)); const q = (j & 255) * 256 + (i & 255); if (f[q] === f[q]) return f[q];
    const L = []; for (let b = j - F; b <= j + F; b++) for (let a = i - F; a <= i + F; a++) { const t = this.raw.get(Z + '/' + (a >> 8) + '/' + (b >> 8)); if (t?.h) L.push(t.h[(b & 255) * 256 + (a & 255)]); } if (!L.length) return this.datum; L.sort((p, r) => p - r); return f[q] = L[Math.round(this.rank * (L.length - 1))];
  }
  /** Metres above the local datum, never below it: the water plane lies there. */
  at(x, z) {
    if (!this.on) return 0; const k = this.k, [u, v] = this.px(x, z, S / k), i = Math.floor(u - .5), j = Math.floor(v - .5), X = spline(u - .5 - i), Y = spline(v - .5 - j); let s = -this.datum; for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) s += this.point((i + a - 1) * k, (j + b - 1) * k) * X[a] * Y[b]; // no kinks to drive over
    return s < 0 ? 0 : s < 1 ? s * s * (2 - s) : s; // eases into the flat instead of meeting it at an edge
  }
}
export const terrain = new Terrain();
hooks.terrain = terrain;
export const terrainReady = true;
