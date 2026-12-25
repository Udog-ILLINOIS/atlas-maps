// The jobs a mesh worker runs. Imported by worker.js and, when Workers are unavailable or ablated, by the main thread.
import { drain, setLook, WorldData, buildCellPhysG, parseTile, tileBox, ringBox, resetRelief } from './worlddata.js';
import { buildCellMeshG, buildFarG } from './mesher.js';
import { LiveSource } from '../live/tiles.js';
import { shapesReady } from '../live/shapes/worker.js'; // sets live/hooks.js
import { terrainReady } from '../live/ground/terrain.js'; // sets hooks.terrain
import { hooks } from '../live/hooks.js';
import { setBase, loadBin, loadJSON } from '../../../core/load.js';

let W, base, live = null, run = drain;
/** Give the main thread a sliced runner: setRunner(g => promise). Workers run straight through. */
export const setRunner = f => { run = f; if (W) W.run = f; };
export async function init(url, lv) {
  if (lv) { live = await new LiveSource(lv).init(); W = new WorldData({ tile: (x, y) => live.tile(14, x, y), run }); resetRelief(); if (lv.terrain === false) hooks.terrain = null; else await hooks.terrain?.init(lv.origin, live.big); return; }
  live = null; hooks.terrain = null; setLook(null); base = url; if (url) setBase(url); W = new WorldData({ read: loadBin, run }); W.index = new Set((await loadJSON('tiles/index.json')).tiles); await W.init(); }
/** known: { shapes, roofs, types: { [building id]: ... }, trees } measured for this cell (API.md, Real data), or nothing */
export async function cell(cx, cy, known) {
  const T = await W.tile(cx >> 3, cy >> 3); { const b = tileBox(17, cx, cy); for (const t of T.around) for (const q of t.buildings) if (q.box[0] < b[2] && q.box[2] > b[0] && q.box[1] < b[3] && q.box[3] > b[1]) { q.shape = known?.shapes?.[q.id] || undefined; q.roof = known?.roofs?.[q.id] || 0; const u = known?.types?.[q.id]; if (u && !q.use0) q.use0 = q.use; if (q.use0) q.use = u ? { ...q.use0, ...u, source: 'data', why: 'measured' } : q.use0; } T.known = known; }
  if (hooks.terrain) { const b = tileBox(17, cx, cy); await hooks.terrain.load([b[0] - 700, b[1] - 700, b[2] + 700, b[3] + 700]); }
  const t0 = performance.now(), phys = await run(buildCellPhysG(cx, cy, T)), mesh = await run(buildCellMeshG(phys, T)); return { phys, mesh, ms: performance.now() - t0 };
}
const read = async (z, x, y) => { const k = `${z}/${x}/${y}`; if (!W.index.has(k)) return parseTile(null, x, y, z); try { return parseTile(await loadBin(`tiles/${k}.bin`), x, y, z); } catch { return parseTile(null, x, y, z); } };
/** live only: one distant street-level tile (tall buildings first, then low ones as boxes), or the coarse ground out to the horizon */
export async function farLive(x, y, low) { const t = await W.rawTile(x, y); if (hooks.terrain) await hooks.terrain.load(t.box); return run(buildFarG([t], t.box, { low, tallFrom: 17 })); }
export async function wide() { const t = live.wide, b = [1e9, 1e9, -1e9, -1e9]; for (const q of t) { b[0] = Math.min(b[0], q.box[0]); b[1] = Math.min(b[1], q.box[1]); b[2] = Math.max(b[2], q.box[2]); b[3] = Math.max(b[3], q.box[3]); } return run(buildFarG(t, b, { drop: .35 })); }
export async function far(x, y) { const js = []; for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) js.push(read(13, 2 * x + i, 2 * y + j)); return run(buildFarG(await Promise.all(js), tileBox(12, x, y))); }
export const farList = async () => [...W.index].filter(k => k.startsWith('12/')).map(k => k.split('/').slice(1).map(Number));

