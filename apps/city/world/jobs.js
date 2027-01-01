// The jobs a mesh worker runs. Imported by worker.js and, when Workers are unavailable or ablated, by the main thread.
import { identifyG } from '../live/identity.js';
import { rebrand } from './brands.js';
import { drain, setLook, MIAMI, D, district, hash1, WorldData, buildCellPhysG, parseTile, tileBox, ringBox, resetRelief, surf } from './worlddata.js';
import { buildCellMeshG, buildFarG } from './mesher.js';
import { SPECIALS, placed } from './special/index.js';
import { make } from './special/models.js';
import { LiveSource } from '../live/tiles.js';
import { shapesReady } from '../live/shapes/worker.js'; // sets live/hooks.js
import { terrainReady } from '../live/ground/terrain.js'; // sets hooks.terrain
import { plug } from '../live/ground/places.js'; plug(); // fields, mapped trees, docks and fences travel with the building layer
import { plug as plugRecords } from '../live/records/index.js'; plugRecords(); // what the county knows about each house
import { painted } from '../live/paint/index.js'; // the lines really painted on the streets
import { plug as plugHomes } from '../live/homes/index.js'; plugHomes(); // what was read from photos of single houses ahead of time
import { hooks } from '../live/hooks.js';
import { unpack } from '../live/shapes/pack.js';
import { setBase, loadBin, loadJSON } from '../../../core/load.js';
import { slices, stats as work } from '../live/budget.js';
import { get, put, sign, REV as BUILD } from '../live/cache.js';

const inWorker = typeof WorkerGlobalScope !== 'undefined' && globalThis instanceof WorkerGlobalScope;
let lane = 'street', W, base, live = null, run = inWorker ? g => slices(lane, g) : drain; const behind = inWorker ? g => slices('detail', g) : g => run(g); // see live/budget.js
/** Give the main thread a sliced runner: setRunner(g => promise). Workers share two lanes with all other workers. */
export const setRunner = f => { run = f; if (W) W.run = f; };
export async function init(url, lv) {
  if (lv) { if (hooks.buildings && hooks.buildings !== patient) { layer = hooks.buildings; hooks.buildings = patient; } starting = !!(lv.start && layer && hooks.late); live = await new LiveSource(lv).init(); live.lazy = true; W = new WorldData({ tile: slowTile, run, keep: 16, solved: 4 }); /* a street corner where four tiles meet needs 16 and 4; a real tile holds 5 MB and more */ fell.clear(); better.clear(); made.clear(); resetRelief(); frame = [REV, lv.origin.join(), lv.tpl, lv.terrain === false ? 'flat' : ''].join('|'); if (lv.terrain === false) hooks.terrain = null; else await hooks.terrain?.init(lv.origin, live.big); return; }
  live = null; hooks.terrain = null; setLook(MIAMI); base = url; if (url) setBase(url); W = new WorldData({ read: loadBin, run }); W.index = new Set((await loadJSON('tiles/index.json')).tiles); await W.init(); }
