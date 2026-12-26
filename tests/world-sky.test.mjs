// The sky over the player is never black: every direction, time of day, weather and quality, after a quality switch, after frames whose drawing was lost, and after the graphics context came back.
// ROOT=<other tree> checks another copy.
import test from 'node:test'; import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
const root = process.env.ROOT || fileURLToPath(new URL('..', import.meta.url)), PORT = 8204;
let pw; try { pw = createRequire(import.meta.url)('playwright'); } catch { pw = createRequire(import.meta.url)(execSync('npm root -g').toString().trim() + '/playwright'); }
test('upper sky', { timeout: 280000 }, async t => {
  const srv = spawn(process.execPath, ['tools/serve.mjs'], { cwd: root, env: { ...process.env, PORT }, stdio: 'ignore' }); await new Promise(r => setTimeout(r, 700)); let b;
  try {
    b = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); const pg = await b.newPage({ viewport: { width: 96, height: 72 } });
    await pg.goto(`http://localhost:${PORT}/apps/city/world/demo.html?bare&manual&q=min`); await pg.waitForFunction('window.__world', null, { timeout: 120000 });
    await pg.evaluate(() => {
      const w = window.__world, r = w.renderer, g = r.getContext();
      window.look = () => { const o = []; for (const pitch of [.35, 1.1]) for (let k = 0; k < 4; k++) { Object.assign(w.cam, { abs: true, h: 400, yaw: k * Math.PI / 2 + .2, pitch }); w.step(.016); const m = w.main(), p = new Float32Array(4); e = w.mats.g.uniforms.uExposure.value; // times exposure: what reaches the screen before the tone curve
        r.setRenderTarget(m); for (const [x, y] of [[.2, .9], [.5, .75], [.8, .9], [.5, .97]]) { g.readPixels(x * m.width | 0, y * m.height | 0, 1, 1, g.RGBA, g.FLOAT, p); o.push([p[0] * e, p[1] * e, p[2] * e]); } r.setRenderTarget(null); } return o; };
      window.sky = (h, weather) => { w.setTimeOfDay(h * 3600); w.setWeather(weather, true); w.step(.016); return look(); };
      window.tour = q => { if (q) w.setQuality(q); const o = {}; for (const h of [7, 12, 17.5, 19.2, 0]) for (const c of ['clear', 'cloudy', 'rain', 'storm', 'fog']) o[`${w.quality} ${h}h ${c}`] = sky(h, c); return o; };
    });
    const lum = c => c[0] * .25 + c[1] * .6 + c[2] * .15, sound = (name, S, least) => { for (const c of S) { assert.ok(c.every(Number.isFinite), `${name}: not a number ${c}`); assert.ok(lum(c) > least, `${name}: black (${c.map(v => v.toFixed(5))})`); } };
    // a white wall in the sun shows at about 1; a day sky, however stormy, shows at 1/20 of that or more, a night sky at 1/500
    const least = name => / (7|12|17.5)h/.test(name) ? .05 : 2e-3;
    for (const q of ['', 'low', 'med', 'high', 'min']) await t.test('quality ' + (q || 'min at the start'), async () => { const T = Object.entries(await pg.evaluate(q => tour(q), q)), dark = T.map(([n, S]) => [Math.min(...S.map(lum)), n]).sort((a, b) => a[0] - b[0]); t.diagnostic('darkest: ' + dark.slice(0, 3).map(d => d[1] + ' ' + d[0].toFixed(4)) + '; by day ' + dark.filter(d => least(d[1]) > .01).slice(0, 2).map(d => d[1] + ' ' + d[0].toFixed(3))); for (const [n, S] of T) sound(n, S, least(n)); });
    await t.test('noon is blue', async () => { const S = await pg.evaluate(() => sky(12, 'clear')); const m = [0, 1, 2].map(i => S.reduce((a, c) => a + c[i], 0) / S.length); assert.ok(m[2] > m[0] * 1.3, m.join()); });
    await t.test('after 700 frames whose drawing was lost', async () => { sound('lost frames 12h', await pg.evaluate(() => { const w = __world, d = w.renderer.render; w.renderer.render = () => {}; for (let i = 0; i < 700; i++) w.step(.033); w.renderer.render = d; return look(); }), .05); });
    await t.test('after the context came back', async () => {
      const S = await pg.evaluate(async () => { const w = __world, c = w.renderer.domElement, x = w.renderer.getContext().getExtension('WEBGL_lose_context'), once = n => new Promise(r => c.addEventListener(n, r, { once: true })), wait = ms => new Promise(r => setTimeout(r, ms)); const a = once('webglcontextlost'); x.loseContext(); await a; await wait(100); const k = once('webglcontextrestored'); x.restoreContext(); await k; await wait(50); w.step(.016); return look(); });
      sound('restored 12h', S, .05);
    });
  } finally { await b?.close(); srv.kill(); }
});
