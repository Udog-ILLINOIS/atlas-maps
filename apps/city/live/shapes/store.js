// Finished shapes on this device (IndexedDB), so that a street seen once needs no second download. Without IndexedDB nothing is kept.
const MAX = 900;
export class Store {
  constructor(frame) { this.frame = frame; this.n = 0; this.db = new Promise(ok => { try { const r = indexedDB.open('atlas-shapes', 1); r.onupgradeneeded = () => { r.result.createObjectStore('c').createIndex('t', 't'); }; r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => ok(null); } catch { ok(null); } }); }
  async tx(mode, f) { const db = await this.db; if (!db) return null; return new Promise(ok => { try { const r = f(db.transaction('c', mode).objectStore('c')); if (!r) return ok(null); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); } catch { ok(null); } }); }
  async get(k) { const r = await this.tx('readonly', s => s.get(this.frame + '|' + k)); return r ? r.v : null; }
  async put(k, v) { await this.tx('readwrite', s => s.put({ v, t: Date.now() }, this.frame + '|' + k)); if (++this.n % 25 === 1) this.trim(); }
  async trim() { const n = await this.tx('readonly', s => s.count()); if (n > MAX) this.tx('readwrite', s => { let k = n - MAX * .8; const r = s.index('t').openCursor(); r.onsuccess = () => { const c = r.result; if (c && k-- > 0) { c.delete(); c.continue(); } }; return null; }); }
}
