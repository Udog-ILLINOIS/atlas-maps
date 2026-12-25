// Mapillary (needs a client token, see config.js). Written from its public API documentation and tested against made-up answers of
// that shape only: NOT yet run against the real service. https://www.mapillary.com/developer/api-documentation
import { decodeTile } from '../../../core/mvt.js';
import { Polite } from './polite.js';
import { bboxAround, fromTile, hav, tilesNear, pickSteps, LICENCES } from './steps.js';
const GRAPH = 'https://graph.mapillary.com', TILES = 'https://tiles.mapillary.com/maps/vtp/mly1_public/2', FIELDS = 'id,captured_at,compass_angle,computed_compass_angle,geometry,computed_geometry,is_pano,sequence,creator,thumb_256_url,thumb_1024_url,thumb_2048_url';
export function fromImage(j) {
  const g = j.computed_geometry || j.geometry, h = j.computed_compass_angle ?? j.compass_angle, [ln, lu] = LICENCES['CC-BY-SA-4.0'], link = `https://www.mapillary.com/app/?pKey=${encodeURIComponent(j.id)}&focus=photo`;
  return { id: 'ml:' + j.id, provider: 'Mapillary', lonlat: g.coordinates.slice(0, 2), heading: typeof h === 'number' ? h : null, pano: !!j.is_pano, fov: 62, seq: j.sequence, date: j.captured_at ? new Date(j.captured_at).toISOString() : '', author: j.creator?.username || 'Mapillary contributor', licence: { name: ln, url: lu }, link, host: '', thumb: j.thumb_256_url || j.thumb_1024_url, sd: j.thumb_2048_url || j.thumb_1024_url, hd: null, tiles: null, links: [] };
}
export class Mapillary {
  constructor(token, o = {}) { this.id = 'ml'; this.name = 'Mapillary'; this.coverZoom = 14; this.token = token; this.net = new Polite(o); this.tiles = new Map(); this.items = new Map(); }
  q(o) { return new URLSearchParams({ ...o, access_token: this.token }); }
  async coverage(t, { signal, pri = 3 } = {}) {
    const k = `${t.z}/${t.x}/${t.y}`; if (this.tiles.has(k)) return this.tiles.get(k); const b = await this.net.get(`${TILES}/${k}?${this.q({})}`, { signal, bin: true, pri }), d = b?.byteLength ? decodeTile(new Uint8Array(b)) : {}, o = { lines: [], points: [] };
    for (const f of d.sequence?.features || []) for (const g of f.geom) { const pts = []; for (let i = 0; i < g.length; i += 2) pts.push(fromTile(t, d.sequence.extent, g[i], g[i + 1])); o.lines.push({ pts, pano: !!f.props.is_pano, seq: f.props.id }); }
    for (const f of d.image?.features || []) o.points.push({ id: 'ml:' + f.props.id, lonlat: fromTile(t, d.image.extent, f.geom[0][0], f.geom[0][1]), heading: f.props.compass_angle, pano: !!f.props.is_pano, seq: f.props.sequence_id });
    this.tiles.set(k, o); if (this.tiles.size > 24) this.tiles.delete(this.tiles.keys().next().value); return o;
  }
  /** by box: the service's radius search stops at 50 m, and a box must stay under 0.01 square degrees */
  async near(p, radius, { signal } = {}) {
    const b = bboxAround(p, Math.min(radius, 4000)), j = await this.net.get(`${GRAPH}/images?${this.q({ fields: FIELDS, bbox: b.map(v => v.toFixed(6)).join(','), limit: 25 })}`, { signal, pri: 0 });
    return (j?.data || []).filter(x => x.geometry || x.computed_geometry).map(fromImage).map(i => ({ ...i, dist: hav(p, i.lonlat) })).filter(i => i.dist <= radius * 1.42).sort((a, b) => a.dist - b.dist).slice(0, 8);
  }
  async nearest(p, o) { return (await this.near(p, 2000, o))[0] || null; }
  async image(id, { signal, pri = 0 } = {}) { if (this.items.has(id)) return this.items.get(id); const j = await this.net.get(`${GRAPH}/${encodeURIComponent(id.slice(3))}?${this.q({ fields: FIELDS })}`, { signal, pri }); if (!j?.id) throw new Error('photo not found'); const v = fromImage(j); this.items.set(id, v); if (this.items.size > 200) this.items.delete(this.items.keys().next().value); return v; }
  async neighbours(im, { signal } = {}) { const T = await Promise.all(tilesNear(im.lonlat, 14, 14).map(t => this.coverage(t, { signal, pri: 1 }))); return pickSteps(im, T.flatMap(t => t.points)); }
}
