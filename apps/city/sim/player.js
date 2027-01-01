// The controllable protagonists: on-foot movement, entering cars, driving input, weapons, being hurt, respawning, switching.
import { clamp, wrap, dist, headingOf, turnTo, lerp, hash32 } from './util.js';
import { WEAPONS, slotOf, fire, assist, mayCarry } from './weapons.js';
import { LOOSE, PARKED } from './vehicles.js';
import { vault, vaulting, dodge, cover, covering } from './moves.js';
const _c = { x: 0, z: 0, nx: 0, nz: 0, pen: 0 }, _a = { yaw: 0, pitch: 0 };
export const SWIM_Y = -2.5; // feet, water level -1.3
export const OUTFITS = {
  linen: { name: 'Linen shirt, white', top: 0xf1ead9, bottom: 0x3b4a5c, price: 0 }, workwear: { name: 'Boatyard overalls', top: 0x2f5d73, bottom: 0x2f5d73, price: 0 }, guayabera: { name: 'Sky guayabera', top: 0x9cc9dc, bottom: 0x2b2b2e, price: 140 }, tracksuit: { name: 'Hialeah tracksuit', top: 0xc7433a, bottom: 0xc7433a, price: 180 }, suit: { name: 'Coral suit', top: 0xef8d74, bottom: 0xef8d74, price: 900 }, courier: { name: 'Courier vest', top: 0xf0b429, bottom: 0x39434d, price: 90 }, night: { name: 'All black', top: 0x17181b, bottom: 0x17181b, price: 220 }, jersey: { name: 'Nobody FC jersey', top: 0x1f8a83, bottom: 0xe8e4da, price: 110 },
};
const mk = (id, name, outfit, extra) => ({ id, name, x: 0, y: 0, z: 0, heading: 0, speed: 0, mode: 'foot', vehicle: null, seat: 0, health: 100, maxHealth: 100, armor: 0, stamina: 1, money: 600, anim: 'idle', look: 0, aimYaw: 0, aimPitch: 0, crouch: false, aiming: false, cover: null, weapon: 'fists', ammo: 0, slot: 0, weapons: [slotOf('fists', 0), ...extra], reloading: 0, outfit: { id: outfit, name: OUTFITS[outfit].name, top: OUTFITS[outfit].top, bottom: OUTFITS[outfit].bottom }, mask: false, hidden: true, notoriety: 0, ai: 'idle', vx: 0, vz: 0, vy: 0, _air: false, _cool: 0, _rel: 0, _enter: null, _polys: null, _cx: 1e9, _cz: 1e9, _hurtT: -99, _away: true, _punch: 0, _held: false, _tired: false, _park: null, _fee: 0 });

export class Player {
  constructor(sim) {
    this.sim = sim; const s = sim.state; s.protagonists = [mk('marisol', 'Marisol', 'linen', [slotOf('pistol', 45)]), mk('dex', 'Dex', 'workwear', [slotOf('bat', 0), slotOf('pistol', 30)])]; s.protagonists[1].look = 1; s.player = s.protagonists[0]; s.player._away = false; this.dead = 0; this.sw = null; this.hit = 0; this.hitT = -9; this.stun = 0; this.owners = []; this.alarms = [];
  }
  get p() { return this.sim.state.player; }
  other() { const P = this.sim.state.protagonists; return P[0] === this.p ? P[1] : P[0]; }

