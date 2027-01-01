// Greater Miami: one set of rules for the story's own map and for the live one (world/tropic.js, world/brands.js, jobs.nameStory).
import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldData, setLook, MIAMI, D, district, cellAt } from '../apps/city/world/worlddata.js';
import { nameStory } from '../apps/city/world/jobs.js';
import { tropicPlan } from '../apps/city/world/tropic.js';
import { brandFor } from '../apps/city/world/brands.js';
import * as geo from '../core/geo.js';

const w = new WorldData({}); await w.init(); setLook(MIAMI);
const [e, n] = geo.toLocal(-80.1309, 25.78), c = cellAt(e, -n), T = await w.tile(c[0] >> 3, c[1] >> 3); const real = new Set(T.around.flatMap(t => t.pois.map(p => p.name)).filter(s => s && s.length > 3)); for (const t of T.around) nameStory(t);
const all = T.around.flatMap(t => t.buildings);

test('every building of the story map knows what it is used for, and the streets have shops', () => {
  assert.ok(all.every(q => q.use), 'use'); const shops = all.flatMap(q => q.use.shops).filter(s => s.name); assert.ok(shops.length > 400, 'named shops: ' + shops.length);
});
test('no business carries its real name', () => {
  const bad = []; for (const q of all) for (const s of q.use.shops) if (s.name && real.has(s.name) && /^(restaurant|cafe|bar|clothes|pharmacy|bank|hotel|convenience|fastfood|shop|beauty|hair|gas|supermarket)$/.test(s.t)) bad.push(s.name); assert.deepEqual(bad, []);
});
test('a made-up name stays with its place and neighbours differ', () => {
  assert.equal(brandFor('cafe', 'x'), brandFor('cafe', 'x')); const s = new Set(Array.from({ length: 100 }, (_, i) => brandFor('restaurant', 'k' + i))); assert.ok(s.size > 75, 'different names of 100: ' + s.size); assert.equal(brandFor('church', 'x'), '');
});
test('Ocean Drive is the Deco district, with the same answer for both maps', () => { assert.equal(district(e, -n), D.DECO); });
test('neighbours on the strip are not painted alike', () => {
  const P = all.filter(q => Math.hypot(q.cx - e, q.cz + n) < 260).map(q => [q, tropicPlan(q, 0, D.DECO, T)]).filter(a => a[1]); assert.ok(P.length > 20, 'Deco fronts: ' + P.length); let same = 0, pairs = 0;
  for (const [q, p] of P) { let b = null, m = 45; for (const [o, r] of P) { const d = Math.hypot(o.cx - q.cx, o.cz - q.cz); if (o !== q && d < m) { m = d; b = r; } } if (!b) continue; pairs++; if (String(b.wall) === String(p.wall)) same++; }
  assert.ok(pairs > 15 && same / pairs < .12, same + ' of ' + pairs + ' have the colour of their nearest neighbour'); assert.ok(new Set(P.map(a => String(a[1].wall))).size > 6);
});
test('no large open wall of a street building is left without a window', async () => {
  const { buildCellMesh } = await import('../apps/city/world/mesher.js'), { buildCellPhys, inPoly } = await import('../apps/city/world/worlddata.js'), { S } = await import('../apps/city/world/geo.js'), { styleOf } = await import('../apps/city/world/buildings.js'); const win = [], done = [];
  for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const cell = buildCellPhys(c[0] + i, c[1] + j, T), m = buildCellMesh(cell, T).detail; done.push(cell.box); for (let k = 0; k < m.n; k += 4) if (m.dat[4 * k] === S.SASH) win.push(m.pos[3 * k], m.pos[3 * k + 2]); }
  let walls = 0; const blank = [], at = (x, z) => all.some(o => x > o.box[0] && x < o.box[2] && z > o.box[1] && z < o.box[3] && inPoly(o.rings, x, z)), inside = q => done.some(b => q.cx > b[0] && q.cx < b[2] && q.cz > b[1] && q.cz < b[3]);
  for (const q of all) { if (!inside(q) || q.h < 6 || !tropicPlan(q, styleOf(q, district(q.cx, q.cz)), district(q.cx, q.cz), T)) continue; const r = q.rings[0];
    for (let i = 0; i < r.length; i += 2) { const a = [r[i], r[i + 1]], b = [r[(i + 2) % r.length], r[(i + 3) % r.length]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 9) continue; const ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l; let s = at((a[0] + b[0]) / 2 + uz * .3, (a[1] + b[1]) / 2 - ux * .3) ? -1 : 1; if ([.1, .3, .5, .7, .9].some(f => [.5, 1.5, 2.5].some(o => at(a[0] + ux * l * f + uz * s * o, a[1] + uz * l * f - ux * s * o)))) continue;
      walls++; let n = 0; for (let k = 0; k < win.length && !n; k += 2) { const x = win[k] - a[0], z = win[k + 1] - a[1], t = x * ux + z * uz; if (t > 0 && t < l && Math.abs(x * uz - z * ux) < .9) n++; } if (!n) blank.push(`${geo.fromLocal((a[0] + b[0]) / 2, -(a[1] + b[1]) / 2).map(v => v.toFixed(5))} ${l | 0} m, ${q.h | 0} high, ${q.use.type}`); } }
  assert.ok(walls > 60, 'walls looked at: ' + walls); assert.ok(blank.length <= 2, `${blank.length} of ${walls}: ${blank.slice(0, 12).join(' | ')}`);
});
