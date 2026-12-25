// Third-person camera. Compass yaw as in the sim: 0 = north (-z), clockwise. No three.js import needed; works on any {position, lookAt, fov}.
import { settings } from './settings.js';
const PI = Math.PI, TAU = PI * 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
export const wrap = a => { a %= TAU; return a > PI ? a - TAU : a < -PI ? a + TAU : a; };
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
const smooth = t => t * t * t * (t * (t * 6 - 15) + 10);
export const CAR_VIEWS = ['chase', 'far', 'bonnet', 'cinematic'];

/** First hit of the segment a->b (xz) with building walls, as a fraction 0..1 (1 = free). ya, yb = heights of the ends. */
export function wallHit(colliders, ax, ay, az, bx, by, bz, pad = 0.35) {
  const cx = (ax + bx) / 2, cz = (az + bz) / 2, dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz); if (L < 1e-3) return 1;
  let best = 1; const list = colliders?.query?.(cx, cz, L / 2 + 1.5); if (!list) return 1;
  for (const o of list) {
    const p = o.poly, n = p.length; if (!n) continue;
    for (let i = 0; i < n; i += 2) {
      const x1 = p[i], z1 = p[i + 1], x2 = p[(i + 2) % n], z2 = p[(i + 3) % n], ex = x2 - x1, ez = z2 - z1, el = Math.hypot(ex, ez); if (el < 1e-3) continue;
      const den = dx * ez - dz * ex; if (Math.abs(den) < 1e-6) continue;
      const t = ((x1 - ax) * ez - (z1 - az) * ex) / den, u = ((x1 - ax) * dz - (z1 - az) * dx) / den, m = pad / el;
      if (t < -0.001 || t > 1 + pad / L || u < -m || u > 1 + m) continue;
      const y = ay + (by - ay) * clamp(t, 0, 1); if (y > (o.h ?? 1e9) + (o.base || 0) + (o.kind === 'parapet' ? -0.4 : 0.4) || y < (o.mh || 0) - 0.3) continue;
      const sin = Math.abs(den) / (L * el); // back off along the ray so the near plane stays outside a grazing wall
      const tt = t - pad / Math.max(0.25, sin) / L; if (tt < best) best = tt;
    }
  }
  return Math.max(0, best);
}

