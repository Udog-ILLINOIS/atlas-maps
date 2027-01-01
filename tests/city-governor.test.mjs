import test from 'node:test'; import assert from 'node:assert/strict';
import { Governor, LADDER, START, startOf, isSoftware, ratioOf } from '../apps/city/ui/governor.js';
import { Pacer, Fences, probe, stepsOf } from '../apps/city/ui/pace.js';
import { Health } from '../apps/city/ui/health.js';
const COST = { min: 2, low: 3, med: 5, high: 8 }, TOP = LADDER.length - 1;
const gpuOf = (l, speed, w = 1440, h = 900, dpr = 2) => { const r = ratioOf(l, dpr, w, h); return COST[l.q] * (w * h * r * r / 1e6) / speed + 1; };
/** A made-up graphics chip: time grows with pixels and detail; frames wait for a 60 Hz screen and are asked for at the rung's rate. */
function run(gov, speed, secs, { timer = true, cpu = 4, hitch = 0 } = {}) { const seen = []; let t = 0, i = 0; while (t < secs * 1000) { const l = gov.now, gpu = gpuOf(l, speed), n = Math.max(60 / l.fps, Math.ceil(Math.max(gpu, cpu) / 16.7 - 0.02)); let gap = n * 1000 / 60; if (hitch && ++i % hitch === 0) gap = 90; t += gap; if (gov.frame(gap, cpu, timer ? gpu : null)) seen.push([t, gov.level]); } return { seen, late: Math.max(gpuOf(gov.now, speed), cpu) / (1000 / gov.now.fps) }; }
for (const timer of [true, false]) {
  test(`fast chip climbs to the top (timer ${timer})`, () => { const g = new Governor(); run(g, 20, 150, { timer }); assert.equal(g.level, TOP); });
  test(`slow chip settles where frames are on time and stays there (timer ${timer})`, () => { const g = new Governor(); const a = run(g, 0.15, 30, { timer }); assert.ok(a.late <= 1.05, `${a.late} at ${g.level}`); const b = run(g, 0.15, 400, { timer }); assert.ok(b.seen.length <= 8, JSON.stringify(b.seen)); assert.ok(b.late <= 1.05); const c = run(g, 0.15, 600, { timer }); assert.deepEqual(c.seen, []); });
  test(`where 60 cannot hold, a steady 30 is chosen (timer ${timer})`, () => { const g = new Governor({ level: 5 }); run(g, 0.07, 400, { timer }); assert.equal(g.now.fps, 30); assert.ok(gpuOf(g.now, 0.07) <= 33.4); });
}
test('hopeless chip reaches the floor within 25 s and is called hopeless there, not before', () => { const g = new Governor({ level: 5 }); let at = null; for (let t = 0; t < 60000;) { const gap = 220; t += gap; g.frame(gap, 4, 210); if (g.hopeless && at == null) { at = t; assert.equal(g.level, 0); } } assert.ok(at < 25000, at); });
test('a slow but usable floor is not called hopeless', () => { const g = new Governor({ level: 0 }); for (let i = 0; i < 2000; i++) g.frame(80, 4, 75); assert.equal(g.level, 0); assert.equal(g.hopeless, false); });
test('one gap of more than a second drops straight to the floor and makes climbing slow', () => {
  const g = new Governor({ level: 8 }), quick = new Governor({ level: 0 }); for (let i = 0; i < 200; i++) g.frame(16.7, 4, 3); assert.equal(g.frame(1400, 4, null), true); assert.equal(g.level, 0); assert.equal(g.stalls, 1); assert.deepEqual(g.log.at(-1).slice(1, 3), [0, 1400]);
  const up = q => { for (let i = 0; i < 20000; i++) if (q.frame(1000 / q.now.fps, 4, 1) && q.level > 0) return i; return 1e9; }; assert.ok(up(g) > 2 * up(quick));
});
test('a pause or a hidden tab (hold) is not a stall', () => { const g = new Governor({ level: 5 }); g.hold(1); for (let i = 0; i < 300; i++) g.frame(16.7, 4, 9); assert.equal(g.stalls, 0); assert.ok(g.level >= 5); });
test('rare hitches do not lower the picture', () => { const g = new Governor(); run(g, 3, 90, { hitch: 50 }); assert.ok(g.level >= START.best); });
test('slow code of our own does not shrink the picture to the floor, it asks for 30', () => { const g = new Governor({ level: 8 }); run(g, 20, 60, { cpu: 25 }); assert.equal(g.now.fps, 30); assert.ok(g.now.mp >= .8 && g.level > 2); });
test('a chip that is busy most of the frame steps down although frames are still on time', () => { const g = new Governor({ level: 8 }); for (let i = 0; i < 200; i++) g.frame(16.7, 4, 13.5); assert.ok(g.level < 8); });
test('picture size is capped on big screens', () => { for (const l of LADDER) { const r = ratioOf(l, 1, 3840, 2160); assert.ok(3840 * 2160 * r * r <= l.mp * 1.01e6); } });
test('more detail waits until the car stands still, fewer pixels do not wait', () => { const g = new Governor({ level: 4 }); for (let i = 0; i < 3600; i++) g.frame(16.7, 4, 2, false); assert.equal(g.level, 5); for (let i = 0; i < 400; i++) g.frame(16.7, 4, 2, true); assert.ok(g.level > 5); for (let i = 0; i < 200; i++) g.frame(50, 4, 45, false); assert.ok(g.level < 5); });

