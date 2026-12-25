// Free roam ("Play anywhere") end to end: ?at=lon,lat,heading in Chicago, in a real browser with software GL.
// Tiles come from data/raw/ofm; a tile that is not there yet is fetched once from OpenFreeMap and kept.
import test from 'node:test'; import assert from 'node:assert/strict'; import { spawn, execFileSync } from 'node:child_process'; import { createRequire } from 'node:module'; import { dirname, join } from 'node:path'; import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import { parseAt, frameOf, mapHref, explain } from '../apps/city/live/session.js';
const root = new URL('..', import.meta.url).pathname, KEEP = join(root, 'data/raw/ofm/'), PORT = +(process.env.CITY_PORT || 8464), SHOTS = process.env.CITY_SHOTS; mkdirSync(KEEP, { recursive: true }); if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const TEMPLATE = 'https://tiles.openfreemap.org/planet/test/{z}/{x}/{y}.pbf', current = () => JSON.parse(execFileSync('curl', ['-sSf', '-m', '20', 'https://tiles.openfreemap.org/planet'], { maxBuffer: 1 << 24 })).tiles[0]; let real;
function tile(z, x, y) { const f = `${KEEP}${z}_${x}_${y}.pbf`; if (!existsSync(f)) { real ??= current(); execFileSync('curl', ['-sSf', '--compressed', '-m', '30', '-o', f + '.tmp', real.replace('{z}', z).replace('{x}', x).replace('{y}', y)]); renameSync(f + '.tmp', f); } return readFileSync(f); }

test('address: reads ?at=, refuses nonsense, links back to the same spot', () => {
  const a = parseAt('?at=-87.652,41.942,90&from=map&to=-87.6,41.9'); assert.equal(a.lon, -87.652); assert.ok(Math.abs(a.heading - Math.PI / 2) < 1e-9); assert.equal(a.to.lat, 41.9); assert.equal(a.from, 'map');
  for (const q of ['', '?at=x', '?at=,41', '?at=200,3', '?at=0,89']) assert.equal(parseAt(q), null, q); assert.deepEqual(frameOf(-87.652, 41.942), [-87.65, 41.94]); assert.equal(mapHref('../maps/index.html?x', -87.65, 41.9, -Math.PI / 2), '../maps/index.html?at=-87.650000,41.900000,270');
  for (const e of [{ code: 'NO_ROADS' }, { blocked: true }, { code: 'TILES' }, {}]) assert.equal(explain(e).length, 2);
});

