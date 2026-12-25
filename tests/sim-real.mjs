// Real Miami for the sim tests: router graph plus the world owner's headless physics data.
import { Router } from '../core/router.js';
import { WorldData } from '../apps/city/world/worlddata.js';
import { createSim } from '../apps/city/sim/index.js';
let R, W; const done = [];
export async function world(x, z, r = 700) { R ??= await Router.load(); if (!W) { W = new WorldData({}); await W.init(); } const cover = (d) => Math.hypot(d[0] - x, d[1] - z) + r <= d[2]; if (!done.some(cover)) { await W.ensure(x, z, r); done.push([x, z, r]); } return { graph: R.graph, colliders: W.colliders, water: W.water, ground: W.ground, W }; }
/** A sim at (x,z). Call `await near(sim)` now and then on long trips so that ground keeps streaming. */
export async function real(opts = {}) { const { x = -300, z = 1500, r = 700 } = opts; const w = await world(x, z, r); const sim = createSim({ ...w, story: false, at: opts.place ? undefined : { x, z, heading: opts.heading ?? 0 }, ...opts }); return sim; }
let lx = 1e9, lz = 1e9;
export async function near(sim, r = 450) { const p = sim.state.player; if (Math.hypot(p.x - lx, p.z - lz) < 60) return; lx = p.x; lz = p.z; await W.ensure(p.x, p.z, r); if (W.phys.cells.size > 900) for (const [, c] of W.phys.cells) { const b = c.box; if (Math.hypot((b[0] + b[2]) / 2 - p.x, (b[1] + b[3]) / 2 - p.z) > r + 900) W.phys.remove(c.cx, c.cy); } }
export async function run(sim, sec, input = {}, each = null) { for (let i = 0; i < sec * 60; i++) { if (i % 30 === 0) await near(sim); const o = typeof input === 'function' ? input(i) : input; sim.step(1 / 60, o); if (each && each(i) === false) break; } }
