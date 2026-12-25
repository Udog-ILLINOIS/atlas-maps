// Panoramax: a federation of open street photo servers behind one STAC catalogue (no key). https://api.panoramax.xyz/llms.txt
import { decodeTile } from '../../../core/mvt.js';
import { Polite } from './polite.js';
import { bboxAround, fromTile, hav, tilesNear, pickSteps, LICENCES } from './steps.js';
const API = 'https://api.panoramax.xyz/api', bb = b => b.map(v => v.toFixed(6)).join(',');
export function fromItem(f) {
  const p = f.properties || {}, A = f.assets || {}, io = p['pers:interior_orientation'] || {}, link = r => (f.links || []).find(l => l.rel === r), lic = LICENCES[p.license], names = [...new Set((f.providers || []).map(x => x.name).filter(Boolean))], tm = p['tiles:tile_matrix_sets']?.geovisio?.tileMatrix?.[0], tu = f.asset_templates?.tiles?.href, via = link('via'), nb = r => { const l = link(r); return l?.id && l.geometry ? { id: 'px:' + l.id, lonlat: l.geometry.coordinates.slice(0, 2), rel: r } : null; };
  const own = `https://api.panoramax.xyz/?focus=pic&pic=${f.id}`;
  return { id: 'px:' + f.id, provider: 'Panoramax', lonlat: f.geometry.coordinates.slice(0, 2), heading: typeof p['view:azimuth'] === 'number' ? p['view:azimuth'] : null, pano: +io.field_of_view === 360, fov: +io.field_of_view > 5 && +io.field_of_view < 180 ? +io.field_of_view : 62, seq: f.collection, date: p.datetimetz || p.datetime, author: names.length ? names[names.length - 1] : p['geovisio:producer'] || 'unknown author',
    licence: { name: lic?.[0] || p.license || 'see source', url: link('license')?.href || lic?.[1] || own }, link: own, host: via?.instance_name || '', thumb: A.thumb?.href, sd: A.sd?.href || A.hd?.href, hd: A.hd?.href, tiles: tu && tm ? { url: tu, cols: tm.matrixWidth, rows: tm.matrixHeight } : null, links: [nb('next'), nb('prev')].filter(Boolean) };
}
export class Panoramax {
  constructor(o = {}) { this.id = 'px'; this.name = 'Panoramax'; this.coverZoom = 15; this.net = new Polite(o); this.tiles = new Map(); this.items = new Map(); }
  keep(m, k, v, n) { m.delete(k); m.set(k, v); if (m.size > n) m.delete(m.keys().next().value); return v; }
  /** lines and points on one map tile */
  async coverage(t, { signal, pri = 3 } = {}) {
    const k = `${t.z}/${t.x}/${t.y}`; if (this.tiles.has(k)) return this.keep(this.tiles, k, this.tiles.get(k), 90);
    const b = await this.net.get(`${API}/map/2/${k}.mvt`, { signal, bin: true, pri }), d = b?.byteLength ? decodeTile(new Uint8Array(b)) : {}, o = { lines: [], points: [] };
    for (const f of d.sequences?.features || []) for (const g of f.geom) { const pts = []; for (let i = 0; i < g.length; i += 2) pts.push(fromTile(t, d.sequences.extent, g[i], g[i + 1])); o.lines.push({ pts, pano: f.props.type === 'equirectangular', seq: f.props.id }); }
    for (const f of d.pictures?.features || []) o.points.push({ id: 'px:' + f.props.id, lonlat: fromTile(t, d.pictures.extent, f.geom[0][0], f.geom[0][1]), heading: f.props.heading, pano: f.props.type === 'equirectangular', seq: f.props.first_sequence });
    return this.keep(this.tiles, k, o, 90);
  }
  async search(q, o) { const j = await this.net.get(`${API}/search?${q}`, { pri: 0, ...o }); return (j?.features || []).filter(f => f.geometry && f.assets).map(fromItem); }
  /** photos within radius metres (the service sorts by distance) */
  async near(p, radius, { signal } = {}) { const L = await this.search(`limit=8&bbox=${bb(bboxAround(p, radius))}`, { signal }); return L.map(i => ({ ...i, dist: hav(p, i.lonlat) })).filter(i => i.dist <= radius * 1.42); }
  /** the closest photo at any distance up to about 400 km: three widening boxes at most */
  async nearest(p, { signal } = {}) { for (const r of [2000, 40000, 400000]) { const L = await this.search(`limit=1&bbox=${bb(bboxAround(p, r))}`, { signal }); if (L[0]) return { ...L[0], dist: hav(p, L[0].lonlat) }; } return null; }
  async image(id, { signal, pri = 0 } = {}) { if (this.items.has(id)) return this.items.get(id); const L = await this.search(`limit=1&ids=${id.slice(3)}`, { signal, pri }); if (!L[0]) throw new Error('photo not found'); return this.keep(this.items, id, L[0], 200); }
  async neighbours(im, { signal } = {}) { const T = await Promise.all(tilesNear(im.lonlat, 14, 17).map(t => this.coverage(t, { signal, pri: 1 }).catch(e => { if (signal?.aborted) throw e; return { points: [] }; }))); return pickSteps(im, T.flatMap(t => t.points), im.links); }
}
