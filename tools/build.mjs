// node tools/build.mjs maps|city|site [--live]  -> dist/<app>/ ready to publish: same modules, no bundling; index.html moves to the root, data becomes base64 JSON.
import { cpSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync, statSync, existsSync } from 'node:fs'; import { join, dirname, posix, extname } from 'node:path';
const root = new URL('..', import.meta.url).pathname, app = process.argv[2], live = process.argv.includes('--live'), out = `${root}dist/${app}${live ? '-live' : ''}/`, links = JSON.parse(process.env.LINKS || '{}');
if (!['maps', 'city', 'site'].includes(app)) throw new Error('usage: build.mjs maps|city|site [--live]'); const site = app === 'site';
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const walk = d => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const put = (src, rel) => { mkdirSync(dirname(out + rel), { recursive: true }); cpSync(src, out + rel); };
// Follow the real import graph from index.html so that only used modules ship.
const seen = new Set(), missing = [];
const visit = rel => { if (seen.has(rel)) return; if (!existsSync(root + rel)) { missing.push(rel); return; } seen.add(rel);
  if (!/\.(m?js|css)$/.test(rel)) return; const s = readFileSync(root + rel, 'utf8').replace(/^\s*\/\/.*$/gm, '');
  for (const m of s.matchAll(/(?:from\s*|import\s*\(?\s*|new URL\(\s*|url\(\s*)['"]?(\.{1,2}\/[^'")\s]+)['"]?/g)) { const t = posix.join(posix.dirname(rel), m[1]); if (extname(t) && !t.startsWith('data/') && extname(t) !== '.html') visit(t); }
  if (/from\s*['"]three['"]/.test(s)) visit('vendor/three.module.js'); };
// The live build may reach two outside hosts; the policy travels in the page, so any static host will do.
const CSP = `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; worker-src 'self' blob:; media-src 'self' data: blob:; connect-src 'self' https://tiles.openfreemap.org https://photon.komoot.io https://api.panoramax.xyz https://graph.mapillary.com https://tiles.mapillary.com; base-uri 'none'; form-action 'none'; object-src 'none'">`;
const about = 'Atlas Maps, an interactive map of the world built from open data that loads only what you look at, with street detail in Chicago and Miami. Search places and addresses, get driving, walking or cycling directions, follow turn-by-turn navigation, tilt to 3D buildings and switch between light, dark and relief looks. Similar to other web map and directions apps.';
/** one app's index.html, written to `to`, pointing at the shared modules; links = {element id: address} */
function page(name, to, links) {
  const up = '../'.repeat(to.split('/').length - 1), fix = u => posix.join(`apps/${name}`, u), html = readFileSync(`${root}apps/${name}/index.html`, 'utf8'); let h = html;
  for (const [k, v] of Object.entries(links)) h = h.replace(new RegExp(`(<a[^>]*id="${k}"[^>]*href=")[^"]*`), `$1#link:${v}`).replace(new RegExp(`(<a[^>]*href=")[^"]*("[^>]*id="${k}")`), `$1#link:${v}$2`);
  h = h.replace(/\b(src|href)=(["'])(?!https?:|data:|#|mailto:|\/)([^"']+)\2/g, (_, a, q, u) => { visit(fix(u)); return `${a}=${q}${up}${fix(u)}${q}`; })
    .replace(/(["'])(\.{1,2}\/[^"']+\.(?:m?js|css))\1/g, (_, q, u) => { if (u.startsWith(up) && up && existsSync(root + u.slice(up.length))) return `${q}${u}${q}`; visit(fix(u)); return `${q}${up || './'}${fix(u)}${q}`; }).replaceAll('#link:', '');
  if (name === 'maps' && !h.includes('claude:search')) h = h.replace('</title>', `</title>\n<meta name="claude:search" content="${about}">`);
  if (live && name === 'maps') h = h.replace('<meta charset="utf-8">', CSP); mkdirSync(dirname(out + to), { recursive: true }); writeFileSync(out + to, h);
}
// "site" = one product: the map at /, the game at /play/, sharing core, vendor and data
if (site) { page('maps', 'index.html', { 'city-link': 'play/index.html', ...links }); page('city', 'play/index.html', { 'map-link': '../index.html', ...links }); }
else page(app, 'index.html', app === 'maps' ? { 'city-link': '#', ...links } : links);
for (const d of new Set([...seen].map(r => posix.dirname(r)).filter(d => d.startsWith('apps/')))) for (const f of readdirSync(root + d)) if (/LICENSE/i.test(f)) seen.add(`${d}/${f}`);
for (const r of seen) put(root + r, r);
const skip = app !== 'maps' ? new Set((process.env.SKIP_DATA || '').split(',').filter(Boolean)) : new Set(); let raw = 0;
/** one data folder -> base64 JSON: tiles grouped with their neighbours, everything else as 1 MB strings */
function data(dir, packName) {
  const D = root + dir, packs = {}, pmap = {}; if (!existsSync(D)) { missing.push(dir); return; } let of = null; if (existsSync(D + 'tiles/packs.json')) { of = new Map(); for (const [n, l] of Object.entries(JSON.parse(readFileSync(D + 'tiles/packs.json', 'utf8')))) for (const t of l) of.set(t, `tiles/p/${n}.json`); }
  for (const f of walk(D)) { const rel = dir + f.slice(D.length); if ([...skip].some(s => rel.includes(s)) || f.endsWith('manifest.json') || f.endsWith('packs.json') || /\.(tmp|new|old)/.test(rel)) continue;
    const tm = rel.match(/tiles\/(\d+)\/(\d+)\/(\d+)\.bin$/);
    if (tm) { const [z, x, y] = tm.slice(1).map(Number), b = readFileSync(f), n = of ? of.get(`${z}/${x}/${y}`) : packName(z, x, y); if (!n) throw new Error(`${rel} is in no pack`); raw += b.length; (packs[n] ??= {})[f.slice(D.length)] = b.toString('base64'); continue; }
    if (f.endsWith('.json')) put(f, rel); else { const b = readFileSync(f); raw += b.length; mkdirSync(dirname(out + rel), { recursive: true }); const s = b.toString('base64'), parts = []; for (let i = 0; i < s.length; i += 1 << 20) parts.push(s.slice(i, i + (1 << 20))); writeFileSync(out + rel + '.json', JSON.stringify(parts)); } }
  mkdirSync(out + dir + 'tiles/p', { recursive: true });
  for (const [n, o] of Object.entries(packs)) { writeFileSync(out + dir + n, JSON.stringify(o)); for (const k in o) pmap[k] = n; }
  writeFileSync(out + dir + 'manifest.json', JSON.stringify(of ? { format: 'b64', groups: Object.fromEntries(Object.entries(packs).map(([n, o]) => [n, Object.keys(o).map(k => k.slice(6, -4))])) } : { format: 'b64', packs: pmap }));
}
const near = (z, x, y) => z < 13 ? 'tiles/p/low.json' : `tiles/p/${z}-${x >> 1}-${y >> 1}.json`;
data('data/out/', near);
if (app !== 'city' && !live) { data('data/world/', (z, x, y) => z < 3 ? 'tiles/p/top.json' : z < 5 ? `tiles/p/a-${x >> (z - 2)}-${y >> (z - 2)}.json` : `tiles/p/b-${x >> (z - 4)}-${y >> (z - 4)}.json`); data('data/regions/chicago/', near); }
for (const l of ['vendor/three.LICENSE']) if (app !== 'maps') put(root + l, l + '.txt');
const files = walk(out), size = files.reduce((a, f) => a + statSync(f).size, 0); writeFileSync(`${root}dist/${app}${live ? '-live' : ''}.files.json`, JSON.stringify(files.map(f => ({ as: f.slice(out.length), path: f }))));
console.log({ app: app + (live ? ' live' : ''), files: files.length, MB: +(size / 1e6).toFixed(1), rawDataMB: +(raw / 1e6).toFixed(1), missing });
