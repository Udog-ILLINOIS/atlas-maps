import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync, statSync } from 'node:fs';
import { decodeTile } from '../core/mvt.js'; import { lonLatToTile, lonLatToWorld, worldToLonLat, haversine } from '../core/geo.js';
const dir = new URL('../data/out/tiles/', import.meta.url), idx = JSON.parse(readFileSync(new URL('index.json', dir))), F = JSON.parse(readFileSync(new URL('./fixtures/tiles-search.json', import.meta.url)));
const cache = new Map(), tile = (z, x, y) => { const k = `${z}/${x}/${y}`; if (!cache.has(k)) cache.set(k, idx.tiles.includes(k) ? decodeTile(new Uint8Array(readFileSync(new URL(k + '.bin', dir)))) : null); return cache.get(k); };
const at = (lon, lat, z) => { const [x, y] = lonLatToTile(lon, lat, z), e = z === 14 ? 8192 : 4096, w = lonLatToWorld(lon, lat), n = 2 ** z; return { t: tile(z, x, y), x: (w[0] * n - x) * e, y: (w[1] * n - y) * e, e, mpu: 40030228 * Math.cos(lat * Math.PI / 180) / n / e, tx: x, ty: y }; };
const inRings = (g, x, y) => { let c = false; for (const r of g) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > y !== r[j + 1] > y && x < (r[j] - r[i]) * (y - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
const segDist = (r, x, y, closed) => { let b = Infinity; for (let i = closed ? 0 : 2, n = r.length; i < n; i += 2) { const j = (i - 2 + n) % n, dx = r[i] - r[j], dy = r[i + 1] - r[j + 1], t = Math.max(0, Math.min(1, ((x - r[j]) * dx + (y - r[j + 1]) * dy) / (dx * dx + dy * dy || 1))); b = Math.min(b, Math.hypot(x - r[j] - t * dx, y - r[j + 1] - t * dy)); } return b; };
const isLand = (lon, lat, z) => { const p = at(lon, lat, z); return !!p.t?.earth?.features.some(f => inRings(f.geom, p.x, p.y)); };
const has = (lon, lat, z, layer, kind) => { const p = at(lon, lat, z); return !!p.t?.[layer]?.features.some(f => f.type === 3 && (!kind || f.props.kind === kind) && inRings(f.geom, p.x, p.y)); };

test('size budget and index', () => {
  let sum = 0; for (const k of idx.tiles) { const s = statSync(new URL(k + '.bin', dir)).size; sum += s; assert.ok(s < 1.5e6, k); } assert.equal(sum, idx.bytes); assert.ok(sum <= 25e6, String(sum));
  assert.equal(idx.minzoom, 10); assert.equal(idx.maxzoom, 14);
  for (let z = 10; z <= 14; z++) { const a = lonLatToTile(idx.bbox[0], idx.bbox[3], z), b = lonLatToTile(idx.bbox[2], idx.bbox[1], z); for (let x = a[0]; x <= b[0]; x++) for (let y = a[1]; y <= b[1]; y++) assert.ok(idx.tiles.includes(`${z}/${x}/${y}`), `${z}/${x}/${y}`); }
});
test('earth/water agree with raw Overture water polygons at 4,000 random points', () => {
  for (const [z, max] of [[14, .001], [13, .003], [12, .006], [11, .012], [10, .02]]) { const bad = F.water.filter(([x, y, w]) => isLand(x, y, z) === !!w); assert.ok(bad.length <= max * 4000, `z${z}: ${bad.length} ${bad.slice(0, 3)}`); }
});
test('known geography: islands are land, bay, river, cuts and ocean are water', () => {
  for (const [n, lon, lat] of [['Star Island', -80.1503, 25.7772], ['Palm Island', -80.1624, 25.7799], ['Hibiscus Island', -80.1606, 25.7829], ['Dodge Island', -80.165, 25.773], ['Belle Isle', -80.1475, 25.7910], ['Fisher Island', -80.1420, 25.7610], ['Virginia Key', -80.155, 25.742], ['Brickell Key', -80.1855, 25.7685], ['Lummus Park', -80.1312, 25.7805], ['Downtown', -80.1936, 25.7742]]) for (const z of [14, 12]) assert.ok(isLand(lon, lat, z), n + ' z' + z);
  for (const [n, lon, lat] of [['Biscayne Bay N', -80.170, 25.800], ['Biscayne Bay S', -80.200, 25.735], ['Atlantic', -80.115, 25.780], ['Government Cut', -80.1351, 25.7643], ['Collins Canal', -80.1362, 25.7959], ['Miami River E', -80.1960, 25.7687], ['Miami River mouth', -80.1893, 25.7698], ['Miami River W', -80.2179, 25.7837], ['Indian Creek', -80.1251, 25.8080]]) for (const z of [14]) { assert.ok(!isLand(lon, lat, z), n); assert.ok(has(lon, lat, z, 'water'), n); }
  assert.ok(has(-80.1284, 25.7815, 14, 'landuse', 'beach'), 'sand strip on Miami Beach'); assert.ok(has(-80.29 + .012, 25.7905, 14, 'landuse', 'airport'), 'airport');
});
test('roads: raw segment points lie on a tile road of the same class', () => {
  let bad = []; const K = { unclassified: 'residential' };
  for (const [c, name, lon, lat] of F.roads) { const p = at(lon, lat, 14); let b = Infinity; for (const f of p.t.roads.features) if (f.props.kind === (K[c] || c) && (f.props.name || null) === name) for (const g of f.geom) b = Math.min(b, segDist(g, p.x, p.y)); if (b * p.mpu > .8) bad.push([c, name, lon, lat, b * p.mpu]); }
  assert.equal(bad.length, 0, JSON.stringify(bad.slice(0, 5)));
  const T = tile(14, ...lonLatToTile(-80.19, 25.775, 14)).roads.features; assert.ok(T.some(f => f.props.oneway === 1) && T.some(f => f.props.bridge) && T.some(f => f.props.lanes > 2) && T.every(f => f.props.kind === 'rail' || f.props.w > 0));
});
test('M09 simplification: z10-z13 roads within 1 px of z14, no collapsed polygon', () => {
  const kinds = new Set(['motorway', 'trunk', 'primary']), worst = {};
  for (let z = 10; z <= 13; z++) {
    let w = 0, n = 0; const L = new Map();
    for (const k of idx.tiles.filter(k => k.startsWith('14/'))) {
      const [, x, y] = k.split('/').map(Number), d = 2 ** (14 - z), P = tile(z, Math.floor(x / d), Math.floor(y / d)), ox = x % d, oy = y % d, key = z + '/' + Math.floor(x / d) + '/' + Math.floor(y / d);
      if (!L.has(key)) L.set(key, P.roads?.features.filter(f => kinds.has(f.props.kind) && !f.props.link).flatMap(f => f.geom) || []);
      for (const f of tile(14, x, y).roads?.features || []) if (kinds.has(f.props.kind) && !f.props.link) for (const g of f.geom) for (let i = 0; i < g.length; i += 6) { if (g[i] < 0 || g[i + 1] < 0 || g[i] > 8192 || g[i + 1] > 8192) continue; const X = (ox + g[i] / 8192) / d * 4096, Y = (oy + g[i + 1] / 8192) / d * 4096; let b = Infinity; for (const l of L.get(key)) { b = Math.min(b, segDist(l, X, Y)); if (b < 1) break; } w = Math.max(w, b / 8); n++; }
    }
    worst[z] = w; assert.ok(n > 2000); assert.ok(w <= 1, `z${z} deviates ${w} px`);
  }
  for (const k of idx.tiles) { const T = tile(...k.split('/').map(Number)); for (const n in T) for (const f of T[n].features) if (f.type === 3) for (const r of f.geom) assert.ok(new Set(Array.from({ length: r.length / 2 }, (_, i) => r[2 * i] + ',' + r[2 * i + 1])).size >= 3); }
});
test('buildings: whole, once, in the tile of their centroid, sane heights, unique ids', () => {
  const ids = new Set(); let n = 0, tall = 0, misplaced = 0;
  for (const k of idx.tiles.filter(k => k.startsWith('14/'))) for (const f of tile(...k.split('/').map(Number)).buildings?.features || []) {
    n++; assert.ok(!ids.has(f.props.id), 'duplicate id'); ids.add(f.props.id); assert.ok(f.props.id > 0 && f.props.id <= 0xffffffff && Number.isInteger(f.props.id)); assert.ok(f.props.h >= 2 && f.props.h <= 270, String(f.props.h)); assert.ok(f.props.kind); if (f.props.h > 100) tall++;
    let a = 0, cx = 0, cy = 0; const [X0, Y0] = f.geom[0]; for (const r of f.geom) for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, c = (r[i] - X0) * (r[j + 1] - Y0) - (r[j] - X0) * (r[i + 1] - Y0); a += c; cx += (r[i] + r[j] - 2 * X0) * c; cy += (r[i + 1] + r[j + 1] - 2 * Y0) * c; } cx = cx / 3 / a + X0; cy = cy / 3 / a + Y0;
    if (cx < -3 || cy < -3 || cx > 8195 || cy > 8195) misplaced++;
  }
  assert.equal(misplaced, 0); assert.ok(n > 143000 && tall > 40 && tall < 250, `${n} ${tall}`);
});
test('buildings match raw centroids, areas and heights', () => {
  const miss = []; for (const [id, lon, lat, h, area] of F.buildings) { const p = at(lon, lat, 14); let ok = false; for (const f of p.t.buildings.features) { const r = f.geom[0]; if (Math.abs(r[0] - p.x) > 2500 || Math.abs(r[1] - p.y) > 2500) continue; let a = 0; for (const g of f.geom) for (let i = 0; i < g.length; i += 2) { const j = (i + 2) % g.length; a += g[i] * g[j + 1] - g[j] * g[i + 1]; } a = a / 2 * p.mpu ** 2; if (Math.abs(a / area - 1) < .12 + 6 / Math.sqrt(area) * .3 && Math.abs(f.props.h - h) < .06 && f.geom.some(g => segDist(g, p.x, p.y, true) * p.mpu < Math.sqrt(area) * 2)) { ok = true; break; } } if (!ok) miss.push([id, h, area]); }
  assert.ok(miss.length <= 5, JSON.stringify(miss.slice(0, 8)));
});
test('points and labels present', () => {
  let c = {}; for (const k of idx.tiles.filter(k => k.startsWith('14/'))) { const T = tile(...k.split('/').map(Number)); for (const l of ['trees', 'lamps', 'signals', 'housenumbers', 'pois', 'places']) c[l] = (c[l] || 0) + (T[l]?.features.length || 0); }
  assert.ok(c.trees > 8500 && c.lamps > 2000 && c.signals > 2400 && c.housenumbers > 140000 && c.pois > 40000 && c.places > 60, JSON.stringify(c));
  const P = tile(12, ...lonLatToTile(-80.13, 25.78, 12)).pois.features; assert.ok(P.every(f => f.props.name && f.props.cat && f.props.icon && f.props.rank >= 0 && f.props.rank <= 1000 && f.props.id));
});
test('roads under construction are not drawn; I-395 west, widened but open, is; no trailer parks among the place labels', () => {
  const nearest = (lon, lat) => { const p = at(lon, lat, 14); let b = Infinity; for (const f of p.t.roads.features) if (f.props.kind === 'motorway') for (const r of f.geom) b = Math.min(b, segDist(r, p.x, p.y, false)); return b * p.mpu; };
  assert.ok(nearest(-80.189984, 25.785865) < 2, 'I-395 west');
  for (const [lon, lat] of [[-80.220013, 25.783381], [-80.202897, 25.788954], [-80.206606, 25.789117]]) assert.ok(nearest(lon, lat) > 4, `unbuilt motorway drawn at ${lon},${lat}: ${nearest(lon, lat).toFixed(1)} m`);
  for (const k of idx.tiles) { const [z, x, y] = k.split('/').map(Number); for (const f of tile(z, x, y).places?.features || []) assert.ok(!/mobile home|trailer/i.test(f.props.name), f.props.name); }
});
