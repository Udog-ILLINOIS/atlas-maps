// What a body can do on foot beyond walking: roll away, go over low things, press against cover.
import { headingOf, clamp, lerp, turnTo } from './util.js';
const _c = { x: 0, z: 0, nx: 0, nz: 0, pen: 0 }, near = (p, r) => ({ x: p.x, z: p.z, _cx: 1e9, _cz: 1e9, _polys: null, r });
const polys = (sim, p, r) => sim.env.polysNear(near(p, r), r);
/** Distance from (x,z) to the side of a car (negative inside) and which way is out. */
function side(v, x, z, o) { const sh = Math.sin(v.heading), ch = Math.cos(v.heading), dx = x - v.x, dz = z - v.z, f = dx * sh - dz * ch, r = dx * ch + dz * sh, a = Math.abs(f) - v._t.length / 2, b = Math.abs(r) - v._t.width / 2; if (a > b) { const s = f > 0 ? 1 : -1; o.nx = sh * s; o.nz = -ch * s; o.d = a; } else { const s = r > 0 ? 1 : -1; o.nx = ch * s; o.nz = sh * s; o.d = b; } return o; }
const _s = { nx: 0, nz: 0, d: 0 };
/** What stands at (x,z)? null, or {top, car}. Top: metres above the feet, Infinity if it cannot be climbed. */
function at(sim, p, P, x, z) {
  const H = sim.vehicles.hash, c = H.query(x, z, 7); for (let i = 0; i < c; i++) { const v = H.out[i]; if (v._gone || Math.abs(v.y - p.y) > 1.6 || side(v, x, z, _s).d > 0.36) continue; return { top: v._t.height <= 1.55 && Math.abs(v.speed) < 2 ? v._t.height * 0.75 + v.y - p.y : Infinity, car: v }; }
  if (!sim.env.pushCircle(P, x, z, 0.36, p.y, p.y + 1.75, _c)) return null; return { top: sim.env.pushCircle(P, x, z, 0.36, p.y + 1.0, p.y + 1.75, _c) ? Infinity : 1.3, car: null };
}
/** Over a hood, a low wall, a fence: only if there is ground on the other side. */
export function vault(sim, p, dx, dz) {
  const P = polys(sim, p, 5); let d = 0.3, o = null; for (; d < 1.25 && !o; d += 0.15) o = at(sim, p, P, p.x + dx * d, p.z + dz * d); if (!o || o.top > 1.45) return false;
  for (let e = d + 0.3; e < 4.4; e += 0.15) { const x = p.x + dx * e, z = p.z + dz * e, q = at(sim, p, P, x, z); if (q) { if (q.top > 1.45) return false; continue; } const y = sim.env.floor(x, z, p.y + 0.4); if (Math.abs(y - p.y) > 1.1 || sim.env.isWater(x, z, p.y)) return false; p._vault = { t: 0, T: 0.4 + e * 0.11, x: p.x, z: p.z, y: p.y, X: x, Z: z, Y: y, h: Math.max(0.7, o.top) }; p.cover = p._cov = null; p.crouch = false; p.heading = headingOf(dx, dz); sim.emit('vault', { x: p.x, y: p.y, z: p.z, car: o.car?.id ?? null }); return true; } return false;
}
export function vaulting(p, dt) { const v = p._vault, k = clamp((v.t += dt) / v.T, 0, 1); p.x = lerp(v.x, v.X, k); p.z = lerp(v.z, v.Z, k); p.y = lerp(v.y, v.Y, k) + Math.sin(k * Math.PI) * v.h * 0.85; p.vx = (v.X - v.x) / v.T; p.vz = (v.Z - v.z) / v.T; p.speed = Math.hypot(p.vx, p.vz); p.anim = 'vault'; p._cx = 1e9; if (k >= 1) { p._vault = null; p.y = v.Y; p._air = false; p.vy = 0; } }

export function dodge(sim, p, dx, dz) { if (sim.t < (p._dodgeAt ?? 0) || p.stamina < 0.15) return false; p._dodge = 0.42; p._dodgeAt = sim.t + 0.85; p.stamina -= 0.12; p._dx = dx; p._dz = dz; p.cover = p._cov = null; sim.emit('dodge', { x: p.x, z: p.z }); return true; }

