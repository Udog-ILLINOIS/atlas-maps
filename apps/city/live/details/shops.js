// One place at a time, when its card is opened: the tags OpenStreetMap holds for exactly this thing, and the entry of the same name in Overture's places.
import { decodeTile } from '../../../../core/mvt.js';
import { once } from './keep.js';
import { placesTile } from './base.js';
import { tagsOf } from './land.js';
import { same, metres, fits, group } from './names.js';
import { hostOf, polite } from '../backoff.js';
export const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
export const net = { fetch: (...a) => fetch(...a) };
/** OpenStreetMap tags of one element ('n123', 'w5', 'r7') or null. Overpass answers a question by id in milliseconds, but is often busy: 7 s, then the next server, then without. */
export const osmTags = (id, { signal } = {}) => !/^[nwr]\d+$/.test(id || '') ? Promise.resolve(null) : once('card', 'o/' + id, 14, async () => {
  const q = `[out:json][timeout:8];${{ n: 'node', w: 'way', r: 'rel' }[id[0]]}(${id.slice(1)});out tags;`, end = new AbortController(), all = [end.signal, signal].filter(Boolean), stop = AbortSignal.any ? AbortSignal.any(all) : end.signal;
  const one = s => polite(hostOf(s), async () => { const r = await net.fetch(`${s}?data=${encodeURIComponent(q)}`, { credentials: 'omit', signal: AbortSignal.any ? AbortSignal.any([stop, AbortSignal.timeout(7000)]) : AbortSignal.timeout(7000) }); if (!r.ok) throw new Error('HTTP ' + r.status); const j = await r.json(); if (j.remark && !j.elements?.length) throw new Error(j.remark); return j.elements?.[0]?.tags || null; }, { tries: 1, signal: stop });
  const a = one(SERVERS[0]), b = new Promise((ok, no) => { let on = false; const go = () => { if (!on && !stop.aborted) { on = true; one(SERVERS[1]).then(ok, no); } }, t = setTimeout(go, 1500); a.then(() => clearTimeout(t), () => { clearTimeout(t); go(); }); }); b.catch(() => {}); try { return await Promise.any([a, b]); } finally { end.abort(); } // the second server is asked only when the first is slow or refuses
}).catch(() => null);
const json = s => { try { return JSON.parse(s); } catch { return null; } };
/** all places of a z14 tile worth trusting, small: [name, lon, lat, category, address, phone, website, brand, confidence, id, status] */
export const placesOf = (x, y, { signal } = {}) => once('tile', `s1/${x}/${y}`, 30, async () => {
  const u = await placesTile(x, y, { signal }); if (!u) return []; const L = decodeTile(u).place, out = [], n = 2 ** 14; if (!L) return out;
  for (const f of L.features) { const p = f.props, name = p['@name']; if (!name || !(p.confidence >= .55) || p.operating_status && p.operating_status !== 'open') continue; const a = json(p.addresses)?.[0], Y = (y + f.geom[0][1] / L.extent) / n;
    out.push([name, +((x + f.geom[0][0] / L.extent) / n * 360 - 180).toFixed(6), +(Math.atan(Math.sinh(Math.PI * (1 - 2 * Y))) * 180 / Math.PI).toFixed(6), p.basic_category || json(p.taxonomy)?.primary || '', a?.freeform ? [a.freeform, a.locality].filter(Boolean).join(', ') : '', json(p.phones)?.[0] || '', json(p.websites)?.[0] || '', json(p.brand)?.names?.primary || '', Math.round(p.confidence * 100) / 100, p.id]); }
  return out;
});
export function pickPlace(what, L) {
  let best = null, bs = 0; for (const r of L) { const d = metres(what.lon, what.lat, r[1], r[2]); if (d > 150) continue; const lv = same(what.name, r[0]); if (!lv || d > (lv === 2 && !(r[7] && d > 45) ? 120 : 40)) continue; /* the next branch of a chain is often just as near */ const no = /^\d+/.exec(what.address || '')?.[0]; if (no && d > 15 && /\d/.test(r[4]) && !(r[4].match(/\d+/g).some(v => Math.abs(v - no) <= 12))) continue; const c = r[3].replace(/_/g, ' '), f = fits(what.kind, c, what.name); if (!f && group(c)) continue; const s = lv * 3 + r[8] + 1 / (1 + d / 25); if (s > bs) { bs = s; best = r; } } return best;
}
export function addPlace(f, r) { const S = f.src ||= {}, C = f.conf ||= {}, set = (k, v) => { if (!v || k in f) return; f[k] = v; S[k] = 'overture'; C[k] = r[8]; }; set('address', r[4]); set('phone', r[5]); set('website', r[6]); set('brand', r[7]); set('category', r[3].replace(/_/g, ' ')); return f; }
export { tagsOf };
