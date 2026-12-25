// Scripted 60 m/s drive through the real city in a headless browser. Prints main-thread CPU, streaming latency, draw calls, triangles, memory,
// and the same run with one optimisation removed at a time. GPU time is NOT measured: software GL says nothing about a real GPU, and it would
// drown the CPU numbers, so draw calls are submitted through three.js up to the last WebGL call, which is replaced by a no-op. Buffer uploads stay real.
// usage: node bench/world-stream.mjs [--q med] [--sec 40] [--port 8191] [--only name] [--via lon,lat;lon,lat;...]
// --via drives a line of places anywhere on earth from live tiles; each tile answers after --lag ms (default 120), from the disk cache.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
const root = fileURLToPath(new URL('..', import.meta.url)), arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; }, port = +arg('port', 8191), sec = +arg('sec', 40), q = arg('q', 'med'), only = arg('only', '');
let pw; try { pw = createRequire(import.meta.url)('playwright'); } catch { pw = createRequire(import.meta.url)(execSync('npm root -g').toString().trim() + '/playwright'); }
const srv = spawn(process.execPath, ['tools/serve.mjs'], { cwd: root, env: { ...process.env, PORT: port }, stdio: 'ignore' }); await new Promise(r => setTimeout(r, 700));
const b = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const via = arg('via', '').split(';').filter(Boolean).map(s => s.split(',').map(Number)), lag = +arg('lag', 120);
const VARIANTS = { 'full engine': {}, 'no workers': { workers: 0 }, 'no time slicing': { timeSlice: false }, 'no cull + no instancing LOD': { noLod: true } };
const f = v => (v ?? 0).toFixed(1).padStart(8), rows = [];
async function run(name, o) {
  const pg = await b.newPage({ viewport: { width: 320, height: 180 } }), errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.addInitScript(() => { const G = WebGL2RenderingContext.prototype; for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'clear', 'blitFramebuffer', 'generateMipmap']) G[k] = function () {}; });
  if (via.length) { const { tile } = await import('../tests/live-tiles.mjs'); await pg.context().route('https://tiles.test/**', async q => { const [z, x, y] = new URL(q.request().url()).pathname.slice(1).split('/').map(Number), t = await tile(z, x, y); await new Promise(k => setTimeout(k, lag)); await q.fulfill({ status: t ? 200 : 404, body: t ? Buffer.from(t) : '', headers: { 'access-control-allow-origin': '*' } }); }); }
  await pg.goto(`http://localhost:${port}/apps/city/world/demo.html?bare&manual&q=${q}&opt=${encodeURIComponent(JSON.stringify(o))}${via.length ? '&at=' + via[0] + '&tpl=' + encodeURIComponent('https://tiles.test/{z}/{x}/{y}') : ''}`); await pg.waitForFunction('window.__world', null, { timeout: 120000 });
  const r = await pg.evaluate(async ({ sec, o, via }) => {
    const w = window.__world, sleep = ms => new Promise(r => setTimeout(r, ms)); await w.farDone;
    // Route: Brickell north through downtown, over the causeway to South Beach and up the beach, at 60 m/s
    const geo = via.length ? await import('../../../core/geo.js') : null, P = geo ? via.map(v => geo.toLocal(...v)).map(v => [v[0], -v[1]]) : [[800, 2600], [1000, 1500], [1220, 860], [1400, 300], [2900, 500], [4700, 350], [6300, -100], [6890, 790], [7000, -600], [7100, -2500], [7150, -4500]]; let s = 0; const L = []; for (let i = 1; i < P.length; i++) { const l = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); L.push([s, l, i]); s += l; }
    const at = d => { const e = L.findLast(e => e[0] <= d) || L[0], t = Math.min(1, (d - e[0]) / e[1]), a = P[e[2] - 1], c = P[e[2]]; return { x: a[0] + (c[0] - a[0]) * t, z: a[1] + (c[1] - a[1]) * t, vx: (c[0] - a[0]) / e[1] * 60, vz: (c[1] - a[1]) / e[1] * 60 }; };
    w.setTimeOfDay(17 * 3600); let p = at(0); Object.assign(w.cam, { x: p.x, z: p.z, vx: 0, vz: 0, h: 2.5, pitch: 0 }); for (let i = 0; i < 4000; i++) { w.update(.05, w.cam); await sleep(4); if (w.stats.queued === 0 && i > 10) break; } for (let i = 0; i < 12; i++) { w.step(.05); await sleep(1); }
    const U = [], R = [], S = [], D = [], T = [], F = []; w.stats.latency.length = 0; const why = {}; let miss = 0, unready = 0, n = 0, t0 = performance.now(), last = t0, dist = 0; 
    // real time: the car moves by the wall clock, so slow streaming shows up as missing ground
    while (performance.now() - t0 < sec * 1000) {
      const now = performance.now(), dt = Math.min(.1, (now - last) / 1000); last = now; dist += 60 * dt; p = at(dist); Object.assign(w.cam, { ...p, yaw: Math.atan2(p.vx, -p.vz) }); w.step(dt); const e = performance.now() - now; F.push(e); U.push(w.stats.updateMs); R.push(w.stats.renderMs); S.push(w.stats.uploadMs); D.push(w.stats.drawCalls); T.push(w.stats.triangles); n++;
      if (!w.ground.ready(p.x, p.z)) miss++; for (const c of w.cells.values()) if (c.dist < 150 && c.state !== 'live') { unready++; const k = c.state + ' ' + c.cx + ',' + c.cy; why[k] = (why[k] || 0) + 1; break; } await sleep(Math.max(0, 16 - (performance.now() - now)));
    }
    globalThis.gc?.(); const pc = (a, k) => { a = a.slice().sort((x, y) => x - y); return a[Math.min(a.length - 1, a.length * k | 0)]; }, lat = w.stats.latency;
    return { why, n, km: dist / 1000, up: [pc(U, .5), pc(U, .95), pc(U, 1)], tot: [pc(F, .5), pc(F, .95), pc(F, 1)], mode: w.pool.mode, over: F.filter(v => v > 16).length, rend: [pc(R, .5), pc(R, .95), pc(R, 1)], sl: [pc(S, .5), pc(S, .95), pc(S, 1)], lat: [pc(lat, .5), pc(lat, .95), pc(lat, 1), lat.length], dc: [pc(D, .5), pc(D, 1)], tri: [pc(T, .5) / 1e6, pc(T, 1) / 1e6], miss: miss / n * 100, unready: unready / n * 100, buf: w.stats.bytes / 1e6, heap: performance.memory ? performance.memory.usedJSHeapSize / 1e6 : 0 };
  }, { sec, o, via }); await pg.close(); r.name = name; r.errs = errs; return r;
}
try {
  console.log(`Drive at 60 m/s for ${sec} s, preset ${q}, no rasterising. All times are main-thread CPU ms: p50 / p95 / max.`);
  for (const [name, o] of Object.entries(VARIANTS)) { if (only && name !== only) continue; const r = await run(name, o); rows.push(r); console.log(`\n${name}  (${r.n} frames, ${r.km.toFixed(2)} km, meshes built in: ${r.mode})\n  whole frame       ${r.tot.map(f).join('')}   ${r.over} frames over 16 ms\n  update()          ${r.up.map(f).join('')}\n  of which upload   ${r.sl.map(f).join('')}\n  render() submit   ${r.rend.map(f).join('')}   cull + shadow + reflection + main pass submission\n  cell latency      ${r.lat.slice(0, 3).map(f).join('')}   request to physics ready, ${r.lat[3]} cells\n  draw calls        ${r.dc.map(v => String(v).padStart(8)).join('')}   p50 / max, all passes\n  triangles (M)     ${r.tri.map(v => v.toFixed(2).padStart(8)).join('')}\n  frames with no ground under the car ${r.miss.toFixed(2)} %, with an unfinished cell within 150 m ${r.unready.toFixed(2)} %\n  mesh buffers ${r.buf.toFixed(0)} MB, JS heap ${r.heap.toFixed(0)} MB${arg('why') ? '\n  ' + JSON.stringify(r.why) : ''}${r.errs.length ? '\n  ERRORS ' + r.errs.slice(0, 3).join(' | ') : ''}`); }
} finally { await b.close(); srv.kill(); }
