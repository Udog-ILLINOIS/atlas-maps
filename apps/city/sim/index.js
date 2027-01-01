// createSim: the whole game without a screen. Pure JS, deterministic by seed, 60 Hz. See STATE.md for what comes out.
import { RNG, clamp, dist, wrap, headingOf } from './util.js';
import { Env } from './env.js';
import { RoadNet } from './roadnet.js';
import { VehicleSys, TYPES, PARKED, LOOSE } from './vehicles.js';
import { Traffic } from './traffic.js';
import { Peds } from './peds.js';
import { Police } from './police.js';
import { Player } from './player.js';
import { Places } from './places.js';
import { Loops } from './loops.js';
import { Phone } from './phone.js';
import { Weather } from './weather.js';
import { Garage } from './garage.js';
import { StreetLife } from './streetlife.js';
import { LAT0 } from '../../../core/geo.js';

export { TYPES };
export const DAY_SECONDS = 48 * 60; // real seconds per game day
const DIFF = { easy: { damage: 0.6, police: 0.8, heat: 0.85, escape: 0.75, pay: 1.1 }, normal: { damage: 1, police: 1, heat: 1, escape: 1, pay: 1 }, hard: { damage: 1.45, police: 1.25, heat: 1.15, escape: 1.2, pay: 1 } };
const WET = { clear: 0, cloudy: 0, fog: 0, rain: 1, storm: 1 };
const now = () => (globalThis.performance ? performance.now() : 0);
const NOINPUT = {};
/** What the hands may do when the street holds nobody else: walk, drive, look. Nothing to fight, buy or talk to. */
const PLAIN = ['attack', 'aim', 'cover', 'interact', 'greet', 'antagonize', 'phone', 'mask', 'surrender', 'switchChar', 'weaponNext', 'reload', 'slot'], plain = (i, o) => { for (const k in o) if (!(k in i)) o[k] = undefined; /* what was let go of */ Object.assign(o, i); for (const k of PLAIN) o[k] = undefined; return o; };