test('the start: floor after trouble, on software graphics and when the test was stopped; low when nothing is known; the test may raise it, never past the limit', () => {
  const at = o => startOf({ w: 1440, h: 900, dpr: 2, ...o }); assert.equal(at({ trouble: 'stall', saved: 9, probe: { fixed: 0, per: 0.1 } }), 0); assert.equal(at({ software: true, saved: 5 }), 0); assert.equal(at({ probe: { fixed: 0, per: -1, aborted: true }, saved: 9 }), 0); assert.equal(at({}), START.unknown);
  let was = 99; for (const per of [0.5, 2, 6, 12, 30, 80, 300]) { const l = at({ probe: { fixed: 0.5, per } }); assert.ok(l <= was && l <= START.best); was = l; } assert.equal(at({ probe: { fixed: 0.5, per: 0.5 } }), START.best); assert.equal(was, 0);
  assert.equal(at({ probe: { fixed: 0.5, per: 0.5 }, saved: 7 }), 7); assert.ok(at({ probe: { fixed: 0.5, per: 30 }, saved: 9 }) < 5); assert.equal(at({ probe: { fixed: 0, per: 0.5 }, max: 3 }), 3);
});
test('a name is trusted for one thing only: software drawing', () => { for (const n of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'llvmpipe (LLVM 15.0.7, 256 bits)', 'Microsoft Basic Render Driver']) assert.ok(isSoftware(n)); for (const n of ['ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)', 'Apple GPU', 'ANGLE (Intel, Intel(R) UHD Graphics 620)', '', undefined, null]) assert.ok(!isSoftware(n)); });

