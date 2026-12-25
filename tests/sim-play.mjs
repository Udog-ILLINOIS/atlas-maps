// Plays a mission, job or race headlessly on the real map with the bot. Not a test by itself: used by sim-missions.test.mjs.
import { real, run, world } from './sim-real.mjs';
import { Bot } from '../apps/city/sim/bot.js';
import { STORY } from '../apps/city/sim/story.js';
const LIMIT = 1500;
/** One attempt from the mission giver. Returns {ok, secs, why, dist, stars}. */
export async function attempt(id, seed, difficulty = 'normal') {
  await world(600, 2000, 900); const sim = await real({ place: true, story: true, seed, difficulty }); await run(sim, 0.5);
  sim.loops.abort(null); const k = STORY.findIndex((s) => s.id === id); for (let i = 0; i < k; i++) sim.loops.done.add(STORY[i].id);
  const at = sim.places.get(k >= 0 ? STORY[k].at : id); await world(at.x, at.z, 700); sim.teleport(at.x, at.z, at.heading); await run(sim, 0.5); sim.drainEvents();
  if (!sim.startJob(id)) return { ok: false, secs: 0, why: 'would not start' };
  const bot = new Bot(sim), t0 = sim.t, cash = sim.state.player.money; let res = null;
  await run(sim, LIMIT, () => bot.act(), () => { for (const e of sim.drainEvents()) if (e.type === 'mission' && e.id === id && (e.phase === 'passed' || e.phase === 'failed')) res = e; return res ? false : undefined; });
  return { ok: res?.phase === 'passed', secs: Math.round(sim.t - t0), why: res ? res.text : 'ran out of time', dist: Math.round(sim.stats.distance), stars: sim.stats.maxStars, paid: sim.state.player.money - cash };
}
/** Like a person: try again after a failure, at most `tries` times. */
export async function play(id, seed, tries = 3, difficulty = 'normal') { const log = []; for (let k = 0; k < tries; k++) { const r = await attempt(id, seed + k * 101, difficulty); log.push(r); if (r.ok) break; } return { ok: log.at(-1).ok, tries: log.length, log }; }
if (process.argv[1]?.endsWith('sim-play.mjs')) { const [id, seed, tries] = process.argv.slice(2); const r = await play(id, +seed || 4, +tries || 3); console.log(id, seed, JSON.stringify(r)); }
