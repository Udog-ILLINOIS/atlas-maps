// Very large buildings with courts must stand completely: every point of the footprint has a roof over it and every court is open to the sky.
import test from 'node:test'; import assert from 'node:assert/strict';
import { tile } from './live-tiles.mjs';
import { hooks } from '../apps/city/live/hooks.js';
import { liveWorldData } from '../apps/city/live/tiles.js';
import * as W from '../apps/city/world/worlddata.js';
import { buildCellMesh } from '../apps/city/world/mesher.js';

const inside = (R, x, z) => { let c = false; for (const r of R) for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) if ((r[i + 1] > z) !== (r[k + 1] > z) && x < (r[k] - r[i]) * (z - r[i + 1]) / (r[k + 1] - r[i + 1]) + r[i]) c = !c; return c; };
for (const [name, lon, lat, min] of [['Washington', -77.0559, 38.8719, 60000], ['Madrid', -3.7143, 40.418, 4000], ['Paris', 2.3376, 48.8606, 12000], ['Chicago', -87.632, 41.888, 12000]]) test(name, async () => {
  hooks.terrain = null; const w = await liveWorldData({ origin: [lon, lat], tpl: '{z}/{x}/{y}', get: u => tile(...u.split('/').map(Number)) }), c = W.cellAt(0, 0), T = await w.tile(c[0] >> 3, c[1] >> 3);
  const L = T.around.flatMap(t => t.buildings).filter(q => q.A > min && !q.mh && Math.hypot(q.cx, q.cz) < 700).sort((a, b) => b.A - a.A).slice(0, 3); assert.ok(L.length, 'a large building in the data'); const cells = new Map();
  for (const q of L) { const k = W.cellAt(q.cx, q.cz), key = k.join('/'); if (!cells.has(key)) { const t2 = await w.tile(k[0] >> 3, k[1] >> 3); cells.set(key, buildCellMesh(W.buildCellPhys(k[0], k[1], t2), t2).build); } const m = cells.get(key), P = m.pos, I = m.idx;
    const tris = []; for (let i = 0; i < I.length; i += 3) { const a = I[i] * 3, b = I[i + 1] * 3, d = I[i + 2] * 3, ar = (P[b + 2] - P[a + 2]) * (P[d] - P[a]) - (P[b] - P[a]) * (P[d + 2] - P[a + 2]); if (ar > 1e-6 && Math.max(P[a + 1], P[b + 1], P[d + 1]) > 2.4) tris.push([P[a], P[a + 2], P[b], P[b + 2], P[d], P[d + 2]]); }
    let s = 11, over = 0, n = 0, court = 0, nc = 0; const r = () => (s = s * 16807 % 2147483647) / 2147483647, hit = (x, z) => tris.some(t => inside([t], x, z));
    for (let i = 0; i < 4000 && n < 250; i++) { const x = q.box[0] + (q.box[2] - q.box[0]) * r(), z = q.box[1] + (q.box[3] - q.box[1]) * r(); if (inside(q.rings, x, z)) { n++; if (hit(x, z)) over++; } else if (q.rings.length > 1 && inside([q.rings[0]], x, z) && nc < 60) { nc++; if (hit(x, z)) court++; } }
    console.log(name, (q.o?.name || q.use?.name || '').slice(0, 30), 'A', q.A | 0, 'courts', q.rings.length - 1, 'roofed', over + '/' + n, 'courts covered', court + '/' + nc); assert.ok(over / n > .97, `${over} of ${n}`); assert.ok(q.rings.length < 2 || court <= nc * .1 || T.around.some(t => t.buildings.some(o => o !== q && inside([q.rings[0]], o.cx, o.cz))), 'courts stay open');
  }
});

// Oracle: the raw tile. Whatever outline it holds, hidden "because it has parts" or not, must be built over (the Louvre is an outline of 7 ha with parts only for its pavilions).
for (const [name, lon, lat] of [['Louvre', 2.3376, 48.8606], ['Westminster', -0.1246, 51.4995], ['Loop', -87.6298, 41.8819], ['Vienna', 16.3655, 48.2065]]) test('no outline of the map is lost: ' + name, async () => {
  const { lonLatToTile } = await import('../core/geo.js'), { decodeTile } = await import('../core/mvt.js'), { LiveSource } = await import('../apps/city/live/tiles.js');
  const [x, y] = lonLatToTile(lon, lat, 14), buf = await tile(14, x, y), F = decodeTile(new Uint8Array(buf), new Set(['building'])).building, s = await new LiveSource({ origin: [lon, lat], tpl: '{z}/{x}/{y}' }, u => tile(...u.split('/').map(Number))).init(), t = await s.tile(14, x, y), E = F.extent, W = t.box[2] - t.box[0], H = t.box[3] - t.box[1];
  const area = r => { let a = 0; for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) a += r[k] * r[i + 1] - r[i] * r[k + 1]; return Math.abs(a / 2); }; let seed = 5, big = 0, hidden = 0; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (const f of F.features) { const outer = Math.max(...f.geom.map(area)) * W * H / E / E; if (outer < 3000) continue; const R = f.geom; let n = 0, hit = 0; for (const r of R) { if (area(r) * W * H / E / E < 3000) continue; let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < r.length; i += 2) { a = Math.min(a, r[i]); c = Math.max(c, r[i]); b = Math.min(b, r[i + 1]); d = Math.max(d, r[i + 1]); } a = Math.max(a, 0); b = Math.max(b, 0); c = Math.min(c, E); d = Math.min(d, E);
      for (let k = 0; k < 120; k++) { const u = a + (c - a) * rnd(), v = b + (d - b) * rnd(); if (!inside(R, u, v) || !inside([r], u, v)) continue; n++; const X = t.box[0] + u / E * W, Z = t.box[1] + v / E * H; if (t.buildings.some(q => X > q.box[0] && X < q.box[2] && Z > q.box[1] && Z < q.box[3] && inside(q.rings, X, Z))) hit++; } }
    if (n < 20) continue; big++; if (f.props.hide_3d) hidden++; assert.ok(hit / n > (f.props.hide_3d ? .55 : .9), `outline of ${outer | 0} m2, hidden ${!!f.props.hide_3d}: ${hit} of ${n}`); }
  console.log(name, 'large outlines', big, 'of them hidden', hidden); assert.ok(big);
});
