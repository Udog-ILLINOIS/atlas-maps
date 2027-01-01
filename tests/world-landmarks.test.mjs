// Monuments, small things at the kerb, parts of one building, signs and screens: general rules, checked on made-up footprints and on real tiles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tile } from './live-tiles.mjs';
import { LiveSource } from '../apps/city/live/tiles.js';
import { identify, archPlan } from '../apps/city/live/identity.js';
import { building } from '../apps/city/world/buildings.js';
import { S, Geo } from '../apps/city/world/geo.js';
import { lonLatToTile } from '../core/geo.js';
import { inPoly } from '../apps/city/world/worlddata.js';

let id = 1; const box = (x, z, w, d, h, o, mh = 0) => ({ rings: [[x, z, x + w, z, x + w, z + d, x, z + d]], box: [x, z, x + w, z + d], cx: x + w / 2, cz: z + d / 2, h, mh, A: w * d, id: id++, kind: '', o });
const poi = (x, z, c, s, name = '') => ({ x, z, c, s, name }), road = (x0, z0, x1, z1, w = 12, kind = 'secondary') => ({ pts: [x0, z0, x1, z1], box: [Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)], kind, lev: 0, w });
const draw = q => { const b = new Geo(), d = new Geo(), o = { dist: 0, lamps: [], signs: [], texts: [], props: [], trees: [], at: () => 0 }; building(q, b, d, o); const st = new Set(); for (let i = 0; i < b.n; i++) st.add(b.b[i * 4]); let top = -9; for (let i = 0; i < b.n; i++) top = Math.max(top, b.p[i * 3 + 1]); for (const g of [b, d]) for (let i = 0; i < g.n * 3; i++) assert.ok(Number.isFinite(g.p[i])); return { b, d, o, st, top }; };
const PLAIN = new Set([S.PLAIN, S.NEON, S.METAL]), noWindows = r => [...r.st].every(s => PLAIN.has(s) || s === S.PANE && [...Array(r.b.n).keys()].every(i => r.b.b[i * 4] !== S.PANE || r.b.b[i * 4 + 2] >= 10)); // panes from 10 on are lit panels, no windows

