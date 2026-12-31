// Measured building shapes: laser points over real footprints (small samples of the USGS 2017 survey) against what the code builds from them.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import zlib from 'node:zlib';
import { measure, height, OPEN } from '../apps/city/live/shapes/measure.js';
import { arrange, area, inRings } from '../apps/city/live/shapes/arrange.js';
import { drawShape } from '../apps/city/live/shapes/draw.js';
import { tileId, PMTiles } from '../apps/city/live/shapes/pmtiles.js';
import { features, release, overtureTile, source } from '../apps/city/live/shapes/overture.js';
import { lambert93, CopcSet } from '../apps/city/live/shapes/copc.js';
import { Ept, merc, unmerc } from '../apps/city/live/shapes/ept.js';
import { net, usgs, ign, sources } from '../apps/city/live/shapes/providers.js';

const here = p => new URL(p, import.meta.url);
function sample(name) {
  const s = JSON.parse(zlib.gunzipSync(fs.readFileSync(here(`fixtures/shapes/${name}.json.gz`)))), b = Buffer.from(s.data, 'base64'), n = s.n, f = (o, z) => Float64Array.from({ length: n }, (_, i) => b.readUInt16LE(o + i * 2) / 20 + z);
  return { q: { rings: s.rings, A: s.A, h: s.h, mapH: s.mapH }, pts: { n, x: f(0, s.x0), z: f(2 * n, s.z0), y: f(4 * n, s.y0), cls: Uint8Array.from(b.subarray(6 * n)), ret: new Uint8Array(n).fill(17) }, spacing: s.spacing };
}
const inTri = (v, t, i, x, z) => { const [ax, az, bx, bz, cx, cz] = [t[i], t[i + 1], t[i + 2]].flatMap(k => [v[2 * k], v[2 * k + 1]]), s = (px, pz, qx, qz) => (qx - px) * (z - pz) - (qz - pz) * (x - px), a = s(ax, az, bx, bz), b = s(bx, bz, cx, cz), c = s(cx, cz, ax, az); return a >= 0 && b >= 0 && c >= 0 || a <= 0 && b <= 0 && c <= 0; };
const at = (s, x, z) => { for (const f of s.faces) for (let i = 0; i < f.t.length; i += 3) if (inTri(s.v, f.t, i, x, z)) return f.p ? f.p[0] * x + f.p[1] * z + f.p[2] : 0; return null; };
/** Footprint overlap and height error against the raw points: per square (3 m or more) the median of nine small ones, so that a wall full of echoes on its rim does not outvote the roof; squares with mixed heights left out. */
function compare({ q, pts, spacing }, s) {
  const G = Math.max(3, spacing * 2.2), C = new Map(), [sx, sz] = s.shift; for (let i = 0; i < pts.n; i++) { if (pts.cls[i] === 7 || pts.cls[i] === 18) continue; const x = pts.x[i] + sx, z = pts.z[i] + sz, k = Math.floor(x / G) + '/' + Math.floor(z / G), t = Math.floor(x / G * 3) + '/' + Math.floor(z / G * 3); let c = C.get(k); if (!c) C.set(k, c = new Map()); let l = c.get(t); if (!l) c.set(t, l = []); l.push(pts.y[i] - s.base); }
  let e2 = 0, n = 0, ok = 0; for (const [k, m] of C) { if (m.size < 5) continue; const c = [...m.values()].map(l => l.sort((a, b) => a - b)[l.length >> 1]); const [i, j] = k.split('/').map(Number), x = (i + .5) * G, z = (j + .5) * G; if (!inRings(q.rings, x, z)) continue; c.sort((a, b) => a - b); if (c[c.length - 1] - c[0] > 2.5) continue; const h = at(s, x, z); if (h === null) continue; const e = Math.abs(h - c[c.length >> 1]); e2 += e * e; if (e < 2) ok++; n++; }
  let both = 0, any = 0; const r = q.rings[0], b = [1e9, 1e9, -1e9, -1e9]; for (let i = 0; i < r.length; i += 2) { b[0] = Math.min(b[0], r[i]); b[2] = Math.max(b[2], r[i]); b[1] = Math.min(b[1], r[i + 1]); b[3] = Math.max(b[3], r[i + 1]); }
  for (let x = b[0] - 3; x < b[2] + 3; x += 2.03) for (let z = b[1] - 3; z < b[3] + 3; z += 2.03) { const A = inRings(q.rings, x, z), B = at(s, x, z) !== null; if (A && B) both++; if (A || B) any++; } return { rmse: Math.sqrt(e2 / n), near: ok / n, n, iou: both / any };
}
const edges = s => Array.from({ length: s.edges.length / 7 }, (_, i) => s.edges.subarray(i * 7, i * 7 + 7));
/** Every side of every face is an edge that knows the face: no gaps between roofs and walls. */
function closed(s) {
  const seen = new Map(), id = (a, b) => a < b ? a + ':' + b : b + ':' + a; s.faces.forEach((f, k) => { const m = new Map(); for (let i = 0; i < f.t.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const e = id(f.t[i + a], f.t[i + b]); m.set(e, (m.get(e) || 0) + 1); } for (const [e, n] of m) if (n === 1) { const l = seen.get(e); if (l) l.push(k); else seen.set(e, [k]); } });
  const E = new Map(edges(s).map(e => [id(e[0], e[1]), e])); let bad = 0; for (const [e, F] of seen) { const r = E.get(e); if (r && !F.some(k => r[2] !== k && r[3] !== k)) continue; const [a, c] = e.split(':').map(Number), X = s.v[2 * a], Z = s.v[2 * a + 1], dx = s.v[2 * c] - X, dz = s.v[2 * c + 1] - Z, l = Math.hypot(dx, dz) || 1, on = i => { const x = s.v[2 * i] - X, z = s.v[2 * i + 1] - Z, t = (x * dx + z * dz) / l; return Math.abs(x * dz - z * dx) / l < .02 && t > -.02 && t < l + .02; };
    let len = 0; for (const r of E.values()) if (F.every(k => r[2] === k || r[3] === k) && on(r[0]) && on(r[1])) len += Math.hypot(s.v[2 * r[0]] - s.v[2 * r[1]], s.v[2 * r[0] + 1] - s.v[2 * r[1] + 1]); if (len < l - .05) bad++; // a straight side may be several edges
  }
  return { bad, n: seen.size };
}
for (const [name, rmse, top] of [['stadium', 2.2, [28, 40]], ['mart', 1.8, [85, 108]], ['tower', null, [430, 460]]]) test(`${name}: the built shape matches the scan`, () => {
  const d = sample(name), s = measure(d.q, d.pts, { spacing: d.spacing }); assert.ok(s, 'has a shape'); const c = compare(d, s), w = closed(s); console.log(name, JSON.stringify(c), 'top', s.top.toFixed(1), 'faces', s.faces.length, 'open', s.open.toFixed(2));
  assert.ok(c.n >= 12, 'enough squares compared: ' + c.n); assert.ok(c.near > .8, 'squares within 2 m: ' + c.near); assert.ok(c.iou > .98, 'footprint overlap ' + c.iou); if (rmse) assert.ok(c.rmse < rmse, 'height error ' + c.rmse); /* on the tower one square on the edge of a 200 m step says nothing in a mean */ assert.ok(s.top > top[0] && s.top < top[1], 'top ' + s.top); assert.ok(w.bad <= w.n * .005, `${w.bad} of ${w.n} sides without a wall`); assert.ok(s.faces.length < 200);
});
test('a stadium keeps its field open and walkable', () => { const d = sample('stadium'), s = measure(d.q, d.pts, { spacing: d.spacing }); assert.ok(s.open > .03 || d.q.rings.length > 1); assert.ok(s.colliders.length > 0 && s.colliders.length < 12); });
test('a building site with a crane is not mistaken for the building on the map', () => { const d = sample('site'); assert.equal(measure(d.q, d.pts, { spacing: d.spacing }), null); });
test('a tower on the map and an empty lot in the scan: the map wins', () => { const d = sample('mart'), y = d.pts.y.map(() => 180 + Math.random() * .1); assert.equal(measure(d.q, { ...d.pts, y }, { spacing: d.spacing }), null); });

