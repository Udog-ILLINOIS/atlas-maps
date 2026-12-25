import { roadServer, buffers } from './graph.js';
const run = roadServer();
self.onmessage = async ({ data: { id, q } }) => { try { const v = await run(q); self.postMessage({ id, v }, v ? buffers(v) : []); } catch (e) { self.postMessage({ id, err: String(e.message || e) }); } };
