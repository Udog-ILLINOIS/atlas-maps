// What an American street carries (world/street.js): who stops, what the signs say, and that nothing of it stands on a carriageway.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldData, setLook, MIAMI, cellAt, buildCellPhys, segDist } from '../apps/city/world/worlddata.js';
import { nameStory } from '../apps/city/world/jobs.js';
import { buildCellMesh } from '../apps/city/world/mesher.js';
import { stopArms, shortName } from '../apps/city/world/street.js';
import { M, P } from '../apps/city/world/geo.js';
import * as geo from '../core/geo.js';
const R = (kind, name, oneway = 0) => ({ kind, name, oneway, id: name });

test('the lesser street stops, equal small streets all stop, one-way traffic leaving does not', () => {
  const a = R('tertiary', 'A'), b = R('residential', 'B'), c = R('residential', 'C'), o = R('residential', 'O', 1);
  assert.deepEqual(stopArms([[a, 0, 1], [a, 0, -1], [b, 0, 1]]).map(x => x[0].name), ['B']); assert.equal(stopArms([[b, 0, 1], [b, 0, -1], [c, 0, 1], [c, 0, -1]]).length, 4);
  assert.deepEqual(stopArms([[b, 0, 1], [b, 0, -1], [c, 0, 1]]).map(x => x[0].name), ['C']); assert.equal(stopArms([[a, 0, 1], [a, 0, -1], [o, 0, 1]]).length, 0); assert.equal(stopArms([[a, 0, 1], [a, 0, -1], [o, 0, -1]]).length, 1); assert.equal(stopArms([[b, 0, 1], [b, 0, -1]]).length, 0);
});
test('street names are lettered the way signs are', () => { assert.equal(shortName('Northwest 2nd Avenue'), 'NW 2nd Ave'); assert.equal(shortName('Ocean Drive'), 'Ocean Dr'); });
test('South Beach gets its street signs and ironwork, off the carriageway and inside the block', async () => {
  const w = new WorldData({}); await w.init(); setLook(MIAMI); const [e, n] = geo.toLocal(-80.1309, 25.78), [x, y] = cellAt(e, -n), T = await w.tile(x >> 3, y >> 3); for (const t of T.around) nameStory(t); const count = {}; let covers = 0, names = new Set();
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const U = await w.tile(x + i >> 3, y + j >> 3); for (const t of U.around) nameStory(t); const m = buildCellMesh(buildCellPhys(x + i, y + j, U), U); for (let k = 0; k < m.props.length; k += 7) { const t = m.props[k + 5]; if (t < P.STOP || t > P.CABINET) continue; count[t] = (count[t] || 0) + 1; for (const r of U.solved.roads) if (!r.lev && r.kind !== 'service') for (let q = 0; q + 3 < r.pts.length; q += 2) assert.ok(segDist(m.props[k], m.props[k + 2], r.pts[q], r.pts[q + 1], r.pts[q + 2], r.pts[q + 3]) > r.w / 2 - .05, 'prop ' + t + ' on ' + r.name); }
    for (let k = 0; k < m.ground.n; k++) if (m.ground.dat[k * 4] === M.COVER) covers++; for (const t of m.texts) if (/ (St|Ave|Dr)$/.test(t)) names.add(t); }
  assert.ok(count[P.STOP] > 3, 'stop signs ' + count[P.STOP]); assert.ok(covers > 40, 'covers ' + covers); assert.ok(names.has('Ocean Dr') && names.size > 4, [...names].join());
});