  step(inp, dt) {
    const sim = this.sim, p = this.p, S = sim.state; S.flash = Math.max(0, S.flash - dt * 1.8);
    if (this.sw) return this.switching(dt); S.fade = Math.max(0, S.fade - dt * 1.4);
    if (p.mode === 'dead' || p.mode === 'busted') return this.down(inp, dt);
    if (inp.aimYaw !== undefined) { p.aimYaw = inp.aimYaw; p.aimPitch = inp.aimPitch ?? 0; }
    if (sim.t - p._hurtT > 6 && p.health < p.maxHealth * 0.5) p.health = Math.min(p.maxHealth * 0.5, p.health + dt * 4);
    if (inp.switchChar && this.switchTo(S.protagonists.indexOf(this.other()))) return;
    if (inp.mask) this.setMask(!p.mask);
    if (this.hit) this.crashed(p); if (this.stun > 0) { this.stun -= dt; inp = { aimYaw: inp.aimYaw, brake: p.vehicle !== null ? 0.3 : 0 }; } if (sim.live) this.theft(dt);
    this.weapons(p, inp, dt); if (p._enter) this.entering(p, dt, inp); else if (p.vehicle !== null) this.drive(p, inp, dt); else this.foot(p, inp, dt);
    p.ammo = p.weapons[p.slot].ammo; this.partner(this.other(), dt);
  }
  /** The car under the player changed speed by dv (m/s) at once. */
  jolt(dv) { if (dv > this.hit) this.hit = dv; }
  crashed(p) {
    const sim = this.sim, v = sim.playerVehicle, dv = this.hit; this.hit = 0; if (!v || !sim.live || dv < 8 || sim.t - this.hitT < 0.6) return; this.hitT = sim.t; const two = v._t.two, vx = p.vx, vz = p.vz, sp = Math.hypot(vx, vz), out = !sim.god && sp > 8 && (two || dv > 18);
    if (out) { this.exit(p, true); p.vx = vx * 0.55; p.vz = vz * 0.55; p.vy = 3.2; p._air = true; p.y = v.y + 0.6; this.stun = 1.8; sim.emit('ejected', { x: p.x, y: p.y, z: p.z, vehicle: v.id }); } else this.stun = Math.min(0.9, 0.25 + (dv - 8) * 0.05);
    if (p.mode === 'dead') return; sim.emit('playerHurt', { why: 'crash', dv }); this.hurt((dv - 8) * 2.6 + (out ? 8 : 0), null);
  }
  /** Locked, alarmed, watched: decided by the car itself, so the same car always behaves the same way. */
  locked(v) { return this.sim.live && v._mode === PARKED && !v._stolen && !v._free && !v._t.two && !v._t.boat && !v._broken && hash32(v.id * 31 + 7) % 10 < 7; }
  smash(v) {
    const sim = this.sim, h = hash32(v.id * 17 + 3); v._broken = true; sim.emit('smash', { x: v.x, y: v.y + 1.1, z: v.z, vehicle: v.id }); const loud = h % 10 < 3; if (loud) { v.alarm = 14; this.alarms.push(v); sim.emit('carAlarm', { x: v.x, y: v.y, z: v.z, vehicle: v.id }); }
    if ((h >>> 8) % 10 < (loud ? 5 : 1)) this.owners.push({ v, t: loud ? 0.8 : 1.6, x: v.x, z: v.z });
  }
  theft(dt) {
    const sim = this.sim, A = this.alarms; for (let i = A.length - 1; i >= 0; i--) { const v = A[i], a = v.alarm; v.alarm -= dt; if (v._gone || v.wreck || v.alarm <= 0) { v.alarm = 0; A.splice(i, 1); } else if (Math.floor(a / 0.8) !== Math.floor(v.alarm / 0.8)) sim.emit('horn', { x: v.x, y: v.y, z: v.z, vehicle: v.id, alarm: true }); }
    for (let i = this.owners.length - 1; i >= 0; i--) { const o = this.owners[i]; if ((o.t -= dt) > 0) continue; this.owners.splice(i, 1); let at = null; for (let k = 0; k < 24 && !at; k++) { const a = sim.rng.next() * 6.283, r = 9 + k * 0.5, x = o.x + Math.sin(a) * r, z = o.z - Math.cos(a) * r; if (!sim.env.inside(x, z) && !sim.env.isWater(x, z, o.v.y) && sim.env.los(x, z, o.x, o.z) && !(k < 14 && sim.visible(x, z, dist(x, z, this.p.x, this.p.z), 60))) at = { x, z }; } if (!at) continue;
      const q = sim.peds.create(at.x, at.z, sim.env.height(at.x, at.z, o.v.y)); q._aware = true; q._st = 'fight'; q._tm = 9; q._brave = 0.9; q.mood = 'angry'; q.anim = 'run'; q._owner = true; this.remember(q, o.v, 'theft'); sim.peds.say(q, 'owner', 3); sim.emit('owner', { ped: q.id, x: q.x, y: q.y, z: q.z, vehicle: o.v.id }); }
  }
  /** What the owner of a taken car will tell the police. */
  remember(q, v, type) { const P = this.sim.police, flags = P.observe(6, {}); flags.vehicle = v.id; flags.vcol = v.color; flags.vmodel = v.type; q._report = { flags, type, pts: type === 'carjack' ? 16 : 10, x: v.x, z: v.z }; }
  setMask(on) { this.p.mask = on; this.sim.emit('mask', { on }); this.sim.police.look(); }

