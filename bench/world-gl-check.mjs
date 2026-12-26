// Drives 3.6 km at 60 m/s (60 s of game time) WITH real drawing and counts every WebGL error the browser reports, with traffic and people on screen,
// changes the quality preset on the way, then crosses the same ground again to see whether memory comes back. Exits 1 on any GL error.
// Control: --control puts back the bug this check was written for (far meshes drawn while visible === undefined, before their upload); it must then fail.
// It starts at 'min' (the level weak machines start on) and passes through low, min, high and med in every lap.
// usage: node bench/world-gl-check.mjs [--start min] [--sec 60] [--laps 2] [--port 8192] [--control 1]
import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
const root = fileURLToPath(new URL('..', import.meta.url)), arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : +process.argv[i + 1]; }, port = arg('port', 8192), sec = arg('sec', 60), laps = arg('laps', 2), at0 = process.argv.indexOf('--start'), start = at0 < 0 ? 'min' : process.argv[at0 + 1];
let pw; try { pw = createRequire(import.meta.url)('playwright'); } catch { pw = createRequire(import.meta.url)(execSync('npm root -g').toString().trim() + '/playwright'); }
const srv = spawn(process.execPath, ['tools/serve.mjs'], { cwd: root, env: { ...process.env, PORT: port }, stdio: 'ignore' }); await new Promise(r => setTimeout(r, 700));
const b = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), errs = new Map(); let bad = 0;
try {
  const pg = await b.newPage({ viewport: { width: 192, height: 108 } }), note = t => { bad++; const k = t.replace(/0x[0-9a-f]+/g, '').slice(0, 900); errs.set(k, (errs.get(k) || 0) + 1); };
  pg.on('console', m => { if (/INVALID_|GL_OUT|WebGL:/.test(m.text())) note(m.text()); else if (m.type() === 'error') note(m.text()); }); pg.on('pageerror', e => note('page error ' + e.message));
  if (arg('control', 0)) await pg.route('**/world/world.js', r => { const s = readFileSync(root + 'apps/city/world/world.js', 'utf8'), t = s.replace('!!f.live &&', 'f.live &&'); if (s === t) throw new Error('control found nothing to remove'); r.fulfill({ body: t, contentType: 'text/javascript' }); });
  if (arg('trace', 0)) await pg.addInitScript(() => { // name the first failing draws: slow, only for hunting
    const G = WebGL2RenderingContext.prototype, sz = new WeakMap(), bd = G.bufferData; let n = 0; G.bufferData = function (t, a, ...r) { bd.call(this, t, a, ...r); const q = this.getParameter(t === 34963 ? this.ELEMENT_ARRAY_BUFFER_BINDING : this.ARRAY_BUFFER_BINDING); if (q) sz.set(q, typeof a === 'number' ? a : a.byteLength); };
    for (const k of ['drawElements', 'drawElementsInstanced']) { const f = G[k]; G[k] = function (m, c, t, o, i) { const q = this.getParameter(this.ELEMENT_ARRAY_BUFFER_BINDING), need = o + c * (t === 5125 ? 4 : 2); f.call(this, m, c, t, o, i); if ((sz.get(q) || 0) < need && n++ < 14) { const bufs = []; for (const g of window.__geos?.() || []) if (g.index?.count === c || g.index?.buffer === q) bufs.push([g.userData.tag || g.name || g.type, g.index.count, g.index.buffer === q, g.userData.dead]); console.log('WebGL: TRACE frame ' + window.__k + ' q ' + q + ' vao ' + this.getParameter(this.VERTEX_ARRAY_BINDING) + ' rt ' + this.getParameter(this.FRAMEBUFFER_BINDING) + ' ' + k + ' count ' + c + ' type ' + t + ' off ' + o + ' inst ' + i + ' has ' + sz.get(q) + ' ' + JSON.stringify(bufs) + new Error().stack.split('\n').slice(2, 9).join('|').replace(/http:\/\/[^/]*/g, '')); } }; }
  });
  await pg.goto(`http://localhost:${port}/apps/city/world/demo.html?bare&manual&q=${start}`); await pg.waitForFunction('window.__world', null, { timeout: 120000 });
  for (let lap = 0; lap < laps; lap++) {
    const r = await pg.evaluate(async ({ sec, lap }) => {
      const w = window.__world, sleep = ms => new Promise(r => setTimeout(r, ms)); await w.farDone; const P = [[800, 2600], [1000, 1500], [1220, 860], [1400, 300], [2900, 500], [4700, 350]], L = []; let s = 0; for (let i = 1; i < P.length; i++) { const l = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); L.push([s, l, i]); s += l; }
      const N = sec * 10; let geos = 0; for (let k = 0; k < N; k++) {
        window.__k = k; let d = k * 6 % (2 * s); if (d > s) d = 2 * s - d; const e = L.findLast(e => e[0] <= d), t = (d - e[0]) / e[1], a = P[e[2] - 1], c = P[e[2]], x = a[0] + (c[0] - a[0]) * t, z = a[1] + (c[1] - a[1]) * t; Object.assign(w.cam, { x, z, h: 2.5, pitch: 0, vx: (c[0] - a[0]) / e[1] * 60, vz: (c[1] - a[1]) / e[1] * 60, yaw: Math.atan2(c[0] - a[0], -(c[1] - a[1])) });
        if (k % 50 === 0) w.setState(w.parade(x, z, w.cam.yaw, { side: 2, start: 9, gap: 7, peds: 12 })); if (k % (N >> 2) === N >> 3) w.setQuality(['low', 'min', 'high', 'med'][(k / (N >> 2) | 0) % 4]); w.step(.1); geos = Math.max(geos, w.renderer.info.memory.geometries); await sleep(1);
      }
      const e = w.renderer.getContext().getError(); return { frames: N, glError: e, geosPeak: geos, geosNow: w.renderer.info.memory.geometries, textures: w.renderer.info.memory.textures, MB: +(w.stats.bytes / 1e6).toFixed(1), cells: w.cells.size, q: w.quality };
    }, { sec, lap }); if (r.glError) bad++; console.log('lap', lap + 1, JSON.stringify(r));
  }
  console.log(bad ? 'GL/page errors: ' + JSON.stringify([...errs]) : 'no GL or page errors');
} finally { await b.close(); srv.kill(); }
process.exit(bad ? 1 : 0);
