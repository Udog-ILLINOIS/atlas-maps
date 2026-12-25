// node tools/build.mjs maps|city  -> dist/<app>/ ready to publish: same modules, no bundling; index.html moves to the root, data becomes base64 JSON.
import { cpSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync, statSync, existsSync } from 'node:fs'; import { join, dirname, posix, extname } from 'node:path';
const root = new URL('..', import.meta.url).pathname, app = process.argv[2], out = `${root}dist/${app}/`, links = JSON.parse(process.env.LINKS || '{}');
if (!['maps', 'city'].includes(app)) throw new Error('usage: build.mjs maps|city');
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const walk = d => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const put = (src, rel) => { mkdirSync(dirname(out + rel), { recursive: true }); cpSync(src, out + rel); };
// Follow the real import graph from index.html so that only used modules ship.
const html = readFileSync(`${root}apps/${app}/index.html`, 'utf8'), seen = new Set(), missing = [];
const visit = rel => { if (seen.has(rel)) return; if (!existsSync(root + rel)) { missing.push(rel); return; } seen.add(rel);
  if (!/\.(m?js|css)$/.test(rel)) return; const s = readFileSync(root + rel, 'utf8').replace(/^\s*\/\/.*$/gm, '');
  for (const m of s.matchAll(/(?:from\s*|import\s*\(?\s*|new URL\(\s*|url\(\s*)['"]?(\.{1,2}\/[^'")\s]+)['"]?/g)) { const t = posix.join(posix.dirname(rel), m[1]); if (extname(t) && !t.startsWith('data/')) visit(t); }
  if (/from\s*['"]three['"]/.test(s)) visit('vendor/three.module.js'); };
const fix = u => posix.join(`apps/${app}`, u);
let h = html.replace(/\b(src|href)=(["'])(?!https?:|data:|#|mailto:|\/)([^"']+)\2/g, (_, a, q, u) => { visit(fix(u)); return `${a}=${q}${fix(u)}${q}`; })
  .replace(/(["'])(\.{1,2}\/[^"']+\.(?:m?js|css))\1/g, (_, q, u) => { visit(fix(u)); return `${q}./${fix(u)}${q}`; });
for (const [k, v] of Object.entries(links)) h = h.replace(new RegExp(`(<a[^>]*id="${k}"[^>]*href=")[^"]*`), `$1${v}`).replace(new RegExp(`(<a[^>]*href=")[^"]*("[^>]*id="${k}")`), `$1${v}$2`);
// Hosted pages carry a search description right after <title>; font licences must travel with the fonts they cover.
const about = { maps: 'Atlas Maps, an interactive street map of Miami built from OpenStreetMap and Overture data. Search places and addresses, get driving, walking or cycling directions, follow turn-by-turn navigation, tilt to 3D buildings and switch between light, dark and relief looks. Similar to other web map and directions apps.' }[app];
if (about && !h.includes('claude:search')) h = h.replace('</title>', `</title>\n<meta name="claude:search" content="${about}">`);
for (const d of new Set([...seen].map(r => posix.dirname(r)).filter(d => d.startsWith('apps/')))) for (const f of readdirSync(root + d)) if (/LICENSE/i.test(f)) seen.add(`${d}/${f}`);
writeFileSync(out + 'index.html', h); for (const r of seen) put(root + r, r);
const packs = {}; const D = root + 'data/out/', skip = app === 'city' ? new Set((process.env.SKIP_DATA || '').split(',').filter(Boolean)) : new Set(); let raw = 0;
for (const f of walk(D)) { const rel = 'data/out/' + f.slice(D.length); if ([...skip].some(s => rel.includes(s)) || f.endsWith('manifest.json')) continue;
  const tm = rel.match(/tiles\/(\d+)\/(\d+)\/(\d+)\.bin$/);
  if (tm) { const [z, x, y] = tm.slice(1).map(Number), b = readFileSync(f), n = z < 13 ? 'tiles/p/low.json' : `tiles/p/${z}-${x >> 1}-${y >> 1}.json`; raw += b.length; (packs[n] ??= {})[f.slice(D.length)] = b.toString('base64'); continue; }
  if (f.endsWith('.json')) put(f, rel); else { const b = readFileSync(f); raw += b.length; mkdirSync(dirname(out + rel), { recursive: true }); const s = b.toString('base64'), parts = []; for (let i = 0; i < s.length; i += 1 << 20) parts.push(s.slice(i, i + (1 << 20))); writeFileSync(out + rel + '.json', JSON.stringify(parts)); } }
mkdirSync(out + 'data/out/tiles/p', { recursive: true }); const pmap = {};
for (const [n, o] of Object.entries(packs)) { writeFileSync(out + 'data/out/' + n, JSON.stringify(o)); for (const k in o) pmap[k] = n; }
writeFileSync(out + 'data/out/manifest.json', JSON.stringify({ format: 'b64', packs: pmap })); for (const l of ['vendor/three.LICENSE']) if (app === 'city') put(root + l, l + '.txt');
const files = walk(out), size = files.reduce((a, f) => a + statSync(f).size, 0); writeFileSync(`${root}dist/${app}.files.json`, JSON.stringify(files.map(f => ({ as: f.slice(out.length), path: f }))));
console.log({ app, files: files.length, MB: +(size / 1e6).toFixed(1), rawDataMB: +(raw / 1e6).toFixed(1), missing });
