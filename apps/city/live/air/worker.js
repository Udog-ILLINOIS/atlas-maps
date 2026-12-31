// Fetches one 512 px piece of aerial photo at a time (one tile of zoom z), decodes it and makes the smaller copies, so that the page only has to hand it to the graphics card.
import { airAt, mips, stock } from './sources.js';
import { courts } from './courts.js';
let q = [], n = 0; const on = new Set(), id = t => t.z + '/' + t.x + '/' + t.y; const bad = new Map(), canvas = new OffscreenCanvas(512, 512), g = canvas.getContext('2d', { willReadFrequently: true });
const same = stock(), asked = new Map(); // before a source is trusted, one tile a little way off is read too: a notice then shows as a repeat from the first tile on
const bitmap = async u => { for (let i = 0; ; i++) try { const r = await fetch(u, { credentials: 'omit' }); if (r.status === 404 || r.status === 400 || r.status === 204) return null; if (!r.ok) throw new Error('HTTP ' + r.status); const blob = await r.blob(); if (same(new Uint8Array(await blob.arrayBuffer()), u)) return null; return await createImageBitmap(blob, { colorSpaceConversion: 'none' }); } catch (e) { if (i > 0) throw e; await new Promise(r => setTimeout(r, 700)); } };
async function piece({ z, x, y, lon, lat }) {
  for (const s of airAt(lon, lat)) {
    if ((bad.get(s.id) || 0) > 3 || z > s.z) continue; let L;
    if (!asked.has(s.id)) asked.set(s.id, bitmap(s.url(z, x + 9, y + 9)).then(b => b?.close(), () => 0)); await asked.get(s.id);
    try { L = s.cut || z >= s.z ? [[await bitmap(s.url(z, x, y)), 0, 0, 512]] : await Promise.all([0, 1, 2, 3].map(async i => [await bitmap(s.url(z + 1, x * 2 + (i & 1), y * 2 + (i >> 1))), (i & 1) * 256, (i >> 1) * 256, 256])); bad.set(s.id, 0); } catch { bad.set(s.id, (bad.get(s.id) || 0) + 1); continue; }
    if (L.some(e => !e[0])) continue; for (const [b, px, py, w] of L) { g.drawImage(b, px, py, w, w); b.close(); } const d = new Uint8Array(g.getImageData(0, 0, 512, 512).data.buffer); let e = 0, k = 0; for (let i = 0; i < d.length; i += 4 * 97) { const m = d[i] + d[i + 1] + d[i + 2]; k++; if (m > 755 || m < 5) e++; } if (e > k * .4) continue; // the photo ends here: white or black
    return { id: s.id, m: mips(d, 512, 7) };
  } return null;
}
/** Half-size copies of the near pieces, put together to look for painted courts once a whole ring of 4 x 4 is there. */
const half = new Map(); let look = null, done = null;
function search() {
  const r = look; if (!r || done && Math.max(Math.abs(done[0] - r[0]), Math.abs(done[1] - r[1])) < 2) return; const D = []; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const d = half.get((r[0] + i) + '/' + (r[1] + j)); if (!d) return; D.push(d); } done = r;
  const px = new Uint8Array(1024 * 1024 * 4); D.forEach((d, k) => { const x = (k & 3) * 256, y = (k >> 2) * 256; for (let j = 0; j < 256; j++) px.set(d.subarray(j * 1024, j * 1024 + 1024), ((y + j) * 1024 + x) * 4); });
  const L = courts(px, 1024, 40075016.7 * Math.cos(r[2] / 57.29578) / 2 ** 28).filter(c => !c.none).map(c => ({ x: (r[0] + c.x / 256) / 2 ** 20, y: (r[1] + c.y / 256) / 2 ** 20, ux: c.ux, uy: c.uy, L: c.L })); if (L.length) postMessage({ courts: L });
}
async function go() { while (n < 4 && q.length) { const t = q.shift(); if (on.has(id(t))) continue; n++; on.add(id(t)); piece(t).catch(() => null).then(r => { n--; if (r && t.z === 20) { half.set(t.x + '/' + t.y, r.m[1].slice()); if (half.size > 40) half.delete(half.keys().next().value); } setTimeout(() => on.delete(id(t)), 5000); postMessage({ ...t, ...(r || { none: true }) }, r ? r.m.map(a => a.buffer) : []); go(); if (!n && !q.length) search(); }); } }
onmessage = ({ data }) => { q = data.want; look = data.ring || look; go(); if (!n && !q.length) search(); }; // the newest list replaces what has not begun
