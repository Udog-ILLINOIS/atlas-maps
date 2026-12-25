// The saved world (data/world) and city (data/regions/chicago) that travel with the hosted page: complete, readable, in the right place, small enough.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync, statSync, existsSync } from 'node:fs';
import { decodeTile } from '../core/mvt.js'; import { lonLatToWorld } from '../core/geo.js';
const root = new URL('../data/', import.meta.url).pathname, W = root + 'world/', C = root + 'regions/chicago/', J = f => JSON.parse(readFileSync(f, 'utf8'));
const skip = !existsSync(W + 'tiles/index.json') || !existsSync(C + 'tiles/index.json');
const tile = (d, k) => decodeTile(readFileSync(`${d}tiles/${k}.bin`)), at = (lon, lat, z) => { const [x, y] = lonLatToWorld(lon, lat), n = 2 ** z, X = Math.floor(x * n), Y = Math.floor(y * n); return { k: `${z}/${X}/${Y}`, px: (x * n - X) * 4096, py: (y * n - Y) * 4096 }; };
const pip = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < (r[j] - r[i]) * (y - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
const inside = (T, layer, p, f = () => true) => { let c = false; for (const q of T[layer]?.features || []) if (f(q.props)) for (const r of q.geom) if (pip(r, p.px, p.py)) c = !c; return c; };
const names = (T, l) => (T[l]?.features || []).map(f => f.props.name_en || f.props.name);

test('world: every tile z0-7 is either stored or listed as open sea, nothing is missing', { skip }, () => {
  const I = J(W + 'tiles/index.json'), a = new Set([...I.tiles, ...I.sea]); assert.equal(I.schema, 'omt'); assert.equal(a.size, I.tiles.length + I.sea.length);
  const empty = []; for (let z = 0; z <= 7; z++) for (let x = 0; x < 2 ** z; x++) for (let y = 0; y < 2 ** z; y++) if (!a.has(`${z}/${x}/${y}`)) empty.push(`${z}/${x}/${y}`);
  assert.deepEqual(empty, []);
});
test('packs hold every tile once and stay under 1.5 MB, 120 files in all', { skip }, () => {
  let n = 0; for (const d of [W, C]) { const I = J(d + 'tiles/index.json'), P = J(d + 'tiles/packs.json'), all = Object.values(P).flat(); assert.equal(all.length, I.tiles.length); assert.deepEqual(new Set(all), new Set(I.tiles)); n += Object.keys(P).length;
    for (const [k, l] of Object.entries(P)) { const s = l.reduce((a, t) => a + Math.ceil(statSync(`${d}tiles/${t}.bin`).size / 3) * 4 + t.length + 18, 0); assert.ok(s <= 1.5e6 || l.length === 1, `${k} ${s}`); } } assert.ok(n + 4 <= 120, `${n} packs`);
});
test('world: known points are land or water at every zoom that can show them', { skip }, () => {
  const I = J(W + 'tiles/index.json'), sea = new Set(I.sea), wet = (lon, lat, z) => { const p = at(lon, lat, z); return sea.has(p.k) || inside(tile(W, p.k), 'water', p); };
  for (const [n, lon, lat, w, from = 0] of [['mid Atlantic', -40, 30, 1], ['mid Pacific', -150, 10, 1], ['Lake Michigan', -87, 43, 1, 3], ['Lake Superior', -88, 47.6, 1, 3], ['Lake Victoria', 33, -1, 1, 3], ['Caspian Sea', 51, 41, 1, 2], ['Kansas', -98, 38.5, 0], ['Sahara', 8, 24, 0], ['Siberia', 100, 62, 0], ['Madrid', -3.7, 40.4, 0, 2], ['Nagano', 138.1, 36.4, 0, 4], ['Antarctica', 90, -78, 0], ['just west of the date line', 179.9, -30, 1], ['just east of it', -179.9, -30, 1], ['Chukotka', 179.5, 68, 0, 3], ['Chukotka east of 180', -179.5, 67.8, 0, 3]])
    for (let z = from; z <= 7; z++) assert.equal(wet(lon, lat, z), !!w, `${n} z${z}`);
});
test('world: labels a reader expects, capitals marked, disputed lines flagged', { skip }, () => {
  const c = []; for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) if (existsSync(`${W}tiles/2/${x}/${y}.bin`)) c.push(...names(tile(W, `2/${x}/${y}`), 'place')); for (const n of ['United States', 'Brazil', 'India', 'China', 'Australia', 'Russia']) assert.ok(c.includes(n), n);
  for (const [lon, lat, n, cls, cap] of [[-87.65, 41.85, 'Chicago', 'city'], [139.75, 35.69, 'Tokyo', 'city', 2], [2.35, 48.86, 'Paris', 'city', 2], [-68.15, -16.5, 'La Paz', 'city']]) { const f = tile(W, at(lon, lat, 7).k).place.features.find(f => (f.props.name_en || f.props.name) === n && f.props.class === cls); assert.ok(f, n); if (cap) assert.equal(f.props.capital, cap); }
  assert.ok(tile(W, at(76, 34.5, 5).k).boundary.features.some(f => f.props.disputed === 1), 'Kashmir line');
});
test('Chicago: streets, junctions and one-ways that a router needs', { skip }, () => {
  const T = tile(C, at(-87.6555, 41.9475, 14).k), R = T.transportation.features; assert.ok(R.every(f => ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'track', 'path', 'rail', 'transit', 'ferry', 'pier'].includes(f.props.class)));
  const N = new Set(names(T, 'transportation_name')); for (const n of ['North Clark Street', 'West Addison Street', 'North Sheffield Avenue', 'West Waveland Avenue']) assert.ok(N.has(n), n);
  assert.ok(R.some(f => f.props.oneway === 1)); assert.ok(R.some(f => f.props.class === 'transit' && f.props.brunnel === 'bridge'), 'elevated line');
  // Clark St & Addison St: a vertex shared by several lines within 12 m of the junction
  const p = at(-87.65626, 41.94713, 14), m = new Map(); for (const f of R) if (f.props.class !== 'path') for (const g of f.geom) for (let i = 0; i < g.length; i += 2) { if (Math.hypot(g[i] - p.px, g[i + 1] - p.py) < 60) { const k = g[i] + ',' + g[i + 1]; m.set(k, (m.get(k) || 0) + 1); } } assert.ok(Math.max(0, ...m.values()) >= 3, 'junction vertex');
});
test('Chicago: lake, buildings with believable heights, places list', { skip }, () => {
  const p = at(-87.58, 41.9, 14); assert.ok(inside(tile(C, p.k), 'water', p)); const L = tile(C, at(-87.6359, 41.8789, 14).k).building.features; assert.ok(Math.max(...L.map(f => f.props.render_height)) > 400, 'Willis Tower');
  const P = J(C + 'places.json'); assert.ok(P.length > 10000); for (const n of ['Wrigley Field', 'North Clark Street', 'The Loop']) assert.ok(P.some(r => r[0] === n), n); for (const r of P) assert.ok(typeof r[0] === 'string' && r[2] > -88 && r[2] < -87 && r[3] > 41 && r[3] < 43 && r[4] >= 0 && r[4] <= 12);
});
test('world list: size and content', { skip }, () => {
  const P = J(W + 'places.json'); assert.ok(statSync(W + 'places.json').size <= 2.1e6); assert.ok(P.length > 35000); for (const n of ['Springfield', 'Ōsaka', 'Nairobi', 'France', 'Texas']) assert.ok(P.some(r => r[0] === n), n);
});
