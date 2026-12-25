// Road data for the game: the bare graph on the main thread (for traffic and street names), full routing in a worker.
import { spawn } from './spawn.js';
import { Router } from '../../../core/router.js';
import { readPack, buildCar } from '../../../core/roadgraph.js';
import { loadBin, loadJSON, getBase } from '../../../core/load.js';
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
