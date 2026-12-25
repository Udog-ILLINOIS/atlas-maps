import test from 'node:test'; import assert from 'node:assert/strict';
import { lonLatToWorld, worldToLonLat, lonLatToTile, tileBounds, haversine, toLocal, fromLocal, tileToLocal, BBOX } from '../core/geo.js';
let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
test('M01 tile maths for Chicago match the documented example', () => {
  const lon = -87.65, lat = 41.85, w = lonLatToWorld(lon, lat).map(v => v * 256);
  assert.ok(Math.abs(w[0] - 65.6711) < 1e-4 && Math.abs(w[1] - 95.1749) < 1e-4, String(w));
  assert.deepEqual(w.map(v => Math.floor(v * 8)), [525, 761]);
  for (const [z, t] of [[3, [2, 2]], [10, [262, 380]], [14, [4202, 6091]], [19, [134494, 194918]]]) assert.deepEqual(lonLatToTile(lon, lat, z), t);
});
test('M02 world round trip on 10,000 points, finite at the poles', () => {
  for (let i = 0; i < 10000; i++) { const a = [rnd() * 360 - 180, rnd() * 170.1 - 85.05], b = worldToLonLat(...lonLatToWorld(...a)); assert.ok(Math.abs(a[0] - b[0]) <= 1e-9 && Math.abs(a[1] - b[1]) <= 1e-9, `${a} ${b}`); }
  for (const lat of [90, -90]) { const w = lonLatToWorld(0, lat); assert.ok(w.every(Number.isFinite)); assert.ok(worldToLonLat(...w).every(Number.isFinite)); }
});
test('tileBounds contains the point and tiles share edges', () => {
  for (let i = 0; i < 500; i++) { const p = [rnd() * 360 - 180, rnd() * 160 - 80], z = i % 20, [x, y] = lonLatToTile(...p, z), b = tileBounds(z, x, y); assert.ok(p[0] >= b[0] - 1e-9 && p[0] <= b[2] + 1e-9 && p[1] >= b[1] - 1e-9 && p[1] <= b[3] + 1e-9); }
  assert.equal(tileBounds(14, 4540, 6980)[2], tileBounds(14, 4541, 6980)[0]);
});
test('haversine: one degree of latitude, and an independent chord formula', () => {
  assert.ok(Math.abs(haversine([0, 0], [0, 1]) - 111195.08) < 0.01);
  const v = ([l, p]) => { const d = Math.PI / 180; return [Math.cos(p * d) * Math.cos(l * d), Math.cos(p * d) * Math.sin(l * d), Math.sin(p * d)]; };
  for (let i = 0; i < 200; i++) { const a = [rnd() * 360 - 180, rnd() * 180 - 90], b = [rnd() * 360 - 180, rnd() * 180 - 90], A = v(a), B = v(b), c = Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]); assert.ok(Math.abs(haversine(a, b) - 2 * 6371008.8 * Math.asin(Math.min(1, c / 2))) < 1); }
});
test('local frame: inverse exact, distance error < 0.1 % over the study area', () => {
  const r = () => [BBOX[0] + rnd() * .18, BBOX[1] + rnd() * .17]; let worst = 0;
  for (let i = 0; i < 5000; i++) { const a = r(), b = r(), A = toLocal(...a), B = toLocal(...b), d = haversine(a, b); if (d < 50) continue; worst = Math.max(worst, Math.abs(Math.hypot(A[0] - B[0], A[1] - B[1]) / d - 1)); const q = fromLocal(...A); assert.ok(Math.abs(q[0] - a[0]) < 1e-12 && Math.abs(q[1] - a[1]) < 1e-12); }
  assert.ok(worst < 0.001, 'worst ' + worst); assert.deepEqual(toLocal(-80.2, 25.785), [0, 0]);
  const f = tileToLocal(14, 4541, 6980, 8192), b = tileBounds(14, 4541, 6980), p = f(0, 0), q = toLocal(b[0], b[3]); assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6);
});
