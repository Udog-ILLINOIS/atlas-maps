// Works out ground and roof colours around the player in its own worker: fetches photos within a budget, posts one map cell at a time, nearest first.
import '../shapes/worker.js'; // the same footprints as the mesh workers, so that building ids agree
import { setOrigin, fromLocal, lonLatToWorld } from '../../../../core/geo.js';
import { LiveSource } from '../tiles.js';
import { cellAt, tileBox } from '../../world/worlddata.js';
import { Photos } from './photos.js';
import { heavy, slices } from '../budget.js';
import { get, put, REV } from '../cache.js';
import { N, M, windowOf, calibrateWindowG, surveyCellG, greenOnly, wideTintG } from './survey.js';

const R = 720, FIRST = 1.6e6, PER_M = 900, RECAL = 2500;
let S = null, P = null, K = null, Kat = null, focus = null, moved = 0, busy = false; const tiles = new Map(), done = new Map(), scan = new Map(), photo = new Map(), stats = { cells: 0, roofs: 0, bytes: 0, ms: 0, source: '', why: '' };
const key = (x, y) => x + '/' + y, dist = (b, x, z) => Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - z, 0, z - b[3]));
const keep = (m, n) => { while (m.size > n) m.delete(m.keys().next().value); };
async function vec(x, y) { const k = key(x, y); let p = tiles.get(k); if (p) { tiles.delete(k); tiles.set(k, p); return p; } p = S.tile(14, x, y).then(t => ({ buildings: t.buildings, roads: t.roads, water: t.water, landuse: t.landuse })); p.catch(() => tiles.delete(k)); tiles.set(k, p); keep(tiles, 6); return p; }
/** Loads everything a window of photo pixels needs -> { px, tiles } */
async function load(gx, gy, W, H) {
  const ts = [], js = []; for (let x = gx >> 8; x <= gx + W - 1 >> 8; x++) for (let y = gy >> 8; y <= gy + H - 1 >> 8; y++) { const k = key(x, y); if (!photo.has(k)) js.push(P.tile(x, y).then(t => { photo.set(k, t); if (t && !stats.source.includes(t.id)) stats.source += (stats.source && ' ') + t.id; })); else { const t = photo.get(k); photo.delete(k); photo.set(k, t); } }
  for (let x = gx >> 10; x <= gx + W - 1 >> 10; x++) for (let y = gy >> 10; y <= gy + H - 1 >> 10; y++) ts.push(vec(x, y)); await Promise.all(js); const L = await Promise.all(ts), px = (x, y) => photo.get(key(x, y)) || null; return { px, tiles: L };
}
/** Trees measured by laser wait for the photo of their cell, which tells plants from awnings and wires; without a photo here they pass as they are. */
async function sift(i, j) { const k = key(i, j), t = scan.get(k); if (!t || t === 1) return; scan.set(k, 1); let r = t; if (K) try { const l = await load(i * N - 16, j * N - 16, N + 32, N + 32); r = await heavy('detail', () => greenOnly(t, l.px, K)); stats.scanned = (stats.scanned || 0) + t.length / 5; stats.green = (stats.green || 0) + r.length / 5; } catch { /* as they are */ } postMessage({ cell: [i, j], patch: { trees: r } }, [r.buffer]); }
/** The distance: 768 x 768 pixels over some 20 km, once, and again after 6 km of driving. */
let wideAt = null; async function wide() {
  if (!K || wideAt && Math.hypot(focus.x - wideAt.x, focus.z - wideAt.z) < 6000) return; wideAt = { x: focus.x, z: focus.z }; const z = 12, [lon, lat] = fromLocal(focus.x, -focus.z), w = lonLatToWorld(lon, lat), n = 3, x0 = Math.floor(w[0] * 2 ** z - 1), y0 = Math.floor(w[1] * 2 ** z - 1), t = await P.wide(z, x0, y0, n); if (!t) return;
  const a = tileBox(z, x0, y0), b = tileBox(z, x0 + n - 1, y0 + n - 1), data = await slices('detail', wideTintG(t, K)); postMessage({ wide: { n: t.size, data, box: [a[0], a[1], b[2], b[3]] } }, [data.buffer]);
}
function next() {
  const { x: fx, z: fz, vx, vz } = focus, v = Math.hypot(vx, vz), lead = Math.min(v * 4, 200), x = fx + (v > 3 ? vx / v * lead : 0), z = fz + (v > 3 ? vz / v * lead : 0), a = cellAt(x - R, z - R), b = cellAt(x + R, z + R); let best = null, bd = R;
  for (let i = a[0]; i <= b[0]; i++) for (let j = a[1]; j <= b[1]; j++) { if (done.has(key(i, j))) continue; const d = dist(tileBox(17, i, j), x, z); if (d < bd) { bd = d; best = [i, j]; } } return best;
}
async function run() {
  if (busy || !focus) return; busy = true;
  try { while (true) {
    if (P.bytes > FIRST + moved * PER_M) { stats.why = 'budget'; break; } if (stats.cells === 10 || wideAt && stats.cells % 8 === 0) await wide(); const c = next(); if (!c) await wide(); if (!c) { stats.why = 'done'; break; } const [i, j] = c;
    if (!K || Math.hypot(focus.x - Kat.x, focus.z - Kat.z) > RECAL) { const [lon, lat] = fromLocal(focus.x, -focus.z); if (Kat) { const q = new Photos(lon, lat); q.bytes = P.bytes; P = q; } Kat = { ...focus }; const p = cellAt(focus.x, focus.z), gx = p[0] * N - 192, gy = p[1] * N - 192, l = await load(gx, gy, 512, 512), w = await heavy('detail', () => windowOf(gx, gy, 512, 512, l.px, l.tiles)); if (w.share > .3) { const n = await slices('detail', calibrateWindowG(w)); K = n; } else if (!K) { stats.why = 'no photo here'; done.set(key(i, j), 1); Kat.x = 1e9; if (done.size > 60) break; continue; } }
    done.set(key(i, j), 1); const kept = REV && `photo|${REV}|${S.live.origin}|${key(i, j)}`, had = kept && await get(kept); if (had) { if (scan.has(key(i, j))) { sift(i, j); delete had.trees; } stats.cells++; stats.kept = (stats.kept || 0) + 1; stats.roofs += Object.keys(had.roofs).length; postMessage({ cell: [i, j], patch: had, stats }, had.trees ? [had.tint.data.buffer, had.trees.buffer] : [had.tint.data.buffer]); continue; }
    const l = await load(i * N - M, j * N - M, N + 2 * M, N + 2 * M); const t0 = performance.now(), o = await slices('detail', surveyCellG(i, j, l.px, l.tiles, K)), took = performance.now() - t0; stats.ms += took; await new Promise(r => setTimeout(r, Math.min(120, took))); /* half a core at most */ stats.bytes = P.bytes; keep(photo, 36);
    if (o && kept && ![...P.bad.values()].some(Boolean)) await put(kept, o, 6e4 + o.tint.data.byteLength + (o.trees?.byteLength || 0)); if (scan.has(key(i, j))) sift(i, j); if (o) { if (scan.has(key(i, j))) delete o.trees; stats.cells++; stats.roofs += Object.keys(o.roofs).length; postMessage({ cell: [i, j], patch: o, stats }, o.trees ? [o.tint.data.buffer, o.trees.buffer] : [o.tint.data.buffer]); }
  } } catch (e) { stats.why = String(e.message || e); console.warn('ground', e); } finally { busy = false; postMessage({ stats }); }
}
(self.parts ||= {}).ground = self.onmessage = ({ data: m }) => {
  if (m.init) { setOrigin(...m.init.origin); S = new LiveSource({ parallel: 2, ...m.init }); S.lazy = true; /* names and uses are not needed here */ return; }
  if (m.trees) { const k = key(...m.cell); scan.set(k, m.trees); if (done.has(k) || stats.why === 'no photo here') sift(...m.cell); return; }
  if (m.focus) { if (!P) P = new Photos(...fromLocal(m.focus.x, -m.focus.z), { parallel: 3 }); if (focus) moved += Math.min(200, Math.hypot(m.focus.x - focus.x, m.focus.z - focus.z)); focus = m.focus; for (const k of done.keys()) if (dist(tileBox(17, ...k.split('/').map(Number)), focus.x, focus.z) > 2600) { done.delete(k); scan.delete(k); } run(); }
};
