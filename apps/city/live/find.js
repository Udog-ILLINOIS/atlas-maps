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
/** Kept in the game for when the search service does not answer: name, country, longitude, latitude. */
const KNOWN = `Eiffel Tower,Paris,2.2945,48.8584|Paris,France,2.3522,48.8566|London,England,-0.1276,51.5072|Big Ben,London,-0.1246,51.5007|Tower Bridge,London,-0.0754,51.5055|New York,USA,-73.9857,40.7484|Times Square,New York,-73.9855,40.758|Brooklyn Bridge,New York,-73.9969,40.7061|Los Angeles,USA,-118.2437,34.0522|Hollywood,Los Angeles,-118.3287,34.0928|San Francisco,USA,-122.4194,37.7749|Golden Gate Bridge,San Francisco,-122.4783,37.8199|Las Vegas,USA,-115.1728,36.1147|Chicago,USA,-87.6298,41.8781|Wrigley Field,Chicago,-87.6553,41.9484|Miami Beach,USA,-80.1300,25.7907|Washington,USA,-77.0365,38.8977|Boston,USA,-71.0589,42.3601|Seattle,USA,-122.3321,47.6062|New Orleans,USA,-90.0715,29.9511|Toronto,Canada,-79.3832,43.6532|Mexico City,Mexico,-99.1332,19.4326|Rio de Janeiro,Brazil,-43.1822,-22.9711|Buenos Aires,Argentina,-58.3816,-34.6037|Tokyo,Japan,139.7671,35.6812|Shibuya,Tokyo,139.7005,35.6595|Kyoto,Japan,135.7681,35.0116|Seoul,South Korea,126.978,37.5665|Hong Kong,China,114.1694,22.3193|Singapore,Singapore,103.8545,1.2868|Sydney,Australia,151.2093,-33.8688|Mumbai,India,72.8777,19.076|Dubai,Emirates,55.2744,25.1972|Cairo,Egypt,31.2357,30.0444|Cape Town,South Africa,18.4241,-33.9249|Istanbul,Turkey,28.9784,41.0082|Athens,Greece,23.7275,37.9838|Rome,Italy,12.4964,41.9028|Colosseum,Rome,12.4922,41.8902|Berlin,Germany,13.4050,52.5200|Brandenburg Gate,Berlin,13.3777,52.5163|Vienna,Austria,16.3738,48.2082|Zurich,Switzerland,8.5417,47.3769|Amsterdam,Netherlands,4.9041,52.3676|Madrid,Spain,-3.7038,40.4168|Barcelona,Spain,2.1734,41.3851|Lisbon,Portugal,-9.1393,38.7223|Stockholm,Sweden,18.0686,59.3293`.split('|').map(l => l.split(','));
export const known = q => { const w = q.toLowerCase().split(/[\s,]+/).filter(Boolean); return w.length ? KNOWN.filter(k => w.every(x => `${k[0]} ${k[1]}`.toLowerCase().includes(x))).slice(0, 6).map(k => ({ title: k[0], subtitle: k[1], lonlat: [+k[2], +k[3]] })) : []; };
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
    try { const r = await search(q, this.api.at(), c.signal); if (c !== this.ctl) return; this.done = q; this.show(r, r.length ? '' : 'Nothing found. Check the spelling, or add the city.'); if (first && r[0]) this.choose(r[0]); } catch { if (c !== this.ctl) return; const r = known(q); this.done = q; this.show(r, r.length ? 'Search does not answer. These places are built in.' : 'Search does not answer. Try a big city, type coordinates such as 48.8584, 2.2945, or tap the map.'); if (first && r[0]) this.choose(r[0]); } finally { clearTimeout(t); }
  }
  async near(t, re) { this.inp.value = ''; this.ctl?.abort(); this.ctl = null; this.say('Looking around you'); try { const r = nearest(await this.api.pois(), re, this.api.at()); this.show(r, r.length ? '' : `No ${t.toLowerCase()} on the map near you.`); const go = r.find(x => x.d > HERE); if (go) this.choose(go, true); else if (r[0]) this.say('You are already there.'); } catch { this.show([], 'The street map does not answer. Try again in a moment.'); } }
  say(t) { this.msg.textContent = t; }
  show(r, t) { this.res = r; this.say(t); const at = this.api.at(); this.list.replaceChildren(...r.map(x => h('button', { class: 'placehit', role: 'listitem', onclick: () => this.choose(x) }, h('b', {}, x.title), h('small', {}, [x.subtitle, fmtDist(haversine(at, x.lonlat), settings.units)].filter(Boolean).join(', '))))); }
  choose(x, keep) {
    if (haversine(this.api.at(), x.lonlat) <= HERE) { this.say('You are already there.'); return; } if (!keep) { this.show([], ''); this.inp.value = x.title; this.done = x.title; } this.inp.blur(); this.api.pick(x); }
}