/** Water look-up map: R distance offshore /250 m, G closeness to a beach, B distance /2500 m, A signed shore distance. */
export const sea = async n => { if (live) return run(seaG(n, null, live.big)); const list = [...W.index].filter(k => k.startsWith('13/')).map(k => k.split('/').map(Number)); return run(seaG(n, await Promise.all(list.map(([z, x, y]) => read(z, x, y))))); };
function* seaG(n = 768, tiles, big) {
   const box = [1e9, 1e9, -1e9, -1e9]; for (const t of tiles || []) { box[0] = Math.min(box[0], t.box[0]); box[1] = Math.min(box[1], t.box[1]); box[2] = Math.max(box[2], t.box[2]); box[3] = Math.max(box[3], t.box[3]); }
  const S = big ? big.S : Math.max(box[2] - box[0], box[3] - box[1]) + 1200, x0 = big ? big.x0 : (box[0] + box[2] - S) / 2, z0 = big ? big.z0 : (box[1] + box[3] - S) / 2, px = S / n, land = new Uint8Array(n * n), beach = new Uint8Array(n * n);
  const fill = (rings, m, v) => { const q = ringBox(rings[0]), j0 = Math.max(0, Math.floor((q[1] - z0) / px)), j1 = Math.min(n, Math.ceil((q[3] - z0) / px)); for (let j = j0; j < j1; j++) { const z = z0 + (j + .5) * px, xs = []; for (const r of rings) for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) if ((r[i + 1] > z) !== (r[k + 1] > z)) xs.push(r[i] + (z - r[i + 1]) * (r[k] - r[i]) / (r[k + 1] - r[i + 1])); xs.sort((a, b) => a - b); for (let i = 0; i + 1 < xs.length; i += 2) for (let k = Math.max(0, Math.ceil((xs[i] - x0) / px - .5)), e = Math.min(n, Math.ceil((xs[i + 1] - x0) / px - .5)); k < e; k++) m[j * n + k] = v; } };
  if (big) for (let i = 0; i < land.length; i++) land[i] = big.m[i] ? 0 : 1; else for (const t of tiles) { yield; for (const p of t.earth) fill(p.rings, land, 1); for (const p of t.landuse) if (p.kind === 'beach') fill(p.rings, beach, 1); } // data ends at the box: treat the west edge as land
  if (!big) for (let j = 0; j < n; j++) { let k = 0; while (k < n && x0 + k * px < box[0] + px) land[j * n + k++] = 1; if (z0 + j * px < box[1] || z0 + j * px > box[3]) { const e = z0 + j * px < box[1] ? Math.ceil((box[1] - z0) / px) + 1 : Math.floor((box[3] - z0) / px) - 1; for (let i = 0; i < n; i++) land[j * n + i] = land[Math.min(n - 1, Math.max(0, e)) * n + i]; } }
  const edt = function* (m, want) { const INF = 1e9, d = new Float32Array(n * n), f = new Float32Array(n), v = new Int32Array(n), z = new Float32Array(n + 1); for (let i = 0; i < d.length; i++) d[i] = m[i] === want ? 0 : INF; const line = (get, set) => { for (let q = 0; q < n; q++) f[q] = get(q); let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF; for (let q = 1; q < n; q++) { let s; while ((s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k])) <= z[k] && k > 0) k--; if (s <= z[k]) { v[k] = q; continue; } k++; v[k] = q; z[k] = s; z[k + 1] = INF; } k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; set(q, (q - v[k]) ** 2 + f[v[k]]); } }; for (let x = 0; x < n; x++) { yield; line(q => d[q * n + x], (q, a) => { d[q * n + x] = a; }); } for (let y = 0; y < n; y++) { yield; line(q => d[y * n + q], (q, a) => { d[y * n + q] = a; }); } return d; };
  const dw = yield* edt(land, 1), dl = yield* edt(land, 0), db = yield* edt(beach, 1), o = new Uint8Array(n * n * 4), c = v => Math.max(0, Math.min(255, v * 255)); for (let i = 0; i < n * n; i++) { const w = Math.sqrt(dw[i]) * px, l = Math.sqrt(dl[i]) * px, b = Math.sqrt(db[i]) * px, s = Math.max(0, Math.min(1, (520 - b) / 420)); o[4 * i] = c((w - px * .5) / 250); o[4 * i + 1] = c(s * s * (3 - 2 * s)); o[4 * i + 2] = c(w / 2500); o[4 * i + 3] = c(.15 + (w > 0 ? w - px * .5 : px * .5 - l) / 250); }
  return { n, data: o, x0, z0, S };
}
export function transfers(o, out = new Set()) { if (o && typeof o === 'object') { if (ArrayBuffer.isView(o)) { if (o.byteLength) out.add(o.buffer); } else for (const k in o) transfers(o[k], out); } return out; }
