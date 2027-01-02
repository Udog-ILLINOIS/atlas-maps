// Homes: what the records say decides how a house is built, every window is whole and on its wall, and fine parts can be left out from afar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { homePlan, levels, frontYards } from '../apps/city/world/homes.js';
import { auditBuilding } from '../apps/city/world/audit-fronts.js';
import { gabled, unscanned } from '../apps/city/world/buildings.js';
import { setLook, look } from '../apps/city/world/worlddata.js';
import { lookOf } from '../apps/city/live/tiles.js';
import { S } from '../apps/city/world/geo.js';
import { overgrown } from '../apps/city/world/jobs.js';
import { drawShape } from '../apps/city/live/shapes/draw.js';

const road = (x0, z0, x1, z1) => ({ pts: [x0, z0, x1, z1], w: 9, kind: 'residential', lev: 0 });
const T = (...r) => ({ solved: { near: () => [road(-80, -10, 90, -10), ...r] } });
const house = (w, d, h, type, rec, id = 77) => ({ id, rings: [[0, 0, w, 0, w, d, 0, d]], cx: w / 2, cz: d / 2, A: w * d, h, mh: 0, box: [0, 0, w, d], kind: 'residential', o: { rec }, use: { type, name: '', source: 'data', why: 'place', shops: [], att: 0 } });
const parts = v => { const o = []; for (let i = 0; i < v.d.n; i++) if (v.d.b[i * 4] === S.SASH) o.push([v.d.p[i * 3], v.d.p[i * 3 + 1], v.d.p[i * 3 + 2], v.d.b[i * 4 + 2] & 7]); return o; };
const at = (lon, lat, f) => { setLook({ ...lookOf(lon, lat), district: () => 'residential', centre: () => 0 }); try { f(); } finally { setLook(null); } }, CHICAGO = [-87.66, 41.95];

test('the record decides walls, height of the ground floor and storeys', () => at(...CHICAGO, () => {
  const wood = homePlan(house(7, 18, 8, 'house', { year: 1886, wall: 'siding', floors: 2, pitched: true, bsmt: 'Full' }), S.HOUSE), brick = homePlan(house(7, 20, 11.5, 'flats', { year: 1911, wall: 'brick', floors: 3, bsmt: 'Full' }), S.BRICK), fresh = homePlan(house(7, 20, 11.5, 'flats', { year: 2008, wall: 'brick', floors: 3, bsmt: 'Slab' }), S.BRICK);
  assert.equal(wood.sty, S.BOARDS); assert.ok([S.BRICK, S.STONE].includes(brick.sty)); assert.ok(brick.old && fresh.late && !fresh.old); assert.equal(levels(brick, 11.5).n, 3); assert.ok(levels(brick, 11.5).base > .9); assert.ok(levels(fresh, 10).base < levels(brick, 11.5).base);
}));
test('every home gets a door with steps up to it, whole windows and a yard', () => at(...CHICAGO, () => {
  for (const [type, rec] of [['house', { year: 1890, wall: 'siding', pitched: true }], ['flats', { year: 1910, wall: 'brick', bsmt: 'Full' }], ['flats', { year: 2005, wall: 'brick' }], ['row', {}], ['apartments', {}], ['house', undefined]]) for (let id = 1; id < 24; id++) {
    const q = house(type === 'apartments' ? 24 : 7.2, 18, type === 'house' ? 8 : 11, type, rec, id), v = auditBuilding(q, T()), P = parts(v); assert.deepEqual(v.bad, [], `${type} ${id}`); assert.ok(P.some(p => p[3] === 7 && p[2] < .1), 'a door to the street'); assert.ok(P.filter(p => p[3] !== 7 && p[2] < .1).length >= 8, 'windows to the street'); assert.ok(frontYards(q, T()).length, 'a front yard');
  }
}));
test('two houses side by side differ, the same house never changes', () => at(...CHICAGO, () => {
  const k = id => JSON.stringify(parts(auditBuilding(house(7.2, 18, 11, 'flats', {}, id), T()))), all = new Set(Array.from({ length: 20 }, (_, i) => k(i + 1))); assert.ok(all.size >= 12, `${all.size} fronts of 20`); assert.equal(k(5), k(5));
}));
test('a corner lot has its door on the narrow side', () => at(...CHICAGO, () => {
  const v = auditBuilding(house(7.2, 20, 11, 'flats', {}, 3), T(road(17, -80, 17, 80))), D = parts(v).filter(p => p[3] === 7 && p[1] < 3); assert.ok(D.some(p => p[2] < .1)); assert.ok(!D.some(p => p[0] > 7.15 && p[2] > 2 && p[2] < 18));
}));
test('what nobody sees from afar comes last in the buffer', () => at(...CHICAGO, () => { const v = auditBuilding(house(7.2, 18, 11, 'flats', { bsmt: 'Full' }, 4), T()), m = v.d.done(true); assert.ok(m.fine > 0 && m.fine < m.idx.length); }));
test('measured walls stand exactly on the outline, so no window sinks into them', () => {
  const ring = [0, 0, 8, 0, 8, 12, 0, 12], v = Float32Array.from([0, 0, 4, -.07, 8, 0, 8, 12, 0, 12]), face = { p: [0, 0, 9], lo: 9, hi: 9, t: [0, 1, 2, 0, 2, 3, 0, 3, 4], A: 96 }, edges = Float32Array.from([[0, 1, -1, 0, 0, 0, .5], [1, 2, -1, 0, 0, .5, 1], [2, 3, -1, 0, 1, 0, 1], [3, 4, -1, 0, 2, 0, 1], [4, 0, -1, 0, 3, 0, 1]].flat());
  const P = [], b = { n: 0, t: [[]], v: (...a) => (P.push(a), b.n++) }; drawShape({ rings: [ring], use: { type: 'house' }, shape: { v, faces: [face], edges, open: 0, h: 9, mark: [4, 0, 0] } }, b, b, { S, st: S.BRICK, seed: 1, nf: 3, fh: 3, A: 96, col: [1, 2, 3], r2: .5, r3: .5 });
  assert.ok(P.length); for (const [x, , z] of P) if (Math.abs(x - 4) < .01) assert.ok(Math.abs(z) < 1e-4, `wall ${z} m off its line`);
});
test('a tree over a small house does not make it a tower', () => {
  const q = (A, h, s, o, type = 'flats') => ({ A, h, mh: 0, o, use: { type }, shape: s ? { h: s } : undefined });
  assert.ok(overgrown(q(34, 6.6, 20.2, {}, 'garage'))); const two = q(96, 12.8, 13.3, { floors: 2 }); assert.ok(overgrown(two)); assert.ok(two.h < 8.5); assert.ok(overgrown(q(140, 7, 15, { floors: 2 })));
  for (const a of [[150, 11.2, 11.4, { rec: { floors: 3 } }], [150, 11.7, 11.4, { rec: { floors: 2 } }], [96, 12.8, 13.3, {}], [90, 30, 31, { floors: 2 }, 'church'], [700, 15, 14.5, { floors: 2 }], [70, 8, 8.5, {}]]) { const b = q(...a); assert.ok(!overgrown(b), JSON.stringify(a)); assert.equal(b.h, a[1]); }
});

