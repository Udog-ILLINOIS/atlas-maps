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
    const [e, n] = toLocal(-87.655, 41.945), [cx, cy] = cellAt(e, -n), a = await jobs.cell(cx, cy); assert.equal(a.soft, true); assert.equal(await jobs.late(cx, cy), 0); const n0 = asked.length;
    const again = await jobs.cell(cx, cy); assert.equal(asked.length, n0, 'nothing is read again while waiting'); assert.equal(again.soft, true);
    inTime = true; open(true); await new Promise(r => setTimeout(r)); assert.equal(await jobs.late(cx, cy), 1);
    const b = await jobs.cell(cx, cy); assert.equal(b.soft, false); assert.ok(asked.length > n0); assert.ok(b.phys.bh.length <= a.phys.bh.length); assert.equal(await jobs.late(cx, cy), -1);
  } finally { globalThis.fetch = get; Object.assign(hooks, was); }
});
test('the first street does not even ask the building layer; go() does', async () => {
  const get = globalThis.fetch, was = { ...hooks }; globalThis.fetch = async u => { const m = String(u).match(/(\d+)\/(\d+)\/(\d+)$/); return new Response(await tile(+m[1], +m[2], +m[3])); };
  const asked = []; hooks.terrain = null; hooks.buildings = async (x, y) => { asked.push([x, y]); return []; }; hooks.late = async () => false;
  try {
    await jobs.init(null, { origin: [-87.65, 41.94], tpl: 'https://example.invalid/{z}/{x}/{y}', terrain: false, start: true });
    const [e, n] = toLocal(-87.655, 41.945), [cx, cy] = cellAt(e, -n), a = await jobs.cell(cx, cy); assert.equal(asked.length, 0); assert.equal(a.soft, true);
    await jobs.go(cx / 8 - .5, cy / 8 - .5); for (let i = 0; i < 50 && await jobs.late(cx, cy) < 1; i++) await new Promise(r => setTimeout(r, 5)); assert.deepEqual(asked[0], [cx >> 3, cy >> 3], 'the tile of the player first'); assert.equal(await jobs.late(cx, cy), 1);
    const b = await jobs.cell(cx, cy); assert.equal(b.soft, false);
  } finally { globalThis.fetch = get; Object.assign(hooks, was); }
});

test('a block waits only for the tiles it touches, not for districts further on', async () => {
  const get = globalThis.fetch, was = { ...hooks }; globalThis.fetch = async u => { const m = String(u).match(/(\d+)\/(\d+)\/(\d+)$/); return new Response(await tile(+m[1], +m[2], +m[3])); };
  hooks.terrain = null; const [e, n] = toLocal(-87.655, 41.945), c = cellAt(e, -n), cx = (c[0] >> 3) * 8 + 4, cy = (c[1] >> 3) * 8 + 4, home = (x, y) => x === cx >> 3 && y === cy >> 3; let come = false;
  hooks.buildings = async (x, y) => home(x, y) && come ? [] : null; hooks.late = (x, y) => home(x, y) ? come ? Promise.resolve(false) : new Promise(r => { const f = () => come ? r(true) : setTimeout(f, 5); f(); }) : new Promise(() => {}); // the others never come
  try {
    await jobs.init(null, { origin: [-87.65, 41.94], tpl: 'https://example.invalid/{z}/{x}/{y}', terrain: false });
    const a = await jobs.cell(cx, cy); assert.equal(a.soft, true); assert.equal(await jobs.late(cx, cy), 0); come = true; await new Promise(r => setTimeout(r, 40)); assert.equal(await jobs.late(cx, cy), 1); const b = await jobs.cell(cx, cy); assert.equal(b.soft, false); assert.equal(await jobs.late(cx, cy), -1);
    const edge = await jobs.cell(cx - 4, cy); assert.equal(edge.soft, true, 'a block on the border waits for the tile next door'); assert.equal(await jobs.late(cx - 4, cy), 0);
  } finally { globalThis.fetch = get; Object.assign(hooks, was); }
});
test('what the map says about the use beats the guess from the size, and masonry is never blue', async () => {
  const { styleOf } = await import('../apps/city/world/buildings.js'), { setLook, look, D } = await import('../apps/city/world/worlddata.js'), { S } = await import('../apps/city/world/geo.js'), was = look();
  setLook({ climate: 2, wall: 'brick', region: 'midwest', na: true });
  try {
    const q = (type, kind, h, extra) => ({ id: 7, h, mh: 0, A: 2500, kind, col: null, o: null, rings: [[0, 0, 50, 0, 50, 50, 0, 50]], use: type && { type, name: '', shops: [] }, ...extra });
    assert.equal(styleOf(q('museum', 'industrial', 9), D.DOWNTOWN), S.STONE); assert.equal(styleOf(q('warehouse', 'industrial', 9), D.DOWNTOWN), S.WAREHOUSE);
    assert.equal(styleOf(q('office', 'office', 80, { col: [60, 90, 190] }), D.DOWNTOWN), S.GLASS, 'a tall building mapped as blue is a glass one');
  } finally { setLook(was); }
});

test('a service way on a bridge does not lift the street it comes down to (Wells Street under the elevated station)', async () => {
  const { tile } = await import('./live-tiles.mjs'), { LiveSource } = await import('../apps/city/live/tiles.js'), { solveRoads } = await import('../apps/city/world/worlddata.js'), { lonLatToTile, toLocal } = await import('../core/geo.js');
  const s = await new LiveSource({ origin: [-87.63, 41.88], tpl: '{z}/{x}/{y}' }, u => tile(...u.split('/').map(Number))).init(), [x, y] = lonLatToTile(-87.63385, 41.8828, 14), A = []; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) A.push(await s.tile(14, x + i, y + j));
  const c = toLocal(-87.63385, 41.8828), R = solveRoads(A[4], A).roads, near = r => { for (let i = 0; i < r.pts.length; i += 2) if (Math.hypot(r.pts[i] - c[0], r.pts[i + 1] + c[1]) < 60) return true; return false; };
  const deck = R.filter(r => r.lev > 0 && r.kind === 'service' && near(r)), street = R.filter(r => !r.lev && r.kind === 'secondary' && near(r)); assert.ok(deck.length && street.length, 'the case is still in the data');
  for (const r of street) for (let i = 0; i < r.y.length; i++) assert.ok(Math.abs(r.y[i]) < .05, `${r.name} lifted by ${r.y[i]} m`);
});

test('every building of a tile has its own number, also the concentric parts of a tower', async () => {
  const { tile } = await import('./live-tiles.mjs'), { LiveSource } = await import('../apps/city/live/tiles.js');
  const s = await new LiveSource({ origin: [2.34, 48.86], tpl: '{z}/{x}/{y}' }, u => tile(...u.split('/').map(Number))).init(), T = await s.tile(14, 8298, 5636);
  assert.ok(T.buildings.length > 500); assert.equal(new Set(T.buildings.map(b => b.id)).size, T.buildings.length);
});