// made-up scans with a known answer
const house = (roof, W = 12, D = 9, step = 1.1) => { const x = [], z = [], y = [], cls = []; let r = 7; const rnd = () => (r = r * 16807 % 2147483647) / 2147483647; for (let a = -10; a < W + 10; a += step) for (let b = -10; b < D + 10; b += step) { const X = a + rnd() * .4, Z = b + rnd() * .4, i = X > 0 && X < W && Z > 0 && Z < D; x.push(X); z.push(Z); y.push(100 + (i ? roof(X, Z) : 0) + rnd() * .08); cls.push(i ? 6 : 2); } return { q: { rings: [[0, 0, W, 0, W, D, 0, D]], A: W * D, h: 0, mapH: false }, pts: { n: x.length, x, z, y, cls, ret: x.map(() => 17) } }; };
test('gable roof: two planes, ridge along the house', () => { const d = house((x, z) => 5 + 3 * (1 - Math.abs(z - 4.5) / 4.5)), s = measure(d.q, d.pts, { spacing: 1.1 }); assert.ok(s); const sl = s.faces.filter(f => f.p && Math.hypot(f.p[0], f.p[1]) > .3); assert.equal(sl.length, 2); assert.ok(sl.every(f => Math.abs(f.p[1]) > Math.abs(f.p[0]) * 5)); assert.ok(Math.abs(at(s, 6, 4.5) - 8) < .6, 'ridge ' + at(s, 6, 4.5)); });
test('hip roof: four planes that all fall outwards', () => { const f = (x, z) => 8 - .7 * Math.max(Math.abs(z - 4.5), Math.abs(x - 7) - 2.5), d = house(f, 14, 9), s = measure(d.q, d.pts, { spacing: 1.1 }); assert.equal(s.form, 'hip'); for (const [x, z] of [[7, 4.5], [1, 4.5], [13, 4.5], [7, 1], [7, 8]]) assert.ok(Math.abs(at(s, x, z) - f(x, z)) < .5, `${x},${z}: ${at(s, x, z)}`); });
test('flat roof: one level at the right height', () => { const d = house(() => 9), s = measure(d.q, d.pts, { spacing: 1.1 }); assert.ok(s.faces.length <= 2); assert.ok(Math.abs(at(s, 5, 5) - 9) < .3); });
test('trees over a roof do not raise it', () => { const d = house(() => 6); const n = d.pts.n; for (let i = 0; i < n; i += 5) { const x = d.pts.x[i], z = d.pts.z[i]; if (x < 0 || x > 5 || z < 0 || z > 9) continue; d.pts.x.push(x); d.pts.z.push(z); d.pts.y.push(114); d.pts.cls.push(5); d.pts.ret.push(1 | 3 << 4); } d.pts.n = d.pts.x.length; const s = measure(d.q, d.pts, { spacing: 1.1 }); assert.ok(Math.abs(at(s, 2.5, 4.5) - 6) < .6, String(at(s, 2.5, 4.5))); });
test('arrange cuts a square along a line into faces that fill it', () => { const G = arrange([[0, 0, 10, 0, 10, 10, 0, 10]], [[4, -1, 4, 11]], x => x < 4 ? 1 : 2); assert.equal(G.faces.length, 2); assert.deepEqual(G.faces.map(f => Math.round(Math.abs(f.A))).sort((a, b) => a - b), [40, 60]); assert.equal(Math.abs(area([0, 0, 10, 0, 10, 10, 0, 10])), 100); });
test('drawn triangles are finite and stay inside the building', () => {
  const d = sample('mart'), s = measure(d.q, d.pts, { spacing: d.spacing }), V = [], b = { t: [[]], v: (...a) => V.push(a) - 1 }, S = { PLAIN: 1, FLATROOF: 2, SHINGLE: 3 }; drawShape({ ...d.q, shape: s, o: {}, use: {} }, b, d, { S, st: 9, col: [200, 200, 200], fh: 3.5, h: s.h, A: d.q.A, seed: .5, r3: .3, bays: l => l / 3 });
  assert.ok(b.t[0].length > 300 && b.t[0].length % 3 === 0); assert.ok(b.t[0].every(i => i >= 0 && i < V.length)); assert.ok(V.every(v => v.every(Number.isFinite) && v[1] < s.top + 25 && v[1] > -1));
});

