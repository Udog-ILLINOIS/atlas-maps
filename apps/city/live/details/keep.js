// What was looked up once stays on this device (IndexedDB, database "atlas-details"). Without IndexedDB (Node, private windows) it lives in memory for the visit.
const DAY = 864e5, LIM = { base: 20, tile: 160, card: 400 }; // entries kept per kind; a base tile is about 0.6 MB, the rest a few kB
let db; const mem = new Map();
const open = () => db ||= new Promise(ok => { try { const r = indexedDB.open('atlas-details', 1); r.onupgradeneeded = () => { for (const s of Object.keys(LIM)) r.result.createObjectStore(s).createIndex('t', 't'); }; r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); }; r.onerror = r.onblocked = () => ok(null); } catch { ok(null); } });
const tx = async (s, mode, f) => { const d = await open(); if (!d) return null; return new Promise(ok => { try { const r = f(d.transaction(s, mode).objectStore(s)); if (!r) return ok(null); r.onsuccess = () => ok(r.result ?? null); r.onerror = () => ok(null); } catch { ok(null); } }); };
/** the stored value, or undefined when there is none or it is older than `days` */
export async function get(s, k, days = 30) { const r = await tx(s, 'readonly', o => o.get(k)) || mem.get(s + k); return r && Date.now() - r.t < days * DAY ? r.v : undefined; }
export async function put(s, k, v) {
  const e = { v, t: Date.now() }; if (!await open()) { mem.set(s + k, e); if (mem.size > 400) mem.delete(mem.keys().next().value); return; }
  await tx(s, 'readwrite', o => o.put(e, k)); const n = await tx(s, 'readonly', o => o.count());
  if (n > LIM[s]) await tx(s, 'readwrite', o => { let k = n - Math.floor(LIM[s] * .8); const r = o.index('t').openCursor(); r.onsuccess = () => { const c = r.result; if (c && k-- > 0) { c.delete(); c.continue(); } }; return null; });
}
const busy = new Map();
/** One lookup at a time per key in the whole browser: the page and all its workers share the answer through the store.
 *  load() -> value to keep, or undefined for "do not keep". Rejects when load does. */
export function once(s, k, days, load) {
  const id = s + '|' + k; let p = busy.get(id); if (p) return p;
  const run = async () => { const h = await get(s, k, days); if (h !== undefined) return h; const v = await load(); if (v !== undefined) await put(s, k, v); return v; };
  p = get(s, k, days).then(h => h !== undefined ? h : globalThis.navigator?.locks ? navigator.locks.request('atlas-details|' + id, run) : run()).finally(() => busy.delete(id)); busy.set(id, p); return p;
}
