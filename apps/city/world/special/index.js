// Buildings of which there is only one. A general recipe cannot draw them, so each is made by hand in its own file, which nobody downloads until they come near.
//
// An entry: { id, name, type (as in live/identity.js), at: [lon, lat] (its origin), near: metres at which the full version replaces the distant one, reach: metres at which the distant one is fetched,
//   h: height of its solid body, outline: ring [[x, z], ...] in metres about the origin (x east, z south), ground: [[x, z, y], ...] heights of the real ground around it in
//   the height system of its own drawing, load: () => import(its file) }. The file exports build(near) -> Geo (world/geo.js, style S.SPECIAL), drawn in the same system.
//
// What happens: claim() takes everything the map has inside the outline out of a tile as it is read, so neither the near city, the distant one, the colliders nor the
// photo fronts ever see the generic building, and puts one plain solid in its place, which walls off the site and draws nothing. world.js draws the real thing.
import { toLocal } from '../../../../core/geo.js';
import { inPoly, ringBox, ringArea } from '../worlddata.js';

export const SPECIALS = [
  { id: 'wrigley', name: 'Wrigley Field', type: 'stadium', at: [-87.6556, 41.9484], near: 330, reach: 2600, h: 16, load: () => import('./wrigley.js'),
    outline: [[-87.6, -54], [-75, -54], [-75, -64.4], [-31, -66.8], [10, -67.1], [40, -68.2], [71.9, -69], [79.9, -66.9], [86.8, -62.2], [92.9, -55.4], [97.6, -46.7], [99.4, -38.5], [99.9, 42.4], [99, 80], [91.6, 86], [91.9, 91.3], [87.2, 93.2], [87.2, 117.5], [26.6, 117.5], [12.8, 120.4], [4.6, 121.9], [-11.6, 122.8], [-27.7, 122.3], [-35.8, 121.5], [-44.4, 119.2], [-52.6, 116.4], [-60.9, 112.2], [-69.2, 104.4], [-77.3, 92.2], [-83.1, 79], [-85.4, 62], [-85.5, 50.2], [-88.9, 50.2], [-88.9, 39.5], [-93.4, 39.5], [-93.4, 3], [-88.9, 3], [-88.9, -7.8], [-84.2, -7.8], [-82.4, -28.5], [-87.6, -28.5]],
    ground: [[-96, 12, 1.6], [-96, 60, 1.7], [-85.6, 105.5, 1.8], [-50, 124, 1.4], [0, 126, 1.05], [45, 122, .6], [-9, -71, .3], [25, -72, -.1], [95, -66, -1.1], [104, -2, -1.1], [104, 29, -.9]] },
];

const seen = new WeakMap(); let frame = '';
/** The entry in the metres of the current map: { origin: [x, z], ring, box } */
export function placed(e) { const o = toLocal(...e.at), k = o[0] + ',' + o[1]; let p = seen.get(e); if (!p || p.k !== k) { const x = o[0], z = -o[1], ring = e.outline.flatMap(q => [x + q[0], z + q[1]]); seen.set(e, p = { k, origin: [x, z], ring, box: ringBox(ring) }); } return p; }
const over = (b, c) => b[0] < c[2] && b[2] > c[0] && b[1] < c[3] && b[3] > c[1];
/** The building of its own kind that stands on (x, z), or null */
export const specialAt = (x, z) => SPECIALS.find(e => { const p = placed(e), b = p.box; return x > b[0] && x < b[2] && z > b[1] && z < b[3] && inPoly([p.ring], x, z); }) || null;

