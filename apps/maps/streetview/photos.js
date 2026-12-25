// The one interface the viewer talks to: {coverage(tile), near(lonlat, radius), nearest(lonlat), image(id), neighbours(id)} over all providers.
import { Panoramax } from './panoramax.js';
import { Mapillary } from './mapillary.js';
import { MAPILLARY_TOKEN } from './config.js';
export class Photos {
  constructor({ token = MAPILLARY_TOKEN, list } = {}) { this.list = list || [new Panoramax(), ...(token ? [new Mapillary(token)] : [])]; }
  of(id) { const p = this.list.find(p => id.startsWith(p.id + ':')); if (!p) throw new Error('unknown photo source'); return p; }
  /** asks every provider; one failing does not hide the others, but if nobody has anything the failure is told */
  async all(f, signal) { const R = await Promise.allSettled(this.list.map(f)); if (signal?.aborted) throw Object.assign(new Error('cancelled'), { name: 'AbortError' }); return { ok: R.filter(r => r.status === 'fulfilled').map(r => r.value), bad: R.find(r => r.status === 'rejected')?.reason }; }
  async coverage(t, o = {}) { const { ok, bad } = await this.all(p => t.z < p.coverZoom ? { lines: [], points: [] } : p.coverage(p.coverZoom < t.z ? { z: p.coverZoom, x: t.x >> t.z - p.coverZoom, y: t.y >> t.z - p.coverZoom } : t, o), o.signal); if (!ok.length) throw bad; return { lines: ok.flatMap(c => c.lines), points: ok.flatMap(c => c.points) }; }
  /** closest first, but a 360-degree or a recent photo may beat one a few metres nearer */
  async near(p, radius, o = {}) { const { ok, bad } = await this.all(x => x.near(p, radius, o), o.signal), L = ok.flat(), now = o.now || Date.now(), c = i => i.dist - (i.pano ? 12 : 0) + Math.min(10, Math.max(0, (now - (Date.parse(i.date) || 0)) / 3.2e10)); if (!L.length && bad) throw bad; return L.sort((a, b) => c(a) - c(b)); }
  async nearest(p, o = {}) { const { ok, bad } = await this.all(x => x.nearest(p, o), o.signal), L = ok.filter(Boolean).sort((a, b) => a.dist - b.dist); if (!L.length && bad) throw bad; return L[0] || null; }
  async image(id, o) { return this.of(id).image(id, o); }
  async neighbours(im, o) { if (typeof im === 'string') im = await this.image(im, o); return this.of(im.id).neighbours(im, o); }
}