test('PMTiles: tile numbers follow the published curve', () => { assert.equal(tileId(0, 0, 0), 0); assert.equal(tileId(1, 1, 0), 4); assert.equal(tileId(12, 3423, 1763), 19078479); });
test('PMTiles: reads one tile by ranges, and says null for a missing one', async () => {
  const vi = v => { const o = []; do { o.push(v & 127 | (v > 127 ? 128 : 0)); v = Math.floor(v / 128); } while (v); return o; }, id = tileId(14, 4203, 6086), dir = [...vi(1), ...vi(id), ...vi(1), ...vi(5), ...vi(1)], f = new Uint8Array(200 + 5); f.set([0x50, 0x4d, 0x54, 0x69, 0x6c, 0x65, 0x73, 3]); const w = new DataView(f.buffer); w.setBigUint64(8, 127n, true); w.setBigUint64(16, BigInt(dir.length), true); w.setBigUint64(56, 200n, true); f[97] = 1; f[98] = 1; f.set(dir, 127); f.set([1, 2, 3, 4, 5], 200);
  const p = new PMTiles('x', async (u, o, l) => f.slice(o, o + l)); assert.deepEqual([...await p.tile(14, 4203, 6086)], [1, 2, 3, 4, 5]); assert.equal(await p.tile(14, 4204, 6086), null);
});
const sq = (x, s) => [[x, 0, x + s, 0, x + s, s, x, s]], bl = (props, geom) => ({ type: 3, props, geom });
test('Overture: storeys give a height, nonsense heights give way to storeys, parts replace a covered whole', () => {
  const f = p => features({ building: { extent: 4096, features: [bl(p, sq(0, 100))] } })[0].props; assert.ok(Math.abs(f({ id: 'a', num_floors: 5 }).render_height - 17.1) < .5); assert.ok(f({ id: 'a', num_floors: 7, height: 7.5 }).render_height > 20); assert.equal(f({ id: 'a', num_floors: 3, height: 11 }).render_height, 11); assert.equal(f({ id: 'a' }).render_height, undefined); assert.ok(f({ id: 'a', num_floors: 1, height: 152.4 }).render_height < 5);
  const o = features({ building: { extent: 4096, features: [bl({ id: 'a', height: 50 }, sq(0, 100))] }, building_part: { extent: 4096, features: [bl({ id: 'p', building_id: 'a', height: 50 }, sq(0, 95))] } }); assert.equal(o.length, 1); assert.equal(o[0].props.o.parent, 'a');
});
test('Overture: a part hanging in the air comes down to what is below it, a supported one stays up', () => {
  const o = features({ building: { extent: 4096, features: [bl({ id: 'a', height: 45 }, sq(0, 100))] }, building_part: { extent: 4096, features: [bl({ id: 'p', building_id: 'a', height: 10 }, sq(0, 100)), bl({ id: 'q', building_id: 'a', height: 45, min_height: 33 }, sq(20, 40)), bl({ id: 'r', building_id: 'a', height: 14, min_height: 10 }, sq(70, 20))] } }), m = Object.fromEntries(o.map(f => [f.props.o.uid, f.props])); assert.equal(o.length, 3); assert.equal(m.q.render_min_height, 10); assert.equal(m.r.render_min_height, 10); assert.ok(m.q.o.loose && !m.r.o.loose);
});
test('Overture: newest release first, a known one when the listing fails, null when nothing answers', async () => {
  const L = await release(async () => '<Prefix>tiles/2026-10-21.0/</Prefix><Prefix>tiles/2026-11-18.10/</Prefix><Prefix>tiles/2026-11-18.2/</Prefix>'); assert.deepEqual(L, ['2026-11-18.10', '2026-11-18.2', '2026-10-21.0']); assert.equal((await release(async () => { throw new Error('off'); })).length, 1);
  const keep = { ...source }; Object.assign(source, { range: async () => { throw new Error('fetch failed'); }, release: async () => ['2026-01-01.0'] }); assert.equal(await overtureTile(1, 2, 500), null); Object.assign(source, keep);
});
test('Lambert-93: known point, and back', () => { const [x, y] = lambert93.fwd(3, 46.5); assert.ok(Math.abs(x - 700000) < .01 && Math.abs(y - 6600000) < .01); const [a, b] = lambert93.inv(...lambert93.fwd(-1.55, 47.22)); assert.ok(Math.abs(a + 1.55) < 1e-9 && Math.abs(b - 47.22) < 1e-9); const m = unmerc(...merc(12.3, 45.6)); assert.ok(Math.abs(m[1] - 45.6) < 1e-9); });
test('EPT: only the nodes over the wanted box are listed', async () => {
  const H = { '0-0-0-0': 10, '1-0-0-0': 5, '1-1-0-0': 6, '1-1-1-0': 7 }, e = new Ept('http://x/ept.json', async u => new TextEncoder().encode(JSON.stringify(/hier/.test(u) ? H : { dataType: 'laszip', srs: { horizontal: '3857' }, bounds: [0, 0, 0, 1024, 1024, 1024], span: 128 }))); const N = await e.find([{ box: [600, 10, 700, 20], depth: 1 }]); assert.deepEqual(N.map(n => n.key), ['0-0-0-0', '1-1-0-0']); assert.equal(e.depthFor(4, 0), 1);
});
test('COPC: the first file of a list that exists is used, no file means no scan', async () => { const asked = [], s = new CopcSet({ tiles: () => [['a', 'b']], proj: lambert93, range: async u => { asked.push(u); return null; } }); assert.equal(await s.at(2, 48), false); assert.deepEqual(asked, ['a', 'b']); });
test('who has scans where', async () => {
  const keep = { ...net }; net.json = async u => JSON.parse(fs.readFileSync(u)); net.bytes = async () => null; assert.ok((await usgs.cover(-87.6359, 41.8789)).length); assert.equal((await usgs.cover(-30, 35)).length, 0); assert.equal(usgs.near(139.7, 35.7), false); assert.ok(ign.near(2.35, 48.85)); assert.deepEqual(await sources(139.7, 35.7), []); assert.deepEqual(await sources(2.35, 48.85), []); Object.assign(net, keep);
});

