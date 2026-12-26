// What this device has already fetched or worked out for the live world (IndexedDB): map tiles, measured shapes, ground colours, finished meshes.
// One store with a byte limit, oldest out first, so a second visit is nearly free. Without IndexedDB (Node, private windows) everything simply runs again.
const DB = 'atlas-live', LIMIT = 150e6, DAY = 864e5, MAXAGE = 30 * DAY;
/** Changes with every change of the code in a built site ('' in the source tree): results of our own computing are kept under it, so nothing an older version made is shown. */
export const REV = import.meta.url.match(/-([A-Z0-9]{8})\.js$/)?.[1] || '';
export const stats = { hit: 0, miss: 0, put: 0 };
let opened = null; const db = () => opened ||= new Promise(ok => {
  try {
    if (typeof indexedDB === 'undefined') return ok(null); const r = indexedDB.open(DB, 1), t = setTimeout(() => ok(null), 3000); t.unref?.();
    r.onupgradeneeded = () => { const s = r.result.createObjectStore('c', { keyPath: 'k' }); s.createIndex('t', ['t', 'n']); r.result.createObjectStore('m'); try { indexedDB.deleteDatabase('atlas-shapes'); /* what this one replaces */ } catch { /* stays */ } };
    r.onsuccess = () => { clearTimeout(t); r.result.onversionchange = () => { r.result.close(); opened = null; }; ok(r.result); }; r.onerror = () => { clearTimeout(t); ok(null); };
  } catch { ok(null); }
});
const ask = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
/** -> what was put under k, or undefined */
export async function get(k) {
  const d = await db(); if (!d) return undefined; try {
    const r = await ask(d.transaction('c').objectStore('c').get(k)), now = Date.now(); if (!r || now - r.born > MAXAGE) { stats.miss++; return undefined; } stats.hit++;
    if (now - r.t > DAY) touch(d, k, now); return r.v;
  } catch { return undefined; }
}
const touch = (d, k, t) => { try { const s = d.transaction('c', 'readwrite').objectStore('c'), q = s.get(k); q.onsuccess = () => { if (q.result) s.put({ ...q.result, t }); }; } catch { /* not important */ } };
/** n: bytes, counted against the limit */
export async function put(k, v, n) {
  const d = await db(); if (!d || n > LIMIT / 10) return false; stats.put++; try {
    return await new Promise(ok => {
      const x = d.transaction(['c', 'm'], 'readwrite', { durability: 'relaxed' }), c = x.objectStore('c'), m = x.objectStore('m'), old = c.getKey ? c.get(k) : c.get(k); x.oncomplete = () => ok(true); x.onerror = x.onabort = () => ok(false);
      old.onsuccess = () => { const q = m.get('n'); q.onsuccess = () => {
        let sum = (q.result || 0) + n - (old.result?.n || 0); c.put({ k, v, n, t: Date.now(), born: Date.now() }); if (sum <= LIMIT) { m.put(sum, 'n'); return; }
        const cur = c.index('t').openKeyCursor(); cur.onsuccess = () => { const e = cur.result; if (!e || sum < LIMIT * .85) { m.put(Math.max(0, sum), 'n'); return; } if (e.primaryKey !== k) { sum -= e.key[1]; c.delete(e.primaryKey); } e.continue(); };
      }; };
    });
  } catch { return false; }
}
/** The kept answer for k, or make() -> Uint8Array | ArrayBuffer | null, kept. Several workers asking for the same thing at once: one makes it, the others wait for it. */
export async function once(k, make) {
  if (typeof indexedDB === 'undefined') return make(); const have = async () => { const v = await get(k); return v === undefined ? undefined : v || null; }, a = await have(); if (a !== undefined) return a;
  const go = async () => { const v = await make(); await put(k, v ?? 0, v ? v.byteLength : 50); return v; }, L = globalThis.navigator?.locks; if (!L) return go();
  let done = false, out; const c = new AbortController(), t = setTimeout(() => c.abort(), 25000); // the other one may be stuck: then ask for ourselves
  try { return await L.request('atlas-once|' + k, { signal: c.signal }, async () => { clearTimeout(t); const b = await have(); if (b !== undefined) { done = true; return out = b; } done = true; return out = await go(); }); } catch (e) { if (done) throw e; return go(); } finally { clearTimeout(t); }
}
/** A short fingerprint of plain data and typed arrays (FNV-1a over 32-bit words), the same for the same content. */
export function sign(o) {
  let h = 0x811c9dc5, g = 0x1b873593; const add = v => { h = Math.imul(h ^ v, 0x01000193); g = Math.imul(g ^ v, 0x85ebca6b) ^ g >>> 13; }, f = new Float64Array(1), i = new Int32Array(f.buffer), str = s => { add(s.length); for (let k = 0; k < s.length; k++) add(s.charCodeAt(k)); };
  const go = v => { if (v === null || v === undefined) add(7); else if (typeof v === 'number') { f[0] = v; add(i[0]); add(i[1]); } else if (typeof v === 'string') str(v); else if (typeof v === 'boolean') add(v ? 3 : 5); else if (ArrayBuffer.isView(v)) { add(v.byteLength); const b = v.byteOffset, n = v.byteLength; if (b % 4 === 0) { const w = new Int32Array(v.buffer, b, n >> 2); for (let k = 0; k < w.length; k++) add(w[k]); } for (let k = b % 4 === 0 ? n & ~3 : 0, u = new Uint8Array(v.buffer, b, n); k < n; k++) add(u[k]); } else if (Array.isArray(v)) { add(v.length); for (const q of v) go(q); } else for (const k of Object.keys(v).sort()) { if (v[k] === undefined) continue; str(k); go(v[k]); } }; go(o); return (h >>> 0).toString(36) + (g >>> 0).toString(36);
}
/** One map tile -> ArrayBuffer, or null where the map has none: loaded once for the page and all its workers. Do not write into it. */
export const mapTile = u => once('tile|' + u, async () => { const r = await fetch(u, { credentials: 'omit' }); if (r.status === 404 || r.status === 204) return null; if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); });
