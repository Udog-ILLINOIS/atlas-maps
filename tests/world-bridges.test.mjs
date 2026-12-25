// Bridges on the real ground: a deck meets the terrain at both banks, stays level with them and leaves room for what the map shows below.
import test from 'node:test'; import assert from 'node:assert/strict';
import { tile, dem } from './live-tiles.mjs';
import { hooks } from '../apps/city/live/hooks.js';
import { terrain, io } from '../apps/city/live/ground/terrain.js';
import { liveWorldData } from '../apps/city/live/tiles.js';
import { setOrigin } from '../core/geo.js';
import * as W from '../apps/city/world/worlddata.js';

for (const [name, lon, lat] of [['Paris', 2.2935, 48.8595], ['Chicago', -87.6300, 41.8870], ['San Francisco', -122.4060, 37.7700]]) test(name, async t => {
  const origin = [+lon.toFixed(2), +lat.toFixed(2)]; setOrigin(...origin); hooks.terrain = null; const w = await liveWorldData({ origin, tpl: '{z}/{x}/{y}', get: u => tile(...u.split('/').map(Number)) }); setOrigin(...origin);
  io.tile = dem; hooks.terrain = terrain; W.resetRelief(); await terrain.init(origin, w.source.big); await terrain.load([-2600, -2600, 2600, 2600]); const c = W.cellAt(0, 0), T = await w.tile(c[0] >> 3, c[1] >> 3), S = T.solved, key = (x, z) => `${Math.round(x * 2)},${Math.round(z * 2)}`;
  const ground = new Set(), within = (x, z) => x > T.box[0] && x < T.box[2] && z > T.box[1] && z < T.box[3], D = S.roads.filter(r => r.lev > 0), F = S.roads.filter(r => r.lev === 0); for (const r of F) for (let i = 0; i < r.pts.length; i += 2) ground.add(key(r.pts[i], r.pts[i + 1]));
  // pieces of deck that touch form one bridge
  const id = new Map(D.map((r, i) => [r, i])), at = new Map(); for (let g = 0; g < 40; g++) for (const r of D) for (let i = 0; i < r.pts.length; i += 2) { const k = key(r.pts[i], r.pts[i + 1]), m = Math.min(id.get(r), at.get(k) ?? 1e9); at.set(k, m); id.set(r, m); }
  const side = (x1, z1, x2, z2, x3, z3) => (x2 - x1) * (z3 - z1) - (z2 - z1) * (x3 - x1), cuts = (a, i, b, k) => side(a[i], a[i + 1], a[i + 2], a[i + 3], b[k], b[k + 1]) * side(a[i], a[i + 1], a[i + 2], a[i + 3], b[k + 2], b[k + 3]) < -1 && side(b[k], b[k + 1], b[k + 2], b[k + 3], a[i], a[i + 1]) * side(b[k], b[k + 1], b[k + 2], b[k + 3], a[i + 2], a[i + 3]) < -1;
  const over = new Set(), rail = T.around.flatMap(t => t.paths).filter(q => q.kind === 'rail' && !q.tunnel && !q.bridge);
  for (const r of D) for (const q of [...S.roads, ...rail]) if ((q.lev || 0) >= 0 && (q.lev || 0) < r.lev && (q.name !== r.name || !q.name) && q.box[0] < r.box[2] && q.box[2] > r.box[0] && q.box[1] < r.box[3] && q.box[3] > r.box[1]) for (let i = 0; i + 3 < r.pts.length; i += 2) for (let k = 0; k + 3 < q.pts.length; k += 2) if (cuts(r.pts, i, q.pts, k)) over.add(id.get(r));
  let ends = 0, free = 0, raised = 0, shared = 0; const bad = []; for (const r of D) for (const e of [0, r.pts.length / 2 - 1]) { const x = r.pts[2 * e], z = r.pts[2 * e + 1]; if (!within(x, z) || !ground.has(key(x, z))) continue; ends++; const off = Math.abs(r.y[e]); if (over.has(id.get(r))) { if (off >= .5) raised++; } else { free++; if (off >= .5) { const next = Math.min(...D.filter(q => over.has(id.get(q))).map(q => Math.min(...q.pts.filter((_, i) => !(i & 1)).map((u, i) => Math.hypot(u - x, q.pts[2 * i + 1] - z))))); /* the ramp of a neighbour that does cross a road, at most 7 % steep */ if (next < 90 && off < 5 - next * .02) { shared++; continue; } } if (off >= .5) bad.push([r.name, x | 0, z | 0, off.toFixed(2)].join(' ')); } }
  t.diagnostic(`${new Set([...id.values()]).size} bridges, ${ends} ends on the ground; nothing but water or land below: ${free}, off by 0.5 m or more: ${bad.length} ${bad.slice(0, 5).join(' | ')}; on the ramp of a neighbour that crosses a road ${shared}; over a road or railway: ${ends - free}, on an embankment ${raised}`);
  assert.ok(new Set(id.values()).size >= 3, 'bridges in the tile'); assert.deepEqual(bad, []);
  if (name === 'Paris') { const top = Math.max(...S.roads.filter(r => r.lev > 0 && /I[ée]na/.test(r.name)).map(r => Math.max(...r.pts.filter((_, i) => !(i & 1)).map((x, k) => W.surf(x, r.pts[2 * k + 1]) + r.y[k])))), bank = Math.max(...S.roads.filter(r => r.lev > 0 && /I[ée]na/.test(r.name)).flatMap(r => [W.surf(r.pts[0], r.pts[1]), W.surf(r.pts.at(-2), r.pts.at(-1))])); t.diagnostic(`Pont d'Iena: deck ${top.toFixed(1)} m, bank ${bank.toFixed(1)} m`); assert.ok(top - bank < 3.5); }
});
