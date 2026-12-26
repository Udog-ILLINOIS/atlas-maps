// Finished cells are kept and never built twice from the same data; what is taken from the store is what would have been built.
import test from 'node:test'; import assert from 'node:assert/strict'; import { tile } from './live-tiles.mjs';
import * as jobs from '../apps/city/world/jobs.js'; import { hooks } from '../apps/city/live/hooks.js'; import { sign } from '../apps/city/live/cache.js'; import { stats } from '../apps/city/live/budget.js';
import { cellAt } from '../apps/city/world/worlddata.js'; import { toLocal } from '../core/geo.js';
const live = { origin: [-87.65, 41.94], tpl: 'https://example.invalid/{z}/{x}/{y}', terrain: false }, body = r => sign({ phys: r.phys, mesh: r.mesh });
const world = async f => { const get = globalThis.fetch, was = { ...hooks }; globalThis.fetch = async u => { const m = String(u).match(/(\d+)\/(\d+)\/(\d+)$/); return new Response(await tile(+m[1], +m[2], +m[3])); }; hooks.terrain = null; hooks.buildings = async () => []; hooks.late = async () => false; try { await jobs.init(null, live); const [e, n] = toLocal(-87.655, 41.945); await f(...cellAt(e, -n)); } finally { globalThis.fetch = get; Object.assign(hooks, was); jobs.setRevision(''); } };

test('source tree: nothing is kept, but the same data is not built again', () => world(async (x, y) => {
  const a = await jobs.cell(x, y), n = stats.cells.built + stats.cells.again; assert.ok(!a.kept); const b = await jobs.cell(x, y, { roofs: {} }, 'detail', a.sig); assert.equal(b.same, true, 'measured, nothing found'); assert.equal(stats.cells.built + stats.cells.again, n);
  const c = await jobs.cell(x, y, { trees: new Float32Array(0) }, 'detail', a.sig); assert.ok(!c.same, 'no trees at all is news'); assert.notEqual(c.sig, a.sig); assert.equal((await jobs.cell(x, y, { trees: new Float32Array(0) }, 'detail', c.sig)).same, true);
}));
test('built site: a cell comes back with what was measured for it; other data or another version build anew', () => world(async (x, y) => {
  jobs.setRevision('AAAAAAAA'); await jobs.init(null, live); const trees = new Float32Array([1, 2, 6, 2, 0]), fresh = await jobs.cell(x, y, { trees }); assert.ok(!fresh.kept); const want = body(fresh); structuredClone(fresh.mesh, { transfer: [...jobs.transfers(fresh.mesh)] }); // as the page takes it
  const k = await jobs.cell(x, y); assert.equal(k.kept, true); assert.equal(body(k), want); assert.deepEqual([...k.known.trees], [...trees]); assert.equal(k.sig, fresh.sig); assert.equal((await jobs.cell(x, y, k.known, 'detail', k.sig)).same, true, 'the same news on the next visit');
  const o = await jobs.cell(x, y, { trees: new Float32Array(0) }); assert.ok(!o.kept); jobs.setRevision('BBBBBBBB'); await jobs.init(null, live); assert.ok(!(await jobs.cell(x, y)).kept, 'a new version of the code');
}));
