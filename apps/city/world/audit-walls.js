// Looks at every wall a passer-by can see from a street and lists the bare ones: more than 5 m of wall on which nothing is, no window, no door, no pipe, no pilaster, or a wall of plain
// colour without any material. Works on the drawn geometry alone. No three.js.
import { building } from './buildings.js';
import { Geo, S } from './geo.js';
import { district, inPoly } from './worlddata.js';
import { streetEdges } from './wall-plan.js';
import { faces, windows, box, WALL } from './audit-fronts.js';

const SKIP = /^(monument|none|structure|canopy|entrance|kiosk|stadium)$/, SKIN = new Set([...WALL, S.MURAL, S.GLASS, S.BLIND, S.STADIUM].filter(v => v !== undefined)), STEP = 2.5, FAR = 45;
/** All buildings and streets near a building, for the question what can be seen */
export function scene(T) { const B = [], seen = new Set(); for (const t of T.around || []) for (const q of t.buildings) if (!seen.has(q.id) && q.h > 2.2 && !/^(canopy|none|entrance)$/.test(q.use?.type || '')) { seen.add(q.id); B.push(q); } return B; }
/** Can one see this point of a wall with normal nx, nz from a street? */
function seenFrom(q, x, z, nx, nz, T, near0) {
  const near = near0.filter(o => o !== q && o.box[0] < x + FAR && o.box[2] > x - FAR && o.box[1] < z + FAR && o.box[3] > z - FAR), open = (ax, az) => { for (let i = 1; i <= 12; i++) { const a = x + nx * .3 + (ax - x - nx * .3) * i / 12, c = z + nz * .3 + (az - z - nz * .3) * i / 12; for (const o of near) if (a > o.box[0] && a < o.box[2] && c > o.box[1] && c < o.box[3] && inPoly(o.rings, a, c)) return false; } return !inPoly(q.rings, (x + nx * .3 + ax) / 2, (z + nz * .3 + az) / 2); };
  for (const r of T.solved.near(x, z)) { if (r.lev || r.tunnel || r.kind === 'service' || r.kind === 'track') continue; const p = r.pts; for (let i = 0; i + 3 < p.length; i += 2) { const l = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]), n = Math.max(1, Math.ceil(l / 9)); for (let k = 0; k <= n; k++) { const a = p[i] + (p[i + 2] - p[i]) * k / n, c = p[i + 1] + (p[i + 3] - p[i + 1]) * k / n, dx = a - x, dz = c - z, m = Math.hypot(dx, dz); if (m > FAR || dx * nx + dz * nz < m * .3) continue; if (open(a, c)) return true; } } } return false;
}
/** -> { walls: number of walls looked at, bare: [{ id, type, name, st, x, z, l, run, h }] } */
export function auditWalls(q, T, B = scene(T), make = building) {
  const out = { walls: 0, bare: [] }, t = q.use?.type || ''; if (SKIP.test(t) || q.fac?.bare || q.mh > 1 || q.A < 20) return out; const L = [], near = B.filter(o => o.box[0] < q.box[2] + FAR && o.box[2] > q.box[0] - FAR && o.box[1] < q.box[3] + FAR && o.box[3] > q.box[1] - FAR); for (const e of streetEdges(q, T)) if (e.l > 5 && seenFrom(q, e.mx, e.mz, e.nx, e.nz, T, near)) L.push(e); if (!L.length) return out;
  const b = new Geo(1024), d = new Geo(1024), texts = [], signs = []; const covered = (x, z) => near.some(o => o !== q && x > o.box[0] && x < o.box[2] && z > o.box[1] && z < o.box[3] && inPoly(o.rings, x, z)) ? 1 : 0; make(q, b, d, { dist: district(q.cx, q.cz), T, lamps: [], signs, texts, props: [], trees: [], at: covered }); const F = [...faces(b, q.cx, q.cz), ...faces(d, q.cx, q.cz)].map(f => ({ ...f, r: box(f.P) }));
  for (const e of L) {
    const o = (e.ax - q.cx) * e.nx + (e.az - q.cz) * e.nz, s0 = -(e.ax - q.cx) * e.nz + (e.az - q.cz) * e.nx, s1 = -(e.cx - q.cx) * e.nz + (e.cz - q.cz) * e.nx, lo = Math.min(s0, s1), hi = Math.max(s0, s1), on = F.filter(f => f.nx * e.nx + f.nz * e.nz > .97 && f.r[2] > lo + .1 && f.r[0] < hi - .1 && f.o > o - .4 && f.o < o + 2.6), flat = on.filter(f => Math.abs(f.o - o) < .3 && f.r[3] - f.r[1] > 1.8 && f.r[2] - f.r[0] > 1); if (!flat.length) continue; const top = Math.max(...flat.map(f => f.r[3])); if (top < 2.7) continue; out.walls++;
    const skin = flat.filter(f => SKIN.has(f.st)), n = Math.max(1, Math.floor((hi - lo) / STEP)), w = (hi - lo) / n, has = new Uint8Array(n), mark = (a, c) => { for (let i = Math.max(0, Math.floor((a - lo) / w)); i <= Math.min(n - 1, Math.floor((c - lo) / w)); i++) has[i] = 1; };
    for (const f of skin) if (f.st === S.GLASS || f.st === S.MURAL || f.st === S.STADIUM || f.st === S.GOTHIC && f.P.some(p => p[2] > .5) && f.nf) mark(f.r[0], f.r[2]); else for (const v of windows(f)) mark(v[0], v[2]);
    for (const f of on) if (f.o > o + .015 && f.r[3] - f.r[1] > .25 && f.r[2] - f.r[0] < Math.max(4.5, (hi - lo) * .7) || f.st === S.FRONT) mark(f.r[0], f.r[2]);
    let run = 0, most = 0; for (let i = 0; i < n; i++) { run = has[i] ? 0 : run + w; most = Math.max(most, run); } const matter = [...Array(n).keys()].filter(i => skin.some(f => f.r[0] < lo + (i + .5) * w && f.r[2] > lo + (i + .5) * w)).length * w; if (most > 5 || (hi - lo) - matter > 5) out.bare.push({ id: q.id, type: t, name: q.use?.name, st: Object.keys(S).find(k => S[k] === flat[0].st), x: e.mx, z: e.mz, l: hi - lo, run: most, h: top, skin: matter > (hi - lo) * .5 });
  } return out;
}
