// Public building records: reading them, and giving each to the right footprint.
import test from 'node:test';
import assert from 'node:assert/strict';
import { homeOf, cook } from '../apps/city/live/records/cook.js';
import { attach, merge, supplier } from '../apps/city/live/records/index.js';
const box = (x, y, w, d, o = {}) => ({ geom: [[x, y, x + w, y, x + w, y + d, x, y + d]], props: { o } }), m = .5;
test('one line of the assessor is read, what it does not say is left out', () => {
  assert.deepEqual(homeOf({ class: '211', char_yrblt: '1910.0', char_type_resd: '2 Story', char_ext_wall: 'Masonry', char_roof_cnst: 'Tar + Gravel', char_apts: 'Three', char_gar1_size: '2 cars', char_gar1_att: 'No' }), { units: 3, kind: 'flats', floors: 2, year: 1910, wall: 'brick', pitched: false });
  assert.deepEqual(homeOf({ class: '203', char_type_resd: '1.5 Story', char_ext_wall: 'Frame', char_roof_cnst: 'Shingle + Asphalt', char_apts: 'None', char_gar1_size: '1 cars', char_gar1_att: 'Yes' }), { units: 1, kind: 'house', floors: 1, attic: true, wall: 'siding', pitched: true, garage: 1 }); assert.equal(homeOf({ class: '295' }).kind, 'row'); assert.equal(homeOf({ class: '203' }).wall, undefined);
});
test('a record goes to the house on its lot, not to the garage behind it', () => {
  const house = box(100, 100, 20, 40), shed = box(104, 160, 12, 12), next = box(130, 100, 20, 40), rec = { kind: 'house', units: 1, wall: 'brick' }; assert.equal(attach([house, shed, next], [[110, 150, rec]], m), 1); assert.equal(house.props.o.rec, rec); assert.equal(shed.props.o.rec, undefined); assert.equal(next.props.o.rec, undefined); const far = box(400, 400, 20, 40); attach([far], [[300, 300, rec]], m); assert.equal(far.props.o.rec, undefined);
});
test('several lots under one roof are a row', () => { const r = merge([{ kind: 'house', units: 1, wall: 'brick' }, { kind: 'house', units: 1, wall: 'brick' }, { kind: 'house', units: 1, wall: 'siding' }]); assert.deepEqual([r.kind, r.units, r.wall, r.lots], ['row', 3, 'brick', 3]); });
test('the supplier asks for exact lots in small groups, and only where it knows something', async () => {
  const asked = [], lots = Array.from({ length: 600 }, (_, i) => ({ pin: String(1e13 + i), class: i % 10 ? '203' : '100', lon: '-87.65', lat: '41.95' })), out = await cook.load([-87.66, 41.94, -87.64, 41.96], async u => { const q = new URL(u).searchParams.get('$where'); asked.push(q); if (u.includes('nj4t')) return lots; return [...q.matchAll(/'(\d+)'/g)].map(a => ({ pin: a[1], class: '203', char_ext_wall: 'Frame' })); });
  assert.equal(out.length, 540); assert.equal(asked.length, 4); assert.ok(asked.slice(1).every(q => /pin in\('/.test(q) && q.length < 6000)); assert.equal(supplier(-87.65, 41.95), cook); assert.equal(supplier(2.35, 48.85), null);
});
