// Reading house fronts off street photos: what is there is found where it is, what is not there is not invented.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFront, settle } from '../apps/city/live/photos/read-front.js';
import { auditFronts, auditBuilding } from '../apps/city/world/audit-fronts.js'; import { S } from '../apps/city/world/geo.js'; import { tile } from './live-tiles.mjs'; import { liveWorldData } from '../apps/city/live/tiles.js'; import { toLocal } from '../core/geo.js'; import { cellAt } from '../apps/city/world/worlddata.js';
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

test('readings on every home of a real tile leave nothing cut, covered or without a door', async () => {
  const [lon, lat] = [-87.652, 41.942], w = await liveWorldData({ origin: [-87.65, 41.94], tpl: '{z}/{x}/{y}', get: u => tile(...u.split('/').map(Number)) }), [e, n] = toLocal(lon, lat), c = cellAt(e, -n), T = await w.tile(c[0] >> 3, c[1] >> 3), all = new Map(), fronts = {}; for (const t of [T.tile, ...(T.around || [])]) for (const q of t?.buildings || []) if (Math.hypot(q.cx - e, q.cz + n) < 350) all.set(q.id, q);
  for (const q of all.values()) { const r = q.rings[0], L = []; for (let i = 0; i < r.length; i += 2) { const a = [r[i], r[i + 1]], b = [r[(i + 2) % r.length], r[(i + 3) % r.length]], len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len > 4 && len < 13) { const W = []; for (let y = 1.3; y + 1.6 < q.h; y += 3.1) for (let m = .8; m + 1 < len; m += 2.2 + q.id % 3 * .4) W.push([m, m + 1, y, y + 1.5]); if (W.length) for (const [p, s] of [[a, b], [b, a]]) L.push({ a: p, b: s, len, wall: [130, 90, 70], mat: null, windows: W, door: null, trust: .8 }); } } if (L.length) fronts[q.id] = { c: [130, 90, 70], m: [], read: L }; }
  T.known = { ...T.known, fronts }; const A = auditFronts([...all.values()], T), count = { ...A.count }; for (const k of ['cut', 'overlap']) assert.equal(count[k] || 0, 0, k + JSON.stringify(A.bad.filter(b => b.kind === k).slice(0, 3))); assert.equal(count['no door'] || 0, 0);
});
/** the left edges of the windows drawn on the line from a to b: [metres along, height] */
const drawn = (d, a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l, P = []; for (let i = 0; i < d.n; i++) if (d.b[i * 4] === S.SASH) { const x = d.p[i * 3] - a[0], z = d.p[i * 3 + 2] - a[1]; if (Math.abs(x * uz - z * ux) < .2) P.push([x * ux + z * uz, d.p[i * 3 + 1]]); } return P; };
test('a house with a reading gets those windows and no invented ones on that wall', () => {
  const R = { a: [0, 0], b: [9, 0], len: 9, wall: [120, 70, 60], mat: 'brick', windows: [[1, 2.2, 1.6, 3.2], [5.5, 7.5, 1.6, 3.2], [1, 2.2, 4.7, 6.2]], door: [3.4, 4.4, .9, 3.1, [90, 20, 20]], trust: .9 }, q = { id: 4711, rings: [[0, 0, 9, 0, 9, 14, 0, 14]], cx: 4.5, cz: 7, A: 126, h: 7, mh: 0, box: [0, 0, 9, 14], kind: 'residential', use: { type: 'house', name: '', source: 'data', why: 'place', shops: [], att: 0 } }, T = { solved: { near: () => [{ pts: [-80, -9, 89, -9], w: 10, kind: 'residential', lev: 0 }] }, known: { fronts: { 4711: { c: R.wall, m: [], read: [R] } } } };
  const D = drawn(auditBuilding(q, T).d, R.a, R.b); assert.ok(D.length, 'windows are drawn'); for (const [m0, , y0] of R.windows) assert.ok(D.some(([m, y]) => Math.abs(m - m0) < .15 && Math.abs(y - y0) < .15), 'window at ' + m0 + '/' + y0); for (const [m, y] of D) assert.ok([...R.windows, R.door].some(w => m > w[0] - .3 && m < w[1] + .3 && y > w[2] - .9 && y < w[3] + .6), 'nothing invented: ' + m.toFixed(2) + ' ' + y.toFixed(2));
});
