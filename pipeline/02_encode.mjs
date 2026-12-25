// NDJSON tile features -> .bin tiles + index.json, using the same encoder the clients decode with.
import { createReadStream, existsSync, mkdirSync, writeFileSync, rmSync, renameSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { encodeTile } from '../core/mvt.js';
import { BBOX } from '../core/geo.js';
const out = process.env.ATLAS_OUT ? process.env.ATLAS_OUT.replace(/\/?$/, '/tiles') : new URL('../data/out/tiles', import.meta.url).pathname, tmp = out + '.new';
const T = new Map(); // tile -> layer -> features
for await (const line of createInterface({ input: createReadStream(process.argv[2]) })) {
  const [z, x, y, layer, type, id, props, geom] = JSON.parse(line), k = `${z}/${x}/${y}`;
  let t = T.get(k); if (!t) T.set(k, t = {});
  const f = { type, props, geom: geom.map(a => Int32Array.from(a)) }; if (id !== null) f.id = id;
  (t[layer] ??= { extent: z === 14 ? 8192 : 4096, features: [] }).features.push(f);
}
rmSync(tmp, { recursive: true, force: true });
const sizes = {}, byLayer = {}; let bytes = 0;
const keys = [...T.keys()].sort((a, b) => { const p = a.split('/').map(Number), q = b.split('/').map(Number); return p[0] - q[0] || p[1] - q[1] || p[2] - q[2]; });
for (const k of keys) {
  const t = T.get(k), b = encodeTile(t), [z, x] = k.split('/');
  mkdirSync(`${tmp}/${z}/${x}`, { recursive: true }); writeFileSync(`${tmp}/${k}.bin`, b); bytes += b.length;
  const s = sizes[z] ??= { n: 0, total: 0, max: 0, maxTile: '' }; s.n++; s.total += b.length; if (b.length > s.max) { s.max = b.length; s.maxTile = k; }
  if (process.env.LAYERS) for (const l in t) byLayer[z + ' ' + l] = (byLayer[z + ' ' + l] || 0) + encodeTile({ [l]: t[l] }).length;
}
writeFileSync(`${tmp}/index.json`, JSON.stringify({ minzoom: 10, maxzoom: 14, bbox: BBOX, tiles: keys, bytes }));
const old = out + '.old'; rmSync(old, { recursive: true, force: true }); if (existsSync(out)) renameSync(out, old); renameSync(tmp, out); rmSync(old, { recursive: true, force: true });   // swap, so the gap is one rename
console.table(sizes); if (process.env.LAYERS) console.log(byLayer); console.log('tiles', keys.length, 'bytes', bytes);
