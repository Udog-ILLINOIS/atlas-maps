// Known places must come out as what they are. The expectations are common knowledge about Wrigleyville, not read back from the classifier.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tile } from './live-tiles.mjs';
import { LiveSource } from '../apps/city/live/tiles.js';
import { shares, identify, typeOf } from '../apps/city/live/identity.js';
import { toLocal, lonLatToTile } from '../core/geo.js';
import { inPoly } from '../apps/city/world/worlddata.js';

const load = async (lon, lat) => { const s = await new LiveSource({ origin: [Math.round(lon * 100) / 100, Math.round(lat * 100) / 100], tpl: '{z}/{x}/{y}' }, u => tile(...u.split('/').map(Number))).init(), [x, y] = lonLatToTile(lon, lat, 14); return s.tile(14, x, y); };
// name, type, rough position worked out from the street address on Chicago's grid (YMCA: 3333 N Marshfield, Center on Halsted: 3656 N Halsted)
const KNOWN = [['Wrigley Field', 'stadium', -87.6555, 41.9482], ['Music Box Theatre', 'cinema', -87.6640, 41.9498], ['Blaine Elementary School', 'school', -87.6652, 41.9509], ['Jewel-Osco', 'supermarket', -87.6690, 41.9352], ['Metro', 'theatre', -87.6589, 41.9498], ['Lakeview YMCA', 'gym', -87.6693, 41.9426], ['Saint Alphonsus Roman Catholic Church', 'church', -87.6640, 41.9358], ['Lincoln Belmont Branch Library', 'library', -87.6690, 41.9405], ['City Suites Hotel', 'hotel', -87.6527, 41.9396], ['Chicago Police Department 19th District', 'police', -87.6497, 41.9474], ['Advocate Illinois Masonic Hospital', 'hospital', -87.6507, 41.9361], ['Center on Halsted', 'civic', -87.6494, 41.9491], ['The Vic', 'theatre', -87.6538, 41.9395]];
const SHOPS = [["Al's Beef", 'fastfood'], ['Sidetrack', 'bar'], ['Roundhouse 66', 'bar'], ['Potbelly', 'fastfood']];