// The building layer is large and can be slow. The first street is built from the plain map without asking for it (lv.start); go() then loads it,
// and any later tile waits PATIENCE at most. Tiles built without it are remembered here and read again once the layer is in.
const fell = new Map(), PATIENCE = 2500; let starting = false, layer = null; const patient = (x, y) => starting ? null : layer(x, y, PATIENCE); // 'x/y' -> 'hold' | 'wait' | 'ready'
const around = (x, y) => { const l = []; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) l.push((x + i) + '/' + (y + j)); return l; }, open = s => s === 'hold' || s === 'wait';
function follow(x, y) { const k = x + '/' + y, p = hooks.late(x, y); fell.set(k, 'wait'); p.then(ok => { if (ok) fell.set(k, 'ready'); else fell.delete(k); }, () => fell.delete(k)); return p; }
async function slowTile(x, y) { const held = starting, t = await live.tile(14, x, y); if (held) fell.set(x + '/' + y, 'hold'); else if (hooks.late) await Promise.race([follow(x, y), new Promise(r => setTimeout(r, 0))]).catch(() => {}); if (held && !starting) ask(x, y); return t; }
const ask = (x, y) => { x = +x; y = +y; if (fell.get(x + '/' + y) !== 'hold') return; fell.set(x + '/' + y, 'wait'); return Promise.resolve(layer(x, y, 20000)).then(f => f ? fell.set(x + '/' + y, 'ready') : follow(x, y)).catch(() => fell.delete(x + '/' + y)); };
/** The first street stands: load the building layer now, tiles nearest to x, y first, two at a time. */
export async function go(x, y) { if (!starting) return; starting = false; const l = [...fell].filter(e => e[1] === 'hold').map(e => e[0].split('/').map(Number)).filter(a => Math.max(Math.abs(a[0] - x), Math.abs(a[1] - y)) < 1.6).sort((a, b) => Math.hypot(a[0] - x, a[1] - y) - Math.hypot(b[0] - x, b[1] - y)); (async () => { while (l.length) await Promise.all(l.splice(0, 2).map(([i, j]) => ask(i, j))); })(); }
/** A garage or cottage that the laser scan makes much higher than it is wide, and than the map says, is a tree over its roof */
const HOMES = /^(garage|shed|house|row|flats|apartments)$/;
/** Known storeys tell it too: two of them do not reach thirteen metres. Then neither the scan nor the height on the map, which comes from a scan as well, is worth anything */
export function overgrown(q) {
  if (q.fac?.bare || q.shape?.loft || q.use && !HOMES.test(q.use.type) || q.A > 400 || q.mh > 1) return false; const n = q.o?.rec?.more ? 0 : q.o?.rec?.floors || q.o?.floors || 0, most = n * 4 + 4.4;
  if (n && Math.min(q.h, q.shape?.h ?? 99) > most) { q.h = n * 3.3 + 1.2; return true; }
  return !!q.shape && (n ? q.shape.h > most + 2 : q.A < 75 && q.shape.h > 9 && q.shape.h > q.h * 1.5 && q.shape.h > Math.sqrt(q.A) * 1.9);
}
/** What is as tall as a house is no garage. A row of narrow town houses whose height nobody mapped looks like garages from above; the scan shows how tall they stand. -> the use it has then, or null */
export function unshed(q) { const u = q.use0 || q.use, h = q.shape?.h || 0; return u?.type === 'garage' && u.source === 'guess' && q.A > 36 && !q.fac?.bare && h > 6.4 && h < 24 ? { type: u.att > .1 ? 'row' : 'house' } : null; }
/** Flats over a shop that no map knows about: the shop is there, only its name is not */
export function trading(q) { const at = q.o?.till; if (at && q.use && !q.use.shops?.length && /^(flats|apartments|row|house|)$/.test(q.use.type || '')) q.use = { ...q.use, type: 'shop', above: true, shops: [{ t: 'shop', name: '', x: at[0], z: at[1] }] }; }
/** A house that is written down has the height of its storeys until the scan says better */
export function standing(q) { const f = q.o?.fact; if (!f?.floors || q.shape || q.mh > 1 || f.K.use === 'garage') return; const r = q.rings[0]; let l = 1; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; l = Math.max(l, Math.hypot(r[j] - r[i], r[j + 1] - r[i + 1])); } const pitched = q.o.rec?.pitched, want = q.mh + (f.base ?? .8) + f.floors * (f.K.old ? 3.15 : 3) + (pitched ? .15 + Math.min(q.A / l, l) * .21 * .9 : .75); q.h = want; }
// A block waits for the tiles it touches and for no others: the street one starts on must not wait for a district two kilometres away.
const better = new Map(), made = new Map(); let turn = 0; /* when a tile got better, when a block was built here */ const touch = (cx, cy) => { const s = new Set(); for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) s.add((cx + a >> 3) + '/' + (cy + b >> 3)); return [...s]; };
/** Is the better version of what this block touches in? 1 yes: build it again, 0 not yet, -1 nothing to wait for */
export const late = async (cx, cy) => { const l = touch(cx, cy), s = l.map(k => fell.get(k)); return s.some(open) ? 0 : s.includes('ready') || l.some(k => better.get(k) > (made.get(cx + '/' + cy) ?? -1)) || !made.has(cx + '/' + cy) ? 1 : -1; };
const renew = (cx, cy) => { const l = touch(cx, cy); if (l.some(k => open(fell.get(k)))) return; for (const k of l) if (fell.get(k) === 'ready') { fell.delete(k); better.set(k, ++turn); W.raw.delete(k); for (const n of around(...k.split('/').map(Number))) W.done.delete(n); } };
const near = (a, b, m = 120) => a[0] < b[2] + m && a[2] > b[0] - m && a[1] < b[3] + m && a[3] > b[1] - m;
/** known: { shapes, roofs, types: { [building id]: ... }, trees } measured for this cell (API.md, Real data), or nothing */
export function cell(cx, cy, known, kind = 'street', have = null) { const p = queue.then(() => cellKept(cx, cy, known, kind, have)); queue = p.catch(() => {}); return p; }
// Finished cells stay on this device (live/cache.js), together with what was measured for them. Only in a built site: the hash in this script's name changes with
// every change of the code, so nothing made by an older version is ever shown. sig: what a mesh was made from; the same again is not built again.
let REV = BUILD, frame = ''; export const setRevision = r => { REV = r; };
const late2 = new Map(), whole = (x, y) => !starting && !around(x, y).some(k => fell.has(k)) && (!hooks.terrain || !hooks.terrain.host?.n && !hooks.terrain.flat?.size && !hooks.terrain.late), bytes = o => { let n = 2000; for (const b of transfers(o)) n += b.byteLength; return n; };
let flushing = null; const later = (k, v) => { late2.delete(k); late2.set(k, [v, Date.now()]); const go = async () => { flushing = null; for (const [q, [o, t]] of [...late2]) if (Date.now() - t > 12000 || late2.size > 40) { late2.delete(q); await put(q, o, bytes(o)); } if (late2.size) flushing ||= setTimeout(go, 5000); }; flushing ||= setTimeout(go, 5000); }; // the last of several versions is the one worth writing
/** Works out what each building of a tile is, once; whoever needs it waits for the same run. */
const named = (t, how) => t.naming ||= t.identify ? how(t.identify()) : live ? undefined : how(nameStoryG(t));
// The story's own map knows its businesses by category only. The same reading as for the rest of the world makes shops, hotels and homes of them
const SORT = { restaurant: 'restaurant', coffee: 'cafe', fastfood: 'fast_food', bar: 'bar', nightlife: 'bar', dessert: 'ice_cream', clothing: 'clothing_store', shop: 'shop', electronics: 'shop', beauty: ['shop', 'beauty'], laundry: 'laundry', pharmacy: 'pharmacy', bank: 'bank', post: ['post', 'post_office'], grocery: 'grocery', gallery: ['art_gallery', 'gallery'], gym: 'sports_centre', hotel: 'lodging', cinema: 'cinema', police: 'police', fire: 'fire_station', gas: ['fuel', 'fuel'], parking: ['parking', 'parking'], doctor: 'doctors', dentist: 'dentist', worship: 'place_of_worship', library: ['library', 'library'], museum: 'museum' };
const KIND = { house: 'house', apartments: 'apartments', commercial: 'commercial', retail: 'retail', hotel: 'hotel', office: 'office', church: 'church', school: 'school', hospital: 'hospital', civic: 'civic', parking: 'parking', industrial: 'industrial', garage: 'garage', warehouse: 'warehouse' };
export function* nameStoryG(t) {
  if (t.told) return; t.told = true; for (const q of t.buildings) q.o ||= { class: KIND[q.kind] || (/^(shed|roof|carport|shelter)$/.test(q.kind) ? 'roof' : '') };
  yield* identifyG(t.buildings, t.pois.filter(p => SORT[p.cat]).map(p => { const s = SORT[p.cat]; return { x: p.x, z: p.z, name: p.name || '', c: s[1].length > 1 ? s[0] : s, s: s[1].length > 1 ? s[1] : '' }; }), [], t.roads); for (const q of t.buildings) { const u = q.use; if (u?.type === 'office' && !u.name && q.h > 7.5 && q.A > 180 && q.mh < 1 && hash1(q.id * 5 + 3) < .7 && district(q.cx, q.cz) === D.DECO) { u.type = 'hotel'; } } /* in the old beach a house of several floors that nobody named is far more likely a hotel than an office */ rebrand(t.buildings);
}
export const nameStory = t => { for (const _ of nameStoryG(t)); };
/** Measured, but nothing found: the same as not measured, so no new mesh for it. (An empty list of trees does say something.) */
const useful = o => { if (!o) return null; let r = null; for (const f in o) { const v = o[f]; if (!v || (f === 'roofs' || f === 'types' || f === 'fronts') && !Object.keys(v).length) continue; (r ||= {})[f] = v; } return r; };
async function cellKept(cx, cy, known, kind, have) {
  known = useful(known);   const s = live ? sign(known || null) : '', x = cx >> 3, y = cy >> 3; const did = work.cells ||= { built: 0, again: 0, kept: 0, same: 0 }; if (have && have === s && ++did.same) return { same: true, sig: s }; const k = live && REV ? `mesh|${frame}|${cx}/${cy}` : '';
  if (k) { const e = late2.get(k)?.[0] || await get(k); if (e && (e.sig === s || !known)) { did.kept++; const r = late2.has(k) ? structuredClone(e) : e; return { ...r.r, soft: false, sig: r.sig, known: known ? undefined : r.known, ms: 0, kept: true }; } }
  lane = kind; if (have === null) did.built++; else did.again++; const r = await cellNow(cx, cy, known); if (live) r.sig = r.soft ? s + '~' : s; if (k && !r.soft && whole(x, y)) later(k, structuredClone({ sig: s, known, r: { phys: r.phys, mesh: r.mesh } })); return r;
}
let queue = Promise.resolve(); // one at a time: neighbouring cells share the tile's buildings, and each build writes its own measurements on them
async function cellNow(cx, cy, known) {
  if (!starting) for (const k of touch(cx, cy)) ask(...k.split('/')); renew(cx, cy); made.set(cx + '/' + cy, turn); const T = await W.tile(cx >> 3, cy >> 3), b = tileBox(17, cx, cy); if (hooks.terrain) await hooks.terrain.load([b[0] - 700, b[1] - 700, b[2] + 700, b[3] + 700]);
  for (const t of T.around) if (t === T.tile || near(t.box, b)) await named(t, run);
  const shapes = unpack(known?.shapes);
  for (const t of T.around) for (const q of t.buildings) if (q.box[0] < b[2] && q.box[2] > b[0] && q.box[1] < b[3] && q.box[3] > b[1]) { q.shape = shapes?.[q.id] || undefined; if (overgrown(q)) q.shape = undefined; standing(q); q.roof = known?.roofs?.[q.id] || 0; const u = known?.types?.[q.id] || unshed(q); if (u && !q.use0) q.use0 = q.use; if (q.use0) q.use = u ? { ...q.use0, ...u, source: 'data', why: 'measured' } : q.use0; trading(q); } T.known = known; T.paint = live ? await painted(cx >> 3, cy >> 3) : null;
  const t0 = performance.now(), phys = await run(buildCellPhysG(cx, cy, T)), mesh = await run(buildCellMeshG(phys, T)); return { phys, mesh, soft: touch(cx, cy).some(k => fell.has(k)), ms: performance.now() - t0 };
}
const read = async (z, x, y) => { const k = `${z}/${x}/${y}`; if (!W.index.has(k)) return parseTile(null, x, y, z); try { return parseTile(await loadBin(`tiles/${k}.bin`), x, y, z); } catch { return parseTile(null, x, y, z); } };
/** live only: one distant street-level tile (tall buildings first, then low ones as boxes), or the coarse ground out to the horizon */
export async function farLive(x, y, low) {
  const k = REV ? `far|${frame}|${x}/${y}/${low ? 1 : 0}` : '', e = k && await get(k); if (e) return e; const t = await W.rawTile(x, y); await named(t, behind); if (hooks.terrain) await hooks.terrain.load(t.box);
  const r = await behind(buildFarG([t], t.box, { low, tallFrom: 17 })); if (k && !fell.has(x + '/' + y) && whole(x, y)) later(k, structuredClone(r)); return r;
}
/** A building of its own kind (world/special), near or distant version, on its ground */
export async function special(id, near) { const e = SPECIALS.find(q => q.id === id), b = placed(e).box; if (hooks.terrain) await hooks.terrain.load([b[0] - 40, b[1] - 40, b[2] + 40, b[3] + 40]); return make(id, near, surf); }
export async function wide() { const t = live.wide; if (live.big) for (const q of t) for (const p of q.water) if (p.kind === 'river' && live.big.share(p.rings, p.box) > .6) p.kind = 'ocean'; /* these tiles were read before the big water was known */ const b = [1e9, 1e9, -1e9, -1e9]; for (const q of t) { b[0] = Math.min(b[0], q.box[0]); b[1] = Math.min(b[1], q.box[1]); b[2] = Math.max(b[2], q.box[2]); b[3] = Math.max(b[3], q.box[3]); } return run(buildFarG(t, b, { drop: .35 })); }
export async function far(x, y) { const js = []; for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) js.push(read(13, 2 * x + i, 2 * y + j)); return run(buildFarG(await Promise.all(js), tileBox(12, x, y))); }
export const farList = async () => [...W.index].filter(k => k.startsWith('12/')).map(k => k.split('/').slice(1).map(Number));

