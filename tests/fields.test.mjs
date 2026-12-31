// Fields, tracks, mapped trees, docks: what live/ground/places.js reads and live/ground/fields.js draws. All made-up places, no network.
import test from 'node:test'; import assert from 'node:assert/strict';
const { placesOf, surfaceOf, grow } = await import('../apps/city/live/ground/places.js'), { planOf, drawField, frameOf, homeOf } = await import('../apps/city/live/ground/fields.js'), { Geo, M } = await import('../apps/city/world/geo.js');
const turn = (r, a, x = 0, z = 0) => r.flatMap(([u, v]) => [x + u * Math.cos(a) - v * Math.sin(a), z + u * Math.sin(a) + v * Math.cos(a)]), rect = (L, W, a = 0, x = 0, z = 0) => turn([[-L / 2, -W / 2], [L / 2, -W / 2], [L / 2, W / 2], [-L / 2, W / 2]], a, x, z), field = (ring, sport, o = {}) => ({ kind: 'pitch', id: 7, sport, surface: 'grass', rings: [ring], ...o });
const T = (type, cls, tags, geom, id = 'a') => ({ type, props: { class: cls, id, source_tags: JSON.stringify(tags) }, geom });

test('a soccer pitch gets its lines and two goals, on the outline whichever way it lies', () => {
  for (const a of [0, .6, 2.4]) { const p = planOf(field(rect(105, 68, a, 400, -90), 'soccer')), c = Math.cos(a), s = Math.sin(a); let u = 0, v = 0, wide = 0; for (const [m, , , , r] of p.ground) { assert.equal(m, M.WHITE); for (let i = 0; i < r.length; i += 2) { const x = r[i] - 400, z = r[i + 1] + 90; u = Math.max(u, Math.abs(x * c + z * s)); v = Math.max(v, Math.abs(-x * s + z * c)); wide++; } }
    assert.ok(u > 51.5 && u < 52.8 && v > 33.2 && v < 34.2, `${u} ${v}`); assert.ok(wide < 600, 'light'); assert.equal(p.solid.filter(q => q[6] > 2.4).length, 6, 'four posts, two bars'); }
});
test('each sport by its own rules', () => {
  const n = (s, L, W, o) => planOf(field(rect(L, W), s, o)); assert.ok(n('american_football', 112, 50).ground.length > 40, 'yard lines'); assert.ok(n('american_football', 112, 50).solid.some(q => q[6] > 9), 'uprights');
  assert.equal(n('tennis', 36, 68, { surface: 'court' }).solid.filter(q => q[6] === 1.07).length, 8, 'four courts side by side, two net posts each'); assert.equal(n('tennis', 24, 11, { surface: 'court' }).solid.filter(q => q[6] === 1.07).length, 2);
  assert.equal(n('basketball', 28, 15, { surface: 'asphalt' }).solid.filter(q => q[6] === 3.07).length, 2, 'two rings'); assert.equal(n('basketball', 14, 14, { surface: 'asphalt', hoops: 1 }).solid.filter(q => q[6] === 3.07).length, 1);
  assert.ok(n('soccer;american_football', 112, 60).ground.some(q => q[0] === M.YELLOW), 'the second sport in another colour'); assert.equal(n('soccer', 105, 68, { cut: true }).ground.length, 0, 'an outline cut off at the tile edge gets no lines');
});
test('home plate lies in the square corner opposite the round side', () => {
  const fan = [[0, 0]]; for (let i = 0; i <= 8; i++) { const a = i / 8 * Math.PI / 2; fan.push([Math.cos(a) * 90, Math.sin(a) * 90]); }
  for (const a of [0, 1, 3, 5]) { const h = homeOf(turn(fan, a, 30, 50)); assert.ok(Math.hypot(h.x - 30, h.z - 50) < 1, `home ${h.x} ${h.z}`); assert.ok(Math.cos(h.a - a - Math.PI / 4) > .99); assert.ok(h.R > 85); }
  const p = planOf(field(turn(fan, 0), 'baseball')); assert.ok(p.ground.some(q => q[0] === M.SAND) && p.ground.some(q => q[0] === M.FAIR), 'dirt with grass inside'); assert.equal(p.solid.filter(q => q[6] === .08).length, 3, 'three bases');
});
test('the map tile: fields with sport, a pitch inside its track, trees, docks; roofs and garages left out', () => {
  const ring = r => Int32Array.from(r.map(Math.round)), oval = (a, b, w = 1) => ring(Array.from({ length: 24 }, (_, i) => [1000 + Math.cos(w * i / 12 * Math.PI) * a, 1000 + Math.sin(w * i / 12 * Math.PI) * b]).flat()), L = { land_use: { extent: 4096, features: [T(3, 'track', { leisure: 'track', lanes: '6' }, [oval(100, 60), oval(88, 48, -1)]), T(3, 'pitch', { sport: 'soccer', surface: 'artificial_turf' }, [ring(rect(110, 70, 0, 1000, 1000))], 'b'), T(3, 'pitch', { sport: 'tennis', level: '6' }, [ring(rect(30, 16, 0, 1400, 1400))], 'c')] }, land: { extent: 4096, features: [T(1, 'tree', { height: '12' }, [Int32Array.of(500, 600)]), T(2, 'tree_row', {}, [Int32Array.of(1900, 100, 2000, 100)])] }, infrastructure: { extent: 4096, features: [T(2, 'pier', {}, [Int32Array.of(300, 300, 300, 400)]), T(3, 'parking', { parking: 'multi-storey' }, [ring(rect(60, 60, 0, 700, 700))]), T(3, 'parking', { parking: 'surface' }, [ring(rect(60, 60, 0, 900, 700))])] } };
  const o = placesOf(L, 0, 0, .45), k = o.areas.map(a => a.kind); assert.deepEqual([...k].sort(), ['field', 'parking', 'pier', 'track']); assert.ok(k.indexOf('track') < k.indexOf('field') && o.areas[k.indexOf('track')].mat[1] < o.areas[k.indexOf('field')].mat[1], 'the pitch lies above the track');
  assert.equal(o.fields.length, 2); assert.deepEqual(o.trees[0].slice(0, 3), [1000, 1200, 12]); assert.ok(o.trees.length > 8, 'a row of trees'); const far = placesOf(L, 1, 1, .45); assert.equal(far.areas.length + far.fields.length + far.trees.length, 0, 'nothing twice');
  const t = planOf(o.fields.find(f => f.kind === 'track')); assert.ok(t.ground.every(q => q[0] === M.WHITE));
});
test('blocks share a field without gaps or doubles, and stay light', () => {
  const f = field(rect(105, 68, .3), 'soccer'); let a = 0, whole = 0; const size = g => { let s = 0; for (const t of g.t) for (let i = 0; i < t.length; i += 3) { const [p, q, r] = [t[i], t[i + 1], t[i + 2]].map(k => [g.p[3 * k], g.p[3 * k + 2]]); const d = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); assert.ok(d <= 1e-6, 'faces up'); s -= d / 2; } return s; };
  const lay = box => { const g = new Geo(), d = new Geo(); drawField(f, { g, d, box, at: () => 5 }); return [size(g), d.t[0].length / 3]; }; for (const b of [[-90, -90, 0, 0], [0, -90, 90, 0], [-90, 0, 0, 90], [0, 0, 90, 90]]) a += lay(b)[0]; const [w, n] = lay([-90, -90, 90, 90]); whole = w; assert.ok(Math.abs(a - whole) < .05, `${a} ${whole}`); assert.ok(n < 300);
});
test('surfaces and outlines', () => { assert.equal(surfaceOf('tennis', '', 600), 'court'); assert.equal(surfaceOf('soccer', 'artificial_turf', 6000), 'turf'); assert.equal(surfaceOf('beachvolleyball', '', 200), 'sand'); assert.equal(surfaceOf('skateboard', 'paved', 900), 'concrete'); const g = frameOf(grow(rect(40, 20), 2)); assert.ok(Math.abs(g.L - 44) < 1e-6 && Math.abs(g.W - 24) < 1e-6); });
test('a park keeps its lawn and gives up its harbour; an island stays, a dry park is untouched', async () => {
  const { dry } = await import('../apps/city/live/tiles.js'), { inPoly } = await import('../apps/city/world/worlddata.js'), sq = (x0, y0, x1, y1) => [x0, y0, x1, y0, x1, y1, x0, y1], park = [sq(500, 500, 2500, 2500)], island = sq(1200, 1200, 1400, 1400), rev = r => { const o = []; for (let i = r.length - 2; i >= 0; i -= 2) o.push(r[i], r[i + 1]); return o; };
  const harbour = [sq(1000, 1000, 3500, 1800), rev(island)], out = dry(park, [harbour], 4096), on = (x, y) => out.some(p => inPoly(p, x, y)); assert.ok(on(600, 600) && on(2000, 2200) && on(1300, 1300)); assert.ok(!on(1100, 1100) && !on(2300, 1500) && !on(3000, 1500) && !on(3000, 3000));
  const far = [sq(3000, 3000, 3500, 3500)]; assert.equal(dry(park, [far], 4096)[0], park);
});
test('a broad hill keeps its top, a narrow embankment is still taken out', async () => {
  const { Terrain } = await import('../apps/city/live/ground/terrain.js'), t = new Terrain(), make = f => { t.reset(); t.on = true; t.datum = 100; const h = new Float32Array(65536); for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) h[j * 256 + i] = 110 + f(i - 128, j - 128); t.raw.set('13/0/0', { h }); };
  make((x, y) => 12 * Math.exp(-(x * x + y * y) / 18)); const cut = t.point(128, 128) - 110, kept = t.peak(128, 128) - 110; assert.ok(kept > cut + .8 && kept <= 12.01, `${cut} ${kept}`); make(x => Math.abs(x) < 1 ? 8 : 0); assert.ok(Math.abs(t.peak(128, 128) - 110) < .01);
});
test('a track mapped with few corners becomes round, its chute stays square; two sports on one turf differ in colour', async () => {
  const { arcs } = await import('../apps/city/live/ground/places.js'), oval = []; for (const [cx, a0] of [[50, -Math.PI / 2], [-50, Math.PI / 2]]) for (let i = 0; i <= 5; i++) oval.push(cx + 36 * Math.cos(a0 + i / 5 * Math.PI), 36 * Math.sin(a0 + i / 5 * Math.PI)); const r = arcs(oval); assert.ok(r.length > 2 * oval.length);
  for (let i = 0; i < r.length; i += 2) { const d = Math.abs(r[i]) > 50 ? Math.hypot(Math.abs(r[i]) - 50, r[i + 1]) : Math.abs(r[i + 1]); assert.ok(Math.abs(d - 36) < .25, `${d}`); } assert.deepEqual(arcs(rect(40, 20)), rect(40, 20));
  const ring = r => Int32Array.from(r.map(Math.round)), L = { land_use: { extent: 4096, features: [T(3, 'pitch', { sport: 'soccer' }, [ring(rect(240, 140, 0, 1000, 1000))], 'x'), T(3, 'pitch', { sport: 'american_football' }, [ring(rect(240, 107, 0, 1000, 1000))], 'y')] } }, f = placesOf(L, 0, 0, .45).fields; assert.equal(f.find(q => q.sport === 'soccer').second, true); assert.ok(!f.find(q => q.sport === 'american_football').second);
});
test('field paint tells the shader which way is out, half its width long', () => {
  const g = new Geo(), f = field(rect(105, 68, .4), 'soccer'); drawField(f, { g, d: null, box: [-90, -90, 90, 90], at: () => 5 }); const V = Object.values(g).find(a => Array.isArray(a) && a.length === 2 * g.n) || g.u; let n = 0; for (let i = 0; i < g.n; i++) { const l = Math.hypot(V[2 * i], V[2 * i + 1]); if (l > .04 && l < .2) n++; } assert.ok(n > g.n * .9, `${n} of ${g.n}`);
});
test('mapped grass is summer green where things grow; paths, bare earth and dry country keep the colour of the photo', async () => {
  const { summer, groundTint, calibrate, leaf } = await import('../apps/city/live/ground/colour.js'), rel = c => c[0] / c[1];
  const brown = summer(.16, .16, .095), fresh = summer(.10, .17, .06); assert.ok(rel(brown) < .9 && rel(fresh) < .75, `${brown} ${fresh}`); assert.ok(rel(brown) > rel(fresh) + .08, 'a dry patch still shows'); assert.ok(leaf(...brown) > .9);
  for (const c of [[.30, .22, .13], [.25, .25, .245], [.16, .16, .095]]) assert.deepEqual(summer(...c, 0), c); assert.deepEqual(summer(.30, .22, .13), [.30, .22, .13]); assert.deepEqual(summer(.25, .25, .245), [.25, .25, .245]);
  const W = 48, N = W * W, rgb = new Float32Array(3 * N), lawn = new Uint8Array(N); for (let i = 0; i < N; i++) { rgb.set([.16, .16, .095], 3 * i); lawn[i] = i % W < 24 ? 1 : 0; } const o = groundTint({ W, H: W, rgb, mask: new Uint8Array(N), lawn, m: 8, n: 32 }, 1, undefined, 1), at = i => [...o.slice(4 * (16 * 32 + i), 4 * (16 * 32 + i) + 3)]; assert.ok(at(8)[0] < at(8)[1] - 4, 'lawn ' + at(8)); assert.ok(Math.abs(at(24)[0] - at(24)[1]) < 3, 'not mapped as grass ' + at(24));
  const land = (g, k) => { const a = new Float32Array(3 * N); for (let i = 0; i < N; i++) a.set(i % 10 < g ? [.08, .14, .04] : [.2, .17, .12], 3 * i); return calibrate(a, new Uint8Array(N), k); }; assert.equal(land(6).lush, 1); assert.equal(land(1).lush, 0);
});
test('a mound gets its top back, a long bank does not', async () => {
  const { Terrain, io } = await import('../apps/city/live/ground/terrain.js'), { setOrigin } = await import('../core/geo.js'), old = io.tile; try { setOrigin(-87.65, 41.95); const tops = {}; for (const shape of ['mound', 'bank']) { let mid = null; io.tile = async (z, x, y) => { const d = new Uint8ClampedArray(262144); for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) { const s = 2 ** (13 - z), X = (x * 256 + i + .5) * s, Y = (y * 256 + j + .5) * s; const r = mid ? shape === 'mound' ? Math.hypot(X - mid[0], Y - mid[1]) : Math.abs(X - mid[0]) : 99, h = 200 + 9 * Math.exp(-r * r / 14), v = h + 32768; d.set([v >> 8, v & 255, (v % 1) * 256, 255], 4 * (j * 256 + i)); } return d; }; const p = new Terrain(); mid = p.px(100, 100); const t = await p.init([-87.65, 41.95], null); await t.load([0, 0, 200, 200]); tops[shape] = [t.at(100, 100), t.peak(Math.floor(mid[0]), Math.floor(mid[1])) - t.datum, t.crest(Math.floor(mid[0]), Math.floor(mid[1])) - t.datum]; } assert.ok(tops.mound[2] > tops.mound[1] + .3, JSON.stringify(tops)); assert.equal(tops.bank[2], tops.bank[1]); assert.ok(tops.mound[2] <= 9.01); } finally { io.tile = old; }
});
test('a school ground is fenced along the pavement, not before the building or across a path; a turf field gets mesh beside parked cars', () => {
  const box = [-200, -200, 200, 200], draw = (f, at) => { const g = new Geo(), d = new Geo(); drawField(f, { g, d, box, at }); const o = []; for (let i = 0; i < d.n * 3; i += 3) o.push([d.p[i], d.p[i + 1], d.p[i + 2]]); return o; };
  const L = placesOf({ land_use: { extent: 4096, features: [T(3, 'school', { amenity: 'school' }, [Int32Array.from([500, 500, 800, 500, 800, 800, 500, 800])])] } }, 0, 0, .45), y = L.lines.find(l => l.kind === 'yard'); assert.ok(y && y.inner, 'an outline with a known inside');
  const f = { kind: 'yard', line: true, h: 1.8, inner: 1, id: 1, pts: [-50, -50, 50, -50, 50, 50, -50, 50, -50, -50] }, in_ = (x, z) => Math.abs(x) < 49 && Math.abs(z) < 49, path = draw(f, (x, z) => Math.abs(x) < 3 && z < -45 ? 7 : in_(x, z) ? 8 : 3), front = draw(f, (x, z) => in_(x, z) && z < -40 ? 1 : 3);
  assert.ok(path.some(p => p[2] < -49 && p[0] > 10) && !path.some(p => p[2] < -49 && Math.abs(p[0]) < 1), 'a gate where the path comes in'); assert.ok(!front.some(p => p[2] < -49.5 && Math.abs(p[0]) < 30) && front.some(p => p[2] > 49), 'none before the house');
  const m = draw({ ...f, kind: 'mesh', h: 2.4 }, (x, z) => z < -50 ? 5 : 8); assert.ok(m.length && m.every(p => p[2] < -45), 'mesh only beside the cars');
});
test('a hoop seen in the photo stands on its post with the ring over the court', () => {
  const g = new Geo(), d = new Geo(); drawField({ kind: 'hoop', id: 7, at: [10, 20, 0, 1] }, { g, d, box: [0, 0, 50, 50], at: () => 5 }); let far = 0, top = 0; for (let i = 0; i < d.n * 3; i += 3) { far = Math.max(far, d.p[i + 2]); top = Math.max(top, d.p[i + 1]); } assert.ok(far > 21.4 && far < 22 && Math.abs(top - 3.95) < .01, `${far} ${top}`);
});
test('a mapped playground always has something to climb: specks in the photo do not take it away, a frame seen there moves it', () => {
  const f = field(rect(30, 24), '', { kind: 'playground', box: [-15, -12, 15, 12] }), box = [-20, -20, 20, 20], high = seen => { const g = new Geo(), d = new Geo(); drawField(f, { g, d, box, at: () => 0, seen }); let y = 0; for (const G of [g, d]) for (let i = 0; i < G.n; i++) y = Math.max(y, G.p[i * 3 + 1]); return y; };
  const thing = (x, z, l) => [x, z, 0, l, l * .8, 100, 100, 100, 0, l * l * .8]; assert.ok(high(null) > 1.4, 'by rule'); assert.ok(high(thing(3, 2, 1)) > 1.4, 'a speck'); assert.ok(high(thing(40, 40, 5)) > 1.4, 'something outside'); assert.ok(high(thing(4, 3, 5)) > 1.4, 'a frame');
});
test('a playground gets towers with slides, more on a bigger one, all of it inside its outline', () => {
  const n = (L, W) => planOf(field(rect(L, W), '', { kind: 'playground' })), a = n(15, 14), b = n(45, 30); assert.ok(a.face.some(q => q[9]), 'a slide'); assert.ok(b.solid.length > a.solid.length * 1.6, 'more to play on'); assert.ok(a.solid.length + a.face.length < 260, 'light');
  for (const q of a.solid) assert.ok(Math.abs(q[0]) < 8 && Math.abs(q[1]) < 7.5, q.join()); assert.equal(n(7, 7).solid.length, 0);
});
