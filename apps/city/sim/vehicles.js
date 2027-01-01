// Vehicle classes and physics: two-axle slip model with weight transfer and a friction circle, OBB contacts, damage.
import { clamp, wrap, approach, Hash, removeAt, inPoly, PI, TAU, settle } from './util.js';

// drive = share of engine force on the front axle (1 FWD, 0 RWD, .4 AWD). a/b = CG to front/rear axle. top in m/s, P in W.
// muF/muR: peak tyre friction. stiff: slip curve steepness. steer: max road-wheel angle (rad).
const T = (o) => ({ height: 1.45, hcg: 0.52, muF: 0.98, muR: 1.0, stiff: 9, steer: 0.62, hb: 0.55, seats: 4, hp: 1000, inertia: 1.0, ...o, L: o.a + o.b });
export const TYPES = {
  compact: T({ name: 'Pico Mini', mass: 1050, a: 1.0, b: 1.45, width: 1.7, length: 3.8, height: 1.5, P: 82e3, F: 4600, top: 47, drive: 1, muF: 0.96, muR: 1.0, value: 3200 }),
  sedan: T({ name: 'Merit 4', mass: 1450, a: 1.25, b: 1.5, width: 1.84, length: 4.7, P: 135e3, F: 6200, top: 56, drive: 0, value: 6500, muF: 0.95, muR: 0.99 }),
  sports: T({ name: 'Comet GT', mass: 1320, a: 1.32, b: 1.22, width: 1.86, length: 4.5, height: 1.28, hcg: 0.46, P: 250e3, F: 8600, top: 70, drive: 0, muF: 1.08, muR: 1.02, stiff: 10, steer: 0.68, seats: 2, value: 21000 }),
  super: T({ name: 'Velaza S', mass: 1380, a: 1.45, b: 1.2, width: 1.98, length: 4.45, height: 1.15, hcg: 0.4, P: 460e3, F: 12500, top: 92, drive: 0.35, muF: 1.24, muR: 1.28, stiff: 12, seats: 2, value: 88000 }),
  concept: T({ name: 'Vantor C', mass: 1480, a: 1.25, b: 1.55, width: 2.1, length: 4.36, height: 1.15, hcg: 0.42, P: 330e3, F: 10800, top: 78, drive: 0.25, muF: 1.18, muR: 1.22, stiff: 11, seats: 2, value: 64000 }),
  suv: T({ name: 'Ridge Runner', mass: 2150, a: 1.4, b: 1.55, width: 2.0, length: 4.95, height: 1.85, hcg: 0.72, P: 190e3, F: 9000, top: 53, drive: 0.45, muF: 0.9, muR: 0.93, stiff: 7.5, off: 0.92, value: 11500 }),
  van: T({ name: 'Hauler Van', mass: 1900, a: 1.2, b: 1.9, width: 2.0, length: 5.1, height: 2.1, hcg: 0.78, P: 110e3, F: 6400, top: 43, drive: 1, muF: 0.84, muR: 0.94, stiff: 7, value: 5400 }),
  pickup: T({ name: 'Longbed 1500', mass: 2050, a: 1.45, b: 1.95, width: 2.02, length: 5.6, height: 1.85, hcg: 0.7, P: 205e3, F: 9200, top: 52, drive: 0, muF: 0.9, muR: 0.88, stiff: 7.5, off: 0.9, seats: 2, value: 9800 }),
  truck: T({ name: 'Box Truck', mass: 5600, a: 2.0, b: 2.6, width: 2.4, length: 7.6, height: 3.2, hcg: 1.25, P: 210e3, F: 17500, top: 33, drive: 0, muF: 0.78, muR: 0.82, stiff: 6, steer: 0.6, seats: 2, hp: 1800, value: 14000 }),
  bus: T({ name: 'City Bus', mass: 11500, a: 3.0, b: 3.0, width: 2.55, length: 11.5, height: 3.1, hcg: 1.15, P: 260e3, F: 27000, top: 28, drive: 0, muF: 0.76, muR: 0.8, stiff: 6, steer: 0.75, seats: 20, hp: 2600, value: 9000 }),
  taxi: T({ name: 'City Cab', mass: 1500, a: 1.25, b: 1.5, width: 1.84, length: 4.7, height: 1.6, P: 125e3, F: 6000, top: 52, drive: 0, muF: 0.95, muR: 0.99, value: 5000 }),
  police: T({ name: 'Patrol Car', mass: 1650, a: 1.3, b: 1.55, width: 1.9, length: 4.95, P: 270e3, F: 9800, top: 66, drive: 0.3, muF: 1.1, muR: 1.14, stiff: 11, hp: 1300, value: 0 }),
  armored: T({ name: 'Bastion', mass: 6200, a: 1.8, b: 2.1, width: 2.45, length: 6.2, height: 2.6, hcg: 0.95, P: 380e3, F: 26000, top: 42, drive: 0.5, muF: 0.95, muR: 0.97, stiff: 8, hp: 5000, value: 0 }),
  moto: T({ name: 'Ibis 650', mass: 270, a: 0.72, b: 0.75, width: 0.75, length: 2.1, height: 1.15, hcg: 0.55, P: 58e3, F: 2500, top: 64, drive: 0, muF: 1.12, muR: 1.16, stiff: 11, steer: 0.55, seats: 2, hp: 500, two: true, value: 7200 }),
  scooter: T({ name: 'Colibri 125', mass: 200, a: 0.62, b: 0.65, width: 0.7, length: 1.8, height: 1.1, hcg: 0.5, P: 11e3, F: 1050, top: 27, drive: 0, muF: 0.98, muR: 1.0, steer: 0.6, seats: 2, hp: 400, two: true, value: 1400 }),
  boat: T({ name: 'Marlin 24', mass: 1700, a: 2.0, b: 2.0, width: 2.4, length: 7.2, height: 1.6, P: 220e3, F: 9000, top: 24, drive: 0, muF: 0.5, muR: 0.5, steer: 0.5, boat: true, value: 26000 }),
};
for (const k in TYPES) { const t = TYPES[k]; t.key = k; t.drag = t.P / t.top ** 3; t.izz = t.mass * (t.length ** 2 + t.width ** 2) / 12 * t.inertia; t.rad = Math.hypot(t.length, t.width) / 2; }
// civilian traffic mix, weights
export const MIX = [['sedan', 26], ['compact', 20], ['suv', 20], ['pickup', 9], ['van', 8], ['taxi', 6], ['sports', 5], ['truck', 3], ['bus', 2], ['super', 1], ['moto', 4], ['scooter', 3]];
const MIXT = MIX.reduce((s, m) => s + m[1], 0);
export const COLORS = [0xf2efe8, 0x1c1e22, 0x9aa0a6, 0x5b6168, 0xc23b2e, 0x2458a6, 0x1f7a78, 0xe7b23c, 0xf08a5d, 0x7fc8c2, 0xd96c8f, 0x3f5d3a];
/** As common as on a real street: white, black, grey and silver are three cars in four, pink is not one in a hundred */
export const STREET = [26, 22, 15, 14, 8, 9, 1, 1, 1, 1, 0, 2].flatMap((n, i) => Array(n).fill(COLORS[i]));
export function pickType(rng, wealthy = false) { let r = rng.next() * MIXT; for (const [k, w] of MIX) { r -= w; if (r <= 0) return wealthy && k === 'compact' && rng.chance(0.5) ? 'super' : k; } return 'sedan'; }

