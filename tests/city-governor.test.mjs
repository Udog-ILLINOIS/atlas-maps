import test from 'node:test'; import assert from 'node:assert/strict';
import { Governor, LADDER, START, chipOf, ratioOf } from '../apps/city/ui/governor.js';
const COST = { low: 3, med: 5, high: 8 };
/** A made-up graphics chip: time grows with pixels and detail; frames wait for the screen at 60 Hz. */
function run(gov, speed, secs, { timer = true, cpu = 4, w = 1440, h = 900, dpr = 2, hitch = 0 } = {}) { const seen = []; let t = 0, i = 0; while (t < secs * 1000) { const l = gov.now, r = ratioOf(l, dpr, w, h), gpu = COST[l.q] * (w * h * r * r / 1e6) / speed + 1; let gap = Math.max(1, Math.ceil(Math.max(gpu, cpu) / 16.7 - 0.02)) * 16.7; if (hitch && ++i % hitch === 0) gap = 90; t += gap; if (gov.frame(gap, cpu, timer ? gpu : null)) seen.push([t, gov.level]); } return { seen, gap: (() => { const l = gov.now, r = ratioOf(l, dpr, w, h); return Math.max(COST[l.q] * (w * h * r * r / 1e6) / speed + 1, cpu); })() }; }
for (const timer of [true, false]) {
  test(`fast chip climbs to the top (timer ${timer})`, () => { const g = new Governor(); run(g, 20, 120, { timer }); assert.equal(g.level, LADDER.length - 1); });
  test(`slow chip ends within 60 fps and stays there (timer ${timer})`, () => { const g = new Governor(); const a = run(g, 0.3, 20, { timer }); assert.ok(a.gap <= 16.7 * 1.05, `${a.gap} at ${g.level}`); const b = run(g, 0.3, 300, { timer }); assert.ok(b.seen.length <= 6, JSON.stringify(b.seen)); assert.ok(b.gap <= 16.7 * 1.05); });
}
test('hopeless chip reaches the floor within 25 s', () => { const g = new Governor(); const a = run(g, 0.02, 60); assert.equal(g.level, 0); assert.ok(a.seen.at(-1)[0] < 25000, JSON.stringify(a.seen)); });
test('rare hitches do not lower the picture', () => { const g = new Governor(); run(g, 3, 60, { hitch: 50 }); assert.ok(g.level >= START.desktop); });
test('slow code of our own does not blur the picture to the floor', () => { const g = new Governor(); run(g, 20, 60, { cpu: 25 }); assert.equal(LADDER[g.level].q, 'low'); assert.equal(g.level, 3); });
test('picture size is capped on big screens', () => { for (const l of LADDER) { const r = ratioOf(l, 1, 3840, 2160); assert.ok(3840 * 2160 * r * r <= l.mp * 1.01e6); } });
test('more detail waits until the car stands still, fewer pixels do not wait', () => { const g = new Governor(); for (let i = 0; i < 3600; i++) g.frame(16.7, 4, 3, false); assert.equal(g.level, 5); for (let i = 0; i < 400; i++) g.frame(16.7, 4, 3, true); assert.ok(g.level > 5); for (let i = 0; i < 200; i++) g.frame(50, 4, 45, false); assert.ok(g.level < 5); });

const CHIPS = { integrated: ['ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00003EA0) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Mesa Intel(R) HD Graphics 520 (SKL GT2)', 'Intel(R) HD Graphics 400, or similar', 'ANGLE (Intel, Intel(R) Arc(TM) Graphics (0x00007D55) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'ANGLE (Intel, Intel(R) Arc(TM) 140V GPU (16GB) Direct3D11)', 'ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'AMD Radeon(TM) Vega 8 Graphics', 'AMD Radeon(TM) RX Vega 10 Graphics', 'ANGLE (AMD, AMD Radeon 780M Graphics (0x000015BF) Direct3D11)', 'AMD Radeon(TM) R5 Graphics', 'WebKit WebGL', '', undefined, null],
  desktop: ['ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002503) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'NVIDIA GeForce GTX 980, or similar', 'ANGLE (NVIDIA, NVIDIA GeForce MX450)', 'ANGLE (AMD, AMD Radeon RX 6600 XT (0x000073FF) Direct3D11)', 'AMD Radeon RX Vega 64', 'Radeon R9 200 Series, or similar', 'AMD Radeon Pro 5500M OpenGL Engine', 'ANGLE (AMD, AMD Radeon RX 6700M Direct3D11)', 'ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics (0x000056A0) Direct3D11)', 'Intel(R) Arc(TM) B580 Graphics', 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)', 'Apple GPU'],
  software: ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'llvmpipe (LLVM 15.0.7, 256 bits)', 'Microsoft Basic Render Driver'] };
for (const [kind, names] of Object.entries(CHIPS)) test(`names of ${kind} chips`, () => { for (const n of names) assert.equal(chipOf(n), kind, String(n)); });
test('a chip inside the processor starts at pixel ratio 1 with a smaller picture than a graphics card, whose start is unchanged', () => {
  const i = LADDER[START[chipOf('Intel(R) UHD Graphics')]], d = LADDER[START[chipOf('NVIDIA GeForce RTX 3060')]]; assert.deepEqual(i, { q: 'low', px: 1, mp: 2.1 }); assert.deepEqual(d, { q: 'med', px: 1, mp: 2.4 }); assert.ok(i.mp < d.mp); assert.equal(ratioOf(i, 2, 1440, 900), 1);
});
for (const timer of [true, false]) test(`from the integrated start: up on a fast chip, down on one too slow for it, back to it on one that only just holds it (timer ${timer})`, () => {
  const from = (speed, secs) => { const g = new Governor({ level: START.integrated }), r = run(g, speed, secs, { timer }); return { level: g.level, gap: r.gap, seen: r.seen }; };
  const fast = from(20, 180); assert.equal(fast.level, LADDER.length - 1); assert.equal(fast.seen[0][1], START.integrated + 1);
  const slow = from(0.15, 120); assert.equal(slow.seen[0][1] < START.integrated, true); assert.ok(slow.seen[0][0] < 5000, 'waited too long to step down'); assert.ok(slow.gap <= 16.7 * 1.05); // 27 ms a frame at the start
  const edge = from(0.3, 300); assert.equal(edge.level, START.integrated); assert.ok(edge.seen.length <= (timer ? 0 : 6), JSON.stringify(edge.seen)); // 14 ms: without a timer it may try higher twice, then stays
});
