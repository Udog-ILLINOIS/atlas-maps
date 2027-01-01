// What is known about one real house, written down ahead of time (tools/bake-homes.mjs, live/homes): the kind of building from a shared list, and where its door, windows, bay and porch are.
// A fact is one short line:  kind storeys wall colour roof base flags | heading upper/ground | heading upper/ground ..
//   "gs 2 s cfc6b2 F 10 pc | 352 18s50n82B/22d55n82B"  greystone of two storeys, stone, flat roof, ground floor 1 m up, portico and cornice; its front looks 8 degrees west of north.
// A place is a percentage of that front from left to right as seen from the street, followed by what stands there. Houses that look alike share their kind and differ in nothing but this line. No three.js.
import { W } from './openings.js';

/** The kinds of buildings. type: how homes.js builds it, use: what it is for, old / late: which time it belongs to */
export const KINDS = {
  gs: { name: 'greystone', type: 'flat', use: 'flats', old: 1 }, '2f': { name: 'two-flat', type: 'flat', use: 'flats', old: 1 }, '3f': { name: 'three-flat', type: 'flat', use: 'flats', old: 1 }, '6f': { name: 'six-flat', type: 'block', use: 'apartments', old: 1 },
  cy: { name: 'courtyard building', type: 'block', use: 'apartments', old: 1 }, cb: { name: 'corner building with a shop', type: 'shop', use: 'flats', old: 1 }, mx: { name: 'flats over a shop', type: 'shop', use: 'flats', old: 1 }, wc: { name: "worker's cottage", type: 'cottage', use: 'house', old: 1 },
  fh: { name: 'frame house with a gable', type: 'cottage', use: 'house', old: 1 }, fq: { name: 'foursquare', type: 'cottage', use: 'house', old: 1 }, bg: { name: 'bungalow', type: 'bungalow', use: 'house', old: 1 }, sf: { name: 'single house', type: 'house', use: 'house' },
  nc: { name: 'new flats with balconies', type: 'new', use: 'flats', late: 1 }, nh: { name: 'new house', type: 'new', use: 'house', late: 1 }, tr: { name: 'town houses in a row', type: 'row', use: 'row' }, '4p': { name: 'four plus one', type: 'block', use: 'apartments' }, ab: { name: 'apartment block', type: 'block', use: 'apartments' }, sd: { name: 'side of a house', type: '', use: '' }, gr: { name: 'garage', type: '', use: 'garage' },
};
const WALLS = { b: 'brick', s: 'stone', w: 'siding', t: 'stucco' };
/** What can stand on a front: [metres wide, what is in the opening] */
export const THINGS = { s: [.95, W.SASH], n: [.68, W.SASH], p: [1.75, W.PAIR], w: [2.15, W.WIDE], t: [2.75, W.WIDE], q: [3.7, W.PAIR], B: [2.5, W.WIDE, 'bay'], c: [2.2, W.WIDE, 'bay'], k: [2.7, W.WIDE, 'deck'], a: [1.2, W.SASH], d: [1, W.DOOR], g: [2.5, W.DOOR], o: [.7, W.BLOCK] };
const LINE = /^(\S+) (\d+) ([bswt-]) ([0-9a-f]{6}|-) ([FGHXM-]) (\d+|-) (\S+)((?: \| \d+ [^|]*)*)$/, memo = new Map();
const list = s => [...s.matchAll(/(\d+)([a-zA-Z])/g)].filter(m => THINGS[m[2]]).map(m => [+m[1] / 100, m[2]]);
/** -> { kind, floors, wall, front, roof, base, fronts: [{ n: [x, z] the way it looks, up, low: [[share, letter]..] }], porch: '', 'P' open, 'E' glazed, 'p' over the door, cornice, arch, fence } or null */
export function parseFact(s) {
  let f = memo.get(s); if (f !== undefined) return f; const m = LINE.exec(s), K = m && KINDS[m[1]]; if (!K) { memo.set(s, null); return null; } const fl = m[7], hex = m[4] === '-' ? null : [0, 2, 4].map(i => parseInt(m[4].slice(i, i + 2), 16));
  f = { code: m[1], K, floors: +m[2] || 0, wall: WALLS[m[3]] || '', front: hex, roof: m[5] === '-' ? '' : m[5], base: m[6] === '-' ? null : +m[6] / 10, porch: /[PEp]/.exec(fl)?.[0] || '', cornice: fl.includes('C') ? 2 : fl.includes('c') ? 1 : 0, arch: fl.includes('r') ? 1 : 0, fence: fl.includes('f') ? 1 : fl.includes('n') ? 0 : null, frame: fl.includes('k') ? 'dark' : fl.includes('w') ? 'white' : '', guess: fl.includes('~'),
    fronts: m[8].split(' | ').slice(1).map(t => { const [h, r = ''] = t.trim().split(' '), a = +h * Math.PI / 180, [u, l = ''] = r.split('/'); return { n: [Math.sin(a), -Math.cos(a)], up: list(u), low: list(l) }; }) };
  if (memo.size > 6000) memo.clear(); memo.set(s, f); return f;
}
/** The same facts as a county record: what the other parts of the game already understand */
export const recordOf = f => { const o = {}; if (f.K.use && f.K.use !== 'garage') { o.kind = f.K.use === 'apartments' ? 'flats' : f.K.use; o.units = f.K.use === 'apartments' ? 7 : { '2f': 2, gs: 2, '3f': 3, nc: 3, cb: 3, mx: 3 }[f.code] || 1; } if (f.floors) { o.floors = f.floors; o.more = false; } if (f.wall) o.wall = f.wall; if (f.roof) o.pitched = !/[FM]/.test(f.roof); return o; };
/** The front of the house on which wall e lies: all walls that look the same way, as one line. -> { f, from, to } metres along that line seen from e's start, or null */
export function frontAt(fact, E, e) {
  let f = null, best = .94; for (const g of fact.fronts) { const d = g.n[0] * e.nx + g.n[1] * e.nz; if (d > best) { best = d; f = g; } } if (!f) return null; const ux = (e.cx - e.ax) / e.l, uz = (e.cz - e.az) / e.l; let a = 1e9, b = -1e9;
  for (const g of E) if (g.nx * e.nx + g.nz * e.nz > .97 && (g === e || g.face === e.face)) for (const [x, z] of [[g.ax, g.az], [g.cx, g.cz]]) { const m = (x - e.ax) * ux + (z - e.az) * uz; a = Math.min(a, m); b = Math.max(b, m); } return { f, from: a, to: b };
}
/** Is wall e a front with a door (or the one front there is)? A corner house seen from two streets can have two: then the usual rule decides */
export function leads(fact, e) { const D = fact.fronts.filter(f => f.low.some(x => x[1] === 'd')); return (D.length ? D : fact.fronts.slice(0, 1)).some(f => f.n[0] * e.nx + f.n[1] * e.nz > .94); }
/** Walls of the front the facts name, when the map found no street there (a deep garden, a street drawn elsewhere): they face the street all the same */
export function faceUp(fact, E) {
  const n = fact?.fronts[0]?.n; if (!n) return; const F = E.filter(e => e.nx * n[0] + e.nz * n[1] > .6), L = F.filter(e => e.nx * n[0] + e.nz * n[1] > .94); if (!L.length || L.some(e => e.face === 2)) return;
  const out = e => e.mx * n[0] + e.mz * n[1], far = Math.max(...L.map(out)); for (const e of F) if (out(e) > far - 3.5) e.face = 2;
}
/** Columns and doors of wall e from the facts, in metres from its start -> { C, door, decks, gates, known: true } or null. slim: the kind of window a plain opening gets */
export function layoutOf(fact, E, e, slim = W.SASH) {
  const t = fact && frontAt(fact, E, e); if (!t || !t.f.up.length && !t.f.low.length) return null; const L = t.to - t.from, C = [], door = [], decks = [], gates = [], k = Math.min(1.12, Math.max(.72, L / 7.5)), { up, low } = t.f, one = !up.length || !low.length;
  const put = (l, row) => { const In = l.map(([p, c]) => ({ m: t.to - p * L, c })).filter(x => x.m > -.2 && x.m < e.l + .2).sort((a, b) => a.m - b.m); In.forEach((x, i) => { const [w0, kind, sort] = THINGS[x.c], room = Math.min(i ? x.m - In[i - 1].m : 1e9, i + 1 < In.length ? In[i + 1].m - x.m : 1e9), w = Math.min(L > 15 ? w0 : w0 * k, room === 1e9 ? 1e9 : Math.max(room * .6, room - .25), e.l - .3); if (w < .35) return; const m = Math.min(e.l - w / 2 - .14, Math.max(w / 2 + .14, x.m));
    if (x.c === 'd') { if (row !== 'up') door.push(m); return; } if (x.c === 'g') { if (row !== 'up') gates.push([m, w]); return; } if (x.c === 'k') { decks.push([m, w, row]); return; }
    const o = { m, w, kind: kind === W.SASH ? slim : kind, ...(row === 'up' ? { top: 1 } : row === 'low' ? { low: 1 } : {}), ...(x.c === 'a' ? { arch: 2 } : {}) }; if (sort === 'bay') { const twin = C.find(c => c.bay && Math.abs(c.m - m) < 1); if (twin) { delete twin.top; twin.w = Math.max(twin.w, w); return; } o.bay = x.c === 'c' ? 2 : 1; } C.push(o); }); };
  if (one) put(up.length ? up : low, ''); else { put(up, 'up'); put(low, 'low'); } return { C, door, decks, gates, known: true };
}
