// The building layer may answer late: the cell is drawn from the plain map first, and holds the real buildings once the layer is in.
import test from 'node:test'; import assert from 'node:assert/strict';
import { tile } from './live-tiles.mjs';
import * as jobs from '../apps/city/world/jobs.js';
import { hooks } from '../apps/city/live/hooks.js';
import { cellAt } from '../apps/city/world/worlddata.js';
import { toLocal } from '../core/geo.js';

test('a late building layer replaces the plain map', async () => {
  const get = globalThis.fetch, was = { ...hooks }; globalThis.fetch = async u => { const m = String(u).match(/(\d+)\/(\d+)\/(\d+)$/); return new Response(await tile(+m[1], +m[2], +m[3])); };
  let open; const gate = new Promise(r => { open = r; }), asked = []; let inTime = false;
  hooks.terrain = null; hooks.buildings = async (x, y) => { asked.push([x, y]); return inTime ? [] : null; }; hooks.late = () => inTime ? Promise.resolve(false) : gate;
  try {
    await jobs.init(null, { origin: [-87.65, 41.94], tpl: 'https://example.invalid/{z}/{x}/{y}', terrain: false });
    const [e, n] = toLocal(-87.655, 41.945), [cx, cy] = cellAt(e, -n), a = await jobs.cell(cx, cy); assert.equal(a.soft, true); assert.equal(await jobs.late(cx >> 3, cy >> 3), 0); const n0 = asked.length;
    const again = await jobs.cell(cx, cy); assert.equal(asked.length, n0, 'nothing is read again while waiting'); assert.equal(again.soft, true);
    inTime = true; open(true); await new Promise(r => setTimeout(r)); assert.equal(await jobs.late(cx >> 3, cy >> 3), 1);
    const b = await jobs.cell(cx, cy); assert.equal(b.soft, false); assert.ok(asked.length > n0); assert.ok(b.phys.bh.length <= a.phys.bh.length); assert.equal(await jobs.late(cx >> 3, cy >> 3), -1);
  } finally { globalThis.fetch = get; Object.assign(hooks, was); }
});
test('the first street does not even ask the building layer; go() does', async () => {
  const get = globalThis.fetch, was = { ...hooks }; globalThis.fetch = async u => { const m = String(u).match(/(\d+)\/(\d+)\/(\d+)$/); return new Response(await tile(+m[1], +m[2], +m[3])); };
  const asked = []; hooks.terrain = null; hooks.buildings = async (x, y) => { asked.push([x, y]); return []; }; hooks.late = async () => false;
  try {
    await jobs.init(null, { origin: [-87.65, 41.94], tpl: 'https://example.invalid/{z}/{x}/{y}', terrain: false, start: true });
    const [e, n] = toLocal(-87.655, 41.945), [cx, cy] = cellAt(e, -n), a = await jobs.cell(cx, cy); assert.equal(asked.length, 0); assert.equal(a.soft, true);
    await jobs.go(cx / 8 - .5, cy / 8 - .5); for (let i = 0; i < 50 && await jobs.late(cx >> 3, cy >> 3) < 1; i++) await new Promise(r => setTimeout(r, 5)); assert.deepEqual(asked[0], [cx >> 3, cy >> 3], 'the tile of the player first'); assert.equal(await jobs.late(cx >> 3, cy >> 3), 1);
    const b = await jobs.cell(cx, cy); assert.equal(b.soft, false);
  } finally { globalThis.fetch = get; Object.assign(hooks, was); }
});
