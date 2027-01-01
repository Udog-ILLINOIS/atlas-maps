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
