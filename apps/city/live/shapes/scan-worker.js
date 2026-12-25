// Measures the buildings around the player, in its own worker: decides what to fetch, fetches it within a budget, and posts finished shapes per map cell.
import './worker.js';
import { setOrigin, fromLocal } from '../../../../core/geo.js';
import { LiveSource } from '../tiles.js';
import { cellAt, tileBox, inPoly } from '../../world/worlddata.js';
import { sources } from './providers.js';
import { localise, gather, mercBox } from './points.js';
import { measure } from './measure.js';
import { Store } from './store.js';

const FIRST = 6e6, PER_M = 3000, IDLE = 40e3 /* bytes a second while standing */, BPP = 6.6, R = 270, RBIG = 750, VERSION = 1;
let S = null, focus = null, moved = 0, started = 0, spent = 0, busy = false, store = null, src = null, srcAt = null, abort = null, target = null; const tiles = new Map(), done = new Map();
const stats = { bytes: 0, cells: 0, shapes: 0, rejected: 0, cached: 0, ms: 0, tris: 0, source: '', why: '' }, key = (x, y) => x + '/' + y;
const big = q => q.A > 1800 || q.h > 32;
async function tile(x, y) { const k = key(x, y); let p = tiles.get(k); if (!p) { p = S.tile(14, x, y).then(t => { const m = new Map(); for (const q of t.buildings) { if (q.A < 30) continue; q.mapH = !!q.o?.mapH; const c = cellAt(q.cx, q.cz), n = key(...c), l = m.get(n); if (l) l.push(q); else m.set(n, [q]); } return m; }); p.catch(() => tiles.delete(k)); tiles.set(k, p); if (tiles.size > 6) tiles.delete(tiles.keys().next().value); } return p; }
const dist = (b, x, z) => Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - z, 0, z - b[3]));
const budget = () => FIRST + moved * PER_M + Math.max(0, (Date.now() - started) / 1000 - 60) * IDLE - spent;

