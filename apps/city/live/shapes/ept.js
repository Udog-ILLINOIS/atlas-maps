// Entwine Point Tile reader: an octree of LAZ files addressed by depth-x-y-z. Fetches only the nodes over the wanted boxes, down to a wanted depth.
import { decode } from './laz.js';
const WM = 6378137, PI = Math.PI;
export const merc = (lon, lat) => [WM * lon * PI / 180, WM * Math.asinh(Math.tan(lat * PI / 180))], unmerc = (x, y) => [x / WM * 180 / PI, Math.atan(Math.sinh(y / WM)) * 180 / PI];
export class Ept {
  /** get(url, signal) -> Uint8Array | null */
  constructor(base, get) { this.base = base.replace(/\/?(ept\.json)?$/, '/'); this.get = get; this.pages = new Map(); this.nodes = new Map(); this.open = new Map(); this.bytes = 0; }
  async json(p) { const u = await this.get(this.base + p); if (!u) return null; this.bytes += u.length; return JSON.parse(new TextDecoder().decode(u)); }
  init() { return this.ready ||= (async () => {
    const e = await this.json('ept.json'); if (!e || e.dataType !== 'laszip') throw new Error('not LAZ EPT'); if (String(e.srs?.horizontal) !== '3857') throw new Error('EPSG:' + e.srs?.horizontal); this.b = e.bounds; this.size = e.bounds[3] - e.bounds[0]; this.span = e.span || e.ticks || 128; await this.page('0-0-0-0'); return this;
  })().catch(e => { this.ready = null; throw e; }); }
  page(k) { let p = this.pages.get(k); if (!p) { p = this.json(`ept-hierarchy/${k}.json`).then(H => { for (const q in H || {}) if (H[q] !== -1 || !this.nodes.has(q)) this.nodes.set(q, H[q]); }); p.catch(() => this.pages.delete(k)); this.pages.set(k, p); } return p; }
  box(d, x, y) { const s = this.size / 2 ** d; return [this.b[0] + x * s, this.b[1] + y * s, this.b[0] + (x + 1) * s, this.b[1] + (y + 1) * s]; }
  /** Point spacing in metres on the ground at a depth. */
  spacing(d, lat) { return this.size / 2 ** d / this.span * Math.cos(lat * PI / 180); }
  depthFor(m, lat) { return Math.max(0, Math.ceil(Math.log2(this.size * Math.cos(lat * PI / 180) / this.span / m) - .15)); }
  /** Nodes whose square touches one of the wants: [{ box: mercator [x0,y0,x1,y1], depth }] -> [{ key, n, d }] coarse first. */
  async find(wants) {
    await this.init(); const out = [], max = Math.max(...wants.map(w => w.depth)); let front = [[0, 0, 0, 0, wants]];
    for (let d = 0; d <= max && front.length; d++) {
      const pages = front.map(f => f.slice(0, 4).join('-')).filter(k => this.nodes.get(k) === -1); if (pages.length) await Promise.all(pages.map(k => this.page(k))); const next = [];
      for (const [, x, y, z, W] of front) { const k = `${d}-${x}-${y}-${z}`, n = this.nodes.get(k); if (n === undefined || n < 0) continue; if (n > 0) out.push({ key: k, n, d }); for (let i = 0; i < 8; i++) { const cx = 2 * x + (i & 1), cy = 2 * y + (i >> 1 & 1), cz = 2 * z + (i >> 2), kk = `${d + 1}-${cx}-${cy}-${cz}`; if (!this.nodes.has(kk)) continue; const b = this.box(d + 1, cx, cy), w = W.filter(q => q.depth > d && q.box[0] < b[2] && q.box[2] > b[0] && q.box[1] < b[3] && q.box[3] > b[1]); if (w.length) next.push([d + 1, cx, cy, cz, w]); } }
      front = next;
    }
    return out;
  }
  /** Decoded points of a node; kept while it is among the most recent. */
  load(key, signal, keep = 60) { let p = this.open.get(key); if (p) { this.open.delete(key); this.open.set(key, p); return p; } p = this.get(`${this.base}ept-data/${key}.laz`, signal).then(async u => { if (!u) return null; this.bytes += u.length; const o = await decode(u); o.bytes = u.length; return o; }); p.catch(() => this.open.delete(key)); this.open.set(key, p); if (this.open.size > keep) this.open.delete(this.open.keys().next().value); return p; }
}
