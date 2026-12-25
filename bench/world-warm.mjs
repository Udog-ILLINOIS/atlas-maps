// What the first picture costs on the main thread with and without world.warm(), and what options.cheap saves at the hover height. Drawing itself is stubbed (software GL would hide the rest).
// PORT=8194 node bench/world-warm.mjs
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs'; import { spawn } from 'node:child_process';
const PORT = process.env.PORT || 8194, srv = spawn('node', [new URL('../tools/serve.mjs', import.meta.url).pathname], { env: { ...process.env, PORT }, stdio: 'ignore' }); await new Promise(r => setTimeout(r, 700));
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); let errs = 0;
try {
  for (const warm of [0, 1, 0, 1]) {
    const ctx = await b.newContext({ viewport: { width: 320, height: 180 } }), pg = await ctx.newPage(); pg.on('pageerror', e => { errs++; console.log('PAGE', e.message); }); pg.on('console', m => { if (/GL_INVALID|INVALID_|WebGLProgram/.test(m.text()) && errs++ < 5) console.log(m.text().slice(0, 300)); });
    await pg.goto(`http://localhost:${PORT}/apps/city/world/demo.html?bare&manual&q=med`); await pg.waitForFunction('window.__world', null, { timeout: 120000 });
    console.log(warm ? 'warm()  ' : 'no warm ', JSON.stringify(await pg.evaluate(async warm => {
      const w = window.__world, gl = document.querySelector('canvas').getContext('webgl2'); for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) gl[k] = () => {}; w.setTimeOfDay(20 * 3600); let ok = false; w.whenReady(w.cam.x, w.cam.z, 200).then(() => { ok = true; }); const t = performance.now(); while (!ok && performance.now() - t < 90000) { w.update(.05, { x: w.cam.x, z: w.cam.z }); await new Promise(r => setTimeout(r, 4)); }
      const programs = w.stats.programs, r = warm ? await w.warm() : null; let first = performance.now(); w.step(.016); first = performance.now() - first; let second = 0; for (let i = 0; i < 6; i++) { const a = performance.now(); w.step(.016); second = Math.max(second, performance.now() - a); }
      w.cam.h = 330; w.cam.pitch = -.5; for (let i = 0; i < 4; i++) w.step(.016); const full = [w.stats.drawCalls, w.stats.triangles]; w.options.cheap = true; for (let i = 0; i < 4; i++) w.step(.016); const cheap = [w.stats.drawCalls, w.stats.triangles]; w.options.cheap = false; w.step(.016); w.step(.016); void programs; return { warm: r, firstFrameMs: Math.round(first), worstOfNext6Ms: Math.round(second), hoverFull: full, hoverCheap: cheap, hoverBack: [w.stats.drawCalls, w.stats.triangles] };
    }, warm))); await ctx.close();
  } console.log('errors', errs);
} finally { await b.close(); srv.kill(); }