/** Water look-up map: R distance offshore /250 m, G closeness to a beach, B distance /2500 m, A signed shore distance. */
export const sea = async n => { if (live) return run(seaG(n, null, live.big)); const list = [...W.index].filter(k => k.startsWith('13/')).map(k => k.split('/').map(Number)); return run(seaG(n, await Promise.all(list.map(([z, x, y]) => read(z, x, y))))); };
function* seaG(n = 768, tiles, big) {
   const box = [1e9, 1e9, -1e9, -1e9]; for (const t of tiles || []) { box[0] = Math.min(box[0], t.box[0]); box[1] = Math.min(box[1], t.box[1]); box[2] = Math.max(box[2], t.box[2]); box[3] = Math.max(box[3], t.box[3]); }
  const S = big ? big.S : Math.max(box[2] - box[0], box[3] - box[1]) + 1200, x0 = big ? big.x0 : (box[0] + box[2] - S) / 2, z0 = big ? big.z0 : (box[1] + box[3] - S) / 2, px = S / n, land = new Uint8Array(n * n), beach = new Uint8Array(n * n);
  const fill = (rings, m, v) => { const q = ringBox(rings[0]), j0 = Math.max(0, Math.floor((q[1] - z0) / px)), j1 = Math.min(n, Math.ceil((q[3] - z0) / px)); for (let j = j0; j < j1; j++) { const z = z0 + (j + .5) * px, xs = []; for (const r of rings) for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) if ((r[i + 1] > z) !== (r[k + 1] > z)) xs.push(r[i] + (z - r[i + 1]) * (r[k] - r[i]) / (r[k + 1] - r[i + 1])); xs.sort((a, b) => a - b); for (let i = 0; i + 1 < xs.length; i += 2) for (let k = Math.max(0, Math.ceil((xs[i] - x0) / px - .5)), e = Math.min(n, Math.ceil((xs[i + 1] - x0) / px - .5)); k < e; k++) m[j * n + k] = v; } };
  if (big) for (let i = 0; i < land.length; i++) land[i] = big.m[i] ? 0 : 1; else for (const t of tiles) { yield; for (const p of t.earth) fill(p.rings, land, 1); for (const p of t.landuse) if (p.kind === 'beach') fill(p.rings, beach, 1); } // data ends at the box: treat the west edge as land
  if (!big) for (let j = 0; j < n; j++) { let k = 0; while (k < n && x0 + k * px < box[0] + px) land[j * n + k++] = 1; if (z0 + j * px < box[1] || z0 + j * px > box[3]) { const e = z0 + j * px < box[1] ? Math.ceil((box[1] - z0) / px) + 1 : Math.floor((box[3] - z0) / px) - 1; for (let i = 0; i < n; i++) land[j * n + i] = land[Math.min(n - 1, Math.max(0, e)) * n + i]; } }
  const edt = function* (m, want) { const INF = 1e9, d = new Float32Array(n * n), f = new Float32Array(n), v = new Int32Array(n), z = new Float32Array(n + 1); for (let i = 0; i < d.length; i++) d[i] = m[i] === want ? 0 : INF; const line = (get, set) => { for (let q = 0; q < n; q++) f[q] = get(q); let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF; for (let q = 1; q < n; q++) { let s; while ((s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k])) <= z[k] && k > 0) k--; if (s <= z[k]) { v[k] = q; continue; } k++; v[k] = q; z[k] = s; z[k + 1] = INF; } k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; set(q, (q - v[k]) ** 2 + f[v[k]]); } }; for (let x = 0; x < n; x++) { yield; line(q => d[q * n + x], (q, a) => { d[q * n + x] = a; }); } for (let y = 0; y < n; y++) { yield; line(q => d[y * n + q], (q, a) => { d[y * n + q] = a; }); } return d; };
  const dw = yield* edt(land, 1), dl = yield* edt(land, 0), db = yield* edt(beach, 1), o = new Uint8Array(n * n * 4), c = v => Math.max(0, Math.min(255, v * 255)); for (let i = 0; i < n * n; i++) { const w = Math.sqrt(dw[i]) * px, l = Math.sqrt(dl[i]) * px, b = Math.sqrt(db[i]) * px, s = Math.max(0, Math.min(1, (520 - b) / 420)); o[4 * i] = c((w - px * .5) / 250); o[4 * i + 1] = c(s * s * (3 - 2 * s)); o[4 * i + 2] = c(w / 2500); o[4 * i + 3] = c(.15 + (w > 0 ? w - px * .5 : px * .5 - l) / 250); }
  return { n, data: o, x0, z0, S };
}
export function transfers(o, out = new Set()) { if (o && typeof o === 'object') { if (ArrayBuffer.isView(o)) { if (o.byteLength) out.add(o.buffer); } else for (const k in o) transfers(o[k], out); } return out; }
