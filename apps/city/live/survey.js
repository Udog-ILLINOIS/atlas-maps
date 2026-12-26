// Page side of survey-worker.js: shapes.js and ground.js each hold one end; it starts with the first and stops with the last.
import { name } from './budget.js';
const all = new Map();
/** live: the object given to createWorld. part: 'scan' | 'ground'. -> { post(message, transfer), close() } */
export function survey(live, part, onmessage, onerror) {
  let s = all.get(live); if (!s) {
    const w = new Worker(new URL('./survey-worker.js', import.meta.url), { type: 'module', name: name() }); s = { w, ends: new Map() }; all.set(live, s);
    w.onmessage = e => { const m = e.data; s.ends.get(m.scan ? 'scan' : 'ground')?.onmessage({ data: m.scan || m }); }; w.onerror = e => { e.preventDefault?.(); for (const o of s.ends.values()) o.onerror(e); }; w.postMessage({ init: { origin: live.origin, tpl: live.tpl, minz: live.minz, maxz: live.maxz } });
  }
  s.ends.set(part, { onmessage, onerror }); return { post: (m, t) => s.w.postMessage(part === 'scan' ? { scan: m } : m, t || []), close() { s.ends.delete(part); if (!s.ends.size) { s.w.terminate(); all.delete(live); } } };
}