export const RAIL = 0, LOOSE = 1, PARKED = 2, WRECK = 3;
const G = 9.81, _s = { edge: -1, on: false, level: 0 }, _c = { x: 0, z: 0, nx: 0, nz: 0, pen: 0 };

export class VehicleSys {
  constructor(sim) { this.sim = sim; this.list = sim.state.vehicles; this.hash = new Hash(14, 256, 9); this.nid = 1; this.maxHalf = 6.2; this.loose = []; this.awake = []; /* loose ones that are not parked */ }
  create(type, x, z, heading, y = null) {
    const t = TYPES[type], s = this.sim, v = {
      id: this.nid++, type, x, y: 0, z, heading, pitch: 0, roll: 0, steer: 0, wheelSpin: 0, speed: 0, health: t.hp, maxHealth: t.hp, color: s.rng.pick(STREET), siren: false, driver: null, brake: false, reversing: false, indicator: 0, horn: 0, smoke: 0, fire: 0, wreck: false, lights: false, rpm: 0, gear: 1, slip: 0, surface: 'road', occupants: 0, dents: [0, 0, 0, 0],
      // internals (underscored fields are private to the sim)
      _t: t, _mode: LOOSE, vx: 0, vz: 0, vy: 0, w: 0, _ax: 0, _ay: 0, _thr: 0, _brk: 0, _str: 0, _hb: false, _rev: false, _cx: 1e9, _cz: 1e9, _polys: null, _sleep: 0, _level: 0, _npc: null, _cop: null, _hitT: -99, _stolen: false, _plate: s.rng.int(1e6), _own: null, _surfT: 0, _mu: 1, _lastHitBy: null, _air: false, _mission: false, _rollv: 0, _pitchv: 0, _gf: 0, _gr: 0, _gp: 0, _gq: 0,
      // set later: declared here so that every car keeps one layout (each new layout throws the compiled code for all cars away)
      _stay: undefined, _abandon: undefined, _av: undefined, _gy: undefined, _sink: undefined, _sunk: undefined, _edge: undefined, _cl: undefined, _spot: undefined, _force: undefined, _patrol: undefined, _limp: undefined, _crT: undefined, _leanT: undefined, _assist: undefined, _left: undefined, _broken: undefined, _loot: undefined, _target: undefined, _warned: undefined, _wreckT: undefined, _free: undefined, _gone: undefined, alarm: undefined, upgrades: undefined,
    };
    v.y = y ?? s.env.height(x, z, 0); if (!t.boat) { this.lean(v); v.pitch = v._gp; v.roll = v._gq; } this.list.push(settle('car', v)); return v;
  }
  remove(v) { const i = this.list.indexOf(v); if (i >= 0) removeAt(this.list, i); if (v._npc) this.sim.traffic.detach(v); v._gone = true; }
  rebuild() { this.hash.build(this.list); this.loose.length = this.awake.length = 0; for (let i = 0; i < this.list.length; i++) { const v = this.list[i]; if (v._mode === RAIL) continue; this.loose.push(v); if (v._mode !== PARKED) this.awake.push(v); } }

