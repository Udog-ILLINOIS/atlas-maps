// What was written down about single houses ahead of time (tools/bake-homes.mjs): one small file per z14 tile, part of the site. It is read before the street is drawn, needs no key and no other server.
// Every building that has an entry gets it as o.fact (world/facts.js reads the line), whoever drew its outline, and its record is completed from it, so heights, storeys and walls agree everywhere.
import { hooks } from '../hooks.js';
import { TILES } from './tiles.js';
import { parseFact, recordOf } from '../../world/facts.js';

export const CREDIT = { attribution: 'House facts read from street photos © Mapillary contributors, CC BY-SA 4.0', link: 'https://www.mapillary.com/' };
export const stats = { tiles: 0, given: 0, lost: 0 };
export const net = { tiles: TILES, get: async u => { const r = await fetch(u); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); } }; // replaced in tests
const memo = new Map(), wait = (p, ms) => Promise.race([p, new Promise(r => { setTimeout(r, ms, null).unref?.(); })]);
const inRing = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < (r[j] - r[i]) * (y - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
const edge = (r, x, y) => { let d = 1e9; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const ax = r[j], ay = r[j + 1], bx = r[i] - ax, by = r[i + 1] - ay, t = Math.max(0, Math.min(1, ((x - ax) * bx + (y - ay) * by) / (bx * bx + by * by || 1))); d = Math.min(d, Math.hypot(ax + bx * t - x, ay + by * t - y)); } return d; };
/** Gives each entry to the building its point lies in. list: [[x, z, line]] in metres like the outlines -> how many buildings got one */
export function give(B, list) {
  const S = 32, G = new Map(), key = (x, z) => Math.floor(x / S) * 65536 + Math.floor(z / S); let n = 0; for (const e of list) { const k = key(e[0], e[1]), c = G.get(k); if (c) c.push(e); else G.set(k, [e]); }
  const used = new Set(), near = new Map(), todo = []; // a point in the open court of a building, or a hair outside an outline, belongs to the nearest house
  for (const q of B) { if (q.o?.parent || q.mh > 1) continue; const [x0, z0, x1, z1] = q.box, hit = []; for (let i = Math.floor(x0 / S); i <= Math.floor(x1 / S); i++) for (let j = Math.floor(z0 / S); j <= Math.floor(z1 / S); j++) for (const e of G.get(i * 65536 + j) || []) { if (inRing(q.rings[0], e[0], e[1])) { hit.push(e); used.add(e); } else if (q.A > 42) { const far = edge(q.rings[0], e[0], e[1]), m = near.get(e); if (far < (e[2].startsWith('cy ') ? 9 : 2.5) && (!m || far < m.far)) near.set(e, { far, q }); } } if (hit.length) todo.push([q, hit]); }
  for (const [e, { q }] of near) if (!used.has(e) && !todo.some(t => t[0] === q)) todo.push([q, [e]]);
  for (const [q, own] of todo) { const hit = own.map(e => e[2]);
    // a house on a corner was seen from two streets: the line that says what it is leads, the others add their fronts
    const main = hit.find(h => !h.startsWith('sd ')) || hit[0], k = parseFact(main + hit.filter(h => h !== main && h.includes(' | ')).map(h => h.slice(h.indexOf(' | '))).join('')); if (!k) continue;
    q.o = { ...q.o, fact: k }; if (/^(mx|cb) /.test(main)) q.o.till = own[hit.indexOf(main)].slice(0, 2); /* where its shop is */ if (k.K.use !== 'garage') q.o.rec = { ...q.o.rec, ...recordOf(k) }; n++; }
  return n;
}
function tile(x, y) { const k = x + '/' + y, u = net.tiles[k]; if (!u) return null; let e = memo.get(k); if (!e) { memo.set(k, e = { d: null, late: false }); if (memo.size > 40) memo.delete(memo.keys().next().value); e.p = net.get(u).then(j => { e.d = j.homes || []; stats.tiles++; return true; }).catch(() => { stats.lost++; if (memo.get(k) === e) memo.delete(k); return false; }); } return e; }
let plugged = false;
export function plug() {
  if (plugged) return; plugged = true; const l = hooks.late;
  hooks.homes = { load: (x, y) => { const e = tile(x, y); return e && wait(e.p, 4000); }, give: (B, x, y, loc, E) => { const e = memo.get(x + '/' + y); if (!e) return 0; if (!e.d) { e.late = true; return 0; } const p = loc(e.d.flatMap(h => [h[0] * E / 4096, h[1] * E / 4096])), n = give(B, e.d.map((h, i) => [p[2 * i], p[2 * i + 1], h[2]])); stats.given += n; return n; } };
  hooks.late = (x, y) => { const e = memo.get(x + '/' + y); return Promise.all([l ? l(x, y) : false, e && e.late ? e.p.then(ok => { e.late = false; return ok; }) : false]).then(a => a[0] || a[1]); };
}
/** Does a file cover this place? For the credits */
export const covers = (lon, lat) => { const n = 2 ** 14, x = Math.floor((lon + 180) / 360 * n), y = Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n); return !!net.tiles[x + '/' + y]; };
