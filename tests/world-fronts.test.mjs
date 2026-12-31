// Every front follows one plan: windows wholly under the roof line, nothing across anything else, names in plain sight, a door on the street, shops only where the map has them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tile } from './live-tiles.mjs';
import { liveWorldData } from '../apps/city/live/tiles.js';
import { auditFronts, auditBuilding } from '../apps/city/world/audit-fronts.js';
import { Wall } from '../apps/city/world/wall-plan.js';
import { S } from '../apps/city/world/geo.js';
import { toLocal } from '../core/geo.js';
import { cellAt } from '../apps/city/world/worlddata.js';

const sum = (r, allow = {}) => { for (const [k, n] of Object.entries(r.count)) assert.ok(n <= (allow[k] || 0), `${k}: ${n}, e.g. ${JSON.stringify(r.bad.filter(b => b.kind === k).slice(0, 3))}`); };
const PLACES = { chicago: [-87.652, 41.942], paris: [2.345, 48.857], tokyo: [139.7005, 35.6595] };
for (const [name, [lon, lat]] of Object.entries(PLACES)) test(`fronts of a real street tile: ${name}`, async () => {
  const w = await liveWorldData({ origin: [Math.round(lon * 100) / 100, Math.round(lat * 100) / 100], tpl: '{z}/{x}/{y}', get: u => tile(...u.split('/').map(Number)) }), [e, n] = toLocal(lon, lat), c = cellAt(e, -n), T = await w.tile(c[0] >> 3, c[1] >> 3), all = new Map();
  for (const t of [T.tile, ...(T.around || [])]) for (const q of t?.buildings || []) if (Math.hypot(q.cx - e, q.cz + n) < 450) all.set(q.id, q); assert.ok(all.size > 150, `${all.size} buildings`); sum(auditFronts([...all.values()], T), { 'sign hidden': 2, 'corner not wrapped': 1, 'name twice': 1 });
});

const road = (x0, z0, x1, z1) => ({ pts: [x0, z0, x1, z1], w: 10, kind: 'residential', lev: 0 });
/** A box x 0..w, z 0..d with a street in front (z < 0) and, if asked, one along x > w */
function make(w, d, h, use, side = false, extra = {}) {
  const ring = [0, 0, w, 0, w, d, 0, d], A = w * d, roads = [road(-80, -9, 80 + w, -9), ...(side ? [road(w + 9, -80, w + 9, 80)] : [])];
  const q = { id: 4711, rings: [ring], cx: w / 2, cz: d / 2, A, h, mh: 0, box: [0, 0, w, d], kind: 'residential', use: { name: '', source: 'data', why: 'place', shops: [], att: 0, ...use }, ...extra };
  return [q, { solved: { near: () => roads } }];
}
test('a home, a school, a corner cafe and a block of flats', () => {
  for (const [w, d, h, use, side] of [[9, 14, 7, { type: 'house' }], [40, 20, 10, { type: 'school', name: 'James G. Blaine Elementary School' }], [16, 22, 14.6, { type: 'apartments', shops: [{ t: 'cafe', name: 'Corner Cafe', x: 14, z: 1 }] }, true], [30, 16, 13, { type: 'apartments' }], [7, 9, 3.2, { type: 'civic', name: 'Library' }]]) {
    const [q, T] = make(w, d, h, use, side); sum(auditFronts([q], T));
    const v = auditBuilding(q, T); if (use.type === 'apartments' && !use.shops) for (let i = 0; i < v.d.n; i++) assert.ok(!(v.d.b[i * 4] === S.FRONT && [0, 1, 2, 3, 4, 5, 7].includes(v.d.b[i * 4 + 2])), 'a shop front nobody mapped');
  }
});
test('the outline decides which windows there are', () => {
  const k = { st: S.HOUSE, seed: 9, nf: 2, fh: 3.2, mh: 0, h: 6.4, n: 4 }, gable = new Wall(10, [[0, .5, 3.2, 7], [.5, 1, 7, 3.2]], k), low = new Wall(10, [[0, 1, 1.6, 1.6]], k);
  assert.deepEqual([...low.rows], [0, 0, 0, 0]); for (let i = 0; i < 4; i++) for (let j = 0; j < gable.rows[i]; j++) assert.ok(gable.head(j) < gable.top((i + .27) * 2.5, (i + .73) * 2.5)); assert.ok(gable.rows[1] >= gable.rows[0]);
  assert.equal(gable.take(0, 1, 0, 4), false, 'higher than the wall is there'); assert.ok(gable.take(4, 5.2, 0, 2.2)); assert.equal(gable.take(5, 6, 0, 2.2), false, 'taken already'); assert.ok(gable.shut[1]);
  const at = gable.band(1, 9, 3, .4); if (at) assert.ok(at[0] + at[1] / 2 < gable.top(1, 9)); for (const [a, b, , g, n] of gable.cut(0, 4)) { assert.ok(b > a); assert.ok(!n || g >= 0); }
});