test('browser', { timeout: 1500000 }, async t => {
  const req = createRequire(join(dirname(process.execPath), '..', 'lib', 'node_modules', 'x.js')); let pw; try { pw = createRequire(import.meta.url)('playwright'); } catch { pw = req('playwright'); }
  const server = spawn(process.execPath, [join(root, 'tools/serve.mjs')], { env: { ...process.env, PORT }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => server.stdout.once('data', r));
  const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); t.after(async () => { await browser.close(); server.kill(); });
  const net = { off: false, asked: new Set() };
  async function open(q, opts = {}) {
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, ...opts }), errors = []; await ctx.addInitScript(() => { try { localStorage.setItem('biscayne.settings', JSON.stringify({ quality: 'low', resScale: 0.5 })); } catch {} });
    await ctx.route('https://tiles.openfreemap.org/**', r => { if (net.off) return r.abort(); const u = r.request().url(), m = u.match(/(\d+)\/(\d+)\/(\d+)\.pbf/), headers = { 'access-control-allow-origin': '*' }; try { if (!m) return r.fulfill({ headers, contentType: 'application/json', body: JSON.stringify({ tiles: [TEMPLATE], minzoom: 0, maxzoom: 14 }) }); net.asked.add(m[0]); return r.fulfill({ headers, contentType: 'application/x-protobuf', body: tile(m[1], m[2], m[3]) }); } catch { return r.abort(); } });
    const page = await ctx.newPage(); page.setDefaultTimeout(150000); page.on('console', m => { if (m.type() === 'error' || /GL_INVALID|GL ERROR/.test(m.text())) errors.push(m.text()); }); page.on('pageerror', e => errors.push(String(e.stack || e))); await page.goto(`http://127.0.0.1:${PORT}/apps/city/index.html${q}`);
    const ev = (f, a) => page.evaluate(f, a); return { ctx, page, errors, ev, shot: n => SHOTS && page.screenshot({ path: join(SHOTS, n + '.jpg'), type: 'jpeg', timeout: 120000 }), landed: () => page.waitForFunction(() => window.__city?.G.mode === 'failed' || (window.__city?.G.mode === 'play' && !__city.G.hold && !__city.rig.busy && __city.G.playT > 0.3), null, { timeout: 300000 }) };
  }
  const settle = p => p.waitForFunction(() => { const n = __city.G.frame; return new Promise(r => { const f = () => (__city.G.frame > n + 3 ? r(true) : setTimeout(f, 50)); f(); }); }, null, { timeout: 60000 });

  await t.test('no answer from the tiles: says so, and Try again works', async () => {
    net.off = true; const { ctx, page, landed } = await open('?at=-87.652,41.942,0&from=map'); await landed(); assert.match(await page.innerText('.drop'), /does not answer/); assert.match(await page.getAttribute('.drop a', 'href'), /maps\/index\.html\?at=-87\.652/);
    net.off = false; await page.click('text=Try again'); await landed(); assert.equal(await page.evaluate(() => __city.G.mode), 'play'); await ctx.close();
  });
  await t.test('middle of the lake: no road, back to the map', async () => { const { ctx, page, landed } = await open('?at=-87.2,42.0,0&from=map'); await landed(); assert.match(await page.innerText('.drop'), /No road here/); await ctx.close(); });
  await t.test('Chicago: seated, drives, map, GPS, police, back to map', async () => {
    const { ctx, page, errors, ev, shot, landed } = await open('?at=-87.652,41.942,0&from=map'); await landed(); assert.equal(await ev(() => __city.G.mode), 'play');
    const a = await ev(() => ({ mode: __city.sim.state.player.mode, at: __city.here(), title: document.querySelector('.title').hidden, boot: __city.stats.boot, miss: !!__city.sim.state.mission })); t.diagnostic(JSON.stringify(a)); assert.equal(a.mode, 'car'); assert.ok(a.title); assert.ok(!a.miss); assert.ok(Math.hypot((a.at.lon + 87.652) * 82700, (a.at.lat - 41.942) * 111200) < 250, 'starts far from the chosen spot');
    await settle(page); const hud = await ev(() => [__city.hud.e.st?.textContent, __city.hud.e.hd?.textContent, document.querySelector('.chart').innerText]); t.diagnostic(JSON.stringify(hud)); assert.ok(hud.join('').trim().length > 5, 'no street name'); await shot('l-start');
    await page.keyboard.down('KeyW'); await ev(() => __city.fast(4)); const v = await ev(() => __city.sim.state.stats.distance); await page.keyboard.up('KeyW'); assert.ok(v > 15, `moved ${v} m`);
    await page.keyboard.press('KeyM'); await page.waitForSelector('.mapscreen:not([hidden])'); await settle(page); await page.mouse.click(700, 180); await page.waitForFunction(() => __city.nav.route || __city.nav.error); await settle(page); await shot('l-map'); assert.match(await page.innerText('.mapcredit'), /OpenStreetMap/); await page.keyboard.press('KeyM'); const r = await ev(() => ({ err: __city.nav.error, m: __city.nav.route?.total, ms: __city.nav.ms })); t.diagnostic(`route ${JSON.stringify(r)}`); assert.ok(r.m > 50);
    const d0 = await ev(() => { __city.autopilot(true); return __city.sim.state.stats.distance; }); let ms = 0; for (let i = 0; i < 6; i++) { ms = await ev(() => __city.fast(10)); await page.waitForTimeout(300); } const d1 = await ev(() => { __city.autopilot(false); return __city.sim.state.stats.distance; }); t.diagnostic(`drove ${(d1 - d0).toFixed(0)} m in 60 s, ${ms.toFixed(2)} ms per step`); assert.ok(d1 - d0 > 200); await settle(page); await shot('l-drive');
    await ev(() => { __city.setWanted(3); __city.fast(1); }); await settle(page); assert.ok(await ev(() => !__city.hud.e.pur.hidden)); await shot('l-chase'); await ev(() => __city.setWanted(0));
    assert.ok(await ev(() => __city.sim.state.stores.length > 0 && __city.sim.state.jobs.length > 0), 'nothing to do nearby');
    const at = await ev(() => __city.here()); await page.keyboard.press('Escape'); await page.waitForSelector('.panel:not([hidden])'); assert.deepEqual(errors, []); await page.click('.panel >> text=Back to map'); await page.waitForURL(/apps\/maps\/index\.html\?at=/); const back = parseAt(new URL(page.url()).search); assert.ok(Math.abs(back.lon - at.lon) < 1e-3 && Math.abs(back.lat - at.lat) < 1e-3); await ctx.close();
  });
  await t.test('asks only for tiles near the player', () => { const z14 = [...net.asked].filter(k => k.startsWith('14/')); t.diagnostic(`${net.asked.size} different tiles, ${z14.length} at zoom 14`); assert.ok(z14.length < 90); });
  await t.test('frame moves past 12 km and the drive goes on', async () => {
    const { ctx, page, errors, ev, landed } = await open('?at=-87.652,41.942,0'); await landed(); const before = await ev(() => { const p = __city.sim.state.player; p.money = 4321; return __city.here(); }); await ev(() => __city.reframe()); await landed(); const s = await ev(() => ({ here: __city.here(), money: __city.sim.state.player.money, mode: __city.sim.state.player.mode })); assert.equal(s.money, 4321); assert.equal(s.mode, 'car'); assert.ok(Math.abs(s.here.lon - before.lon) < 3e-3); assert.deepEqual(errors, []); await ctx.close();
  });
  await t.test('phone: thumb controls drive the car', async () => {
    const { ctx, page, errors, ev, shot, landed } = await open('?at=-87.652,41.942,0&from=map', { viewport: { width: 740, height: 360 }, hasTouch: true, isMobile: true }); await landed(); assert.ok(await ev(() => __city.input.device === 'touch' && document.querySelector('.touch') && !document.querySelector('.touch').hidden)); await settle(page); await shot('l-touch');
    const b = await ev(() => { const e = document.querySelector('[data-act="gas"]'); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }); assert.ok(b, 'no gas pedal'); const c = await ctx.newCDPSession(page); await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b[0], y: b[1] }] }); await ev(() => __city.fast(4)); const d = await ev(() => __city.sim.state.stats.distance); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); assert.ok(d > 12, `moved ${d} m`); assert.deepEqual(errors, []); await ctx.close();
  });
});