  /** How the ground under the car leans: v._gf rise per metre forward, v._gr to the right; _gp and _gq the same as body angles. */
  lean(v) {
    const E = this.sim.env, t = v._t, a = t.length * 0.32, b = t.width * 0.45, s = Math.sin(v.heading), c = Math.cos(v.heading), y = v.y + 0.3, F = E.floor(v.x + s * a, v.z - c * a, y), B = E.floor(v.x - s * a, v.z + c * a, y), R = E.floor(v.x + c * b, v.z + s * b, y), L = E.floor(v.x - c * b, v.z - s * b, y); let f = (F - B) / (2 * a), r = (R - L) / (2 * b);
    if (f > 0.5 || f < -0.5) f = 0; if (r > 0.45 || r < -0.45) r = 0; /* the edge of a bridge, not a slope */ v._gf = f; v._gr = r; v._gp = Math.atan(f); v._gq = -Math.atan(r) * (t.two ? 0 : 1);
  }
  /** Integrate one free vehicle. Controls are in v._thr/_brk (0..1), v._str (-1..1), v._hb. */
  step(v, dt) {
    if (v._mode === PARKED && v._sleep > 200 && !(v.fire > 0)) return; /* long settled */ if (v._t.boat) return this.stepBoat(v, dt);
    const idle = v._thr === 0 && v._str === 0 && !(v._brk > 0 && v.driver === 'player' && !v._stay) /* backing out from a standstill */ && v.w * v.w + v.vx * v.vx + v.vz * v.vz < 0.004;
    if (idle && !v._air) { if (++v._sleep > 20) { v.vx = v.vz = v.w = 0; v.speed = 0; v.brake = v._brk > 0; v.roll += (v._gq - v.roll) * 0.1; v.pitch += (v._gp - v.pitch) * 0.1; this.burn(v, dt); return; } } else v._sleep = 0;
    const N = v.speed > 18 || v.speed < -8 ? 2 : 1, h = dt / N; for (let i = 0; i < N; i++) this.sub(v, h);
    this.burn(v, dt);
  }
  sub(v, dt) {
    const t = v._t, sim = this.sim, m = t.mass; let sh = Math.sin(v.heading), ch = Math.cos(v.heading);
    let u = v.vx * sh - v.vz * ch, s = v.vx * ch + v.vz * sh; // forward, right
    // surface sampled at 15 Hz
    if ((v._surfT -= dt) <= 0) { v._surfT = 0.06; const mu = sim.env.surface(v.x, v.z, v.y, _s); v._mu = mu; v._gy = _s.h; if (_s.h < v.y - 0.6 && !v._air) this.lip(v); v._level = _s.level; v.surface = _s.kind; v._edge = _s.edge; this.lean(v); } else if (!v._air && v._gf) v._gy += u * v._gf * dt;
    const off = v.surface === 'grass' || v.surface === 'sand', mu = off && t.off ? Math.max(v._mu, t.off * 0.8) : v._mu, wet = sim.env.wet;
    // steering: wheel angle limited so that the front tyres sit near their peak
    const au = Math.abs(u), lim = Math.min(t.steer, Math.atan((t.L * t.muF * mu * G * 1.05) / Math.max(1, u * u)) + 0.11);
    const beta = au > 4 ? Math.atan2(s, au) : 0;
    let target = v._str * lim; if (u > 4 && Math.abs(beta) > 0.06) target = clamp(target + beta * (v._hb ? 0.35 : 0.75), -t.steer, t.steer);
    v.steer = v._raw ? v._str * t.steer : approach(v.steer, target, dt * (Math.abs(target) < Math.abs(v.steer) ? 5.5 : 3.6) * t.steer * (1 + 3 / (3 + au)));
    let Fx = 0, brk = v._brk, thr = v._thr; v._rev = false;
    if (brk > 0 && u < 0.8 && thr === 0 && !v._stay) { Fx = -t.F * 0.55 * brk * (u > -9 ? 1 : 0); brk = 0; v._rev = true; }
    else if (thr > 0 && u < -0.8) { brk = 1; thr = 0; }
    if (thr > 0 && !v._air) { Fx = Math.min(t.F, t.P / Math.max(au, 3)) * thr; if (v._limp) Fx *= 0.6; }
    v.reversing = v._rev; v.brake = v._brk > 0.05 && !v._rev;
    let ax = 0, ay = 0, dw = 0;
    if (!v._air) {
      const Nf = Math.max(0.1, (m * G * t.b - m * v._ax * t.hcg) / t.L), Nr = Math.max(0.1, (m * G * t.a + m * v._ax * t.hcg) / t.L), k = mu * (v._grip ?? 1) * (v._leanT > sim.t ? 0.12 : 1) * (brk > 0 ? t.brk ?? 1 : 1);
      const cF = t.muF * k * Nf, cR = t.muR * k * Nr, su = u >= 0 ? 1 : -1;
      let fF = Fx * t.drive, fR = Fx * (1 - t.drive); const bT = brk * 0.965 * (cF + cR);
      if (brk > 0 && au > 0.05) { const f = Math.min(1, au / 0.6); fF -= su * bT * (cF / (cF + cR)) * f; fR -= su * bT * (cR / (cF + cR)) * f; }
      if (!v._raw && !v._hb && thr > 0) { const sl = Math.abs(Math.atan2(s - t.b * v.w, Math.max(au, 1.2))); if (sl > 0.1 && au > 4) fR *= clamp(1 - (sl - 0.1) * 2.2, 0.3, 1); } // light traction control
      if (v._hb && au > 0.3) fR = -su * cR * 0.7;
      let spin = 0; if (Math.abs(fF) > cF) { spin = 1; fF = Math.sign(fF) * cF * 0.92; } if (Math.abs(fR) > cR) { spin = 1; fR = Math.sign(fR) * cR * 0.94; }
      const d = Math.max(au, 1.2), aF = Math.atan2(s + t.a * v.w, d) - v.steer * su, aR = Math.atan2(s - t.b * v.w, d), B = t.stiff;
      const mf = Math.sqrt(Math.max(0.04, 1 - (fF / cF) ** 2)), mr = v._hb && au > 2 ? 0.42 : Math.sqrt(Math.max(0.07, 1 - (fR / cR) ** 2));
      const yF = -cF * mf * Math.sin(1.45 * Math.atan(B * aF)), yR = -cR * mr * Math.sin(1.35 * Math.atan(B * (t.two ? 1.2 : 1) * aR)), cs = Math.cos(v.steer), ss = Math.sin(v.steer);
      const roll = (off ? 0.055 : 0.013) * m * G * Math.min(1, au), drag = t.drag * u * au;
      const X = fF * cs - yF * ss * su + fR - su * roll - drag - (au > 0.5 ? m * G * Math.sin(v._gp) : 0), Y = yF * cs + fF * ss + yR;
      ax = X / m; ay = Y / m; dw = (t.a * (yF * cs + fF * ss) - t.b * yR) / t.izz; if (!v._raw && u > 5) { const lim2 = v._hb ? 0.75 : thr > 0.5 ? 0.42 : 0.24, ex = Math.abs(beta) - lim2; if (ex > 0) dw += Math.sign(beta) * Math.min(6, ex * 16) - (v.w * beta < 0 ? v.w * Math.min(3, ex * 9) : 0); } // stability help: long drifts yes, spins no
      v.slip = clamp(Math.max(Math.abs(aR) * (au > 3 ? 1 : 0) - 0.1, spin && au < 12 ? 0.35 : 0, v._hb && au > 3 ? 0.5 : 0, brk > 0.9 && au > 8 ? 0.2 : 0) * 2, 0, 1);
    }
    v._ax += (ax - v._ax) * Math.min(1, dt * 14); v._ay += (ay - v._ay) * Math.min(1, dt * 14);
    v.vx += (ax * sh + ay * ch) * dt; v.vz += (-ax * ch + ay * sh) * dt; v.w += dw * dt;
    if (!v._air) {
      // below ~3 m/s slip angles are ill-conditioned: blend to rolling without slip
      u = v.vx * sh - v.vz * ch; s = v.vx * ch + v.vz * sh; const lo = 1 - clamp((Math.abs(u) - 1) / 3, 0, 1);
      if (lo > 0) { const kw = (u * Math.tan(v.steer)) / t.L, f = Math.min(1, dt * 16 * lo), ds = -(s - kw * t.b) * f * (v._hb && Math.abs(u) > 2 ? 0.2 : 1); v.vx += ch * ds; v.vz += sh * ds; v.w += (kw - v.w) * f; }
      if (thr === 0 && Fx === 0) { const st = Math.hypot(v.vx, v.vz); if (v._leanT > sim.t) { if (st > 0.001 && st < 4) { const k = Math.max(0, 1 - ((0.9 + 0.9 * st) * dt) / st); v.vx *= k; v.vz *= k; } /* locked wheels scraping along */ } else if (st < 0.25 && (brk > 0 || v._hb || !v.driver || v._stay)) { v.vx = v.vz = 0; v.w *= 0.5; } }
      v.w *= 1 - dt * (0.35 + (v._assist ?? 0)); if (Math.abs(v.w) > 4.5) v.w = Math.sign(v.w) * 4.5;
    }
    v.x += v.vx * dt; v.z += v.vz * dt; v.heading = wrap(v.heading + v.w * dt);
    // vertical
    const gy = v._gy ?? 0;
    if (v._air) { v.vy -= G * dt; v.y += v.vy * dt; if (v.y <= gy) { const imp = -v.vy; v.y = gy; v._air = false; v.vy = 0; if (imp > 6) this.damage(v, (imp - 6) * 45, null, 0, 0, true); v._pitchv += imp * 0.05; } }
    else { const dy = gy - v.y, step = 7 * dt * (1 + Math.abs(v.speed) * 0.12); if (dy < -0.6) { v._air = true; v.vy = Math.min(3, v._cl || 0); } else { const ny = v.y + clamp(dy, -step, step); v._cl = (v._cl || 0) * 0.8 + ((ny - v.y) / dt) * 0.2; v.y = ny; } }
    sh = Math.sin(v.heading); ch = Math.cos(v.heading); v.speed = v.vx * sh - v.vz * ch;
    // body attitude: damped spring
    const rT = t.two ? clamp(Math.atan2(v.speed * v.w, G), -0.95, 0.95) : clamp(-v._ay * 0.0095 * (t.hcg / 0.52), -0.12, 0.12), pT = t.two ? clamp(v._ax * 0.012, -0.1, 0.25) : clamp(v._ax * 0.0075 * (t.hcg / 0.52), -0.08, 0.08);
    v._rollv += ((rT + (v._air ? 0 : v._gq) - v.roll) * 70 - v._rollv * 10) * dt; v.roll += v._rollv * dt; v._pitchv += ((pT + (v._air ? 0 : v._gp) - v.pitch) * 80 - v._pitchv * 10) * dt; v.pitch += v._pitchv * dt;
    v.wheelSpin = (v.wheelSpin + (v.speed * dt) / 0.33) % TAU;
    const gr = clamp(Math.abs(v.speed) / (t.top / 5.2), 0, 4.99); v.gear = v._rev ? -1 : 1 + (gr | 0); v.rpm = clamp(0.18 + (gr % 1) * 0.55 + thr * 0.2 + (v._air ? 0.2 : 0), 0, 1);
    this.walls(v);
  }
  stepBoat(v, dt) {
    const t = v._t, sh = Math.sin(v.heading), ch = Math.cos(v.heading); let u = v.vx * sh - v.vz * ch, s = v.vx * ch + v.vz * sh; const wet = this.sim.env.isWater(v.x, v.z);
    v.steer = approach(v.steer, v._str * t.steer, dt * 1.5); const F = (Math.min(t.F, t.P / Math.max(3, Math.abs(u))) * v._thr - (v._brk > 0 ? 3500 * v._brk : 0)) * (wet ? 1 : 0);
    u += ((F - 95 * u - t.drag * u * Math.abs(u)) / t.mass) * dt; s *= 1 - Math.min(1, dt * (wet ? 1.4 : 6)); if (!wet) u *= 1 - Math.min(1, dt * 3);
    v.w += ((v.steer * u * 0.14) - v.w) * Math.min(1, dt * 2.2); v.heading = wrap(v.heading + v.w * dt); v.vx = u * sh + s * ch; v.vz = -u * ch + s * sh;
    const nx = v.x + v.vx * dt, nz = v.z + v.vz * dt; if (wet && !this.sim.env.isWater(nx, nz)) { v.vx *= -0.2; v.vz *= -0.2; } else { v.x = nx; v.z = nz; }
    v.speed = u; v.y = 0.15 * Math.sin(this.sim.t * 1.3 + v.id); v.pitch = clamp(u * 0.006, 0, 0.12); v.roll = v.w * u * 0.012; v.surface = 'water'; v.wheelSpin += u * dt; this.walls(v);
  }
  /** Static polygons: the body is three circles along its axis. */
  walls(v) {
    const t = v._t, polys = this.sim.env.polysNear(v, t.rad + 1.5); if (!polys.length) return;
    const r = t.width / 2 + 0.02, ext = t.length / 2 - r, sh = Math.sin(v.heading), ch = Math.cos(v.heading), n = t.length > 6 ? 5 : 3;
    for (let i = 0; i < n; i++) { const o = ext * (1 - (2 * i) / (n - 1)), cx = v.x + sh * o, cz = v.z - ch * o; if (this.sim.env.pushCircle(polys, cx, cz, r, v.y, v.y + Math.min(t.height, 2.4) /* mapped clearances are rough: no invisible height limit for trucks */, _c)) this.hitStatic(v, _c); }
  }
  hitStatic(v, c, give = 1) {
    v.x += c.nx * c.pen; v.z += c.nz * c.pen; const t = v._t, rx = c.x - v.x, rz = c.z - v.z;
    // clockwise yaw w moves the point (rx,rz) by w * (-rz, rx)
    const pvx = v.vx - v.w * rz, pvz = v.vz + v.w * rx, vn = pvx * c.nx + pvz * c.nz; if (vn >= 0) return 0;
    const rn = rx * c.nz - rz * c.nx, J = (-(1.18) * vn * give) / (1 / t.mass + (rn * rn) / t.izz); this.impulse(v, c.nx * J, c.nz * J, rx, rz);
    const tx = -c.nz, tz = c.nx, vt = pvx * tx + pvz * tz, rt = rx * tz - rz * tx, Jt = clamp(-vt / (1 / t.mass + (rt * rt) / t.izz), -0.22 * J, 0.22 * J); this.impulse(v, tx * Jt, tz * Jt, rx, rz);
    const dv = J / t.mass; if (dv > 1.2) { this.damage(v, (dv - 1.2) ** 1.4 * 6.2, null, rx, rz, true); this.crash(v, dv, 'wall'); if (v === this.sim.playerVehicle) this.sim.player.jolt(dv); } return dv;
  }
  impulse(v, ix, iz, rx, rz) { v.vx += ix / v._t.mass; v.vz += iz / v._t.mass; v.w += (rx * iz - rz * ix) / v._t.izz; v._sleep = 0; }
  crash(v, dv, what) { if (this.sim.t - (v._crT ?? -9) < 0.25) return; v._crT = this.sim.t; this.sim.emit('crash', { x: v.x, y: v.y, z: v.z, force: Math.min(1, dv / 14), what, vehicle: v.id, player: v === this.sim.playerVehicle }); }
  /** Decks have mitred corners: a wheel's width beyond the edge still counts as deck. */
  lip(v) { const E = this.sim.env; for (let k = 0; k < 4; k++) { const a = v.heading + k * 1.571 + 0.785, x = v.x + Math.sin(a) * 2.6, z = v.z - Math.cos(a) * 2.6, h = E.floor(x, z, v.y); if (h > v.y - 0.6) { v._gy = h; _s.kind = 'road'; return; } } }
  /** soft: a knock can cripple a car but never set it alight; that takes bullets, fire or a blast. */
  damage(v, d, by, rx = 0, rz = 0, soft = false) {
    if (v.wreck || v._god) return; if (v.driver === 'player') d *= 0.75; if (soft) d = Math.max(0, Math.min(d, v.health - v.maxHealth * 0.12)); else if (by) v._lastHitBy = by; v.health = Math.max(0, v.health - d);
    if (rx || rz) { const sh = Math.sin(v.heading), ch = Math.cos(v.heading), f = rx * sh - rz * ch, r = rx * ch + rz * sh, q = Math.abs(f) / v._t.length > Math.abs(r) / v._t.width ? (f > 0 ? 0 : 2) : r > 0 ? 1 : 3; v.dents[q] = Math.min(1, v.dents[q] + d / v.maxHealth * 1.6); }
    const f = v.health / v.maxHealth; v.smoke = f < 0.35 ? 1 - f / 0.35 : 0; v._limp = f < 0.2; if (v.health <= 0 && !v.fire) { v.fire = 5.5; this.sim.emit('vehicleFire', { x: v.x, y: v.y, z: v.z, vehicle: v.id }); }
  }
  burn(v, dt) { if (v.fire > 0 && !v.wreck) { v.fire -= dt; if (v.fire <= 0) this.explode(v); } }
  explode(v) {
    if (v.wreck) return; v.wreck = true; v.fire = 0; v.health = 0; v.smoke = 1; v._wreckT = this.sim.t; const { x, y, z } = v; if (v._npc) this.sim.traffic.detach(v); v._mode = LOOSE; v._thr = v._brk = 0; v.siren = false; v._av = null; v._air = true; v.vy = 5; v._cop = null;
    this.sim.explosion(x, y, z, 8, v._lastHitBy, v); if (v.driver !== 'player') v.driver = null;
  }

