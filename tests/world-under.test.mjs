// A car on the lower road gets through below every bridge, on the real ground: nothing in its way at bumper height and no step in the floor.
import test from 'node:test'; import assert from 'node:assert/strict';
import { free } from './sim-live.mjs';
import * as W from '../apps/city/world/worlddata.js';

const near = (p, x, z) => { const ax = (p[0] + p[6]) / 2, az = (p[1] + p[7]) / 2, dx = (p[2] + p[4]) / 2 - ax, dz = (p[3] + p[5]) / 2 - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(ax + dx * t - x, az + dz * t - z); };
const cross = (p, i, q, j) => { const ax = p[i], az = p[i + 1], bx = p[i + 2] - ax, bz = p[i + 3] - az, cx = q[j], cz = q[j + 1], dx = q[j + 2] - cx, dz = q[j + 3] - cz, det = bx * dz - bz * dx; if (Math.abs(det) < .2 * Math.hypot(bx, bz) * Math.hypot(dx, dz)) return null; const t = ((cx - ax) * dz - (cz - az) * dx) / det, u = ((cx - ax) * bz - (cz - az) * bx) / det; return t > .02 && t < .98 && u >= 0 && u < 1 ? [t, u] : null; };
for (const [name, lon, lat, most] of [['Loop', -87.6338, 41.8835, .03], ['Los Angeles', -118.2500, 34.0620, .03], ['San Francisco', -122.4050, 37.7700, .08], ['New York', -73.985, 40.705, .06]]) test(name, async t => {
  const { sim, G: net, W: w } = await free([lon, lat], { hills: true });
  const c = W.cellAt(sim.state.player.x, sim.state.player.z), T = await w.tile(c[0] >> 3, c[1] >> 3), R = T.solved.roads, y = (r, j, u) => (r.y[j] + (r.g ? r.g[j] : 0)) * (1 - u) + (r.y[j + 1] + (r.g ? r.g[j + 1] : 0)) * u, G = w.ground;
  let n = 0, low = 0; const stuck = [];
  for (const b of R) if (b.lev > 0) for (const r of R) if (r.lev >= 0 && r.lev < b.lev && r.kind !== 'service' && r.box[0] < b.box[2] && r.box[2] > b.box[0] && r.box[1] < b.box[3] && r.box[3] > b.box[1]) for (let i = 0; i + 3 < b.pts.length; i += 2) for (let j = 0; j + 3 < r.pts.length; j += 2) {
    const h = cross(b.pts, i, r.pts, j); if (!h) continue; n++; const gap = y(b, i / 2, h[0]) - y(r, j / 2, h[1]); if (gap < 2.5) low++; if (gap > 4) continue;
    const p = r.pts, x = p[j] + (p[j + 2] - p[j]) * h[1], z = p[j + 1] + (p[j + 3] - p[j + 1]) * h[1], l = Math.hypot(p[j + 2] - p[j], p[j + 3] - p[j + 1]), dx = (p[j + 2] - p[j]) / l, dz = (p[j + 3] - p[j + 1]) / l, reach = Math.min(12, l * h[1], l * (1 - h[1])); await w.ensure(x, z, 120); sim.teleport(x, z, 0); await net.follow(sim); sim.env._cells.clear();
    let f = null, was = null; for (let s = -reach; s <= reach && !was; s += .5) { const X = x + dx * s, Z = z + dz * s, g = G.height(X, Z, 0, f === null ? y(r, j / 2, h[1] + s / l) + .2 : f); if (f !== null && (g - f > .4 || g - f < -1)) was = `step ${(g - f).toFixed(2)}`; f = g; for (const q of sim.env.cell(Math.floor(X / 32), Math.floor(Z / 32))) if (q.kind === 'parapet' && near(q.poly, X, Z) < .8 && f + .3 < q.h && f + 1.5 > q.mh) was = `parapet ${(q.mh - f).toFixed(2)}`; }
    if (was) stuck.push(`${b.name} over ${r.name}: gap ${gap.toFixed(1)}, ${was}`);
  }
  t.diagnostic(`${n} crossings, ${low} lower than 2.5 m; in the way: ${stuck.length} ${stuck.join(' | ')}`); assert.ok(n > 25); assert.deepEqual(stuck, []); assert.ok(low <= n * most, `${low} of ${n} too low`);
});
