// Shared map surface for the minimap and the full map: a cache of rendered tiles plus one draw call per visible tile.
import { lonLatToTile, fromLocal, tileToLocal } from '../../../core/geo.js';
import { getBase } from '../../../core/load.js';
import { spawn } from './spawn.js';
import * as local from './maptiles.js';
const PX = local.PX, MAX = 220;
let worker, wReady = false, nextId = 1; const wait = new Map(), cache = new Map(); let busy = 0; const queue = [];
export const mapStats = { rendered: 0, worker: false, mainMs: 0 };

let live = null;
/** o: {live, origin} for the live planet, nothing for our Miami tiles. Call again to move the frame. */
export function setLive(o) { live = o; queue.length = 0; for (const t of cache.values()) { t.gone = true; t.img?.close?.(); } cache.clear(); if (wReady) worker.postMessage({ live: o }); else local.setLive(o); }
export const around = (lon, lat) => (wReady ? new Promise((r, no) => { const id = nextId++; wait.set(id, m => (m.error ? no(new Error(m.error)) : r(m))); worker.postMessage({ id, around: [lon, lat] }); }) : local.around(lon, lat));
export function initMap(o) {
  live = o || null; if (wReady) { if (o) setLive(o); return Promise.resolve(true); }
  return new Promise(async res => {
    const fallback = () => { if (wReady) return; worker?.terminate?.(); worker = null; local.setBase(getBase()); if (live) local.setLive(live); res(false); };
    try {
      worker = await spawn(new URL('./map-worker.js', import.meta.url));
      const to = setTimeout(fallback, 4000);
      worker.onerror = () => { clearTimeout(to); fallback(); };
      worker.onmessage = e => { if (e.data.ready) { clearTimeout(to); wReady = mapStats.worker = true; res(true); return; } const f = wait.get(e.data.id); wait.delete(e.data.id); f?.(e.data); };
      worker.postMessage({ base: getBase(), live });
    } catch { fallback(); }
  });
}
export const getPlaces = () => wReady ? new Promise(r => { const id = nextId++; wait.set(id, m => r(m.places || [])); worker.postMessage({ id, places: 1 }); }) : local.allPlaces();

function pump() {
  while (busy < (wReady ? 4 : 1) && queue.length) {
    const t = queue.pop(); if (t.state) continue; t.state = 1; busy++;
    const done = m => { busy--; if (t.gone) m.bmp?.close?.(); else if (m.bmp) { t.img = m.bmp; t.labels = m.labels; t.state = 2; mapStats.rendered++; } else { t.state = 0; t.fail = (t.fail || 0) + 1; t.again = performance.now() + (live ? 1500 << Math.min(5, t.fail) : 1e9 * (t.fail > 2)); } pump(); };
    if (wReady) { const id = nextId++; wait.set(id, done); worker.postMessage({ id, z: t.z, x: t.x, y: t.y }); }
    else { const t0 = performance.now(); local.renderTile(t.z, t.x, t.y, (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h })).then(r => { mapStats.mainMs = performance.now() - t0; setTimeout(() => done({ bmp: r.canvas, labels: r.labels }), 30); }, () => done({})); }
  }
}
function get(z, x, y, want) {
  const k = z * 1e12 + x * 1e6 + y; let t = cache.get(k);
  if (!t) {
    if (!want) return null;
    const loc = tileToLocal(z, x, y, 1), a = loc(0, 0), b = loc(1, 1);
    t = { z, x, y, state: 0, e0: a[0], n0: a[1], e1: b[0], n1: b[1] }; cache.set(k, t);
    if (cache.size > MAX) { let n = 0; for (const [kk, o] of cache) { if (o.state === 1) continue; o.img?.close?.(); cache.delete(kk); if (++n > 30) break; } }
  } else { cache.delete(k); cache.set(k, t); }
  if (want && !t.state && (!t.again || performance.now() > t.again) && !queue.includes(t)) queue.push(t);
  return t;
}
export const zoomFor = pxPerM => Math.max(live ? 2 : 10, Math.min(18, Math.ceil(Math.log2(pxPerM * 36043000 / PX) - 0.35)));

/** Draws the base map. The context must already map local metres (e, -n) to pixels. Returns visible labels. */
export function drawBase(ctx, e, n, radius, pxPerM, { rectW, rectH, labels = false } = {}) {
  const z = zoomFor(pxPerM), rx = rectW ?? radius, ry = rectH ?? radius;
  const [x0, y0] = lonLatToTile(...fromLocal(e - rx, n + ry), z), [x1, y1] = lonLatToTile(...fromLocal(e + rx, n - ry), z);
  const out = labels ? [] : null; let missing = 0; const base = [];
  queue.length = 0; const cz = Math.max(live ? 2 : 10, z - 3); if (cz < z) for (let y = y0 >> (z - cz); y <= y1 >> (z - cz); y++) for (let x = x0 >> (z - cz); x <= x1 >> (z - cz); x++) base.push(get(cz, x, y, true)); // one coarse tile covers the view while the fine ones are drawn
  const o = 0.6 / pxPerM; // overlap hides seams
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    let t = get(z, x, y, true);
    if (t.state === 2) { ctx.drawImage(t.img, t.e0, -t.n0, t.e1 - t.e0 + o, t.n0 - t.n1 + o); if (out) for (const l of t.labels) out.push(l); continue; }
    missing++; let hit = false;
    for (let k = 1; k <= 5; k++) { // show the closest coarser tile until this one is ready
      const p = get(z - k, x >> k, y >> k, false); if (p?.state !== 2) continue;
      const f = 1 << k, s = PX / f; ctx.drawImage(p.img, (x & (f - 1)) * s, (y & (f - 1)) * s, s, s, t.e0, -t.n0, t.e1 - t.e0 + o, t.n0 - t.n1 + o);
      if (out && p.labels) for (const l of p.labels) if (l.e >= t.e0 && l.e < t.e1 && l.n <= t.n0 && l.n > t.n1) out.push(l);
      hit = true; break;
    }
    if (!hit) for (let k = 1; k <= 2 && !hit; k++) { const f = 1 << k; for (let j = 0; j < f * f; j++) { const p = get(z + k, (x << k) + (j % f), (y << k) + (j / f | 0), false); if (p?.state === 2) { hit = true; ctx.drawImage(p.img, p.e0, -p.n0, p.e1 - p.e0 + o, p.n0 - p.n1 + o); } } } // or the finer ones already at hand
  }
  queue.sort((a, b) => Math.hypot(b.e0 - e, b.n0 - n) - Math.hypot(a.e0 - e, a.n0 - n));
  for (const t of base) if (!t.state) { const i = queue.indexOf(t); if (i >= 0) { queue.splice(i, 1); queue.push(t); } }
  pump();
  return { labels: out, missing, z };
}
