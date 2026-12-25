// Autopilot for the debug hook and the tests: the sim's own input-level player, plus free roaming when there is no goal.
import { Bot as Player } from '../sim/bot.js';
export class Bot {
  constructor(sim) { this.sim = sim; this.p = new Player(sim); this.on = false; this.roam = null; }
  start() { this.on = true; this.roam = null; } stop() { this.on = false; }
  step(goal) {
    const s = this.sim.state, p = s.player; let g = goal;
    if (!g && !s.mission) {
      const r = this.roam; if (!r || Math.hypot(r.x - p.x, r.z - p.z) < 30 || s.t > r.until) { const a = Math.random() * 6.28, d = 500 + Math.random() * 900; this.roam = { x: p.x + Math.sin(a) * d, z: p.z - Math.cos(a) * d, r: 25, until: s.t + 120 }; }
      g = this.roam;
    }
    return this.p.act(g || null);
  }
}
