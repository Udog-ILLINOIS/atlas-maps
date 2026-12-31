// "Play anywhere": start the game at any point on earth, on the same live tiles the map draws.
// Activities around the player come from the sim (sim/places.js), roads from live/graph.js, tiles from live/tiles.js.
import { h } from '../ui/dom.js';
export const REFRAME = 12000; // metres from the frame's origin: past this the flat frame is no longer true to the ground
const D = Math.PI / 180, num = v => (v || '').split(',').map(s => (s.trim() === '' ? NaN : Number(s)));
const point = v => { const [lon, lat, head] = num(v); return Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 180 && Math.abs(lat) <= 84 ? { lon, lat, heading: Number.isFinite(head) ? head * D : 0 } : null; };
/** ?at=lon,lat,heading(degrees)&from=map&to=lon,lat -> {lon, lat, heading(radians), from, to} or null for the Miami story */
export function parseAt(search) { const q = new URLSearchParams(search), at = point(q.get('at')); return at && { ...at, from: q.get('from') === 'map' ? 'map' : null, to: point(q.get('to')) }; }
export const frameOf = (lon, lat) => [Math.round(lon * 100) / 100, Math.round(lat * 100) / 100];
/** address of the map at the player's spot; `base` is the link in index.html, which the build rewrites */
export function mapHref(base, lon, lat, heading = 0) { return `${base.split(/[?#]/)[0]}?at=${lon.toFixed(6)},${lat.toFixed(6)},${Math.round(((heading / D) % 360 + 360) % 360)}`; }

/** The few seconds between the map and the street: where you are going, how far along it is, and what to do if it fails. */
export class Drop {
  constructor(root) {
    this.t = h('h2', {}, 'Finding the street'); this.s = h('p', {}); this.bar = h('i'); this.row = h('div', { class: 'row' }); this.track = h('span', { class: 'track' }, this.bar);
    this.el = h('section', { class: 'drop', role: 'status', hidden: true }, this.t, this.s, this.track, this.row); root.append(this.el); this.v = 0;
  }
  show(on) { this.el.hidden = !on; }
  progress(v, name, note) { this.el.classList.remove('bad'); this.v = v ? Math.max(this.v, v) : 0; this.bar.style.transform = `scaleX(${this.v})`; this.track.hidden = false; this.row.replaceChildren(); if (name) this.t.textContent = name; if (note !== undefined) this.s.textContent = note; this.show(true); }
  fail(title, text, buttons) { this.el.classList.add('bad'); this.t.textContent = title; this.s.textContent = text; this.track.hidden = true; this.row.replaceChildren(...buttons.map(([label, f], i) => (typeof f === 'string' ? h('a', { class: 'btn' + (i ? '' : ' main'), href: f }, label) : h('button', { class: 'btn' + (i ? '' : ' main'), onclick: f }, label)))); this.show(true); this.row.firstChild?.focus?.({ preventScroll: true }); }
}
/** Asked once, on the first street: without a street photo key the shopfronts are guesses. done(key or '') */
export class KeyCard {
  constructor(root, done) {
    const say = h('small', { role: 'status' }), i = h('input', { class: 'find', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'Paste it here: MLY|...', 'aria-label': 'Street photo key' }), save = () => { const k = i.value.trim(); if (!/^MLY\|\d+\|\w+$/.test(k)) { say.textContent = 'That is not a Mapillary client token. It looks like MLY, a bar, a number, a bar and more letters.'; i.focus(); return; } i.value = ''; done(k); };
    i.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') save(); if (e.key === 'Escape') done(''); }; this.input = i;
    this.el = h('section', { class: 'drop bad', role: 'dialog', 'aria-label': 'See the real shopfronts' }, h('h2', {}, 'See the real shopfronts'), h('p', {}, 'Without street photos, shopfronts and windows here are guesses. A free Mapillary client token shows the real ones. It stays in this browser and is sent only to Mapillary.'), h('p', {}, h('a', { href: 'https://www.mapillary.com/dashboard/developers', target: '_blank', rel: 'noopener' }, 'Get a free token')), h('div', { class: 'finder' }, i, say), h('div', { class: 'row' }, h('button', { class: 'btn main', onclick: save }, 'Show real fronts'), h('button', { class: 'btn', onclick: () => done('') }, 'Play without'))); this.root = root;
  }
  show(on) { if (on === this.el.isConnected) return; if (!on) return this.el.remove(); this.root.append(this.el); this.input.focus({ preventScroll: true }); }
}
/** What to tell the player when a start fails. */
export function explain(e) {
  if (e?.code === 'NO_ROADS') return ['No road here', 'There is no street to drive on within two kilometres. Go back to the map and pick a place with roads.'];
  if (e?.blocked) return ['The live map is blocked here', 'This page is not allowed to load streets from OpenFreeMap, so only the Miami story can run here.'];
  if (e?.code === 'TILES') return ['The street map does not answer', 'OpenFreeMap could not be reached. Check your connection and try again.'];
  return ['The street could not be built', 'Something went wrong while building this place. Try again, or pick another spot on the map.'];
}

/** What a player keeps when the frame moves or the page is opened again: belongings, not places. */
export function pack(sim) {
  const s = sim.state, p = s.player, v = [sim.playerVehicle, sim.lastCar].find(q => q && !q._gone && q.health > 0 && !q._t?.boat); return { v: 1, money: Math.round(p.money), health: p.health, armor: p.armor, weapons: p.weapons.map(w => [w.id, w.ammo, w.mag]), outfit: p.outfit.id, slot: p.slot, time: s.time, weather: s.weather, stars: s.wanted.stars, stats: { ...s.stats }, car: v ? { type: v.type, color: v.color, health: v.health, stolen: !!v._stolen, own: sim.garage?.of(v) ?? -1, upgrades: v.upgrades } : null, garage: sim.garage?.save() };
}
export function unpack(sim, o, { heat = false } = {}) {
  if (o?.v !== 1) return; const s = sim.state, p = s.player; try {
    sim.player.load(p, o.weapons, o.outfit); p.slot = Math.min(o.slot || 0, p.weapons.length - 1); for (const q of s.protagonists) q.money = o.money; p.health = Math.max(30, o.health); p.armor = o.armor; sim.setTime(o.time); sim.setWeather(o.weather); Object.assign(s.stats, o.stats);
    if (o.garage && sim.garage) sim.garage.load(o.garage);
    if (o.car && sim.playerVehicle && sim.putCar(o.car)) { const n = sim.playerVehicle; n._stolen = o.car.stolen !== false; const c = sim.garage?.cars[o.car.own]; if (c) c.v = n; } // the same car as in the garage, not a second one
    if (heat && o.stars) sim.police.setStars(o.stars);
  } catch (e) { console.warn('belongings', e); }
}
