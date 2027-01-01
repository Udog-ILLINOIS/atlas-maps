// Facts about real houses: a line says what stands at an address, and that is what gets built there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseFact, layoutOf, recordOf, KINDS } from '../apps/city/world/facts.js';
import { spy } from '../apps/city/world/homes.js';
import { auditBuilding } from '../apps/city/world/audit-fronts.js';
import { setLook } from '../apps/city/world/worlddata.js';
import { unshed, standing, trading } from '../apps/city/world/jobs.js';
import { lookOf } from '../apps/city/live/tiles.js';
import { identify } from '../apps/city/live/identity.js';
import { give, covers, CREDIT } from '../apps/city/live/homes/index.js';
import { TILES } from '../apps/city/live/homes/tiles.js';
import { entry, LICENCE } from '../tools/bake-homes.mjs';
import { factOf } from '../tools/read-homes.mjs';

const T = { solved: { near: () => [{ pts: [-80, -10, 90, -10], w: 9, kind: 'residential', lev: 0 }] } }, chicago = f => { setLook({ ...lookOf(-87.66, 41.95), district: () => 'residential', centre: () => 0 }); try { return f(); } finally { setLook(null); } };
const house = (x, w, d, h = 8, type = 'flats', id = 7) => ({ id, rings: [[x, 0, x + w, 0, x + w, d, x, d]], cx: x + w / 2, cz: d / 2, A: w * d, h, mh: 0, box: [x, 0, x + w, d], kind: 'residential', o: {}, use: { type, name: '', source: 'guess', shops: [] } });
/** What gets drawn: seen from the street in the north, x grows to the left */
const built = (line, type) => chicago(() => { const q = house(0, 7.2, 18, 8, type); assert.equal(give([q], [[3.6, .8, line]]), 1); standing(q); let r = null; spy.home = (q, H, k) => { const e = k.best, seen = [], f = k.facing; k.facing = (g, m, w, y0, y1, o) => { if (g === e) seen.push([1 - m / g.l, y0]); return f(g, m, w, y0, y1, o); }; r = { H, n: H.Lv.n, doors: [].concat(H.F.door).map(m => 1 - m / e.l), seen, e }; }; try { const v = auditBuilding(q, T); return { ...r, q, bad: v.bad, bays: r.H.bays.filter(b => b.mid).map(b => 1 - ((b.ax + b.cx) / 2 - r.e.ax) / (r.e.cx - r.e.ax)) }; } finally { spy.home = null; } });