  // ---- on foot ----------------------------------------------------------------------------------
  foot(p, inp, dt) {
    const sim = this.sim, E = sim.env, swim = p.mode === 'swim'; let mx = inp.moveX || 0, my = inp.moveY || 0, m = Math.hypot(mx, my); if (m > 1) { mx /= m; my /= m; m = 1; } if (inp.crouch && !swim) p.crouch = !p.crouch;
    const yaw = p.aimYaw, sh = Math.sin(yaw), ch = Math.cos(yaw), dx = sh * my + ch * mx, dz = -ch * my + sh * mx, go = m > 0.05; p.aiming = !!inp.aim && !swim; const sprint = inp.sprint && !p.aiming && m > 0.3 && !p._tired; if (sprint) p.crouch = false;
    p.stamina = clamp(p.stamina + dt * (sprint ? -0.07 : 0.14), 0, 1); if (p.stamina <= 0.02) p._tired = true; else if (p.stamina > 0.3) p._tired = false;
    if (p._vault) return vaulting(p, dt); if (p._punch > 0) p._punch -= dt; const gd = m || 1;
    if (inp.dodge && !p._air && !swim) { if (go) dodge(sim, p, dx / gd, dz / gd); else dodge(sim, p, -sh, ch); }
    if (p._dodge > 0) { p._dodge -= dt; const s = 3.2 + p._dodge * 9; p.vx = p._dx * s; p.vz = p._dz * s; p.x += p.vx * dt; p.z += p.vz * dt; this.collide(p); p.speed = s; p.y += clamp(E.floor(p.x, p.z, p.y) - p.y, -6 * dt, 9 * dt); p.anim = 'dodge'; return; }
    if (inp.cover && !p._air && !swim) cover(sim, p); if (p.cover) { if (inp.jump && vault(sim, p, -p._cov.nx, -p._cov.nz)) return; if (inp.enter) this.tryEnter(p); if (p._enter) { p.cover = p._cov = null; return; } if (covering(sim, p, dx / gd, dz / gd, m, inp, dt)) return; }
    if (inp.jump && !p._air && !swim && vault(sim, p, go ? dx / gd : Math.sin(p.heading), go ? dz / gd : -Math.cos(p.heading))) return;
    const max = swim ? (sprint ? 2.8 : 1.7) : p.crouch ? 1.5 : p.aiming ? 1.8 : sprint ? 6.6 : m < 0.55 ? 1.7 : 3.9, tv = go ? max * (m < 0.55 && !swim ? 1 : Math.max(0.5, m)) : 0;
    let ex = (go ? (dx / m) * tv : 0) - p.vx, ez = (go ? (dz / m) * tv : 0) - p.vz; const acc = (p._air ? 6 : swim ? 5 : 34) * dt, el = Math.hypot(ex, ez); if (el > acc) { ex *= acc / el; ez *= acc / el; } p.vx += ex; p.vz += ez;
    if (p.aiming) p.heading = turnTo(p.heading, yaw, 16 * dt); else if (go) p.heading = turnTo(p.heading, headingOf(dx, dz), (swim ? 5 : 13) * dt);
    if (inp.jump && !p._air && !swim && !p.crouch) { p.vy = 4.7; p._air = true; sim.emit('jump', { x: p.x, z: p.z }); }
    p.x += p.vx * dt; p.z += p.vz * dt; this.collide(p); const sp = Math.hypot(p.vx, p.vz), wet = E.isWater(p.x, p.z, p.y); p.speed = sp; let gy = E.floor(p.x, p.z, p.y);
    if (wet && gy < -1.2) gy = SWIM_Y; // over open water the "ground" is the swimming depth
    if (p._air) {
      p.vy -= 12.5 * dt; p.y += p.vy * dt;
      if (p.y <= gy) { const v = -p.vy; p.y = gy; p._air = false; p.vy = 0; if (gy === SWIM_Y) { p.mode = 'swim'; sim.emit('splash', { x: p.x, y: -1.3, z: p.z }); } else { sim.emit('land', { x: p.x, z: p.z, v }); if (v > 9.5) this.hurt((v - 9.5) * 13, null); } }
    } else if (swim) { if (gy !== SWIM_Y) { p.mode = 'foot'; p.y = gy; } else p.y = SWIM_Y + Math.sin(sim.t * 2) * 0.05; }
    else if (gy < p.y - 0.7) p._air = true; else p.y += clamp(gy - p.y, -6 * dt, 9 * dt);
    p.anim = p.mode === 'swim' ? 'swim' : p._air ? 'jump' : p._punch > 0 ? 'punch' : p.aiming ? 'aim' : inp.phone && sp < 2 ? 'phone' : p.crouch ? 'crouch' : sp > 3 ? 'run' : sp > 0.3 ? 'walk' : 'idle';
    if (inp.enter) this.tryEnter(p); if (inp.greet || inp.antagonize) this.talk(p, inp.greet ? 'greet' : 'mad');
  }
  collide(p) {
    const sim = this.sim, E = sim.env, L = E.polysNear(p, 1.2);
    for (let k = 0; k < 3 && L.length; k++) { if (!E.pushCircle(L, p.x, p.z, 0.36, p.y, p.y + 1.75, _c)) break; p.x += _c.nx * _c.pen; p.z += _c.nz * _c.pen; const vn = p.vx * _c.nx + p.vz * _c.nz; if (vn < 0) { p.vx -= vn * _c.nx; p.vz -= vn * _c.nz; } }
    for (const s of sim.state.stores) { // a shop counter is solid; you come out at its front or its ends, never into the wall behind it
      const dx = p.x - s.x, dz = p.z - s.z; if (!s._fix || dx * dx + dz * dz > 6 || p.y > s.y + 0.9 || p.y < s.y - 1.5) continue; const sh = Math.sin(s.heading), ch = Math.cos(s.heading), f = dx * sh - dz * ch, r = dx * ch + dz * sh, a = 0.78 - f, b = 1.73 - Math.abs(r); if (a <= 0 || b <= 0 || f < -1.2) continue;
      const q = r > 0 ? 1 : -1, nx = a < b ? sh : ch * q, nz = a < b ? -ch : sh * q, k = Math.min(a, b), vn = p.vx * nx + p.vz * nz; p.x += nx * k; p.z += nz * k; if (vn < 0) { p.vx -= vn * nx; p.vz -= vn * nz; }
    }
    const H = sim.vehicles.hash, c = H.query(p.x, p.z, 7);
    for (let i = 0; i < c; i++) {
      const v = H.out[i]; if (p.y > v.y + v._t.height - 0.1 || p.y < v.y - 1.5) continue; const sh = Math.sin(v.heading), ch = Math.cos(v.heading), dx = p.x - v.x, dz = p.z - v.z, f = dx * sh - dz * ch, r = dx * ch + dz * sh, a = v._t.length / 2 + 0.36, b = v._t.width / 2 + 0.36; if (Math.abs(f) >= a || Math.abs(r) >= b) continue;
      const pf = a - Math.abs(f), pr = b - Math.abs(r); let nx, nz, pen; if (pf < pr) { const s = f > 0 ? 1 : -1; nx = sh * s; nz = -ch * s; pen = pf; } else { const s = r > 0 ? 1 : -1; nx = ch * s; nz = sh * s; pen = pr; }
      p.x += nx * pen; p.z += nz * pen; const vn = v.vx * nx + v.vz * nz;
      if (vn > 3.2 && sim.t - (p._carT ?? -9) > 0.8) { p._carT = sim.t; this.hurt((vn - 3) * 7, null); p.vx = v.vx * 0.7; p.vz = v.vz * 0.7; p.vy = Math.min(4, vn * 0.3); p._air = true; sim.emit('pedHit', { x: p.x, y: p.y + 1, z: p.z, force: Math.min(1, vn / 20), player: false, victim: 'player' }); } else { const pn = p.vx * nx + p.vz * nz; if (pn < 0) { p.vx -= pn * nx; p.vz -= pn * nz; } }
    }
    const Q = sim.peds.hash, n = Q.query(p.x, p.z, 0.75);
    for (let i = 0; i < n; i++) {
      const o = Q.out[i]; if (o._st === 'dead' || o._inCar || Math.abs(o.y - p.y) > 1.5) continue; const dx = o.x - p.x, dz = o.z - p.z, d = Math.hypot(dx, dz) || 0.01, q = 0.62 - d; if (q <= 0) continue; if (!o._keep) { o.x += (dx / d) * q * 0.7; o.z += (dz / d) * q * 0.7; } p.x -= (dx / d) * q * 0.4; p.z -= (dz / d) * q * 0.4;
      if (p.speed > 3.4 && o.kind === 'civ' && !o._keep && sim.t - o._seen > 3) { o._seen = sim.t; sim.peds.say(o, 'bump'); if (o._brave > 0.9 && o._st === 'walk') { o._st = 'fight'; o._tm = 8; } }
    }
  }
  talk(p, how) {
    const sim = this.sim, H = sim.peds.hash, c = H.query(p.x, p.z, 4); let b = null, bd = 9; for (let i = 0; i < c; i++) { const o = H.out[i], d = dist(o.x, o.z, p.x, p.z); if (o._st !== 'dead' && d < bd) { bd = d; b = o; } } if (!b) return;
    sim.emit('say', { who: p.name, text: sim.rng.pick(how === 'greet' ? ['Morning.', 'Nice hat.', 'Easy now, friend.', 'You good?'] : ['You lost?', 'Try me.', 'Keep walking.']), dur: 1.8 }); if (b.kind !== 'civ' || b._keep) return;
    if (how === 'greet') { if (b._st === 'fight' && !b._foe) sim.peds.toWalk(b); else if (b._wit && sim.rng.chance(0.25)) sim.police.stopWitness(b); sim.peds.say(b, 'greet'); } else if (b._brave > 0.6) { b._st = 'fight'; b._tm = 12; sim.peds.say(b, 'mad'); } else sim.peds.alarm(b, p.x, p.z, 'rude');
  }