/** The nearest wall or car within reach: {nx,nz (away from it), d, low, car}. */
function touch(sim, p, x, z, P, reach) {
  let b = null; if (sim.env.pushCircle(P, x, z, reach, p.y, p.y + 1.2, _c)) b = { nx: _c.nx, nz: _c.nz, d: reach - _c.pen, car: null, low: !sim.env.pushCircle(P, x, z, reach, p.y + 1.25, p.y + 1.75, { ..._c }) };
  const H = sim.vehicles.hash, c = H.query(x, z, 7); for (let i = 0; i < c; i++) { const v = H.out[i]; if (v._gone || v._t.two || Math.abs(v.speed) > 0.5 || Math.abs(v.y - p.y) > 1.2) continue; side(v, x, z, _s); if (_s.d < reach && _s.d > -0.1 && (!b || _s.d < b.d)) b = { nx: _s.nx, nz: _s.nz, d: _s.d, car: v, low: v._t.height < 1.8 }; } return b;
}
const GAP = 0.42, REACH = 1.0;
export function cover(sim, p) { if (p.cover) { p.cover = p._cov = null; p.crouch = false; return false; } const P = polys(sim, p, 3), w = touch(sim, p, p.x, p.z, P, 1.6); if (!w) return false; p._cov = { ...w, x: p.x + w.nx * (GAP - w.d), z: p.z + w.nz * (GAP - w.d) }; p.cover = { side: 0, low: w.low }; p.vx = p.vz = 0; sim.emit('cover', { x: p.x, z: p.z, low: w.low }); return true; }
/** One step in cover. Returns false when the player has let go of it. */
export function covering(sim, p, dx, dz, m, inp, dt) {
  const C = p._cov, away = dx * C.nx + dz * C.nz; if ((m > 0.3 && away > 0.55) || (inp.sprint && m > 0.3) || (C.car && (C.car._gone || Math.abs(C.car.speed) > 0.5))) { p.cover = p._cov = null; p.crouch = false; return false; }
  const P = polys(sim, p, 3), rx = C.nz, rz = -C.nx, go = m > 0.1 && !p.aiming ? clamp(dx * rx + dz * rz, -1, 1) : 0; // right-hand side of somebody who faces the wall
  if (go) { const x = C.x + rx * go * 1.7 * dt, z = C.z + rz * go * 1.7 * dt, w = touch(sim, p, x, z, P, REACH); if (w && w.car === C.car && w.nx * C.nx + w.nz * C.nz > 0.7 && !at2(sim, p, P, x, z, C.car)) { C.nx = w.nx; C.nz = w.nz; C.low = w.low; C.x = x + w.nx * (GAP - w.d); C.z = z + w.nz * (GAP - w.d); } }
  if (sim.tick % 6 === 0) { const open = (s) => { const w = touch(sim, p, C.x + rx * s * 0.75, C.z + rz * s * 0.75, P, 0.7); return !w || w.nx * C.nx + w.nz * C.nz < 0.7; }, R = open(1), L = open(-1); p.cover = { side: R && !L ? 1 : L && !R ? -1 : R && L ? (p.cover.side || 1) : 0, low: C.low }; }
  const lean = p.aiming && !C.low ? p.cover.side * 0.7 : 0, tx = C.x + rx * lean, tz = C.z + rz * lean, k = Math.min(1, dt * 11), ox = p.x, oz = p.z; p.x += (tx - p.x) * k; p.z += (tz - p.z) * k; p.vx = (p.x - ox) / dt; p.vz = (p.z - oz) / dt; p.speed = Math.abs(go) * 1.7; p.crouch = C.low && !p.aiming; p.y += clamp(sim.env.floor(p.x, p.z, p.y) - p.y, -6 * dt, 9 * dt);
  p.heading = turnTo(p.heading, p.aiming ? p.aimYaw : headingOf(C.nx, C.nz), 14 * dt); p.anim = p.aiming ? 'aim' : p.crouch ? 'crouch' : p.speed > 0.3 ? 'walk' : 'idle'; return true;
}
const at2 = (sim, p, P, x, z, car) => { const q = at(sim, p, P, x, z); return q && q.car !== car && q.car; };
