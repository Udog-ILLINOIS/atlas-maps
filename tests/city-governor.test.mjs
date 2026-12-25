import test from 'node:test'; import assert from 'node:assert/strict';
import { Governor, LADDER, START, ratioOf } from '../apps/city/ui/governor.js';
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
