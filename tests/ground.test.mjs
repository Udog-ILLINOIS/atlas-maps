// The real ground (apps/city/live/ground): colours from photos, trees, hills, street widths. Synthetic scenes with known answers; no network.
import test from 'node:test'; import assert from 'node:assert/strict';
import { setOrigin, lonLatToTile } from '../core/geo.js';
import { LIN, srgb8, OPEN, ROOF, ROAD, calibrate, correct, groundTint, roofColour, crowns, leaf } from '../apps/city/live/ground/colour.js';
import { PHOTOS, photosAt, blank, creditOf, Photos, io } from '../apps/city/live/ground/photos.js';
import { surveyCell, windowOf, calibrateWindow, greenOnly, frame, coverOf, wideTint } from '../apps/city/live/ground/survey.js';
import { findTrees } from '../apps/city/live/ground/trees.js';
import { Backoff } from '../apps/city/live/backoff.js';
import { Terrain, io as tio } from '../apps/city/live/ground/terrain.js';
import { measureStreets } from '../apps/city/live/ground/streets.js';
import { tileBox } from '../apps/city/world/worlddata.js';
const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m || ''} ${a} should be ${b} +- ${e}`), rnd = s => () => { s = s + 0x6d2b79f5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

/** 160 x 160 albedo: lawn left, paving right, a road across, a white house on the lawn, a red car on the road, shade on the paving */
function scene() {
  const W = 160, H = 160, a = new Float32Array(W * H * 3), mask = new Uint8Array(W * H), r = rnd(7), set = (i, j, c, k) => { const n = .96 + .08 * r(); for (let q = 0; q < 3; q++) a[3 * (j * W + i) + q] = c[q] * n; if (k !== undefined) mask[j * W + i] = k; }, box = (x0, y0, x1, y1, c, k) => { for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) set(i, j, c, k); };
  box(0, 0, 80, H, [.10, .17, .05], OPEN); box(80, 0, W, H, [.36, .35, .33], OPEN); box(0, 70, W, 78, [.17, .167, .16], ROAD); box(60, 71, 63, 74, [.5, .03, .03]); box(30, 30, 45, 50, [.7, .7, .68], ROOF); box(100, 100, 125, 120, [.02, .022, .03]); return { W, H, rgb: a, mask };
}
const at = (o, n, i, j) => [0, 1, 2].map(c => LIN[o[(j * n + i) * 4 + c]]);

test('sRGB round trip', () => { for (let i = 0; i < 256; i++) assert.equal(srgb8(LIN[i]), i); });
test('haze and a blue cast are taken out of a photo', () => {
  const s = scene(), h = s.rgb.slice(); for (let i = 0; i < h.length; i += 3) { h[i] = h[i] * .9 + .03; h[i + 1] = h[i + 1] * .95 + .04; h[i + 2] = h[i + 2] * 1.1 + .06; }
  correct(h, calibrate(h, s.mask)); const m = (i, j) => [0, 1, 2].map(c => h[3 * (j * 160 + i) + c]), road = m(20, 74), lawn = m(10, 10);
  assert.ok(Math.max(...road) / Math.min(...road) < 1.25, 'streets are grey: ' + road); assert.ok(road[1] > .1 && road[1] < .3); assert.ok(lawn[1] > lawn[0] * 1.2 && lawn[1] > lawn[2] * 1.4, 'lawn is green: ' + lawn);
});
test('ground colour: no roof, car or shade is left in it', () => {
  const s = scene(), n = 120, o = groundTint({ ...s, m: 20, n }), under = at(o, n, 17, 20), car = at(o, n, 41, 52), shade = at(o, n, 92, 90);
  assert.ok(under[1] > under[0] * 1.15 && Math.max(...under) < .3, 'lawn below the house: ' + under); assert.ok(car[0] < car[1] * 1.45, 'the red car is gone: ' + car); assert.ok(shade[1] > .14, 'shade is lit: ' + shade); near(at(o, n, 10, 54)[1], .167, .03, 'road'); near(at(o, n, 5, 5)[1], .17, .03, 'lawn');
});
test('roof colour ignores shade and overhanging trees, and says so when it cannot know', () => {
  const px = (...L) => Float32Array.from(L.flatMap(([n, ...c]) => Array.from({ length: n }, () => c).flat())), c = roofColour(px([60, .5, .2, .15], [25, .03, .03, .04], [20, .05, .11, .03])); near(LIN[c >> 16], .5, .05); near(LIN[c >> 8 & 255], .2, .04);
  assert.equal(roofColour(px([30, .05, .11, .03])), -1); assert.equal(roofColour(px([1, 0, 0, 0])), -1);
});
test('crowns: uneven dark green is trees, a smooth lawn is not; crowns do not pile up', () => {
  const W = 100, H = 100, a = new Float32Array(W * H * 3), r = rnd(3); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const t = i > 50, k = t ? .3 + 1.1 * r() : .97 + .06 * r(); a.set([.05 * k, (t ? .085 : .12) * k, .03 * k], 3 * (j * W + i)); }
  const L = crowns({ W, H, rgb: a, mask: new Uint8Array(W * H) }, 1.8); assert.ok(L.length > 20, 'trees ' + L.length); assert.equal(L.filter(t => t[0] < 47).length, 0, 'none on the lawn');
  for (const p of L) for (const q of L) if (p !== q) assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) * 1.8 > .9 * (p[2] + q[2])); assert.ok(leaf(.05, .1, .03) > .9); assert.equal(leaf(.2, .2, .2), 0);
});
test('cover: grass, paving, soil, unknown', () => {
  const d = new Uint8Array(128 * 128 * 4), C = [[95, 125, 70], [150, 150, 148], [170, 135, 100]]; for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) { const k = i >> 5; if (k < 3) d.set([...C[k], 255], (j * 128 + i) * 4); }
  const o = coverOf(d); assert.equal(o.data.length, 4096); assert.deepEqual([8, 24, 40, 56].map(i => o.data[30 * 64 + i]), [1, 2, 3, 0]);
});

test('photo sources: open licences with credits, the country first, the whole world last', () => {
  for (const p of PHOTOS) { assert.ok(p.licence && p.credit, p.id); assert.match(p.url(p.z, 1, 2), /^https:\/\//); assert.doesNotMatch(new URL(p.url(p.z, 1, 2)).hostname, /google|bing|virtualearth|arcgisonline|mapbox/i); }
  assert.equal(photosAt(-87.65, 41.95)[0].id, 'usgs'); assert.equal(photosAt(2.33, 48.86).at(-1).id, 's2'); assert.deepEqual(photosAt(77.2, 28.6).map(p => p.id), ['s2']); assert.equal(creditOf('usgs s2').length, 2);
});
test('a source without a picture hands over to the next one; tiles are kept', async () => {
  const old = { ...io }; let asked = 0; try { io.bytes = async u => { asked++; return /eox/.test(u) ? Uint8Array.of(2) : null; }; io.pixels = async () => ({ w: 256, h: 256, data: new Uint8ClampedArray(262144).fill(90) }); const P = new Photos(-87.65, 41.95), [x, y] = lonLatToTile(-87.65, 41.95, 16), t = await P.tile(x, y); assert.equal(t.id, 's2'); assert.equal(t.data.length, 262144); const k = asked; await P.tile(x, y); assert.equal(asked, k); assert.ok(blank({ data: new Uint8ClampedArray(4096).fill(255) })); } finally { Object.assign(io, old); }
});
test('one map cell: tint and cover in the agreed form, roofs by building id, trees sifted by the photo', () => {
  setOrigin(-87.65, 41.95); const [cx, cy] = lonLatToTile(-87.6512, 41.9507, 17), b = tileBox(17, cx, cy), x = (b[0] + b[2]) / 2, z = (b[1] + b[3]) / 2, bx = [x - 15, z - 15, x + 15, z + 15], house = { id: 42, rings: [[bx[0], bx[1], bx[2], bx[1], bx[2], bx[3], bx[0], bx[3]]], box: bx, cx: x, cz: z, A: 900 }, road = { pts: [b[0], z + 40, b[2], z + 40], box: [b[0], z + 40, b[2], z + 40], w: 9 }, tiles = [{ buildings: [house], roads: [road], water: [] }], G = frame(cx * 128, cy * 128), r = rnd(5);
  const px = (tx, ty) => { const d = new Uint8ClampedArray(262144); for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) { const X = G.lx(tx * 256 + i + .5 - cx * 128), Z = G.lz(ty * 256 + j + .5 - cy * 128), n = r() * 6, c = Math.abs(X - x) < 15 && Math.abs(Z - z) < 15 ? [190, 90, 70] : Math.abs(Z - z - 40) < 4.5 ? [150, 150, 148] : Math.hypot(X - x + 60, Z - z + 60) < 4 ? [60, 90, 42] : Math.abs(Z - z - 90) < 7 ? [16, 20, 18] /* deep shade, as in every real photo */ : [95, 125, 70]; d.set([c[0] + n, c[1] + n, c[2] + n, 255], (j * 256 + i) * 4); } return { data: d, trust: 1 }; };
  const K = calibrateWindow(windowOf(cx * 128 - 64, cy * 128 - 64, 256, 256, px, tiles)), o = surveyCell(cx, cy, px, tiles, K); assert.equal(o.tint.n, 128); assert.equal(o.tint.data.length, 65536); assert.equal(o.cover.n, 64); assert.deepEqual(Object.keys(o.roofs), ['42']); const c = o.roofs[42]; assert.ok((c >> 16) > (c & 255) * 1.7, 'red roof'); const m = at(o.tint.data, 128, 64, 64); assert.ok(m[1] > m[0], 'lawn below the house'); assert.equal(surveyCell(cx, cy, () => null, tiles, K), null);
  assert.equal(greenOnly(Float32Array.from([x - 60, z - 60, 9, 3, 0, x, z, 9, 3, 0]), px, K).length, 5, 'a "tree" on the red roof goes, one on green stays');
  assert.equal(greenOnly(Float32Array.from([x - 60, z + 5, 9, 3, 0]), px, K).length, 0, 'a "tree" where the photo shows nothing but lawn goes');
  const roof = []; for (let i = 0; i < 10; i++) roof.push(x + i * .3, z, 9, 3, 0); assert.equal(greenOnly(Float32Array.from([...roof, x, z, 4, 1, 0]), px, K).length, 50, 'where none of ten tall crowns is green the photo is a winter one: they stay, the low thing beside them goes'); assert.equal(greenOnly(Float32Array.from(roof.slice(0, 25)), px, K).length, 0, 'five are too few to say so');
  const w = wideTint({ data: new Uint8ClampedArray(64 * 64 * 4).fill(120), size: 64, trust: 1 }, K); assert.equal(w.length, 16384); assert.ok(w[3] > 0);
});

test('trees in a laser scan: right place and height; houses, wires and posts are not trees', () => {
  const r = rnd(11), p = { n: 0, x: [], y: [], z: [], cls: [], ret: [] }, G = 180, add = (x, z, y, c, e = 1) => { p.x.push(x); p.z.push(z); p.y.push(y); p.cls.push(c); p.ret.push(1 | e << 4); p.n++; }, tree = (X, Z, h, R) => { for (let i = 0; i < R * R * 9; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * R; add(X + Math.cos(a) * d, Z + Math.sin(a) * d, G + h * (1 - .45 * (d / R) ** 2) - r() * h * .25, 5, 2); } };
  for (let i = 0; i < 16000; i++) add(r() * 100, r() * 100, G + r() * .1, 2); tree(25, 25, 14, 4.5); tree(60, 30, 8, 3); for (let i = 0; i < 1500; i++) add(60 + r() * 20, 60 + r() * 20, G + 9, 5); for (let i = 0; i < 100; i++) add(i, 90, G + 8, 1); for (let i = 0; i < 4; i++) add(10.5, 80.5, G + 7 + i * .3, 1);
  const T = findTrees({ box: [0, 0, 100, 100], pts: p, buildings: [{ box: [60, 60, 80, 80], rings: [[60, 60, 80, 60, 80, 80, 60, 80]] }] }), L = []; for (let i = 0; i < T.length; i += 5) L.push([...T.slice(i, i + 5)]); assert.equal(L.length, 2, JSON.stringify(L)); L.sort((a, b) => b[2] - a[2]);
  near(L[0][0], 25, 2); near(L[0][1], 25, 2); near(L[0][2], 14, 1.5); near(L[0][3], 4.5, 1.6); near(L[1][0], 60, 2); near(L[1][2], 8, 1.2); assert.equal(findTrees({ box: [0, 0, 10, 10], pts: { n: 0 } }).length, 0);
});

const hill = (z, x, y) => { const d = new Uint8Array(262144), k = 2 ** (13 - z); for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) { const X = (x * 256 + i) * k, Y = (y * 256 + j) * k, h = 60 + 40 * Math.sin(X / 60) * Math.cos(Y / 70) + 32768; d.set([h >> 8, h & 255, (h % 1) * 256, 255], (j * 256 + i) * 4); } return d; };
test('terrain: the same height in every worker whatever was loaded first, never below 0, no kinks', async () => {
  const old = tio.tile; tio.tile = async (z, x, y) => hill(z, x, y); try {
    const O = [-87.65, 41.95]; setOrigin(...O); const a = new Terrain(), b = new Terrain(); await a.init(O); await b.init(O); assert.equal(a.datum, b.datum); await a.load([-900, -900, 900, 900]); await b.load([100, 100, 300, 300]);
    let lo = 1e9, hi = -1e9, kink = 0; for (let x = 100; x < 300; x += 13) for (let z = 100; z < 300; z += 17) assert.equal(a.at(x, z), b.at(x, z)); for (let x = -800; x < 800; x++) { const h = a.at(x, 50); lo = Math.min(lo, h); hi = Math.max(hi, h); kink = Math.max(kink, Math.abs(a.at(x - 1, 50) - 2 * h + a.at(x + 1, 50))); } assert.ok(lo >= 0); assert.ok(hi - lo > 5, 'hills ' + (hi - lo)); assert.ok(kink < .03, 'kink ' + kink);
  } finally { tio.tile = old; }
});
test('terrain: without data the ground is flat, not broken', async () => { const old = tio.tile; tio.tile = async () => null; try { setOrigin(0, 0); const t = new Terrain(); await t.init([0, 0]); await t.load([-100, -100, 100, 100]); assert.equal(t.at(5, 5), 0); } finally { tio.tile = old; } });

const until = async (f, ms = 4000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) assert.fail('never: ' + f); await new Promise(r => setTimeout(r, 5)); } };
test('terrain: a height tile that fails is fetched later, one probe at a time, and built ground does not move', { timeout: 20000 }, async () => {
  const old = tio.tile, steps = Backoff.steps; Backoff.steps = [.1, .2, .4, .5]; let down = false, n = 0, now = 0, most = 0; const O = [-87.65, 41.95];
  tio.tile = async (z, x, y) => { n++; now++; most = Math.max(most, now); await new Promise(r => setTimeout(r, 3)); now--; if (down) throw new Error('HTTP 503'); return hill(z, x, y); };
  const t = new Terrain(), ref = new Terrain(); try {
    setOrigin(...O); await ref.init(O); await ref.load([-6000, -900, 6000, 900]); await t.init(O); await t.load([-300, -300, 300, 300]); const old1 = []; for (let x = -300; x <= 300; x += 20) old1.push(t.at(x, 10)); down = true;
    // far off, where nothing has been loaded: level for now
    const box = [4000, -100, 4200, 100]; await t.load(box); const pts = []; for (let x = 4000; x <= 4200; x += 10) { pts.push(x); assert.equal(t.at(x, 0), 0); }
    n = most = 0; await new Promise(r => setTimeout(r, 1300)); assert.ok(n >= 3 && n <= 6, 'probes ' + n); assert.equal(most, 1); const m = n; for (let i = 0; i < 20; i++) await t.load([4000 + i * 200, -100, 4200 + i * 200, 100]); assert.ok(n - m <= 1, 'loads must not ask while the server is down: ' + (n - m));
    down = false; await until(() => ![...t.raw.values()].some(p => p.failed)); await t.load(box);
    for (const x of pts) assert.equal(t.at(x, 0), 0, 'ground moved at ' + x); old1.forEach((h, i) => assert.equal(t.at(-300 + i * 20, 10), h));
    // hills again further on, reached without a step
    let hi = 0, step = 0; await t.load([4200, -100, 5600, 100]); for (let x = 4200; x < 5600; x++) { const h = t.at(x, 0); hi = Math.max(hi, h); step = Math.max(step, Math.abs(h - t.at(x - 1, 0))); } let rs = 0; for (let x = 4200; x < 5600; x++) rs = Math.max(rs, Math.abs(ref.at(x, 0) - ref.at(x - 1, 0))); assert.ok(hi > 5, 'hills ' + hi); assert.ok(step < rs + .15, `step ${step} of ${rs}`);
    let same = 0; for (let x = -4000; x < -3000; x += 50) { await t.load([x, 0, x + 50, 50]); assert.equal(t.at(x, 9), ref.at(x, 9)); same++; } assert.ok(same);
  } finally { tio.tile = old; Backoff.steps = steps; t.reset(); ref.reset(); }
});
test('terrain: when even the first tiles fail the hills still come, but not under what is built', { timeout: 20000 }, async () => {
  const old = tio.tile, steps = Backoff.steps; Backoff.steps = [.1, .2, .4, .5]; let down = true; const O = [-87.65, 41.95]; tio.tile = async (z, x, y) => { if (down) throw new Error('offline'); return hill(z, x, y); };
  const t = new Terrain(), ref = new Terrain(); try {
    setOrigin(...O); await t.init(O); await t.load([-100, -100, 100, 100]); for (let x = -100; x <= 100; x += 10) assert.equal(t.at(x, 0), 0);
    down = false; await until(() => t.on); await ref.init(O); assert.equal(t.datum, ref.datum); await t.load([-100, -100, 2600, 100]); await ref.load([-100, -100, 2600, 100]); for (let x = -100; x <= 100; x += 10) assert.equal(t.at(x, 0), 0); for (let x = 1500; x < 2500; x += 50) assert.equal(t.at(x, 0), ref.at(x, 0));
  } finally { tio.tile = old; Backoff.steps = steps; t.reset(); ref.reset(); }
});

test('street widths come from the mapped sidewalks and house fronts', () => {
  const y = 6090, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + .5) / 16384))), u = v => v / (40030173.6 * Math.cos(lat) / 16384 / 4096), line = Y => Float64Array.from([200, Y, 3800, Y]), F = (type, props, ...geom) => ({ type, props, geom }), wall = (a, b) => Float64Array.from([200, a, 3800, a, 3800, b, 200, b]);
  const L = { transportation: { extent: 4096, features: [F(2, { class: 'minor', oneway: 1 }, line(500)), F(2, { class: 'path', subclass: 'footway' }, line(500 - u(8.6)), line(500 + u(8.6))), F(2, { class: 'minor' }, line(2000)), F(2, { class: 'minor' }, line(3500)), F(2, { class: 'secondary' }, line(1200)), F(2, { class: 'path', subclass: 'footway' }, line(1200 - u(8.2)), line(1200 + u(8.2)))] }, building: { features: [F(3, {}, wall(2000 - u(12), 2000 - u(3)), wall(2000 + u(3), 2000 + u(12))), F(3, {}, wall(1200 - u(20), 1200 - u(10.4)), wall(1200 + u(10.4), 1200 + u(20)))] } };
  const S = measureStreets(L, 14, 4200, y), a = S.get(0, 0), lane = S.get(2, 0), main = S.get(4, 0); near(a.w, 9, 1, 'tree-lined street'); assert.equal(a.lanes, 1); assert.ok(a.parking[0] > 2 && a.parking[1] > 2); assert.ok(a.verge[0] > 1.5); assert.ok(lane.half < 3 && lane.half >= 1.9, 'a lane stays between its houses: ' + lane.half); near(main.half, 6, .7, 'shopping street'); assert.ok(main.walk[0] > 3);
  assert.equal(S.get(3, 0), null); assert.equal(S.at(2000, 500, 1, 0), a); assert.equal(S.at(2000, 500, 0, 1), null); assert.equal(measureStreets({}, 14, 1, 1).size, 0);
});

test('start-up: no worker and no download before the first street stands; early trees are kept', async () => {
  const { createGround } = await import('../apps/city/live/ground/ground.js'), old = globalThis.Worker, made = [], sent = []; globalThis.Worker = class { constructor() { made.push(this); } postMessage(m) { sent.push(m); } terminate() {} };
  try { let ok; const p = new Promise(r => { ok = r; }), g = createGround({ live: { origin: [0, 0] }, setCell() {}, ready: () => p }); for (let i = 0; i < 100; i++) g.update(0, 0, 0, 0, .1); g.trees(1, 2, new Float32Array(5)); await new Promise(r => setTimeout(r, 20)); assert.equal(made.length, 0);
    ok(); await new Promise(r => setTimeout(r, 5)); g.update(0, 0, 0, 0, .1); assert.equal(made.length, 1); assert.deepEqual(sent.map(m => Object.keys(m)[0]), ['init', 'cell', 'focus']); g.dispose(); } finally { globalThis.Worker = old; }
});
