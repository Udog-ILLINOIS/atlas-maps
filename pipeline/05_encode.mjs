// NDJSON tile features -> tiles/{z}/{x}/{y}.bin + index.json + packs.json (neighbouring tiles grouped into files of at most PACK (0.65 MB, less if the caller says so) base64 bytes, so a first view needs two or three).
// node pipeline/05_encode.mjs features.ndjson outDir '{"minzoom":0,"maxzoom":7,"bbox":[...]}'
import { createReadStream, existsSync, mkdirSync, writeFileSync, rmSync, renameSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { encodeTile } from '../core/mvt.js';
const [, , src, dir, meta = '{}'] = process.argv, M = JSON.parse(meta), out = dir.replace(/\/?$/, '/tiles'), tmp = out + '.new', PACK = M.pack || 6.5e5, skipSea = M.sea;
const bands = M.bands || [[0, 3], [4, 5], [6, 6], [7, 7]]; delete M.bands; delete M.sea; delete M.pack;
const T = new Map();
for await (const line of createInterface({ input: createReadStream(src) })) {
  const [z, x, y, layer, type, id, props, geom] = JSON.parse(line), k = `${z}/${x}/${y}`; let t = T.get(k); if (!t) T.set(k, t = {});
  const f = { type, props, geom: geom.map(a => Int32Array.from(a)) }; if (id !== null) f.id = id; (t[layer] ??= { extent: 4096, features: [] }).features.push(f);
}
// a world build must account for every tile: places with nothing on them (tundra, desert) are stored as empty tiles, which draw as plain land
if (skipSea) for (let z = M.minzoom; z <= M.maxzoom; z++) for (let x = 0; x < 2 ** z; x++) for (let y = 0; y < 2 ** z; y++) if (!T.has(`${z}/${x}/${y}`)) T.set(`${z}/${x}/${y}`, {});
const full = t => { const k = Object.keys(t); if (k.length !== 1 || k[0] !== 'water') return false; const f = t.water.features; if (f.length !== 1 || f[0].props.class !== 'ocean' || f[0].geom.length !== 1) return false; const g = f[0].geom[0]; if (g.length !== 8) return false; for (const v of g) if (v > 0 && v < 4096) return false; return true; };
rmSync(tmp, { recursive: true, force: true }); const sizes = {}, layers = {}, size = new Map(), sea = [], kept = []; let bytes = 0;
const num = k => k.split('/').map(Number), keys = [...T.keys()].sort((a, b) => { const p = num(a), q = num(b); return p[0] - q[0] || p[1] - q[1] || p[2] - q[2]; });
for (const k of keys) {
  const t = T.get(k); if (skipSea && full(t)) { sea.push(k); continue; } kept.push(k);
  const b = encodeTile(t), [z, x] = k.split('/'); mkdirSync(`${tmp}/${z}/${x}`, { recursive: true }); writeFileSync(`${tmp}/${k}.bin`, b); bytes += b.length; size.set(k, Math.ceil(b.length / 3) * 4 + k.length + 18);
  const s = sizes[z] ??= { n: 0, total: 0, max: 0, maxTile: '' }; s.n++; s.total += b.length; if (b.length > s.max) { s.max = b.length; s.maxTile = k; }
  for (const l in t) (layers[l] ??= {})[z] = (layers[l][z] || 0) + encodeTile({ [l]: t[l] }).length;
}
// packs: bands of zooms that are looked at together; inside a band tiles follow a Z-order curve so that every pack is a compact patch of ground
const packs = {};
const morton = (z, x, y, top) => { const d = top - z; let a = x * 2 ** d, b = y * 2 ** d, r = 0; for (let i = 0; i < top; i++) { r += ((a % 2) + 2 * (b % 2)) * 4 ** i; a = Math.floor(a / 2); b = Math.floor(b / 2); } return r; };
for (const [lo, hi] of bands) {
  const L = kept.filter(k => { const z = num(k)[0]; return z >= lo && z <= hi; }).map(k => { const [z, x, y] = num(k); return [morton(z, x, y, hi), z, k]; }).sort((a, b) => a[0] - b[0] || a[1] - b[1]); let i = 0, n = 0, cur = [];
  const flush = () => { if (cur.length) packs[`z${lo}-${i++}`] = cur; cur = []; n = 0; };
  for (const [, , k] of L) { if (n + size.get(k) > PACK) flush(); cur.push(k); n += size.get(k); } flush();
}
writeFileSync(`${tmp}/index.json`, JSON.stringify({ schema: 'omt', ...M, tiles: kept, sea, bytes })); writeFileSync(`${tmp}/packs.json`, JSON.stringify(packs));
const old = out + '.old'; rmSync(old, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); if (existsSync(out)) renameSync(out, old); renameSync(tmp, out); rmSync(old, { recursive: true, force: true });
console.table(sizes); console.log(JSON.stringify(layers)); console.log('tiles', kept.length, 'sea', sea.length, 'MB', bytes / 1e6, 'packs', Object.keys(packs).length);