  // ---- vehicles ---------------------------------------------------------------------------------
  nearestCar(p, r = 3.4, only = null) {
    const H = this.sim.vehicles.hash, c = H.query(p.x, p.z, r + 7); let b = null, bd = 1e9;
    for (let i = 0; i < c; i++) { const v = H.out[i]; if (only && v !== only || v.wreck || v.driver === 'player' || v._sunk || Math.abs(v.y - p.y) > (v._t.boat ? 4 : 2.5) || Math.abs(v.speed) > 7) continue; const sh = Math.sin(v.heading), ch = Math.cos(v.heading), dx = p.x - v.x, dz = p.z - v.z, d = Math.hypot(Math.max(0, Math.abs(dx * sh - dz * ch) - v._t.length / 2), Math.max(0, Math.abs(dx * ch + dz * sh) - v._t.width / 2)) - (v._target ? 1.5 : 0); if (d < r && d < bd) { bd = d; b = v; } } return b;
  }
  tryEnter(p) {
    const own = this.sim.solo ? this.sim.lastCar : null; if (this.sim.solo && !own) return false; const v = this.nearestCar(p, 3.4, own); if (!v) return false; /* alone in the city: your own car, also when a parked one is nearer */ const j = v.driver === 'npc' || v.driver === 'cop'; if (v._npc) { this.sim.traffic.knock(v); v._npc.stun = 3; } if (!j) v._stay = true;
    const lock = !j && this.locked(v), T = j ? 1.0 : lock ? 1.5 + (hash32(v.id * 13) % 1000) / 1000 : 0.55; p._enter = { v, t: T, T, j, lock, x: p.x, z: p.z, out: false }; p.anim = 'enter'; p.crouch = p.aiming = false; return true;
  }
  entering(p, dt, inp) {
    const sim = this.sim, e = p._enter, v = e.v; if (e.lock && v._broken === undefined && Math.hypot(inp.moveX || 0, inp.moveY || 0) > 0.5 && e.T - e.t > 0.3) { p._enter = null; return; } if (e.lock && !v._broken && e.t < 0.6) this.smash(v); if (v._gone || v.wreck || Math.abs(v.speed) > 9) { p._enter = null; return; } e.t -= dt; const L = v._t.width / 2 + 0.45, x = v.x - Math.cos(v.heading) * L, z = v.z - Math.sin(v.heading) * L, k = clamp((e.T - e.t) / Math.min(e.T, 1), 0, 1); p.x = lerp(e.x, x, k); p.z = lerp(e.z, z, k); p.y = v.y; p.mode = 'foot'; p.heading = turnTo(p.heading, wrap(v.heading + 1.57), 8 * dt); p.vx = p.vz = 0; p.speed = 0; p.anim = 'enter';
    if (e.j && k > 0.5 && !e.out) { e.out = true; if (v._cop) sim.police.jacked(v); else { if (v._npc) sim.traffic.detach(v); const q = sim.peds.driverOut(v, 'thrown'); if (sim.live && q._brave > 0.12) this.remember(q, v, 'carjack'); } v.driver = null; sim.emit('carjack', { x: v.x, y: v.y, z: v.z, vehicle: v.id }); sim.police.crime('carjack', v.x, v.z, 1); }
    if (e.t <= 0) { p._enter = null; this.board(p, v); if (!e.j && !v._stolen && !v._free) sim.police.crime('theft', v.x, v.z, v.alarm > 0 ? 0.6 : e.lock ? 0.13 : 0); v._stolen = true; }
  }
  board(p, v) {
    const sim = this.sim; if (v._npc) sim.traffic.detach(v); v._mode = LOOSE; v._sleep = 0; v._stay = false; v._abandon = undefined; v.driver = 'player'; v.occupants = 1; v.lights = true; v._thr = v._brk = v._str = 0; v._surfT = 0; v._cx = 1e9; v._gy = v.y; p.vehicle = v.id; p.seat = 0; p.mode = 'car'; p.cover = p._cov = p._vault = null; p._dodge = 0; p.anim = 'drive'; if (p === this.p) sim.playerVehicle = sim.lastCar = v; sim.emit('enterCar', { vehicle: v.id, name: v._t.name, vtype: v.type }); sim.stat('cars'); sim.police.look();
  }
  exit(p, thrown = false) {
    const sim = this.sim, v = sim.playerVehicle; if (!v) return; const sp = Math.abs(v.speed), sh = Math.sin(v.heading), ch = Math.cos(v.heading), L = v._t.width / 2 + 0.55; let x = v.x - ch * L, z = v.z - sh * L; if (sim.env.inside(x, z)) { x = v.x + ch * L; z = v.z + sh * L; if (sim.env.inside(x, z)) { x = v.x - sh * (v._t.length / 2 + 0.6); z = v.z + ch * (v._t.length / 2 + 0.6); } }
    p.x = x; p.z = z; p.y = v.y; p.vx = v.vx * 0.6; p.vz = v.vz * 0.6; p.vehicle = null; p.mode = 'foot'; p._air = !!v._t.boat; p.vy = 0; p._cx = 1e9; if (v.driver === 'player') v.driver = null; v.occupants = 0; v._thr = v._str = 0; v._hb = false; v._brk = sp < 4 ? 1 : sim.solo ? .4 : 0; /* alone, the one car there is does not roll out of sight */ v._stay = true; v._left = sim.t; sim.playerVehicle = null; sim.emit('exitCar', { vehicle: v.id }); if (sp > 8 && !thrown) { p._air = true; p.vy = 1.5; this.hurt((sp - 8) * 4, null); } sim.police.look();
  }
  drive(p, inp, dt) {
    const sim = this.sim, v = sim.playerVehicle, st = sim.state.stats; if (!v || v._gone) { p.vehicle = null; p.mode = 'foot'; return; }
    v._thr = clamp(inp.throttle ?? Math.max(0, inp.moveY || 0), 0, 1); v._brk = clamp(inp.brake ?? Math.max(0, -(inp.moveY || 0)), 0, 1); v._str = clamp(inp.steer ?? (inp.moveX || 0), -1, 1); v._hb = !!inp.handbrake; v._stay = false; if (inp.horn && v.horn <= 0) sim.emit('horn', { x: v.x, y: v.y, z: v.z, vehicle: v.id, player: true }); v.horn = inp.horn ? 0.2 : Math.max(0, v.horn - dt);
    p.x = v.x; p.z = v.z; p.y = v.y; p.heading = v.heading; p.speed = v.speed; p.vx = v.vx; p.vz = v.vz; p.anim = 'drive'; p.aiming = !!inp.aim; st.distance += Math.abs(v.speed) * dt; st.topSpeed = Math.max(st.topSpeed, Math.abs(v.speed) * 3.6);
    if (v.surface === 'water' && !v._t.boat && v.y < -0.9) { v._sink = (v._sink ?? 0) + dt; v._thr = 0; v.vx *= 1 - 1.6 * dt; v.vz *= 1 - 1.6 * dt; if (v._sink > 2) { v._sunk = true; this.exit(p); p.y = SWIM_Y; p._air = false; p.mode = 'swim'; return; } } else v._sink = 0;
    if (v.wreck) { this.exit(p); this.hurt(200, null); return; } if (inp.enter) { this.exit(p); return; } if (v.fire > 0 && !v._warned) { v._warned = true; sim.emit('toast', { text: 'It is going to blow. Get out!' }); }
  }

