// Road data for the game: the bare graph on the main thread (for traffic and street names), full routing in a worker.
import { spawn } from './spawn.js';
import { Router } from '../../../core/router.js';
import { readPack, buildCar } from '../../../core/roadgraph.js';
import { loadBin, loadJSON, getBase } from '../../../core/load.js';
/** Free roam: the driven graph comes from live/graph.js, the GPS routes in a worker over the same tiles. o: {live, origin} */
export function liveRoutes(o) {
  let w = null, id = 1, R = null; const wait = new Map(), stats = { worker: false };
  const ready = new Promise(async res => {
    const no = () => { w?.terminate?.(); w = null; for (const f of wait.values()) f({ error: 'RETRY' }); wait.clear(); res(false); };
    try { w = await spawn(new URL('./router-worker.js', import.meta.url)); const to = setTimeout(no, 20000); w.onerror = () => { clearTimeout(to); no(); }; w.onmessage = e => { const m = e.data; if (m.ready) { clearTimeout(to); stats.worker = true; res(true); } else { const f = wait.get(m.id); wait.delete(m.id); f?.(m); } }; w.postMessage({ live: o }); } catch { no(); }
  });
  return {
    stats, ready, close() { w?.terminate?.(); for (const f of wait.values()) f({ error: 'CLOSED' }); wait.clear(); },
    async route(from, to) {
      if (await ready && w) return new Promise(r => { const k = id++; wait.set(k, r); w.postMessage({ id: k, from, to }); });
      try { if (!R) { const [{ LocalRouter }, { liveTile }] = await Promise.all([import('../../maps/localroute.js'), import('./maptiles.js')]); R = new LocalRouter((z, x, y) => liveTile(o.live.tpl, z, x, y)); } const t = performance.now(), r = (await R.route(from, to, { mode: 'car' })).routes[0]; return { route: r, ms: performance.now() - t }; } catch (e) { return { error: e.code || 'NO_ROUTE' }; }
    },
  };
}
export async function loadRoads() {
  const [meta, bin] = await Promise.all([loadJSON('graph.json'), loadBin('graph.bin')]), t0 = performance.now(), pack = readPack(bin, meta);
  await new Promise(r => setTimeout(r)); const R = Object.create(Router.prototype); R.meta = meta; R.names = meta.names; R.car = buildCar(pack.car); await new Promise(r => setTimeout(r));
  const graph = R.graph, stats = { mainMs: performance.now() - t0, worker: false };
  const full = () => (R._full ??= new Router(meta, bin)); // only if workers are not allowed
  let w = null, id = 1; const wait = new Map();
  const ready = new Promise(async res => {
    const no = () => { w?.terminate?.(); w = null; res(false); };
    try { w = await spawn(new URL('./router-worker.js', import.meta.url)); const to = setTimeout(no, 20000); w.onerror = () => { clearTimeout(to); no(); }; w.onmessage = e => { const m = e.data; if (m.ready) { clearTimeout(to); stats.worker = true; stats.timing = m.timing; res(true); } else if (m.failed) no(); else { const f = wait.get(m.id); wait.delete(m.id); f?.(m); } }; w.postMessage({ base: getBase() }); } catch { no(); }
  });
  return {
    graph, stats, ready, snap: (p, o) => R.snap(p, o),
    async route(from, to) {
      if (await ready) return new Promise(r => { const k = id++; wait.set(k, r); w.postMessage({ id: k, from, to }); });
      try { const t = performance.now(), r = full().route(from, to, { mode: 'car' }).routes[0]; return { route: r, ms: performance.now() - t }; } catch (e) { return { error: e.code || 'NO_ROUTE' }; }
    },
  };
}