test('a line is read, and nonsense is refused', () => {
  const f = parseFact('gs 2 s cfc6b2 F 10 pc | 352 18s50n82B/22d55n82B'); assert.equal(f.K.name, 'greystone'); assert.deepEqual([f.floors, f.wall, f.base, f.porch, f.cornice], [2, 'stone', 1, 'p', 1]); assert.deepEqual(f.front, [0xcf, 0xc6, 0xb2]); assert.equal(f.fronts[0].up.length, 3); assert.ok(f.fronts[0].n[1] < -.9, 'looks north');
  for (const s of ['', 'castle 2 s - F - -', 'gs 2 s red F - -', 'gs two s - F - -']) assert.equal(parseFact(s), null, s); assert.deepEqual(recordOf(parseFact('fh 2 w - G - -')), { kind: 'house', units: 1, floors: 2, more: false, wall: 'siding', pitched: true });
});
test('the house that is built is the one that was written down', () => {
  const a = built('gs 2 s cfc6b2 F 10 pc | 0 25s75B/22d75B'), b = built('gs 2 s cfc6b2 F 10 pc | 0 25B75s/25B78d'); assert.deepEqual(a.bad, []); for (const r of [a, b]) { assert.equal(r.n, 2); assert.equal(r.H.wall, 'stone'); assert.deepEqual(r.H.front, [0xcf, 0xc6, 0xb2]); assert.equal(r.bays.length, 1); assert.equal(r.doors.length, 1); }
  assert.ok(Math.abs(a.doors[0] - .22) < .08 && Math.abs(a.bays[0] - .75) < .1, `door ${a.doors} bay ${a.bays}`); assert.ok(Math.abs(b.doors[0] - .78) < .08 && Math.abs(b.bays[0] - .25) < .1, `mirrored: door ${b.doors} bay ${b.bays}`);
  const c = built('fh 2 w 8ea3b3 G 8 - | 0 20s50s80s/20d65t', 'house'); assert.equal(c.H.wall, 'siding'); assert.equal(c.n, 2); assert.equal(c.bays.length, 0); const up = [...new Set(c.seen.filter(s => s[1] > c.H.floor(1) && s[1] < c.H.floor(2)).map(s => Math.round(s[0] * 100)))].sort((x, y) => x - y); assert.equal(up.length, 3, `windows upstairs at ${up}`); up.forEach((v, i) => assert.ok(Math.abs(v - [20, 50, 80][i]) < 6));
  for (const n of [1, 2, 3]) assert.equal(built(`3f ${n} b 8c4f40 F 8 - | 0 30s70t/30d70t`).n, n, `${n} storeys`);
});
test('the front is the side the fact names, also where the map shows no street there', () => chicago(() => {
  const far = { solved: { near: () => [] } }, q = house(0, 7.2, 20, 8); give([q], [[3.6, .8, '2f 2 b 6f5344 F 10 c | 0 30s/30s70d']]); let r; spy.home = (_, H, k) => { r = { l: k.best.l, nz: k.best.nz, face: k.best.face, door: H.F.door }; }; try { auditBuilding(q, far); } finally { spy.home = null; } assert.ok(r.nz < -.9 && Math.abs(r.l - 7.2) < .01, `front of ${r.l} m looks ${r.nz}`); assert.equal(r.face, 2); assert.equal([].concat(r.door).length, 1);
}));
test('windows under a porch stay there however tall the scan says the house is', () => chicago(() => {
  for (const h of [6.8, 8, 10, 10.6]) { const q = house(0, 7.2, 14, h, 'house'); give([q], [[3.6, .8, 'fh 2 w a8a0a2 G 9 P | 0 20s80s/20t50d80t']]); let r, low = 0; spy.home = (_, H, k) => { const f = k.facing; r = H; k.facing = (g, m, w, y0, y1, o) => { if (g === k.best && y0 > H.floor(0) + .2 && y1 < H.floor(1)) low++; return f(g, m, w, y0, y1, o); }; }; try { auditBuilding(q, T); } finally { spy.home = null; } assert.equal(r.n ?? r.Lv.n, 2); assert.equal(low, 2, `${h} m: ${low} of 2 windows beside the door`); }
}));
test('a corner house with a door to both streets leads with its narrow side as everywhere, whichever line came first', () => chicago(() => {
  const both = { solved: { near: () => [{ pts: [-80, -10, 90, -10], w: 9, kind: 'residential', lev: 0 }, { pts: [-10, -80, -10, 90], w: 9, kind: 'residential', lev: 0 }] } }, lead = (...L) => { const q = house(0, 9, 12, 8, 'house'); give([q], L.map((l, i) => [3 + i, 3, l])); let r; spy.home = (_, H, k) => { r = k.best.l; }; try { auditBuilding(q, both); } finally { spy.home = null; } return r; };
  const N = 'sf 2 t d9cdb0 H 12 - | 0 30s70s/33s60d', W = 'fq 2 t d9cdb0 H 12 - | 270 25s75s/28s50d75s'; assert.equal(lead(N, W), 9); assert.equal(lead(W, N), 9); assert.equal(lead(W, 'sd 2 t d9cdb0 H 12 - | 0 25s75s/'), 12, 'a side without a door does not lead');
}));
test('flats over a shop have the shop, each where it was seen', () => {
  const A = house(0, 7, 18, 11), B = house(20, 7, 18, 11), C = house(40, 7, 18, 11), l = 'mx 3 b a8604a F - - | 0 30p62p/'; give([A, B, C], [[3, 1, l], [23, 1, l], [43, 1, '3f 3 b - F - -']]); for (const q of [A, B, C]) trading(q); assert.equal(A.use.type, 'shop'); assert.deepEqual([A.use.shops[0].x, B.use.shops[0].x], [3, 23]); assert.equal(A.use.shops[0].name, '', 'no name is made up'); assert.equal(C.use.type, 'flats');
  const D = house(0, 7, 18, 11); D.use.shops = [{ t: 'bar', name: 'X', x: 1, z: 0 }]; give([D], [[3, 1, l]]); trading(D); assert.equal(D.use.shops[0].name, 'X', 'a mapped shop stays');
});
test('without a fact nothing is claimed to be known', () => chicago(() => { const q = house(0, 7.2, 18); assert.equal(give([q], [[40, 5, 'gs 2 s - F - -']]), 0); let H; spy.home = (_, h) => { H = h; }; auditBuilding(q, T); spy.home = null; assert.ok(!H.fact && !H.F.known); assert.equal(layoutOf(null, [], {}), null); }));
test('a fact goes to its own house only; two streets make one corner house; a court belongs to the building round it', () => {
  const A = house(0, 7, 18), B = house(7, 7, 18); give([A, B], [[10, 1, '3f 3 b - F - - | 0 50t/50d'], [13, 9, 'sd 3 b - F - - | 90 30s60s/']]); assert.ok(!A.o.fact); assert.equal(B.o.fact.code, '3f'); assert.equal(B.o.fact.fronts.length, 2); assert.equal(B.o.rec.floors, 3);
  const C = { ...house(0, 24, 20), rings: [[0, 0, 8, 0, 8, 14, 16, 14, 16, 0, 24, 0, 24, 20, 0, 20]] }; assert.equal(give([C], [[12, 1.6, 'cy 3 b - F - - | 0 20p80p/']]), 1); assert.equal(C.o.fact.code, 'cy'); assert.equal(give([house(0, 7, 18)], [[3, -6, '3f 3 b - F - -']]), 0, 'six metres off is somebody else');
});
test('a row of narrow houses without a height is not a row of garages', () => chicago(() => {
  const low = (x, id) => { const q = house(x, 5.5, 10, 3.1, '', id); q.low = true; q.use = undefined; return q; }, row = [0, 1, 2, 3, 4].map(i => low(i * 5.5, i + 1)), alone = low(200, 99), B = [...row, alone]; const r = identify(B, [], []); assert.deepEqual(row.map(q => q.use.type), ['row', 'row', 'row', 'row', 'row']); assert.ok(row.every(q => q.h > 7)); assert.equal(alone.use.type, 'garage');
  const shed = h => unshed({ A: 55, use: { type: 'garage', source: 'guess' }, shape: { h } }); assert.ok(/house|row/.test(shed(11)?.type)); assert.equal(shed(3.4), null); assert.equal(unshed({ A: 55, use: { type: 'garage', source: 'data' }, shape: { h: 11 } }), null);
}));
test('the files that ship hold what the lists say, with licence and credit and without anything else', () => {
  const dir = new URL('../tools/homes/', import.meta.url), want = new Map(); let n = 0; for (const f of readdirSync(dir)) if (!/\.auto\./.test(f)) for (const l of readFileSync(new URL(f, dir), 'utf8').split('\n')) if (l && l[0] !== '#') { const e = entry(l); n++; (want.get(e.key) || want.set(e.key, new Set()).get(e.key)).add([e.x, e.y, e.line].join()); }
  let size = 0, m = 0; assert.deepEqual(Object.keys(TILES).sort(), [...want.keys()].sort()); for (const [k, u] of Object.entries(TILES)) { const s = readFileSync(u, 'utf8'), j = JSON.parse(s); size += s.length; assert.equal(j.licence, 'CC BY-SA 4.0'); assert.equal(j.licence, LICENCE.licence); assert.ok(!/MLY|token|data:|https?:(?!\/\/www\.mapillary\.com\/")/.test(s), k); for (const h of j.homes) { m++; assert.ok(want.get(k).has(h.join()), `${k} ${h}: run tools/bake-homes.mjs`); assert.ok(KINDS[h[2].split(' ')[0]]); } }
  assert.equal(m, n); assert.ok(n >= 250); assert.ok(size / n < 120, `${size / n | 0} bytes a house`); assert.ok(covers(-87.6675, 41.9582) && !covers(2.35, 48.85)); assert.match(CREDIT.attribution, /Mapillary.*CC BY-SA/);
});
test('a reading of the photos becomes the same kind of line', () => {
  const R = { trust: .8, wall: [140, 79, 64], mat: 'brick', door: [5.4, 6.4, 1, 3.2, [0, 0, 0]], windows: [[1, 3.4, 1.9, 3.6], [1, 3.4, 5.2, 6.9], [5.4, 6.3, 5.2, 6.9], [1, 3.4, 8.5, 10.2], [5.4, 6.3, 8.5, 10.2]] }, s = factOf(R, { kind: 'flats', units: 3, floors: 3, wall: 'brick', pitched: false, year: 1912 }, 'flats', 7.2, 11, 180); assert.equal(s, '180 3f 3 b 8c4f40 F 10 - 19s69w/18d69w'); assert.equal(factOf({ windows: [] }), null); assert.equal(factOf(R, {}, 'flats', 7.2, 11, 0).split(' ')[2], '3', 'storeys from the rows of windows');
});