  // ---- weapons ----------------------------------------------------------------------------------
  weapons(p, inp, dt) {
    const W = p.weapons, sim = this.sim; p._cool -= dt; let s = p.slot; if (inp.weaponSlot >= 0 && inp.weaponSlot < W.length) s = inp.weaponSlot | 0; if (inp.holster) { if (s) { p._last = s; s = 0; } else s = p._last < W.length ? p._last : 0; } if (inp.weaponNext) s = (s + 1) % W.length; if (inp.weaponPrev) s = (s + W.length - 1) % W.length; if (s >= W.length) s = 0;
    if (s !== p.slot) { p.slot = s; p._rel = 0; p.reloading = 0; p._cool = 0.2; } const w = W[p.slot], d = WEAPONS[w.id]; p.weapon = w.id; const press = !!inp.attack, edge = press && !p._held; p._held = press;
    if (p._rel > 0) { p._rel -= dt; p.reloading = clamp(1 - p._rel / d.reload, 0, 1); if (p._rel <= 0) { const n = Math.min(d.mag - w.mag, w.ammo); w.mag += n; w.ammo -= n; p.reloading = 0; } }
    else if (d.mag && w.mag < d.mag && (inp.reload || (w.mag === 0 && press))) { if (w.ammo > 0) { p._rel = d.reload; sim.emit('reload', { weapon: w.id }); } else if (edge) sim.emit('dry', {}); }
    const car = p.vehicle !== null; if (!press || p._cool > 0 || p._rel > 0 || p.mode === 'swim' || p._enter || (d.semi && !edge) || (car && d.kind !== 'pistol' && d.kind !== 'smg')) return;
    if (d.kind === 'melee') return this.melee(p, d); if (w.mag <= 0) return; w.mag--; p._cool = d.rate; sim.stat('shots');
    const oy = p.y + (car ? 1.15 : p.crouch ? 1.0 : 1.45), ox = p.x + Math.sin(p.aimYaw) * 0.35, oz = p.z - Math.cos(p.aimYaw) * 0.35, a = inp.aimPoint; let yaw = p.aimYaw, pitch = p.aimPitch; if (!car) p.heading = yaw;
    if (a) { yaw = headingOf(a.x - ox, a.z - oz); pitch = Math.atan2(a.y - oy, dist(a.x, a.z, ox, oz)); } else { assist(sim, ox, oy, oz, yaw, pitch, 0.07, d.range, _a); yaw = _a.yaw; pitch = _a.pitch; }
    sim.emit('gunshot', { x: ox, y: oy, z: oz, weapon: w.id, by: 'player' }); sim.police.crime('gunfire', p.x, p.z, 1); fire(sim, d, ox, oy, oz, yaw, pitch, d.spread * (p.aiming ? 0.6 : 1.6) * (car || p.speed > 2 ? 1.5 : 1), 'player', p, sim.playerVehicle); sim.noise(p.x, p.z, 48);
  }
  melee(p, d) {
    const sim = this.sim, H = sim.peds.hash; p._cool = d.rate; p._punch = 0.35; const f = sim.live ? 0.25 : 0.8 /* the blow finds whoever is next to you */, c = H.query(p.x + Math.sin(p.heading) * f, p.z - Math.cos(p.heading) * f, d.range), o = H.out; let b = null, bd = 9; for (let i = 0; i < c; i++) { if (o[i]._st === 'dead' || o[i]._inCar) continue; const k = dist(o[i].x, o[i].z, p.x, p.z); if (k < bd) { bd = k; b = o[i]; } } sim.emit('melee', { x: p.x, y: p.y + 1.2, z: p.z, hit: !!b });
    if (b && sim.live) { // three blows in a row end on the floor; a blow right after a dodge does so at once
      const c = sim.t < (p._counter ?? -1) ? 3 : (p._combo = sim.t - (p._comboT ?? -9) < 1.1 ? (p._combo + 1) % 3 : 0); p._comboT = sim.t; p._counter = -1; p._cool = d.rate * [0.8, 0.8, 1.5, 1.2][c]; p.heading = headingOf(b.x - p.x, b.z - p.z); const s = Math.sin(p.heading), q = -Math.cos(p.heading), k = [1.5, 1.8, 4.2, 4.6][c]; sim.stat('hits'); sim.peds.hurt(b, d.dmg * [0.9, 1, 1.6, 2][c], 'player', s * k, q * k, 'melee');
      if (b._st !== 'dead' && !b._god) { b._stag = 0.5; if (c >= 2 && b._st !== 'down') { b._after = b._st === 'fight' ? 'fight' : null; b._st = 'down'; b._tm = 2.4; b.anim = 'fall'; b.vx = s * k; b.vz = q * k; } } sim.emit('combo', { n: c === 3 ? 3 : c + 1, counter: c === 3 }); return;
    }
    if (b) { p.heading = headingOf(b.x - p.x, b.z - p.z); sim.stat('hits'); sim.peds.hurt(b, d.dmg, 'player', Math.sin(p.heading) * 2, -Math.cos(p.heading) * 2, 'melee'); return; }
    const v = this.nearestCar(p, 1.4); if (v) { sim.vehicles.damage(v, d.dmg * 0.4, 'player'); if (v._npc && v._npc.temper > 0.5 && sim.rng.chance(0.3)) sim.traffic.rage(v._npc); }
  }
  give(p, id, ammo) { const h = p.weapons.find((w) => w.id === id), d = WEAPONS[id]; if (h) { h.ammo = Math.min(h.ammo + (ammo ?? d.mag * 3), d.mag * 12); return true; } if (!mayCarry(p.weapons, id)) return false; p.weapons.push(slotOf(id, ammo)); return true; }

