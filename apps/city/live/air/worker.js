// Fetches one 512 px piece of aerial photo at a time (one tile of zoom z), decodes it and makes the smaller copies, so that the page only has to hand it to the graphics card.
import { airAt, mips, stock } from './sources.js';
import { courts } from './courts.js';
import { read, sharpen } from './read.js';
import { stones, FORM } from './stones.js';
import { unsqueeze, WHAT } from '../../world/what.js';
/** What lies where, block by block as the world was built: key -> { box, n, a } */
const blocks = new Map();
/** Asks the blocks about the spot under a pixel. at: [x, z of the corner, metres a pixel in x, in z] */
const asker = ([X, Z, mx, mz]) => { let b = null; return (px, py) => { const x = X + px * mx, z = Z + py * mz; if (!b || x < b.box[0] || x >= b.box[2] || z < b.box[1] || z >= b.box[3]) { b = null; for (const q of blocks.values()) if (x >= q.box[0] && x < q.box[2] && z >= q.box[1] && z < q.box[3]) { b = q; break; } if (!b) return 0; } return b.a[Math.min(b.n - 1, (z - b.box[1]) / (b.box[3] - b.box[1]) * b.n | 0) * b.n + Math.min(b.n - 1, (x - b.box[0]) / (b.box[2] - b.box[0]) * b.n | 0)]; }; };
let q = [], n = 0; const on = new Set(), id = t => t.z + '/' + t.x + '/' + t.y; const bad = new Map(), canvas = new OffscreenCanvas(512, 512), g = canvas.getContext('2d', { willReadFrequently: true });
const same = stock(), asked = new Map(); // before a source is trusted, one tile a little way off is read too: a notice then shows as a repeat from the first tile on
const bitmap = async u => { for (let i = 0; ; i++) try { const r = await fetch(u, { credentials: 'omit' }); if (r.status === 404 || r.status === 400 || r.status === 204) return null; if (!r.ok) throw new Error('HTTP ' + r.status); const blob = await r.blob(); if (same(new Uint8Array(await blob.arrayBuffer()), u)) return null; return await createImageBitmap(blob, { colorSpaceConversion: 'none' }); } catch (e) { if (i > 0) throw e; await new Promise(r => setTimeout(r, 700)); } };
/** The photo itself: { id, d: rgba 512 x 512 } or null */
async function photo({ z, x, y, lon, lat }) {
  for (const s of airAt(lon, lat)) {
    if ((bad.get(s.id) || 0) > 3 || z > s.z) continue; let L;
    if (!asked.has(s.id)) asked.set(s.id, bitmap(s.url(z, x + 9, y + 9)).then(b => b?.close(), () => 0)); await asked.get(s.id);
    try { L = s.cut || z >= s.z ? [[await bitmap(s.url(z, x, y)), 0, 0, 512]] : await Promise.all([0, 1, 2, 3].map(async i => [await bitmap(s.url(z + 1, x * 2 + (i & 1), y * 2 + (i >> 1))), (i & 1) * 256, (i >> 1) * 256, 256])); bad.set(s.id, 0); } catch { bad.set(s.id, (bad.get(s.id) || 0) + 1); continue; }
    if (L.some(e => !e[0])) continue; for (const [b, px, py, w] of L) { g.drawImage(b, px, py, w, w); b.close(); } const d = new Uint8Array(g.getImageData(0, 0, 512, 512).data.buffer); let e = 0, k = 0; for (let i = 0; i < d.length; i += 4 * 97) { const m = d[i] + d[i + 1] + d[i + 2]; k++; if (m > 755 || m < 5) e++; } if (e > k * .4) continue; // the photo ends here: white or black
    return { id: s.id, d };
  } return null;
}
// The wide pieces are read, each with a strip of its neighbours so that a surface goes on across the edge; the sharp ones take that same reading and add finer lines. So near and far never disagree.
const EDGE = 40, photos = new Map(), reads = new Map(), refs = {}, near8 = (x, y) => { const o = []; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (a || b) o.push([a, b, (x + a) + '/' + (y + b)]); return o; }, keep = (m, n) => { while (m.size > n) m.delete(m.keys().next().value); };
function wide(t, p) {
  const n = 512 + 2 * EDGE, big = new Uint8Array(n * n * 4), put = (d, ox, oy) => { for (let y = Math.max(0, -oy); y < 512 && y + oy < n; y++) { const a = Math.max(0, -ox), e = Math.min(512, n - ox); if (e > a) big.set(d.subarray((y * 512 + a) * 4, (y * 512 + e) * 4), ((y + oy) * n + a + ox) * 4); } }; put(p.d, EDGE, EDGE); const had = new Set(), at = [t.at[0] - EDGE * t.at[2], t.at[1] - EDGE * t.at[3], t.at[2], t.at[3]], ask = asker(at), ask0 = ask;
  for (const [a, b, k] of near8(t.x, t.y)) { const q = photos.get(k); if (q?.d) { put(q.d, EDGE + a * 512, EDGE + b * 512); had.add(k); } }
  const out = (x, y) => (x < EDGE && !had.has((t.x - 1) + '/' + t.y)) || (x >= n - EDGE && !had.has((t.x + 1) + '/' + t.y)) || (y < EDGE && !had.has(t.x + '/' + (t.y - 1))) || (y >= n - EDGE && !had.has(t.x + '/' + (t.y + 1))); // no photo beyond: as good as a roof
  const r = read(big, n, at[2], (x, y) => out(x, y) ? 1 : ask(x, y), refs[p.id]); refs[p.id] = r.ref; reads.set(t.x + '/' + t.y, { grid: r.grid, at, ref: r.ref, id: p.id }); keep(reads, 24);
  const px = new Uint8Array(512 * 512 * 4); for (let y = 0; y < 512; y++) px.set(r.px.subarray(((y + EDGE) * n + EDGE) * 4, ((y + EDGE) * n + EDGE + 512) * 4), y * 2048);
  const T = []; for (const q of r.things) { const x = q.x - EDGE, y = q.y - EDGE; if (x < 0 || y < 0 || x >= 512 || y >= 512) continue; T.push(at[0] + q.x * at[2], at[1] + q.y * at[3], q.a, q.L, q.W, q.r, q.g, q.b, q.on, q.A); } return { id: p.id, m: mips(px, 512, 7), things: T, stones: graves(t, p, ask0, r.ref.cast) };
}
/** Burial ground is looked at closer: one piece as sharp as the source has it, for the stones and their shadows */
const yard = t => { if (!t.at) return false; const ask = asker(t.at); let c = 0; for (let y = 8; y < 512; y += 16) for (let x = 8; x < 512; x += 16) if (ask(x, y) & WHAT.GRAVES) c++; return c > 6; };
async function close(t) { for (const s of airAt(t.lon, t.lat)) { if (s.z < 20 && !s.cut || s.z < 19 || (bad.get(s.id) || 0) > 3) continue; const d = s.cut ? 1 : 2 ** (s.z - 18), n = s.cut ? 1536 : 256 * d; try { const L = await Promise.all(Array.from({ length: d * d }, (_, i) => bitmap(s.cut ? s.url(18, t.x, t.y, n) : s.url(s.z, t.x * d + i % d, t.y * d + (i / d | 0))))); if (L.some(b => !b)) { L.forEach(b => b?.close()); continue; } const c = new OffscreenCanvas(n, n).getContext('2d', { willReadFrequently: true }); L.forEach((b, i) => { c.drawImage(b, i % d * 256, (i / d | 0) * 256, n / d, n / d); b.close(); }); return { id: s.id, n, d: new Uint8Array(c.getImageData(0, 0, n, n).data.buffer) }; } catch { /* the wide photo still serves */ } } return null; }
const suns = {};
/** The stones of a piece, flat records (live/air/stones.js REC) in metres; null where no photo is sharp enough and the rows are made up */
function graves(t, p, ask, cast) {
  const q = p.near; if (!q) return null; const E = 20, k = q.n / 512, e = Math.round(E * k), n = q.n + 2 * e, big = new Uint8Array(n * n * 4); for (let y = 0; y < q.n; y++) big.set(q.d.subarray(y * q.n * 4, (y + 1) * q.n * 4), ((y + e) * n + e) * 4);
  for (const [a, b, id] of near8(t.x, t.y)) { const o = photos.get(id); if (!o?.d) continue; for (let y = b < 0 ? 0 : b ? n - e : e; y < (b < 0 ? e : b ? n : n - e); y++) for (let x = a < 0 ? 0 : a ? n - e : e; x < (a < 0 ? e : a ? n : n - e); x++) { const u = Math.floor((x - e) / k) - a * 512, v = Math.floor((y - e) / k) - b * 512, i = (Math.min(511, Math.max(0, v)) * 512 + Math.min(511, Math.max(0, u))) * 4, j = (y * n + x) * 4; big[j] = o.d[i]; big[j + 1] = o.d[i + 1]; big[j + 2] = o.d[i + 2]; } } // a strip of the neighbours, so that a shadow goes on across the edge
  const S = stones(big, n, t.at[2] / k, (x, y) => ask((x - e) / k + EDGE, (y - e) / k + EDGE) & WHAT.GRAVES, { lat: t.lat, cast, mem: suns[q.id], margin: e }); suns[q.id] = S.mem; const X = x => +(t.at[0] + (x - e) / k * t.at[2]).toFixed(2), Z = y => +(t.at[1] + (y - e) / k * t.at[3]).toFixed(2), r2 = v => +v.toFixed(2);
  return [...S.list.flatMap(s => [X(s.x), Z(s.y), r2(s.a), r2(s.L), r2(s.W), r2(s.H), s.form, s.r | 0, s.g | 0, s.b | 0]), ...S.unseen.flatMap(u => [X(u[0]), Z(u[1]), 0, 4, 4, 0, FORM.UNSEEN, 0, 0, 0])];
}
function sharp(t, p) { const h = mips(p.d, 512, 2)[1]; half.set(t.x + '/' + t.y, h); keep(half, 40); const q = reads.get((t.x >> 2) + '/' + (t.y >> 2)); if (!q) return null; return { id: p.id, m: mips(sharpen(p.d, 512, t.at[2], asker(t.at), q.grid, t.at[0] - q.at[0], t.at[1] - q.at[1], q.ref), 512, 7) }; }
/** Half-size copies of the near pieces, put together to look for painted courts once a whole ring of 4 x 4 is there. */
const half = new Map(); let look = null, done = null;
function search() {
  const r = look; if (!r || done && Math.max(Math.abs(done[0] - r[0]), Math.abs(done[1] - r[1])) < 2) return; const D = []; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const d = half.get((r[0] + i) + '/' + (r[1] + j)); if (!d) return; D.push(d); } done = r;
  const px = new Uint8Array(1024 * 1024 * 4); D.forEach((d, k) => { const x = (k & 3) * 256, y = (k >> 2) * 256; for (let j = 0; j < 256; j++) px.set(d.subarray(j * 1024, j * 1024 + 1024), ((y + j) * 1024 + x) * 4); });
  const L = courts(px, 1024, 40075016.7 * Math.cos(r[2] / 57.29578) / 2 ** 28).filter(c => !c.none).map(c => ({ x: (r[0] + c.x / 256) / 2 ** 20, y: (r[1] + c.y / 256) / 2 ** 20, ux: c.ux, uy: c.uy, L: c.L })); if (L.length) postMessage({ courts: L });
}
/** What is ready to be read: a wide piece once the neighbours that were asked for have come, a sharp one once the wide one under it is read */
const wait = new Map(); let turn = 0;
const send = (t, r) => { wait.delete(id(t)); on.delete(id(t)); postMessage({ z: t.z, x: t.x, y: t.y, ...(r || { none: true }) }, r ? r.m.map(a => a.buffer) : []); };
function readOne() { turn = 0; let left = false; for (const [k, { t, p }] of wait) { if (t.z === 18) { if (near8(t.x, t.y).some(q => on.has('18/' + q[2]) && !photos.has(q[2]))) { left = true; continue; } send(t, wide(t, p)); } else { if (!reads.has((t.x >> 2) + '/' + (t.y >> 2))) { const w = '18/' + (t.x >> 2) + '/' + (t.y >> 2); if (on.has(w)) left = true; else { wait.delete(k); on.delete(k); } /* asked for again later */ continue; } const r = sharp(t, p); if (!r) continue; send(t, r); } if (wait.size) turn = setTimeout(readOne, 0); else if (!n && !q.length) search(); return; } void left; if (!wait.size && !n && !q.length) search(); }
const soon = () => { if (!turn) turn = setTimeout(readOne, 0); };
async function go() { while (n < 4 && q.length) { const t = q.shift(), k = id(t); if (on.has(k)) continue; on.add(k); const had = t.z === 18 && photos.get(t.x + '/' + t.y); if (had) { if (had.d && t.at && !had.near && !had.tried && yard(t)) { had.tried = true; n++; close(t).then(q => { had.near = q; n--; wait.set(k, { t, p: had }); soon(); go(); }); continue; } if (had.d && t.at) wait.set(k, { t, p: had }); else send(t, null); soon(); continue; } n++;
  photo(t).catch(() => null).then(async p => { if (p && t.z === 18 && yard(t)) { p.tried = true; p.near = await close(t); } return p; }).then(p => { n--; if (t.z === 18) { photos.set(t.x + '/' + t.y, p || {}); keep(photos, 30); } if (!p) send(t, null); else if (!t.at) { if (t.z === 20) { half.set(t.x + '/' + t.y, mips(p.d, 512, 2)[1]); keep(half, 40); } send(t, { id: p.id, m: mips(p.d, 512, 7) }); } else wait.set(k, { t, p }); soon(); go(); }); } }
onmessage = ({ data }) => { for (const [k, box, r] of data.blocks || []) { if (!r) blocks.delete(k); else { const n = Math.round((box[2] - box[0]) / .5); blocks.set(k, { box, n, a: unsqueeze(r, n) }); } } if (!data.want) return; q = data.want; look = data.ring || look; go(); if (!n && !q.length) search(); }; // the newest list replaces what has not begun
