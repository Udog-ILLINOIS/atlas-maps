// Cemeteries: every stone where the aerial photo shows it, many shapes, none on a path. Oracle: photos and places made here, so what is in them is known.
import test from 'node:test'; import assert from 'node:assert/strict';
import { stones, FORM, REC } from '../apps/city/live/air/stones.js';
import { plotOf, drawStone } from '../apps/city/live/ground/graves.js';
import { drawField } from '../apps/city/live/ground/fields.js';
import { What, WHAT, whatOf } from '../apps/city/world/what.js';
import { Geo } from '../apps/city/world/geo.js'; import { hash1 } from '../apps/city/world/worlddata.js';

const N = 800, m = .074, noise = (x, y) => (hash1(x * 7919 + y * 104729) - .5) * 9, SUN = [-.87, -.5];
/** 59 m of lawn with known stones [x, y, angle, width, depth, height] and their shadows to the north-west */
function photo(S, twigs = null) {
  const px = new Uint8Array(N * N * 4), put = (x, y, c) => { const k = (y * N + x) * 4; for (let i = 0; i < 3; i++) px[k + i] = Math.max(0, Math.min(255, c[i] + noise(x, y))); px[k + 3] = 255; }; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) put(x, y, [78, 98, 76]);
  if (twigs) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (Math.hypot(x * m - twigs[0], y * m - twigs[1]) < twigs[2]) { const v = hash1((x >> 1) * 31 + (y >> 1) * 7177); put(x, y, v < .33 ? [50, 56, 60] : v < .7 ? [96, 102, 92] : [142, 140, 130]); }
  const poly = (x, y, a, l, w, c) => { for (let j = Math.floor((y - 4) / m); j < (y + 4) / m; j++) for (let i = Math.floor((x - 4) / m); i < (x + 4) / m; i++) { if (i < 0 || j < 0 || i >= N || j >= N) continue; const u = (i + .5) * m - x, v = (j + .5) * m - y, p = u * Math.cos(a) + v * Math.sin(a), q = v * Math.cos(a) - u * Math.sin(a); if (Math.abs(p) < l / 2 && Math.abs(q) < w / 2) put(i, j, c); } };
  for (const [x, y, a, l, w, h] of S) if (h > .15) for (let t = 0; t < h / .87; t += .05) poly(x + SUN[0] * t, y + SUN[1] * t, a, l, Math.min(w, .4), [34, 44, 58]); for (const [x, y, a, l, w] of S) poly(x, y, a, l, w, [208, 206, 198]); return px;
}
const S = []; for (let r = 0; r < 6; r++) for (let i = 0; i < 12; i++) S.push([8 + r * 5 + i * .22, 7 + i * 1.5, Math.PI / 2 + .14, .62, .36, 0]); const big = [[43, 10, 0, 1.3, .5, 1.1], [46, 18, 0, 1.3, .5, 1.1], [42, 27, 0, .9, .9, 3.4], [47, 35, .1, .62, .34, .9], [44, 44, 0, 1.8, .6, 1.2], [12, 40, 0, .6, .34, .8], [20, 42, 0, .6, .34, .8]]; S.push(...big);
const seen = stones(photo(S), N, m, () => true, { lat: 42 });

