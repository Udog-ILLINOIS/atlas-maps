// A free-roam sim anywhere, headless: real street tiles (cached), the world's own ground, buildings and water, my road graph.
import { setOrigin, toLocal } from '../core/geo.js';
import { growGraph } from '../apps/city/live/graph.js';
import { liveWorldData } from '../apps/city/live/tiles.js';
import { createSim } from '../apps/city/sim/index.js';
import { tile, dem } from './live-tiles.mjs';
import { hooks } from '../apps/city/live/hooks.js';
import { terrain, io } from '../apps/city/live/ground/terrain.js';
import { resetRelief, tileBox } from '../apps/city/world/worlddata.js';
hooks.terrain = null; // flat unless a test asks for hills
export const CITIES = { chicago: [-87.652, 41.942], paris: [2.3499, 48.8606], tokyo: [139.7016, 35.6595], london: [-0.1276, 51.5072] };
export async function free(city, opts = {}) {
  const [lon, lat] = CITIES[city] ?? city, origin = [+lon.toFixed(2), +lat.toFixed(2)]; setOrigin(...origin);
  const W = await liveWorldData({ origin, tpl: '{z}/{x}/{y}', get: (u) => tile(...u.split('/').map(Number)) }); setOrigin(...origin); if (opts.hills) await relief(W, origin); const [e, n] = toLocal(lon, lat); await W.ensure(e, -n, 600);
  const G = await growGraph({ lon, lat, get: tile, worker: null }), sim = createSim({ graph: G.graph, colliders: W.colliders, water: W.water, ground: W.ground, seed: 1, story: false, live: true, at: { x: e, z: -n, heading: 0 }, ...opts }); return { sim, G, W };
}
/** Steps the game, streaming ground and roads as the page does. */
export async function drive({ sim, G, W }, secs, input, each) {
  const p = sim.state.player; let lx = 1e9, lz = 1e9; for (let i = 0; i < secs * 60; i++) {
    if (i % 30 === 0) { if (Math.hypot(p.x - lx, p.z - lz) > 60) { lx = p.x; lz = p.z; await W.ensure(p.x, p.z, 450); if (W.phys.cells.size > 900) for (const [, c] of W.phys.cells) { const b = c.box; if (Math.hypot((b[0] + b[2]) / 2 - p.x, (b[1] + b[3]) / 2 - p.z) > 1300) W.phys.remove(c.cx, c.cy); } } await G.follow(sim); }
    sim.step(1 / 60, typeof input === 'function' ? input(i) : input); if (each && each(i) === false) return i / 60; } return secs;
}

/** The real elevation of the place, loaded the way the page's workers do it. */
async function relief(W, origin) { io.tile = dem; hooks.terrain = terrain; resetRelief(); await terrain.init(origin, W.source.big); const cell = W.cell.bind(W); W.cell = async (i, j) => { const b = tileBox(17, i, j); await terrain.load([b[0] - 160, b[1] - 160, b[2] + 160, b[3] + 160]); return cell(i, j); }; }
export { terrain };
