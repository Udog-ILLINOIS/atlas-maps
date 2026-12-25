import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { VectorTile } from '@mapbox/vector-tile'; import { PbfReader } from 'pbf';
import { encodeTile, decodeTile } from '../core/mvt.js'; import { loadJSON } from '../core/load.js';
const ref = b => new VectorTile(new PbfReader(b)), dir = new URL('../data/out/tiles/', import.meta.url);
// reference decoder closes rings by repeating the first point
const refGeom = f => { const g = f.loadGeometry(); if (f.type === 1) return [g.flat().flatMap(p => [p.x, p.y])]; return g.map(r => (f.type === 3 ? r.slice(0, -1) : r).flatMap(p => [p.x, p.y])); };
test('spec 4.3.5 example command streams', () => { // bytes assembled by hand from the MVT 2.1 text
  const cases = [[1, [9, 50, 34], [[25, 17]]], [1, [17, 10, 14, 3, 9], [[5, 7, 3, 2]]], [2, [9, 4, 4, 18, 0, 16, 16, 0], [[2, 2, 2, 10, 10, 10]]], [2, [9, 4, 4, 18, 0, 16, 16, 0, 9, 17, 17, 10, 4, 8], [[2, 2, 2, 10, 10, 10], [1, 1, 3, 5]]],
    [3, [9, 6, 12, 18, 10, 12, 24, 44, 15], [[3, 6, 8, 12, 20, 34]]], [3, [9, 0, 0, 26, 20, 0, 0, 20, 19, 0, 15, 9, 22, 2, 26, 18, 0, 0, 18, 17, 0, 15, 9, 4, 13, 26, 0, 8, 8, 0, 0, 7, 15], [[0, 0, 10, 0, 10, 10, 0, 10], [11, 11, 20, 11, 20, 20, 11, 20], [13, 13, 13, 17, 17, 17, 17, 13]]]];
  for (const [type, stream, geom] of cases) {
    const feat = [0x18, type, 0x22, stream.length, ...stream], layer = [0x0a, 1, 97, 0x12, feat.length, ...feat, 0x28, 0x80, 0x20, 0x78, 2], bytes = Uint8Array.from([0x1a, layer.length, ...layer]);
    assert.deepEqual(decodeTile(bytes).a.features[0].geom.map(a => [...a]), geom);
    const mine = encodeTile({ a: { extent: 4096, features: [{ type, props: {}, geom: geom.map(g => Int32Array.from(g)) }] } }), s = Buffer.from(mine).toString('hex');
    assert.ok(s.includes(Buffer.from([0x22, stream.length, ...stream]).toString('hex')), 'encoder emits the spec stream');
  }
});
test('random features: my encoder -> reference decoder and back', () => {
  let s = 3; const r = n => (s = s * 16807 % 2147483647) % n, L = {};
  for (let l = 0; l < 4; l++) L['l' + l] = { extent: l % 2 ? 4096 : 8192, features: Array.from({ length: 200 }, (_, i) => ({ type: i % 3 + 1, id: i % 5 ? r(2 ** 31) * 2 : undefined, props: { s: 'Ñandú ' + r(50), n: r(1e6), neg: -r(1e6), big: 4294967295 + r(9), f: r(1000) / 7, b: !!r(2), z: 0, e: '' }, geom: [Int32Array.from({ length: i % 3 === 0 ? 2 : 6 + 2 * r(9) }, () => r(9000) - 400)] })) };
  const b = encodeTile(L), T = ref(b), M = decodeTile(b);
  for (const n in L) for (let i = 0; i < 200; i++) {
    const a = L[n].features[i], f = T.layers[n].feature(i), m = M[n].features[i]; assert.equal(T.layers[n].extent, L[n].extent); assert.equal(f.type, a.type); assert.equal(f.id, a.id);
    assert.deepEqual({ ...f.properties }, a.props); assert.deepEqual(refGeom(f), a.geom.map(g => [...g])); assert.deepEqual(m.geom.map(g => [...g]), a.geom.map(g => [...g])); assert.deepEqual({ ...m.props, id: undefined }, { ...a.props, id: undefined }); assert.equal(m.id, a.id);
  }
});
test('unknown fields are skipped, truncated input throws', () => {
  const b = encodeTile({ a: { extent: 4096, features: [{ type: 2, props: { k: 'v' }, geom: [Int32Array.of(0, 0, 5, 5)] }] } });
  assert.deepEqual(decodeTile(Uint8Array.from([0x20, 1, 0x2a, 2, 9, 9, ...b])).a.features[0].props, { k: 'v' }); assert.deepEqual(decodeTile(new Uint8Array(0)), {});
  assert.throws(() => decodeTile(b.subarray(0, b.length - 3)));
});
test('M05 every published tile: reference decoder agrees, rings wound outer+/inner-, no zero-length LineTo', async () => {
  const idx = await loadJSON('tiles/index.json'); let feats = 0;
  for (const k of idx.tiles) {
    const buf = new Uint8Array(readFileSync(new URL(k + '.bin', dir))), T = ref(buf), M = decodeTile(buf); assert.deepEqual(Object.keys(T.layers).sort(), Object.keys(M).sort());
    for (const n in M) {
      const L = T.layers[n]; assert.equal(L.version, 2); assert.equal(L.length, M[n].features.length); assert.equal(L.extent, M[n].extent);
      for (let i = 0; i < L.length; i++) {
        const f = L.feature(i), m = M[n].features[i], g = refGeom(f); feats++;
        assert.equal(g.length, m.geom.length); for (let q = 0; q < g.length; q++) { const A = g[q], B = m.geom[q]; assert.equal(A.length, B.length); for (let v = 0; v < A.length; v++) if (A[v] !== B[v]) assert.fail(`${k} ${n} ${i}`); }
        for (const p in f.properties) assert.equal(f.properties[p], m.props[p]);
        if (f.type === 1) continue;
        g.forEach((r, q) => {
          for (let v = 2; v < r.length; v += 2) assert.ok(r[v] !== r[v - 2] || r[v + 1] !== r[v - 1], `zero LineTo ${k} ${n}`);
          if (f.type !== 3) return assert.ok(r.length >= 4);
          assert.ok(r.length >= 6); let a = 0; for (let v = 0; v < r.length; v += 2) { const w = (v + 2) % r.length; a += r[v] * r[w + 1] - r[w] * r[v + 1]; }
          assert.notEqual(a, 0); if (q === 0) assert.ok(a > 0, `first ring must be exterior ${k} ${n}`);
        });
      }
    }
  }
  assert.ok(feats > 300000);
});