  load(p, W, outfit) { p.weapons = W.filter((w) => WEAPONS[w[0]]).map((w) => { const s = slotOf(w[0], w[1]); s.mag = w[2]; return s; }); if (!p.weapons.length) p.weapons = [slotOf('fists', 0)]; this.dress(p, outfit); }
  dress(p, id) { const o = OUTFITS[id] ?? OUTFITS.linen; p.outfit = { id: OUTFITS[id] ? id : 'linen', name: o.name, top: o.top, bottom: o.bottom }; this.sim.police?.look(); }

  // ---- damage and respawn -----------------------------------------------------------------------
  hurt(d, by) {
    const p = this.p, sim = this.sim; if (p.mode === 'dead' || p.mode === 'busted' || sim.god || this.sw) return; if (p._dodge > 0) { if (by?._st === 'fight') { p._counter = sim.t + 1.1; sim.emit('dodged', { x: p.x, z: p.z }); return; } d *= 0.35; } d *= sim.diff.damage; if (p.armor > 0) { const a = Math.min(p.armor, d * 0.7); p.armor -= a; d -= a; } p.health -= d; p._hurtT = sim.t; sim.state.flash = Math.min(1, sim.state.flash + d / 45);
    if (p.health > 0) return; p.health = 0; this.knockOut('dead', 'wasted', Math.min(p.money, Math.max(80, Math.round(p.money * 0.08))));
  }
  bust() { const p = this.p; if (p.mode !== 'dead' && p.mode !== 'busted') this.knockOut('busted', 'busted', Math.min(p.money, Math.max(120, Math.round(p.money * 0.12)))); }
  knockOut(mode, ev, fee) { const p = this.p, sim = this.sim; p.cover = p._cov = p._vault = null; p._dodge = 0; p._enter = null; if (p.vehicle !== null) { const v = sim.playerVehicle; if (v) { v.vx *= 0.2; v.vz *= 0.2; v.speed = 0; } this.exit(p); } p.mode = mode; p.anim = mode === 'dead' ? 'dead' : 'handsup'; p.vx = p.vz = 0; this.dead = 4.2; p._fee = fee; sim.stat(ev); sim.emit(ev, { fee }); sim.loops.onDown(ev); }
  down(inp, dt) {
    const p = this.p, sim = this.sim, S = sim.state; this.dead -= inp.respawn ? 9 : dt; S.fade = clamp(1.4 - this.dead, 0, 1); p.speed = 0; if (this.dead > 0) return;
    const bust = p.mode === 'busted', at = sim.places.near(bust ? 'police' : 'hospital', p.x, p.z); sim.money(-p._fee, bust ? 'Bail' : 'Hospital bill'); if (bust) p.weapons.length = 1; else for (const w of p.weapons) w.ammo = Math.floor(w.ammo * 0.7);
    p.slot = 0; p.health = p.maxHealth; p.armor = 0; p.mode = 'foot'; p.anim = 'idle'; p.crouch = p.mask = p._air = false; sim.police.clearAll(); sim.teleport(at.x, at.z, at.heading); S.fade = 1; sim.emit('respawn', { x: at.x, z: at.z, name: at.name });
  }

