// Measures the buildings around the player, in its own worker: decides what to fetch, fetches it within a budget, and posts finished shapes per map cell.
import './worker.js';
import { setOrigin, fromLocal } from '../../../../core/geo.js';
import { LiveSource } from '../tiles.js';
import { cellAt, tileBox, inPoly } from '../../world/worlddata.js';
import { hooks } from '../hooks.js';
import { Backoff } from '../backoff.js';
import { overtureTile, missing, lane } from './overture.js'; lane.kind = 'detail';
import { sources } from './providers.js';
import { localise, gather, mercBox } from './points.js';
import { loftG } from './loft.js';
import { drum, roundness } from './drum.js';
import { seating } from './draw.js';
import { pack } from './pack.js';
import { measureG } from './measure.js';
import { Store } from './store.js';
import { findTrees } from '../ground/trees.js';
import { heavy, slices, setUrgent } from '../budget.js';
import { sign } from '../cache.js';
const post = (m, t) => self.parts.ground ? postMessage({ scan: m }, t || []) : postMessage(m, t || []); // beside the photos in one worker: survey-worker.js

const FIRST = 40e6, PER_M = 14000, IDLE = 600e3 /* bytes a second while standing */, BPP = 6.6, VERSION = 35;
// two passes: a thin one (2.5 m between points) gives every building its true height and rough form, a dense one (1.2 m) the shape, close by
const NEAR = [0, 330, 170], NEARBIG = [0, 800, 420], STEP = [0, 2.5, 1.25];
hooks.buildings = (x, y) => overtureTile(x, y, 60000); // no hurry here, and shapes belong on the real outlines
let asked = 0, hold = false; const held = [], calm = () => hold ? new Promise(r => { held.push(r); }) : null; // the street in view comes first: no fetching, no decoding, no measuring while it is being built
let S = null, focus = null, moved = 0, started = 0, spent = 0, busy = false, store = null, src = null, srcAt = null, abort = null, target = null; const high = new Set() /* cells with something tall: seen from afar, so measured early */, tiles = new Map(), done = new Map();
const stats = { bytes: 0, still: 0, cells: 0, shapes: 0, rejected: 0, cached: 0, ms: 0, tris: 0, source: '', why: '' }, key = (x, y) => x + '/' + y;
const big = q => q.A > 1800 || q.h > 32 || star(q);
/** What people steer by: large or tall things, and named ones of some size. */
const star = q => q.star ??= q.A > 4000 || q.mapH && q.h > 60 || !!q.o?.name && (q.A > 1500 || q.h > 40 && q.A > 150 || q.A > 400 && FAMED.test(q.o.class || '')), FAMED = /stadium|cathedral|church|basilica|mosque|temple|synagogue|museum|theat|opera|monument|tower|castle|palace|government|civic|library|train_station/, stars = new Set() /* cells with one */, STAR = 300;
async function tile(x, y) { const k = key(x, y); let p = tiles.get(k); if (!p) { p = S.tile(14, x, y).then(t => { const m = new Map(); for (const q of t.buildings) { if (q.A < 30 || q.mh > 2 && !q.o?.parent) continue; q.mapH = !!q.o?.mapH; const c = cellAt(q.cx, q.cz), n = key(...c); if (q.mapH && q.h > 45) high.add(n); if (star(q)) stars.add(n); const l = m.get(n); if (l) l.push(q); else m.set(n, [q]); } m.sure = !missing(x, y); m.ways = [...t.roads || [], ...t.paths || []]; return m; }); p.catch(() => tiles.delete(k)); tiles.set(k, p); if (tiles.size > 6) tiles.delete(tiles.keys().next().value); } return p; }
const dist = (b, x, z) => Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - z, 0, z - b[3]));
const budget = () => FIRST + moved * PER_M + Math.max(0, stats.still - 15) * IDLE - spent;

