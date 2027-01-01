// Buildings of which there is only one (apps/city/world/special): the hand-made one stands in for everything the map has on its site, exactly once, and nothing else changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tile } from './live-tiles.mjs';
import { liveWorldData } from '../apps/city/live/tiles.js';
import { SPECIALS, placed, claim } from '../apps/city/world/special/index.js';
import { make } from '../apps/city/world/special/models.js';
import { inPoly, cellAt, tileBox, buildCellPhys } from '../apps/city/world/worlddata.js';
import { buildCellMesh, buildFar } from '../apps/city/world/mesher.js';
import { S } from '../apps/city/world/geo.js';

const get = u => tile(...u.split('/').map(Number)), E = SPECIALS.find(e => e.id === 'wrigley');
const W = await liveWorldData({ origin: [-87.65, 41.94], tpl: '{z}/{x}/{y}', get }), P = placed(E), [x0, z0] = P.origin, c0 = cellAt(x0, z0), T = await W.tile(c0[0] >> 3, c0[1] >> 3);
const inset = (x, z, m) => [[m, 0], [-m, 0], [0, m], [0, -m]].every(([a, b]) => inPoly([P.ring], x + a, z + b)), cells = []; { const a = cellAt(P.box[0], P.box[1]), b = cellAt(P.box[2], P.box[3]); for (let i = a[0]; i <= b[0]; i++) for (let j = a[1]; j <= b[1]; j++) cells.push([i, j]); }

test('one solid stands where the stadium and its parts were; the neighbours are still there', () => {
  const B = T.around.flatMap(t => t.buildings), own = B.filter(q => q.special); assert.equal(own.length, 1); assert.equal(own[0].use.name, 'Wrigley Field'); assert.equal(own[0].use.type, 'stadium');
  assert.deepEqual(B.filter(q => !q.special && inPoly([P.ring], q.cx, q.cz)).map(q => q.id), []);
  for (const [n, x, z] of [["Murphy's Bleachers", 131, -54], ['Hotel Zachary', -143, 73], ['the offices on the plaza', -118, -30]]) assert.ok(B.some(q => !q.special && inPoly(q.rings, x0 + x, z0 + z) || !q.special && Math.hypot(q.cx - x0 - x, q.cz - z0 - z) < 25), n);
});
test('nothing of the map pokes through it: no wall, roof, lawn or kerb of the near or the distant city lies inside', () => {
  for (const c of cells) { const ph = buildCellPhys(...c, T), m = buildCellMesh(ph, T); for (const k of ['build', 'detail', 'ground']) { const p = m[k].pos; let n = 0; const t = m[k].idx, c = (i, a) => (p[3 * t[i] + a] + p[3 * t[i + 1] + a] + p[3 * t[i + 2] + a]) / 3; for (let i = 0; i < t.length; i += 3) if (inset(c(i, 0), c(i, 2), 1.3)) n++; assert.equal(n, 0, `${k} of ${c}: ${n} triangles inside`); } for (let i = 0; i < m.trees.length; i += 7) assert.ok(!inset(m.trees[i], m.trees[i + 2], 1)); }
  const f = buildFar([T.tile], T.tile.box).build.pos; let n = 0; for (let i = 0; i < f.length; i += 3) if (inset(f[i], f[i + 2], 1)) n++; assert.equal(n, 0, 'distant');
});
test('it is solid: one collider on its outline, in each block it touches', () => {
  let hit = 0; for (const c of cells) { const p = buildCellPhys(...c, T), b = tileBox(17, ...c); let n = 0; for (let i = 0; i < p.bh.length; i++) { const r = p.bv.subarray(p.bo[i], p.bo[i + 1]); let x = 0, z = 0; for (let k = 0; k < r.length; k += 2) { x += r[k] / (r.length / 2); z += r[k + 1] / (r.length / 2); } if (inset(x, z, 4)) { n++; assert.ok(p.bh[i] > 12); } } if (b[0] < x0 && b[2] > x0 && b[1] < z0 && b[3] > z0) assert.equal(n, 1); hit += n; } assert.ok(hit >= 1);
});
test('both versions stand on the site and on its ground, inside their budget', async () => {
  for (const near of [true, false]) {
    const g = await make('wrigley', near, () => 7), t = g.idx.length / 3; assert.ok(near ? t > 60000 && t < 250000 : t > 4000 && t < 15000, t + ' triangles'); assert.ok(Math.abs(g.lift - (7 - 1)) < 1.5); let out = 0, top = 0, low = 99; const b = [1e9, 1e9, -1e9, -1e9];
    for (let i = 0; i < g.n; i++) { const x = g.pos[3 * i], y = g.pos[3 * i + 1], z = g.pos[3 * i + 2]; assert.ok(isFinite(x + y + z)); assert.equal(g.dat[4 * i], S.SPECIAL); top = Math.max(top, y); low = Math.min(low, y); if (y < g.lift + 5 && !inPoly([P.ring], x, z) && ![[1, 1], [1, -1], [-1, 1], [-1, -1]].some(([a, e]) => inPoly([P.ring], x + a * 1.3, z + e * 1.3))) out++; b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], z); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], z); }
    assert.equal(out, 0, 'low parts outside the outline'); for (let i = 0; i < 4; i++) assert.ok(Math.abs(b[i] - P.box[i]) < 5, 'extent ' + b.map((v, k) => (v - P.box[k]).toFixed(1))); assert.ok(top - g.lift > 38 && top - g.lift < 42); assert.ok(low - g.lift < -1);
  }
});
test('a tile without one passes through untouched', async () => {
  const [lon, lat] = [-87.65, 41.94], V = T.around.find(t => !t.buildings.some(q => q.special)), n = JSON.stringify([V.buildings.length, V.trees.length, V.landuse.length, V.roads.length, V.paths.length]), id = V.identify; claim(V); void lon; void lat;
  assert.equal(JSON.stringify([V.buildings.length, V.trees.length, V.landuse.length, V.roads.length, V.paths.length]), n); assert.equal(V.identify, id);
});
