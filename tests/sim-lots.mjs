// Free roam beside a big parking lot, with the bays the world draws, headless.
import { free } from './sim-live.mjs'; import { setOrigin, fromLocal, toLocal } from '../core/geo.js';
import { cellAt, buildCellPhys } from '../apps/city/world/worlddata.js'; import { buildCellMesh } from '../apps/city/world/mesher.js';
/** Naperville's big lot and one in Chicago: city, metres from the middle of the map (x east, z south). */
export const LOTS = { naperville: [[-88.15, 41.77], 375, -1125], chicago: [[-87.65, 41.94], -675, -1275] };
/** What the page's world answers: marked bays near a point. */
export async function bays(W, x, z, r) { const out = [], done = new Set(); for (let a = x - r; a <= x + r; a += 60) for (let b = z - r; b <= z + r; b += 60) { const c = cellAt(a, b), k = c.join(); if (done.has(k)) continue; done.add(k); const T = await W.tile(c[0] >> 3, c[1] >> 3), m = buildCellMesh(buildCellPhys(...c, T), T); for (const v of m.stalls) out.push(v); } return (px, pz, q) => { const o = []; for (let i = 0; i < out.length; i += 3) if (Math.hypot(out[i] - px, out[i + 1] - pz) < q) o.push(out[i], out[i + 1], out[i + 2]); return o; }; }
export async function lot(name, opts = {}) { const [o, x, z] = LOTS[name]; setOrigin(...o); const [lon, lat] = fromLocal(x, -z), L = await free([lon, lat], { seed: 3, ...opts }); const [e, n] = toLocal(lon, lat); L.at = [e, -n]; L.bays = await bays(L.W, e, -n, 330); L.lonlat = [lon, lat]; return L; }
