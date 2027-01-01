// Reading house fronts off street photos: what is there is found where it is, what is not there is not invented.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFront, settle } from '../apps/city/live/photos/read-front.js';
import { readWalls, doorway, clear } from '../apps/city/world/read-walls.js';
const P = 16, MX = 2.5, MY = 3, LEN = 8, H0 = 8, W = (LEN + 2 * MX) * P, H = (H0 + MY) * P;
const WINDOWS = [1, 3.5, 6].flatMap(x => [1.4, 4.9].map(y => [x, x + 1, y, y + 1.7]));
/** One view of a brick front, sky above it; n: number of the view (its light and grain differ) */
function view(n, windows, trees = []) {
  const v = new Float32Array(W * H * 3); let s = n * 7919 + 1; const r = () => (s = s * 48271 % 2147483647) / 2147483647 - .5, k = .9 + n * .07;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = (i + .5) / P - MX, y = (H - j - .5) / P; let c = y > H0 ? [150, 185, 225] : x < 0 || x > LEN ? [150, 146, 140] : Math.floor(y / .22) % 2 ? [140, 78, 62] : [130, 72, 58];
    for (const [a, b, y0, y1] of windows) if (x > a - .1 && x < b + .1 && y > y0 - .15 && y < y1 + .2) { c = [205, 198, 185]; if (x > a && x < b && y > y0 && y < y1) c = x - a < .09 || b - x < .09 || y - y0 < .09 || y1 - y < .09 || Math.abs(y - (y0 + y1) / 2) < .05 ? [235, 233, 228] : [38, 44, 52]; }
    for (const [tx, tw] of trees) if (Math.abs(x - tx) < tw && y < 6.5) c = [60 + 50 * r(), 85 + 50 * r(), 45 + 40 * r()];
    const g = r() * 9; for (let q = 0; q < 3; q++) v[(j * W + i) * 3 + q] = Math.max(1, c[q] * k + g);
  } return v;
}
const read = V => readFront(V, W, H, { ppm: P, mx: MX, len: LEN, h: H0, means: V.map(() => [120, 120, 118]) });
const right = (L, T) => L.filter(w => T.some(t => Math.abs(w[0] - t[0]) < .35 && Math.abs(w[1] - t[1]) < .35 && Math.abs(w[2] - t[2]) < .4 && Math.abs(w[3] - t[3]) < .4)).length;
test('a brick front with two rows of three windows is read where they are', () => {
  const r = read([0, 1, 2].map(n => view(n, WINDOWS))); assert.ok(right(r.windows, WINDOWS) >= 5, JSON.stringify(r)); assert.equal(right(r.windows, WINDOWS), r.windows.length); assert.ok(r.wall[0] > r.wall[2] + 25, 'red brick stays red ' + r.wall);
  const s = settle(r, LEN, H0); assert.ok(s, 'sure enough to be drawn: ' + r.trust); const m = WINDOWS.map(([a, b, c, d]) => [LEN - b, LEN - a, c, d]); assert.equal(right(s.windows, m), s.windows.length, 'metres run from the other end of the wall');
});
test('trees before some of the views neither hide the windows nor make new ones', () => { const r = read([view(0, WINDOWS), view(1, WINDOWS, [[1.5, .7]]), view(2, WINDOWS, [[4, .6]]), view(3, WINDOWS)]); assert.ok(right(r.windows, WINDOWS) >= 4, JSON.stringify(r.windows)); assert.equal(right(r.windows, WINDOWS), r.windows.length); });
test('a wall without windows, a single view, or views of different things give nothing to draw', () => { assert.equal(settle(read([0, 1, 2].map(n => view(n, []))), LEN, H0), null); assert.equal(readFront([view(0, WINDOWS)], W, H, { ppm: P, mx: MX, len: LEN, h: H0, means: [[1, 1, 1]] }), null); assert.equal(settle({ why: 'views differ' }, LEN, H0), null); });
test('a reading is laid on the wall it belongs to, and a door finds its place between the windows', () => {
  const E = [{ ax: 0, az: 0, cx: 8, cz: 0, l: 8 }, { ax: 8, az: 0, cx: 8, cz: 9, l: 9 }], R = { a: [0, .2], b: [8, .2], len: 8, wall: [1, 2, 3], windows: [[1, 2, 1, 3], [5, 6, 1, 3]], trust: .8 }, rd = readWalls(E, [R]); assert.equal(E[0].read, rd); assert.equal(E[1].read, undefined); assert.equal(clear(rd, 2.1, 4.9, 0, 9), true); const m = doorway(rd, 8, 1.5, 1, .5, 2.6); assert.ok(m > 2.6 && m < 2.9, 'next to the window: ' + m); assert.equal(readWalls([{ ax: 0, az: 5, cx: 8, cz: 5, l: 8 }], [R]), null);
});
