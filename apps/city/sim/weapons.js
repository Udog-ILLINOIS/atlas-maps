// Weapon table and hitscan.
import { wrap, headingOf, dist } from './util.js';
export const WEAPONS = {
  fists: { name: 'Fists', kind: 'melee', dmg: 20, rate: 0.42, range: 1.35, mag: 0 },
  bat: { name: 'Bat', kind: 'melee', dmg: 42, rate: 0.62, range: 1.75, mag: 0, price: 80 },
  pistol: { name: 'Mercado 9', kind: 'pistol', dmg: 27, rate: 0.19, range: 80, mag: 15, reload: 1.3, spread: 0.012, semi: true, price: 450, ammoPrice: 60, side: true },
  revolver: { name: 'Old Flagler', kind: 'pistol', dmg: 58, rate: 0.5, range: 95, mag: 6, reload: 2.1, spread: 0.007, semi: true, price: 1200, ammoPrice: 80, side: true },
  smg: { name: 'Zumbido', kind: 'smg', dmg: 19, rate: 0.082, range: 60, mag: 30, reload: 1.7, spread: 0.03, price: 1800, ammoPrice: 120 },
  shotgun: { name: 'Bayou Pump', kind: 'shotgun', dmg: 13, pellets: 8, rate: 0.85, range: 32, mag: 7, reload: 2.4, spread: 0.06, semi: true, price: 1500, ammoPrice: 90 },
  rifle: { name: 'Stiltsville Carbine', kind: 'rifle', dmg: 31, rate: 0.12, range: 130, mag: 30, reload: 2.0, spread: 0.011, price: 4200, ammoPrice: 180 },
};
/** Carry limit: one melee, two sidearms, two long guns. */
export function mayCarry(list, id) { const w = WEAPONS[id]; if (list.some((k) => k.id === id)) return true; const n = list.filter((k) => { const o = WEAPONS[k.id]; return w.kind === 'melee' ? o.kind === 'melee' && k.id !== 'fists' : w.side ? o.side : !o.side && o.kind !== 'melee'; }).length; return n < (w.kind === 'melee' ? 1 : 2); }
export const slotOf = (id, ammo) => { const w = WEAPONS[id]; return { id, name: w.name, kind: w.kind, ammo: ammo ?? w.mag * 3, mag: w.mag, magSize: w.mag }; };

