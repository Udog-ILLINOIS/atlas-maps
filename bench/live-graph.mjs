// What a free-roam road graph costs (apps/city/live/graph.js). Real cached street tiles. Worker part: build + grow + pack. Game thread: adopt + growRoads.
import { setOrigin } from '../core/geo.js';
import { roadServer, tilesAround } from '../apps/city/live/graph.js';
import { free, CITIES } from '../tests/sim-live.mjs';
import { tile } from '../tests/live-tiles.mjs';
const f = (v) => v.toFixed(1).padStart(8), med = (a) => a.sort((x, y) => x - y)[a.length >> 1];
console.log(`node ${process.version}; ms, median of 5 (tiles already on disk; fetching them is not included)`);
console.log('            tiles  roads   decode network  tables  chains    grow    pack   worker | grown to  worker  adopt+swap on the game thread');
for (const c of ['chicago', 'paris', 'tokyo']) {
  const [lon, lat] = CITIES[c], a = tilesAround(lon, lat, 1500), has = new Set(a.map(String)), all = [...a, ...tilesAround(lon, lat - 0.012, 1700).filter((t) => !has.has(String(t)))], M = {}, W = [], G = [], S = []; let n = 0, m = 0; for (const t of all) await tile(14, ...t);
  for (let k = 0; k < 6; k++) { setOrigin(+lon.toFixed(2), +lat.toFixed(2)); const ask = roadServer(tile); let t = performance.now(); const x = await ask({ tiles: a }); if (k) { W.push(performance.now() - t); for (const q in x.ms) (M[q] ??= []).push(x.ms[q]); } n = x.count; const L = await free(c); t = performance.now(); const y = await ask({ tiles: all }); if (k) G.push(performance.now() - t); m = y.count; t = performance.now(); L.sim.growRoads(L.G.graph.adopt(y)); if (k) S.push(performance.now() - t); }
  console.log(c.padEnd(10), String(a.length).padStart(5), String(n).padStart(7), ['decode', 'network', 'tables', 'chains', 'grow', 'pack'].map((q) => f(med(M[q]))).join(''), f(med(W)), '|', String(m).padStart(7), f(med(G)), f(med(S)), ' max', f(Math.max(...S)));
}
