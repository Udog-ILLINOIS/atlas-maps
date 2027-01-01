// The lines painted on a street: read from a picture (live/paint/read.js), sorted out (plan.js), drawn where they are (mesher.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { paint } from '../apps/city/live/paint/read.js';
import { plan, Y2, YD, W1 } from '../apps/city/live/paint/plan.js';
import { painted, net, forget } from '../apps/city/live/paint/index.js';
import { WorldData, setLook, MIAMI, cellAt, buildCellPhys } from '../apps/city/world/worlddata.js';
import { buildCellMesh } from '../apps/city/world/mesher.js';
import { M } from '../apps/city/world/geo.js';
import * as geo from '../core/geo.js';

/** A street from above, 100 m by 22 m, 10 cm a pixel: rough asphalt, cars along both kerbs, and what f says is painted */
function street(f, seed = 1) {
  const n = 1000, w = 220, d = new Uint8Array(n * w * 3); let r = seed; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647, blot = Array.from({ length: 400 }, () => rnd() * 10 - 5);
  for (let y = 0; y < w; y++) for (let x = 0; x < n; x++) { const o = (y + .5) / 10 - 11, s = x / 10; let c = Math.abs(o) > 7 ? [150, 150, 140] : [112, 112, 106]; const e = (rnd() - .5) * 12 + blot[(y / 22 | 0) * 40 + (x / 25 | 0)]; if (Math.abs(Math.abs(o) - 6) < .9 && s % 7 < 4.6) c = [40 + 150 * (((s / 7 | 0) * 7919 % 3) / 2), 60, 70]; const q = f(s, o); if (q === 'y') c = [196, 168, 96]; if (q === 'w') c = [205, 205, 200]; const k = (y * n + x) * 3; for (let i = 0; i < 3; i++) d[k + i] = Math.max(0, Math.min(255, c[i] + e)); }
  return [{ d, k: 1 }, { d, k: 1 }];
}
const read = f => { const a = paint(street(f), 1000, 220, 7); return plan([{ len: 100, lines: a.lines, centre: a.centre }])[0]; }, share = (l, t) => l.filter(q => q.t === t).reduce((a, q) => a + q.b - q.a, 0);

test('a dashed centre line is read as dashed, with its beat and its place; never as a double line', () => {
  const l = read((s, o) => Math.abs(o - .3) < .09 && (s + 2) % 7.6 < 2.4 ? 'y' : ''); assert.ok(share(l, YD) > 90, JSON.stringify(l)); assert.equal(share(l, Y2), 0); const q = l.find(q => q.t === YD); assert.ok(Math.abs(q.period - 7.6) < .25, 'beat ' + q.period); assert.ok(Math.abs(q.p[1] - .3) < .35, 'place ' + q.p[1]); assert.ok(Math.abs(((q.phase - 5.6) % 7.6 + 11.4) % 7.6 - 3.8) < .9, 'phase ' + q.phase); });
test('dashed first, double before the junction: each where it is', () => {
  const l = read((s, o) => s < 55 ? Math.abs(o) < .09 && s % 7.6 < 2.4 ? 'y' : '' : Math.abs(Math.abs(o) - .14) < .07 ? 'y' : ''), a = l.find(q => q.t === Y2); assert.ok(a, JSON.stringify(l)); assert.ok(Math.abs(a.a - 55) < 9 && a.b > 95, a.a + '-' + a.b); assert.ok(share(l, YD) > 40); });
test('white parking lines are found at both sides, and a bare street stays bare', () => {
  const l = read((s, o) => Math.abs(Math.abs(o) - 4.2) < .06 ? 'w' : Math.abs(o) < .09 && s % 7.6 < 2.4 ? 'y' : ''), W = l.filter(q => q.t === W1).map(q => q.p[1]); assert.ok(W.some(o => Math.abs(o - 4.2) < .3) && W.some(o => Math.abs(o + 4.2) < .3), W.join()); assert.ok(share(l, YD) > 90); assert.deepEqual(read(() => ''), []); });
test('what was seen in Chicago: Southport and Sheffield have a broken centre line, the file is small and clean', async () => {
  const f = readFileSync(new URL('../apps/city/live/paint/seen.json', import.meta.url), 'utf8'); assert.ok(f.length < 1.5e6); net.load = async () => JSON.parse(f); forget(); geo.setOrigin(-87.66, 41.95); try { const at = async (lon, lat, r) => { const N = 2 ** 14, x = Math.floor((lon + 180) / 360 * N), y = Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * N), [e, n] = geo.toLocal(lon, lat), o = {}; for (const q of await painted(x, y)) for (let i = 0; i + 3 < q.p.length; i += 2) if (Math.hypot((q.p[i] + q.p[i + 2]) / 2 - e, (q.p[i + 1] + q.p[i + 3]) / 2 + n) < r) o[q.t] = (o[q.t] || 0) + 1; return o; };
    for (const [lon, lat] of [[-87.6642, 41.9532], [-87.6541, 41.9455]]) { const o = await at(lon, lat, 35); assert.ok(o[YD] > 1, JSON.stringify(o)); assert.ok(!o[Y2], JSON.stringify(o)); } assert.equal(await painted(1, 1), null); } finally { forget(); geo.setOrigin(-80.2, 25.785); } });
test('the block draws what was seen and nothing beside it', async () => {
  const w = new WorldData({}); await w.init(); setLook(MIAMI); const [e, n] = geo.toLocal(-80.1338, 25.7806), [x, y] = cellAt(e, -n), T = await w.tile(x >> 3, y >> 3), yellow = m => { let a = 0; for (let k = 0; k < m.ground.n; k++) if (m.ground.dat[k * 4] === M.YELLOW) a++; return a; }, b = buildCellPhys(x, y, T), before = yellow(buildCellMesh(b, T)), ow = T.tile.roads.filter(r => r.oneway).length;
  const cx = e, cz = -n; T.paint = []; const none = yellow(buildCellMesh(buildCellPhys(x, y, T), T)); T.paint = [{ t: YD, period: 8, dash: 2, phase: 0, p: [cx - 16, cz, cx + 16, cz] }]; const four = yellow(buildCellMesh(buildCellPhys(x, y, T), T)); T.paint = [{ t: Y2, p: [cx - 16, cz, cx + 16, cz] }]; const two = yellow(buildCellMesh(buildCellPhys(x, y, T), T));
  assert.ok(before > none, `default ${before}, looked and nothing there ${none}, one-way ${ow}`); assert.equal(four - none, 16); assert.equal(two - none, 8); });
