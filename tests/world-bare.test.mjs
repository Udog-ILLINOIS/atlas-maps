// No wall that can be seen from a street is an empty sheet: it is made of something, and every few metres something is on it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tile } from './live-tiles.mjs';
import { liveWorldData } from '../apps/city/live/tiles.js';
import { auditWalls, scene } from '../apps/city/world/audit-walls.js';
import { toLocal } from '../core/geo.js';
import { cellAt } from '../apps/city/world/worlddata.js';

const road = (x0, z0, x1, z1) => ({ pts: [x0, z0, x1, z1], w: 10, kind: 'residential', lev: 0 });
function make(w, d, h, use, extra = {}) {
  const q = { id: 4711 + w, rings: [[0, 0, w, 0, w, d, 0, d]], cx: w / 2, cz: d / 2, A: w * d, h, mh: 0, box: [0, 0, w, d], kind: 'residential', use: { name: '', source: 'data', why: 'place', shops: [], att: 0, ...use }, ...extra }, roads = [road(-80, -9, 80 + w, -9), road(w + 9, -80, w + 9, 80), road(-80, d + 9, 80 + w, d + 9), road(-9, -80, -9, 80)];
  return [q, { around: [{ buildings: [q] }], solved: { near: () => roads } }];
}
const PLACES = { chicago: [-87.6627, 41.9543], tokyo: [139.7005, 35.6595], 'sao paulo': [-46.66, -23.56], berlin: [13.43, 52.5] };
for (const [name, [lon, lat]] of Object.entries(PLACES)) test('bare walls along real streets: ' + name, async () => {
  const w = await liveWorldData({ origin: [Math.round(lon * 100) / 100, Math.round(lat * 100) / 100], tpl: '{z}/{x}/{y}', get: u => tile(...u.split('/').map(Number)) }), [e, n] = toLocal(lon, lat), c = cellAt(e, -n), T = await w.tile(c[0] >> 3, c[1] >> 3), B = scene(T); let walls = 0; const bare = [];
  for (const q of B) if (Math.hypot(q.cx - e, q.cz + n) < 200) { const r = auditWalls(q, T, B); walls += r.walls; bare.push(...r.bare); } assert.ok(walls > 60, `${walls} walls`); assert.ok(bare.length <= Math.ceil(walls * .004), `${bare.length} of ${walls}: ${JSON.stringify(bare.slice(0, 4))}`);
});
test('big stores, theatres, stations, garages and annexes have walls made of something', () => {
  for (const [w, d, h, use, extra] of [[62, 44, 7.5, { type: 'supermarket', name: 'Food Store' }], [30, 28, 11, { type: 'supermarket' }], [14, 9, 4.4, { type: 'gas', name: 'Shell' }], [7, 7, 3.4, { type: 'garage' }], [26, 48, 12, { type: 'cinema', name: 'Odeon' }], [24, 40, 11, { type: 'theatre' }], [7.5, 8, 3.1, { type: 'flats', source: 'guess' }], [80, 60, 9, { type: 'supermarket' }, { o: { material: 'metal' } }]]) {
    const r = auditWalls(...make(w, d, h, use, extra)); assert.ok(r.walls >= 4, `${use.type}: ${r.walls} walls`); assert.deepEqual(r.bare.map(b => [b.type, b.st, b.l, b.run]), [], use.type);
  }
});
