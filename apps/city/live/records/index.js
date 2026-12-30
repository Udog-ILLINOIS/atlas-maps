// What public records say about single buildings: homes or flats, floors, walls, roof, year. Rides on the building layer: every footprint gets the
// record of the lot it stands on as props.o.rec, before the tile is read. A place without a supplier, or a slow one, is drawn as before.
import { hooks } from '../hooks.js';
import { once } from '../cache.js';
import { cook } from './cook.js';

/** A supplier: { id, attribution, link, near(lon, lat), load(box, ask) -> [[lon, lat, record]] }. More counties and cities go here. */
export const SUPPLIERS = [cook];
export const supplier = (lon, lat) => SUPPLIERS.find(s => s.near(lon, lat)) || null;
const lonOf = (x, n) => x / n * 360 - 180, latOf = (y, n) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI;
export const stats = { asked: 0, tiles: 0, lost: 0, given: 0 };
export const net = { ask: async u => { stats.asked++; const r = await fetch(u, { credentials: 'omit', signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); } }; // replaced in tests
const wait = (p, ms) => Promise.race([p, new Promise(r => { setTimeout(r, ms, null).unref?.(); })]), MONTH = 'v1';

const inRing = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < (r[j] - r[i]) * (y - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
const reach = (r, x, y) => { let d = 1e9; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const ax = r[j], ay = r[j + 1], bx = r[i] - ax, by = r[i + 1] - ay, t = Math.max(0, Math.min(1, ((x - ax) * bx + (y - ay) * by) / (bx * bx + by * by || 1))); d = Math.min(d, Math.hypot(ax + bx * t - x, ay + by * t - y)); } return d; };
const areaOf = r => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return Math.abs(a / 2); };
/** Several lots under one roof: a row, or flats when their homes are flats */
export function merge(l) {
  if (l.length === 1) return l[0]; const o = { ...l[0] }, most = k => { const n = new Map(); for (const r of l) if (r[k] !== undefined) n.set(r[k], (n.get(r[k]) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0]; };
  for (const k of ['wall', 'pitched', 'floors', 'year']) { const v = most(k); if (v === undefined) delete o[k]; else o[k] = v; } o.units = l.reduce((a, r) => a + (r.units || 0), 0); o.kind = l.some(r => r.kind === 'flats') ? 'flats' : 'row'; o.lots = l.length; return o;
}
/** Gives each lot's record to the footprint it belongs to: the one its middle lies in, else the largest within 14 m; garden sheds and garages get none.
 *  recs: [[x, y, record]] in tile units 0..4096, m: metres per unit. -> how many buildings got one */
export function attach(fs, recs, m) {
  const S = 128, G = new Map(), got = new Map(), small = 45 / m / m, far = 14 / m; for (const f of fs) { const r = f.geom?.[0], o = f.props?.o; if (!r || !o || o.parent) continue; const A = areaOf(r); if (A < small) continue; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); y0 = Math.min(y0, r[i + 1]); y1 = Math.max(y1, r[i + 1]); } const b = { f, r, A, x0, y0, x1, y1 }; for (let i = Math.floor(x0 / S); i <= Math.floor(x1 / S); i++) for (let j = Math.floor(y0 / S); j <= Math.floor(y1 / S); j++) { const k = i * 4096 + j, c = G.get(k); if (c) c.push(b); else G.set(k, [b]); } }
  for (const [x, y, rec] of recs) {
    let best = null, bv = 0; const seen = new Set(); for (const i of [-far, far]) for (const j of [-far, far]) for (const b of G.get(Math.floor((x + i) / S) * 4096 + Math.floor((y + j) / S)) || []) { if (seen.has(b)) continue; seen.add(b); if (x < b.x0 - far || x > b.x1 + far || y < b.y0 - far || y > b.y1 + far) continue; const d = inRing(b.r, x, y) ? 0 : reach(b.r, x, y), v = d === 0 ? 1e12 + b.A : d < far ? b.A * (1 - d / far) : 0; if (v > bv) { bv = v; best = b; } }
    if (best) { const l = got.get(best.f); if (l) l.push(rec); else got.set(best.f, [rec]); }
  }
  for (const [f, l] of got) f.props.o.rec = merge(l); return got.size;
}

const memo = new Map();
function tile(x, y) {
  const k = x + '/' + y; let e = memo.get(k); if (e) return e; const n = 2 ** 14, lat = latOf(y + .5, n), s = supplier(lonOf(x + .5, n), lat); if (!s) return null; e = { d: null, given: false }; memo.set(k, e); if (memo.size > 40) memo.delete(memo.keys().next().value);
  e.p = once(`records|${MONTH}|${s.id}|${k}`, async () => { const l = await s.load([lonOf(x, n), latOf(y + 1, n), lonOf(x + 1, n), latOf(y, n)], net.ask); const Y = v => (1 - Math.asinh(Math.tan(v * Math.PI / 180)) / Math.PI) / 2 * n; return new TextEncoder().encode(JSON.stringify(l.map(([a, b, r]) => [Math.round(((a + 180) / 360 * n - x) * 4096), Math.round((Y(b) - y) * 4096), r]))); })
    .then(u => { e.d = u ? JSON.parse(new TextDecoder().decode(u)) : []; e.m = Math.PI * 2 * 6378137 / n / 4096 * Math.cos(lat * Math.PI / 180); stats.tiles++; return e.d.length > 0; }).catch(() => { stats.lost++; if (memo.get(k) === e) memo.delete(k); return false; }); return e;
}
let plugged = false;
/** Goes round whatever supplies footprints: asks at the same time, waits a moment, and has the tile read again when the records come late. */
export function plug() {
  if (plugged) return; plugged = true; const b = hooks.buildings, l = hooks.late;
  hooks.buildings = async (x, y, ms = 12000) => { const e = tile(x, y), [f] = await Promise.all([b ? b(x, y, ms) : null, e && wait(e.p, Math.min(ms, 2000))]); if (f && e) { if (e.d) stats.given += attach(f, e.d, e.m); else e.given = true; } return f; };
  hooks.late = (x, y) => { const e = memo.get(x + '/' + y); return Promise.all([l ? l(x, y) : false, e && e.given ? e.p.then(ok => { e.given = false; return ok; }) : false]).then(a => a[0] || a[1]); };
}