test('the stones of a photo are found where they stand, with their width and height', () => {
  const near = (x, y, r = .35) => seen.list.find(s => Math.hypot(s.x * m - x, s.y * m - y) < r), hit = S.filter(s => near(s[0], s[1])).length; console.log('stones', S.length, 'found', hit, 'in all', seen.list.length); assert.ok(hit >= S.length * .93, `${hit} of ${S.length}`); assert.ok(seen.list.length <= S.length * 1.05, 'nothing made up: ' + seen.list.length);
  for (const [x, y, , l, , h] of big) { const s = near(x, y, .5); assert.ok(s, `${x},${y}`); assert.ok(Math.abs(s.L - l) < .35, `width ${s.L} for ${l}`); assert.ok(s.H > h * .65 && s.H < h * 1.5, `height ${s.H} for ${h}`); assert.ok(s.form !== FORM.FLUSH); } for (const s of S.slice(0, 72)) { const q = near(s[0], s[1]); if (q) assert.ok(q.H < .3, 'flat stone ' + q.H); }
  const tall = near(42, 27, .6); assert.ok([FORM.OBELISK, FORM.COLUMN, FORM.PEDESTAL, FORM.STATUE, FORM.CROSS].includes(tall.form)); const turned = seen.list.filter(s => s.form === FORM.FLUSH).map(s => Math.abs(Math.sin(s.a - Math.PI / 2 - .14))).sort((a, b) => a - b); assert.ok(turned[turned.length >> 1] < .12, 'rows turn as in the photo');
});
test('bare branches are no stones, and that ground counts as not seen', () => {
  const r = stones(photo(big.slice(0, 3), [20, 30, 9]), N, m, () => true, { lat: 42 }), false1 = r.list.filter(s => Math.hypot(s.x * m - 20, s.y * m - 30) < 9).length; assert.ok(false1 <= 3, 'stones among twigs: ' + false1); assert.ok(r.unseen.filter(u => Math.hypot(u[0] * m - 20, u[1] * m - 30) < 9).length >= 8);
});
/** 120 m of burial ground with a bending path */
const box = [0, 0, 120, 120], path = [[0, 60, 40, 52], [40, 52, 80, 66], [80, 66, 120, 60]], ring = [4, 4, 116, 4, 116, 116, 4, 116], field = { kind: 'graves', id: 77, rings: [ring] };
const what = new What(box); what.a.fill(WHAT.OPEN); what.poly([ring], WHAT.GREEN | WHAT.INNER | WHAT.GRAVES); for (const p of path) what.band(p, 1.3, WHAT.PATH); what.poly([[20, 80, 32, 80, 32, 92, 20, 92]], WHAT.HOUSE); const is = (x, z) => what.at(x, z), off = (x, z) => { let b = 1e9; for (const [ax, az, bx, bz] of path) { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); b = Math.min(b, Math.hypot(ax + dx * t - x, az + dz * t - z)); } return b; };
test('without a photo: many shapes, in rows along the path, none on it or in a building', () => {
  const P = plotOf(field, { box, is, lanes: path }); assert.ok(P.length > 250 && P.length < 2500, 'stones ' + P.length); const F = new Map(); for (const s of P) F.set(s.form, (F.get(s.form) || 0) + 1); console.log('made up', P.length, 'forms', F.size); assert.ok(F.size >= 7, 'forms ' + F.size); assert.ok(Math.max(...F.values()) < P.length * .6, 'no form is most of them');
  for (const s of P) { assert.ok(is(s.x, s.z) & WHAT.GRAVES); assert.ok(off(s.x, s.z) > 1.3 + Math.min(s.L, s.W) * .3, 'on the path'); } const by = P.filter(s => off(s.x, s.z) < 9).map(s => Math.abs(Math.sin(s.a - Math.atan2(path[s.x < 40 ? 0 : s.x < 80 ? 1 : 2][3] - path[s.x < 40 ? 0 : s.x < 80 ? 1 : 2][1], 40)))); assert.ok(by.filter(v => v < .2 || v > .97).length > by.length * .8, 'rows follow the path');
  const gaps = new Set(P.map(s => (s.x % 5).toFixed(1) + (s.z % 5).toFixed(1))); assert.ok(gaps.size > P.length * .4, 'no grid'); assert.deepEqual(plotOf(field, { box, is, lanes: path }), P, 'the same each time');
});
test('with a photo the stones stand as seen, minus what would stand on a path; only unseen ground is filled', () => {
  const R = []; for (let i = 0; i < 180; i++) R.push(10 + i % 60 * 1.6, 24 + (i / 60 | 0) * 3, 0, .6, .3, i % 3 ? .06 : .9, i % 3 ? FORM.FLUSH : FORM.TABLET, 190, 190, 186); R.push(60, 59, 0, 1, .5, 1, FORM.BLOCK, 190, 190, 190); assert.equal(R.length % REC, 0); const a = plotOf(field, { box, is, lanes: path, seen: R }); assert.equal(a.length, 180); assert.ok(a.every(s => s.z < 31));
  assert.equal(plotOf(field, { box, is, lanes: path, seen: [] }).length, 0, 'an empty lawn in a sharp photo stays empty'); for (let z = 90; z < 114; z += 4) for (let x = 50; x < 110; x += 4) R.push(x, z, 0, 4, 4, 0, FORM.UNSEEN, 0, 0, 0); const b = plotOf(field, { box, is, lanes: path, seen: R }), more = b.filter(s => s.z > 31); assert.ok(more.length > 4, 'carried on: ' + more.length); assert.ok(more.every(s => s.z > 85 && s.x > 45));
});
test('each form has a profile of its own, closed and light, and stands as tall as asked', () => {
  const D = { FLUSH: [.6, .35, .06], BEVEL: [.7, .4, .4], LEDGER: [.9, 1.9, .22], TABLET: [.65, .28, .95], BLOCK: [1.5, .5, 1.1], OBELISK: [1.2, 1.2, 4.2], COLUMN: [1, 1, 2.8], CROSS: [.7, .6, 1.7], STATUE: [1.2, 1.2, 2.9], CHEST: [1, 2, .95], TOMB: [3.2, 4, 3.6], KERB: [4, .25, .18], PEDESTAL: [1, 1, 2.1] }, looks = new Set();
  for (const k in D) for (let i = 0; i < 25; i++) { const d = new Geo(100), [L, W, H] = D[k]; drawStone(d, { x: 5, z: 7, a: 1, L, W, H, form: FORM[k], c: [150, 150, 150] }, q => hash1(i * 77 + q * 7877)); const t = d.t[0].length / 3; assert.ok(t <= 300, `${k} ${t}`); let top = 0; for (let v = 0; v < d.n; v++) { const y = d.p[v * 3 + 1]; assert.ok(isFinite(y) && y > -.35 && Math.hypot(d.p[v * 3] - 5, d.p[v * 3 + 2] - 7) < Math.hypot(L, W) * .62 + H * .13 + .15, `${k} stays on its plot`); top = Math.max(top, y); } assert.ok(Math.abs(top - H) < H * .2 + .08, `${k} ${top} for ${H}`); looks.add(k + t + '/' + d.n); }
  console.log('profiles', looks.size); assert.ok(looks.size >= 20, 'profiles ' + looks.size);
});
test('a field of graves is drawn with shapes that differ', () => {
  const d = new Geo(1000), g = new Geo(10); drawField({ ...field, plan: { ground: [], face: [], solid: [] } }, { g, d, box, at: () => 8, is, lanes: () => path }); const H = new Set(); for (let i = 0; i < d.n; i++) H.add(d.p[i * 3 + 1].toFixed(2)); assert.ok(d.n > 5000 && H.size > 120, `${d.n} corners, ${H.size} heights`);
});
test('the block knows burial ground from other lawns and from its paths', () => { const sq = (a, b) => [[a, a, b, a, b, b, a, b]], w = whatOf({ box: [0, 0, 50, 50], land: [sq(0, 50)], water: [], lus: [[{ kind: 'cemetery' }, sq(5, 45)], [{ kind: 'grass' }, sq(10, 30)]], roads: [], paths: [{ kind: 'path', pts: [5, 20, 45, 20] }], walks: [], around: [], hit: () => true }); assert.ok(w.at(12, 12) & WHAT.GRAVES); assert.ok(!(w.at(20, 20) & WHAT.GRAVES)); assert.ok(!(w.at(2, 2) & WHAT.GRAVES)); });
