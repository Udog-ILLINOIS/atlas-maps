// The part of a place card that is looked up: a picture, two sentences, and the facts mappers and Wikidata hold. Only for the place that is open, only with the live map.
import { h, ic, store } from './util.js';
export const WHAT = 'Opening a place asks OpenStreetMap, Overture Maps and Wikimedia about it. They see which place it is, and nothing else about you beyond what any web page sees.';
const mod = () => import('../../city/live/details/index.js');
const TYPE = { n: 'n', w: 'w', r: 'r' };
/** OpenStreetMap id behind a label of the live tiles (they carry id * 10 + type) or a search result */
export const osmId = p => { if (typeof p.osm === 'string') return p.osm; const m = /^osm([NWR])(\d+)$/.exec(p.id || ''); if (m) return TYPE[m[1].toLowerCase()] + m[2]; return null; };
export const fromTile = id => { const t = { 1: 'n', 2: 'w', 3: 'r' }[id % 10]; return t && id > 10 ? t + Math.floor(id / 10) : null; };
const FT = 3.28084, cap = s => s && s[0].toUpperCase() + s.slice(1), feet = m => `${Math.round(m * FT).toLocaleString('en-US')} ft`, nice = s => cap(String(s).replace(/_/g, ' ')), many = s => String(s).split(/[;,]\s*/).slice(0, 3).join(', ');
const DAY = { Mo: 'Mon', Tu: 'Tue', We: 'Wed', Th: 'Thu', Fr: 'Fri', Sa: 'Sat', Su: 'Sun', PH: 'Holidays' };
export const hours = s => s === '24/7' ? ['Open all day, every day'] : String(s).split(/;\s*/).slice(0, 5).map(q => q.replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH)\b/g, d => DAY[d]).replace(/\boff\b/g, 'closed').replace(/,(?=\S)/g, ', '));
const web = u => { try { const v = new URL(u); return /^https?:$/.test(v.protocol) ? v : null; } catch { return null; } };
const link = (u, t) => h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, t);
/** label, value pairs worth showing */
export function table(f) {
  const o = [], c = f.conf || {}, put = (k, v) => { if (v) o.push([k, v]); };
  if (f.year && c.year >= .5) put(f.year < 1000 ? 'Dates from' : c.year >= .6 ? 'Built' : 'Since', f.year < 0 ? `${-f.year} BC` : String(f.year)); put('Height', f.height > 1 && feet(f.height)); put('Floors', f.floors > 0 && String(Math.round(f.floors))); put('Architect', f.architect && !/^(unknown|anonymous)/i.test(f.architect) && many(f.architect)); put('Artist', f.artist && many(f.artist)); put('Style', f.style && nice(many(f.style))); put('Material', f.material && nice(many(f.material)));
  put('Capacity', f.capacity > 9 && Math.round(f.capacity).toLocaleString('en-US')); put('Sport', f.sport && nice(f.sport.join(', '))); put('Surface', f.surface && nice(f.surface)); put('Food', f.cuisine && nice(f.cuisine.slice(0, 3).join(', '))); put('Elevation', f.elevation && /peak|hill|mountain|volcano|natural/.test(f.kind + (f.category || '')) && feet(f.elevation)); put('Run by', f.operator && f.operator !== f.name && f.operator); put('Wheelchair', { yes: 'Yes', limited: 'Partly', no: 'No' }[f.wheelchair]); return o;
}
export class Details {
  constructor(app) { this.app = app; this.on = store.get('details', true); }
  stop() { this.ctl?.abort(); this.ctl = null; clearTimeout(this.t); }
  /** may this place be looked up at all? */
  able(p) { return this.on && this.app.mode === 'live' && !p.dropped && p.title && (p.kind === 'poi' || p.kind === 'place'); }
  async show(p, box, have = {}) {
    this.stop(); if (!this.able(p)) return; const ctl = this.ctl = new AbortController(), what = { name: p.title.replace(/^▲ /, ''), osm: osmId(p), lon: p.lonlat[0], lat: p.lonlat[1], kind: String(p.cat || p.what || p.subtitle || '').replace(/_/g, ' ') };
    const go = async again => { try { const m = await mod(), f = await m.cardFor(what, { signal: ctl.signal, onpart: q => { if (this.ctl === ctl) this.draw(box, q, have, m.sourcesOf(q)); } }); if (this.ctl === ctl && f?.partial && again) this.t = setTimeout(() => go(false), 25000); } catch { /* closed meanwhile */ } }; await go(true);
  }
  draw(box, f, have, sources) {
    const o = []; const P = f.picture, text = f.text || (f.description && cap(f.description)); if (P) { const img = h('img', { alt: '', decoding: 'async', referrerpolicy: 'no-referrer' }); img.onerror = () => img.parentNode?.remove(); img.src = P.src; o.push(h('figure', {}, img, h('figcaption', {}, link(P.page, `Photo: ${P.author}`), ', ', P.licenceUrl ? link(P.licenceUrl, P.licence) : P.licence))); }
    if (text) o.push(h('p', { class: 'about' }, text)); const rows = []; if (f.hours) rows.push(['clock', h('span', {}, hours(f.hours).map((l, i) => i ? h('div', {}, l) : l))]); if (f.address && !have.address) rows.push(['pin', f.address]); if (f.phone && !have.phone) rows.push(['phone', h('a', { href: 'tel:' + String(f.phone).split(';')[0].replace(/[^+\d]/g, '') }, String(f.phone).split(';')[0])]); const w = f.website && web(f.website); if (w && !have.website) rows.push(['web', link(w.href, w.host.replace(/^www\./, '') + (w.pathname.length > 1 && w.pathname.length < 22 ? w.pathname.replace(/\/$/, '') : ''))]);
    if (rows.length) o.push(h('ul', { class: 'facts' }, rows.map(([i, t]) => h('li', {}, ic(i, 20), typeof t === 'string' ? h('span', {}, t) : t)))); const T = table(f); if (T.length) o.push(h('dl', {}, T.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))); if (o.length && sources.length) o.push(h('p', { class: 'from' }, 'From ', sources.flatMap(([t, u], i) => [i ? ', ' : '', link(u, t)]))); box.replaceChildren(...o.flat());
  }
}