/** The next piece of work: nearest cells first; in distant cells only what stands out. */
async function next() {
  const f = focus, v = Math.hypot(f.vx, f.vz), lead = Math.min(v * 3, 120), x = f.x + (v > 3 ? f.vx / v * lead : 0), z = f.z + (v > 3 ? f.vz / v * lead : 0), a = cellAt(x - RBIG, z - RBIG), b = cellAt(x + RBIG, z + RBIG), L = [];
  for (let i = a[0]; i <= b[0]; i++) for (let j = a[1]; j <= b[1]; j++) { const d = dist(tileBox(17, i, j), x, z), lvl = d < R ? 2 : d < RBIG ? 1 : 0, have = done.get(key(i, j))?.lvl || 0; if (lvl > have) L.push([lvl === 2 ? d * .6 : 80 + d, i, j, lvl]); }
  L.sort((p, q) => p[0] - q[0]); for (const [, i, j, lvl] of L) { let m; try { m = await tile(i >> 3, j >> 3); } catch { continue; } const all = m.get(key(i, j)) || [], D = done.get(key(i, j)) || { lvl: 0, shapes: {}, seen: new Set() }, todo = all.filter(q => !D.seen.has(q.id) && (lvl === 2 || big(q))); done.set(key(i, j), D); if (!todo.length) { D.lvl = lvl; continue; } return { i, j, lvl, D, todo }; } return null;
}
async function run() {
  if (busy || !focus) return; busy = true;
  try { while (true) {
    if (!srcAt || Math.hypot(focus.x - srcAt.x, focus.z - srcAt.z) > 900) { srcAt = { x: focus.x, z: focus.z }; src = await sources(...fromLocal(focus.x, -focus.z)); stats.source = src.map(s => s.id).join(' '); }
    if (!src.length) { stats.why = 'no open scan here'; break; } const w = await next(); if (!w) { stats.why = 'done'; break; } if (!await work(w)) break;
  } } catch (e) { if (e.name !== 'AbortError') { stats.why = String(e.message || e); console.warn('shapes', e); } } finally { busy = false; stats.bytes = spent; postMessage({ stats }); }
}
async function work({ i, j, lvl, D, todo }) {
  const s = src[0], id = `${VERSION}|${s.id}|${i}/${j}/${lvl}`, box = tileBox(17, i, j), old = await store.get(id); target = box;
  if (old) { for (const q of todo) { D.seen.add(q.id); if (old[q.id]) D.shapes[q.id] = old[q.id]; } stats.cached++; D.lvl = lvl; emit(i, j, D, todo); return true; }
  const lat = fromLocal(0, -(box[1] + box[3]) / 2)[1], got = {};
  for (const part of [todo.filter(big), todo.filter(q => !big(q))]) {
    if (!part.length) continue; let res = null; for (const q of part) q.want = [q.box[0] - 9, q.box[1] - 9, q.box[2] + 9, q.box[3] + 9]; abort = new AbortController();
    for (const c of src) { const e = c.ept; try { await e.init(); } catch { continue; } const depth = e.depthFor(1.25, lat), N = (await e.find(part.map(q => ({ box: mercBox(q.want), depth })))).filter(n => n.d > depth - 2); if (N.length) { res = { e, N, depth }; break; } }
    if (!res) continue; const { e, N, depth } = res, b0 = e.bytes, cost = N.reduce((a, n) => a + (e.open.has(n.key) ? 0 : n.n * BPP), 0); if (cost > budget()) { stats.why = 'budget'; return false; }
    const L = await Promise.all(limit(N, 6, async n => { const p = await e.load(n.key, abort.signal, 48); if (!p) return null; if (!p.local) { p.local = localise(p); p.x = p.y = p.z = null; } return p.local; })), t0 = performance.now(); spent += e.bytes - b0;
    part.sort((a, b) => b.A - a.A); for (const q of part) { if (inner(q, todo, got)) { got[q.id] = { ...NONE, h: q.h }; continue; } const pts = gather(L, q.want); let r = null; if (pts.n > 12) try { r = measure(q, pts, { spacing: e.spacing(depth, lat) }); } catch (err) { console.warn('shape', q.id, err); } if (r) { got[q.id] = r; stats.shapes++; for (const f of r.faces) stats.tris += f.t.length / 3; stats.tris += r.edges.length / 7 * 2; } else stats.rejected++; } stats.ms += performance.now() - t0;
  }
  for (const q of todo) { D.seen.add(q.id); if (got[q.id]) D.shapes[q.id] = got[q.id]; } D.lvl = lvl; stats.cells++; store.put(id, got); emit(i, j, D, todo); return true;
}
/** The map draws many towers as a stack of overlapping parts. The scan sees the finished stack, so what lies on a measured outline is not drawn again. */
const NONE = { v: new Float32Array(0), faces: [], edges: new Float32Array(0), colliders: [], open: 0, inner: true };
const inner = (q, all, got) => all.some(p => p !== q && p.A >= q.A && got[p.id] && !got[p.id].inner && q.box[0] > p.box[0] - 1 && q.box[1] > p.box[1] - 1 && q.box[2] < p.box[2] + 1 && q.box[3] < p.box[3] + 1 && share(q, p) > .8);
const share = (q, p) => { const b = q.box; let n = 0, k = 0; for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const x = b[0] + (b[2] - b[0]) * (i + .5) / 8, z = b[1] + (b[3] - b[1]) * (j + .5) / 8; if (inPoly(q.rings, x, z)) { n++; if (inPoly(p.rings, x, z)) k++; } } return n ? k / n : 0; };
const limit = (L, n, f) => { let k = 0; const out = L.map(() => { let ok, no; const p = new Promise((a, b) => { ok = a; no = b; }); p.catch(() => {}); return { p, ok, no }; }), go = async () => { while (k < L.length) { const i = k++; try { out[i].ok(await f(L[i])); } catch (e) { out[i].no(e); } } }; for (let i = 0; i < n; i++) go(); return out.map(o => o.p); };
/** A cell gets its own shapes; neighbours only those with open ground that reach into them (they change where one can walk). */
function emit(i, j, D, todo) {
  const send = new Map([[key(i, j), [i, j, D]]]); for (const q of todo) { const s = D.shapes[q.id]; if (!s || !(s.open > .02)) continue; const a = cellAt(q.box[0], q.box[1]), b = cellAt(q.box[2], q.box[3]); for (let x = a[0]; x <= b[0]; x++) for (let y = a[1]; y <= b[1]; y++) { if (x === i && y === j) continue; const k = key(x, y), E = done.get(k) || { lvl: 0, shapes: {}, seen: new Set() }; done.set(k, E); E.shapes[q.id] = s; send.set(k, [x, y, E]); } }
  stats.bytes = spent; for (const [x, y, E] of send.values()) if (Object.keys(E.shapes).length) postMessage({ cell: [x, y], shapes: E.shapes }); postMessage({ stats }); if (focus) for (const k of [...done.keys()]) if (dist(tileBox(17, ...k.split('/').map(Number)), focus.x, focus.z) > 2500) done.delete(k);
}
self.onmessage = ({ data: m }) => {
  if (m.init) { setOrigin(...m.init.origin); S = new LiveSource({ parallel: 2, ...m.init }); store = new Store(m.init.origin.join(',')); started = Date.now(); spent = 0; return; }
  if (m.focus) { if (focus) moved += Math.min(200, Math.hypot(m.focus.x - focus.x, m.focus.z - focus.z)); focus = m.focus; if (busy && target && dist(target, focus.x, focus.z) > 1100) abort?.abort(); run(); }
};
