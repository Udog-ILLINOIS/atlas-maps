// Finished shapes on this device (live/cache.js), so that a street seen once needs no second download.
import { get, put } from '../cache.js';
const size = o => { let n = 200; const go = v => { if (ArrayBuffer.isView(v)) n += v.byteLength; else if (v && typeof v === 'object') for (const k in v) go(v[k]); else n += 8; }; go(o); return n; };
export class Store {
  constructor(frame) { this.frame = 'shapes|' + frame + '|'; }
  async get(k) { return await get(this.frame + k) ?? null; }
  put(k, v) { return put(this.frame + k, v, size(v)); }
}
