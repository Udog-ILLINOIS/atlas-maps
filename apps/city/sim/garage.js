// Cars that are yours: kept at a safehouse, painted and improved in a workshop, delivered by phone.
import { TYPES } from './vehicles.js';
import { clamp, dist } from './util.js';
export const PAINT = [['White', 0xf2efe8], ['Black', 0x17181b], ['Silver', 0x9aa0a6], ['Harbour blue', 0x2458a6], ['Signal red', 0xc23b2e], ['Bottle green', 0x2f5b3f], ['Teal', 0x1f7a78], ['Mustard', 0xe7b23c], ['Apricot', 0xf08a5d], ['Plum', 0x5c2f55]];
export const UPGRADES = { engine: ['Engine tuning', 0.22], brakes: ['Racing brakes', 0.1], tyres: ['Grippy tyres', 0.12], armour: ['Armour plates', 0.3] };
const hex = (c) => '#' + (c >>> 0).toString(16).padStart(6, '0').slice(-6);
export const SLOTS = 4;
export class Garage {
  constructor(sim) { this.sim = sim; this.cars = []; this.now = -1; }
  /** What the phone and the screens show: the car a call would bring. */
  sync() { const S = this.sim.state, show = (c) => ({ type: c.type, name: TYPES[c.type].name, color: c.color, upgrades: { ...c.upgrades } }); S.garage = this.now >= 0 ? show(this.cars[this.now]) : null; S.cars = this.cars.map(show); }
  /** Improvements belong to one car, not to its model. */
  static fit(v, up) {
    const b = TYPES[v.type], u = (v.upgrades = { engine: false, brakes: false, tyres: false, armour: false, ...up }), f = v.health / v.maxHealth, t = (v._t = { ...b }); if (u.engine) { t.P *= 1.22; t.F *= 1.12; } if (u.tyres) { t.muF *= 1.08; t.muR *= 1.08; } if (u.brakes) t.brk = 1.15; v.maxHealth = b.hp * (u.armour ? 1.6 : 1); v.health = v.maxHealth * f;
  }
  of(v) { return v ? this.cars.findIndex((c) => c.v === v) : -1; }
  /** Make the car under the player theirs. */
  keep(v) { if (v._mission) return false; let i = this.of(v); if (i < 0) { if (this.cars.length >= SLOTS) return false; i = this.cars.push({ type: v.type, color: v.color, upgrades: { ...v.upgrades }, v }) - 1; } const c = this.cars[i]; c.color = v.color; c.upgrades = { ...v.upgrades }; this.now = i; v._stolen = true; this.sync(); return true; }
  shop(kind) {
    const v = this.sim.playerVehicle, base = v ? v._t.value || 4000 : 0; if (kind === 'respray') return [{ id: 'respray', name: 'New paint and plates, surprise me', price: 200 }, { id: 'repair', name: 'Panel work', price: 150 }, ...PAINT.map(([name, c]) => ({ id: 'c:' + hex(c).slice(1), name, price: 200, swatch: hex(c) })), ...(v && !v._t.boat ? Object.keys(UPGRADES).map((k) => ({ id: 'u:' + k, name: UPGRADES[k][0], price: Math.round((400 + base * UPGRADES[k][1]) / 50) * 50, owned: !!v.upgrades?.[k] })) : [])];
    const own = this.of(v); return [...(own < 0 ? [{ id: 'g:keep', name: this.cars.length < SLOTS ? `Keep this ${v?._t.name ?? 'car'}` : 'Garage is full', price: 0 }] : []), ...this.cars.map((c, i) => ({ id: 'g:' + i, name: `Take the ${TYPES[c.type].name}`, price: 0, swatch: hex(c.color), owned: i === own })), ...(own >= 0 ? [{ id: 'g:sell', name: `Sell this ${v._t.name}`, price: 0 }] : [])];
  }
  /** Returns an error text or null. */
  buy(id) {
    const sim = this.sim, v = sim.playerVehicle, k = id.slice(2); if (!v) return 'Bring a car';
    if (id[0] === 'c') { if (!sim.state.wanted.hidden) return 'Not with the police watching'; const c = parseInt(k, 16); if (c === v.color) return 'It already has that colour'; this.paint(v, c); }
    else if (id[0] === 'u') { if (v.upgrades?.[k]) return 'Already fitted'; if (!v.upgrades) Garage.fit(v, {}); Garage.fit(v, { ...v.upgrades, [k]: true }); }
    else if (k === 'keep') return this.keep(v) ? null : v._mission ? 'That one belongs to the job' : 'The garage is full: sell one first';
    else if (k === 'sell') { const i = this.of(v); if (i < 0) return 'Not yours to sell'; const pay = Math.round(v._t.value * 0.12 * (v.health / v.maxHealth)); this.cars.splice(i, 1); this.now = this.cars.length - 1; sim.player.exit(sim.state.player); sim.lastCar = null; sim.vehicles.remove(v); sim.money(pay, 'Car sold'); this.sync(); return null; }
    else { const c = this.cars[+k]; if (!c) return 'No such car'; if (c.v === v) return 'You are in it'; this.drop(c); c.v = null; const at = { x: v.x, y: v.y, z: v.z, heading: v.heading }; sim.playerVehicle = null; sim.vehicles.remove(v); const n = this.make(c, at); sim.player.board(sim.state.player, n); this.now = +k; this.sync(); return null; }
    if (this.of(v) >= 0 || this.cars.length < SLOTS) this.keep(v); return null; // money spent on it: it is yours
  }
  paint(v, c) { const sim = this.sim, W = sim.state.wanted; v.color = c; v.health = v.maxHealth; v.smoke = v.fire = 0; v._limp = false; v.dents.fill(0); if (W.stars) W.timer = Math.min(W.timer, 6); sim.police.look(); sim.emit('respray', { vehicle: v.id }); }
  make(c, at) { const n = this.sim.vehicles.create(c.type, at.x, at.z, at.heading, at.y ?? null); n.color = c.color; Garage.fit(n, c.upgrades); n._stolen = true; n._free = true; c.v = n; return n; }
  /** Take the old body off the street before a new one is delivered. */
  drop(c) { const v = c.v; if (v && !v._gone && v !== this.sim.playerVehicle) this.sim.vehicles.remove(v); }
  call() {
    const sim = this.sim, p = sim.state.player, c = this.cars[this.now], no = (reason, cost) => ({ ok: false, reason, cost }); if (p.vehicle !== null) return no('You are in a car'); if (sim.state.wanted.stars) return no('Nobody delivers to a crime scene'); const cost = 250; if (p.money < cost) return no('You need $250', cost);
    if (c?.v && !c.v._gone && !c.v.wreck && dist(c.v.x, c.v.z, p.x, p.z) < 60) return no('Your car is right here'); const k = sim.places.kerb(p.x, p.z, 5, 120); if (!k) return no('No road here'); if (c) this.drop(c);
    const v = sim.loops.spawnCar({ type: c?.type ?? 'sedan', color: c?.color ?? 0x7fc8c2, at: k, free: true }); if (c) { Garage.fit(v, c.upgrades); c.v = v; v._stolen = true; } v._mission = false; v._target = true; v._left = sim.t + 120; sim.money(-cost, 'Car delivery'); return { ok: true, cost, vehicle: v.id };
  }
  save() { return { now: this.now, cars: this.cars.map((c) => ({ type: c.type, color: c.color, upgrades: { ...c.upgrades } })) }; }
  load(o) { this.cars = (o?.cars ?? []).filter((c) => TYPES[c.type]).slice(0, SLOTS).map((c) => ({ type: c.type, color: c.color, upgrades: { ...c.upgrades }, v: null })); this.now = clamp(o?.now ?? -1, -1, this.cars.length - 1); this.sync(); }
}
