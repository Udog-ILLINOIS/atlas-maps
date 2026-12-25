import { api } from './brain.js';
self.onmessage = async ({ data: { id, f, a } }) => { try { const v = await api[f](a), tr = v instanceof Float32Array ? [v.buffer] : v?.segs ? [v.segs.buffer] : []; self.postMessage({ id, v }, tr); } catch (e) { self.postMessage({ id, err: String(e.message || e), code: e.code }); } };