test('a wall colour that was seen decides the material where no record does, and a record wins over it', () => at(...CHICAGO, () => {
  let n = 0;
  for (let i = 0; i < 60; i++) { const q = () => house(7, 18, 10, 'flats', null, i * 31 + 5), red = homePlan(q(), S.BRICK, null, [150, 82, 58]), blue = homePlan(q(), S.BRICK, null, [110, 140, 170]), rec = homePlan(house(7, 18, 10, 'flats', { wall: 'brick', floors: 3, year: 1910 }, i * 31 + 5), S.BRICK, null, [110, 140, 170]); if (!red || !blue) continue; n++; assert.equal(red.sty, S.BRICK); assert.equal(red.grey, false); assert.notEqual(blue.sty, S.STONE); assert.equal(blue.wall, 'siding'); assert.equal(rec.wall, 'brick'); }
  assert.ok(n > 40);
}));

test('a detached American house has a pitched roof, adobe country a flat one, Miami and Paris keep their own rule', () => {
  const ring = [0, 0, 12, 0, 12, 9, 0, 9], share = (lon, lat, x = {}) => { let n = 0; at(lon, lat, () => { for (let i = 0; i < 400; i++) n += gabled({ id: i * 37 + 11, rings: [ring], A: 108, h: 6, mh: 0, use: { type: 'house' }, o: {}, ...x }, look()); }); return n / 400; };
  for (const [name, lon, lat] of [['Fresno', -119.79, 36.74], ['Salt Lake City', -111.9, 40.72], ['Colorado Springs', -104.8, 38.84], ['Detroit', -83.1, 42.4], ['Houston', -95.4, 29.8]]) assert.ok(share(lon, lat) > .88, name); assert.ok(share(-105.95, 35.68) < .4, 'Santa Fe'); assert.equal(share(-80.2, 25.79), 0); assert.equal(share(2.35, 48.86), 0);
  assert.equal(share(-119.79, 36.74, { use: { type: 'apartments' } }), 0); const row = { use: { type: 'row' }, A: 150 }; assert.ok(share(-119.79, 36.74, row) > .88, 'two houses in one'); assert.equal(share(-87.65, 41.94, row), 0, 'a Chicago row'); assert.equal(share(-75.16, 39.95, row), 0, 'a Philadelphia terrace'); assert.equal(share(-87.65, 41.94, { ...row, h: 11 }), 0, 'a Chicago two-flat'); assert.equal(share(-119.79, 36.74, { o: { roof: { shape: 'flat' } } }), 0, 'the map says flat');
});
test('a scan without any slope does not make a house flat; one with slopes, and a large building, keep theirs', () => {
  const ring = [0, 0, 12, 0, 12, 9, 0, 9], q = (f, A = 108) => ({ id: 48, rings: [ring], A, h: 6, mh: 0, use: { type: 'house' }, o: {}, shape: { h: 5, faces: f } }); at(-119.79, 36.74, () => {
    assert.equal(unscanned(q([{ A: 90, p: [0, 0, 5] }, { A: 12, p: null }]), look()).shape, undefined); assert.ok(unscanned(q([{ A: 54, p: [.4, 0, 5] }, { A: 54, p: [-.4, 0, 5] }]), look()).shape); assert.ok(unscanned(q([{ A: 900, p: [0, 0, 5] }], 900), look()).shape); });
});