export class Sim {
  constructor({ graph, colliders, water, ground, seed = 1, difficulty = 'normal', start = 'marisol', at = null, story = true, live = graph.live === true, time = 9.5 * 3600, month = 5, lat = LAT0, solo = false }) {
    this.solo = solo; /* only the player and the player's car: no traffic, people, police, jobs or money */ if (solo) story = false; this._in = {};
    this.live = live; if (live) story = false;
    this.rng = new RNG(seed); this.seed = seed; this.t = 0; this.tick = 0; this.nextId = 1; this.god = false; this.quiet = false; this.warp = 0; this.playerVehicle = null; this.lastCar = null; this.night = false; this.profile = false; this.load = 1; this.prof = {}; this.noPatrol = false; this.roadUsers = []; this._waitGround = 0;
    this.state = { t: 0, time, day: 1, weather: 'clear', wet: 0, difficulty, player: null, protagonists: [], vehicles: [], peds: [], projectiles: [], pickups: [], heli: null, blocks: [], signals: [], wanted: { stars: 0, state: 'clear', style: 'none', heat: 0, searchArea: null, timer: 0, timerMax: 0, hidden: true, outside: false, arrest: 0, known: { face: false, outfit: false, vehicle: false, weapon: false, partner: false, cctv: false }, knownVehicle: null, knownOutfit: null, zones: [] }, prompt: null, mission: null, jobs: [], blips: [], stores: [], shop: null, feed: [], stats: { crimes: 0, cash: 0, distance: 0, cars: 0, shots: 0, hits: 0, kills: 0, busted: 0, wasted: 0, missions: 0, robberies: 0, collectibles: 0, collectiblesTotal: 0, topSpeed: 0, nearMisses: 0, escapes: 0, maxStars: 0 }, fade: 0, flash: 0, cam: null, events: [] };
    this.street = new StreetLife(this); this.garage = new Garage(this); this.garage.sync(); this.sky = live ? new Weather(this, { lat, month }) : null; this.stats = this.state.stats; this.setDifficulty(difficulty);
    this.env = new Env(this, { colliders, water, ground }); this.net = new RoadNet(graph, this.env.ground); this.vehicles = new VehicleSys(this); this.vehicles.types = TYPES; this.traffic = new Traffic(this); this.peds = new Peds(this); this.phone = new Phone(this); this.player = new Player(this); this.police = new Police(this); this.places = new Places(this); this.loops = new Loops(this, story); if (solo) { this.peds.enabled = false; this.police.enabled = false; this.god = true; }
    if (start === 'dex') { this.state.player = this.state.protagonists[1]; this.state.player._away = false; } const h = live ? this.kerbside(at ?? { x: 0, z: 0 }) : at ?? this.places.start(); for (const p of this.state.protagonists) { p.x = h.x; p.z = h.z; p.heading = h.heading; } this.teleport(h.x, h.z, h.heading); if (live) { this.player.board(this.state.player, this.vehicles.create(solo ? 'concept' : 'sedan', h.x, h.z, h.heading, this.state.player.y)); this.playerVehicle._stolen = true; if (solo) this.playerVehicle.color = 0x8a1219; for (const o of this.state.protagonists) if (o !== this.state.player) { o._away = true; o.ai = 'away'; } this.setPlaces(null); } if (!solo) this.loops.begin(); else if (!live) { const k = this.kerbside(h); this.lastCar = this.vehicles.create('concept', k.x, k.z, k.heading, this.state.player.y); this.lastCar._stolen = this.lastCar._stay = true; this.lastCar.color = 0x8a1219; }
  }
  /** Nearest drivable lane to a point (any street before a yard or a motorway), heading kept if it can be. */
  kerbside(at) {
    const n = {}, N = this.net; let ok = false; for (let r = 60; r < 6000 && !ok; r *= 2.5) { let bd = 1e9, be = -1; for (const e of N.edgesNear(at.x, at.z, r)) { const c = N.cls[e]; if (c < 2 || c > 5 || N.g.edgeLevel[e] || N.g.edgeLen[e] < 30) continue; const p = N.geom(e), m = (p.length >> 2) << 1, d = Math.hypot(p[m] - at.x, p[m + 1] - at.z); if (d < bd) { bd = d; be = e; } } if (N.nearest(at.x, at.z, r, n, at.heading ?? null, 5, 0) && N.cls[n.edge] >= 2 && N.g.edgeLen[n.edge] > 24) ok = true; else if (be >= 0) { n.edge = be; n.x = N.geom(be)[0]; n.z = N.geom(be)[1]; ok = true; } }
    if (!ok) return { x: at.x, z: at.z, heading: at.heading ?? 0 }; const L = N.lane(n.edge, N.lanes(n.edge) - 1), m = { seg: 0 }; let bs = L.len / 2, bd = 1e18; for (let s = Math.min(4, L.len / 2); s < L.len - 3; s += 2) { L.at(s, m); const d = (m.px - at.x) ** 2 + (m.pz - at.z) ** 2; if (d < bd) { bd = d; bs = s; } } m.seg = 0; L.at(bs, m); return { x: m.px, z: m.pz, heading: m.ph };
  }
  /** Free roam: the places of this neighbourhood. A list [{kind,name,x,z}] replaces the made-up ones. */
  setPlaces(list) { const p = this.state.player, ch = list ? this.places.set(list) : this.places.renew(p.x, p.z); if (ch) this.loops.sync(); return this.places.all.length; }
  /** Call right after LiveGraph.adopt(snapshot), in the same turn, with what it returned. Whatever stands on a changed road is let go of first. */
  growRoads(patch) {
    const D = patch.dirty, T = this.traffic, P = this.peds, pl = this.state.player, hit = (p) => p && (D.has(p.edge) || (p.to && D.has(p.to.edge)) || (p.from && D.has(p.from.edge)));
    let moved = 0; for (const n of T.cars.slice()) { if (n.plan.some((e) => D.has(e))) { n.drv = null; n.plan.length = 0; } if (n.state !== 'rail') continue; if (!(hit(n.path) || hit(n.old) || n.q.some(hit) || n.held.some(hit))) continue; moved++; const d = dist(n.v.x, n.v.z, pl.x, pl.z); if (n.v._mission || this.visible(n.v.x, n.v.z, d, 330)) T.knock(n.v); else T.despawn(n); }
    for (let i = P.list.length - 1; i >= 0; i--) { const p = P.list[i]; if (!(p._w && D.has(p._w.e)) && !(p._next && D.has(p._next.w.e)) && !(p._crossE >= 0 && D.has(p._crossE))) continue; p._next = null; p._crossE = -1; p._w = null; if (p.kind === 'civ' && !p._keep && !this.visible(p.x, p.z, dist(p.x, p.z, pl.x, pl.z), 230)) P.removeIdx(i); else p._re = true; }
    this.net.grow(D); T.cx = P.cx = 1e9; this.places._flat?.clear(); for (const p of P.list) if (p._re) { p._re = false; if (p._st === 'walk' || p._st === 'wait' || p._st === 'link' || p._st === 'cross' || p._st === 'join') P.toWalk(p); }
    for (const q of this.places.all) if (D.has(q.edge)) { const s = this.places.kerb(q.x, q.z, 5, 140); if (s) q.edge = s.edge; } this.state.signals.length = 0; T.refreshEdges(pl.x, pl.z); this.setPlaces(null); this.grown = (this.grown ?? 0) + 1; return moved;
  }
  /** How much of a crowd to keep, 0..1 (1: everything). Less means fewer cars, people and parked cars, and rarer updates for those far off or out of sight. Any time; it takes effect where nobody looks. */
  setLoad(x) { this.load = clamp(+x || 0, 0, 1); }
  setDifficulty(d) { this.diff = DIFF[d] ?? DIFF.normal; this.state.difficulty = d in DIFF ? d : 'normal'; }
  emit(type, data) { const E = this.state.events; if (E.length >= 256) E.splice(0, 64); const e = data ?? {}; e.type = type; e.t = this.t; E.push(e); }
  drainEvents() { const e = this.state.events.slice(); this.state.events.length = 0; return e; }
  stat(k, n = 1) { this.stats[k] = (this.stats[k] || 0) + n; }
  money(n, why) { n = Math.round(n); if (!n) return; const p = this.state.player; p.money = Math.max(0, p.money + n); this.state.protagonists[0].money = this.state.protagonists[1].money = p.money; if (n > 0) this.stat('cash', n); this.emit('money', { amount: n, why }); }
  hurtPlayer(d, by) { this.player.hurt(d, by); }
  noise(x, z, r) { if (this.t - (this._noise ?? -1) < 0.2) return; this._noise = this.t; this.peds.scare(x, z, r, 'gun'); this.traffic.scare(x, z, r * 0.8); }
  drop(kind, x, z, amount, extra) { const P = this.state.pickups; if (P.length > 40) return null; const o = { id: this.nextId++, kind, x, y: this.env.floor(x, z, this.state.player.y + 0.5), z, amount, born: this.t, ...extra }; P.push(o); return o; }
  onPedDead(p, by) { if (p.kind === 'cop') this.police.onCopDead(p, by); this.loops.onPedDead(p, by); }
  shotDriver(v) { if (v._cop) { const u = v._cop; if (u.crew > 0) { u.crew--; v.occupants = u.crew; if (!u.crew) v.driver = null; this.police.crime('copkill', v.x, v.z); } return; } if (v._npc) { this.traffic.knock(v); const p = this.peds.driverOut(v, 'thrown'); this.traffic.detach(v); v.driver = null; v._stay = true; this.peds.hurt(p, 70, 'player', 0, 0, 'shot'); } }
  explosion(x, y, z, r, by, src) {
    this.emit('explosion', { x, y, z, r }); const mine = by === 'player' && src !== this.playerVehicle && !src?._byCop; if (mine) this.police.crime('explosion', x, z); const P = this.peds, c = P.hash.query(x, z, r), L = P.hash.out.slice(0, c); for (const p of L) { const d = dist(p.x, p.z, x, z), k = 1 - d / r; P.hurt(p, 150 * k, mine ? 'player' : 'fire', ((p.x - x) / (d || 1)) * 9 * k, ((p.z - z) / (d || 1)) * 9 * k, 'blast'); }
    const V = this.vehicles, n = V.hash.query(x, z, r + 3), Q = V.hash.out.slice(0, n); for (const v of Q) { if (v === src) continue; const d = dist(v.x, v.z, x, z), k = clamp(1.2 - d / (r + 3), 0, 1); if (v._npc) this.traffic.knock(v); const J = 5200 * k; V.impulse(v, ((v.x - x) / (d || 1)) * J, ((v.z - z) / (d || 1)) * J, 0.3, 0.4); V.damage(v, 520 * k, by); } const pl = this.state.player, d = dist(pl.x, pl.z, x, z); if (d < r && pl.vehicle === null) this.hurtPlayer(130 * (1 - d / r), null); this.peds.scare(x, z, 60, 'blast'); this.traffic.scare(x, z, 45);
  }
  /** Could the camera see this point? Conservative: ignores occlusion by buildings. */
  visible(x, z, d, max) { if (d > max) return false; if (d < 6) return true; const c = this.cam, dx = x - c.x, dz = z - c.z; return Math.abs(wrap(headingOf(dx, dz) - c.yaw)) < c.half; }