test('a slow building tile falls back in time, then arrives late', async () => {
  const O = await import('../apps/city/live/shapes/overture.js?late'), before = O.source.range; let go; const gate = new Promise(r => { go = r; });
  O.source.range = async () => { await gate; throw new Error('HTTP 503'); }; O.source.release = async () => []; O.retry.waits = [5, 5];
  try {
    const t0 = Date.now(), a = await O.overtureTile(1, 1, 60); assert.equal(a, null); assert.ok(Date.now() - t0 < 1000); assert.equal(O.stats.fallback, 1);
    const l = O.late(1, 1); go(); assert.equal(await l, false); assert.equal(O.stats.lost, 1); // gave up: nothing changes
    assert.equal(await O.late(9, 9), false);
  } finally { O.source.range = before; }
});

test('walls keep their windows when the same building comes with another outline', async () => {
  const { refit, mark } = await import('../apps/city/live/shapes/refit.js'), R = [0, 0, 20, 0, 20, 8, 0, 8], v = new Float32Array(R), faces = [{ p: null, h: 0 }, { p: [0, 0], c: 9, t: [0, 1, 2, 0, 2, 3] }];
  const make = () => ({ v, h: 9, faces, mark: mark([R]), tops: new Float32Array(4), edges: new Float32Array([0, 1, 0, 1, 0, 0, 1, 1, 2, 0, 1, 1, 0, 1, 2, 3, 0, 1, 2, 0, 1, 3, 0, 0, 1, 3, 0, 1]) });
  const a = make(), was = Array.from(a.edges); refit(a, [R]); assert.deepEqual(Array.from(a.edges), was);
  for (const r of [[20, 0, 20, 8, 0, 8, 0, 0], [0, 8, 20, 8, 20, 0, 0, 0], [0, 0, 10, 0, 20, 0, 20, 8, 0, 8]]) { // another start, the other way round, one more corner
    const s = refit(make(), [r]); for (let i = 0; i < 28; i += 7) { const [p, q, , , k, t0, t1] = s.edges.slice(i, i + 7), j = (2 * k + 2) % r.length, wall = Math.hypot(r[j] - r[2 * k], r[j + 1] - r[2 * k + 1]), len = Math.hypot(v[2 * q] - v[2 * p], v[2 * q + 1] - v[2 * p + 1]); assert.ok(Math.abs(Math.abs(t1 - t0) * wall - len) < .01, `edge ${i / 7} of ${r}`); }
  }
});