const hit = { t: 0, kind: '', o: null, x: 0, y: 0, z: 0, head: false, glass: false };
/** Casts one bullet; returns a shared hit record. */
export function cast(sim, ox, oy, oz, dx, dy, dz, range, self, selfCar) {
  hit.o = null; hit.head = hit.glass = false; let t = sim.env.ray(ox, oz, ox + dx * range, oz + dz * range, oy, dy * range); hit.kind = t > 1 ? 'none' : sim.env.rayGround ? 'ground' : 'wall'; if (t > 1) t = 1; if (dy < -1e-4 && (!sim.live || Math.abs(sim.state.player.y - sim.env.bare(sim.state.player.x, sim.state.player.z)) > 1)) { const g = ((sim.state.player.y ?? 0) - 0.05 - oy) / (dy * range); if (g > 0 && g < t) { t = g; hit.kind = 'ground'; } }
  const H = Math.hypot(dx, dz) || 1, ux = dx / H, uz = dz / H, L = range * H, R = L * t * 0.5 + 6, mx = ox + ux * L * t * 0.5, mz = oz + uz * L * t * 0.5;
  const body = (o) => { const px = o.x - ox, pz = o.z - oz, f = px * ux + pz * uz, k = f / L; if (f < 0.2 || k >= t) return; const l = Math.abs(px * -uz + pz * ux); if (l > 0.36) return; const hy = oy + dy * range * k - o.y, low = o.crouch; if (hy < 0 || hy > (low ? 1.25 : 1.85)) return; t = k; hit.kind = 'body'; hit.o = o; hit.head = hy > (low ? 0.95 : 1.5) && l < 0.2; };
  let c = sim.peds.hash.query(mx, mz, R), out = sim.peds.hash.out; for (let i = 0; i < c; i++) { const p = out[i]; if (p !== self && p._st !== 'dead' && !p._inCar) body(p); }
  const PR = sim.state.protagonists; for (let i = 0; i < 2; i++) { const p = PR[i]; if (p !== self && p.mode === 'foot' && (p === sim.state.player || !p._away)) body(p); }
  c = sim.vehicles.hash.query(mx, mz, R + 5); out = sim.vehicles.hash.out;
  for (let i = 0; i < c; i++) {
    const v = out[i]; if (v === selfCar) continue; const sh = Math.sin(v.heading), ch = Math.cos(v.heading), px = ox - v.x, pz = oz - v.z, lf = px * sh - pz * ch, lr = px * ch + pz * sh, df = ux * sh - uz * ch, dr = ux * ch + uz * sh, s1 = v._t.length / 2, s2 = v._t.width / 2; let a = 0, b = L * t;
    if (Math.abs(df) < 1e-6) { if (Math.abs(lf) > s1) continue; } else { const p = (-s1 - lf) / df, q = (s1 - lf) / df; a = Math.max(a, Math.min(p, q)); b = Math.min(b, Math.max(p, q)); }
    if (Math.abs(dr) < 1e-6) { if (Math.abs(lr) > s2) continue; } else { const p = (-s2 - lr) / dr, q = (s2 - lr) / dr; a = Math.max(a, Math.min(p, q)); b = Math.min(b, Math.max(p, q)); }
    if (a > b) continue; const k = a / L, hy = oy + dy * range * k - v.y; const along = Math.abs(lf + df * (a + b) / 2), top = v._t.height < 1.6 && along > s1 * 0.5 ? v._t.height * 0.68 : v._t.height; /* bonnet and boot are lower than the roof */ if (hy < 0.1 || k >= t || (hy > top && oy + dy * range * (b / L) - v.y > top)) continue; t = k; hit.kind = 'car'; hit.o = v; hit.glass = hy > v._t.height * 0.62;
  }
  hit.t = t; hit.x = ox + dx * range * t; hit.y = oy + dy * range * t; hit.z = oz + dz * range * t; return hit;
}
/** Fires weapon w from a point along (yaw,pitch) and applies damage. by: 'player'|'cop'|'ped'. */
export function fire(sim, w, ox, oy, oz, yaw, pitch, spread, by, self, selfCar, dmgMul = 1) {
  const r = sim.rng, n = w.pellets ?? 1, mine = by === 'player';
  for (let i = 0; i < n; i++) {
    const a = yaw + (r.next() + r.next() - 1) * spread, b = pitch + (r.next() + r.next() - 1) * spread, cb = Math.cos(b), dx = Math.sin(a) * cb, dy = Math.sin(b), dz = -Math.cos(a) * cb, h = cast(sim, ox, oy, oz, dx, dy, dz, w.range, self, selfCar), { kind, o, x, y, z, t, head, glass } = h;
    if (kind === 'body') {
      const d = w.dmg * (head ? 3 : 1) * (1 - 0.35 * t) * dmgMul; if (o.weapons) { if (o === sim.state.player) { if (!mine) sim.hurtPlayer(d, self); } else if (!mine) o.health = Math.max(35, o.health - d * 0.3); } else sim.peds.hurt(o, d, by, dx * 2.2, dz * 2.2, 'shot'); if (mine) sim.stat('hits');
    } else if (kind === 'car') {
      sim.vehicles.damage(o, w.dmg * 0.9 * dmgMul, mine ? 'player' : null); if (glass && !mine && o === sim.playerVehicle && r.chance(0.4)) sim.hurtPlayer(w.dmg * 0.45 * dmgMul, self); if (glass && mine && o.driver && o.driver !== 'player' && r.chance(0.3)) sim.shotDriver(o); if (o._cop && mine) sim.police.crime('copshot', o.x, o.z, 1);
    }
    if (i < 3) { if (kind !== 'none') sim.emit('impact', { kind, x, y, z, head }); const P = sim.state.projectiles; if (P.length < 24) P.push({ x: ox, y: oy, z: oz, dx, dy, dz, life: 0.07, len: w.range * t }); }
  }
}
/** Mild magnetism: nearest living target within a cone, for pads and touch. Writes yaw,pitch into o. */
export function assist(sim, ox, oy, oz, yaw, pitch, cone, range, o) {
  let best = cone; o.yaw = yaw; o.pitch = pitch; const c = sim.peds.hash.query(ox + Math.sin(yaw) * range * 0.5, oz - Math.cos(yaw) * range * 0.5, range * 0.55), out = sim.peds.hash.out;
  for (let i = 0; i < c; i++) { const p = out[i]; if (p._st === 'dead' || p._inCar) continue; const d = dist(p.x, p.z, ox, oz); if (d < 0.8 || d > range) continue; const h = headingOf(p.x - ox, p.z - oz), a = Math.abs(wrap(h - yaw)) * (p.kind === 'cop' || p._hostile ? 0.6 : 1); if (a < best) { best = a; o.yaw = h; o.pitch = Math.atan2(p.y + 1.25 - oy, d); } }
  return best < cone;
}