  teleport(x, z, heading = 0, y = null) {
    const p = this.state.player; for (const n of this.traffic.cars.slice()) if (!n.v._mission) this.traffic.despawn(n); const V = this.vehicles.list; for (let i = V.length - 1; i >= 0; i--) { const v = V[i]; if (v !== this.playerVehicle && !v._mission && dist(v.x, v.z, x, z) > 60) this.vehicles.remove(v); } this.traffic.parked.length = 0; this.traffic.spots.clear(); this.traffic.lots.clear(); for (const v of V) if (v._mode === PARKED) { this.traffic.parked.push(v); this.traffic.spots.add(v._spot); }
    const L = this.peds.list; for (let i = L.length - 1; i >= 0; i--) if (L[i].kind === 'civ' && !L[i]._keep) this.peds.removeIdx(i); p.x = x; p.z = z; p.heading = heading; p.aimYaw = heading; p.vx = p.vz = p.vy = 0; p.cover = p._cov = p._vault = null; p._cx = 1e9; p.y = y ?? this.env.height(x, z, 0); this._needY = y === null; if (this.playerVehicle) { const v = this.playerVehicle; v.x = x; v.z = z; v.heading = heading; v.vx = v.vz = v.w = 0; v.y = p.y; v._cx = 1e9; v._surfT = 0; } this.warp = 3; this.cam = { x, z, yaw: heading, half: 0.85 }; this._waitGround = 0;
  }
  setWeather(w) { if (w in WET) this.state.weather = w; }
  setTime(s) { this.state.time = ((s % 86400) + 86400) % 86400; }
  routeTo(x, z) {
    const p = this.state.player, net = this.net, a = {}, b = {}; if (!net.nearest(p.x, p.z, 200, a, p.vehicle !== null ? p.heading : null, 6, null, p.y) || !net.nearest(x, z, 300, b, null, 6, null, 0.5)) return null; { const c = {}; if (net.nearest(x, z, 300, c, null, 6) && c.d + 8 < b.d && net.g.edgeLevel[c.edge] === 0) b.edge = c.edge; } /* a street on a rise is still a street: only real decks are passed over */ const R = [], done = net.route(a.edge, b.edge, R); let edges = R; const rev = net.g.edgeReverse[b.edge]; if (rev >= 0) { const Q = []; if (net.route(a.edge, rev, Q) && (!done || Q.reduce((s, e) => s + net.g.edgeLen[e], 0) < R.reduce((s, e) => s + net.g.edgeLen[e], 0))) edges = Q; } if (!edges.length) return null; const P = net.lanePoints(edges, []);
    let i0 = 0, d0 = 1e18; for (let i = 0; i < Math.min(P.length, 120); i += 2) { const d = (P[i] - p.x) ** 2 + (P[i + 1] - p.z) ** 2; if (d < d0) { d0 = d; i0 = i; } } let i1 = P.length - 2, d1 = 1e18; for (let i = Math.max(i0, P.length - 120); i < P.length; i += 2) { const d = (P[i] - x) ** 2 + (P[i + 1] - z) ** 2; if (d < d1) { d1 = d; i1 = i; } } return Float32Array.from(P.slice(i0, i1 + 2));
  }
  buy(id) { return this.loops.buy(id); }
  startJob(id) { return this.loops.startJob(id); }
  abortMission() { return this.loops.abort('Dropped'); }
  switchTo(i) { if (this.live) return false; return this.player.switchTo(i); }
  callCar() { return this.garage.call(); }
  /** Free roam reload: the car the player had, under the player. {type, color, health, upgrades} */
  putCar(o) { const p = this.state.player, was = this.playerVehicle; if (!o || !TYPES[o.type] || TYPES[o.type].boat) return false; const at = was ?? this.kerbside(p), v = this.vehicles.create(o.type, at.x, at.z, at.heading, was ? was.y : null); if (o.color !== undefined) v.color = o.color; if (o.upgrades) Garage.fit(v, o.upgrades); v.health = clamp(o.health ?? v.maxHealth, v.maxHealth * 0.15, v.maxHealth); v._stolen = true; if (was) { this.playerVehicle = null; this.vehicles.remove(was); } this.player.board(p, v); return true; }

