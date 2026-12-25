// Street tiles for the live tests: read from data/cache/ofm, fetched once (gently, 4 at a time) when missing.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
const dir = new URL('../data/cache/ofm/', import.meta.url); mkdirSync(dir, { recursive: true });
let tpl = null, busy = 0; const wait = [];
export const stats = { fetched: 0, read: 0 };
export async function tile(z, x, y) {
  const f = new URL(`${z}_${x}_${y}.pbf`, dir); if (existsSync(f)) { stats.read++; const b = readFileSync(f); return b.length ? b.buffer.slice(b.byteOffset, b.byteOffset + b.length) : null; }
  if (busy >= 4) await new Promise((r) => wait.push(r)); busy++;
  try { tpl ??= fetch('https://tiles.openfreemap.org/planet').then((r) => r.json()).then((j) => j.tiles[0]); const r = await fetch((await tpl).replace('{z}', z).replace('{x}', x).replace('{y}', y)); if (r.status !== 404 && r.status !== 204 && !r.ok) throw new Error('HTTP ' + r.status); let b = r.ok ? Buffer.from(await r.arrayBuffer()) : Buffer.alloc(0); if (b[0] === 0x1f && b[1] === 0x8b) b = gunzipSync(b); writeFileSync(f, b); stats.fetched++; return b.length ? b.buffer.slice(b.byteOffset, b.byteOffset + b.length) : null; } finally { busy--; wait.shift()?.(); }
}