test('shapes of a cell travel as one block and come back the same', async () => {
  const { pack, unpack } = await import('../apps/city/live/shapes/pack.js'), all = {}; for (let i = 0; i < 300; i++) all[i * 7919] = { h: 5.25 + i, name: 'é', inner: i % 9 === 0, faces: [{ p: null, h: 0 }, { p: [.1, .2, 3], lo: -Infinity, hi: 2, t: [0, 1, 2] }], edges: new Float32Array([1, 2, 3.5, i]), v: new Float32Array(0), colliders: [{ ring: new Float32Array(8), h: i }] };
  const p = pack(all), sent = structuredClone(p); assert.deepEqual(unpack(sent), all); assert.equal(unpack(all), all); assert.equal(unpack(null), null);
  const s = unpack(sent)[7919]; assert.notEqual(s.edges.buffer, s.colliders[0].ring.buffer);
  let t = performance.now(); structuredClone(all); const plain = performance.now() - t; t = performance.now(); structuredClone(p); assert.ok(performance.now() - t < Math.max(4, plain));
});

test('a stadium: seats face the field, the roof behind and above them is not seats; no thin fins', async () => {
  const { seating } = await import('../apps/city/live/shapes/draw.js'), L = sample('stadium'), s = measure(L.q, L.pts, { spacing: L.spacing }), S = seating(s, L.q.rings); let seats = 0, roof = 0; for (const f of s.faces) if (f.p) S.has(f) ? seats += f.A : roof += f.A;
  assert.ok(seats > 3000 && roof > 5000, `${seats | 0} m2 seats, ${roof | 0} m2 roof`); assert.ok(S.size > 5);
});

