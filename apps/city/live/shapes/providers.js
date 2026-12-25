// Who has measured the city here? A provider answers cover(lon, lat) with sources, best first:
//   { id, kind: 'points', ept } laser scans, see Ept        { id, kind: 'models', ... } finished 3D building models
import { Ept } from './ept.js';
const fetchBytes = async (u, signal) => { for (let i = 0; ; i++) try { const r = await fetch(u, { signal, credentials: 'omit' }); if (r.status === 403 || r.status === 404) return null; if (!r.ok) throw new Error('HTTP ' + r.status); return new Uint8Array(await r.arrayBuffer()); } catch (e) { if (i > 1 || signal?.aborted) throw e; await new Promise(k => setTimeout(k, 400 << i)); } };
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
export const providers = [usgs];
export async function sources(lon, lat) { const out = []; for (const p of providers) if (p.near(lon, lat)) try { out.push(...await p.cover(lon, lat)); } catch { /* next one */ } return out; }