/** Share of a building that lies in the outline: a part that reaches out of it (a canopy over the pavement) still belongs to it */
const inside = (p, q) => { if (!over(q.box, p.box)) return false; if (inPoly([p.ring], q.cx, q.cz)) return true; let n = 0, m = 0; const r = q.rings[0]; for (let i = 0; i < r.length; i += 2) { n++; if (inPoly([p.ring], r[i], r[i + 1])) m++; } return m > n * .6; };
/** Called once for every tile the map server sends, before anything is named or measured (live/tiles.js). */
export function claim(out) {
  for (const e of SPECIALS) {
    const p = placed(e); if (!over(out.box, p.box)) continue; const within = (x, z) => inPoly([p.ring], x, z), mid = r => { const b = ringBox(r); return within((b[0] + b[2]) / 2, (b[1] + b[3]) / 2); };
    out.buildings = out.buildings.filter(q => !inside(p, q)); out.landuse = out.landuse.filter(l => !(over(l.box, p.box) && Math.abs(ringArea(l.rings[0])) < 30000 && mid(l.rings[0]))); if (out.fields) out.fields = out.fields.filter(f => !(over(f.box, p.box) && mid(f.line ? f.pts : f.rings[0])));
    for (const k of ['trees', 'lamps', 'signals', 'pois']) out[k] = out[k].filter(t => !within(t.x, t.z));
    for (const k of ['paths', 'roads']) out[k] = out[k].filter(r => { const q = r.pts; if (!over(r.box, p.box)) return true; let n = 0, m = 0; for (let i = 0; i + 3 < q.length; i += 2) for (const t of [.25, .5, .75]) { n++; if (within(q[i] + (q[i + 2] - q[i]) * t, q[i + 1] + (q[i + 3] - q[i + 1]) * t)) m++; } return m < n * .6; });
    const [x, z] = p.origin, b = out.box; if (x < b[0] || x >= b[2] || z < b[1] || z >= b[3]) continue;
    const q = { rings: [p.ring], box: p.box, cx: x, cz: z, h: e.h, mh: 0, kind: '', col: null, id: 7000000 + SPECIALS.indexOf(e), A: Math.abs(ringArea(p.ring)), special: e.id, use: null, hull: [{ ring: p.ring, h: e.h, mh: 0 }] }, done = () => { out.buildings.push(q); q.use = { type: e.type, name: e.name, shops: [], source: 'data', why: 'made by hand' }; }, f = out.identify;
    if (f) out.identify = function* () { const i = out.buildings.indexOf(q); if (i >= 0) out.buildings.splice(i, 1); const r = yield* f(); done(); return r; }; done();
  }
}

/** Takes the ground out from under it: cuts the land of a cell into squares, smaller along the edge, and leaves out those well inside. put([x0, z0, x1, z1]) gets what stays. -> false when nothing special is near */
export function hollow(box, put) {
  const P = SPECIALS.map(placed).filter(p => over(box, p.box)); if (!P.length) return false;
  const state = (p, b) => { if (!over(b, p.box)) return 0; let n = 0; for (const [x, z] of [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]]) if (inPoly([p.ring], x, z)) n++; if (n === 4) { const r = p.ring; for (let i = 0; i < r.length; i += 2) if (r[i] > b[0] && r[i] < b[2] && r[i + 1] > b[1] && r[i + 1] < b[3]) return 1; return 2; } if (n) return 1; return b[2] - b[0] > 6 ? 1 : 0; };
  const go = b => { let s = 0; for (const p of P) s = Math.max(s, state(p, b)); if (s === 2) return; if (!s || b[2] - b[0] < 1.3) { put(b); return; } const x = (b[0] + b[2]) / 2, z = (b[1] + b[3]) / 2; go([b[0], b[1], x, z]); go([x, b[1], b[2], z]); go([b[0], z, x, b[3]]); go([x, z, b[2], b[3]]); };
  go(box); return true;
}

/** A kerb or lawn that still reaches in under it goes, and so does a tree whose crown would grow into its walls (the scan and the aerial photo take flagpoles and awnings for trees) */
export function tidy(box, g, trees) {
  for (const p of SPECIALS.map(placed)) { const b = [p.box[0] - 10, p.box[1] - 10, p.box[2] + 10, p.box[3] + 10]; if (!over(box, b)) continue; const P = g.p, near = (x, z, m) => { for (let i = 0; i < 8; i++) if (inPoly([p.ring], x + Math.cos(i * .785) * m, z + Math.sin(i * .785) * m)) return true; return false; }, deep = (x, z) => inPoly([p.ring], x, z) && [[1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]].every(([a, e]) => inPoly([p.ring], x + a, z + e));
    for (const t of g.t) { let n = 0; for (let i = 0; i < t.length; i += 3) { const [a, c, e] = [t[i], t[i + 1], t[i + 2]], x = (P[3 * a] + P[3 * c] + P[3 * e]) / 3, z = (P[3 * a + 2] + P[3 * c + 2] + P[3 * e + 2]) / 3; if (over([x, z, x, z], p.box) && deep(x, z)) continue; t[n++] = a; t[n++] = c; t[n++] = e; } t.length = n; }
    let n = 0; for (let i = 0; i < trees.length; i += 7) { if ([10, 6.5, 3].some(m => near(trees[i], trees[i + 2], m))) continue; for (let k = 0; k < 7; k++) trees[n++] = trees[i + k]; } trees.length = n; }
}

/** Worker job: both versions in the metres of the map, standing on its ground. surf(x, z): height of the ground there */
export async function make(id, near, surf) {
  const e = SPECIALS.find(q => q.id === id), { build } = await e.load(), [x, z] = placed(e).origin, D = e.ground.map(g => surf(x + g[0], z + g[1]) - g[2]).sort((a, b) => a - b), y = D[D.length >> 1];
  const r = build(near).done(true), p = r.pos; for (let i = 0; i < p.length; i += 3) { p[i] += x; p[i + 1] += y; p[i + 2] += z; } r.lift = y; return r;
}
