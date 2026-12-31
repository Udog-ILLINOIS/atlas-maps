// Fetches one 512 px piece of aerial photo at a time (one tile of zoom z), decodes it and makes the smaller copies, so that the page only has to hand it to the graphics card.
import { airAt, mips } from './sources.js';
let q = [], n = 0; const on = new Set(), id = t => t.z + '/' + t.x + '/' + t.y; const bad = new Map(), canvas = new OffscreenCanvas(512, 512), g = canvas.getContext('2d', { willReadFrequently: true });
const bitmap = async u => { for (let i = 0; ; i++) try { const r = await fetch(u, { credentials: 'omit' }); if (r.status === 404 || r.status === 400 || r.status === 204) return null; if (!r.ok) throw new Error('HTTP ' + r.status); return await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' }); } catch (e) { if (i > 0) throw e; await new Promise(r => setTimeout(r, 700)); } };
async function piece({ z, x, y, lon, lat }) {
  for (const s of airAt(lon, lat)) {
    if ((bad.get(s.id) || 0) > 3 || z > s.z) continue; let L;
    try { L = s.cut || z >= s.z ? [[await bitmap(s.url(z, x, y)), 0, 0, 512]] : await Promise.all([0, 1, 2, 3].map(async i => [await bitmap(s.url(z + 1, x * 2 + (i & 1), y * 2 + (i >> 1))), (i & 1) * 256, (i >> 1) * 256, 256])); bad.set(s.id, 0); } catch { bad.set(s.id, (bad.get(s.id) || 0) + 1); continue; }
    if (L.some(e => !e[0])) continue; for (const [b, px, py, w] of L) { g.drawImage(b, px, py, w, w); b.close(); } const d = new Uint8Array(g.getImageData(0, 0, 512, 512).data.buffer); let e = 0, k = 0; for (let i = 0; i < d.length; i += 4 * 97) { const m = d[i] + d[i + 1] + d[i + 2]; k++; if (m > 755 || m < 5) e++; } if (e > k * .4) continue; // the photo ends here: white or black
    return { id: s.id, m: mips(d, 512, 7) };
  } return null;
}
async function go() { while (n < 4 && q.length) { const t = q.shift(); if (on.has(id(t))) continue; n++; on.add(id(t)); piece(t).catch(() => null).then(r => { n--; setTimeout(() => on.delete(id(t)), 5000); postMessage({ ...t, ...(r || { none: true }) }, r ? r.m.map(a => a.buffer) : []); go(); }); } }
onmessage = ({ data }) => { q = data.want; go(); }; // the newest list replaces what has not begun
