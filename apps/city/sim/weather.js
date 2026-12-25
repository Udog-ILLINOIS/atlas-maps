// Weather that changes: a seeded chain, one spell every 4-10 real minutes, weighted by latitude and month.
// The weights are a rough climate sketch (tropical rain belt following the sun, dry subtropics, wet mid-latitudes), not a forecast.
import { RNG } from './util.js';
const bell = (x, w) => Math.exp(-((x / w) ** 2));
/** Share of spells for a latitude (degrees) and month (0-11). */
export function climate(lat, month) {
  const sun = Math.cos(((month - 6.5) / 12) * 2 * Math.PI), warm = lat >= 0 ? sun : -sun, belt = 9 * sun, a = Math.abs(lat); // sun: +1 in July, -1 in January
  const wet = 0.05 + 0.42 * bell(lat - belt, 13) + 0.27 * bell(a - 54, 17) * (1 - 0.15 * warm), hot = Math.max(0, Math.min(1, (34 - a) / 20 + 0.55 * warm));
  const storm = wet * (0.08 + 0.32 * hot), fog = 0.02 + 0.07 * bell(a - 48, 14) * (0.6 - 0.4 * warm), cloudy = 0.12 + 0.75 * wet; return { clear: Math.max(0.05, 1 - wet - fog - cloudy), cloudy, fog, rain: wet - storm, storm };
}
export class Weather {
  constructor(sim, { lat, month }) { this.sim = sim; this.rng = new RNG((sim.seed * 7919 + 13) >>> 0); this.p = climate(lat, month); this.left = this.rng.range(240, 600); }
  /** Rain comes out of clouds: a dry sky clouds over first, a storm dies down to rain or clouds. */
  next(now) { let r = this.rng.next(), to = 'clear'; for (const k in this.p) if ((r -= this.p[k]) <= 0) { to = k; break; } if (to === now) to = now === 'cloudy' ? 'clear' : 'cloudy'; if (now === 'clear' && (to === 'rain' || to === 'storm')) { this.then = to; return 'cloudy'; } return to; }
  step(dt) { if ((this.left -= dt) > 0) return; const S = this.sim.state, from = S.weather, to = this.then ?? this.next(from); this.then = null; this.left = this.rng.range(240, 600); S.weather = to; this.sim.emit('weather', { from, to }); }
}
