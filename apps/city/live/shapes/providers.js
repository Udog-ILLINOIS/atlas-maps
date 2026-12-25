// Who has measured the city here? A provider answers cover(lon, lat) with sources, best first:
//   { id, kind: 'points', ept } laser scans, see Ept        { id, kind: 'models', ... } finished 3D building models
import { Ept } from './ept.js';
import { CopcSet, lambert93 } from './copc.js';
import { hostOf, polite } from '../backoff.js';
const LIMIT = 30000, once = async (u, signal, range) => { const c = new AbortController(), stop = () => c.abort(signal.reason), t = setTimeout(() => c.abort(new Error('too slow')), LIMIT); signal?.addEventListener('abort', stop, { once: true }); try { const r = await fetch(u, { signal: c.signal, credentials: 'omit', headers: range ? { range } : undefined }); if (range && r.status === 200) { r.body?.cancel(); throw new Error('no byte ranges'); } if (r.status === 403 || r.status === 404) return null; if (!r.ok) throw new Error('HTTP ' + r.status); return new Uint8Array(await r.arrayBuffer()); } finally { clearTimeout(t); signal?.removeEventListener('abort', stop); } };
const fetchBytes = (u, signal, range) => polite(hostOf(u), () => once(u, signal, range), { signal });
export const net = { bytes: fetchBytes, json: async u => (await fetch(u)).json() }; // replaced in tests

/** Ring of 1/1000 degree steps -> does it hold the point? */
const holds = (r, x, y) => { let c = false, X = 0, Y = 0; for (let i = 0; i < r.length; i += 2) { X += r[i]; Y += r[i + 1]; } let ax = X, ay = Y; X = Y = 0; for (let i = 0; i < r.length; i += 2) { X += r[i]; Y += r[i + 1]; if ((Y > y) !== (ay > y) && x < (ax - X) * (y - Y) / (ay - Y) + X) c = !c; ax = X; ay = Y; } return c; };
const open = new Map(); let index = null;
export const usgs = {
  name: 'USGS 3DEP', region: 'United States', licence: 'public domain', attribution: 'Building shapes: USGS 3D Elevation Program',
  near: (lon, lat) => lat > 13 && lat < 72 && (lon < -64 || lon > 144),
  async cover(lon, lat) {
    index ||= net.json(new URL('./usgs.json', import.meta.url)).catch(e => { index = null; throw e; }); const out = [];
    for (const [id, year, dens, R] of await index) if (dens > .8 && R.reduce((c, r) => c !== holds(r, lon * 1000, lat * 1000), false)) out.push({ id, year, score: year + Math.min(6, dens) * .7 });
    return out.sort((a, b) => b.score - a.score).slice(0, 3).map(s => { let e = open.get(s.id); if (!e) open.set(s.id, e = { ...s, kind: 'points', provider: usgs, ept: new Ept(`https://s3-us-west-2.amazonaws.com/usgs-lidar-public/${s.id}/ept.json`, net.bytes) }); return e; });
  },
};
/** France: 1 km files named by their north-west corner, kept in blocks of 50 km (two letters) or odd shapes (boxes). */
let blocks = null, france = null;
export const ign = {
  name: 'IGN LiDAR HD', region: 'France', licence: 'Licence Ouverte 2.0', attribution: 'Building shapes: IGN LiDAR HD',
  near: (lon, lat) => lat > 41.2 && lat < 51.2 && lon > -5.3 && lon < 9.7,
  async cover(lon, lat) {
    const B = await (blocks ||= net.json(new URL('./ign.json', import.meta.url)).catch(e => { blocks = null; throw e; })), km = v => Math.floor(v / 1000), L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', p = (n, l) => String(n).padStart(l, '0');
    const tiles = b => { const out = []; for (let x = km(b[0]); x <= km(b[2]); x++) for (let y = km(b[1]) + 1; y <= km(b[3]) + 1; y++) { const c = new Set(), add = (i, j) => { for (const d of B.grid[(L[i] || '') + (L[j] || '')] || []) c.add(`${L[i]}${L[j]}_${d}`); }; for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) add(Math.floor((x + dx - 136) / 50), Math.floor((7083 - y - dy) / 50)); for (const [n, x0, y0, x1, y1] of B.odd) if (x >= x0 - 1 && x <= x1 + 1 && y >= y0 - 1 && y <= y1 + 1) c.add(n); if (c.size) out.push([...c].map(n => `https://data.geopf.fr/telechargement/download/LiDARHD-NUALID/NUALHD_1-0__LAZ_LAMB93_${n}/LHD_FXX_${p(x, 4)}_${p(y, 4)}_PTS_LAMB93_IGN69.copc.laz`)); } return out; };
    france ||= { id: 'IGN_LIDAR_HD', year: 2025, kind: 'points', provider: ign, ept: new CopcSet({ tiles, proj: lambert93, range: (u, a, n, s) => net.bytes(u, s, `bytes=${a}-${a + n - 1}`) }) }; return await france.ept.at(lon, lat) ? [france] : [];
  },
};
export const providers = [usgs, ign];
export async function sources(lon, lat) { const out = []; for (const p of providers) if (p.near(lon, lat)) try { out.push(...await p.cover(lon, lat)); } catch (e) { out.failed = e; /* not the same as having no scan */ } return out; }
