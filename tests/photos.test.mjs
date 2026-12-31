// Street photos to building fronts: a made-up street with a known answer is photographed by made-up panoramas, then read back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rotation, project, view, cost, hidden, depth, blend, sky, stretch, wallColour, alike, framed, sharpen, mips, CAMERA, parts, WALL, trust } from '../apps/city/live/photos/core.js';
const ident = [Math.PI / 2, 0, 0]; // level camera looking north: x right = east, y down, z ahead = north
const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m || ''} ${a} is not ${b}`);
const mul = (R, x, y, z) => [R[0] * x + R[1] * y + R[2] * z, R[3] * x + R[4] * y + R[5] * z, R[6] * x + R[7] * y + R[8] * z];

test('a level camera turned north has east on its right and the sky above', () => {
  const R = rotation(ident); mul(R, 0, 1, 0).forEach((v, i) => near(v, [0, 0, 1][i], 1e-9)); mul(R, 1, 0, 0).forEach((v, i) => near(v, [1, 0, 0][i], 1e-9)); mul(R, 0, 0, 1).forEach((v, i) => near(v, [0, -1, 0][i], 1e-9));
  const o = [0, 0], im = { pano: true, w: 2048, full: 1024 }; project(im, 0, 0, 1, o); near(o[0], 1024, 1e-6); near(o[1], 512, 1e-6); project(im, 1, 0, 0, o); near(o[0], 1536, 1e-6); project(im, 0, -1, 1, o); near(o[1], 256, 1e-6);
});
// the wall: 8 m wide, 6 m high, standing at north = `at`, blue bricks with one red door from 2 to 3 m and a white window; a dark tree trunk 6 m in front of it when `tree`
const paint = (x, z) => x > 2 && x < 3 && z < 2.2 ? [200, 30, 30] : x > 5 && x < 6.5 && z > 3 && z < 4.6 ? [240, 240, 240] : (Math.floor(x * 2) + Math.floor(z * 2)) % 2 ? [60, 80, 170] : [80, 100, 190];
function photo(e, at, tree) {
  const w = 1024, full = 512, top = 80, h = 300, data = new Uint8ClampedArray(w * h * 4), T = rotation(ident); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const a = ((i + .5) / w - .5) * 2 * Math.PI, b = ((j + top + .5) - full / 2) / w * 2 * Math.PI, c = [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)], d = [0, 1, 2].map(k => T[k] * c[0] + T[3 + k] * c[1] + T[6 + k] * c[2]); // back into the world
    let q = [128, 128, 128]; if (d[1] > 1e-6) { const s = at / d[1], x = e + d[0] * s, z = CAMERA + d[2] * s; if (x > 0 && x < 8 && z > 0 && z < 6) q = paint(x, z); if (tree) { const u = (at - 6) / d[1]; if (Math.abs(e + d[0] * u - 4) < .35) q = [20, 18, 16]; } } const k = (j * w + i) * 4; data[k] = q[0]; data[k + 1] = q[1]; data[k + 2] = q[2]; data[k + 3] = 255; }
  return { e, n: 0, R: rotation(ident), pano: true, w, h, full, top, data, mean: null };
}
const wall = { l: [0, 12], r: [8, 12], h: 6 };
test('a wall is read back flat, the right way round, door and window in their places', () => {
  const v = view(photo(4, 12), wall, 80, 60), at = (x, z) => [...v.slice(((59 - Math.floor(z * 10)) * 80 + Math.floor(x * 10)) * 3).slice(0, 3)]; const door = at(2.5, 1), win = at(5.8, 3.8); assert.ok(door[0] > 150 && door[1] < 70, String(door)); assert.ok(win.every(c => c > 200), String(win)); assert.ok(at(7.5, 1)[2] > 140);
});
test('the depth of a wall is found when the map has it in the wrong place', () => { for (const real of [12, 13.6, 10.8]) { const I = [0, 4, 8].map(e => photo(e, real)), [o] = depth(I, wall, 8); near(o, real - 12, .45, 'depth'); } });
test('a camera whose place is a little off is moved onto the others', () => {
  const I = [4, 0, 8, -2].map(e => photo(e, 12)); I[2].e += .6; const [, agree, D] = depth(I, wall, 8), [, before] = depth([I[0], I[2]], wall, 8); near(D[2][0] - D[0][0], .6, .3, 'the error along the wall'); near(D[1][0] - D[0][0], 0, .2); assert.ok(agree > before);
});
test('a tree in front of the wall drops out', () => {
  const I = [4, 0, 8, -3, 11].map(e => photo(e, 12, true)), one = view(I[0], wall, 128, 128), b = blend(I, wall, 128, 128, 0), dark = (a, s) => { let n = 0; for (let i = 0; i < a.length; i += s) if (a[i] + a[i + 1] + a[i + 2] < 110) n++; return n / (a.length / s); }; assert.ok(dark(one, 3) > .06, 'the trunk hides nothing'); assert.ok(dark(b.px, 4) < .012, `still ${dark(b.px, 4)} of it dark`); assert.ok(b.colour[2] > b.colour[0] * 1.4, 'the wall is blue: ' + b.colour);
});
test('views from behind, from far off or along the wall are not used; a house in between hides it', () => { assert.ok(cost(wall, 4, 0) < 20); assert.equal(cost(wall, 4, 30), Infinity); assert.equal(cost(wall, 4, -40), Infinity); assert.equal(cost(wall, 40, 6), Infinity); assert.equal(hidden(wall, 4, 0, Float32Array.of(0, 12, 8, 12)), false); assert.equal(hidden(wall, 4, 0, Float32Array.of(0, 6, 8, 6)), true); });
test('the sky over a gable is cleared, a white wall below is kept', () => { const W = 32, px = new Uint8ClampedArray(W * W * 4); for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { const roof = Math.abs(i - 16) > j - 2, k = (j * W + i) * 4, c = roof ? [120, 160, 220] : j < 12 ? [90, 60, 50] : [240, 240, 238]; px.set([...c, 255], k); } sky(px, W, W); assert.equal(px[3], 0); assert.equal(px[(6 * W + 16) * 4 + 3], 255); assert.equal(px[(24 * W + 16) * 4 + 3], 255); });
test('smaller copies halve and stay opaque', () => { const L = mips(new Uint8ClampedArray(64 * 64 * 4).fill(200), 64, 64, 4); assert.deepEqual(L.map(a => a.length), [16384, 4096, 1024, 256]); assert.ok(L.every(a => a[0] === 200 && a[3] >= 199)); });
test('a long wall is split, seen from the street left end first', () => { const W = Float64Array.of(7, 30, 1, 0, 0, 0, 26, 0, 1, 1), P = parts(W, 0); assert.equal(W.length, WALL); assert.equal(P.length, 3); near(P[0].w, 10, 1e-9); assert.ok(P.every(p => p.h === 23 && p.sure && p.id === 7 && p.y === 1)); assert.equal(new Set(P.map(p => p.k)).size, 3); for (const p of P) { const ix = -(p.lz) + p.rz, iy = p.rx - p.lx; assert.ok(ix * p.nx + iy * -p.nz < 0, 'left and right are swapped'); } });
test('photos that disagree give the colour of a wall at most, trees not even that', () => {
  const r = { agree: .3, off: 15, patched: .1, green: .03, sharp: 5, seen: 1, views: 6 }; assert.equal(trust(r), 2); assert.equal(trust({ ...r, agree: .05, off: 40 }), 1); assert.equal(trust({ ...r, off: 41 }), 1); assert.equal(trust({ ...r, agree: .05, off: 12 }), 2, 'little contrast to compare, but the same light and colours'); assert.equal(trust({ ...r, agree: .05, off: 30, green: .38 }), 2, 'the right front behind a street tree'); assert.equal(trust({ ...r, green: .5 }), 0); assert.equal(trust({ ...r, seen: .4 }), 0); assert.equal(trust({ ...r, views: 1, agree: 0, off: 0, patched: 0 }), 1, 'one view may be a van'); assert.equal(trust({ ...r, views: 1, agree: 0, off: 0, patched: 0 }, true), 2, 'unless the wall beside it is known'); assert.equal(trust({ ...r, agree: .04, sharp: 16 }), 0, 'twigs'); assert.equal(trust({ ...r, views: 1, agree: 0, off: 0, patched: 0, sharp: 3, green: .35 }), 0, 'one view, a third of it leaves'); assert.equal(trust({ ...r, agree: .03, off: 9, sharp: 1 }), 2, 'a plain side wall'); assert.equal(trust({ ...r, agree: .03, off: 9, sharp: 1, green: .4 }), 0);
});
test('a band of sky above a wall of known height is cut and the wall drawn up to its top; a wall without one stays', () => {
  const W = 32, make = k => { const px = new Uint8ClampedArray(W * W * 4); for (let i = 0; i < W * W; i++) px.set([...((i / W | 0) < k ? [120, 160, 220] : [140, 60, 50]), 255], i * 4); return px; };
  const a = make(6); assert.equal(stretch(a, W, W), 6); assert.deepEqual([...a.slice(0, 3)], [140, 60, 50]); const b = make(0), c = b.slice(); assert.equal(stretch(b, W, W), 0); assert.deepEqual(b, c);
});
test('the wall colour is the brick, not an average with panes, stone and shade; a grey wall stays grey', () => {
  const make = f => { const px = new Uint8ClampedArray(4000), L = []; for (let i = 0; i < 1000; i++) { px.set([...f(i), 255], i * 4); L.push(i * 4); } return wallColour(px, L); };
  const c = make(i => i % 10 < 4 ? [140 + i % 7, 62, 48] : i % 10 < 7 ? [120, 140, 170] : i % 10 < 9 ? [200, 195, 185] : [30, 34, 30]); assert.ok(c[0] > 135 && c[1] < 70, c.join()); const g = make(i => i % 5 < 3 ? [150, 149, 145] : [70, 80, 95]); assert.ok(Math.abs(g[0] - g[2]) < 12, g.join());
});
test('a photo that shows another house than the others is told apart, and never used, not even beside a known piece', () => {
  const W = 48, make = f => { const v = new Float32Array(W * W * 3); for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) v.set(f(i, j), (j * W + i) * 3); return v; }, house = d => (i, j) => (i + d) % 16 < 7 && j % 20 > 8 ? [40, 50, 70] : [150, 70, 60], other = (i, j) => j > 24 ? [30, 30, 34] : (i >> 3) % 2 ? [210, 208, 200] : [90, 96, 90];
  const [a, b, c] = alike([make(house(0)), make(house(1)), make(other)], W, W); assert.ok(a > .6 && b > .6 && c < .3, [a, b, c].join()); const r = { agree: .05, off: 20, patched: 0, green: .05, sharp: 6, seen: 1, views: 3 }; assert.equal(trust({ ...r, like: c }, true), 0); assert.equal(trust({ ...r, like: a }), 2); assert.equal(trust({ ...r, like: a, sharp: 15 }, true), 0);
});
test('an ordinary photo is used only for a wall it has in its frame, and a fisheye one bends the right way', () => {
  const R = [1, 0, 0, 0, 0, -1, 0, 1, 0] /* looks north */, im = { e: 0, n: 0, R, cam: [.8, 0, 0], w: 1, full: .75, up: 1.7 }, wall = (e, n, h) => ({ l: [e - 5, n], r: [e + 5, n], h });
  assert.equal(framed(im, wall(0, 12, 5)), 1); assert.equal(framed(im, wall(0, -12, 5)), 0); assert.ok(framed(im, wall(0, 12, 23)) < .6); assert.ok(framed(im, wall(14, 12, 5)) < .3);
  const a = [0, 0], b = [0, 0]; project({ ...im, w: 1000, full: 750 }, 1, 0, 2, a); project({ ...im, w: 1000, full: 750, fish: 1 }, 1, 0, 2, b); assert.ok(a[0] > b[0] && b[0] > 500); assert.ok(Math.abs(b[0] - 500 - 800 * Math.atan(.5)) < .01);
});
test('ordinary photos must agree and look at the house, not past it', () => { const r = { flat: true, agree: .08, off: 20, patched: 0, green: .05, sharp: 5, seen: 1, views: 4, like: .8, air: .05 }; assert.equal(trust(r), 2); assert.equal(trust({ ...r, air: .3 }), 0); assert.equal(trust({ ...r, sharp: 1.5 }), 0); assert.equal(trust({ ...r, agree: .02 }), 0); assert.equal(trust({ ...r, flat: false, air: .5 }, true), 0); });
test('sky where the upper floors should be is not this wall, unless the photos agree', () => { const r = { agree: .04, off: 25, patched: 0, green: .02, sharp: 8, seen: 1, views: 6, like: .7, air: .14, over: .6 }; assert.equal(trust(r), 0); assert.equal(trust({ ...r, over: .1 }), 2); assert.equal(trust({ ...r, agree: .2 }), 2); });
test('a wide sure picture gives a house its colour, not the slivers round the corner', async () => { const src = (await import('node:fs')).readFileSync(new URL('../apps/city/world/facades.js', import.meta.url), 'utf8').match(/export const most = (.*);\n/)[1], most = new Function('return ' + src)(); assert.deepEqual(most([[130, 79, 69, 119], [120, 107, 109, 9], [111, 100, 97, 12], [129, 122, 105, 11]]), [130, 79, 69]); assert.deepEqual(most([[200, 30, 30, 5], [90, 90, 90, 6], [92, 90, 88, 6]]), [90, 90, 90]); });
test('a plain wall across a yard is known by its likeness from every spot; the same from near needs more', () => { const r = { far: true, agree: .07, off: 27, patched: 0, green: .01, sharp: 1.6, seen: 1, views: 4, like: .92, air: .06, over: .11 }; assert.equal(trust(r), 2); assert.notEqual(trust({ ...r, far: false }), 2); assert.notEqual(trust({ ...r, like: .6 }), 2); assert.notEqual(trust({ ...r, over: .35 }), 2); });
test('the sharp copy adds only what the big photo shows of the same wall', () => {
  const S = 16, N = 32, B = new Float32Array(N * N * 3), px = new Uint8ClampedArray(S * S * 4); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) B.fill(i % 2 ? 160 : 80, (j * N + i) * 3, (j * N + i) * 3 + 3); for (let i = 0; i < S * S; i++) px.set([120, 120, 120, i < S ? 0 : 255], i * 4);
  const o = sharpen(px, B, S), at = (i, j) => o[(j * N + i) * 4]; assert.ok(at(11, 20) > 150 && at(10, 20) < 90, 'fine stripes come back'); assert.equal(o[3], 0, 'cleared sky stays clear');
  const other = px.map((v, i) => i % 4 === 3 ? v : 230), q = sharpen(other, B, S); assert.equal(q[(20 * N + 11) * 4], 230, 'where the small picture shows something else it is left alone');
});
