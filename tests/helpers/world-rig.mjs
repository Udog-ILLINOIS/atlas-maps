// The live map in a headless browser with the street service replaced: source 'own' answers from data/world and data/regions/chicago
// (same layers as the live planet, no network, always the same), source 'real' asks the real service once per tile, 4 at a time, and
// replays it from data/cache/bench afterwards. Every request is noted, and every frame is checked for ground that nothing covers.
import { createRequire } from 'node:module'; import { spawn, execFile } from 'node:child_process'; import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs'; import { gunzipSync } from 'node:zlib'; import { fileURLToPath } from 'node:url';
const { chromium } = createRequire('/opt/node-tools/node_modules/x.js')('playwright'), root = fileURLToPath(new URL('../../', import.meta.url)), cache = root + 'data/cache/bench/';
let busy = 0; const wait = [];
async function real(url, name) {
  const f = cache + name; mkdirSync(cache, { recursive: true });
  if (!existsSync(f)) { while (busy >= 4) await new Promise(r => wait.push(r)); busy++; try { const tmp = `${f}.${process.hrtime.bigint()}`; await new Promise((ok, no) => execFile('curl', ['-sSf', '-A', 'map-dev-client', '-H', 'Accept-Encoding: gzip', '-o', tmp, url], e => e ? no(e) : ok())); if (existsSync(tmp)) renameSync(tmp, f); } finally { busy--; wait.shift()?.(); } }
  if (!existsSync(f)) return [Buffer.alloc(0), 0]; const b = readFileSync(f); return [b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b, b.length];
}
const TPL = 'https://tiles.openfreemap.org/planet/test/{z}/{x}/{y}.pbf';
export async function rig({ source = 'own', port = 20000 + Math.floor(Math.random() * 30000), w = 1280, h = 800, query = '', delay = 0, down = false, prep } = {}) {
  const srv = spawn('node', [root + 'tools/serve.mjs'], { env: { ...process.env, PORT: port } }); await new Promise((ok, no) => { srv.stdout.once('data', ok); srv.once('exit', () => no(new Error(`port ${port} is taken`))); });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: 'light' }), p = await ctx.newPage(), log = [], own = [], errors = [], state = { down };
  p.on('pageerror', e => errors.push(e.message)); p.on('request', r => { const m = /127\.0\.0\.1:\d+\/(data\/.*)/.exec(r.url()); if (m) own.push(m[1]); });
  await p.route(u => u.hostname !== '127.0.0.1', async r => {
    const url = r.request().url(), cors = { 'access-control-allow-origin': '*' }; if (state.down) return r.abort();
    try {
      if (/openfreemap\.org\/planet$/.test(url)) { const j = source === 'own' ? { tiles: [TPL], minzoom: 0, maxzoom: 14, attribution: '' } : JSON.parse((await real(url, 'planet.json'))[0]); return await r.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify(j) }); }
      const m = /\/(\d+)\/(\d+)\/(\d+)(?:\.pbf)?$/.exec(url); if (!m || !/openfreemap/.test(url)) { log.push({ other: url }); return await r.abort(); }
      const [z, x, y] = m.slice(1).map(Number); let b, n; if (source === 'real') [b, n] = await real(url, `${z}_${x}_${y}`); else { const f = ['data/world', 'data/regions/chicago'].map(d => `${root}${d}/tiles/${z}/${x}/${y}.bin`).find(existsSync); b = f ? readFileSync(f) : Buffer.alloc(0); n = b.length; }
      log.push({ z, x, y, n, t: Date.now() }); if (delay) await new Promise(o => setTimeout(o, delay)); await r.fulfill(b.length ? { headers: cors, contentType: 'application/x-protobuf', body: b } : { status: 204, headers: cors });
    } catch { await r.abort().catch(() => {}); }
  });
  await prep?.(p); const t0 = Date.now(); await p.goto(`http://127.0.0.1:${port}/apps/maps/index.html${/govern=/.test(query) ? query : (query ? query + '&' : '?') + 'govern=0'}`); await p.waitForFunction(() => window.__atlas?.map?.firstPaint, null, { timeout: 60000 }); const firstMs = Date.now() - t0;
  await p.evaluate(() => { // one record per frame: what is in view, and whether ground without any drawn tile had a stand-in in memory
    const m = __atlas.map, F = window.__frames = [], old = m.schedule.bind(m);
    m.schedule = now => { const o = old(now), c = m.cam, q = c.footprint(0), D = [...[o.base, ...o.reg].flatMap(s => [...s.main, ...s.under])], ready = [...m.tiles.values()].filter(t => t.gpu); let bare = 0, lazy = 0, n = 0;
      const inT = (t, x, y) => { const s = 2 ** t.z; return Math.floor(x * s) === t.x && Math.floor(y * s) === t.y; };
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { const w = c.unproject((i + .5) / 8 * c.w, (j + .5) / 8 * c.h), x = w[0] - Math.floor(w[0]), y = w[1]; if (!(y > 0 && y < 1)) continue; n++; if (D.some(d => inT(d.t, x, y))) continue; bare++; if (ready.some(t => t.z <= Math.floor(c.zoom) && inT(t, x, y))) lazy++; }
      F.push({ t: now, z: c.zoom, x0: Math.min(...q.map(p => p[0])), x1: Math.max(...q.map(p => p[0])), y0: Math.min(...q.map(p => p[1])), y1: Math.max(...q.map(p => p[1])), bare: bare / (n || 1), lazy }); return o; }; m.need = true; });
  const close = async () => { await browser.close(); srv.kill(); }, settled = () => p.waitForFunction(() => __atlas.map.settled, null, { timeout: 90000 });
  // wheel events at the pace of a hand: sent inside the page, because the driver waits for a frame after every one
  const wheel = (n, d, gap) => p.evaluate(([n, d, gap]) => new Promise(ok => { const c = document.querySelector('#map'), r = c.getBoundingClientRect(); let i = 0; const f = () => { c.dispatchEvent(new WheelEvent('wheel', { deltaY: d, clientX: r.left + 800, clientY: r.top + 400, bubbles: true, cancelable: true })); ++i < n ? setTimeout(f, gap) : setTimeout(ok, 1200); }; f(); }), [n, d, gap]);
  return { p, wheel, log, own, errors, state, firstMs, settled, close, frames: () => p.evaluate(() => window.__frames) };
}
/** tiles asked for that no recorded view explains: neither in view, nor in the ring around it, nor a parent of it */
export function stray(log, frames) {
  return log.filter(r => r.z !== undefined).filter(r => { const n = 2 ** r.z, s = 1 / n; return !frames.some(f => { if (r.z > Math.floor(f.z + 1e-6)) return false; for (const k of [-1, 0, 1]) if (r.x * s + k < f.x1 + s && r.x * s + s + k > f.x0 - s && r.y * s < f.y1 + s && r.y * s + s > f.y0 - s) return true; return false; }); });
}
/** longest stretch in ms during which part of the view was bare: `lazy` only counts ground a tile in memory could have covered */
export function longestBare(frames, key) { let best = 0, from = null; for (const f of frames) { if (f[key] > 0) { from ??= f.t; best = Math.max(best, f.t - from); } else from = null; } return Math.round(best); }