/** The next piece of work: nearest cells first; in distant cells only what stands out. A cell remembers per building which pass it has had. */
async function next() {
  const f = focus, v = Math.hypot(f.vx, f.vz), lead = Math.min(v * 3, 120), x = f.x + (v > 3 ? f.vx / v * lead : 0), z = f.z + (v > 3 ? f.vz / v * lead : 0), a = cellAt(x - NEARBIG[1], z - NEARBIG[1]), b = cellAt(x + NEARBIG[1], z + NEARBIG[1]), L = [];
  { const o = cellAt(x - STAR, z - STAR), e = cellAt(x + STAR, z + STAR); for (let i = o[0] >> 3; i <= e[0] >> 3; i++) for (let j = o[1] >> 3; j <= e[1] >> 3; j++) await tile(i, j).catch(() => {}); } // to know where the landmarks are
  for (let i = a[0]; i <= b[0]; i++) for (let j = a[1]; j <= b[1]; j++) { const d = dist(tileBox(17, i, j), x, z), had = done.get(key(i, j))?.had || {}; for (const p of [1, 2]) { if (d < STAR && stars.has(key(i, j)) && !had['b' + p] && !had['a' + p]) L.push([p === 1 ? d * .1 - 200 : d * .3 + 30, i, j, p, 'b']); /* landmarks close by before everything else */ if (d < NEAR[p] && !had['a' + p]) L.push([d + (p - 1) * 70, i, j, p, 'a']); else if (d < NEARBIG[p] && !had['b' + p] && !had['a' + p]) L.push([high.has(key(i, j)) ? d * .4 + (p - 1) * 90 : d * .8 + 60 + (p - 1) * 70, i, j, p, 'b']); } }
  L.sort((p, q) => p[0] - q[0]);
  let poor = false, later = 0; for (const [, i, j, p, kind] of L) { let m; try { m = await tile(i >> 3, j >> 3); } catch { continue; } const D = done.get(key(i, j)) || { had: {}, shapes: {}, seen: new Map() }; done.set(key(i, j), D); const todo = (m.get(key(i, j)) || []).filter(q => (D.seen.get(q.id) || 0) < p && (kind === 'a' || big(q))); if (!todo.length) { D.had[kind + p] = true; continue; } const f = D.fail?.[kind + p]; if (f && !f.open) { later = Math.min(later || Infinity, f.until); continue; } if (D.need?.[kind + p] > budget()) { poor = true; continue; } return { i, j, p, kind, D, todo }; } return later ? { later } : poor ? 'budget' : null;
}
async function run() {
  if (busy || !focus) return; busy = true;
  try { while (true) {
    await calm(); if (!srcAt || Math.hypot(focus.x - srcAt.x, focus.z - srcAt.z) > 900) { const at = { x: focus.x, z: focus.z }, S = await sources(...fromLocal(focus.x, -focus.z)); if (S.failed && !S.length) { if (!src?.length) { stats.why = SILENT; break; } } else { src = S; srcAt = at; stats.source = src.map(s => s.id).join(' '); } }
    if (!src.length) { stats.why = 'no open scan here'; break; } const w = await next(); if (!w) { stats.why = 'done'; break; } if (w === 'budget') { stats.why = w; break; } if (w.later) { stats.why = SILENT; break; }
    setUrgent(dist(tileBox(17, w.i, w.j), focus.x, focus.z) < (w.p === 1 ? 90 : 30) || stars.has(key(w.i, w.j)) && w.p === 1); // the buildings next to the player and the landmarks make a place: they come even when frames are late
    try { if (!await work(w)) break; delete w.D.fail?.[w.kind + w.p]; } catch (e) { if (e.name === 'AbortError') throw e; const F = w.D.fail ||= {}, k = w.kind + w.p; stats.failed = (stats.failed || 0) + 1; if (e.until) F[k] = { until: e.until, get open() { return Date.now() >= this.until; } }; else (F[k] = F[k]?.fail ? F[k] : new Backoff()).fail(); if (!e.down) console.warn('shapes', e); } // this piece stays wanted and is tried again later; others go on
  } } catch (e) { if (e.name !== 'AbortError') { stats.why = String(e.message || e); console.warn('shapes', e); } } finally { busy = false; setUrgent(false); stats.bytes = spent; post({ stats }); }
}
const SILENT = 'scan server not answering, trying again';
async function work({ i, j, p, kind, D, todo }) {
  const s = src[0], id = `${VERSION}|${s.id}|${i}/${j}/${kind}${p}`, box = tileBox(17, i, j), old = await store.get(id); target = box;
  const finish = got => { for (const q of todo) { D.seen.set(q.id, p); if (got[q.id]) D.shapes[q.id] = got[q.id]; } D.had[kind + p] = true; if (got.trees?.length) post({ cell: [i, j], trees: got.trees }); emit(i, j, D, todo); return true; }; if (old) { stats.cached++;
    // the finer pass of an earlier visit is taken in the same step: a building never goes back to its rough form first
    const next = p === 1 && await store.get(`${VERSION}|${s.id}|${i}/${j}/${kind}2`), put = (o, n) => { for (const q of todo) { D.seen.set(q.id, n); if (n === 2 && (D.shapes[q.id]?.loft || D.shapes[q.id]?.inner)) delete D.shapes[q.id]; if (o[q.id]) D.shapes[q.id] = o[q.id]; } D.had[kind + n] = true; if (o.trees?.length) post({ cell: [i, j], trees: o.trees }); };
    put(old, p); if (next) { stats.cached++; put(next, 2); } emit(i, j, D, todo); return true; }
  const lat = fromLocal(0, -(box[1] + box[3]) / 2)[1], got = {}; let res = null; for (const q of todo) q.want = [q.box[0] - 9, q.box[1] - 9, q.box[2] + 9, q.box[3] + 9];
  // everything tall is looked at as a whole first, with all its parts, in whatever cell they are
  const home = await tile(i >> 3, j >> 3), { every, group, whole, byId } = home.sorted ||= sorted(home), tall = new Map(); { for (const q of todo) { const id = q.o?.bid || q.id; if (tall.has(id) || !q.o) continue; const L = whole.get(id) || [], H = L.reduce((m, p) => p.mapH ? Math.max(m, p.h) : m, 0); if (H < 45) { tall.set(id, null); continue; } const b = [1e9, 1e9, -1e9, -1e9]; for (const p of L) { b[0] = Math.min(b[0], p.box[0] - 9); b[1] = Math.min(b[1], p.box[1] - 9); b[2] = Math.max(b[2], p.box[2] + 9); b[3] = Math.max(b[3], p.box[3] + 9); } const k = id + '/' + p, had = lofts.get(k); tall.set(id, { L, H, b, k }); if (had === undefined) q.want = b; } } for (const q of todo) if (!tall.get(q.o?.bid || q.id) && tiers(q, group.get(q.o?.parent))) q.want = null; /* drawn from the map: no points needed */ const ask = todo.filter(q => q.want); if (!ask.length) { stats.mapped = (stats.mapped || 0) + todo.length; return finish(got); } abort = new AbortController();
  let lost = null; for (const c of src) { const e = c.ept; if (e.rest && !e.rest.open) { lost = new Error(c.id); lost.until = e.rest.until; continue; } try { await e.init(); e.rest = null; } catch (x) { if (x.down) throw x; (e.rest ||= new Backoff()).fail(); lost = Object.assign(x, { until: e.rest.until }); continue; } const fine = e.depthFor(STEP[2], lat), depth = Math.min(fine, e.depthFor(STEP[p], lat)), b0 = e.bytes, N = (await e.find(ask.map(q => ({ box: mercBox(q.want), depth: q.depth = p === 2 && e.big && big(q) ? Math.max(depth, e.depthFor(e.big)) : depth })))).filter(n => n.d >= Math.min(depth, e.least ?? fine - 1)); spent += e.bytes - b0; if (N.length) { res = { e, N, depth }; break; } }
  if (!res && lost) throw lost; if (!res) { stats.rejected += todo.length; return finish(got); }
  const { e, N, depth } = res, cost = N.reduce((a, n) => a + (e.open.has(n.key) ? 0 : n.n * (n.size ? n.size / n.n : BPP)), 0); if (cost > budget()) { (D.need ||= {})[kind + p] = cost; return true; } /* something cheaper may still fit */ if (self.WORKLOG) self.WORKLOG({ i, j, p, kind, cost, n: N.length, depth, ask: ask.map(q => [q.o?.name, q.A | 0, q.h]) }); const b0 = e.bytes;
  const L = await Promise.all(limit(N, 6, async n => { await calm(); const p = await e.load(n.key, abort.signal, 60); if (!p) return null; if (!p.local) await heavy('detail', () => { if (p.local) return; p.local = localise(p); p.x = p.y = p.z = null; }); return p.local; })), t0 = performance.now(); spent += e.bytes - b0;
  await slices('detail', (function* () {
  for (const t of tall.values()) if (t) { let r = lofts.get(t.k); if (r === undefined) { yield; r = null; try { const top = t.L.reduce((a, b) => b.A > a.A ? b : a), pts = gather(L, t.b); yield; const s = yield* loftG(top, t.L.map(q => q.rings[0]), pts, { spacing: e.spacing(depth, lat), known: t.H, used: t.L.some(q => q.o.floors || q.o.class || q.o.subtype) }); if (s) r = { s, own: top.id, hide: s.crown ? new Set(t.L.filter(q => q.h > s.crown + 2 && over(q, s.loft[0].r[0]) > .6).map(q => q.id)) : null }; if (r?.hide && !r.hide.has(r.own)) { const o = t.L.filter(q => r.hide.has(q.id)).sort((a, b) => b.A - a.A)[0]; r = o ? { ...r, own: o.id } : null; } yield; if (!r) r = drums(t.L, L, e.spacing(depth, lat)); } catch (err) { console.warn('loft', t.k, err); } lofts.set(t.k, r); if (lofts.size > 300) lofts.delete(lofts.keys().next().value); } t.r = r; }
  todo.sort((a, b) => b.A - a.A); for (const q of todo) {
    let T = tall.get(q.o?.bid || q.id)?.r; if (Array.isArray(T)) T = T.find(r => r.hide.has(q.id)); if (D.shapes[q.id]?.loft || D.shapes[q.id]?.inner) delete D.shapes[q.id]; /* the thin pass may have seen a taper where there is none */ if (T && (!T.hide || T.hide.has(q.id))) { got[q.id] = q.id === T.own ? T.s : { ...NONE, h: q.h }; stats.lofts = (stats.lofts || 0) + (q.id === T.own ? 1 : 0); continue; }
    yield;
    if (q.o?.parent && q.peak === undefined) { q.peak = 0; for (const p of group.get(q.o.parent)) if (p !== q && p.A <= q.A && p.A > q.A * .04 && p.h > q.h && within(p, q)) q.peak = Math.max(q.peak, p.h); } // tiers stacked on this one belong to what the scan shows
    if (inner(q, byId, got) || inner(q, byId, D.shapes, got)) { got[q.id] = { ...NONE, h: q.h }; continue; }
    if (tiers(q, group.get(q.o?.parent))) { stats.mapped = (stats.mapped || 0) + 1; continue; }
    const pts = beside(q, gather(L, q.want)); let r = null; if (pts.n > 12) try { r = yield* measureG(q, pts, { spacing: e.spacing(q.depth, lat) }); } catch (err) { console.warn('shape', q.id, err); }
    if (r && SPORT.test(q.o?.class || '')) { const f = field(q, every); if (f) r.field = f; let a = 0, n = 0; const seats = seating(r, q.rings); for (const f of r.faces) if (f.p) { n += f.A; if (seats.has(f)) a += f.A; } r.stands = a > n * .3; }
    if (r) { got[q.id] = r; stats.shapes++; for (const f of r.faces) stats.tris += f.t.length / 3; stats.tris += r.edges.length / 7 * 2; } else stats.rejected++;
  } })(), calm);
  if (kind === 'a' && p === 2) try { const m = await tile(i >> 3, j >> 3); await heavy('detail', () => { const B = [...m.values()].flat().filter(q => q.box[0] < box[2] && q.box[2] > box[0] && q.box[1] < box[3] && q.box[3] > box[1]), t1 = performance.now(); got.trees = findTrees({ box, pts: gather(L, box), buildings: B, roads: m.ways, ground: null }); stats.trees = (stats.trees || 0) + got.trees.length / 5; stats.treeMs = (stats.treeMs || 0) + performance.now() - t1; }); } catch (err) { console.warn('trees', err); }
  stats.ms += performance.now() - t0; stats.cells++; stats['pass' + p] = (stats['pass' + p] || 0) + 1; if ((await tile(i >> 3, j >> 3)).sure) store.put(id, got); return finish(got);
}
/** The map draws many towers as a stack of overlapping parts. The scan sees the finished stack, so what lies on a measured outline is not drawn again. */
/** The buildings of a tile, and by the whole they are part of */
function sorted(m) { const every = [...m.values()].flat(), group = new Map(), whole = new Map(), byId = new Map(), add = (M, k, q) => { const l = M.get(k); if (l) l.push(q); else M.set(k, [q]); }; for (const q of every) { if (q.o?.parent) add(group, q.o.parent, q); if (q.o?.bid !== undefined) add(whole, q.o.bid, q); add(byId, String(q.id), q); } return { every, group, whole, byId }; }
const NONE = { v: new Float32Array(0), faces: [], edges: new Float32Array(0), colliders: [], open: 0, inner: true };
/** Somebody has drawn this one tier by tier in the map: finer than a scan from the air. */
const tiers = (q, all) => { const id = q.o?.parent; if (!id || SPORT.test(q.o.class || '') /* stands slope, the map has them flat */) return false; const H = new Set(); for (const p of all) if (p.o?.parent === id && p.o.loose && p.A > 60) return false; for (const p of all) if (p.o?.parent === id && p.mapH) { if (p.mh > 2) return true; H.add(Math.round(p.h / 3)); } return H.size >= 4; };
/** Round towers among the parts of one building, each with everything that stands inside its outline. -> [{ s, own, hide }] or null */
function drums(parts, L, spacing) {
  const out = [], taken = new Set(), drawn = tiers(parts[0], parts); for (const q of [...parts].sort((a, b) => b.A - a.A)) { if (q.h < 45 || taken.has(q.id) || !roundness(q.rings[0])) continue; const s = drum(q, gather(L, [q.box[0] - 9, q.box[1] - 9, q.box[2] + 9, q.box[3] + 9]), { spacing }); if (!s || drawn && !s.balconies && !s.openFloors) continue; const hide = new Set([q.id]); for (const p of parts) if (p.A <= q.A && over(p, q.rings[0]) > .8) hide.add(p.id); for (const id of hide) taken.add(id); out.push({ s, own: q.id, hide }); }
  return out.length ? out : null;
}
/** What a round tower holds above its neighbours is not theirs, though their outlines run on below it: those points come down to the neighbour's own height. */
function beside(q, pts) {
  for (const l of lofts.values()) if (Array.isArray(l)) for (const { s, hide } of l) { const [cx, cz, r] = s.round; if (hide.has(q.id) || q.box[0] > cx + r || q.box[2] < cx - r || q.box[1] > cz + r || q.box[3] < cz - r) continue; const y = Float32Array.from(pts.y), top = s.base + Math.min(q.h || 4, s.mid * .5); for (let i = 0; i < pts.n; i++) if (y[i] > top && Math.hypot(pts.x[i] - cx, pts.z[i] - cz) < r) y[i] = top; pts = { ...pts, y }; }
  return pts;
}
/** The field that the stands of one stadium look at, when it is mapped in pieces: the middle of them all, unless something stands there. */
function field(q, all) {
  if (!SPORT.test(q.o?.class || '') || !q.o.bid) return null; const L = all.filter(p => p.o?.bid === q.o.bid); if (L.length < 3) return null; let A = 0, x = 0, z = 0; for (const p of L) { const c = middle(p.rings[0]); A += p.A; x += c[0] * p.A; z += c[1] * p.A; } x /= A; z /= A;
  return A > 3000 && !L.some(p => inPoly(p.rings, x, z)) ? [x, z] : null;
}
const SPORT = /stadium|grandstand|arena|sports/, middle = r => { let a = 0, x = 0, z = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const k = (r[j] - r[0]) * (r[i + 1] - r[1]) - (r[i] - r[0]) * (r[j + 1] - r[1]); a += k; x += k * (r[j] + r[i] - 2 * r[0]) / 3; z += k * (r[j + 1] + r[i + 1] - 2 * r[1]) / 3; } return [r[0] + x / (a || 1), r[1] + z / (a || 1)]; };
const over = (q, ring) => share(q, { rings: [ring] }), lofts = new Map();
/** newer: shapes that count instead of the ones in got */
const inner = (q, byId, got, newer) => { for (const id in got) { if (got[id].inner || newer?.[id]) continue; for (const p of byId.get(id) || []) if (p !== q && p.A >= q.A && within(q, p)) return true; } return false; };
const within = (q, p) => q.box[0] > p.box[0] - 1 && q.box[1] > p.box[1] - 1 && q.box[2] < p.box[2] + 1 && q.box[3] < p.box[3] + 1 && share(q, p) > .8;
const share = (q, p) => { const b = q.box; let n = 0, k = 0; for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const x = b[0] + (b[2] - b[0]) * (i + .5) / 8, z = b[1] + (b[3] - b[1]) * (j + .5) / 8; if (inPoly(q.rings, x, z)) { n++; if (inPoly(p.rings, x, z)) k++; } } return n ? k / n : 0; };
const limit = (L, n, f) => { let k = 0; const out = L.map(() => { let ok, no; const p = new Promise((a, b) => { ok = a; no = b; }); p.catch(() => {}); return { p, ok, no }; }), go = async () => { while (k < L.length) { const i = k++; try { out[i].ok(await f(L[i])); } catch (e) { out[i].no(e); } } }; for (let i = 0; i < n; i++) go(); return out.map(o => o.p); };
/** A cell gets its own shapes; neighbours only those with open ground that reach into them (they change where one can walk). */
function emit(i, j, D, todo) {
  const send = new Map([[key(i, j), [i, j, D]]]); for (const q of todo) { const s = D.shapes[q.id]; if (!s || !(s.open > .02)) continue; const a = cellAt(q.box[0], q.box[1]), b = cellAt(q.box[2], q.box[3]); for (let x = a[0]; x <= b[0]; x++) for (let y = a[1]; y <= b[1]; y++) { if (x === i && y === j) continue; const k = key(x, y), E = done.get(k) || { had: {}, shapes: {}, seen: new Map() }; done.set(k, E); E.shapes[q.id] = s; send.set(k, [x, y, E]); } }
  stats.bytes = spent; for (const [x, y, E] of send.values()) if (Object.keys(E.shapes).length) { const p = pack(E.shapes), g = sign(p); if (E.sent === g) continue; E.sent = g; /* nothing new: no new mesh */ post({ cell: [x, y], shapes: p, star: todo.some(star) }, [p.pack.buffer]); } post({ stats }); if (focus) for (const k of [...done.keys()]) if (dist(tileBox(17, ...k.split('/').map(Number)), focus.x, focus.z) > 2500) done.delete(k);
}
(self.parts ||= {}).scan = self.onmessage = ({ data: m }) => {
  if (m.init) { setOrigin(...m.init.origin); S = new LiveSource({ parallel: 2, ...m.init }); S.lazy = true; store = new Store(m.init.origin.join(',')); started = Date.now(); spent = 0; return; }
  if (m.hold !== undefined) { hold = m.hold; if (!hold) for (const r of held.splice(0)) r(); }
  if (m.focus) { const now = Date.now(); if (Math.hypot(m.focus.vx, m.focus.vz) < 2) stats.still += Math.min(5, (now - (asked || now)) / 1000); asked = now; if (focus) moved += Math.min(200, Math.hypot(m.focus.x - focus.x, m.focus.z - focus.z)); focus = m.focus; if (busy && target && dist(target, focus.x, focus.z) > 1100) abort?.abort(); run(); }
};
