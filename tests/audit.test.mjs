// The map checks itself. For blocks in many cities: whatever the game puts down must suit what is at that spot, whichever source it came from.
import test from 'node:test'; import assert from 'node:assert/strict';
import { tile } from './live-tiles.mjs';
import { hooks } from '../apps/city/live/hooks.js';
import { liveWorldData } from '../apps/city/live/tiles.js';
import * as W from '../apps/city/world/worlddata.js';
import { buildCellMesh } from '../apps/city/world/mesher.js';
import { P, M } from '../apps/city/world/geo.js';
import { What, WHAT, STEP, unsqueeze } from '../apps/city/world/what.js';

const PLACES = [['Chicago Southport', -87.66415, 41.9511], ['Chicago cemetery', -87.6623, 41.9562], ['Chicago Loop', -87.6298, 41.8819], ['New York', -73.9857, 40.7484], ['San Francisco', -122.4194, 37.7749], ['London', -.1276, 51.5072], ['Paris', 2.3522, 48.8566], ['Tokyo', 139.7006, 35.6595], ['Phoenix suburb', -112.03, 33.52], ['Sao Paulo', -46.6333, -23.5505]];
const GREENS = [M.LAND, M.SAND, M.PARK, M.FAIR, M.GREEN, M.WOOD, M.DIRT, M.BEACH, M.WALK, M.COURT, M.LOT, M.POOL];
/** The material that shows at a point: the highest triangle that faces up; of equals the first */
function shows(all, x, z) { let y = -1e9, mat = -1; for (const m of all) { if (x < m.box[0] - 60 || x > m.box[2] + 60 || z < m.box[1] - 60 || z > m.box[3] + 60) continue; const g = m.ground, p = g.pos, I = g.idx; for (let i = 0; i < I.length; i += 3) { const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3; if (g.nrm[I[i] * 4 + 1] < 60) continue; const d = (p[b + 2] - p[c + 2]) * (p[a] - p[c]) + (p[c] - p[b]) * (p[a + 2] - p[c + 2]); if (Math.abs(d) < 1e-6) continue; const u = ((p[b + 2] - p[c + 2]) * (x - p[c]) + (p[c] - p[b]) * (z - p[c + 2])) / d, v = ((p[c + 2] - p[a + 2]) * (x - p[c]) + (p[a] - p[c]) * (z - p[c + 2])) / d; if (u < 0 || v < 0 || u + v > 1) continue; const h = u * p[a + 1] + v * p[b + 1] + (1 - u - v) * p[c + 1] + g.dat[I[i] * 4 + 1] * .0035 /* as the shader lifts the layers */; if (h > y + 1e-3) { y = h; mat = g.dat[I[i] * 4]; } } } return mat; }
const POSTS = ['LAMP', 'DECOLAMP', 'SIGNAL', 'SIGNAL_ARM', 'SIGNAL_POST', 'HYDRANT', 'BENCH', 'BIN', 'POLE'].map(k => P[k]).filter(v => v !== undefined);
for (const [name, lon, lat] of PLACES) test('everything stands where it can: ' + name, async () => {
  hooks.terrain = null; W.resetRelief(); const w = await liveWorldData({ origin: [lon, lat], tpl: '{z}/{x}/{y}', get: u => tile(...u.split('/').map(Number)) }), c = W.cellAt(0, 0); let posts = 0, streets = 0, road = 0, stripes = 0, slabs = 0, across = 0, loose = 0; const on = {}; const green = {}; const bad = {};
  const segDist = (x, z, a, b, c, d) => { const u = c - a, v = d - b, t = Math.max(0, Math.min(1, ((x - a) * u + (z - b) * v) / (u * u + v * v || 1))); return Math.hypot(a + u * t - x, b + v * t - z); };
  const make = async (x, y) => { const T = await w.tile(x >> 3, y >> 3); return buildCellMesh(W.buildCellPhys(x, y, T), T); }, all = []; for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) all.push(await make(c[0] + x, c[1] + y));
  { const T = await w.tile(c[0] >> 3, c[1] >> 3), m = all[4], n = Math.round((m.box[2] - m.box[0]) / STEP), g = unsqueeze(m.what, n), grid = new What(m.box, n, g), at = (x, z) => x < m.box[0] || z < m.box[1] || x >= m.box[2] || z >= m.box[3] ? 255 : grid.at(x, z);
    assert.equal(g.length, n * n); for (const v of g) if ((v & 31) === WHAT.ROAD || (v & 31) === WHAT.PATH || (v & 31) === WHAT.LOT) streets++;
    for (let i = 0; i < m.ground.n; i++) if (m.ground.dat[i * 4] === M.ASPHALT) assert.equal(m.ground.dat[i * 4 + 1] === 5, m.ground.dat[i * 4 + 3] === 1, 'a joint is made of the same street as its arms');
    // no pavement lies across a street. Oracle: the solved streets, well inside their edges
    { const A = T.walks, R = T.solved; for (let i = 0; i < A.length; i += 8) { const X = (A[i] + A[i + 3]) / 2, Z = (A[i + 1] + A[i + 4]) / 2; if (X < m.box[0] || X > m.box[2] || Z < m.box[1] || Z > m.box[3]) continue; const L = Math.hypot(A[i + 3] - A[i], A[i + 4] - A[i + 1]) || 1, nx = -(A[i + 4] - A[i + 1]) / L, nz = (A[i + 3] - A[i]) / L; for (const o of [-.8, 0, .8]) { slabs++; const x = X + nx * o * A[i + 6], z = Z + nz * o * A[i + 6]; if (R.near(x, z).some(q => { if (q.lev) return false; for (let k = 0; k + 3 < q.pts.length; k += 2) if (segDist(x, z, q.pts[k], q.pts[k + 1], q.pts[k + 2], q.pts[k + 3]) < q.w / 2 - .45) return true; return false; })) across++; } } }
    // a street is a street all over: no lawn or pavement shows through it
    const R = []; for (let j = 2; j < n - 2; j++) for (let i = 2; i < n - 2; i++) { let all = true; for (let b = -2; b <= 2 && all; b++) for (let a = -2; a <= 2 && all; a++) all = (g[(j + b) * n + i + a] & 31) === WHAT.ROAD; if (all) R.push(m.box[0] + (i + .5) / grid.kx, m.box[1] + (j + .5) / grid.kz); }
    for (let k = 0; k < R.length / 2; k += Math.max(1, R.length / 2 / 700 | 0)) { road++; const t = shows(all, R[2 * k], R[2 * k + 1]); if (GREENS.includes(t)) { const s = Object.keys(M).find(q => M[q] === t); green[s] = (green[s] || 0) + 1; if (process.env.WHERE) console.log('street shows', s, R[2 * k].toFixed(1), R[2 * k + 1].toFixed(1), 'box', m.box.map(v => +v.toFixed(0)).join(' ')); } }
    // crossings and stop lines are painted on streets only. Oracle: the middles of the painted triangles
    { const G = m.ground; for (let i = 0; i < G.idx.length; i += 3) { const V = [0, 1, 2].map(e => G.idx[i + e]); if (G.dat[V[0] * 4] !== M.ZEBRA) continue; for (const [a, b] of [[1 / 3, 1 / 3], [.6, .2], [.2, .6], [.2, .2]]) { const f = e => a * G.pos[V[0] * 3 + e] + b * G.pos[V[1] * 3 + e] + (1 - a - b) * G.pos[V[2] * 3 + e], v = at(f(0), f(2)); if (v === 255) continue; stripes++; if ((v & 31) !== WHAT.ROAD && (v & 31) !== WHAT.LOT /* a lane */) { loose++; const n = Object.keys(WHAT).find(q => WHAT[q] === (v & 31)); on[n] = (on[n] || 0) + 1; } } } }
    for (let i = 0; i < m.props.length; i += 7) { const t = m.props[i + 5]; if (!POSTS.includes(t) || m.props[i + 1] > .35 /* on a viaduct */) continue; const v = at(m.props[i], m.props[i + 2]); if (v === 255) continue; posts++; const k = v & 31; if (k === WHAT.HOUSE || k === WHAT.ROAD || k === WHAT.WATER) { const s = Object.keys(P).find(q => P[q] === t) + ' on ' + Object.keys(WHAT).find(q => WHAT[q] === k); bad[s] = (bad[s] || 0) + 1; if (process.env.WHERE) console.log(s, [...m.props.subarray(i, i + 7)].map(v => +v.toFixed(2)).join(' '), 'box', m.box.map(v => +v.toFixed(1)).join(' ')); } }
  }
  assert.ok(streets > 400, 'the block knows its streets');
  console.log(name, 'pavement points', slabs, 'across a street', across); assert.ok(across <= slabs * .01, `${across} of ${slabs}`);
  console.log(name, 'crossing points', stripes, 'off the street', loose, JSON.stringify(on)); assert.ok(loose <= stripes * .02 + 1, `${loose} of ${stripes}`);
  console.log(name, 'posts', posts, 'misplaced', JSON.stringify(bad), 'street points', road, 'not street', JSON.stringify(green)); assert.deepEqual(bad, {}); assert.deepEqual(green, {});
});
