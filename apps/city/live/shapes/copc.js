// Cloud-optimised point cloud (COPC) reader: one LAZ file with an octree inside, read by byte ranges. Same interface as Ept; many files side by side form one source.
import { chunk } from './laz.js';
import { merc, unmerc } from './ept.js';
const PI = Math.PI;
/** RGF93 / Lambert-93 (EPSG:2154), conformal conic on GRS80. */
const E93 = .0818191910428158, N93 = .725607765053267, C93 = 11754255.426096, YS = 12655612.049876;
export const lambert93 = {
  fwd(lon, lat) { const s = Math.sin(lat * PI / 180), L = Math.atanh(s) - E93 * Math.atanh(E93 * s), r = C93 * Math.exp(-N93 * L), t = N93 * (lon - 3) * PI / 180; return [700000 + r * Math.sin(t), YS - r * Math.cos(t)]; },
  inv(x, y) { const X = x - 700000, Y = YS - y, L = -Math.log(Math.hypot(X, Y) / C93) / N93; let s = Math.tanh(L); for (let i = 0; i < 5; i++) s = Math.tanh(L + E93 * Math.atanh(E93 * s)); return [3 + Math.atan2(X, Y) / N93 * 180 / PI, Math.asin(s) * 180 / PI]; },
};
class File {
  constructor(url, range) { this.url = url; this.range = range; this.nodes = new Map(); this.bytes = 0; }
  async get(a, n, s) { const u = await this.range(this.url, a, n, s); if (u) this.bytes += u.length; return u; }
  init() { return this.ready ||= (async () => {
    const u = await this.get(0, 589); if (!u || u.length < 589) return null; const d = new DataView(u.buffer, u.byteOffset, u.length), f = o => d.getFloat64(o, true); if (new TextDecoder().decode(u.subarray(0, 4)) !== 'LASF' || new TextDecoder().decode(u.subarray(377, 381)) !== 'copc') return null;
    this.h = { fmt: u[104] & 63, len: d.getUint16(105, true), s: [f(131), f(139), f(147)], o: [f(155), f(163), f(171)] }; const half = f(453); this.b = [f(429) - half, f(437) - half]; this.size = 2 * half; this.gap = f(461); await this.page(Number(d.getBigUint64(469, true)), Number(d.getBigUint64(477, true))); return this;
  })().catch(e => { this.ready = null; throw e; }); }
  async page(at, n) { const u = await this.get(at, n); if (!u) return; const d = new DataView(u.buffer, u.byteOffset, u.length); for (let i = 0; i + 32 <= u.length; i += 32) { const k = [0, 4, 8, 12].map(o => d.getInt32(i + o, true)).join('-'), e = { at: Number(d.getBigUint64(i + 16, true)), size: d.getInt32(i + 24, true), n: d.getInt32(i + 28, true) }, old = this.nodes.get(k); if (!old || old.n === -1) this.nodes.set(k, e); } }
}
/** find/load over a set of files. tiles(box in file units) -> one list of possible urls per map tile (the first that exists counts); proj: { fwd, inv } lon/lat <-> file units. */
export class CopcSet {
  constructor({ tiles, proj, range }) { Object.assign(this, { tiles, proj, range }); this.files = new Map(); this.found = new Map(); this.open = new Map(); this.gap = 0; this.big = .7 /* metres between points for large buildings */; this.least = 1 /* the level above holds next to nothing */; }
  get bytes() { let n = 0; for (const f of this.files.values()) n += f.bytes; return n; }
  async init() { return this; }
  file(u) { let f = this.files.get(u); if (!f) this.files.set(u, f = new File(u, this.range)); return f; }
  // the header's spacing is per octree cell; the points of these files lie closer: about 1.4 m in level 1, 0.75 m with level 2
  spacing(d) { return (this.gap || 6.8) * .4 / 2 ** d; }
  depthFor(m) { return Math.max(1, Math.ceil(Math.log2(this.spacing(0) / m) - .5)); }
  /** First file of a list that exists; remembered by the list's first entry. */
  first(l) { const k = l[0]; let p = this.found.get(k); if (!p) { p = (async () => { for (const u of l) { const f = await this.file(u).init(); if (f) { this.gap ||= f.gap; return u; } this.files.delete(u); } return null; })(); p.catch(() => this.found.delete(k)); this.found.set(k, p); } return p; }
  /** Is there a scan at this place? */
  async at(lon, lat) { const [x, y] = this.proj.fwd(lon, lat); for (const l of this.tiles([x, y, x, y])) if (await this.first(l)) return true; return false; }
  async find(wants) {
    const W = wants.map(w => { const p = [[0, 1], [2, 1], [0, 3], [2, 3]].map(([i, j]) => this.proj.fwd(...unmerc(w.box[i], w.box[j]))), x = p.map(q => q[0]), y = p.map(q => q[1]); return { b: [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)], depth: w.depth }; }), max = Math.max(...W.map(w => w.depth)), urls = new Set(), lists = new Map(); for (const w of W) for (const l of this.tiles(w.b)) lists.set(l[0], l); await Promise.all([...lists.values()].map(async l => { const u = await this.first(l); if (u) urls.add(u); }));
    const out = []; await Promise.all([...urls].map(async u => { const f = await this.file(u).init(); if (!f) return; let front = [[0, 0, 0, 0, W]];
      for (let d = 0; d <= max && front.length; d++) { const pg = front.map(q => f.nodes.get(q.slice(0, 4).join('-'))).filter(e => e && e.n === -1); await Promise.all(pg.map(e => f.page(e.at, e.size))); const next = [], s = f.size / 2 ** (d + 1);
        for (const [, x, y, z, L] of front) { const k = `${d}-${x}-${y}-${z}`, e = f.nodes.get(k); if (!e || e.n < 0) continue; if (e.n > 0) out.push({ key: u + '#' + k, n: e.n, d, size: e.size }); for (let i = 0; i < 8; i++) { const cx = 2 * x + (i & 1), cy = 2 * y + (i >> 1 & 1), cz = 2 * z + (i >> 2); if (!f.nodes.has(`${d + 1}-${cx}-${cy}-${cz}`)) continue; const ax = f.b[0] + cx * s, ay = f.b[1] + cy * s, l = L.filter(w => w.depth > d && w.b[0] < ax + s && w.b[2] > ax && w.b[1] < ay + s && w.b[3] > ay); if (l.length) next.push([d + 1, cx, cy, cz, l]); } } front = next; }
    })); return out.sort((a, b) => a.d - b.d);
  }
  load(key, signal, keep = 60) {
    let p = this.open.get(key); if (p) { this.open.delete(key); this.open.set(key, p); return p; } const [u, k] = key.split('#'), f = this.file(u), e = f.nodes.get(k);
    p = f.get(e.at, e.size, signal).then(async b => { if (!b) return null; const o = await chunk(b, e.n, f.h); o.bytes = b.length; for (let i = 0; i < o.n; i++) { const m = merc(...this.proj.inv(o.x[i], o.y[i])); o.x[i] = m[0]; o.y[i] = m[1]; } return o; }); p.catch(() => this.open.delete(key)); this.open.set(key, p); if (this.open.size > keep) this.open.delete(this.open.keys().next().value); return p;
  }
}