test('a mapped sight inside a footprint is a monument without windows; an office with a sculpture in front is not', () => {
  const B = [box(0, 0, 22, 8, 20, { subtype: 'entertainment', name: 'Arco Nuovo' }), box(60, 0, 40, 40, 60, { class: 'office' }), box(140, 0, 20, 12, 9, {}), box(200, 0, 30, 30, 60, {})];
  identify(B, [poi(11, 4, 'monument', 'monument', 'Arco Nuovo'), poi(80, 20, 'monument', 'monument', 'Founders'), poi(150, 6, 'castle', 'ruins', 'Old Baths'), poi(215, 15, 'attraction', 'attraction', 'Some Square')], []);
  assert.deepEqual(B.map(q => q.use.type), ['monument', 'office', 'monument', 'apartments']); assert.equal(B[0].use.look, 'arch'); assert.equal(B[2].use.look, 'ruin'); for (const q of [B[0], B[2]]) assert.ok(noWindows(draw(q)));
});
test('one can drive through an arch: its solid parts are piers beside the passage', () => {
  const q = box(0, 0, 25, 8, 21, { name: 'Victory Arch', subtype: 'entertainment' }); identify([q], [], []); assert.equal(q.use.look, 'arch'); assert.equal(q.hull.length, 4); const P = archPlan(q);
  assert.ok(!q.hull.some(c => inPoly([c.ring], P.cx, P.cz))); assert.ok(q.hull.some(c => inPoly([c.ring], 1, 4))); assert.ok(draw(q).top > 20);
});
test('parts of one building are one thing', () => {
  const o = { parent: 'p1', name: 'Hillside Water Tower' }, B = [box(0, 0, 13, 13, 4, o), box(3, 3, 7, 7, 10, o), box(4, 4, 4, 4, 33, o)]; identify(B, [], []); for (const q of B) { assert.equal(q.use.type, 'monument'); assert.ok(noWindows(draw(q))); } assert.equal(B.filter(q => q.use.name).length, 1);
  const w = { parent: 'p2' }, C = [box(100, 0, 40, 40, 90, { ...w, class: 'office' }), box(100, 40, 40, 15, 8, w), box(140, 0, 6, 6, 30, w)]; identify(C, [], []); assert.deepEqual(C.map(q => q.use.type), ['office', 'office', 'office']);
  const s = box(300, 0, 4, 4, 33, {}); identify([s], [], []); assert.equal(s.use.type, 'structure');
});
test('small boxes at the kerb are what the map says, or nothing; garages in yards stay', () => {
  const R = [road(-100, 0, 300, 0)], B = [box(0, 7, 5, 4, 3, {}), box(40, -2, 4, 4, 3, {}), box(80, 7, 4, 4, 3, {}), box(120, 40, 6, 6, 3, {}), box(160, 12, 40, 30, 30, { class: 'commercial', name: 'Grand' }), box(170, 7, 14, 5, 4, { class: 'roof', subtype: 'outbuilding' }, 3.5), box(230, 20, 25, 15, 5, { class: 'roof', subtype: 'outbuilding' }, 4.5)];
  identify(B, [poi(2, 9, 'entrance', 'subway_entrance', 'Main St'), poi(82, 9, 'shop', 'kiosk', 'Papers'), poi(180, 27, 'theatre', 'theatre', 'Grand Theatre'), poi(242, 27, 'fuel', 'fuel', 'Fuelco')], [], R);
  assert.deepEqual(B.map(q => q.use.type), ['entrance', 'none', 'kiosk', 'garage', 'theatre', 'canopy', 'canopy']); assert.equal(B[5].use.look, 'marquee'); assert.equal(B[5].use.name, 'Grand Theatre'); assert.equal(B[6].use.look, 'gas'); assert.equal(B[6].use.name, 'Fuelco');
  assert.equal(draw(B[1]).b.n, 0); assert.deepEqual(B[0].hull, []); assert.ok(draw(B[5]).o.texts.includes('Grand Theatre')); const g = draw(B[6]); assert.ok(g.o.texts.includes('Fuelco')); assert.ok(noWindows(g));
});
const load = async (lon, lat) => { const s = await new LiveSource({ origin: [Math.round(lon * 100) / 100, Math.round(lat * 100) / 100], tpl: '{z}/{x}/{y}' }, u => tile(...u.split('/').map(Number))).init(), [x, y] = lonLatToTile(lon, lat, 14); return s.tile(14, x, y); };
test('advertising screens belong to theatre squares only', async () => {
  const n = async (a, b) => { const T = await load(a, b), k = T.buildings.filter(q => q.use.screens).length; process.env.SAY && console.log(a, b, k, T.buildings.filter(q => q.h > 26).length, T.pois.length); return k; }; assert.ok(await n(-73.9857, 40.7577) > 20); for (const [a, b] of [[-87.652, 41.942], [-87.6277, 41.8853], [2.345, 48.857], [-88.1468, 41.7857]]) assert.ok(await n(a, b) < 6);
});
test('every look of every type draws, also in parts, on stilts and as slivers', () => {
  for (const look of ['arch', 'arcade', 'tower', 'obelisk', 'column', 'ruin', 'block']) for (const parts of [1, 3]) for (const [w, d, h, mh] of [[4, 4, 30, 0], [30, 9, 20, 0], [60, 50, 36, 0], [5, 3, 1, 0], [12, 12, 20, 12], [.6, 25, 5, 0]]) { const q = box(5, 5, w, d, h, { parent: 'x' }, mh); q.use = { type: 'monument', look, parts, name: '', shops: [], tall: h }; const r = draw(q); assert.ok(r.b.n > 0 && noWindows(r), look); }
  for (const [type, look] of [['canopy', 'gas'], ['canopy', 'roof'], ['canopy', 'marquee'], ['canopy', 'shelter'], ['entrance'], ['kiosk']]) for (const [w, d] of [[4, 4], [40, 12], [2, 9]]) { const q = box(5, 5, w, d, 4, {}); q.use = { type, look, name: 'Name', shops: [] }; const r = draw(q); assert.ok(r.b.n > 0 && noWindows(r), type + look); }
});
test('an underground stop does not turn the tower above it into a station; a hotel named like its building does make it one', () => {
  const o = { parent: 'g' }, B = [box(0, 0, 50, 50, 200, { ...o, name: '4 Grand Square' }), box(50, 0, 14, 14, 40, o)], C = [box(300, 0, 50, 50, 150, { parent: 'h', name: 'The Marlow' }), box(350, 0, 16, 16, 40, { parent: 'h' })];
  identify([...B, ...C], [poi(57, 7, 'railway', 'station', 'Grand Square'), poi(358, 8, 'lodging', 'hotel', 'The Marlow Hotel')], []); for (const q of B) assert.notEqual(q.use.type, 'station'); assert.equal(C[0].use.type, 'hotel');
});
test('a platform roof of any size is a roof on posts, and no post stands in the street', () => {
  const q = box(0, -10, 60, 11, 10, { class: 'shelter' }, 9.5); identify([q], [], [], [road(-50, -4, 100, -4)]); assert.equal(q.use.type, 'canopy'); const b = new Geo(), d = new Geo(); building(q, b, d, { dist: 0, lamps: [], signs: [], texts: [], props: [], trees: [], at: () => 2 }); let low = 99; for (let i = 0; i < b.n; i++) low = Math.min(low, b.p[i * 3 + 1]); assert.ok(low > 9);
});
test('where the parts of a sight rise as high as its outline, only the parts are drawn', () => {
  const B = [box(0, 0, 80, 20, 100, { uid: 'g', name: 'River Arch', subtype: 'entertainment' }), box(0, 0, 8, 20, 90, { parent: 'g', name: 'River Arch', subtype: 'entertainment' }), box(8, 0, 64, 20, 100, { parent: 'g', name: 'River Arch', subtype: 'entertainment' }, 90), box(72, 0, 8, 20, 90, { parent: 'g', name: 'River Arch', subtype: 'entertainment' })];
  identify(B, [], []); assert.equal(B[0].use.type, 'none'); assert.equal(draw(B[0]).b.n, 0); assert.deepEqual(B[0].hull, []); for (const q of B.slice(1)) assert.ok(['monument', 'structure'].includes(q.use.type));
});