test('frames are even on every screen: 60 or the nearest even share', () => {
  assert.deepEqual([60, 75, 90, 120, 144, 240].map(hz => hz / stepsOf(hz, 60)), [60, 75, 45, 60, 72, 60]); assert.deepEqual([60, 120, 144].map(hz => hz / stepsOf(hz, 30)), [30, 30, 28.8]);
  const p = new Pacer(); let n = 0, gaps = [], was = 0; for (let i = 0; i < 1200; i++) { const t = i * 1000 / 120; if (p.tick(t)) { if (i > 600) { n++; if (was) gaps.push(t - was); was = t; } } } assert.ok(Math.abs(p.hz - 120) < 1); assert.ok(Math.abs(n - 300) < 3, n); assert.ok(gaps.every(g => Math.abs(g - 16.67) < 0.1));
  p.fps = 5; n = 0; for (let i = 0; i < 1200; i++) if (p.tick(10000 + i * 1000 / 120)) n++; assert.ok(n >= 49 && n <= 51, n);
});
/** A chip that finishes each fence `cost` ms after the one before it. */
const chip = cost => { const c = { t: 0, free: 0, live: 0, lost: false, SYNC_GPU_COMMANDS_COMPLETE: 1, SYNC_STATUS: 2, SIGNALED: 3, fenceSync() { c.live++; c.free = Math.max(c.free, c.t) + (typeof cost === 'function' ? cost() : cost); return { at: c.free }; }, flush() {}, getSyncParameter: s => (c.t >= s.at ? 3 : 0), deleteSync() { c.live--; }, isContextLost: () => c.lost }; return c; };
test('never more than two unfinished frames, and every fence is given back', () => {
  const gl = chip(70), f = new Fences(gl, () => gl.t); f.poke = () => {}; let drawn = 0; for (let i = 0; i < 600; i++) { gl.t = i * 16.7; if (!f.ready()) continue; f.mark(gl.t); drawn++; assert.ok(f.q.length <= 2); } assert.ok(Math.abs(drawn - 600 * 16.7 / 70) < 4, drawn); assert.ok(f.skipped > 300); gl.t += 1000; f.poll(gl.t); assert.equal(gl.live, 0); f.mark(gl.t); gl.lost = true; assert.equal(f.poll(gl.t), 0);
});
for (const [name, dies] of [['never', 0], ['no longer', 3000]]) test(`fences that ${name} answer cannot stop the picture: never more than a quarter of a second without a frame`, () => {
  const gl = chip(() => (gl.t < dies ? 8 : 1e12)), f = new Fences(gl, () => gl.t); f.poke = () => {}; let was = 0, worst = 0, n = 0, most = 0; for (let i = 0; i < 1800; i++) { gl.t = i * 16.7; if (!f.ready()) continue; worst = Math.max(worst, gl.t - was); was = gl.t; f.mark(gl.t); n++; most = Math.max(most, f.q.length); }
  assert.ok(worst <= 285, worst); assert.ok(f.broken); assert.ok(n > 1400, n); assert.ok(most <= 6, most); assert.equal(gl.live, 0);
});
test('a slow chip that does answer is not flooded: each frame waits for one to end', () => { const gl = chip(600), f = new Fences(gl, () => gl.t); f.poke = () => {}; let most = 0, n = 0; for (let i = 0; i < 3600; i++) { gl.t = i * 16.7; if (!f.ready()) continue; f.mark(gl.t); n++; if (gl.t > 5000) most = Math.max(most, Math.round((gl.free - gl.t) / 600)); } assert.ok(most <= 3, `${most} waiting`); assert.ok(Math.abs(n - 100) < 8, n); assert.ok(!f.broken); });
const test1 = async (gl, draw, o) => probe(gl, draw, { now: () => gl.t, sleep: async ms => { gl.t += Math.max(1, ms); }, ...o });
test('the machine test tells fixed time from time per megapixel', async () => { let px = 0; const gl = chip(() => 1 + px * 8); const r = await test1(gl, (w, h) => { px = w * h / 1e6; }); assert.ok(Math.abs(r.per - 8) < 4.5, r.per); assert.ok(!r.aborted); assert.ok(r.took <= 300); assert.equal(gl.live, 0); });
test('the machine test stops by itself on a slow chip, within its time', async () => { for (const ms of [90, 500, 1e9]) { const gl = chip(ms), r = await test1(gl, () => {}); assert.equal(r.aborted, true); assert.ok(r.took <= 301, r.took); assert.equal(startOf({ probe: r }), 0); } });
test('the machine test survives a lost chip', async () => { const gl = chip(5); gl.lost = true; const r = await test1(gl, () => {}); assert.equal(r.ms, null); assert.equal(startOf({ probe: r }), START.unknown); });

const store = () => { const m = {}; return { m, getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = String(v); } }; };
test('the last visit is remembered: fine, stuck, never ended; per graphics chip', () => {
  const s = store(), open = gpu => { const h = new Health(s); return [h, h.open(gpu)]; }; let [h, w] = open('A'); assert.equal(w.trouble, ''); h.close(6);
  [h, w] = open('A'); assert.equal(w.trouble, ''); assert.equal(w.saved, 6); /* no close: the page was killed */ [h, w] = open('A'); assert.equal(w.trouble, 'unfinished'); h.stall(); h.close(2); [h, w] = open('A'); assert.equal(w.trouble, 'stall'); assert.equal(w.saved, 2); h.close();
  [h, w] = open('B'); assert.equal(w.trouble, ''); assert.equal(w.saved, undefined); h.close(); h.again(); [h, w] = open('B'); assert.equal(w.trouble, 'unfinished');
});
test('without storage nothing breaks', () => { for (const s of [null, { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } }, { getItem: () => '{broken', setItem() {} }, { getItem: () => '7', setItem() {} }]) { const h = new Health(s); assert.equal(h.open('A').trouble, ''); h.stall(); h.probed({ fixed: 1, per: 2, aborted: false, took: 9 }); h.close(3); h.again(); } });
