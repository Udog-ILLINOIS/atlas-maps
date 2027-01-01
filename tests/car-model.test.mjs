// The player's own car (world/cars): what is in the file, that it fits the wheels and the shader, and that its maker is named.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
registerHooks({ resolve: (s, c, n) => (s === 'three' ? { url: new URL('../vendor/three.module.js', import.meta.url).href, shortCircuit: true } : n(s, c)) });
const { unpackCar, geometryOf, CREDIT } = await import('../apps/city/world/cars/index.js'), { VF } = await import('../apps/city/world/vehicles.js'), { TYPES } = await import('../apps/city/sim/vehicles.js');
const b = readFileSync(new URL('../apps/city/world/cars/concept.bin', import.meta.url)), c = unpackCar(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const box = (o, f = () => true) => { const q = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (let i = 0; i < o.p.length / 3; i++) if (f(o.C[i * 4 + 3])) for (let k = 0; k < 3; k++) { q[k] = Math.min(q[k], o.p[i * 3 + k]); q[k + 3] = Math.max(q[k + 3], o.p[i * 3 + k]); } return q; };
test('as large as the simulation takes it to be, on its wheels, nose first', () => {
  const t = TYPES.concept, q = box(c.body); assert.ok(Math.abs(q[5] - q[2] - t.length) < .05 && Math.abs(q[5] + q[2]) < .01, q.join()); assert.ok(Math.abs(q[4] - t.height) < .05 && q[1] > .05); for (const [x, y] of c.wheels) assert.ok(Math.abs(y - c.wr) < .01 && Math.abs(x) + c.tw / 2 < t.width / 2 + .1);
  assert.ok(box(c.body, f => f === VF.HEAD)[5] < -1.5, 'headlights in front'); assert.ok(box(c.body, f => f === VF.TAIL)[2] > 1, 'brake lights behind'); assert.ok(box(c.body, f => f === VF.INDL)[3] < 0 && box(c.body, f => f === VF.INDR)[0] > 0, 'indicators on their sides'); });
test('every index points at a vertex, normals point outwards on top', () => { for (const o of [c.body, c.wheel]) { const n = o.p.length / 3; assert.ok(o.I.length % 3 === 0 && o.I.every(i => i < n)); assert.equal(geometryOf(o).index.count, o.I.length); } let up = 0, all = 0; for (let i = 0; i < c.body.p.length / 3; i++) if (c.body.p[i * 3 + 1] > 1.1 && c.body.C[i * 4 + 3] === VF.GLASS) { all++; if (c.body.N[i * 4 + 1] > 0) up++; } assert.ok(all > 20 && up / all > .7, up + '/' + all); });
test('the maker and the licence are named', () => { assert.match(CREDIT[0], /Eric Chadwick.*CC BY 4\.0/); assert.match(CREDIT[1], /^https:/); assert.match(readFileSync(new URL('../apps/city/main.js', import.meta.url), 'utf8'), /\[\.\.\.L, CAR\]/); });
