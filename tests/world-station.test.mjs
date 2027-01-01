// A filling station has a canopy in its colours, pumps one can believe on islands under it, slabs of concrete, a price board, and a shop that looks at the pumps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tile } from './live-tiles.mjs';
import { liveWorldData } from '../apps/city/live/tiles.js';
import { identify } from '../apps/city/live/identity.js';
import { brandOf, prices, islands } from '../apps/city/world/station.js';
import { buildCellMesh } from '../apps/city/world/mesher.js';
import { M, S, P } from '../apps/city/world/geo.js';
import { buildCellPhys, cellAt, inPoly, segDist } from '../apps/city/world/worlddata.js';
import { toLocal } from '../core/geo.js';

const box = (x, z, w, d, h, o) => ({ id: x * 31 + z * 7 + w, rings: [[x, z, x + w, z, x + w, z + d, x, z + d]], cx: x + w / 2, cz: z + d / 2, A: w * d, h, mh: 0, box: [x, z, x + w, z + d], o });
const fuel = (x, z, name) => ({ c: 'fuel', s: 'fuel', name, x, z }), road = { pts: [-200, -20, 200, -20], w: 12, kind: 'primary', lev: 0, box: [-200, -26, 200, -14] };
test('the roof over the pumps is a canopy, also where the map only says building', () => {
  for (const o of [undefined, { uid: 'a', class: 'roof', subtype: 'outbuilding' }]) { const roof = box(0, 0, 23, 9, o ? 2.4 : 8, o), shop = box(4, 20, 14, 9, o ? 4.6 : 8, o && { uid: 'b', class: 'retail' }), home = box(60, 0, 9, 14, 8); identify([roof, shop, home], [fuel(11, 4, 'Mobil')], [], [road]); assert.equal(roof.use.type, 'canopy', JSON.stringify(roof.use)); assert.equal(roof.use.look, 'gas'); assert.notEqual(home.use.type, 'canopy'); if (!o) { assert.equal(shop.use.type, 'gas'); assert.deepEqual(shop.use.forecourt, [roof.cx, roof.cz]); } }
});
test('a grocer on the ground floor does not turn a block of flats into a store', () => {
  const q = box(0, 0, 30, 29.6, 11.1, { uid: 'a', rec: { type: 'flats', wall: 'brick' } }); identify([q], [{ c: 'grocery', s: 'supermarket', name: 'Deli', x: 4, z: 1 }], [], [road]); assert.notEqual(q.use.type, 'supermarket'); const big = box(0, 0, 60, 50, 8, { uid: 'c' }); identify([big], [{ c: 'grocery', s: 'supermarket', name: 'Foods', x: 4, z: 1 }], [], [road]); assert.equal(big.use.type, 'supermarket');
});
test('colours follow the name, prices the country, islands the size of the roof', () => {
  assert.notDeepEqual(brandOf('Shell').main, brandOf('BP').main); assert.deepEqual(brandOf('Shell Oil'), brandOf('Shell')); assert.ok(brandOf('Joe', 3).main); assert.match(prices({ na: true })[0][1], /^\d\.\d\d$/); assert.match(prices({ eu: true })[0][1], /^\d\.\d{3}$/); const f = (L, W) => ({ L, W, at: (u, v) => [u, v] }); assert.equal(islands(f(24, 9.5)).length, 3); assert.ok(islands(f(20, 5.5)).every(i => i.along)); assert.equal(islands(f(24, 9.5), () => false).length, 0);
});
test('a real forecourt: concrete, pumps clear of buildings and streets, a price board', async () => {
  const lon = -87.66279, lat = 41.95457, w = await liveWorldData({ origin: [-87.66, 41.95], tpl: '{z}/{x}/{y}', get: u => tile(...u.split('/').map(Number)) }), [e, n] = toLocal(lon, lat), c = cellAt(e, -n); let pumps = 0, slabs = 0, price = 0, old = 0;
  for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) { const T = await w.tile((c[0] + x) >> 3, (c[1] + y) >> 3), m = buildCellMesh(buildCellPhys(c[0] + x, c[1] + y, T), T), near = (px, pz) => Math.hypot(px - e, pz + n) < 60; if (x || y) { if (!(m.box[0] < e + 60 && m.box[2] > e - 60 && m.box[1] < -n + 60 && m.box[3] > -n - 60)) continue; }
    for (let i = 0; i < m.ground.n; i++) if (m.ground.dat[i * 4] === M.APRON) slabs++; for (let i = 0; i < m.texts.length; i++) if (/^\d\.\d\d$/.test(m.texts[i]) && near(m.signs[i * 9], m.signs[i * 9 + 2])) price++; for (let i = 0; i < m.props.length; i += 7) if ([P.PUMPS, P.CANOPY, P.TOTEM].includes(m.props[i + 5])) old++;
    const D = m.detail, B = T.around.flatMap(t => t.buildings).filter(q => !/^(canopy|none)$/.test(q.use?.type)); for (let i = 0; i < D.n; i++) { if (D.dat[i * 4] !== S.PANE || D.dat[i * 4 + 2] !== 6) continue; const px = D.pos[i * 3], pz = D.pos[i * 3 + 2]; pumps++; assert.ok(!B.some(q => inPoly(q.rings, px, pz)), 'a pump inside a building'); for (const r of T.solved.near(px, pz)) if (!r.lev && r.kind !== 'service') for (let k = 0; k + 3 < r.pts.length; k += 2) assert.ok(segDist(px, pz, r.pts[k], r.pts[k + 1], r.pts[k + 2], r.pts[k + 3]) > r.w / 2, 'a pump in the street'); } }
  assert.equal(old, 0); assert.ok(pumps >= 16, `${pumps / 4} faces of pumps`); assert.ok(slabs > 40, `${slabs}`); assert.ok(price >= 4, `${price} prices`);
});
