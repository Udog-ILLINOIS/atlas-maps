// The drawn ground, the ground that is driven on and the neighbouring cell must be one surface. Oracle: the triangles of the mesh themselves.
import test from 'node:test'; import assert from 'node:assert/strict';
import { tile } from './live-tiles.mjs';
import { hooks } from '../apps/city/live/hooks.js';
import { liveWorldData } from '../apps/city/live/tiles.js';
import * as W from '../apps/city/world/worlddata.js';
import { buildCellMesh } from '../apps/city/world/mesher.js';
import { toLocal } from '../core/geo.js';

const hills = (x, z) => 30 + 22 * Math.sin(x / 140) * Math.cos(z / 170) + 6 * Math.sin((x + z) / 60);
async function build(at, n = 2) {
  hooks.terrain = at && { load: async () => {}, at }; W.resetRelief();
  const w = await liveWorldData({ origin: [-87.65, 41.94], tpl: '{z}/{x}/{y}', get: u => tile(...u.split('/').map(Number)) }), [e, no] = toLocal(-87.652, 41.942), c = W.cellAt(e, -no), cells = [];
  for (let i = 0; i < n; i++) { const T = await w.tile(c[0] + i >> 3, c[1] >> 3), p = W.buildCellPhys(c[0] + i, c[1], T); const t = performance.now(), m = buildCellMesh(p, T); cells.push({ p, m, T, ms: performance.now() - t }); w.phys.add(p); } return { w, cells };
}
/** Highest upward ground triangle at a point. */
function top(m, x, z) { let b = -1e9; const P = m.pos, I = m.idx; for (let k = 0; k < I.length; k += 3) { const a = I[k] * 3, c = I[k + 1] * 3, e = I[k + 2] * 3, d = (P[c + 2] - P[e + 2]) * (P[a] - P[e]) + (P[e] - P[c]) * (P[a + 2] - P[e + 2]); if (Math.abs(d) < 1e-6) continue; const u = ((P[c + 2] - P[e + 2]) * (x - P[e]) + (P[e] - P[c]) * (z - P[e + 2])) / d, v = ((P[e + 2] - P[a + 2]) * (x - P[e]) + (P[a] - P[e]) * (z - P[e + 2])) / d; if (u < 0 || v < 0 || u + v > 1) continue; b = Math.max(b, u * P[a + 1] + v * P[c + 1] + (1 - u - v) * P[e + 1]); } return b; }

test('on hills the car stands on the triangles that are drawn', async () => {
  const F = await build(null, 1), flat = (x, z) => F.w.phys.height(x, z, 0) - top(F.cells[0].m.ground, x, z), { w, cells } = await build(hills); const { p, m } = cells[0], b = p.box; let n = 0, worst = 0, bad = 0, over = 0; // over: something else is drawn above (the elevated line), also on level ground
  let s = 7; const r = () => (s = s * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 700; i++) { const x = b[0] + (b[2] - b[0]) * r(), z = b[1] + (b[3] - b[1]) * r(), h = w.phys.height(x, z, 0), t = top(m.ground, x, z); if (t < -1e8) continue; n++; if (Math.abs(flat(x, z)) > .04) { over++; continue; } const d = Math.abs(h - t); worst = Math.max(worst, d); if (d > .04) bad++; }
  console.log('points', n, 'worst m', worst.toFixed(3), 'over 4 cm', bad, 'ms', cells.map(c => c.ms | 0), 'tris', m.ground.idx.length / 3); assert.ok(over < 70 && n > 600); assert.equal(bad, 0, `${bad} of ${n} points differ by more than 4 cm`);
});
test('neighbouring cells meet without a step', async () => {
  const { cells } = await build(hills); const [a, b] = cells; const edge = (m, x) => { const o = []; for (let i = 0; i < m.pos.length; i += 3) if (Math.abs(m.pos[i] - x) < 1e-3 && m.nrm[i / 3 * 4 + 1] > 60) o.push([m.pos[i + 2], m.pos[i + 1]]); return o; };
  const A = edge(a.m.ground, a.p.box[2]), B = edge(b.m.ground, b.p.box[0]); assert.ok(A.length > 8 && B.length > 8); for (const [z, y] of A) assert.ok(Math.abs(y - W.surf(a.p.box[2], z)) < .3 + 1e-3); for (const [z, y] of B) assert.ok(Math.abs(y - W.surf(b.p.box[0], z)) < .3 + 1e-3);
});
test('buildings stay level and their colliders move with them', async () => {
  const flat = (await build(null, 1)).cells[0], hill = (await build(hills, 1)).cells[0]; assert.equal(flat.p.bh.length, hill.p.bh.length); assert.equal(flat.m.build.n, hill.m.build.n);
  for (let i = 0; i < flat.p.bh.length; i++) assert.ok(Math.abs((hill.p.bh[i] - hill.p.bmh[i]) - (flat.p.bh[i] - flat.p.bmh[i])) < 1e-3);
  const q = hill.T.around[4].buildings.find(q => q.cx > hill.p.box[0] && q.cx < hill.p.box[2] && q.cz > hill.p.box[1] && q.cz < hill.p.box[3]), ring = q.rings[0]; let lo = 1e9; for (let i = 0; i < ring.length; i += 2) lo = Math.min(lo, W.surf(ring[i], ring[i + 1])); assert.ok(Math.abs(W.footOf(q) - lo) < 1e-6);
});
test('level ground is untouched', async () => {
  const a = (await build(null, 1)).cells[0], b = (await build(() => 0, 1)).cells[0]; assert.deepEqual(a.m.ground.pos, b.m.ground.pos); assert.deepEqual(a.p.segs, b.p.segs); hooks.terrain = null; W.resetRelief();
});
