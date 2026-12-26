// Background work cut into small steps gives the same answers as in one piece.
import test from 'node:test'; import assert from 'node:assert/strict';
import { tester, parseLive, parseLiveG } from '../apps/city/live/tiles.js';
import { inPoly } from '../apps/city/world/worlddata.js';
import { decodeTile, decodeTileG } from '../core/mvt.js';
import { sign } from '../apps/city/live/cache.js';
import { tile } from './live-tiles.mjs';
let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const steps = g => { let n = 0, r; while (!(r = g.next()).done) n++; return [r.value, n]; };

test('tester() answers as inPoly() does: shores, holes, corners, level edges', () => {
  for (const n of [5, 30, 400, 3000]) {
    const ring = (R, m) => { const o = []; for (let i = 0; i < m; i++) { const a = i / m * 2 * Math.PI, r = R * (.7 + .3 * rnd()); o.push(Math.round(r * Math.cos(a)), Math.round(r * Math.sin(a))); } return o; }, rings = [ring(1000, n), ring(300, Math.max(4, n >> 2)).reverse()], f = tester(rings); let inside = 0;
    for (let i = 0; i < 4000; i++) { const x = i & 1 ? Math.round(rnd() * 2400 - 1200) : rnd() * 2400 - 1200, y = i & 2 ? Math.round(rnd() * 2400 - 1200) : rnd() * 2400 - 1200, a = inPoly(rings, x, y); assert.equal(f(x, y), a, `${n} corners at ${x} ${y}`); inside += a; }
    for (const r of rings) for (let i = 0; i < Math.min(r.length, 400); i += 2) assert.equal(f(r[i], r[i + 1]), inPoly(rings, r[i], r[i + 1])); assert.ok(inside > 500);
  }
});
test('a map tile read in steps is the same tile, and its names come in steps as well', async () => {
  const X = 4203, Y = 6087, buf = new Uint8Array(await tile(14, X, Y)); const [d, k] = steps(decodeTileG(buf)); assert.equal(sign(d), sign(decodeTile(buf))); assert.ok(k > 5);
  const whole = parseLive(buf, X, Y), [late, n] = steps(parseLiveG(buf, X, Y, 14, null, true)); assert.ok(n > 10, n + ' steps'); assert.ok(late.identify, 'names wait until somebody asks'); assert.ok(steps(late.identify())[1] > 5); assert.equal(late.identify, null);
  assert.ok(whole.buildings.length > 100); assert.equal(sign(late.buildings.map(b => [b.id, b.h, b.use])), sign(whole.buildings.map(b => [b.id, b.h, b.use]))); assert.equal(late.rich, whole.rich); assert.equal(sign(late.rest), sign(whole.rest));
});
