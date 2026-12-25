// Search outside the area we have our own index for. Three sources, cheapest first:
//  1. names already on the loaded map (nothing leaves the device),  2. a small list of places that came with the page (hosted build),
//  3. Photon (photon.komoot.io, OpenStreetMap data, free, "please be fair"): asked only after a pause in typing, never for fewer than
//     three letters, one request at a time, answers cached. It gets the text and a position rounded to about 10 km, nothing else.
import { iconFor, hav, short } from './ui/util.js';
import { x2lon, y2lat } from './engine/camera.js';
export const PHOTON = 'https://photon.komoot.io/api/', PAUSE = 350;
const fold = s => short(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, '');
const words = s => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** "41.94, -87.65" or "41.94 N 87.65 W" typed by hand */
export function parsePoint(q) {
  const m = q.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])?\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?$/i); if (!m || !(q.includes('.') || q.includes(',') || m[2])) return null;
  const la = +m[1] * (/s/i.test(m[2] || '') ? -1 : 1), lo = +m[3] * (/w/i.test(m[4] || '') ? -1 : 1); return Math.abs(la) <= 85 && Math.abs(lo) <= 180 ? [lo, la] : null;
}
const PLACE = new Set(['city', 'district', 'locality', 'county', 'state', 'country', 'other']);
export function fromPhoton(f) {
  const p = f.properties || {}, g = f.geometry?.coordinates; if (!g) return null; const num = p.housenumber, us = /^(US|CA|GB|AU|NZ|IE|FR)$/.test(p.countrycode || ''), st = p.street ? num ? us ? `${num} ${p.street}` : `${p.street} ${num}` : p.street : '';
  const kind = p.type === 'street' || p.osm_key === 'highway' && p.type !== 'house' ? 'street' : p.type === 'house' || !PLACE.has(p.type) ? p.name && p.osm_key !== 'building' || p.name && !num ? 'poi' : 'address' : p.osm_key === 'place' || p.osm_key === 'boundary' ? 'place' : 'poi';
  const title = p.name || st || p.city; if (!title) return null; const sub = [p.name ? st : '', p.district && !p.city ? p.district : '', p.city, p.state !== p.city ? p.state : '', p.country].filter((x, i, a) => x && x !== title && a.indexOf(x) === i).join(', ');
  return { kind, title, subtitle: sub, lonlat: [g[0], g[1]], id: `osm${p.osm_type}${p.osm_id}`, cat: kind === 'poi' ? p.osm_value === 'yes' ? p.osm_key : p.osm_value : undefined, extent: p.extent, src: 'photon' };
}
export class World {
  constructor(app) { this.app = app; this.cache = new Map(); this.sent = 0; }
  get live() { return this.app.mode === 'live'; }
  *labels() { for (const t of this.app.map.tiles.values()) if (t.lab && t.state === 'ready') { const n = 2 ** t.z, E = t.E || 4096; for (const l of t.lab) yield [l, t, n, E]; } }
  at(l, t, n, E) { const m = l.p ? (l.p.length >> 2) << 1 : 0, x = l.p ? l.p[m] : l.x, y = l.p ? l.p[m + 1] : l.y; return [x2lon((t.x + x / E) / n), y2lat((t.y + y / E) / n)]; }
  /** names on the tiles in memory whose words start with the words typed */
  onMap(q, near, limit = 5) {
    const W = words(q); if (!W.length || W.join('').length < 2) return []; const got = new Map();
    for (const [l, t, n, E] of this.labels()) { if (!l.t || l.k === 'shield') continue; const v = l.fw ||= words(l.t); if (!W.every(w => v.some(x => x.startsWith(w)))) continue; const p = this.at(l, t, n, E), d = hav(p, near), whole = v.length === W.length ? 0 : 1, big = l.k === 'place' && l.w ? /country|state|city/.test(l.kind) ? 0 : 1 : 2, key = whole * 4 + big + Math.log2(1 + d / 1000) * .35, id = l.t + (l.k === 'place' ? '' : '|' + Math.round(p[0] * 10) + '|' + Math.round(p[1] * 10)), o = got.get(id); if (!o || key < o.key) got.set(id, { key, l, p }); }
    return [...got.values()].sort((a, b) => a.key - b.key).slice(0, limit).map(({ l, p }) => ({ kind: l.k === 'poi' ? 'poi' : l.k === 'road' ? 'street' : 'place', title: l.t.replace(/^▲ /, ''), subtitle: l.k === 'road' ? l.c === 10 ? 'Water' : 'A road' : l.k === 'poi' ? String(l.cat || '').replace(/(.)_(shop|lodging|clothing_store|restaurant|attraction|college|school|office|park|doctors|beer|sports_centre|sport)$/, '$1').replace(/_/g, ' ').replace(/^(\w[\w ]*?) \1$/, '$1').replace(/^\w/, c => c.toUpperCase()) : (l.kind || '').replace(/^\w/, c => c.toUpperCase()), lonlat: p, cat: l.k === 'poi' ? l.cat : undefined, icon: l.k === 'poi' ? l.icon : undefined, src: 'map' }));
  }
  /** the list that came with the page: [name, more, lon, lat, weight (0 biggest), category] */
  async listed(q, near, limit = 5) {
    const L = await (this.list ??= this.app.loadPlaces().catch(() => [])), W = words(q); if (!W.length) return []; const out = [];
    for (const r of L) { const v = r.w ||= words(r[0] + ' ' + (r[5] ? '' : r[1])); if (!W.every(w => v.some(x => x.startsWith(w)))) continue; const d = hav([r[2], r[3]], near); out.push([r[4] + Math.log2(1 + d / 1000) * .5 + (fold(r[0]) === fold(q) ? -6 : fold(r[0]).startsWith(fold(q)) ? -2 : 0), r]); }
    const kept = []; for (const [, r] of out.sort((a, b) => a[0] - b[0])) { if (kept.length >= limit) break; if (!kept.some(x => fold(x[0]) === fold(r[0]) && !x[5] === !r[5] && hav([x[2], x[3]], [r[2], r[3]]) < (r[5] ? 100 : x[1] === r[1] ? 2e5 : 3e4))) kept.push(r); }
    return kept.map(r => [0, r]).map(([, r]) => ({ kind: r[5] === 'street' ? 'street' : r[5] ? 'poi' : 'place', title: r[0], subtitle: r[1], lonlat: [r[2], r[3]], cat: r[5] && r[5] !== 'street' ? r[5] : undefined, src: 'list' }));
  }
  async remote(q, near, limit, signal) {
    const la = Math.round(near[1] * 10) / 10, lo = Math.round(near[0] * 10) / 10, wide = this.app.map.cam.zoom < 6, k = [q.toLowerCase(), wide ? '' : la, wide ? '' : lo, limit].join('|'); if (this.cache.has(k)) return this.cache.get(k);
    const u = new URL(PHOTON); u.searchParams.set('q', q); u.searchParams.set('limit', limit); u.searchParams.set('lang', 'en'); if (!wide) { u.searchParams.set('lat', la); u.searchParams.set('lon', lo); }
    const t = AbortSignal.timeout ? AbortSignal.any?.([signal, AbortSignal.timeout(9000)].filter(Boolean)) || signal : signal; this.sent++; /* a dropped connection is tried once more, a refusal never */ const go = () => fetch(u, { signal: t, credentials: 'omit', referrerPolicy: 'strict-origin-when-cross-origin' }); let r; try { r = await go(); } catch (e) { if (t?.aborted) throw e; await new Promise(o => setTimeout(o, 600)); if (t?.aborted) throw e; this.sent++; r = await go(); } if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { busy: r.status === 429 || r.status === 503 });
    const seen = new Set(), o = ((await r.json()).features || []).map(fromPhoton).filter(x => { if (!x) return false; const id = x.title + '|' + x.subtitle; return !seen.has(id) && seen.add(id); }); if (this.cache.size > 200) this.cache.delete(this.cache.keys().next().value); this.cache.set(k, o); return o;
  }
  merge(first, more, n) { const o = []; for (const r of [...first, ...more]) { if (o.length >= n) break; if (!o.some(x => fold(x.title) === fold(r.title) && hav(x.lonlat, r.lonlat) < (x.kind !== r.kind ? 400 : x.kind === 'place' ? 3e4 : x.kind === 'street' ? 8000 : 400))) o.push(r); } return o; }
  /** shops, parks and so on among the loaded street-level tiles, nearest first */
  category(icon, at, limit = 20) {
    const o = new Map(); for (const [l, t, n, E] of this.labels()) { if (l.k !== 'poi' || t.z < 13) continue; const ic = iconFor(l.cat, l.icon); if (ic !== icon) continue; const p = this.at(l, t, n, E), k = l.id ?? l.t + p.map(v => v.toFixed(4)); if (!o.has(k)) o.set(k, { kind: 'poi', title: l.t, subtitle: '', cat: l.cat, icon: ic, id: l.id, lonlat: p, d: hav(p, at) }); }
    return [...o.values()].sort((a, b) => a.d - b.d).slice(0, limit);
  }
  /** what is at this point, from the loaded map: a place within 25 m, else the nearest named street */
  nameAt(at) {
    let b = 60, name = '', poi = null, pd = 25; for (const [l, t, n, E] of this.labels()) { if (t.z < 13) continue; const k = 40075016.7 * Math.cos(at[1] * Math.PI / 180) / n / E, X = ((at[0] + 180) / 360 * n - t.x) * E, s = Math.sin(at[1] * Math.PI / 180), Y = ((.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - t.y) * E; if (X < -E * .1 || X > E * 1.1 || Y < -E * .1 || Y > E * 1.1) continue;
      if (l.k === 'poi') { const d = Math.hypot(l.x - X, l.y - Y) * k; if (d < pd) { pd = d; poi = l; } } else if (l.k === 'road' && l.c < 10) for (let i = 2; i < l.p.length; i += 2) { const ax = l.p[i - 2], ay = l.p[i - 1], dx = l.p[i] - ax, dy = l.p[i + 1] - ay, f = Math.max(0, Math.min(1, ((X - ax) * dx + (Y - ay) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(ax + dx * f - X, ay + dy * f - Y) * k; if (d < b) { b = d; name = l.t; } } }
    return poi ? { near: poi.t, poi } : name ? { near: name } : null;
  }
}
