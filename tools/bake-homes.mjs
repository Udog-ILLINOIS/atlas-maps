// node tools/bake-homes.mjs            puts every list in tools/homes/*.txt into one small file per z14 tile (apps/city/live/homes/*.json), which ships with the site
// For a new place `node tools/read-homes.mjs W,S,E,N name` writes such a list from street photos; a list written by hand (name.txt) wins over a read one (name.auto.txt).
// A list holds one front per line: lon lat heading kind storeys wall colour roof base flags upper/ground. Only these facts are kept, never a picture. See apps/city/world/facts.js.
import { readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { parseFact } from '../apps/city/world/facts.js';
const root = new URL('../', import.meta.url), dir = new URL('apps/city/live/homes/', root), from = new URL('tools/homes/', root), n = 2 ** 14;
export const LICENCE = { source: 'Facts read from street photos: Mapillary contributors', licence: 'CC BY-SA 4.0', link: 'https://www.mapillary.com/' };
/** One line of a list -> { key: 'x/y' of its tile, x, y, line } */
export function entry(s) {
  const p = s.trim().split(/\s+/); if (p.length !== 11) throw new Error('not 11 fields: ' + s); const [lon, lat, head, kind, floors, wall, col, roof, base, flags, rows] = p, line = `${kind} ${floors} ${wall} ${col} ${roof} ${base} ${flags}${rows === '/' ? '' : ` | ${head} ${rows}`}`; if (!parseFact(line)) throw new Error('not understood: ' + s);
  const fx = (+lon + 180) / 360 * n, fy = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n, tx = Math.floor(fx), ty = Math.floor(fy); return { key: `${tx}/${ty}`, x: Math.round((fx - tx) * 4096), y: Math.round((fy - ty) * 4096), line };
}
if (process.argv[1]?.endsWith('bake-homes.mjs')) {
  const T = new Map(); let k = 0; /* what a person saw comes before what the reader found */ for (const f of readdirSync(from).filter(f => f.endsWith('.txt')).sort((a, b) => /\.auto\./.test(a) - /\.auto\./.test(b) || (a < b ? -1 : 1))) for (const l of readFileSync(new URL(f, from), 'utf8').split('\n')) { if (!l.trim() || l[0] === '#') continue; const e = entry(l); k++; if (!T.has(e.key)) T.set(e.key, []); T.get(e.key).push([e.x, e.y, e.line]); }
  for (const f of readdirSync(dir)) if (/^14_\d+_\d+\.json$/.test(f)) rmSync(new URL(f, dir)); let size = 0;
  const keys = [...T.keys()].sort(); for (const key of keys) { const s = JSON.stringify({ ...LICENCE, homes: T.get(key) }).replace(/\],\[/g, '],\n['); size += s.length; writeFileSync(new URL(`14_${key.replace('/', '_')}.json`, dir), s + '\n'); }
  writeFileSync(new URL('tiles.js', dir), `// Made by tools/bake-homes.mjs: the files with facts about houses, by z14 tile.\nexport const TILES = {\n${keys.map(k => `  '${k}': new URL('./14_${k.replace('/', '_')}.json', import.meta.url),\n`).join('')}};\n`); console.log(`${k} fronts in ${keys.length} tiles, ${(size / 1024).toFixed(1)} KB`);
}
