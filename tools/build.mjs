// node tools/build.mjs maps|city|site [--live] [--plain]  -> dist/<app>/ ready to publish: index.html moves to the root, data becomes base64 JSON, and the modules are
// joined (esbuild, a development tool only): one script per page and one per worker, in assets/ with a hash of the content in every name. --plain: the modules as they are.
import { cpSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync, statSync, existsSync } from 'node:fs'; import { join, dirname, posix, extname, basename } from 'node:path'; import { createHash } from 'node:crypto';
const root = new URL('..', import.meta.url).pathname, app = process.argv[2], live = process.argv.includes('--live'), plain = process.argv.includes('--plain'), out = `${root}dist/${app}${live ? '-live' : ''}/`, links = JSON.parse(process.env.LINKS || '{}');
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
// The live build may reach these outside hosts (map tiles, search, and facts and pictures of a place that is opened); the policy travels in the page, so any static host will do.
const CSP = `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://upload.wikimedia.org; font-src 'self' data:; worker-src 'self' blob:; media-src 'self' data: blob:; connect-src 'self' https://tiles.openfreemap.org https://photon.komoot.io https://overpass-api.de https://overpass.kumi.systems https://overturemaps-extras-us-west-2.s3.amazonaws.com https://query.wikidata.org https://en.wikipedia.org https://commons.wikimedia.org; base-uri 'none'; form-action 'none'; object-src 'none'">`;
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
if (plain) for (const r of seen) put(root + r, r); else await bundle();
/** Joins what the pages load. `new URL('./x', import.meta.url)` is how the sources name their workers and files: workers become scripts of their own, files get a hash. */
async function bundle() {
  const { build } = await import('esbuild'), done = new Map(), hash = b => createHash('sha256').update(b).digest('hex').slice(0, 10); mkdirSync(out + 'assets', { recursive: true });
  const file = f => { let n = done.get(f); if (!n) { const b = readFileSync(f), e = extname(f); n = `${basename(f, e)}-${hash(b)}${e}`; writeFileSync(`${out}assets/${n}`, b); done.set(f, n); } return n; };
  const worker = async (f, inside) => { if (inside.includes(f)) return null; /* graph.js starts the worker that contains graph.js: never from in there */ let n = done.get(f); if (!n) { n = run([f], false, [...inside, f]).then(r => './' + r.names.get(f)); done.set(f, n); } return n; };
  const refs = inside => ({ name: 'refs', setup(b) {
    b.onResolve({ filter: /^three$/ }, () => ({ path: root + 'vendor/three.module.js' })); b.onResolve({ filter: /^node:/ }, a => ({ path: a.path, external: true }));
    b.onLoad({ filter: /\.m?js$/ }, async ({ path }) => { if (/vendor\/three/.test(path)) return null; let s = readFileSync(path, 'utf8'), o = '', at = 0; if (!s.includes('import.meta.url')) return null;
      for (const m of s.matchAll(/new URL\(\s*(['"])(\.{1,2}\/[^'"]+)\1\s*,\s*import\.meta\.url\s*\)/g)) { const f = join(dirname(path), m[2]); if (!existsSync(f) || statSync(f).isDirectory()) { if (m[2] !== '../data/out/') throw new Error(`${path}: ${m[2]} not found`); continue; } const n = /\.m?js$/.test(f) ? await worker(f, inside) : './' + (f.endsWith('.css') ? await css(f) : file(f)); o += s.slice(at, m.index) + (n ? `new URL(${JSON.stringify(n)}, import.meta.url)` : 'new URL(import.meta.url)'); at = m.index + m[0].length; }
      return { contents: o + s.slice(at), loader: 'js' }; }); } });
  const css = async f => { let n = done.get(f); if (!n) { const r = await build({ entryPoints: [f], bundle: true, minify: true, write: false, outdir: out + 'assets', loader: { '.png': 'dataurl', '.svg': 'dataurl', '.woff2': 'dataurl' } }), b = r.outputFiles[0].contents; n = `${basename(f, '.css')}-${hash(b)}.css`; writeFileSync(`${out}assets/${n}`, b); done.set(f, n); } return n; };
  async function run(entries, splitting, inside = []) {
    const r = await build({ entryPoints: entries, bundle: true, minify: true, splitting, format: 'esm', target: 'es2022', outdir: out + 'assets', entryNames: '[name]-[hash]', chunkNames: '[name]-[hash]', legalComments: 'none', charset: 'utf8', metafile: true, plugins: [refs(inside)], logLevel: 'warning', absWorkingDir: root }), names = new Map(), outs = {};
    for (const [k, v] of Object.entries(r.metafile.outputs)) { const n = basename(k); outs[n] = v; if (v.entryPoint) names.set(join(root, v.entryPoint), n); } return { names, outs };
  }
  const pages = [...walk(out)].filter(f => f.endsWith('.html')), html = new Map(pages.map(f => [f, readFileSync(f, 'utf8')])), entry = new Map(); for (const [f, h] of html) for (const m of h.matchAll(/<script type="module" src="([^"]+)"/g)) entry.set(join(root, posix.join(posix.dirname(f.slice(out.length)), m[1])), 1);
  const { names, outs } = await run([...entry.keys()], false);
  for (let [f, h] of html) { const dir = posix.dirname(f.slice(out.length)), up = dir === '.' ? './' : '../'.repeat(dir.split('/').length), pre = new Set();
    h = h.replace(/<script type="importmap">.*?<\/script>\n?/s, ''); for (const m of [...h.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)]) h = h.replace(m[1], up + 'assets/' + await css(join(root, posix.join(dir, m[1]))));
    h = h.replace(/<script type="module" src="([^"]+)"/g, (_, u) => { const n = names.get(join(root, posix.join(dir, u))), add = (k, deep) => { for (const i of outs[k].imports) { const q = basename(i.path); if (!outs[q] || pre.has(q) || i.kind === 'dynamic-import' && !deep) continue; pre.add(q); add(q, false); } }; add(n, dir !== '.'); return `${[...pre].map(q => `<link rel="modulepreload" href="${up}assets/${q}">`).join('\n')}\n<script type="module" src="${up}assets/${n}"`; });
    writeFileSync(f, h); }
  for (const r of seen) if (/LICENSE/i.test(r)) put(root + r, r + (r.endsWith('.txt') ? '' : '.txt'));
}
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
