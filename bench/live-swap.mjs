// The part of a road-graph growth that the game thread pays for, as two separate tasks: unpacking the worker's message, and the swap (adopt + growRoads) in a running game.
// Wall time and this thread's own CPU time (the machine may be shared). Budget: 8 ms a task.
import { free, CITIES } from '../tests/sim-live.mjs';
import { roadServer, tilesAround, buffers } from '../apps/city/live/graph.js';
import { drivesLeft } from '../apps/city/live/driving-side.js';
import { tile } from '../tests/live-tiles.mjs';
import { setOrigin } from '../core/geo.js';
const cpu = () => { const u = process.threadCpuUsage(); return (u.user + u.system) / 1000; }, N = +process.argv[2] || 8, f = (a) => { a.sort((x, y) => x - y); return `median ${a[a.length >> 1].toFixed(1)} max ${a.at(-1).toFixed(1)}`; };
for (const c of ['chicago', 'paris', 'tokyo']) { const R = { unpack: [], unpackCpu: [], swap: [], swapCpu: [] }; let edges = 0, dirty = 0;
  for (let k = 0; k < N; k++) { const L = await free(c, { seed: k + 1 }), { sim } = L, [lon, lat] = CITIES[c], left = drivesLeft(lon, lat); for (let i = 0; i < 900; i++) sim.step(1 / 60, { aimYaw: 0 }); setOrigin(+lon.toFixed(2), +lat.toFixed(2)); const ask = roadServer(tile), a = tilesAround(lon, lat, 1500), has = new Set(a.map(String)); await ask({ left, tiles: a }); const X = await ask({ left, tiles: [...a, ...tilesAround(lon, lat - 0.012, 1700).filter((t) => !has.has(String(t)))] });
    let t = performance.now(), u = cpu(); const Y = structuredClone(X, { transfer: buffers(X) }); R.unpackCpu.push(cpu() - u); R.unpack.push(performance.now() - t); t = performance.now(); u = cpu(); const P = L.G.graph.adopt(Y); sim.growRoads(P); R.swapCpu.push(cpu() - u); R.swap.push(performance.now() - t); edges = Y.count; dirty = P.dirty.size; }
  console.log(`${c.padEnd(8)} ${edges} roads, ${dirty} changed | unpack ms: ${f(R.unpack)} (cpu ${f(R.unpackCpu)}) | swap ms: ${f(R.swap)} (cpu ${f(R.swapCpu)})`); }
