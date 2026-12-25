// End-to-end test of Biscayne in a real browser (software GL). Drives the page through keyboard, mouse and touch.
// Long stretches run through __city.fast(), which steps the same sim + input + GPS code without drawing.
import test from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { createRequire } from 'node:module'; import { dirname, join } from 'node:path'; import { mkdirSync } from 'node:fs';
const req = createRequire(join(dirname(process.execPath), '..', 'lib', 'node_modules', 'x.js')); let pw; try { pw = createRequire(import.meta.url)('playwright'); } catch { pw = req('playwright'); }
const PORT = +(process.env.CITY_PORT || 8463), root = new URL('..', import.meta.url).pathname, SHOTS = process.env.CITY_SHOTS; if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let server, browser;
test.before(async () => {
  server = spawn(process.execPath, [join(root, 'tools/serve.mjs')], { env: { ...process.env, PORT }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => server.stdout.once('data', r));
  browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
});
test.after(async () => { await browser?.close(); server?.kill(); });
async function open(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, ...opts }), page = await ctx.newPage(), errors = []; page.setDefaultTimeout(150000); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', e => errors.push(String(e.stack || e)));
  await page.addInitScript(() => { try { if (!localStorage.getItem('biscayne.settings')) localStorage.setItem('biscayne.settings', JSON.stringify({ quality: 'low', resScale: 0.5 })); } catch {} });
  await page.goto(`http://127.0.0.1:${PORT}/apps/city/`); await page.waitForFunction(() => window.__city?.stats.boot.ready, null, { timeout: 180000 }); return { ctx, page, errors, ev: (f, a) => page.evaluate(f, a), shot: n => SHOTS && page.screenshot({ path: join(SHOTS, n + '.jpg'), type: 'jpeg', timeout: 120000 }) };
}
const landed = p => p.waitForFunction(() => __city.G.mode === 'play' && !__city.rig.busy && __city.G.playT > 0.3, null, { timeout: 120000 });
const settle = p => p.waitForFunction(() => { const n = __city.G.frame; return new Promise(r => { const f = () => (__city.G.frame > n + 3 ? r(true) : setTimeout(f, 50)); f(); }); }, null, { timeout: 60000 });

test('desktop: boot, walk, drive, map, wanted, phone, wheel, first job', { timeout: 900000 }, async t => {
  const { ctx, page, errors, ev, shot } = await open();
  await t.test('boots to the title without errors', async () => { assert.deepEqual(errors, []); assert.ok(await page.isVisible('text=New game')); assert.equal(await page.locator('.pylon .lit').count(), 8); });
  await t.test('new game starts and the player walks with W', async () => {
    await page.click('text=New game'); await landed(page); const a = await ev(() => { const p = __city.sim.state.player; return [p.x, p.z, p.mode]; }); assert.equal(a[2], 'foot');
    await page.keyboard.down('KeyW'); await ev(() => __city.fast(1.5)); await page.keyboard.up('KeyW'); const b = await ev(() => { const p = __city.sim.state.player; return [p.x, p.z]; }); assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > 1.2, `moved ${Math.hypot(a[0] - b[0], a[1] - b[1])}`);
  });
  await t.test('tells a new player what to do', async () => { await settle(page); assert.ok(await ev(() => !!__city.sim.state.mission?.objective && !__city.hud.e.obj.hidden)); });
  await t.test('gets into a car and drives 30 s on autopilot', async () => {
    await ev(() => __city.autopilot(true)); let car = false; for (let i = 0; i < 24 && !car; i++) { await ev(() => __city.fast(2.5)); car = await ev(() => __city.sim.state.player.mode === 'car'); } assert.ok(car, 'never entered a car');
    const d0 = await ev(() => __city.sim.state.stats.distance ?? 0), ms = await ev(() => __city.fast(30)), d1 = await ev(() => __city.sim.state.stats.distance ?? 0); t.diagnostic(`sim+input+gps step ${ms.toFixed(2)} ms, drove ${(d1 - d0).toFixed(0)} m in 30 s`); assert.ok(d1 - d0 > 80, `drove only ${d1 - d0} m`); await ev(() => __city.autopilot(false)); await settle(page); await shot('t-drive');
  });
  await t.test('map: a click sets a waypoint and a route appears', async () => {
    await page.keyboard.press('KeyM'); await page.waitForSelector('.mapscreen:not([hidden])'); await settle(page); await page.mouse.click(640, 330); await page.waitForFunction(() => __city.nav.route || __city.nav.error, null, { timeout: 20000 }).catch(() => {}); await page.keyboard.press('KeyM');
    await page.waitForFunction(() => __city.nav.way && __city.nav.route, null, { timeout: 60000 }); const r = await ev(() => ({ ms: __city.nav.ms, total: __city.nav.route.total, turn: !__city.hud.e.guide.hidden })); t.diagnostic(`route ${r.total.toFixed(0)} m in ${r.ms.toFixed(2)} ms`); assert.ok(r.total > 50); assert.ok(r.ms < 60); await settle(page); await shot('t-route');
  });
  await t.test('reroutes within one second after leaving the route', async () => { const q = await ev(async () => { const n = __city.nav, p = { x: n.route.pts[0] + 400, z: n.route.pts[1] + 400 }, old = n.route; n.last = -1e9; const t0 = performance.now(); let g = 0; while (n.route === old && g < 3) { n.update(0.05, p, true); g += 0.05; await new Promise(r => setTimeout(r, 5)); } return { g, wall: performance.now() - t0, same: n.route === old }; }); assert.ok(!q.same); assert.ok(q.g <= 1, `took ${q.g} s`); });
  await t.test('pursuit display shows level and what the police know', async () => { await ev(() => { __city.nav.setWaypoint(null); __city.setWanted(3); }); await ev(() => __city.fast(0.5)); await settle(page); const w = await ev(() => ({ on: document.querySelectorAll('.lamps i.on').length, label: __city.hud.e.pst.textContent, hidden: __city.hud.e.pur.hidden })); assert.equal(w.hidden, false); assert.ok(w.on >= 1); assert.ok(w.label.length > 5); await shot('t-wanted'); await ev(() => __city.setWanted(0)); });
  await t.test('phone opens, every app renders', async () => { await page.keyboard.press('KeyP'); await page.waitForSelector('.phone:not([hidden])'); for (const a of ['jobs', 'contacts', 'messages', 'feed', 'bank', 'weather', 'radio']) { await ev(x => __city.phone.go(x), a); assert.ok((await page.locator('.phone .app').innerText()).length > 5, a); } await shot('t-phone'); await page.keyboard.press('KeyP'); });
  await t.test('weapon wheel: opens at once, slows time, selects', async () => {
    await ev(() => { const p = __city.sim.state.player; if (p.mode === 'car') __city.fast(0.1); }); const n = await ev(() => __city.sim.state.player.weapons.length); await page.keyboard.down('Tab'); await page.waitForSelector('.wheel:not([hidden])', { timeout: 5000 }); await settle(page); assert.ok(await ev(() => __city.G.slow <= 0.3)); if (n > 1) await ev(() => __city.hud && (document.querySelector('.wheel').hidden === false)); await page.waitForTimeout(250); await page.keyboard.press('Digit1'); await page.keyboard.up('Tab'); await settle(page); assert.equal(await ev(() => __city.sim.state.player.slot), 0);
  });
  await t.test('the bot finishes the first job', async () => {
    await ev(() => __city.autopilot(true)); let done = 0, log = ''; for (let i = 0; i < 90 && !done; i++) { const s = await ev(() => { __city.fast(8); const q = __city.sim.state, m = q.mission; if (!m && q.jobs?.length && !q.stats.missions) { const j = q.jobs.find(x => x.kind === 'story' && !x.locked); if (j) __city.nav.setWaypoint({ x: j.x, z: j.z }); } return { done: q.stats.missions, m: m && [m.name, m.step, m.objective, m.state], p: [q.player.mode, Math.round(q.player.health), Math.round(q.player.x), Math.round(q.player.z)], w: q.wanted.stars }; }); const l = JSON.stringify(s); if (l !== log) log = l; done = s.done; if (i % 5 === 0 || done) t.diagnostic(`${(i + 1) * 8} s ${l}`); }
    assert.ok(done >= 1, 'first job not finished: ' + log); await ev(() => __city.autopilot(false));
  });
  await t.test('saves and offers Continue; the save code round-trips', async () => { assert.ok(await ev(() => __city.save())); const ok = await ev(async () => { const m = await import('/apps/city/ui/settings.js'), s = m.readSave(), c = m.saveCode(s); return JSON.stringify(m.parseSaveCode(c)) === JSON.stringify(s) && m.parseSaveCode(c.slice(0, -5) + 'xxxxx') === null; }); assert.ok(ok); await page.reload(); await page.waitForFunction(() => window.__city?.stats.boot.ready, null, { timeout: 180000 }); await page.click('text=Continue'); await landed(page); assert.ok(await ev(() => __city.sim.state.stats.missions >= 1)); });
  assert.deepEqual(errors, []); await ctx.close();
});