  // ---- two protagonists -------------------------------------------------------------------------
  switchTo(i) {
    const sim = this.sim, S = sim.state, a = this.p, b = S.protagonists[i]; if (!b || a === b || this.sw || a._enter || a._air || (a.mode !== 'foot' && a.mode !== 'car')) return false;
    if (S.mission?.lockSwitch) { sim.emit('toast', { text: 'You are both busy right now.' }); return false; } if (S.wanted.stars > 0) { sim.emit('toast', { text: 'Not while the police are on you.' }); return false; }
    const d = dist(a.x, a.z, b.x, b.z), apart = d > 60 || b._away, T = apart ? clamp(1.6 + d / 5000, 1.8, 3.6) : 0.25; b.money = a.money; this.sw = { a, b, t: 0, T, apart, moved: false, from: { x: a.x, z: a.z }, to: { x: b.x, z: b.z } }; sim.emit('switch', { to: b.id, ms: T * 1000, apart }); if (!apart) this.finishSwitch(); return true;
  }
  finishSwitch() {
    const sim = this.sim, S = sim.state, w = this.sw, { a, b } = w, veh = sim.playerVehicle; w.moved = true; sim.police.swap(a, b); S.player = b; sim.playerVehicle = null; b._away = false; b.ai = 'idle'; a.aiming = false; a.speed = 0; a.vx = a.vz = b.vx = b.vz = 0; b._air = false; b.aimYaw = b.heading; b._cx = 1e9;
    if (w.apart) {
      if (veh) { a._park = { type: veh.type, color: veh.color, x: veh.x, y: veh.y, z: veh.z, heading: veh.heading, health: veh.health }; sim.vehicles.remove(veh); } a.vehicle = null; a.mode = 'foot'; a._away = true; a.ai = 'away'; a.anim = 'idle';
      b.vehicle = null; b.mode = 'foot'; sim.teleport(b.x, b.z, b.heading, b.y); const k = b._park; b._park = null; if (k) { const v = sim.vehicles.create(k.type, k.x, k.z, k.heading, k.y); v.color = k.color; v.health = k.health; v._stolen = true; this.board(b, v); }
    } else if (veh && b.vehicle === veh.id) { sim.playerVehicle = veh; b.seat = 0; b.mode = 'car'; a.seat = 1; a.ai = 'follow'; }
    else { a.ai = 'follow'; if (veh) { veh.driver = null; veh._stay = true; veh._brk = 1; a.vehicle = null; a.mode = 'foot'; a.x = veh.x - Math.cos(veh.heading) * 1.6; a.z = veh.z - Math.sin(veh.heading) * 1.6; a._cx = 1e9; } }
    sim.police.look();
  }
  switching(dt) { const w = this.sw, S = this.sim.state; w.t += dt; const k = clamp(w.t / w.T, 0, 1); if (w.apart) { S.cam = { type: 'aerial', from: w.from, to: w.to, k }; if (k > 0.45 && !w.moved) this.finishSwitch(); } if (k >= 1 && (!w.apart || this.sim.env.ready(this.p.x, this.p.z) || w.t > 8)) { this.sw = null; S.cam = null; } }
  /** The other protagonist when nearby: walks along, rides along. */
  partner(o, dt) {
    const sim = this.sim, p = this.p; if (o._away) return; const d = dist(o.x, o.z, p.x, p.z), v = sim.playerVehicle;
    if (o.vehicle !== null) { if (v && v.id === o.vehicle) { o.x = v.x; o.y = v.y; o.z = v.z; o.heading = v.heading; o.anim = 'sit'; o.speed = v.speed; return; } const c = v ?? sim.lastCar; o.vehicle = null; o.mode = 'foot'; o._cx = 1e9; if (c && !c._gone) { o.x = c.x + Math.cos(c.heading) * (c._t.width / 2 + 0.6); o.z = c.z + Math.sin(c.heading) * (c._t.width / 2 + 0.6); } return; }
    if (o.ai !== 'follow') { o.anim = 'idle'; o.speed = 0; if (d > 230) o._away = true; return; }
    const board = () => { o.vehicle = v.id; o.mode = 'car'; o.seat = 1; v.occupants = 2; };
    if (v && v._t.seats > 1 && Math.abs(v.speed) < 3 && d < v._t.length / 2 + 2.2) return board();
    if (d > 60 && !sim.visible(o.x, o.z, d, 200)) { if (v && v._t.seats > 1) return board(); const a = p.heading + 2.6; o.x = p.x + Math.sin(a) * 5; o.z = p.z - Math.cos(a) * 5; o.y = p.y; o._cx = 1e9; }
    if (d > 2.6) { const s = d > 7 ? 6.4 : d > 4 ? 3.9 : 1.7, h = headingOf(p.x - o.x, p.z - o.z); o.vx = Math.sin(h) * s; o.vz = -Math.cos(h) * s; o.x += o.vx * dt; o.z += o.vz * dt; o.heading = turnTo(o.heading, h, 9 * dt); this.slip(o); o.speed = s; o.anim = s > 3 ? 'run' : 'walk'; } else { o.speed = 0; o.anim = 'idle'; } o.y += clamp(sim.env.floor(o.x, o.z, o.y) - o.y, -5 * dt, 5 * dt);
  }
  slip(o) { const E = this.sim.env, L = E.polysNear(o, 1.2); for (let k = 0; k < 2 && L.length; k++) { if (!E.pushCircle(L, o.x, o.z, 0.36, o.y, o.y + 1.75, _c)) break; o.x += _c.nx * _c.pen - _c.nz * 0.03; o.z += _c.nz * _c.pen + _c.nx * 0.03; } }
}
