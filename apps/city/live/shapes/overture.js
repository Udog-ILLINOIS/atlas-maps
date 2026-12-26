// Overture Maps buildings (footprints, parts, heights, class, names) streamed from the public PMTiles archive, one z14 tile at a time,
// as features in the form live/tiles.js already understands. Any failure returns null and the map falls back to its own buildings.
import { decodeTileG } from '../../../../core/mvt.js';
import { PMTiles } from './pmtiles.js';
import { once } from '../cache.js';
import { slices } from '../budget.js';
/** whose work this is, see budget.js */
export const lane = { kind: 'street' };

const HOST = 'https://overturemaps-extras-us-west-2.s3.amazonaws.com', KNOWN = '2026-12-16.0', FLOOR = 3.3;
export const ATTRIBUTION = '© OpenStreetMap contributors, Overture Maps Foundation (ODbL)';
const wait = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('timeout')), ms); })]).finally(() => clearTimeout(t)); };
const range = (url, o, l) => once(`range|${url}|${o}|${l}`, () => fetchRange(url, o, l)), fetchRange = async (url, o, l) => { const r = await fetch(url, { headers: { Range: `bytes=${o}-${o + l - 1}` }, credentials: 'omit', signal: AbortSignal.timeout(40000) }); if (r.status !== 206 && r.status !== 200) throw new Error('HTTP ' + r.status); if (r.status === 200 && +r.headers.get('content-length') > l * 4) { r.body?.cancel(); throw new Error('no range support'); } return new Uint8Array(await r.arrayBuffer()); };