  step(dt, input = NOINPUT) {
    if (this.solo) { input = plain(input, this._in); if (this.playerVehicle) this.playerVehicle._god = true; } const S = this.state, p = S.player; if (!this.env.ready(p.x, p.z) && this._waitGround < 20 && !this.player.sw) { this._waitGround += dt; if (this.t > 0) S.fade = 1; return; } // ground still streaming
    if (this._needY) { this._needY = false; p.y = this.env.height(p.x, p.z, 0); if (this.playerVehicle) this.playerVehicle.y = p.y; }
    this.t += dt; S.t = this.t; this.tick++; S.time += (dt * 86400) / DAY_SECONDS; if (S.time >= 86400) { S.time -= 86400; S.day++; } const h = S.time / 3600; this.night = h < 6.3 || h > 19.6;
    this.sky?.step(dt); const w = WET[S.weather] ?? 0; S.wet += clamp(w - S.wet, -dt / 90, dt / 12); this.env.wet = S.wet; const c = this.cam; c.yaw = input.aimYaw ?? p.heading; c.half = (input.fov ?? 1.35) / 2 + 0.17; c.x = input.camX ?? p.x - Math.sin(c.yaw) * 6; c.z = input.camZ ?? p.z + Math.cos(c.yaw) * 6;
    const P = this.profile ? now : null; let t0 = P ? P() : 0; const lap = (k) => { const n = P(); this.prof[k] = (this.prof[k] || 0) + n - t0; t0 = n; };
    this.vehicles.rebuild(); this.peds.hash.build(S.peds); if (P) lap('hash');
    this.player.step(input, dt); if (P) lap('player');
    const U = this.roadUsers; U.length = 0; for (let i = 0; i < this.vehicles.loose.length; i++) { const v = this.vehicles.loose[i]; if (v._mode !== PARKED) U.push(v); } if (p.vehicle === null && p.mode !== 'swim') U.push(p); for (let i = 0; i < this.peds.inRoad.length; i++) U.push(this.peds.inRoad[i]);
    this.traffic.step(dt); if (P) lap('traffic');
    if (!this.solo) this.police.step(dt, input); if (P) lap('police');
    const L = this.vehicles.loose; for (let i = 0; i < L.length; i++) this.vehicles.step(L[i], dt); if (P) lap('vehiclePhysics'); this.vehicles.contacts(); if (P) lap('vehicleContacts');
    if (!this.solo) { this.peds.step(dt); this.peds.contacts(); } if (P) lap('peds');
    if (!this.warp) { const k = this.tick % 10; this.env.warm(p.x, p.z); if (this.traffic.enabled !== false) this.traffic.tend(p.x, p.z, k); if (this.peds.enabled !== false) this.peds.tend(p.x, p.z, k); if (k === 3) this.cleanup(); this.net.repair(6); }
    else { this.peds.hash.build(S.peds); if (this.traffic.enabled !== false) this.traffic.populate(p.x, p.z); if (this.peds.enabled !== false) this.peds.populate(p.x, p.z); this.cleanup(); this.net.repair(60); this.warp--; } if (P) lap('population');
    if (!this.solo) { this.loops.step(dt, input); this.street.step(dt); this.phone.step(dt); } const J = S.projectiles; for (let i = J.length - 1; i >= 0; i--) if ((J[i].life -= dt) <= 0) { J[i] = J[J.length - 1]; J.length--; } if (P) lap('loops');
  }
  cleanup() { // abandoned and wrecked cars go when nobody looks
    const V = this.vehicles.list, p = this.state.player; for (let i = V.length - 1; i >= 0; i--) { const v = V[i]; if (v._mode !== LOOSE || v.driver || v._mission || v._cop || v === this.playerVehicle || this.solo && v === this.lastCar) continue; const d = dist(v.x, v.z, p.x, p.z); if (d > 260 || v._sunk && d > 30 || (d > 110 && !this.visible(v.x, v.z, d, 260) && (v.wreck || v._abandon !== undefined || (v._left && this.t - v._left > 60))) || (d > 32 && v._abandon !== undefined && this.t - v._abandon > 45 && !this.visible(v.x, v.z, d, 260))) this.vehicles.remove(v); }
    const L = this.peds.list; for (let i = L.length - 1; i >= 0; i--) { const q = L[i]; if (q.kind === 'civ' || q._keep || q.kind === 'cop') continue; if (dist(q.x, q.z, p.x, p.z) > 260) this.peds.removeIdx(i); }
  }

