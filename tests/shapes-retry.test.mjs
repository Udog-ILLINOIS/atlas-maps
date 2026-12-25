// The scan server fails for a while: nothing counts as finished, requests become rare, and work goes on when it is back. Runs the real worker in this process.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { Backoff, polite } from '../apps/city/live/backoff.js';
import { retry } from '../apps/city/live/shapes/overture.js';
import * as geo from '../core/geo.js'; import { tile } from './live-tiles.mjs';

const pause = ms => new Promise(r => setTimeout(r, ms)), quick = async f => { const s = Backoff.steps; Backoff.steps = [.1, .2, .4, .5]; try { await f(); } finally { Backoff.steps = s; } };
test('back-off: 5, 15, 45, then every 60 s; success clears it', () => {
  const real = Date.now; let t = 1e6; Date.now = () => t; try { const b = new Backoff(), w = []; for (let i = 0; i < 6; i++) { b.fail(); w.push(b.wait / 1000); assert.ok(!b.open); t += b.wait; assert.ok(b.open); } assert.deepEqual(w, [5, 15, 45, 60, 60, 60]); b.good(); b.fail(); assert.equal(b.wait, 5000); } finally { Date.now = real; }
});
test('back-off: a host that is down gets one probe at a time, the others wait for its answer', () => quick(async () => {
  const g = new Backoff(); let n = 0, now = 0, most = 0, down = true; const get = async () => { n++; now++; most = Math.max(most, now); await pause(5); now--; if (down) throw new Error('HTTP 503'); return 1; }, many = () => Promise.allSettled(Array.from({ length: 12 }, () => polite(g, get, { pause: 1 })));
  await many(); assert.ok(g.n); n = 0; let r = await many(); assert.equal(n, 0); assert.ok(r.every(x => x.reason?.down)); await pause(g.wait + 5); most = 0; r = await many(); assert.equal(n, 1); assert.equal(most, 1); down = false; await pause(g.wait + 5); r = await many(); assert.ok(r.every(x => x.value === 1)); assert.equal(g.n, 0);
  const c = new AbortController(), stop = polite(g, async () => { c.abort(); throw c.signal.reason; }, { signal: c.signal }); await assert.rejects(stop, { name: 'AbortError' }); assert.equal(g.n, 0); assert.ok(!g.strikes, 'moving away is not a failure');
}));
test('no scan server for a while: cells stay wanted, few requests, then they are done', { timeout: 60000 }, () => quick(async () => {
  retry.waits = [1]; let mode = 'down', n = 0; const asked = new Set(), stats = {}, cells = new Map(), log = console.warn; console.warn = () => {};
  globalThis.self = globalThis; globalThis.importScripts = () => {}; Object.defineProperty(globalThis, 'location', { value: { href: 'file:///x/y' }, configurable: true }); globalThis.postMessage = m => { if (m.stats) Object.assign(stats, m.stats); if (m.cell) cells.set(m.cell.join('/'), 1); };
  const old = globalThis.fetch; globalThis.fetch = async u => {
    u = String(u); if (u.startsWith('file:')) return new Response(fs.readFileSync(new URL(u))); if (u.startsWith('http://tile/')) { const b = await tileOf(u); return b ? new Response(b) : new Response(null, { status: 204 }); } if (!u.includes('usgs-lidar')) throw new TypeError('blocked');
    n++; asked.add(u); await pause(2); if (mode === 'down') throw new TypeError('fetch failed'); if (u.endsWith('/ept.json')) return Response.json({ dataType: 'laszip', srs: { horizontal: '3857' }, bounds: [-2e7, -2e7, -2e7, 2e7, 2e7, 2e7], span: 128 }); return Response.json({ '0-0-0-0': 0 });
  }; const tileOf = async u => { globalThis.fetch = old; try { return await tile(...u.slice(12).split('/').map(Number)); } finally { globalThis.fetch = fake; } }, fake = globalThis.fetch;
  let iv; try {
    await import('../apps/city/live/shapes/scan-worker.js'); const O = [-87.64, 41.88]; geo.setOrigin(...O); const say = () => globalThis.onmessage({ data: { hold: false, focus: { x: 0, z: 0, vx: 0, vz: 0 } } });
    globalThis.onmessage({ data: { init: { origin: O, tpl: 'http://tile/{z}/{x}/{y}', minz: 0, maxz: 14 } } }); say(); iv = setInterval(say, 20);
    for (let i = 0; i < 1500 && !stats.failed; i++) await pause(10); assert.ok(stats.failed, 'worker never asked: ' + stats.why); await pause(600); n = 0; await pause(2500); assert.ok(n >= 3 && n <= 7, `${n} requests in 5 waits`); assert.match(stats.why, /not answering/); assert.equal(cells.size, 0, 'nothing may count as finished'); assert.equal(stats.rejected, 0);
    mode = 'up'; for (let i = 0; i < 1500 && stats.why !== 'done'; i++) await pause(10); assert.equal(stats.why, 'done'); assert.ok(stats.rejected > 20, 'the same cells were asked again: ' + stats.rejected); n = 0; await pause(300); assert.equal(n, 0, 'no data is an answer: not asked again');
  } finally { clearInterval(iv); globalThis.fetch = old; console.warn = log; }
}));
