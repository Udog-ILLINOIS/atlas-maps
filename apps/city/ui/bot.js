// Plays the game through the same input object a person uses. Used by the debug hook and the tests.
const wrap = a => { a %= Math.PI * 2; return a > Math.PI ? a - Math.PI * 2 : a < -Math.PI ? a + Math.PI * 2 : a; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export class Bot {
  constructor(sim) { this.sim = sim; this.on = false; this.path = null; this.dest = null; this.stuck = 0; this.rev = 0; this.t = 0; this.log = []; }
  start() { this.on = true; this.path = null; this.stuck = 0; }
  stop() { this.on = false; }
  roam() { const s = this.sim.state.player, a = Math.random() * 6.28, d = 500 + Math.random() * 900; return { x: s.x + Math.sin(a) * d, z: s.z - Math.cos(a) * d, roam: true }; }
  plan(d) { this.dest = d; this.i = 0; this.path = this.sim.routeTo?.(d.x, d.z) || null; if (this.path && this.path.length < 4) this.path = null; }
  /** Returns input overrides for one step. goal = {x,z,r}|null */
  step(dt, goal) {
    const st = this.sim.state, p = st.player, i = { moveX: 0, moveY: 0, throttle: 0, brake: 0, steer: 0, aimYaw: p.heading, aimPitch: 0 }; this.t += dt; this.cool = Math.max(0, (this.cool || 0) - dt);
    if (st.prompt && this.cool === 0 && this.useful(st, goal)) { i[st.prompt.key] = true; this.hold = st.prompt.key; this.cool = 1.2; }
    if (st.prompt?.hold != null) i[st.prompt.key] = true;
    return p.mode === 'car' ? this.drive(dt, goal, i, st, p) : this.walk(dt, goal, i, st, p);
  }
  useful(st, goal) { const p = st.player; if (p.mode === 'car') return !!goal && !goal.roam && Math.hypot(goal.x - p.x, goal.z - p.z) < (goal.r || 6) + 6 && this.wantFoot; if (st.prompt.key !== 'enter' || !goal || Math.hypot(goal.x - p.x, goal.z - p.z) > 60) return true; return st.vehicles.some(v => Math.hypot(v.x - goal.x, v.z - goal.z) < 4); }
  walk(dt, goal, i, st, p) {
    let g = goal; const far = !g || Math.hypot(g.x - p.x, g.z - p.z) > 60;
    if (far) { let b = 1e9; for (const v of st.vehicles) { if (v.wreck || v.type === 'boat' || v.speed > 2 || v.siren) continue; const d = Math.hypot(v.x - p.x, v.z - p.z); if (d < b) { b = d; g = v; } } if (b < 4 && this.cool === 0) { i.enter = true; this.cool = 1.5; } }
    if (!g) return i; const dx = g.x - p.x, dz = g.z - p.z, d = Math.hypot(dx, dz); i.aimYaw = Math.atan2(dx, -dz); if (d > 1.2) { i.moveY = 1; i.sprint = d > 8; }
    this.stuck = p.speed < 0.4 && d > 1.5 ? this.stuck + dt : Math.max(0, this.stuck - dt * 2); if (this.stuck > 1) { this.side = this.side || (Math.random() < 0.5 ? -1 : 1); i.moveX = this.side; i.moveY = 0.3; if (this.stuck > 1.1 && this.stuck < 1.15) i.jump = true; if (this.stuck > 2.6) { this.stuck = 0; this.side = 0; } }
    return i;
  }
  drive(dt, goal, i, st, p) {
    if (goal && (!this.dest || this.dest.roam || Math.hypot(goal.x - this.dest.x, goal.z - this.dest.z) > 25)) this.plan(goal);
    else if (!this.path) this.plan(goal || this.roam());
    if (!this.path) { if (goal) { this.retry = (this.retry || 0) + dt; if (this.retry > 2) { this.retry = 0; this.plan(goal); } } return i; }
    const P = this.path, n = P.length / 2; let b = 1e12, bi = this.i;
    for (let k = Math.max(0, this.i - 3); k < Math.min(n, this.i + 30); k++) { const d = (P[k * 2] - p.x) ** 2 + (P[k * 2 + 1] - p.z) ** 2; if (d < b) { b = d; bi = k; } } this.i = bi;
    if (b > 45 * 45) { this.plan(this.dest); return i; }
    const sp = p.speed, look = 6 + sp * 0.65; let k = bi, acc = 0; while (k < n - 1 && acc < look) { acc += Math.hypot(P[k * 2 + 2] - P[k * 2], P[k * 2 + 3] - P[k * 2 + 1]); k++; }
    let ox = 0, oz = 0; if (this.dodge > 0) { this.dodge -= dt; const h = Math.atan2(P[k * 2] - p.x, -(P[k * 2 + 1] - p.z)); ox = Math.cos(h) * 3.4 * this.dside; oz = Math.sin(h) * 3.4 * this.dside; }
    const dx = P[k * 2] + ox - p.x, dz = P[k * 2 + 1] + oz - p.z, err = wrap(Math.atan2(dx, -dz) - p.heading); i.steer = clamp(err * 2.1, -1, 1);
    // speed from curvature ahead, distance to the end and whatever stands in the way
    let v = 17, a0 = null, run = 0; for (let q = bi; q < Math.min(n - 1, bi + 24) && run < 60; q++) { const ex = P[q * 2 + 2] - P[q * 2], ez = P[q * 2 + 3] - P[q * 2 + 1], L = Math.hypot(ex, ez); if (L < 0.5) continue; const a = Math.atan2(ex, -ez); if (a0 != null) { const turn = Math.abs(wrap(a - a0)); if (turn > 0.12) v = Math.min(v, Math.sqrt((5.5 / Math.min(1.4, turn)) ** 2 + 2 * 4 * Math.max(0, run - 4))); } a0 = a; run += L; }
    const end = Math.hypot(P[n * 2 - 2] - p.x, P[n * 2 - 1] - p.z); if (goal) v = Math.min(v, 2.5 + end * 0.45); if (Math.abs(err) > 0.7) v = Math.min(v, 5);
    const fx = Math.sin(p.heading), fz = -Math.cos(p.heading); let gap = 1e9;
    for (const o of st.vehicles) { if (o.id === p.vehicle) continue; const ox = o.x - p.x, oz = o.z - p.z, f = ox * fx + oz * fz, s = Math.abs(ox * fz * -1 + oz * fx); if (f > 1 && f < 45 && s < 2.2) gap = Math.min(gap, f - 5.5); }
    for (const o of st.peds) { const ox = o.x - p.x, oz = o.z - p.z, f = ox * fx + oz * fz, s = Math.abs(-ox * fz + oz * fx); if (f > 1 && f < 25 && s < 1.6) gap = Math.min(gap, f - 4); }
    if (gap < 7 && sp < 2) { this.wait = (this.wait || 0) + dt; if (this.wait > 3.5) { this.wait = 0; this.rev = 1.1; this.dodge = 5; this.dside = -(this.dside || 1); } } else this.wait = Math.max(0, (this.wait || 0) - dt);
    if (this.dodge > 0) gap += 6;
    if (gap < 40) v = Math.min(v, Math.max(0, gap) * 0.55);
    this.stuck = sp < 0.6 && !(gap < 6 && this.stuck < 4) ? this.stuck + dt : gap < 6 && sp < 0.6 ? this.stuck + dt * 0.4 : 0; if (this.stuck > 2.5 && end > 9) { this.rev = 1.6; this.stuck = 0; }
    if (this.rev > 0) { this.rev -= dt; i.brake = 1; i.steer = -Math.sign(i.steer || 1); return i; }
    if (sp < v - 0.4) i.throttle = clamp((v - sp) * 0.4, 0.25, 1); else if (sp > v + 0.8) i.brake = clamp((sp - v) * 0.3, 0.1, 1);
    if (goal && !goal.roam && Math.hypot(goal.x - p.x, goal.z - p.z) < Math.max(9, goal.r || 0) && sp < 1) { this.park = (this.park || 0) + dt; if (this.park > 2 && this.cool === 0) { i.enter = true; this.cool = 2; this.park = 0; } } else this.park = 0;
    if (end < 7) { i.throttle = 0; i.brake = sp > 0.4 ? 1 : 0; if (!goal || goal.roam || this.dest.roam) this.path = this.dest = null; }
    i.aimYaw = p.heading; return i;
  }
}
