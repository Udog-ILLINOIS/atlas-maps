// The map outside Miami: streaming, falling back, search and directions, with no network at all (tests/helpers/world-rig.mjs).
import test from 'node:test'; import assert from 'node:assert/strict'; 
import { rig, stray, longestBare } from './helpers/world-rig.mjs'; import { parsePoint, fromPhoton } from '../apps/maps/world.js'; import { network } from '../apps/maps/localroute.js'; import { loader } from '../core/load.js'; import { openPack } from '../core/source.js';
const go = (p, lon, lat, zoom) => p.evaluate(v => { const m = __atlas.map, c = m.cam; __atlas.app.input.stop(); c.lngLat = [v[0], v[1]]; c.zoom = v[2]; m.clampCam(); c.update(); m.need = m.placeNow = true; }, [lon, lat, zoom]);
const UTRECHT = { features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [5.1215, 52.0907] }, properties: { osm_type: 'W', osm_id: 1, osm_key: 'tourism', osm_value: 'attraction', type: 'house', name: 'Domtoren', street: 'Domplein', housenumber: '21', city: 'Utrecht', country: 'Netherlands', countrycode: 'NL' } }] };

test('typed coordinates and search answers are read correctly', () => {
  assert.deepEqual(parsePoint('41.94, -87.65'), [-87.65, 41.94]); assert.deepEqual(parsePoint('33.5 S 151.2 E'), [151.2, -33.5]); for (const q of ['', '12', '95.0, 10', '41 main st', '10, 200']) assert.equal(parsePoint(q), null, q);
  const r = fromPhoton(UTRECHT.features[0]); assert.equal(r.title, 'Domtoren'); assert.equal(r.subtitle, 'Domplein 21, Utrecht, Netherlands'); assert.deepEqual(r.lonlat, [5.1215, 52.0907]);
});
test('streets that cross at a point both lines own are joined; a bridge over a street is not', () => {
  const l = (g, lv = 0) => ({ g, lv, layer: lv, c: 5, fl: 0, ow: 0 }), arms = (lines) => { const n = network([{ lines, names: [], sig: null }]), d = n.pts.map(() => 0); for (const k of n.links) { d[k.a]++; d[k.b]++; } return Math.max(...d); };
  const a = [100, 500, 500, 500, 900, 500], b = [500, 100, 500, 500, 500, 900]; assert.equal(arms([l(a), l(b)]), 4, 'shared vertex'); assert.equal(arms([l([100, 500, 900, 500]), l([500, 100, 500, 900])]), 4, 'plain crossing'); assert.equal(arms([l(a), l(b, 1)]), 1, 'different levels');
});
test('our own packs: open sea has no file and is still a tile, a hole is not', async () => {
  const dir = new URL('../data/world/', import.meta.url).href, p = await openPack('world', dir), j = await loader(dir).loadJSON('tiles/index.json'); assert.equal(j.schema, 'omt'); assert.ok(p.omt); const [z, x, y] = j.sea[0].split('/').map(Number); assert.ok(p.has(z, x, y)); assert.ok(!p.list.has(j.sea[0])); assert.ok(!p.has(8, 0, 0));
});
test('first view: Chicago, only tiles in view, nothing of ours, within 3 MB', async () => {
  const r = await rig(); try {
    await r.settled(); await r.p.waitForTimeout(600); const c = await r.p.evaluate(() => [...__atlas.map.cam.lngLat, __atlas.map.cam.zoom, __atlas.app.mode]); assert.ok(Math.abs(c[0] + 87.652) < .01 && Math.abs(c[1] - 41.942) < .01); assert.equal(c[2], 14); assert.equal(c[3], 'live');
    const T = r.log.filter(q => q.z !== undefined), mb = T.reduce((s, q) => s + q.n, 0) / 1e6; assert.ok(T.length > 3 && T.length < 40, `${T.length} tiles`); assert.ok(mb < 3, `${mb} MB`); assert.deepEqual(stray(r.log, await r.frames()), []);
    assert.deepEqual(r.own, [], 'our own data was loaded although the live map answers');
    assert.deepEqual(r.errors, []);
  } finally { await r.close(); }
});
test('fast zoom out to the planet: passed levels are not fetched, and ground never stays bare while a tile in memory could cover it', async () => {
  const r = await rig({ w: 480, h: 320, query: '?labels=0', delay: 60 }); try { // small and without labels, so that software GL keeps up with the wheel
    await r.settled(); await r.p.waitForTimeout(600); const n0 = r.log.length; await r.wheel(40, 240, 30); await r.settled(); const n = r.log.length - n0, F = await r.frames(); console.log(`# ${n} tiles, ${F.length} frames`); assert.ok(await r.p.evaluate(() => __atlas.map.cam.zoom) < 2);
    assert.ok(n <= 45, `${n} tiles for one fast zoom out`); assert.deepEqual(stray(r.log, F), []); assert.ok(longestBare(F, 'lazy') <= 150, `${longestBare(F, 'lazy')} ms bare`); assert.deepEqual(r.errors, []);
  } finally { await r.close(); }
});
test('a tile that fails is asked for again and then drawn; moving away cancels what is no longer needed', async () => {
  let fails = 0; const r = await rig({ prep: p => p.route(/openfreemap\.org\/.*\/14\//, k => fails++ < 2 ? k.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' } }) : k.fallback()) }); try {
    await r.settled(); assert.ok(fails > 2); assert.equal(await r.p.evaluate(() => __atlas.map.visible.filter(q => q.t.z === 14 && !q.t.gpu).length), 0); assert.deepEqual(r.errors, []);
  } finally { await r.close(); }
  const s = await rig({ delay: 400 }); try { await go(s.p, 139.75, 35.68, 6); await s.p.waitForTimeout(150); await go(s.p, -87.65, 41.94, 12); await s.settled(); assert.ok(await s.p.evaluate(() => __atlas.map.stats.tilesCancelled) > 0, 'nothing was cancelled'); } finally { await s.close(); }
});
test('search: nothing leaves before a pause and three letters, the text and a rough place do, failures are said', async () => {
  const sent = []; let mode = 'ok'; const r = await rig({}); try {
    await r.p.route(/photon\.komoot\.io/, k => { sent.push(k.request().url()); const h = { 'access-control-allow-origin': '*' }; return mode === 'ok' ? k.fulfill({ headers: h, contentType: 'application/json', body: JSON.stringify(UTRECHT) }) : mode === 'busy' ? k.fulfill({ status: 429, headers: h, body: '' }) : k.abort(); }); await r.settled(); const p = r.p, box = () => p.innerText('#sugg');
    await p.click('#q'); await p.keyboard.type('do'); await p.waitForTimeout(700); assert.equal(sent.length, 0); await p.evaluate(() => { const i = document.querySelector('#q'); for (const w of ['dom', 'domto', 'domtoren']) { i.value = w; i.dispatchEvent(new Event('input', { bubbles: true })); } }); // typed at once: a slow machine must not look like a pause
    await p.waitForFunction(() => /Domtoren/.test(document.querySelector('#sugg').innerText), null, { timeout: 15000 }); assert.equal(sent.length, 1, sent.join()); const u = new URL(sent[0]); assert.deepEqual([...u.searchParams.keys()].sort(), ['lang', 'lat', 'limit', 'lon', 'q']); assert.match(u.searchParams.get('lat'), /^41\.9$/); assert.match(await box(), /sent to photon\.komoot\.io/);
    mode = 'busy'; await p.fill('#q', 'zzqqzz'); await p.waitForFunction(() => /busy/.test(document.querySelector('#sugg').innerText), null, { timeout: 15000 }); assert.equal(sent.length, 2, 'a refusal is not asked again'); mode = 'off'; await p.fill('#q', 'zzqqzx'); await p.waitForFunction(() => /did not answer/.test(document.querySelector('#sugg').innerText), null, { timeout: 15000 }); assert.equal(sent.length, 4, 'a dropped connection is tried once more'); await p.keyboard.press('Enter'); await p.waitForTimeout(1500); assert.deepEqual(r.errors, []);
  } finally { await r.close(); }
});
test('directions outside Miami come from the street tiles; a trip that is too long or in the water says so', async () => {
  const r = await rig({}); try {
    await r.settled(); const ask = async (a, b, mode) => { await r.p.evaluate(([a, b, mode]) => { const D = __atlas.app.dir; D.routes = []; D.error = null; if (mode) D.mode = mode; __atlas.app.directions({ from: { title: 'A', lonlat: a }, to: { title: 'B', lonlat: b } }); }, [a, b, mode]); await r.p.waitForFunction(() => __atlas.app.dir.routes.length || __atlas.app.dir.error, null, { timeout: 90000 }); return r.p.evaluate(() => { const D = __atlas.app.dir; return { e: D.error?.code, m: D.routes[0]?.distance_m, s: D.routes[0]?.duration_s, text: document.querySelector('#view').innerText }; }); };
    const a = await ask([-87.6555, 41.9475], [-87.6359, 41.8789]); assert.ok(a.m > 8500 && a.m < 14000, `${a.m} m`); assert.ok(a.s > 600 && a.s < 1800, `${a.s} s`); assert.match(a.text, /estimates/); assert.equal((await ask([-87.65, 41.94], [-74, 40.7])).e, 'TOO_FAR'); assert.equal((await ask([-87.65, 41.94], [-87.45, 41.94])).e, 'OFF_NETWORK'); assert.deepEqual(r.errors, []);
  } finally { await r.close(); }
});
test('no outside connection: the page uses what came with it, says so only where streets are missing, and links to the full map', async () => {
  const r = await rig({ down: true }); try {
    await r.settled(); assert.equal(await r.p.evaluate(() => __atlas.app.mode), 'local'); assert.ok(await r.p.evaluate(() => document.querySelector('#beyond').hidden)); await go(r.p, 2.35, 48.86, 12); await r.settled(); await r.p.waitForFunction(() => !document.querySelector('#beyond').hidden); assert.match(await r.p.innerText('#beyond'), /not saved in this copy/); assert.equal(await r.p.getAttribute('#beyond a', 'rel'), 'noopener'); assert.ok(await r.p.evaluate(() => __atlas.map.visible.some(q => q.t.gpu)), 'the overview is still drawn');
    await r.p.click('#q'); await r.p.keyboard.type('reykjav'); await r.p.waitForFunction(() => /Reykjav\u00edk/.test(document.querySelector('#sugg').innerText), null, { timeout: 15000 }); assert.deepEqual(r.errors, []);
  } finally { await r.close(); }
});
test('at rest nothing runs: no frames, no tile workers; a freeze lowers the detail at once', async () => {
  const r = await rig({ query: '?at=-87.65,41.95,0,15&govern=1', w: 480, h: 320 }); try {
    await r.settled(); await r.p.evaluate(() => { const m = __atlas.map; m.opt.rest = 500; m.setLevel(0); m.opt.govern = false; m.rest(); }); await r.settled(); await r.p.waitForTimeout(1500);
    const a = await r.p.evaluate(async () => { const m = __atlas.map, n = m.stats.frames, o = window.requestAnimationFrame; let asked = 0; window.requestAnimationFrame = f => { asked++; return o.call(window, f); }; await new Promise(k => setTimeout(k, 1500)); window.requestAnimationFrame = o; return { drawn: m.stats.frames - n, asked, workers: m.workers.length, copies: [...m.tiles.values()].filter(t => t.data).length }; }); assert.deepEqual(a, { drawn: 0, asked: 0, workers: 0, copies: 0 });
    await r.p.evaluate(() => { __atlas.map.cam.zoom = 13; __atlas.map.need = true; }); await r.settled(); assert.ok(await r.p.evaluate(() => __atlas.map.visible.every(q => q.t.gpu)), 'workers come back when tiles are wanted');
    const l = await r.p.evaluate(() => { const m = __atlas.map, L = [m.level]; m.opt.govern = true; m.fresh = false; const t = performance.now(); m.govern(1300, t); L.push(m.level); m.calm = 0; for (let i = 0; i < 40; i++) m.govern(50, t + 2000 + i * 50); L.push(m.level); m.calm = 0; for (let i = 0; i < 400; i++) m.govern(10, t + 5000 + i * 10); L.push(m.level); const w = m.canvas.width; m.setLevel(0); return [...L, w < m.canvas.width]; }); assert.deepEqual(l, [0, 2, 3, 3, true], 'freeze: two steps; slow: one more; quick again within a minute: stays');
    assert.deepEqual(r.errors, []);
  } finally { await r.close(); }
});
