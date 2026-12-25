// GPS: keeps one route from the player to the waypoint (or to the mission target) and the next turn.
import { toLocal, fromLocal } from '../../../core/geo.js';
export class Nav {
  constructor() { this.R = null; this.way = null; this.target = null; this.route = null; this.error = null; this.last = 0; this.off = 0; this.ms = 0; this.reroutes = 0; this.lastRerouteDelay = 0; this.arrived = null; }
  setWaypoint(p) { this.way = p; this.refresh(); }
  /** Mission target {x,z}; used while no own waypoint is set. */
  setTarget(p) { const a = this.target; if (!p && !a) return; if (p && a && Math.hypot(p.x - a.x, p.z - a.z) < 12) { this.target = p; return; } this.target = p; if (!this.way) this.refresh(); }
  refresh() { this.key = (this.key || 0) + 1; this.route = null; this.error = null; this.last = 0; this.due = true; }
  get dest() { return this.way || this.target; }
  compute(p) {
    const d = this.dest; if (!this.R || !d) { this.route = null; return; }
    if (this.busy) return; this.due = false; const t0 = performance.now(); this.last = t0; this.busy = true; const key = this.key;
    this.R.route(fromLocal(p.x, -p.z), fromLocal(d.x, -d.z)).then(m => {
      this.busy = false; if (key !== this.key) { this.due = true; return; }
      if (m.error) { this.route = null; this.error = m.error; return; }
      const r = m.route; this.ms = m.ms; this.latency = performance.now() - t0;
      const n = r.geometry.length, pts = new Float32Array(n * 2), cum = new Float32Array(n), path = new Path2D();
      for (let i = 0; i < n; i++) { const [e, no] = toLocal(r.geometry[i][0], r.geometry[i][1]); pts[i * 2] = e; pts[i * 2 + 1] = -no; if (i) { cum[i] = cum[i - 1] + Math.hypot(e - pts[i * 2 - 2], -no - pts[i * 2 - 1]); path.lineTo(e, -no); } else path.moveTo(e, -no); }
      this.route = { pts, cum, n, path, total: cum[n - 1] || 0, steps: r.steps || [], duration: r.duration_s, i: 0, at: 0 }; this.error = null; this.off = 0;
    });
  }
  update(dt, p, driving = true) {
    const d = this.dest; if (!d) { this.route = null; this.info = null; this.signal = 0; return; }
    const direct = Math.hypot(d.x - p.x, d.z - p.z);
    if (this.way && direct < 22) { this.way = null; this.arrived = 'way'; this.refresh(); this.info = null; return; }
    const now = performance.now(); if (this.due && now - this.last > 200) this.compute(p);
    const r = this.route; if (!r || r.n < 2) { if (this.error && now - this.last > 4000) this.due = true; this.info = { left: direct, direct: true }; return; }
    // progress: nearest segment, searched around the last one
    let best = 1e12, bi = r.i, bt = 0; const lo = Math.max(0, r.i - 6), hi = Math.min(r.n - 2, r.i + 40);
    for (let i = lo; i <= hi; i++) { const ax = r.pts[i * 2], az = r.pts[i * 2 + 1], dx = r.pts[i * 2 + 2] - ax, dz = r.pts[i * 2 + 3] - az, L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / L)) : 0, q = (p.x - ax - dx * t) ** 2 + (p.z - az - dz * t) ** 2; if (q < best) { best = q; bi = i; bt = t; } }
    r.i = bi; r.at = r.cum[bi] + (r.cum[bi + 1] - r.cum[bi]) * bt; const dist = Math.sqrt(best);
    if (dist > (driving ? 28 : 45)) { this.off += dt; if (this.off > 0.35 && now - this.last > 900) { this.reroutes++; this.lastRerouteDelay = this.off; this.compute(p); this.off = 0; } } else this.off = 0;
    let next = null; for (const s of r.steps) { if (s.type === 'depart' || ((s.type === 'new name' || s.type === 'continue') && (!s.modifier || s.modifier === 'straight'))) continue; const c = r.cum[Math.min(r.n - 1, s.index)]; if (c > r.at + 3) { next = { ...s, in: c - r.at }; break; } }
    this.info = { left: r.total - r.at, next, off: dist };
    this.signal = next && next.in < 60 ? (/left/.test(next.modifier || '') ? -1 : /right/.test(next.modifier || '') ? 1 : 0) : 0;
  }
}
export function turnIcon(s) { if (!s) return 't_straight'; const m = s.modifier || '', t = s.type || ''; if (t.includes('arrive')) return 't_arrive'; if (t.includes('roundabout') || t.includes('rotary')) return 't_round'; if (m.includes('uturn')) return 't_uturn'; if (m.includes('slight') || t.includes('fork') || t.includes('ramp') || t.includes('merge')) return m.includes('left') ? 't_slightleft' : m.includes('right') ? 't_slightright' : 't_straight'; if (m.includes('left')) return 't_left'; if (m.includes('right')) return 't_right'; return 't_straight'; }
export function fmtDist(m, units) { if (units === 'kmh') return m < 950 ? Math.max(10, Math.round(m / 10) * 10) + ' m' : (m / 1000).toFixed(1) + ' km'; const ft = m * 3.28084; return ft < 1000 ? Math.max(25, Math.round(ft / 25) * 25) + ' ft' : (m / 1609.34).toFixed(1) + ' mi'; }
