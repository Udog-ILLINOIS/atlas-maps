// Search and travel from the game's own map: any place on earth by name, or the nearest restaurant, petrol station and so on.
// Names come from Photon (OpenStreetMap data): asked after a pause in typing, from three letters on, one request at a time, answers kept.
// It gets the text and a position rounded to about 10 km, nothing else. "Nearest" uses the tiles already loaded: nothing leaves the device.
import { h } from '../ui/dom.js';
import { PHOTON, fromPhoton, parsePoint } from '../../maps/world.js';
import { haversine } from '../../../core/geo.js';
import { fmtDist } from '../ui/nav.js';
import { settings } from '../ui/settings.js';
export const NEAR = [['Restaurants', /restaurant|fast_food|food_court|pizza/], ['Coffee', /cafe|coffee/], ['Gas', /fuel/], ['Groceries', /supermarket|grocery|convenience/], ['Hotels', /hotel|hostel|motel|lodging/], ['Parks', /(^|_)park$/], ['Hospitals', /hospital/]];
export const nearest = (pois, re, at, n = 5) => pois.filter(p => re.test(p.cat)).map(p => ({ title: p.name || 'Unnamed place', lonlat: [p.lon, p.lat], d: haversine(at, [p.lon, p.lat]) })).sort((a, b) => a.d - b.d).filter((p, i, L) => !L.slice(0, i).some(q => q.title === p.title && haversine(q.lonlat, p.lonlat) < 60)).slice(0, n);
const HERE = 40; // metres: closer than this the GPS would call it reached at once
const cache = new Map();
export async function search(q, at, signal) {
  const pt = parsePoint(q); if (pt) return [{ title: `${pt[1].toFixed(5)}, ${pt[0].toFixed(5)}`, subtitle: 'Coordinates', lonlat: pt }]; const la = Math.round(at[1] * 10) / 10, lo = Math.round(at[0] * 10) / 10, k = `${q.toLowerCase()}|${la}|${lo}`; if (cache.has(k)) return cache.get(k);
  const u = new URL(PHOTON); for (const [a, b] of [['q', q], ['limit', 6], ['lang', 'en'], ['lat', la], ['lon', lo]]) u.searchParams.set(a, b);
  const r = await fetch(u, { signal, credentials: 'omit' }); if (!r.ok) throw new Error('HTTP ' + r.status); const o = ((await r.json()).features || []).map(fromPhoton).filter(Boolean); cache.set(k, o); if (cache.size > 100) cache.delete(cache.keys().next().value); return o;
}
export class Finder {
  constructor(api) { // api: {at() -> [lon,lat], pois() -> Promise, pick({title, lonlat})}
    this.api = api; this.list = h('div', { class: 'found', role: 'list' }); this.msg = h('p', { class: 'findmsg', role: 'status' });
    this.inp = h('input', { type: 'search', class: 'find', placeholder: 'Search the world', 'aria-label': 'Search the world', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search', maxlength: 120 });
    this.inp.addEventListener('input', () => { clearTimeout(this.t); this.ctl?.abort(); const q = this.inp.value.trim(); if (!q) return this.show([], ''); if (q.length > 2 || parsePoint(q)) this.t = setTimeout(() => this.run(q), 400); });
    this.inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); if (this.res?.length && this.done === this.inp.value.trim()) this.choose(this.res[0]); else { clearTimeout(this.t); if (this.inp.value.trim()) this.run(this.inp.value.trim(), true); } } if (e.key === 'Escape') { if (this.inp.value) { this.inp.value = ''; this.show([], ''); } else this.inp.blur(); } });
    this.chips = h('div', { class: 'chips', 'aria-label': 'Nearest' }, NEAR.map(([t, re]) => h('button', { class: 'chip', onclick: () => this.near(t, re) }, t))); this.el = h('div', { class: 'finder' }, this.inp, this.chips, this.msg);
  }
  async run(q, first) {
    this.ctl?.abort(); const c = this.ctl = new AbortController(), t = setTimeout(() => c.abort(), 9000); this.say('Searching');
    try { const r = await search(q, this.api.at(), c.signal); if (c !== this.ctl) return; this.done = q; this.show(r, r.length ? '' : 'Nothing found. Check the spelling, or add the city.'); if (first && r[0]) this.choose(r[0]); } catch { if (c === this.ctl) this.show([], 'Search does not answer. Type coordinates such as 48.8584, 2.2945, or tap the map.'); } finally { clearTimeout(t); }
  }
  async near(t, re) { this.inp.value = ''; this.ctl?.abort(); this.ctl = null; this.say('Looking around you'); try { const r = nearest(await this.api.pois(), re, this.api.at()); this.show(r, r.length ? '' : `No ${t.toLowerCase()} on the map near you.`); const go = r.find(x => x.d > HERE); if (go) this.choose(go, true); else if (r[0]) this.say('You are already there.'); } catch { this.show([], 'The street map does not answer. Try again in a moment.'); } }
  say(t) { this.msg.textContent = t; }
  show(r, t) { this.res = r; this.say(t); const at = this.api.at(); this.list.replaceChildren(...r.map(x => h('button', { class: 'placehit', role: 'listitem', onclick: () => this.choose(x) }, h('b', {}, x.title), h('small', {}, [x.subtitle, fmtDist(haversine(at, x.lonlat), settings.units)].filter(Boolean).join(', '))))); }
  choose(x, keep) {
    if (haversine(this.api.at(), x.lonlat) <= HERE) { this.say('You are already there.'); return; } if (!keep) { this.show([], ''); this.inp.value = x.title; this.done = x.title; } this.inp.blur(); this.api.pick(x); }
}