  serialize() {
    const S = this.state, P = S.protagonists.map((p) => ({ id: p.id, x: p.x, y: p.y, z: p.z, heading: p.heading, health: p.health, armor: p.armor, money: p.money, weapons: p.weapons.map((w) => [w.id, w.ammo, w.mag]), outfit: p.outfit.id, notoriety: p.notoriety, away: p._away, park: p._park })), v = this.playerVehicle;
    return { version: 1, seed: this.seed, rng: this.rng.s, time: S.time, day: S.day, weather: S.weather, difficulty: S.difficulty, active: S.protagonists.indexOf(S.player), protagonists: P, car: v ? { type: v.type, color: v.color, health: v.health, heading: v.heading, x: v.x, y: v.y, z: v.z } : null, zones: S.wanted.zones.map((z) => ({ ...z })), stats: { ...S.stats }, feed: S.feed.slice(0, 20).map((f) => ({ ...f })), loops: this.loops.save(), garage: this.garage.save() };
  }
  restore(o) {
    try {
      if (!o || o.version !== 1 || !Array.isArray(o.protagonists) || o.protagonists.length !== 2) return false; const S = this.state; this.loops.abort(null); this.police.clearAll(); const car = this.playerVehicle; if (car) { this.playerVehicle = null; this.vehicles.remove(car); }
      this.player.sw = null; S.cam = null; o.protagonists.forEach((q, i) => { const p = S.protagonists[i]; Object.assign(p, { x: q.x, y: q.y, z: q.z, heading: q.heading, health: Math.max(20, q.health), armor: q.armor, money: q.money, notoriety: q.notoriety, _away: q.away, _park: q.park, vehicle: null, mode: 'foot', slot: 0, mask: false, crouch: false, ai: this.live && i ? 'away' : 'idle', _enter: null, _air: false }); this.player.load(p, q.weapons, q.outfit); });
      S.player = S.protagonists[o.active ? 1 : 0]; S.time = o.time; S.day = o.day; S.weather = o.weather; this.setDifficulty(o.difficulty); this.rng.s = o.rng; Object.assign(S.stats, o.stats); S.feed.length = 0; S.feed.push(...(o.feed ?? [])); S.wanted.zones.push(...o.zones.map((z) => ({ ...z }))); const p = S.player; this.teleport(p.x, p.z, p.heading, p.y); if (o.car) { const v = this.vehicles.create(o.car.type, o.car.x, o.car.z, o.car.heading, o.car.y); v.color = o.car.color; v.health = o.car.health; v._stolen = true; this.player.board(p, v); } this.loops.load(o.loops); this.garage.load(o.garage); return true;
    } catch (e) { this.lastError = e; return false; }
  }
}
export const createSim = (opts) => new Sim(opts);
