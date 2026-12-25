// Where map tiles come from. Two interchangeable providers behind one interface {id, kind, minz, maxz, bbox, has(z,x,y)}:
//  live  - OpenFreeMap's public planet (z0-14, OpenMapTiles schema, no key). The tile path carries a date that changes
//          every week, so the TileJSON is read at start and again when a tile path stops answering.
//  pack  - folders of our own tiles (data/out = Miami, data/world = planet overview, data/regions/<id>). Packs with "schema":"omt"
//          hold the same layers as the live planet; tiles listed under "sea" are nothing but water and have no file.
import { loader } from './load.js';
export const TILEJSON = 'https://tiles.openfreemap.org/planet';
export const LIVE_CREDIT = [['OpenFreeMap', 'https://openfreemap.org'], ['© OpenMapTiles', 'https://www.openmaptiles.org/'], ['Data from OpenStreetMap', 'https://www.openstreetmap.org/copyright']];

/** resolves to a live provider, or throws when the network or this page's security policy does not allow it */
export async function openLive({ url = TILEJSON, timeout = 6000 } = {}) {
  let blocked = false; const csp = e => { if (/openfreemap/.test(e.blockedURI || '')) { blocked = true; ctl.abort(); } }, ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeout);
  const doc = typeof document !== 'undefined' ? document : null; doc?.addEventListener('securitypolicyviolation', csp);
  try {
    const r = await fetch(url, { signal: ctl.signal, credentials: 'omit' }); if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json(), tpl = j.tiles?.[0]; if (!tpl) throw new Error('no tile address in the answer');
    return { id: 'live', kind: 'live', tpl, minz: j.minzoom ?? 0, maxz: Math.min(14, j.maxzoom ?? 14), bbox: null, has: () => true };
  } catch (e) { throw Object.assign(new Error(blocked ? 'blocked by this page' : ctl.signal.aborted ? 'no answer' : String(e.message || e)), { blocked }); }
  finally { clearTimeout(t); doc?.removeEventListener('securitypolicyviolation', csp); }
}
/** a folder of our own tiles; the index says which exist */
export async function openPack(id, base, { bbox } = {}) {
  const j = await loader(base).loadJSON('tiles/index.json'); const s = new Set(j.tiles.map(t => typeof t === 'string' ? t : t.join('/'))), sea = new Set(j.sea || []);
  return { id, kind: 'pack', base, minz: j.minzoom ?? 10, maxz: j.maxzoom ?? 14, bbox: bbox || j.bbox, omt: j.schema === 'omt', sea, has: (z, x, y) => s.has(`${z}/${x}/${y}`) || sea.has(`${z}/${x}/${y}`), list: s, bytes: j.bytes };
}
