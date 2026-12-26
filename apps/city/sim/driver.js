// Path-following driver for rigid-body cars: pure pursuit plus a curvature speed profile. Used by police, partners, recovering drivers and test bots.
import { clamp, wrap, headingOf } from './util.js';
export function resetDrive(d) { d ??= { pts: [], i: 0, stuck: 0, rev: 0, revDir: 1, left: 0, avoid: 0, off: 0 }; d.i = 0; d.stuck = 0; d.rev = 0; d.avoid = 0; return d; }
const NOOPT = {};
/** Drives v along d.pts (flat x,z). opt: {grip,brake,through,avoid,ignore,ram,pushy}. Returns the distance left to the end. */
export function drivePath(sim, v, d, vmax, dt, opt = NOOPT) {
  const P = d.pts, n = P.length / 2; if (n < 1) { v._thr = 0; v._brk = 1; return 0; }
  const sp = v.speed, asp = Math.abs(sp), t = v._t; v._hb = false; v._stay = false;
  // progress: advance while a later segment is nearer
  let i = Math.min(d.i, Math.max(0, n - 2)), best = 1e18, bi = i, bt = 0;
  for (let k = i; k < Math.min(n - 1, i + 14); k++) { const ax = P[k * 2], az = P[k * 2 + 1], dx = P[k * 2 + 2] - ax, dz = P[k * 2 + 3] - az, L = dx * dx + dz * dz || 1, u = clamp(((v.x - ax) * dx + (v.z - az) * dz) / L, 0, 1), q = (ax + dx * u - v.x) ** 2 + (az + dz * u - v.z) ** 2; if (q < best - 0.01) { best = q; bi = k; bt = u; } else if (best < 400 && q > best + 2500) break; }
  d.i = i = bi; d.off = Math.sqrt(best);
  const last = n - 1, i1 = Math.min(last, i + 1), la = clamp(3.5 + asp * 0.42 + t.L * 0.5, 5, 24), mu = (v._mu || 1) * t.muF, grip = (opt.grip ?? 0.62) * mu * 9.81, dec = (opt.brake ?? 0.55) * mu * 9.81, horizon = Math.max((asp * asp) / (2 * dec) + 30, la + 1);
  let tx = P[last * 2], tz = P[last * 2 + 1], got = false, lim = vmax, run = 0, x = P[i * 2] + (P[i1 * 2] - P[i * 2]) * bt, z = P[i * 2 + 1] + (P[i1 * 2 + 1] - P[i * 2 + 1]) * bt, ph = 0, has = false;
  for (let k = i + 1; k < n && run < horizon; k++) {
    const nx = P[k * 2], nz = P[k * 2 + 1], L = Math.hypot(nx - x, nz - z); if (L < 0.05) continue;
    if (!got && run + L >= la) { const u = (la - run) / L; tx = x + (nx - x) * u; tz = z + (nz - z) * u; got = true; }
    const h = headingOf(nx - x, nz - z);
    if (has) { const a = Math.abs(wrap(h - ph)); if (a > 0.06) { const R = clamp(clamp(L, 4, 14) / a, 4, 500), va = Math.sqrt(grip * R + 2 * dec * Math.max(0, run - 4)); if (va < lim) lim = va; } }
    ph = h; has = true; run += L; x = nx; z = nz;
  }
  let left = Math.hypot(P[i1 * 2] - v.x, P[i1 * 2 + 1] - v.z); for (let k = i1; k < last; k++) left += Math.hypot(P[k * 2 + 2] - P[k * 2], P[k * 2 + 3] - P[k * 2 + 1]); d.left = left;
  if (!opt.through) lim = Math.min(lim, Math.sqrt(2 * dec * 0.7 * Math.max(0, left - 2)));
  if (opt.siren) { // with a siren: past slower traffic on the centre side, as long as nothing comes the other way
    const H = sim.vehicles.hash, out = H.out, c = H.query(v.x, v.z, 24 + asp * 3), sh = Math.sin(v.heading), ch = Math.cos(v.heading), side = -sim.net.sd, W = t.width / 2; let block = false, clear = lim > 6; for (let k = 0; k < c; k++) { const o = out[k]; if (o === v || o === opt.ignore || Math.abs(o.y - v.y) > 2.5) continue; const dx = o.x - v.x, dz = o.z - v.z, f = dx * sh - dz * ch, r = dx * ch + dz * sh - (d.pass ?? 0), vo = o.vx * sh - o.vz * ch, w = W + o._t.width / 2 + 0.3; if (f > 1 && f < 10 + asp * 1.6 && Math.abs(r + (d.pass ?? 0)) < w && vo < asp + 3 && vo > -1) block = true; const rs = dx * ch + dz * sh - side * 3; if (Math.abs(rs) < w && f > -3 && (vo < -1 ? f < 22 + asp * 2.6 : f < 14 && Math.abs(vo - asp) < 6 && Math.abs(dx * ch + dz * sh) > 1.6)) clear = false; }
    if (block && clear) d.passT = 1.6; else if (!clear) d.passT = 0; d.passT = Math.max(0, (d.passT ?? 0) - dt); const want = d.passT > 0 ? side * 3 : 0; d.pass = (d.pass ?? 0) + clamp(want - (d.pass ?? 0), -3.5 * dt, 3.5 * dt); if (d.pass) { const h = headingOf(tx - x, tz - z), q = got ? headingOf(P[i1 * 2] - P[i * 2], P[i1 * 2 + 1] - P[i * 2 + 1]) : h; tx += Math.cos(q) * d.pass; tz += Math.sin(q) * d.pass; }
  }
  let e = wrap(headingOf(tx - v.x, tz - v.z) - v.heading);
  if (opt.avoid !== false) { // brake for, or edge round, vehicles ahead
    const H = sim.vehicles.hash, out = H.out, c = H.query(v.x, v.z, 12 + asp * 1.1), sh = Math.sin(v.heading), ch = Math.cos(v.heading); let push = 0; const w0 = d.wait = asp < 0.6 && d.held ? (d.wait ?? 0) + dt : Math.max(0, (d.wait ?? 0) - dt * (asp > 3 ? 1 : 0.2)); d.held = false; // patience runs out behind something that will not move
    for (let k = 0; k < c; k++) {
      const o = out[k]; if (o === v || o === opt.ignore || Math.abs(o.y - v.y) > 2.5) continue; const dx = o.x - v.x, dz = o.z - v.z, f = dx * sh - dz * ch, r = dx * ch + dz * sh; if (f < 1) continue;
      const vo = o.vx * sh - o.vz * ch, rel = Math.max(0, sp - vo), w = (t.width + o._t.width) / 2 + (Math.abs(vo) < 0.5 ? Math.max(0.15, 0.6 - w0 * 0.12) : 0.7), lat = r - f * Math.sin(clamp(e, -0.5, 0.5)); if (Math.abs(lat) > w) continue;
      const g = f - (t.length + o._t.length) / 2, vs = Math.sqrt(Math.max(0, 1.6 * dec * (g - 2))) + Math.max(0, vo); if (vs < lim && !opt.ram) { lim = Math.max(vs, opt.pushy ? 5 : w0 > 7 && Math.abs(vo) < 0.5 ? 2.2 : 0); if (lim < 1) d.held = true; } if (g < 5 + rel * 1.6 + (w0 > 3 ? 3 : 0)) push += (w0 > 7 ? 1.8 : 1) * (lat > 0 ? -1 : 1) * (1 - g / (6 + rel * 1.6)) * (w - Math.abs(lat));
    }
    const Q = sim.peds.hash, po = Q.out, pc = opt.peds === false ? 0 : Q.query(v.x + sh * (6 + asp * 0.7), v.z - ch * (6 + asp * 0.7), 7 + asp * 0.75);
    for (let k = 0; k < pc; k++) { // people: steer round them, brake if that is not enough
      const o = po[k]; if (o._st === 'dead' || o._inCar || o._mode === 'dead') continue; const dx = o.x - v.x, dz = o.z - v.z, f = dx * sh - dz * ch, g = f - t.length / 2; if (g < 0) continue; const T = Math.min(1.5, g / Math.max(3, asp)), r = dx * ch + dz * sh + (o.vx * ch + o.vz * sh) * T, w = t.width / 2 + 0.7, lat = r - f * Math.sin(clamp(e, -0.6, 0.6)); if (Math.abs(lat) > w) continue;
      const vs = Math.sqrt(Math.max(0, 2 * dec * (g - 1.5))); if (vs < lim) lim = Math.max(vs, opt.pushy ? 4 : 1.5); push += (lat > 0 ? -1 : 1) * clamp(1.3 - g / (8 + asp), 0, 1) * (w - Math.abs(lat)) * 0.7;
    }
    { const ax = P[i * 2], az = P[i * 2 + 1], dx = P[i1 * 2] - ax, dz = P[i1 * 2 + 1] - az, L = Math.hypot(dx, dz); if (L > 0.5) { const so = (dx * (v.z - az) - dz * (v.x - ax)) / L; if (so * push > 0 && Math.abs(so) > (push * sim.net.sd > 0 ? 0.9 : 2.2) && w0 < 7) push = 0; } } // no overtaking along the pavement
    d.avoid += (clamp(push * 0.32, -0.5, 0.5) - d.avoid) * Math.min(1, dt * 6); e += d.avoid;
  }
  if (Math.abs(e) > 1.9 && asp < 6 && d.rev <= 0 && !t.two) { d.rev = 1.4; d.revDir = Math.sign(e); }
  if (d.rev > 0) { d.rev -= dt; v._thr = 0; v._brk = 0.9; v._str = sp < 0.5 ? -d.revDir * 0.95 : 0; return left; }
  const R = la / (2 * Math.sin(clamp(Math.abs(e), 0.001, 1.5))), ang = Math.atan(t.L / R) * Math.sign(e) * 1.15, gl = Math.min(t.steer, Math.atan((t.L * t.muF * (v._mu || 1) * 10.3) / Math.max(1, sp * sp)) + 0.11);
  v._str = clamp(ang / gl, -1, 1); if (Math.abs(e) > 0.6) lim = Math.min(lim, 7);
  const err = lim - sp; if (err > 0) { v._thr = clamp(err * 0.5, 0.05, 1); v._brk = 0; if (Math.abs(v._str) > 0.7 && asp > 8) v._thr *= 0.5; } else { v._thr = 0; v._brk = -err < 0.7 ? 0 : clamp(-err * 0.35, 0, 1); }
  if (lim < 0.4) { v._thr = 0; v._brk = 1; v._stay = true; }
  if (asp < 0.7 && lim > 2.1 /* the crawl round an obstacle is 2.2 */) { d.stuck += dt; if (d.stuck > 1.6) { d.stuck = 0; d.rev = 1.5; d.revDir = Math.sign(e || 1) * (sim.rng.chance(0.75) ? 1 : -1); } } else if (asp > 2) d.stuck = 0;
  return left;
}