/** Releases live about 60 days, so the newest is looked up in the bucket's own listing; the date we know is only the second choice. */
export async function release(getText = async u => (await fetch(u, { credentials: 'omit' })).text()) {
  try { const s = await wait(getText(`${HOST}/?list-type=2&prefix=tiles/&delimiter=/`), 5000), L = [...s.matchAll(/<Prefix>tiles\/(\d{4}-\d\d-\d\d\.\d+)\/<\/Prefix>/g)].map(m => m[1]).sort((a, b) => a.slice(0, 10).localeCompare(b.slice(0, 10)) || parseInt(a.slice(11)) - parseInt(b.slice(11))); if (L.length) return L.reverse(); } catch { /* use the known one */ }
  return [KNOWN];
}
const inside = (R, x, y) => { let c = false; for (const p of R) for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
let opening = null, dead = 0; const memo = new Map();
export const source = { range, release }; // replaced in tests
// The release we know opens without asking first (one round trip less); when it has expired the newest listed one is used.
const open = () => opening ||= (async () => { let err; const tried = new Set(); for (const list of [async () => [KNOWN], source.release]) for (const r of (await list()).slice(0, 3)) { if (tried.has(r)) continue; tried.add(r); const p = new PMTiles(`${HOST}/tiles/${r}/buildings.pmtiles`, source.range); try { await p.open(); p.release = r; return p; } catch (e) { err = e; } } throw err; })().catch(e => { opening = null; throw e; });
export const archive = () => open();

const num = v => v === undefined || v === null || v === '' || !isFinite(+v) ? undefined : +v, hex = s => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s) ? s : typeof s === 'string' && /^#[0-9a-f]{3}$/i.test(s) ? '#' + [...s.slice(1)].map(c => c + c).join('') : undefined;
/** Decoded archive tile -> [{ type: 3, geom, props: { render_height, render_min_height, colour, hide_3d, o } }], geometry in 0..4096. */
export const features = L => { const g = featuresG(L); let r; while (!(r = g.next()).done); return r.value; };
export function* featuresG(L) {
  const out = [], B = L.building?.features || [], P = L.building_part?.features || [], k = 4096 / (L.building?.extent || L.building_part?.extent || 4096), ps = new Map();
  for (const f of P) { if (f.type !== 3 || f.props.is_underground) continue; const c = ps.get(f.props.building_id); if (c) c.push(f); else ps.set(f.props.building_id, [f]); }
  const area = g => { let s = 0; for (const r of g) { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; s += a / 2; } return Math.abs(s); };
  const bottom = f => num(f.props.min_height) ?? (num(f.props.min_floor) || 0) * FLOOR, top = f => num(f.props.height) ?? (num(f.props.num_floors) || 0) * FLOOR, touch = (a, b) => { const one = (p, q) => { for (let i = 0; i < p.length; i += 2) if (inside(q, p[i], p[i + 1])) return true; let x = 0, y = 0; for (let i = 0; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; } return inside(q, x * 2 / p.length, y * 2 / p.length); }; return one(a.geom[0], b.geom) || one(b.geom[0], a.geom); };
  /** A part drawn in mid-air with nothing below it (the mapper left the middle out) comes down to what is there. */
  const rest = (p, m, parts, whole, props) => { let under = 0; for (const q of whole ? [whole, ...parts] : parts) { if (q === p || !touch(p, q)) continue; const t = top(q); if (bottom(q) < m + 1.5 && t > m - 1.5) return; if (t < m) under = Math.max(under, t); } props.render_min_height = under; props.o.loose = true; };
  const conv = (f, parent, hide) => {
    const p = f.props, q = parent?.props, fl = num(p.num_floors), mf = num(p.min_floor), h0 = num(p.height), h = h0 === undefined || fl && (h0 < fl * 2.1 || h0 > 40 && h0 > fl * 12) /* a storey count beats a height that cannot be */ ? fl ? fl * FLOOR + .6 : h0 : h0, mh = num(p.min_height) ?? (mf ? mf * FLOOR : 0), g = k === 1 ? f.geom : f.geom.map(r => Array.from(r, v => v * k));
    const props = { o: { uid: p.id, parent: q?.id, bid: q?.id || p.id, name: p['@name'] || q?.['@name'] || '', class: p.class || q?.class || '', subtype: p.subtype || q?.subtype || '', floors: fl, h: h0, mapH: h !== undefined, src: p['@height_source'], roof: p.roof_shape ? { shape: p.roof_shape, h: num(p.roof_height), dir: num(p.roof_direction), across: p.roof_orientation === 'across', colour: hex(p.roof_color), material: p.roof_material } : p.roof_color ? { colour: hex(p.roof_color), material: p.roof_material } : null, material: p.facade_material || q?.facade_material } };
    const c = hex(p.facade_color) || hex(q?.facade_color); if (c) props.colour = c; if (h !== undefined) props.render_height = h; if (mh) props.render_min_height = Math.min(mh, h ?? 1e9); if (hide) props.hide_3d = true; return { type: 3, geom: g, props };
  };
  let step = 0; for (const f of B) { if (!(++step & 31)) yield;
    if (f.type !== 3 || f.props.is_underground) continue; const parts = ps.get(f.props.id); let hide = false;
    // parts replace the whole when they stand on the ground and cover it; loose parts (a scoreboard on a stand) are added to it
    if (parts) { let low = 0, all = 0; const A = area(f.geom); for (const p of parts) { const a = area(p.geom); all += a; if (bottom(p) < 5) low += a; } hide = low > A * .7 || low > A * .35 && all > A * .9; if (hide) { const top = Math.max(...parts.map(p => num(p.props.height) ?? 0)); for (const p of parts) if (num(p.props.height) === undefined && !num(p.props.num_floors) && !top && num(f.props.height)) p.props.height = f.props.height; } for (const p of parts) if (hide || num(p.props.height) || num(p.props.num_floors)) { const o = conv(p, f), m = bottom(p); if (m > 2) rest(p, m, parts, hide ? null : f, o.props); out.push(o); } }
    if (!hide) out.push(conv(f));
  }
  return out;
}
/** asked: tiles wanted, fallback: answered null because the archive was slow or failing, late: of those, arrived afterwards, lost: given up */
export const stats = { asked: 0, fallback: 0, late: 0, lost: 0 };
export const retry = { waits: [500, 3000, 8000, 20000, 45000] }; // ms before each further try
const pause = ms => new Promise(r => { setTimeout(r, ms).unref?.(); });
/** One tile until it is here; `fail` hears about every failed try. */
async function load(x, y, fail) {
  for (let i = 0; ; i++) try { const a = await open(), u = await a.tile(14, x, y); if (!u) return []; const L = await slices(lane.kind, decodeTileG(u)); return await slices(lane.kind, featuresG(L)); } catch (e) { fail(i); if (i >= retry.waits.length) throw e; await pause(retry.waits[i]); }
}
/** Tiles that came in time are read once and then live on as the world's own objects: only the newest stays here as well (3 MB each). */
const trim = () => { const l = [...memo].filter(([, e]) => e.here && !e.given); for (const [k] of l.slice(0, -1)) memo.delete(k); };
/** Buildings of one z14 tile, or null when there are none or the archive does not answer within ms. Never throws. A slow tile is still fetched: see late(). */
export function overtureTile(x, y, ms = 12000) {
  const k = x + '/' + y; let e = memo.get(k);
  if (!e) {
    e = { given: false, late: null }; stats.asked++; let no; const bad = new Promise((_, n) => { no = n; }); bad.catch(() => {});
    // two failures in a row: the world is drawn without, now
    const all = load(x, y, i => { if (i >= 1) { dead = Date.now() + 20000; no(new Error('unreachable')); } }), keep = () => { memo.delete(k); memo.set(k, e); if (memo.size > 24) memo.delete(memo.keys().next().value); trim(); };
    const got = all.then(f => { dead = 0; e.here = true; if (!e.given) setTimeout(trim, 0); e.p = Promise.resolve(f.length ? f : null); if (e.given) { stats.late++; keep(); } return f; });
    e.late = got.then(f => e.given && f.length > 0, () => { if (e.given) stats.lost++; if (memo.get(k) === e) memo.delete(k); return false; });
    e.p = wait(Promise.race([got, bad]), dead > Date.now() ? Math.min(ms, 1500) : ms).then(f => f.length ? f : null, () => { e.given = true; stats.fallback++; return null; });
    keep();
  }
  return e.p;
}
/** The tile was answered with null for lack of time and has not arrived since. */
export const missing = (x, y) => { const e = memo.get(x + '/' + y); return !!e && e.given && !e.here; };
/** -> true once real buildings arrived for a tile that overtureTile had answered with null for lack of time; false when nothing will change. */
export function late(x, y) { const e = memo.get(x + '/' + y); return e ? e.late : Promise.resolve(false); }