test('poles and single high echoes do not become walls', () => {
  const q = { rings: [[0, 0, 30, 0, 30, 20, 0, 20]], box: [0, 0, 30, 20], A: 600, h: 6, mapH: true }, x = [], z = [], y = [], cls = [], ret = []; const put = (a, b, h, c) => { x.push(a); z.push(b); y.push(h); cls.push(c); ret.push(17); };
  for (let a = -8; a < 38; a += .8) for (let b = -8; b < 28; b += .8) { const i = a > 0 && a < 30 && b > 0 && b < 20; put(a, b, i ? 6 : 0, i ? 1 : 2); } for (let h = 7; h < 14; h += .3) { put(1.2, 1.3, h, 1); put(15.2, 9.9, h, 1); put(15.9, 9.9, h, 1); } for (let a = 0; a < 30; a += .5) put(a, 12.1, 11, 1); // two poles and a wire
  for (let a = 8; a < 14; a += .35) for (let b = 15; b < 16.6; b += .35) put(a, b, 12, 1); // a sign on the roof, 1.6 m thick
  const s = measure(q, { n: x.length, x: Float64Array.from(x), z: Float64Array.from(z), y: Float64Array.from(y), cls: Uint8Array.from(cls), ret: Uint8Array.from(ret) }, { spacing: .8 });
  assert.ok(s); for (const f of s.faces) if (f.p) for (const i of f.t) assert.ok(height(f, s.v, i) < 7.5, `a corner at ${height(f, s.v, i).toFixed(1)} m on a 6 m roof`);
});