for (const [name, w, hh] of [['portrait', 390, 844], ['landscape', 844, 390]]) test(`touch ${name}: controls work, stay on screen and do not overlap`, { timeout: 400000 }, async () => {
  const { ctx, page, errors, ev, shot } = await open({ viewport: { width: w, height: hh }, hasTouch: true, isMobile: true }); await page.tap('text=New game'); await landed(page); await settle(page);
  const boxes = () => ev(() => [...document.querySelectorAll('.tb')].filter(b => b.offsetParent && getComputedStyle(b).visibility !== 'hidden').map(b => { const r = b.getBoundingClientRect(); return { a: b.dataset.act, x: r.x, y: r.y, w: r.width, h: r.height }; }));
  const check = async () => { const b = await boxes(); assert.ok(b.length >= 7); for (const q of b) { assert.ok(q.x >= 0 && q.y >= 0 && q.x + q.w <= w && q.y + q.h <= hh, `${q.a} is off screen`); assert.ok(q.w >= 44 && q.h >= 44, `${q.a} too small`); } for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) { const p = b[i], q = b[j], ox = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x), oy = Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y); assert.ok(ox <= 6 || oy <= 6, `${p.a} overlaps ${q.a}`); } assert.ok(await ev(() => document.documentElement.scrollWidth <= innerWidth)); };
  await check(); await shot('t-touch-foot-' + name);
  const c = await ctx.newCDPSession(page), pt = (x, y) => [{ x, y, id: 1 }], a = await ev(() => { const p = __city.sim.state.player; return [p.x, p.z]; }); await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(90, hh - 100) }); await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(90, hh - 160) }); await ev(() => __city.fast(1.5)); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); const b = await ev(() => { const p = __city.sim.state.player; return [p.x, p.z]; }); assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > 1.2, 'stick did not move the player');
  await ev(() => __city.autopilot(true)); for (let i = 0; i < 24; i++) { await ev(() => __city.fast(2.5)); if (await ev(() => __city.sim.state.player.mode === 'car')) break; } await ev(() => __city.autopilot(false)); await settle(page); await check(); await shot('t-touch-car-' + name);
  await page.tap('[data-act=map]'); await page.waitForSelector('.mapscreen:not([hidden])'); await page.tap('.mapclose'); await page.tap('[data-act=phone]'); await page.waitForSelector('.phone:not([hidden])'); assert.deepEqual(errors, []); await ctx.close();
});