test('known places around Wrigleyville have the right type, name and spot', async () => {
  const T = await load(-87.652, 41.942);
  for (const [name, type, lon, lat] of KNOWN) { const [e, n] = toLocal(lon, lat), q = T.buildings.filter(q => q.use.name === name && q.use.type === type).sort((a, b) => Math.hypot(a.cx - e, a.cz + n) - Math.hypot(b.cx - e, b.cz + n))[0]; assert.ok(q, `${name} is not a ${type}`); assert.equal(q.use.source, 'data'); assert.ok(Math.hypot(q.cx - e, q.cz + n) < 160, `${name} is ${Math.hypot(q.cx - e, q.cz + n) | 0} m off`); }
  for (const [name, type] of SHOPS) assert.ok(T.buildings.some(q => q.use.shops.some(s => s.name === name && s.t === type)), name);
  assert.ok(T.buildings.some(q => q.use.type === 'gas' && q.use.name === 'Shell'));
});
test('every building has a type and says where it came from; no name without data; the answer is repeatable', async () => {
  for (const [lon, lat] of [[-87.652, 41.942], [2.345, 48.857], [139.7005, 35.6595]]) {
    const T = await load(lon, lat), names = new Set(T.pois.map(p => p.name.replace(/\s+/g, ' ').trim().slice(0, 60))), S = JSON.stringify(T.buildings.map(q => q.use));
    for (const q of T.buildings) { const u = q.use; assert.ok(u.type); assert.ok(u.source === 'data' || u.source === 'guess'); if (u.source === 'guess') assert.equal(u.name, ''); for (const s of u.shops) if (s.name) assert.ok(names.has(s.name)); if (u.why === 'place' && u.name) assert.ok(names.has(u.name)); }
    const again = await load(lon, lat); assert.equal(JSON.stringify(again.buildings.map(q => q.use)), S); const o = shares(T.buildings); assert.ok(o.data > 300);
  }
});
test('a place joins the footprint it lies in, else the nearest frontage within 12 m, else none', () => {
  const box = (x, z, w, d, id) => ({ rings: [[x, z, x + w, z, x + w, z + d, x, z + d]], box: [x, z, x + w, z + d], cx: x + w / 2, cz: z + d / 2, h: 6, mh: 0, A: w * d, id }), B = [box(0, 0, 20, 20, 1), box(40, 0, 20, 20, 2), box(100, 0, 20, 20, 3)];
  const r = identify(B, [{ x: 10, z: 10, c: 'restaurant', s: 'pizza', name: 'In' }, { x: 33, z: 10, c: 'bar', s: 'pub', name: 'Near' }, { x: 80, z: 10, c: 'cafe', s: 'cafe', name: 'Far' }], []);
  assert.deepEqual(B.map(q => q.use.name), ['In', 'Near', '']); assert.equal(B[2].use.source, 'guess'); assert.equal(r.rest[0].name, 'Far'); assert.ok(inPoly(B[0].rings, 10, 10));
});
test('street clutter is never a building', () => { for (const [c, s] of [['bicycle_parking', 'bicycle_parking'], ['bus', 'bus_stop'], ['post', 'post_box'], ['gate', 'gate'], ['art_gallery', 'artwork'], ['fuel', 'charging_station'], ['railway', 'tram_stop'], ['waste_basket', 'waste_basket']]) assert.ok(!typeOf(c, s), c); });
test('the building\'s own class comes first; measured shapes reach drawing and colliders and can be taken away again', async () => {
  const box = (x, z, w, d, id, o) => ({ rings: [[x, z, x + w, z, x + w, z + d, x, z + d]], box: [x, z, x + w, z + d], cx: x + w / 2, cz: z + d / 2, h: 6, mh: 0, A: w * d, id, o }), B = [box(0, 0, 20, 20, 1, { class: 'school', name: 'Hill School' }), box(40, 0, 20, 20, 2, { class: 'house' }), box(80, 0, 20, 20, 3, { class: 'retail' }), box(120, 0, 30, 30, 4, { subtype: 'religious' })];
  identify(B, [{ x: 10, z: 10, c: 'restaurant', s: 'pizza', name: 'Canteen' }, { x: 90, z: 10, c: 'cafe', s: 'cafe', name: 'Bean' }], []);
  assert.deepEqual(B.map(q => [q.use.type, q.use.name, q.use.source]), [['school', 'Hill School', 'data'], ['house', '', 'data'], ['cafe', 'Bean', 'data'], ['church', '', 'data']]);
  const { hooks } = await import('../apps/city/live/hooks.js'), { liveWorldData } = await import('../apps/city/live/tiles.js'), W = await import('../apps/city/world/worlddata.js'), { buildCellMesh } = await import('../apps/city/world/mesher.js');
  const w = await liveWorldData({ origin: [-87.65, 41.94], tpl: '{z}/{x}/{y}', get: u => tile(...u.split('/').map(Number)) }), c = W.cellAt(0, -700), T = await w.tile(c[0] >> 3, c[1] >> 3), b = W.tileBox(17, ...c), q = T.tile.buildings.find(q => q.A > 150 && q.box[0] > b[0] && q.box[2] < b[2] && q.box[1] > b[1] && q.box[3] < b[3]);
  let seen = 0; hooks.draw = (p, bb, d, k) => { seen++; assert.equal(p, q); k.wall(bb, 0, 0, 5, 0, 0, 33, 0, k.bays(5), 0, 8, k.st, k.col); }; const plain = buildCellMesh(W.buildCellPhys(...c, T), T).build.n;
  q.shape = { h: 9, colliders: [{ ring: q.rings[0], h: 33, mh: 0 }] }; const p = W.buildCellPhys(...c, T), m = buildCellMesh(p, T); assert.equal(seen, 1); assert.ok(p.bh.includes(33)); assert.notEqual(m.build.n, plain); q.shape = undefined; hooks.draw = null; assert.equal(buildCellMesh(W.buildCellPhys(...c, T), T).build.n, plain);
});