test('what tapers becomes a stack of sections; legs stay apart; stepped towers and churches do not', async () => {
  const { loft } = await import('../apps/city/live/shapes/loft.js'); let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, sq = r => [-r, -r, r, -r, r, r, -r, r];
  const cloud = f => { const P = []; for (let a = -70; a < 70; a += 1.5) for (let b = -70; b < 70; b += 1.5) P.push([a, b, 0, 2]); f((x, y, z) => P.push([x, z, y, 1])); return { n: P.length, x: Float64Array.from(P, p => p[0]), z: Float64Array.from(P, p => p[1]), y: Float64Array.from(P, p => p[2] + 100), cls: Uint8Array.from(P, p => p[3]), ret: new Uint8Array(P.length).fill(17) }; };
  const box = r => ({ rings: [sq(r)], A: 4 * r * r, box: [-r, -r, r, r], h: 100, mapH: true }), at = (s, y) => { let w = 0; for (const t of s.loft) for (let i = 1; i < t.y.length; i++) if (t.y[i - 1] <= y && t.y[i] >= y) { const f = (y - t.y[i - 1]) / (t.y[i] - t.y[i - 1]); for (let k = 0; k < t.r[i].length; k += 2) w = Math.max(w, Math.abs(t.r[i - 1][k] * (1 - f) + t.r[i][k] * f)); } return w; };
  const half = y => 40 * (1 - y / 200) ** 3 + 1, frame = loft(box(40), [sq(40)], cloud(put => { for (let i = 0; i < 24000; i++) { const y = rnd() * 200, r = half(y), leg = y < 50 ? 7 : r; put((rnd() < .5 ? -1 : 1) * (r - rnd() * leg), y, (rnd() < .5 ? -1 : 1) * (r - rnd() * leg)); } }), { spacing: 1 });
  assert.ok(frame && frame.loft.length === 5 && frame.bare, 'four legs and a shaft'); for (const y of [20, 60, 100, 150]) assert.ok(Math.abs(at(frame, y) - half(y)) < 2.5, `${at(frame, y).toFixed(1)} wide at ${y}, not ${half(y).toFixed(1)}`);
  const cone = loft(box(30), [sq(30)], cloud(put => { for (let i = 0; i < 9000; i++) { const y = rnd() * 90, a = rnd() * 6.283, r = 25 * (1 - y / 100); put(r * Math.cos(a), y, r * Math.sin(a)); } }), { spacing: 1, used: true }); assert.ok(cone && !cone.box && !cone.bare && cone.loft.length === 1);
  const steps = put => { for (let a = -30; a < 30; a += .8) for (let b = -30; b < 30; b += .8) { const m = Math.max(Math.abs(a), Math.abs(b)); put(a, m < 10 ? 150 : m < 20 ? 90 : 40, b); } for (let i = 0; i < 4000; i++) { const y = rnd() * 150, r = y > 90 ? 10 : y > 40 ? 20 : 30; put(r, y, (rnd() - .5) * 2 * r); } }; assert.equal(loft(box(30), [sq(30)], cloud(steps), { spacing: .8 }), null);
});
const recorder = () => { const V = [], t = []; return { V, t: [t], get n() { return V.length; }, v: (...a) => V.push(a) - 1 }; }, STYLE = { FLATROOF: 8, PLAIN: 11, SHINGLE: 10, CONDO: 3, SEATS: 77 }, kit = o => ({ S: STYLE, st: 3, col: [200, 200, 200], seed: 1, fh: 3, A: 5000, r3: 0, roofC: null, ...o });
/** Every triangle's winding must agree with the normal of its corners, or it is invisible. */
const facing = b => { let bad = 0; for (let i = 0; i < b.t[0].length; i += 3) { const [p, q, r] = [0, 1, 2].map(k => b.V[b.t[0][i + k]]), u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], w = [r[0] - p[0], r[1] - p[1], r[2] - p[2]], n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], d = [0, 1, 2].reduce((s, k) => s + n[k] * (p[3 + k] + q[3 + k] + r[3 + k]), 0); if (Math.hypot(...n) > 1e-6 && d <= 0) bad++; } return bad; };
test('a scalloped round tower on open decks: outline kept, decks where the scan sees them, storeys as rings', async () => {
  const { drum, roundness } = await import('../apps/city/live/shapes/drum.js'); let seed = 5; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, R = a => 18 + 1.6 * Math.abs(Math.sin(a * 6)), ring = f => Array.from({ length: 144 }, (_, i) => { const a = (i >> 1) / 72 * 2 * Math.PI, r = f(a); return i % 2 ? r * Math.sin(a) : r * Math.cos(a); });
  const make = low => { const P = [], put = (r, a, y, c = 1) => P.push([r * Math.cos(a), y, r * Math.sin(a), c]); for (let i = 0; i < 4000; i++) put(R(0) * Math.sqrt(rnd()), rnd() * 6.283, 120); for (let i = 0; i < 9000; i++) { const y = rnd() * 120, a = rnd() * 6.283; if (y > 40 || low) put(y > 40 ? R(a) : 19.5, a, y); } for (let i = 0; i < 500; i++) { put(24 + rnd() * 2, rnd() * 6.283, 0, 2); put(5 * Math.sqrt(rnd()), rnd() * 6.283, 130); put(5 * Math.sqrt(rnd()), rnd() * 6.283, 130); } return { n: P.length, x: Float32Array.from(P, p => p[0]), y: Float32Array.from(P, p => p[1]), z: Float32Array.from(P, p => p[2]), cls: Uint8Array.from(P, p => p[3]), ret: new Uint8Array(P.length).fill(17) }; };
  const q = { id: 1, rings: [ring(R)], A: 1150, box: [-20, -20, 20, 20], h: 125, mapH: true, mh: 40, o: { floors: 45 } }, s = drum(q, make(true)); assert.ok(s && s.round && s.balconies === 'ring' && s.lobes === 12); assert.ok(Math.abs(s.openFloors[1] - 40) < 4); assert.ok(Math.abs(s.mid - 120) < .5 && Math.abs(s.h - 130) < .5); assert.ok(s.loft.every(t => t.r[0].length >= 48));
  assert.equal(drum(q, make(false)).openFloors, undefined, 'nothing seen below: only its core stands there'); const b = recorder(); drawShape({ ...q, shape: s }, b, null, kit()); assert.equal(facing(b), 0); assert.ok(b.n < 12000, `${b.n} corners`);
  const top = b.V.reduce((m, v) => Math.max(m, v[1]), 0); assert.ok(top < 131); assert.equal(roundness([-20, -20, 0, -20, 20, -20, 20, 0, 20, 20, 0, 20, -20, 20, -20, 0, -20, -5, -20, -10, -20, -14, -20, -18]), null, 'a square with many corners is not round');
});
test('stands mapped in pieces: seats rise from the common field, the outer face is a frame without windows', async () => {
  const { seating } = await import('../apps/city/live/shapes/draw.js'), v = Float32Array.from([10, 0, 40, 0, 40, 60, 10, 60]), s = () => ({ v, faces: [{ p: [.5, 0, 0], lo: 5, hi: 20, t: [0, 1, 2, 0, 2, 3], A: 1800 }], edges: Float32Array.from([0, 1, 0, -1, 0, 0, 1, 1, 2, 0, -1, 1, 0, 1, 2, 3, 0, -1, 2, 0, 1, 3, 0, 0, -1, 3, 0, 1]), h: 12, open: 0 });
  assert.equal(seating(s()).size, 0); assert.equal(seating({ ...s(), field: [-40, 30] }).size, 1); assert.equal(seating({ ...s(), field: [90, 30] }).size, 0, 'a roof that falls towards the field is no stand');
  const draw = f => { const b = recorder(); drawShape({ rings: [Array.from(v)], o: {}, shape: { ...s(), field: f } }, b, null, kit({ slope: 77, inner: 77 })); return b; }, b = draw([-40, 30]); assert.equal(facing(b), 0); assert.ok(b.V.some(p => p[8] === 77)); const walls = (b, x) => b.V.filter(p => p[8] === 3 && Math.abs(p[0] - x) < 1).length; assert.equal(walls(b, 40), 0); assert.ok(walls(draw(null), 40) > 0);
});
test('a tower with rounded setbacks is not a taper', async () => {
  const { loft } = await import('../apps/city/live/shapes/loft.js'); let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, P = [], put = (r, a, y, c = 1) => P.push([r * Math.cos(a), y, r * Math.sin(a), c]); const S = [[40, 120], [31, 200], [25, 340]];
  for (let i = 0; i < 500; i++) put(42 + rnd(), rnd() * 6.283, 0, 2); S.forEach(([r, h], k) => { for (let i = 0; i < 5000; i++) put(r * Math.sqrt(rnd()), rnd() * 6.283, h); for (let i = 0; i < 6000; i++) put(r, rnd() * 6.283, (k ? S[k - 1][1] : 0) + rnd() * (h - (k ? S[k - 1][1] : 0))); });
  const sq = [-40, -40, 40, -40, 40, 40, -40, 40], pts = { n: P.length, x: Float32Array.from(P, p => p[0]), y: Float32Array.from(P, p => p[1]), z: Float32Array.from(P, p => p[2]), cls: Uint8Array.from(P, p => p[3]), ret: new Uint8Array(P.length).fill(17) };
  for (const spacing of [1.25, 2.5]) assert.equal(loft({ rings: [sq], A: 6400, box: [-40, -40, 40, 40], h: 340, mapH: true }, [sq], pts, { spacing, known: 340, used: true }), null);
});
test('the height of each wall by its place in the outline, and the measured top of each front, are two lists', () => {
  const d = house(() => 9), s = measure(d.q, d.pts, { spacing: 1.1 }); assert.equal(s.tops.length, 4); for (const t of s.tops) assert.ok(Math.abs(t - 9) < .6, String(t)); assert.ok(s.front.length && s.front.length % 5 === 0); for (let i = 4; i < s.front.length; i += 5) assert.ok(Math.abs(s.front[i] - 9) < .8, String(s.front[i]));
});
