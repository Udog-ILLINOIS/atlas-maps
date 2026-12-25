// CPU cost of the map engine during a scripted pan, zoom, tilt and rotate, with ablations that show what is a bottleneck
// and what is not. Software GL is used, so NOTHING here is a GPU timing: only main-thread CPU ms, long tasks, draw calls
// and triangles are evidence. Usage: node bench/maps-frame.mjs [--json]
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import os from 'node:os';
const require = createRequire('/opt/node-tools/node_modules/x.js'); const { chromium } = require('playwright'); const PORT = 8471;
const srv = spawn('node', [new URL('../tools/serve.mjs', import.meta.url).pathname], { env: { ...process.env, PORT } }); for (const k of ['SIGTERM', 'SIGINT']) process.once(k, () => { srv.kill(); process.exit(1); }); await new Promise(r => setTimeout(r, 500));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const q = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; }, f = v => +v.toFixed(2);
async function run(name, query, small, noDraw) {
  const page = await browser.newPage({ viewport: small ? { width: 320, height: 200 } : { width: 1000, height: 640 } });
  await page.addInitScript(() => { window.__long = []; new PerformanceObserver(l => { for (const e of l.getEntries()) window.__long.push([e.startTime, e.duration]); }).observe({ entryTypes: ['longtask'] }); });
  if (noDraw) await page.addInitScript(() => { for (const k of ['drawArrays', 'drawElements', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[k] = () => { }; });
  await page.goto(`http://127.0.0.1:${PORT}/apps/maps/index.html${query}`); await page.waitForFunction('window.__atlas?.app?.ready && __atlas.map.settled && __atlas.app.routerReady', null, { timeout: 60000 }); await page.waitForTimeout(800);
  const r = await page.evaluate(async () => {
    const m = __atlas.map, c = m.cam, S = m.stats; for (const k of ['frameCpuMs', 'labelMs', 'decodeMs', 'buildMs', 'uploadMs', 'labelSliceMs']) S[k].length = 0; const t0 = performance.now(), n0 = S.frames, l0 = __long.length; let dc = 0, tri = 0; const off = m.on('frame', () => { dc = Math.max(dc, S.drawCalls); tri = Math.max(tri, S.triangles); });
    const X = lon => (lon + 180) / 360, Y = lat => { const s = Math.sin(lat * Math.PI / 180); return .5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
    // key frames: lon, lat, zoom, bearing, pitch. 140 fixed steps, so every run draws the same pictures however slow the machine.
    const K = [[-80.19, 25.78, 12.5, 0, 0], [-80.14, 25.79, 13.4, 0, 0], [-80.133, 25.782, 16, 0, 0], [-80.133, 25.782, 16.4, -60, 60], [-80.17, 25.776, 15, -30, 55], [-80.1905, 25.77, 16, 20, 62], [-80.21, 25.765, 14.4, 0, 20], [-80.2, 25.785, 11.5, 0, 0]]; const N = 140;
    await new Promise(done => { let i = 0; const stop = m.animate(() => { const u = i / N * (K.length - 1), a = Math.min(K.length - 2, u | 0), t = u - a, e = t * t * (3 - 2 * t), v = K[a].map((x, k) => x + (K[a + 1][k] - x) * e); c.x = X(v[0]); c.y = Y(v[1]); c.zoom = v[2]; c.bearing = v[3]; c.pitch = v[4]; m.need = true; if (i++ >= N) { done(); return false; } }); });
    off(); const L = __long.slice(l0).map(x => x[1]); return { frames: S.frames - n0, wall: performance.now() - t0, cpu: [...S.frameCpuMs], label: [...S.labelMs], slice: [...S.labelSliceMs], decode: [...S.decodeMs], build: [...S.buildMs], upload: [...S.uploadMs], long: L, dc, tri, gpuMB: S.gpuBytes / 1e6, boot: __atlas.app.bootMs };
  }); await page.close();
  const o = { name, frames: r.frames, cpu_p50: f(q(r.cpu, .5)), cpu_p95: f(q(r.cpu, .95)), cpu_max: f(Math.max(...r.cpu)), js_over_50: r.cpu.filter(x => x > 50).length, place_p50: f(q(r.label, .5)), place_p95: f(q(r.label, .95)), slice_max: f(Math.max(0, ...r.slice)), decode_p95: f(q(r.decode, .95)), tessellate_p95: f(q(r.build, .95)), upload_p95: f(q(r.upload, .95)), longtasks: r.long.length, longest: f(Math.max(0, ...r.long)), drawcalls_max: r.dc, tris_max: r.tri, gpu_mb: f(r.gpuMB), boot_ms: f(r.boot) }; return o;
}
const only = process.argv.find(a => a.startsWith('--only='))?.slice(7); const rows = []; for (const [n, s, sm, nd] of [['full', '?aa=0'], ['labels off', '?aa=0&labels=0'], ['buildings off', '?aa=0&buildings=0'], ['no workers', '?aa=0&worker=0'], ['320x200 view', '?aa=0', true], ['GL draws stubbed out', '?aa=0', false, true], ['stubbed, no workers', '?aa=0&worker=0', false, true]]) if (!only || n.includes(only)) rows.push(await run(n, s, sm, nd));
await browser.close(); srv.kill();
if (process.argv.includes('--json')) console.log(JSON.stringify(rows)); else { console.log(`${os.cpus()[0].model} x${os.cpus().length}, load ${os.loadavg()[0].toFixed(1)}, software GL. Main-thread CPU ms per frame:`); console.table(rows); }
