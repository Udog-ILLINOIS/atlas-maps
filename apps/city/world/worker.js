import * as jobs from './jobs.js';
let ready; self.onmessage = async ({ data: { id, fn, args } }) => { try { if (fn === 'init') ready = jobs.init(...args); await ready; const r = fn === 'init' ? null : await jobs[fn](...args); self.postMessage({ id, r }, [...jobs.transfers(r)]); } catch (e) { self.postMessage({ id, e: String(e && e.stack || e) }); } };