  /** Vehicle-vehicle contacts. Every loose vehicle against its neighbours. */
  contacts() {
    const L = this.loose, H = this.hash;
    for (let i = 0; i < L.length; i++) {
      const a = L[i]; if (a._sleep > 20 && a._mode !== LOOSE) continue;
      const c = H.query(a.x, a.z, a._t.rad + this.maxHalf), out = H.out;
      for (let k = 0; k < c; k++) { const b = out[k]; if (b === a || (b._mode !== RAIL && b.id < a.id && !(b._sleep > 20 && b._mode !== LOOSE)) || (a._sleep > 20 && b._sleep > 20 && b._mode !== RAIL)) continue; if (Math.abs(a.y - b.y) > 2.2) continue; this.pair(a, b); }
    }
  }
  /** SAT of two oriented boxes in the plane. */
  pair(a, b) {
    const dx = b.x - a.x, dz = b.z - a.z, R = a._t.rad + b._t.rad; if (dx * dx + dz * dz > R * R) return false;
    const sa = Math.sin(a.heading), ca = Math.cos(a.heading), sb = Math.sin(b.heading), cb = Math.cos(b.heading), al = a._t.length / 2, aw = a._t.width / 2, bl = b._t.length / 2, bw = b._t.width / 2;
    let best = 1e9, nx = 0, nz = 0;
    for (let i = 0; i < 4; i++) {
      const ax = i === 0 ? sa : i === 1 ? ca : i === 2 ? sb : cb, az = i === 0 ? -ca : i === 1 ? sa : i === 2 ? -cb : sb;
      const d = dx * ax + dz * az, ra = al * Math.abs(sa * ax - ca * az) + aw * Math.abs(ca * ax + sa * az), rb = bl * Math.abs(sb * ax - cb * az) + bw * Math.abs(cb * ax + sb * az), p = ra + rb - Math.abs(d);
      if (p <= 0) return false; if (p < best) { best = p; const s = d >= 0 ? 1 : -1; nx = ax * s; nz = az * s; }
    }
    // contact point: mean of corners of each box inside the other
    let px = 0, pz = 0, n = 0;
    for (let i = 0; i < 4; i++) {
      const f = i < 2 ? 1 : -1, r = i & 1 ? 1 : -1;
      let x = b.x + sb * bl * f + cb * bw * r, z = b.z - cb * bl * f + sb * bw * r, ex = x - a.x, ez = z - a.z; if (Math.abs(ex * sa - ez * ca) <= al + 0.02 && Math.abs(ex * ca + ez * sa) <= aw + 0.02) { px += x; pz += z; n++; }
      x = a.x + sa * al * f + ca * aw * r; z = a.z - ca * al * f + sa * aw * r; ex = x - b.x; ez = z - b.z; if (Math.abs(ex * sb - ez * cb) <= bl + 0.02 && Math.abs(ex * cb + ez * sb) <= bw + 0.02) { px += x; pz += z; n++; }
    }
    if (n) { px /= n; pz /= n; } else { px = (a.x + b.x) / 2; pz = (a.z + b.z) / 2; }
    if (b._mode === RAIL) this.sim.traffic.knock(b); if (a._mode === RAIL) this.sim.traffic.knock(a);
    const ma = a._t.mass, mb = b._t.mass, sum = 1 / ma + 1 / mb, cor = Math.max(0, best - 0.01) * 0.7; a.x -= nx * cor * (1 / ma / sum); a.z -= nz * cor * (1 / ma / sum); b.x += nx * cor * (1 / mb / sum); b.z += nz * cor * (1 / mb / sum);
    const rax = px - a.x, raz = pz - a.z, rbx = px - b.x, rbz = pz - b.z, rvx = b.vx - b.w * rbz - a.vx + a.w * raz, rvz = b.vz + b.w * rbx - a.vz - a.w * rax, vn = rvx * nx + rvz * nz;
    if (a.driver === 'player' && !b.driver && !b._force && Math.abs(a.speed) < 4 && (a._thr > 0 || a._rev)) b._leanT = this.sim.t + 0.1; else if (b.driver === 'player' && !a.driver && !a._force && Math.abs(b.speed) < 4 && (b._thr > 0 || b._rev)) a._leanT = this.sim.t + 0.1; /* a steady push slides an empty car; police boxing you in hold */
    if (vn >= 0) return true;
    const va = a.vx * nx + a.vz * nz, vb = -(b.vx * nx + b.vz * nz); // how fast each drove into the other
    const ra = rax * nz - raz * nx, rb = rbx * nz - rbz * nx, K = 1 / ma + 1 / mb + (ra * ra) / a._t.izz + (rb * rb) / b._t.izz, J = (-1.2 * vn) / K; this.impulse(a, -nx * J, -nz * J, rax, raz); this.impulse(b, nx * J, nz * J, rbx, rbz);
    const tx = -nz, tz = nx, vt = rvx * tx + rvz * tz, Jt = clamp(-vt / K, -0.3 * J, 0.3 * J); this.impulse(a, -tx * Jt, -tz * Jt, rax, raz); this.impulse(b, tx * Jt, tz * Jt, rbx, rbz);
    const da = J / ma, db = J / mb, now = this.sim.t;
    if (da > 0.8 || db > 0.8) {
      if (da > 1.5) this.damage(a, (da - 1.5) ** 1.35 * 7.2, b.driver === 'player' ? 'player' : null, rax, raz, true); if (db > 1.5) this.damage(b, (db - 1.5) ** 1.35 * 7.2, a.driver === 'player' ? 'player' : null, rbx, rbz, true);
      if (a.driver === 'player') this.sim.player.jolt(da); else if (b.driver === 'player') this.sim.player.jolt(db); this.crash(a, Math.max(da, db), 'vehicle'); if (a.driver === 'player' && b.driver === 'npc') this.sim.traffic.bumped(b, a, db, va >= vb); else if (b.driver === 'player' && a.driver === 'npc') this.sim.traffic.bumped(a, b, da, vb >= va);
      if ((a.driver === 'player' && b._cop) || (b.driver === 'player' && a._cop)) this.sim.police.rammed(a.driver === 'player' ? b : a, a.driver === 'player' ? db : da, a.driver === 'player' ? a : b);
    }
    a._hitT = b._hitT = now; return true;
  }
}
