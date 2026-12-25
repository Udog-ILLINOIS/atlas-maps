// Street tiles for the live tests: read from data/cache/ofm, fetched once (gently, 4 at a time) when missing.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { gunzipSync, inflateSync } from 'node:zlib';
const dir = new URL('../data/cache/ofm/', import.meta.url); mkdirSync(dir, { recursive: true });
let tpl = null, busy = 0; const wait = [];
export const stats = { fetched: 0, read: 0 };
export async function tile(z, x, y) {
  const f = new URL(`${z}_${x}_${y}.pbf`, dir); if (existsSync(f)) { stats.read++; const b = readFileSync(f); return b.length ? b.buffer.slice(b.byteOffset, b.byteOffset + b.length) : null; }
  if (busy >= 4) await new Promise((r) => wait.push(r)); busy++;
  try { tpl ??= fetch('https://tiles.openfreemap.org/planet').then((r) => r.json()).then((j) => j.tiles[0]); const r = await fetch((await tpl).replace('{z}', z).replace('{x}', x).replace('{y}', y)); if (r.status !== 404 && r.status !== 204 && !r.ok) throw new Error('HTTP ' + r.status); let b = r.ok ? Buffer.from(await r.arrayBuffer()) : Buffer.alloc(0); if (b[0] === 0x1f && b[1] === 0x8b) b = gunzipSync(b); writeFileSync(f, b); stats.fetched++; return b.length ? b.buffer.slice(b.byteOffset, b.byteOffset + b.length) : null; } finally { busy--; wait.shift()?.(); }
}

/** Elevation tile (terrarium PNG, 256 x 256) as RGBA, from data/cache/dem or fetched once. */
export async function dem(z, x, y) {
  const d = new URL('../data/cache/dem/', import.meta.url); mkdirSync(d, { recursive: true }); const f = new URL(`${z}_${x}_${y}.png`, d);
  if (!existsSync(f)) { const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`); if (r.status === 404 || r.status === 403) return null; if (!r.ok) throw new Error('HTTP ' + r.status); writeFileSync(f, Buffer.from(await r.arrayBuffer())); } return png(readFileSync(f));
}
/** Plain 8-bit RGB or RGBA PNG without interlacing. */
export function png(b) {
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20), n = { 2: 3, 6: 4 }[b[25]]; if (b[24] !== 8 || !n || b[28]) throw new Error('unsupported PNG'); const Z = []; for (let i = 8; i < b.length; ) { const L = b.readUInt32BE(i); if (b.toString('latin1', i + 4, i + 8) === 'IDAT') Z.push(b.subarray(i + 8, i + 8 + L)); i += L + 12; }
  const d = inflateSync(Buffer.concat(Z)), S = w * n, o = new Uint8ClampedArray(w * h * 4), c = new Uint8Array(S), p = new Uint8Array(S); for (let y = 0, q = 0; y < h; y++) { const t = d[q++]; for (let i = 0; i < S; i++) { const a = i < n ? 0 : c[i - n], u = p[i], g = i < n ? 0 : p[i - n]; let e = 0; if (t === 1) e = a; else if (t === 2) e = u; else if (t === 3) e = (a + u) >> 1; else if (t === 4) { const m = a + u - g, A = Math.abs(m - a), B = Math.abs(m - u), C = Math.abs(m - g); e = A <= B && A <= C ? a : B <= C ? u : g; } c[i] = d[q++] + e; } for (let x = 0; x < w; x++) { const k = (y * w + x) * 4; o[k] = c[x * n]; o[k + 1] = c[x * n + 1]; o[k + 2] = c[x * n + 2]; o[k + 3] = n === 4 ? c[x * n + 3] : 255; } p.set(c); } return o;
}