export class CameraRig {
  constructor(cam) { this.cam = cam; this.yaw = 0; this.pitch = 0.16; this.off = 0; this.offP = 0; this.dist = 4; this.y = 0; this.free = 1; this.view = 0; this.fov = 60; this.pos = { x: 0, y: 3, z: 0 }; this.aimK = 0; this.shake = 0; this.move = null; this.cine = null; this.sp = 0; this.first = true; this.focus = { x: 0, z: 0 }; this.zoomK = 1; this.t = 0; this.pivot = { x: 0, y: 0, z: 0 }; }
  cycle() { this.view = (this.view + 1) % CAR_VIEWS.length; this.cine = null; return CAR_VIEWS[this.view]; }
  snap(p) { this.first = true; if (p) { this.yaw = p.heading; this.off = 0; } this.move = null; this.cine = null; }
  kick(s) { if (!settings.reducedMotion) this.shake = Math.min(1, this.shake + s); }
  get busy() { return !!this.move; }
  /** Aerial move to another place: rise, travel, descend. Duration grows with distance, at most 3.6 s. */
  flyTo(target, done) {
    const d = Math.hypot(target.x - this.pos.x, target.z - this.pos.z), near = d < 45;
    this.move = { t: 0, T: near ? 0.28 : settings.reducedMotion ? 1.2 : clamp(1.9 + d / 3000, 2.1, 3.6), from: { ...this.pos }, fy: this.yaw, fp: this.pitchNow || 0.2, up: near ? 0 : clamp(70 + d * 0.09, 90, 420), near, target, done };
  }
  /** Free roam starts high above: hang there while the city is drawn below (hold), then come down behind the car. */
  dropFrom(p, up = 330, done) { this.first = true; this.yaw = p.heading; this.off = 0; this.cine = null; this.move = { drop: true, hold: true, t: 0, T: settings.reducedMotion ? 0.2 : 3.2, up, done, target: p }; }
  release() { if (this.move?.drop) this.move.hold = false; }
  update(dt, s) { // s: {p:{x,y,z,heading,speed,vehicleType}, inCar, aim, look:{x,y}, lookBack, zoom, colliders, ground, dead}
    const p = s.p, cam = this.cam; this.t += dt; dt = Math.min(dt, 0.1);
    if (this.move) return this.fly(dt, s);
    const inCar = s.inCar; if (inCar !== this.wasCar) { this.off = 0; this.offP = 0; if (!inCar && this.wasCar !== undefined) this.yaw = wrap(this.yawNow ?? this.yaw); this.wasCar = inCar; this.cine = null; }
    this.aimK = damp(this.aimK, s.aim ? 1 : 0, 14, dt);
    if (inCar && CAR_VIEWS[this.view] === 'cinematic' && !s.aim && !s.lookBack) return this.cinematic(dt, s);
    if (inCar && s.zoom) this.zoomK = clamp(this.zoomK + s.zoom * 0.12, 0.7, 1.9);
    let yaw, pitch, dist, h, side = 0, fov;
    const len = s.carLen || 4.6, sp = Math.max(0, p.speed || 0);
    if (inCar && CAR_VIEWS[this.view] === 'bonnet') {
      yaw = p.heading + (s.lookBack ? PI : 0); fov = 66 + clamp(sp / 50, 0, 1) * 14; const fx = Math.sin(yaw), fz = -Math.cos(yaw), y = p.y + 1.25;
      this.pos = { x: p.x + fx * 0.6, y, z: p.z + fz * 0.6 }; this.set(this.pos, { x: p.x + fx * 20, y: y - 0.7, z: p.z + fz * 20 }, fov, dt); this.yawNow = yaw; this.first = true; return;
    }
    if (inCar) {
      // free look that glides back behind the car
      this.off = wrap(this.off + s.look.x); this.offP = clamp(this.offP + s.look.y, -0.35, 0.8);
      const idle = performance.now() - (s.lastLook || 0) > 1300;
      if (idle && !s.aim) { const k = clamp(sp / 12, 0, 1) * 2.4; this.off = damp(this.off, 0, k, dt); this.offP = damp(this.offP, 0, k, dt); }
      const back = (p.speed || 0) < -2.5 ? PI : 0, want = p.heading + back * 0; // reversing keeps the view; the look-back key turns it
      this.yaw = this.first ? want : wrap(this.yaw + wrap(want - this.yaw) * (1 - Math.exp(-(2.6 + sp * 0.11) * dt)));
      yaw = this.yaw + this.off + (s.lookBack ? PI : 0) + (this.dodge ||= { y: 0, p: 0 }).y; pitch = 0.2 + this.offP - clamp(sp / 60, 0, 1) * 0.05 + this.dodge.p;
      const far = CAR_VIEWS[this.view] === 'far' ? 1.55 : 1; dist = (len * 1.12 + 1.5 + clamp(sp / 45, 0, 1) * 1.3) * far * this.zoomK; h = (s.carHeight || 1.45) * 0.95; fov = 60 + clamp((sp - 6) / 42, 0, 1) ** 0.8 * (settings.reducedMotion ? 6 : 20) - this.aimK * 12;
    } else {
      this.yaw = wrap(this.yaw + s.look.x * (1 - 0.45 * this.aimK)); this.pitch = clamp(this.pitch + s.look.y * (1 - 0.45 * this.aimK), -0.75, 1.2);
      if (this.first) this.pitch = 0.16;
      yaw = this.yaw + (s.lookBack ? PI : 0); pitch = this.pitch; const run = clamp((sp - 3) / 4, 0, 1);
      dist = lerp(3.5 + run * 0.7, 1.75, this.aimK); h = lerp(s.crouch ? 1.05 : 1.5, 1.55, this.aimK); side = lerp(0.42, 0.62, this.aimK); { const c = s.cover; this.cov = damp(this.cov || 0, c ? 1 : 0, 9, dt); this.lean = damp(this.lean ?? 1, c && c.side < 0 ? -1 : 1, 7, dt); side = (side + 0.25 * this.cov) * this.lean; if (c?.low) h = lerp(h, 1.2, this.cov * (1 - this.aimK)); } fov = lerp(58 + run * 5, 46, this.aimK);
    }
    const fx = Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = Math.sin(yaw);
    this.y = this.first || Math.abs(this.y - p.y) > 4 ? p.y : damp(this.y, p.y, inCar ? 9 : 14, dt);
    if (inCar) this.avoid(dt, s, { x: p.x, y: this.y + h, z: p.z }, yaw - this.dodge.y, pitch - this.dodge.p, dist);
    // shoulder pivot, itself kept out of walls
    let px = p.x + rx * side, pz = p.z + rz * side; const py = this.y + h;
    if (side) { const f = wallHit(s.colliders, p.x, py, p.z, px, py, pz, 0.3); px = p.x + rx * side * f; pz = p.z + rz * side * f; }
    const cp = Math.cos(pitch), spn = Math.sin(pitch), tx = px - fx * cp * dist, tz = pz - fz * cp * dist, ty = py + spn * dist;
    const free = Math.min(wallHit(s.colliders, px, py, pz, tx, ty, tz, inCar ? 0.22 : 0.35), 1);
    this.free = this.first || free < this.free ? free : damp(this.free, free, 5, dt); // in at once, out gently
    const k = this.free; let x = px + (tx - px) * k, y = py + (ty - py) * k, z = pz + (tz - pz) * k;
    if (k < 0.45) y += (0.45 - k) * 1.1; // very tight: rise a little and look over the head
    const g = s.groundAt ? s.groundAt(x, z, p.y) : 0; if (y < g + 0.35) y = g + 0.35;
    this.pos = { x, y, z }; this.pivot = { x: px, y: py, z: pz };
    const ahead = 12, ly = py - spn * ahead * (inCar ? 0.75 : 1) + (inCar ? 0.35 : 0);
    this.yawNow = wrap(yaw); this.pitchNow = pitch;
    this.set(this.pos, { x: px + fx * cp * ahead, y: ly, z: pz + fz * cp * ahead }, fov, dt); this.first = false;
  }
  // A wall right behind the car would push the camera onto the roof. Look for the smallest swing or lift that keeps the
  // car in view from behind, and ease into it; ease back when the straight view is free again.
  avoid(dt, s, o, yaw, pitch, dist) {
    const reach = (dy, dp) => { const c = Math.cos(pitch + dp) * dist; return wallHit(s.colliders, o.x, o.y, o.z, o.x - Math.sin(yaw + dy) * c, o.y + Math.sin(pitch + dp) * dist, o.z + Math.cos(yaw + dy) * c, 0.22); };
    const d = this.dodge, keep = this.wantDodge || [0, 0]; let best = [0, 0], bs = reach(0, 0);
    if (bs < 0.72) { bs = Math.min(bs, 0.8); for (const [a, b] of [[0.3, 0.06], [-0.3, 0.06], [0.6, 0.1], [-0.6, 0.1], [0.95, 0.14], [-0.95, 0.14], [1.35, 0.16], [-1.35, 0.16], [1.9, 0.2], [-1.9, 0.2], [2.6, 0.2], [-2.6, 0.2]]) { const v = Math.min(0.8, reach(a, b)) - Math.abs(a) * 0.12 + (Math.abs(a - keep[0]) < 0.4 ? 0.1 : 0); if (v > bs + 0.02) { bs = v; best = [a, b]; } } }
    this.wantDodge = best; if (this.first) { d.y = best[0]; d.p = best[1]; } const k = best[0] || best[1] ? 5 : 1.6; d.y = damp(d.y, best[0], k, dt); d.p = damp(d.p, best[1], k, dt);
  }
  set(pos, look, fov, dt) {
    this.fov = damp(this.fov, fov, 6, dt); this.shake = Math.max(0, this.shake - dt * 2.4); const a = this.shake * this.shake * 0.35, t = this.t * 38;
    const c = this.cam; c.position.set(pos.x + Math.sin(t) * a, pos.y + Math.sin(t * 1.31 + 1) * a, pos.z + Math.sin(t * 0.83 + 2) * a); c.lookAt(look.x, look.y, look.z);
    const f = Math.min(100, this.fov * (c.aspect < 0.8 ? 1.22 : 1)); if (Math.abs(c.fov - f) > 0.02) { c.fov = f; c.updateProjectionMatrix(); }
    this.focus.x = pos.x; this.focus.z = pos.z;
  }
  // Aim ray from the camera through the screen centre
  aimRay() { const c = this.cam, e = c.matrixWorld.elements; return { x: c.position.x, y: c.position.y, z: c.position.z, dx: -e[8], dy: -e[9], dz: -e[10] }; }
  fly(dt, s) {
    const m = this.move, now = performance.now(); dt = Math.min(0.6, (now - (m.last || now - dt * 1000)) / 1000); m.last = now; m.t = m.hold ? 0 : Math.min(1, m.t + dt / m.T); // real time, so a slow machine does not make the flight longer
    const t = m.t, q = s.p; // the target may be moving
    const yaw1 = q.heading, bx = q.x - Math.sin(yaw1) * 4.5, bz = q.z + Math.cos(yaw1) * 4.5, by = q.y + 2.3;
    if (m.drop) { // straight down first, the swing behind the car comes last, so the view never cuts through a house
      const k = smooth(t), up = m.up * (1 - k) ** 1.6, back = 4.5 + up * 0.32; this.pos = { x: q.x - Math.sin(yaw1) * back, y: by + up, z: q.z + Math.cos(yaw1) * back };
      if (m.hold || t === 0) this.fov = 52; this.set(this.pos, { x: q.x + Math.sin(yaw1) * 3 * k, y: q.y + 1.3 * k, z: q.z - Math.cos(yaw1) * 3 * k }, 58, dt); this.yawNow = yaw1;
    } else if (m.near) { const k = smooth(t); const x = lerp(m.from.x, bx, k), y = lerp(m.from.y, by, k), z = lerp(m.from.z, bz, k); this.pos = { x, y, z }; this.set(this.pos, { x: q.x, y: q.y + 1.5, z: q.z }, 58, dt); }
    else {
      const k = smooth(clamp((t - 0.12) / 0.72, 0, 1)), up = Math.sin(PI * t) ** 0.55 * m.up, x = lerp(m.from.x, bx, k), z = lerp(m.from.z, bz, k), y = lerp(m.from.y, by, k) + up, dn = clamp(up / m.up, 0, 1);
      this.pos = { x, y, z }; const yaw = m.fy + wrap(yaw1 - m.fy) * k, gx = lerp(m.from.x + Math.sin(m.fy) * 9, q.x + Math.sin(yaw1) * 3, k), gz = lerp(m.from.z - Math.cos(m.fy) * 9, q.z - Math.cos(yaw1) * 3, k), gy = lerp(m.from.y - 1, q.y + 1.3, k) - dn * 30;
      this.set(this.pos, { x: gx + Math.sin(yaw) * dn * 6, y: gy, z: gz - Math.cos(yaw) * dn * 6 }, 58, dt);
    }
    if (m.t >= 1) { this.move = null; this.yaw = yaw1; this.off = 0; this.pitch = 0.16; this.first = true; m.done?.(); }
  }
  /** Fixed roadside shots that pan with the car and cut when it has gone by. */
  cinematic(dt, s) {
    const p = s.p, c = this.cine; let need = !c || c.t > c.T || Math.hypot(p.x - c.x, p.z - c.z) > 60;
    if (need) {
      const n = (c?.n || 0) + 1, fx = Math.sin(p.heading), fz = -Math.cos(p.heading), kind = n % 3, sd = n % 2 ? 1 : -1, a = clamp((p.speed || 0) * 2.2, 10, 48); let q = null;
      for (const [f, r, h] of [[a, 5.5 * sd, 1.1], [a, -5.5 * sd, 2.4], [a * 0.5, 8 * sd, 5], [-9, 3 * sd, 3]]) { const x = p.x + fx * f - fz * r, z = p.z + fz * f + fx * r, y = (s.groundAt?.(x, z, p.y) ?? 0) + h; if (wallHit(s.colliders, p.x, p.y + 1.4, p.z, x, y, z) > 0.99) { q = { x, y, z }; break; } }
      this.cine = { ...(q || { x: p.x - fx * 7, y: p.y + 3, z: p.z - fz * 7 }), n, t: 0, T: kind === 1 ? 3.4 : 4.6, ride: !q };
    }
    const k = this.cine; k.t += dt; if (k.ride) { k.x = p.x - Math.sin(p.heading) * 7; k.z = p.z + Math.cos(p.heading) * 7; k.y = p.y + 3; }
    const d = Math.hypot(p.x - k.x, p.z - k.z); if (k.t > 1 && wallHit(s.colliders, p.x, p.y + 1.4, p.z, k.x, k.y, k.z) < 0.97) k.t = 99;
    this.pos = { x: k.x, y: k.y, z: k.z }; if (need) this.fov = clamp(700 / (d + 8), 24, 62); this.yawNow = p.heading; this.first = true; this.y = p.y;
    this.set(this.pos, { x: p.x, y: p.y + 0.8, z: p.z }, clamp(760 / (d + 8), 22, 64), dt);
  }
}
