// One budget for all background work of the live world, across every worker: at most two threads compute at a time.
// Lane "street" belongs to the blocks the player is about to see; lane "detail" is shared by everything that only makes them better
// (measuring, colours, rebuilding, the distance, roads far ahead) and is lent to the street when nothing else wants it. Work goes in slices of about 24 ms.
//   page:    new Worker(url, { name: budget.name() })   setPressure(0..1): how badly frames are late; 0 = all is well
//   worker:  await heavy('detail', () => compute())   or   await slices('street', generator)
// The lanes are Web Locks, so a worker that dies gives its lane back by itself, and one that hangs is passed by after a few seconds. Without locks work just goes on.
const PRE = 'atlas-budget-', SLICE = 24, PATIENCE = 5000, now = () => performance.now(), pause = ms => new Promise(r => setTimeout(r, ms));
const inWorker = typeof WorkerGlobalScope !== 'undefined' && globalThis instanceof WorkerGlobalScope;
let id = inWorker && String(globalThis.name || '').startsWith(PRE) ? globalThis.name : '', ch = null, pressure = 0, told = 0;
/** top: the longest stretches without a break, [ms, what] */
const note = (f, t) => { const L = stats.top; L.push([Math.round(t), f.label || String(f).slice(0, 70)]); L.sort((a, b) => b[0] - a[0]); L.length = Math.min(L.length, 12); };
export const stats = globalThis.__budget = { top: [], slices: 0, busy: 0, waited: 0, rested: 0, forced: 0, worst: 0, pressure: 0 };
const channel = () => { if (ch || !id || typeof BroadcastChannel === 'undefined') return ch; try { ch = new BroadcastChannel(id); ch.unref?.(); ch.onmessage = ({ data }) => { if (data === 'hello') { if (!inWorker) ch.postMessage(pressure); } else if (inWorker) { pressure = +data || 0; stats.pressure = pressure; told = now(); } }; if (inWorker) ch.postMessage('hello'); } catch { ch = null; } return ch; };
/** Page: the name to give each worker, so that they find each other. */
export const name = () => { id ||= PRE + Math.random().toString(36).slice(2); channel(); return id; };
let sent = -1, sentAt = 0;
/** Page: 0 = frames are on time, 1 = badly late. Above .6 detail work drops to about a fifteenth of one core, what stands next to the player to a quarter; the street goes on at reduced speed. Cheap to call every frame. */
export function setPressure(p) { p = Math.max(0, Math.min(1, +p || 0)); pressure = stats.pressure = p; if (Math.abs(p - sent) < .1 && !(p === 0 && sent) && !(p === 1 && sent < 1) && now() - sentAt < 2000) return; if (p === sent && now() - sentAt < 2000) return; sent = p; sentAt = now(); try { channel()?.postMessage(p); } catch { /* workers keep the last value */ } }
export const getPressure = () => { if (inWorker && now() - told > 6000) return 0; /* the page has gone quiet: do not wait for ever */ return pressure; };
const locks = () => { try { return id && globalThis.navigator?.locks || null; } catch { return null; } };
const free = () => {}; let refused = 0;
const take = (lane, o) => new Promise((ok, no) => { locks().request(id + lane, o, l => { if (!l) { ok(null); return undefined; } return new Promise(r => ok(r)); }).catch(no); });
/** -> release(). Never rejects and never waits for ever. */
export async function acquire(kind = 'detail') {
  channel(); if (!locks() || refused > 3) return free; const t0 = now(); try {
    if (kind === 'street') { const a = await take('A', { ifAvailable: true }) || await take('B', { ifAvailable: true }); if (a) return a; }
    const c = new AbortController(), t = setTimeout(() => c.abort(), PATIENCE); try { return await take(kind === 'street' ? 'A' : 'B', { signal: c.signal }); } finally { clearTimeout(t); }
  } catch (e) { stats.forced++; if (e?.name !== 'AbortError') refused++; return free; } finally { stats.waited += now() - t0; }
}
export const release = r => { try { r?.(); } catch { /* already free */ } };
let mine = Promise.resolve(); // one thread needs one lane only, however many jobs it has open
async function one(kind, f) {
  const before = mine; let next; mine = new Promise(r => { next = r; }); await before; const r = inWorker ? await acquire(kind) : free, t0 = now();
  try { return f(); } finally { const t = now() - t0; stats.slices++; stats.busy += t; stats.worst = Math.max(stats.worst, t); if (t > 60) note(f, t); release(r); next(); }
}
let urgent = false;
/** Worker: the detail work that follows is about what the player stands in front of; it goes on under pressure as well */
export const setUrgent = v => { urgent = v; };
async function rest(kind, t) {
  if (!inWorker) return; const p = getPressure(), ms = kind === 'street' ? Math.min(200, t * p * 1.2) : urgent ? Math.min(400, t * p * 3) : p > .6 ? Math.min(1500, Math.max(120, t * 14)) : Math.min(200, t * p * 3); if (ms > 2) { stats.rested += ms; await pause(ms); }
}
/** One piece of computing (no waiting inside it) -> its result */
export async function heavy(kind, f) { let t = 0; const g = () => { const t0 = now(); try { return f(); } finally { t = now() - t0; } }; g.label = String(f).slice(0, 70); const v = await one(kind, g); await rest(kind, t); return v; }
/** A generator that yields now and then -> its return value. gate: awaited between slices */
export async function slices(kind, g, gate) { let n = 0, slow = 0; const go = () => { const t0 = now(); let t = 0; slow = 0; do { const a = t; r = g.next(); n++; t = now() - t0; if (t - a > slow) { slow = t - a; go.label = `step ${n}, ${Math.round(slow)} ms`; } } while (!r.done && t < SLICE); return t; }; let r; for (;;) { await gate?.(); const t = await one(kind, go); if (r.done) return r.value; await rest(kind, t); } }
