import test from 'node:test'; import assert from 'node:assert/strict';
import { encode, decode } from '../core/polyline.js'; import { rng } from './helpers/tinygraph.mjs';
test('M03 polyline encoding equals the documented examples', () => {
  assert.equal(encode([[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]), '_p~iF~ps|U_ulLnnqC_mqNvxq`@');
  assert.equal(encode([[-179.9832104, 0]]), '`~oia@?');
  assert.deepEqual(decode('_p~iF~ps|U_ulLnnqC_mqNvxq`@'), [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]);
});
test('M04 decode(encode(x)) within half a unit, no drift, precision 5 and 6', () => {
  const r = rng(4); for (const p of [5, 6]) for (let i = 0; i < 1000; i++) { const l = Array.from({ length: 2 + r() * 200 | 0 }, () => [r() * 180 - 90, r() * 360 - 180]), d = decode(encode(l, p), p); assert.equal(d.length, l.length); l.forEach((q, k) => { for (const c of [0, 1]) assert.ok(Math.abs(q[c] - d[k][c]) <= .5 * 10 ** -p + 1e-9); }); }
  assert.equal(encode([]), ''); assert.deepEqual(decode(''), []); assert.throws(() => decode('_p~iF~ps|'));
});
