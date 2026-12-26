// Decoding and matching for the page, off its thread.
import { local } from './index.js';
const live = new Map();
self.onmessage = async ({ data: m }) => { if (m.stop) return void live.get(m.stop)?.abort(); const c = new AbortController(); live.set(m.id, c); try { self.postMessage({ id: m.id, value: await local[m.fn](...m.args, { signal: c.signal, part: part => self.postMessage({ id: m.id, part }) }) }); } catch (e) { self.postMessage({ id: m.id, error: String(e?.message || e) }); } live.delete(m.id); };
