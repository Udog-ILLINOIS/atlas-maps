import { StreetView } from './streetview/index.js';
import { loadFont } from './assets/font.js';
import { AtlasMap, setOrigin, toOv } from './engine/map.js';
import { getBase, loader } from '../../core/load.js';
import { openLive, openPack } from '../../core/source.js';
import { Input } from './engine/input.js';
import { lon2x, lat2y, x2lon, y2lat, clamp } from './engine/camera.js';
import { L } from './engine/style.js';
import { Brain, MIA } from './brain.js';
import { World } from './world.js';
import { Markers, pin } from './ui/markers.js';
import { SearchUI } from './ui/search.js';
import { Directions } from './ui/directions.js';
import { Nav } from './ui/nav.js';
import { Measure, Reach, layers } from './ui/tools.js';
import { $, h, ic, svg, badge, iconFor, dist, hav, coords, copy, toast, short, store } from './ui/util.js';

const CATS = [['Restaurants', 'food', 'restaurant'], ['Coffee', 'coffee', 'coffee'], ['Hotels', 'hotel', 'hotel'], ['Beaches', 'beach', 'beach'], ['Parks', 'palm', 'park'], ['Groceries', 'grocery', 'grocery'], ['Gas', 'gas', 'gas'], ['Museums', 'museum', 'museum']];
// [name, lon, lat, zoom, bearing, pitch]
const HOODS = [['North Side', -87.652, 41.942, 14, 0, 0], ['Wrigley Field', -87.6555, 41.9475, 16.2, -20, 55], ['The Loop', -87.629, 41.8815, 15.3, -18, 58], ['Miami Beach', -80.1325, 25.7805, 15, 0, 0], ['Manhattan', -73.9855, 40.7505, 14.2, 29, 50], ['London', -0.1185, 51.5075, 13.6, 0, 0], ['Paris', 2.3376, 48.8606, 13.8, 0, 0], ['Tokyo', 139.7535, 35.6812, 13.8, 0, 0], ['Whole world', -40, 28, 1.7, 0, 0]];
const START = HOODS[0], FULL = 'https://udog-illinois.github.io/atlas-maps/';
// places that open from a link (#south-beach) but are not in the list
const LINKS = [['South Beach', -80.1325, 25.7805, 15, 0, 0], ['Miami', -80.17, 25.7815, 12.85, 0, 0], ['Downtown', -80.1905, 25.7725, 15.6, -20, 55], ['Brickell', -80.1915, 25.763, 15.7, 20, 58], ['Wynwood', -80.1995, 25.801, 15.2, 0, 0], ['Little Havana', -80.219, 25.7655, 14.9, 0, 0], ['Design District', -80.1925, 25.8128, 15.4, 0, 0], ['Coconut Grove', -80.2425, 25.7285, 14.9, 0, 0], ['Virginia Key', -80.16, 25.745, 14, 0, 0]];
export const MIAMI = [-80.290, 25.700, -80.110, 25.870];
// areas that come with their own tiles; opened only when the view gets there
const PACKS = { miami: { name: 'Miami', bbox: MIAMI, dir: './' }, chicago: { name: 'Chicago', bbox: [-87.75, 41.78, -87.56, 42.055], dir: '../regions/chicago/' } };
const inBox = (p, b, m = 0) => p[0] > b[0] - m && p[0] < b[2] + m && p[1] > b[1] - m && p[1] < b[3] + m;
const slug = s => s.toLowerCase().replace(/[^a-z]+/g, '-');

class App {
  constructor() {
    const q = new URLSearchParams(location.search), flag = k => q.get(k) !== '0'; this.theme = store.get('look', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); if (!['light', 'dark', 'relief'].includes(this.theme)) this.theme = 'light';
    this.map = new AtlasMap($('#map'), { labels: flag('labels'), buildings: flag('buildings'), worker: flag('worker'), aa: flag('aa'), fade: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220 }); this.input = new Input(this.map); this.markers = new Markers(this.map); this.brain = new Brain(flag('worker')); this.q = q;
    this.world = new World(this); this.search = new SearchUI(this); this.dir = new Directions(this); this.nav = new Nav(this); this.measure = new Measure(this); this.reach = new Reach(this); this.trafficHour = new Date().getHours() + (new Date().getMinutes() >= 30 ? .5 : 0); this.stack = []; this.pins = [];
    window.__atlas = { map: this.map, app: this, stats: this.map.stats, version: 1 };
  }
  get mobile() { return innerWidth <= 720; }
  get dark() { return this.theme === 'dark'; }
  w(p) { return { x: lon2x(p[0]), y: lat2y(p[1]) }; }
  // ---------- start
  async start() {
    const bar = (v, d) => { $('#bar').setAttribute('aria-valuenow', Math.round(v)); $('#bar i').style.width = v + '%'; if (d !== undefined) $('#boot-d').textContent = d; }; this.setTheme(this.theme); this.wire(); this.home(); this.pads(); bar(8, 'Lettering');
    const font = loadFont().catch(() => { }); const t0 = performance.now(); await font; this.map.placeNow = true; bar(20, 'Tile index');
    const m = this.map; const at = this.fromAt(); this.jump(this.fromHash() || at || START, true); if (at) this.pins.push(this.markers.add(pin('', 'on', 'You were here'), [at[1], at[2]])); m.clampCam(); m.need = true; this.warm();
    await this.sources(bar); let total = 0; const off = m.on('tile', () => { const p = m.pending; total = Math.max(total, p, 1); bar(30 + 70 * (1 - p / total), `Map tiles, ${total - p} of ${total}`); });
    // the map is usable as soon as anything covers the view, even a coarse stand-in
    const wait = () => { if (m.firstPaint && (!m.pending || performance.now() - m.firstPaint > 250)) { off(); bar(100, ''); this.booted(); this.bootMs = performance.now() - t0; } else if (m.stats.tilesFailed >= 3 && !m.stats.tilesLoaded) { off(); this.fail(new Error('map tiles do not answer')); } else requestAnimationFrame(wait); }; requestAnimationFrame(wait);
    m.on('frame', () => { this.engines(); this.credit(); this.playLink(); this.beyond(); }); addEventListener('online', () => { m.retry(); if (this.mode !== 'live' && this.q.get('src') !== 'local') this.sources().catch(() => { }); });
  }
  /** the live planet if this page may reach it, else the tiles that came with the page */
  async sources(bar) {
    const m = this.map, want = this.q.get('src'), dir = d => new URL(d, getBase()).href, pack = (id, o = {}) => { const p = PACKS[id]; return { id, name: p.name, bbox: p.bbox, open: () => openPack(id, dir(p.dir), { bbox: p.bbox }), ...o }; };
    if (want !== 'local') try { bar?.(20, 'Asking OpenFreeMap for the current map'); const live = await openLive({ url: this.q.get('tilejson') || undefined }); this.mode = 'live'; m.setSources(live, [pack('miami', { from: 12 })]); this.credit(); return; } catch (e) { this.liveError = e; if (want === 'live') throw e; }
    bar?.(20, 'Opening the map that came with this page'); this.mode = 'local'; const world = await openPack('world', dir('../world/')); m.setSources(world, [pack('chicago', { from: 8.4 }), pack('miami', { from: 8.4 })]); this.credit();
  }
  /** credits follow what is on screen: each source is named while its tiles are drawn */
  credit() {
    const own = this.map.regions.some(r => r.on && r.src), base = this.mode === 'live', key = `${base}${own}`; if (key === this.creditKey) return; this.creditKey = key; const a = (t, u) => h('a', { href: u, target: '_blank', rel: 'noopener' }, t), OSM = 'https://www.openstreetmap.org/copyright', o = [];
    if (base) o.push(a('OpenFreeMap', 'https://openfreemap.org'), ' ', a('© OpenMapTiles', 'https://www.openmaptiles.org/'), ' Data from ', a('OpenStreetMap', OSM)); else o.push('© ', a('OpenStreetMap', OSM), ' contributors');
    if (own || !base) o.push(', ', a('Overture Maps Foundation', 'https://overturemaps.org/')); if (!base) o.push(', ', a('Natural Earth', 'https://www.naturalearthdata.com/')); $('#attr').replaceChildren(...o);
  }
  get inMiami() { const c = this.map.cam, p = c.lngLat; return c.zoom > 9.5 && inBox(p, MIAMI, .05); }
  /** Miami's own search and routing engines load the first time the view is there, and never otherwise */
  engines() { if (!this.inMiami || this.asked) return; this.asked = true; this.needSearch(); this.needRouter(); }
  /** Miami has its own engine; anywhere else the route is worked out here from the live street tiles */
  own(pts) { return pts.every(p => inBox(p, MIAMI)); }
  async route(channel, a, live) {
    const B = this.brain, own = this.own([a.from, a.to, ...(a.opts?.vias || [])]); if (own) return channel ? B.latest(channel, 'route', a) : B.call('route', a);
    const pk = PACKS.chicago, saved = this.mode !== 'live' && [a.from, a.to, ...(a.opts?.vias || [])].every(p => inBox(p, pk.bbox)); if (this.mode !== 'live' && !saved) { if (channel) B.drop(channel); return { error: { code: 'NO_ROADS', message: '' } }; }
    const q = { ...a, tiles: saved ? { pack: new URL(pk.dir, getBase()).href } : { tpl: this.map.base.tpl }, live }; return channel ? B.latest(channel, 'routeAnywhere', q) : B.call('routeAnywhere', q);
  }
  /** names that came with the page, for when no search service can be reached */
  async loadPlaces() { if (this.mode === 'live') return []; const L = await Promise.all(['../world/', '../regions/chicago/'].map(d => loader(new URL(d, getBase()).href).loadJSON('places.json').catch(() => []))); return L.flat(); }
  needSearch() { return this.sP ??= this.brain.call('loadSearch').then(r => { this.searchReady = true; this.searchLoadMs = r.ms; this.categories = r.categories; this.onSearch?.(); }, e => { this.searchError = e; this.sP = null; }); }
  needRouter() { return this.rP ??= this.brain.call('loadRouter').then(ms => { this.routerLoadMs = ms; this.routerReady = true; }, e => { this.routerError = e; this.rP = null; }); }
  booted() { this.street ??= new StreetView(this); $('#boot').classList.add('gone'); setTimeout(() => $('#boot').hidden = true, 400); this.ready = true; }
  fail(e) { const b = $('#boot'); b.hidden = false; b.classList.remove('gone'); b.classList.add('bad'); $('#boot-t').textContent = /WebGL2/.test(e.message) ? 'This browser cannot draw the map' : 'The map data did not load'; $('#bar').hidden = true; $('#boot-d').replaceChildren(/WebGL2/.test(e.message) ? 'Atlas Maps needs WebGL2. Turn on hardware acceleration in your browser settings, or open this page in a current browser.' : `Check your connection, then try again. (${e.message})`, h('button', { class: 'btn hot', style: 'margin-top:12px', onclick: () => location.reload() }, 'Try again')); }
  /** make glyphs in small idle slices so that the first label pass never blocks */
  warm() { const s = ' ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789&.\'-,/()’éíóñ'; let i = 0; const step = () => { const t = performance.now(); while (i < s.length * 2 && performance.now() - t < 6) { this.map.glyphs.get(i % 2, s[i >> 1]); i++; } if (i < s.length * 2) setTimeout(step, 0); }; step(); }
  /** ?at=lon,lat,heading,zoom: coming back from the game, or a shared spot */
  fromAt() { const v = (this.q.get('at') || '').split(',').map(Number); return v.length > 1 && v.slice(0, 2).every(Number.isFinite) && Math.abs(v[0]) <= 180 && Math.abs(v[1]) <= 85 ? ['Here', v[0], v[1], clamp(v[3] || 16.4, 1, 20), 0, 0] : null; }
  fromHash() { const k = location.hash.slice(1); return [...HOODS, ...LINKS].find(x => slug(x[0]) === k); }
  jump(q, now) { const to = { ...this.w([q[1], q[2]]), zoom: q[3] - (this.mobile ? .6 : 0), bearing: q[4], pitch: q[5] }; if (now) Object.assign(this.map.cam, to); else this.input.fly(to); }
  pads() { const c = this.map.cam; c.pad = this.mobile ? { l: 0, r: 0, t: 0, b: 128 } : innerWidth > 900 ? { l: 400, r: 0, t: 0, b: 0 } : { l: 0, r: 0, t: 0, b: 0 }; this.map.resize(); this.keep(); }
  /** names keep out from under the buttons, the scale, the credit line and (on wide screens) the panel */
  keep() {
    const o = this.map.canvas.getBoundingClientRect(), L = ['#ctl', '#scale', '#attr', ...(innerWidth > 900 ? ['#panel'] : [])].map(q => $(q)?.getBoundingClientRect()).filter(r => r?.width && r.height).map(r => [r.left - o.left - 2, r.top - o.top - 2, r.right - o.left + 2, r.bottom - o.top + 2]), k = L.flat().map(Math.round).join();
    if (k === this.keepK) return; this.keepK = k; this.map.labels.block = L; this.map.placeNow = this.map.need = true;
  }
  fit(pts, o = {}) {
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0; for (const p of pts) { const w = this.w(p); x0 = Math.min(x0, w.x); x1 = Math.max(x1, w.x); y0 = Math.min(y0, w.y); y1 = Math.max(y1, w.y); } const c = this.map.cam, nav = this.nav.on; const extra = this.mobile && !nav ? Math.max(0, Math.min(innerHeight * .5, this.sheetPx || 0) - c.pad.b) : 0;
    const side = 34; // the map buttons on the right cover up to 60 px: keep pins clear of them
    const w = c.w - c.pad.l - c.pad.r - 110 - side, hh = c.h - c.pad.t - c.pad.b - extra - 130, z = Math.log2(Math.min(w / Math.max(1e-9, x1 - x0), Math.max(120, hh) / Math.max(1e-9, y1 - y0)) / 512), zoom = clamp(z, this.map.minZoom, o.max || 16.5); return this.input.fly({ x: (x0 + x1) / 2 + side / 2 / (512 * 2 ** zoom), y: (y0 + y1) / 2 + extra / 2 / (512 * 2 ** zoom), zoom, pitch: 0, bearing: 0, ...o });
  }
  setTheme(t) { this.theme = t; document.body.dataset.theme = t; this.map.setTheme(t); store.set('look', t); document.querySelector('meta[name=theme-color]').content = { light: '#93d8dc', dark: '#141627', relief: '#2f98a8' }[t]; }
  // ---------- panel
  panel(name, el, { bar = true, snap = 'half', keep } = {}) { this.view = name; $('#searchbar').hidden = !bar; $('#mark').hidden = this.mobile ? name !== 'home' : !bar; if (this.search.box.parentNode !== $('#panel')) $('#view').before(this.search.box); this.search.close(); const v = $('#view'), st = v.scrollTop; v.replaceChildren(el); v.scrollTop = keep ? st : 0; $('#back').hidden = name === 'home'; $('#dirbtn').hidden = false; this.sheet(snap); }
  clear() { if (this.nav.on) this.nav.end(); this.dir.open && this.dir.close(); this.measure.on && this.measure.stop(); this.reach.on && this.reach.stop(); this.dropPins(); }
  dropPins() { for (const p of this.pins) p.remove(); this.pins = []; }
  home() {
    this.clear(); $('#q').value = ''; $('#clear').hidden = true;
    const rec = store.get('recent', []).slice(0, 3); this.panel('home', h('div', {}, h('div', { class: 'cats' }, CATS.map(([t, i, c]) => h('button', { onclick: () => this.category(t, i, c), 'data-cat': c }, badge(i, this.dark), t))), rec.length ? h('div', {}, h('h2', { class: 'sec' }, 'Recent'), rec.map(r => h('button', { class: 'row', onclick: () => this.place(this.toPlace(r), { fly: true }) }, badge(this.search.icon(r), this.dark, 19), h('span', {}, h('b', {}, short(r.title)), h('small', {}, short(r.subtitle || '')))))) : null, h('h2', { class: 'sec' }, 'Go to'), h('div', { class: 'hoods' }, HOODS.map(q => h('button', { onclick: () => { this.jump(q); if (this.mobile) this.sheet('peek'); } }, q[0])))), { snap: 'peek' });
  }
  sheet(s) { this.snap = s; if (!this.mobile) return; const H = innerHeight - 56, px = s === 'peek' ? (this.view === 'measure' ? 176 : 128) : s === 'half' ? Math.round(innerHeight * .5) : H; this.sheetPx = Math.min(px, H); document.documentElement.style.setProperty('--sheet', this.sheetPx + 'px'); }
  toPlace(r) { return { ...r, title: short(r.title || r.name || 'Dropped pin'), subtitle: short(r.subtitle || ''), lonlat: r.lonlat }; }
  precision(p) { return { rooftop: 'exact address', interpolated: 'estimated from nearby numbers', range_interpolated: 'estimated from nearby numbers', street: 'street, not an exact address', geometric_center: 'centre of the street', approximate: 'approximate area' }[String(p).toLowerCase()] || String(p).replace(/_/g, ' ').toLowerCase(); }
  async nameAt(p) { let r = null; if (!inBox(p, MIAMI)) { const n = this.world.nameAt(p); return { title: n ? `Near ${short(n.near)}` : coords(p), subtitle: n ? coords(p) : 'Dropped pin', lonlat: p, dropped: true }; } try { if (this.searchReady) r = await this.brain.call('reverse', { at: p }); } catch { } if (Array.isArray(r)) r = r[0]; if (!r) { const s = await this.brain.call('snap', { at: p, mode: 'car' }).catch(() => null); return { title: s?.name ? `Near ${short(s.name)}` : coords(p), subtitle: coords(p), lonlat: p, dropped: true }; } const t = this.toPlace(r), off = r.lonlat ? hav(p, r.lonlat) : 0; // the pin is the pressed point, never the found address: say how far apart they are
    if (off > 1000) return { title: 'Dropped pin', subtitle: t.title, lonlat: p, dropped: true, found: r, off };
    return { ...t, title: off > 60 ? `Near ${t.title}` : t.title, lonlat: p, dropped: true, found: r, off }; }
  place(p, { fly, pin: withPin = true, from } = {}) {
    if (this.dir.open || this.measure.on || this.reach.on) this.clear(); this.dropPins(); this.cur = p; if (withPin) this.pins.push(this.markers.add(pin('', 'on', p.title), p.lonlat, p.dropped ? { ondrop: async q => this.place(await this.nameAt(q)) } : {})); $('#q').value = p.dropped ? '' : p.title; $('#clear').hidden = !$('#q').value; if (fly && p.extent && p.kind !== 'poi' && p.kind !== 'address') this.fit([[p.extent[0], p.extent[1]], [p.extent[2], p.extent[3]]]); else if (fly) this.input.fly({ ...this.w(p.lonlat), zoom: clamp(p.kind === 'place' ? 14.2 : p.kind === 'street' ? 15 : 16.3, 0, 22), pitch: this.map.cam.pitch });
    const d = p.details || {}, facts = []; const cat = p.cat ? String(p.cat).replace(/_/g, ' ') : ''; if (d.address || (p.kind !== 'address' && p.subtitle && !p.dropped)) facts.push(['pin', short(d.address || p.subtitle)]); const near = p.found?.nearby?.intersection; if (near) facts.push(['route', h('span', {}, short(near.title), h('small', {}, 'Nearest corner'))]); const tel = d.phone || d.phones?.[0], web = d.website || d.websites?.[0]; if (tel) facts.push(['phone', h('a', { href: 'tel:' + String(tel).replace(/[^+\d]/g, '') }, tel)]); if (web && /^https?:/.test(web)) facts.push(['web', h('a', { href: web, target: '_blank', rel: 'noopener' }, web.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))]); facts.push(['locate', h('span', { class: 'num' }, coords(p.lonlat), p.dropped ? h('small', {}, p.found?.kind === 'address' ? `Your pin, ${dist(p.off)} from this address${/interp/i.test(p.precision) ? ', whose own position is estimated' : ''}` : 'Your pin') : p.precision && p.kind === 'address' ? h('small', {}, `Position: ${this.precision(p.precision)}`) : null)]);
    const back = this.list && from === 'list'; this.fromList = back; const icon = p.kind === 'poi' ? iconFor(p.cat, p.icon) : p.kind ? this.search.icon(p) : 'pin';
    this.panel('place', h('div', { class: 'pad place' }, h('div', { style: 'display:flex;gap:12px;align-items:flex-start' }, h('div', { style: 'flex:1' }, h('h2', {}, p.title), h('p', { class: 'sub' }, p.dropped ? p.subtitle || 'Dropped pin' : cat ? cat[0].toUpperCase() + cat.slice(1) : p.kind === 'address' ? p.subtitle || 'Address' : p.subtitle || '')), badge(icon, this.dark, 21)), h('div', { class: 'acts' }, h('button', { class: 'btn hot', id: 'p-dir', onclick: () => this.directions({ to: p }) }, ic('route', 19), 'Directions'), h('button', { class: 'btn', onclick: () => this.directions({ from: p }) }, 'Start here'), this.playBtn(p.lonlat, 'Play here'), h('button', { class: 'btn', 'aria-label': 'Copy coordinates', title: 'Copy coordinates', onclick: () => this.copyAt(p.lonlat) }, ic('copy', 18)), h('button', { class: 'btn', 'aria-label': 'How far can I drive from here?', title: 'How far can I drive from here?', onclick: () => this.tool('reach', p.lonlat) }, ic('reach', 18))), h('ul', { class: 'facts' }, facts.map(([i, t]) => h('li', {}, ic(i, 20), typeof t === 'string' ? h('span', {}, t) : t)))), { snap: 'half' });
  }
  async copyAt(p) { toast(await copy(coords(p)) ? `Copied ${coords(p)}` : `Your browser blocked copying: ${coords(p)}`); }
  // ---------- the game: same streets, played from the seat of a car
  /** address of the game at a point; null where there is no game in this build or no street data to play on */
  playAt(p, to) { const href = $('#city-link').getAttribute('href'); if (!href || href === '#' || !(this.mode === 'live' || inBox(p, MIAMI) || this.map.regions.some(r => r.id !== 'miami' && r.bbox && inBox(p, r.bbox)))) return null; const f = q => `${q[0].toFixed(6)},${q[1].toFixed(6)}`; return `${href}?at=${f(p)},${Math.round((this.map.cam.bearing + 360) % 360)}&from=map${to ? `&to=${f(to)}` : ''}`; }
  playBtn(p, text, to) { const u = this.playAt(p, to); return u && h('a', { class: 'btn play', href: u }, ic('car', 19), text); }
  /** hosted copy without a connection: past the detail that came with it, say so once, calmly, with a way on */
  beyond() {
    const e = $('#beyond'), c = this.map.cam, p = c.lngLat, on = this.mode === 'local' && c.zoom > 8.6 && !this.nav.on && !this.map.regions.some(r => inBox(p, r.bbox)); if (on === !e.hidden) return; e.hidden = !on;
    if (on) { const a = h('a', { href: FULL, target: '_blank', rel: 'noopener' }, 'Open the full street map'); a.addEventListener('pointerdown', () => { const q = this.map.cam.lngLat; a.href = `${FULL}?at=${q[0].toFixed(5)},${q[1].toFixed(5)},0,${this.map.cam.zoom.toFixed(1)}`; }); e.replaceChildren(h('span', {}, 'Streets here are not saved in this copy.'), ' ', a); }
  }
  playLink() { const a = $('#city-link'), here = this.mode && this.playAt(this.map.cam.lngLat); a.hidden = !here; }
  directions(o = {}) { const from = o.from, to = o.to; this.clear(); $('#q').value = ''; this.dir.show({ stops: [from || null, to || null] }); }
  async category(t, icon, cat) {
    $('#q').value = t; $('#clear').hidden = false; if (!this.inMiami) return this.near(t, icon); if (!this.searchReady) { this.panel('list', h('p', { class: 'note' }, 'Search is still loading.')); await this.waitSearch(); } const c = this.map.cam; let r = await this.brain.call('nearby', { cat, at: c.lngLat, limit: 80 }).catch(() => []); if (r) r = r.map(x => [(x.details?.rank ?? 900) / 500 + hav(x.lonlat, c.lngLat) / 2500, x]).sort((a, b) => a[0] - b[0]).slice(0, 20).map(x => x[1]); if (!r?.length) r = (await this.brain.call('search', { q: t, near: c.lngLat, limit: 30 })).r; this.results(t, r, icon); }
  /** a category anywhere: what the street-level tiles around the middle of the view hold */
  async near(t, icon) {
    const m = this.map, c = m.cam; this.panel('list', h('p', { class: 'note' }, `Looking for ${t.toLowerCase()} on the map`)); if (c.zoom < 13.6) await this.input.fly({ x: c.x, y: c.y, zoom: 14.2 }); const t0 = performance.now(); await new Promise(ok => { const w = () => m.settled || performance.now() - t0 > 8000 ? ok() : setTimeout(w, 80); setTimeout(w, 200); }); if ($('#q').value !== t) return;
    const r = this.world.category(icon, m.cam.lngLat); this.results(t, r, icon, r.length ? 'From the map around the middle of the view.' : `The map shows no ${t.toLowerCase()} around here. Move it, or search by name.`);
  }
  waitSearch() { return new Promise((ok, no) => { const t = setInterval(() => { if (this.searchReady) { clearInterval(t); ok(); } if (this.searchError) { clearInterval(t); no(this.searchError); } }, 60); }); }
  async full(q) { this.search.close(); this.brain.drop('sugg'); this.panel('list', h('p', { class: 'note' }, 'Searching')); $('#q').value = q; let r; try { r = await this.search.query(q, 15); } catch (e) { if ($('#q').value === q) this.panel('list', h('div', {}, h('p', { class: 'err' }, e.busy ? 'The world search is busy right now.' : 'The world search did not answer.'), h('div', { class: 'go' }, h('button', { class: 'btn', onclick: () => this.full(q) }, 'Try again')))); return; } if ($('#q').value !== q) return; if (r.length === 1) return this.place(this.toPlace(r[0]), { fly: true }); this.results(q, r, undefined, r.about); }
  results(title, r, icon, about) {
    this.clearKeep(); this.list = { title, r, icon, about }; const at = this.map.cam.lngLat; $('#q').value = title; $('#clear').hidden = false; $('#q').blur();
    if (!r.length) { this.panel('list', h('p', { class: 'empty' }, h('b', {}, icon ? `No ${title.toLowerCase()} found` : `Nothing matches “${title}”`), about || (this.inMiami ? 'This looked in Miami only. Zoom out to search the world.' : 'Check the spelling, or add the city.'))); return; }
    const P = r.map(x => this.toPlace(x)); P.forEach((p, i) => { const el = pin(i < 9 ? String(i + 1) : '', 'sm', p.title); const m = this.markers.add(el, p.lonlat, { onclick: () => this.place(p, { from: 'list' }) }); this.pins.push(m); });
    this.panel('list', h('div', {}, P.map((p, i) => h('button', { class: 'row', onpointerenter: () => this.pins[i]?.el.classList.add('on'), onpointerleave: () => this.pins[i]?.el.classList.remove('on'), onclick: () => this.place(p, { fly: true, from: 'list' }) }, badge(p.kind === 'poi' ? iconFor(p.cat, p.icon) : this.search.icon(p), this.dark, 19), h('span', {}, h('b', {}, i < 9 ? `${i + 1}. ${p.title}` : p.title), h('small', {}, p.subtitle || '')), h('span', { class: 'd num' }, dist(hav(at, p.lonlat))))), about || r.some(x => x.src === 'photon') ? h('p', { class: 'note' }, about || 'Results from photon.komoot.io, OpenStreetMap data.') : null));
    this.fit(P.slice(0, 12).map(p => p.lonlat), { max: 16 });
  }
  clearKeep() { this.dir.open && this.dir.close(); this.measure.on && this.measure.stop(); this.reach.on && this.reach.stop(); this.dropPins(); }
  tool(n, p) { if (n === 'reach' && !this.own([p || this.map.cam.lngLat])) return toast('“How far can I drive?” works in Miami only for now.', 4500); this.clear(); if (n === 'measure') this.measure.start(p); else this.reach.start(p || this.map.cam.lngLat); }
  async drawTraffic() { if (this.trafficOn && !this.inMiami) toast('The traffic model covers Miami only.'); if (!this.trafficOn) { this.brain.drop('traffic'); this.map.setLine('traffic', null); return; } const d = new Date(); d.setHours(Math.floor(this.trafficHour), this.trafficHour % 1 * 60, 0, 0); const s = await this.brain.latest('traffic', 'traffic', { date: +d, styles: [0, 1, 2, 3].map(i => L['tr' + i]) }); if (s && this.trafficOn) this.map.setLine('traffic', s, { ox: MIA[0], oy: MIA[1], order: 2, off: .62, alpha: .92 }); }
  async saveOffline() { if (this.saving || this.saved) return; this.saving = true; const b = () => $('#save span:last-of-type') || { set textContent(v) { } }; try { const bad = await this.map.preload((n, t) => { b().textContent = `Saving, ${n} of ${t} tiles`; }); const here = this.inMiami; if (here) { await this.brain.call('loadRouter'); await this.brain.call('loadSearch'); await this.brain.call('route', { from: [-80.2, 25.775], to: [-80.195, 25.778], opts: { mode: 'walk' } }); } this.saved = !bad; toast(bad ? `${bad} tiles did not load. Try saving again.` : here ? 'Area saved. Map, search and directions now work without a connection until you close this page.' : 'Area saved. This part of the map now works without a connection until you close this page.', 5000); } catch (e) { toast('Saving stopped. Check your connection and try again.'); } this.saving = false; b().textContent = this.saved ? 'Area saved for this visit' : 'Save area offline'; }
  closeMenus() { $('#menu').hidden = true; $('#layers').hidden = true; $('#b-layers').setAttribute('aria-expanded', 'false'); }
  help() { const K = [['/', 'Search'], ['D', 'Directions'], ['Arrows', 'Move the map'], ['+  −', 'Zoom'], ['Shift + arrows', 'Turn and tilt'], ['T', 'Tilt to 3D'], ['N', 'Point north'], ['L', 'Look and layers'], ['M', 'Measure distance'], ['R', 'How far can I drive?'], ['Esc', 'Back']]; this.clear(); this.panel('help', h('div', { class: 'pad place' }, h('h2', {}, 'Keyboard shortcuts'), h('ul', { class: 'facts', style: 'margin-top:10px' }, K.map(([k, t]) => h('li', { style: 'justify-content:space-between;align-items:center' }, h('span', {}, t), h('kbd', {}, k)))), h('p', { class: 'note', style: 'padding-left:0' }, 'With a mouse, hold the right button or Shift to turn and tilt. On a touch screen, use two fingers.')), {}); }
  menu(x, y) {
    const w = this.map.cam.unproject(x, y), p = [x2lon(w[0]), y2lat(w[1])]; const e = $('#menu'), it = (i, t, f) => h('button', { role: 'menuitem', onclick: () => { this.closeMenus(); f(); } }, ic(i, 19), t);
    e.replaceChildren(it('pin', 'What’s here?', async () => this.place(await this.nameAt(p))), it('route', 'Directions to here', async () => this.directions({ to: await this.nameAt(p) })), it('play', 'Directions from here', async () => this.directions({ from: await this.nameAt(p) })), ...(this.street?.enabled ? [it('pin', 'Street photos here', () => this.street.openAt(p))] : []), it('ruler', 'Measure from here', () => this.tool('measure', p)), it('reach', 'How far can I drive?', () => this.tool('reach', p)), it('copy', coords(p), () => this.copyAt(p)));
    e.hidden = false; e.style.left = Math.min(x, innerWidth - 240) + 'px'; e.style.top = Math.min(y, innerHeight - 262) + 'px'; e.firstChild.focus({ preventScroll: true });
  }
  back() { if (this.view === 'place' && this.fromList && this.list) this.results(this.list.title, this.list.r, this.list.icon, this.list.about); else this.home(); }
  async poi(l) { const p = { kind: 'poi', title: short(l.t), subtitle: '', cat: l.cat, icon: l.icon, id: l.id, lonlat: [x2lon(l.wx), y2lat(l.wy)] }; if (this.dir.open && this.dir.stops.some(s => !s)) { const i = this.dir.stops.findIndex(s => !s); this.dir.stops[i] = p; this.dir.refresh(); this.dir.run(true); return; } this.place(p); if (this.searchReady && inBox(p.lonlat, MIAMI)) { const r = await this.brain.call('search', { q: l.t, near: p.lonlat, limit: 5 }).catch(() => null), f = r?.r?.find(x => x.id === l.id) || r?.r?.find(x => x.title === l.t && hav(x.lonlat, p.lonlat) < 60); if (f && this.cur === p) this.place({ ...p, subtitle: short(f.subtitle || ''), details: f.details }); } }
  // ---------- events
  wire() {
    $('#back').innerHTML = svg('back'); $('#clear').innerHTML = svg('close', 18); $('#dirbtn').innerHTML = svg('route', 22, 2); $('#b-in').innerHTML = svg('plus'); $('#b-out').innerHTML = svg('minus'); $('#b-layers').innerHTML = svg('layers', 22);
    $('#b-compass').innerHTML = '<svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><path d="M13 2.500 17 13H9z" fill="var(--hot)"/><path d="M13 23.500 9 13h8z" fill="var(--soft)"/></svg>';
    const m = this.map, I = this.input; let tm; const pick = p => { this.input.stop(); this.place(p, { fly: true }); }; this.search.bind($('#q'), pick, q => this.full(q)); $('#searchbar').addEventListener('submit', e => e.preventDefault());
    $('#clear').onclick = () => { this.home(); $('#q').focus(); }; $('#back').onclick = () => this.back(); $('#city-link').addEventListener('click', e => { const u = this.playAt(this.map.cam.lngLat); if (!u) return e.preventDefault(); e.preventDefault(); location.href = u; }); $('#dirbtn').onclick = () => this.directions({ to: this.view === 'place' ? this.cur : null });
    $('#b-in').onclick = () => I.zoomBy(1); $('#b-out').onclick = () => I.zoomBy(-1); $('#b-compass').onclick = () => I.ease({ bearing: 0, ...(m.cam.bearing === 0 ? { pitch: 0 } : {}) }, 400); $('#b-3d').onclick = () => this.tilt();
    const lay = $('#b-layers'); lay.onclick = () => { const o = $('#layers').hidden; this.closeMenus(); $('#layers').hidden = !o; lay.setAttribute('aria-expanded', String(o)); if (o) { layers(this); if (innerWidth > 720) $('#layers').style.bottom = '44px'; $('#layers button').focus({ preventScroll: true }); } };
    addEventListener('resize', () => { this.nav.on ? m.resize() : this.pads(); this.sheet(this.snap || 'peek'); }); new ResizeObserver(() => m.resize()).observe(m.canvas); const ko = new ResizeObserver(() => this.keep()); for (const q of ['#ctl', '#scale', '#attr', '#panel']) ko.observe($(q));
    document.addEventListener('pointerdown', e => { if (!e.target.closest('#menu')) $('#menu').hidden = true; if (this.mobile && !e.target.closest('#layers') && !e.target.closest('#b-layers')) this.closeMenus(); });
    m.on('click', p => { if (this.street?.click(p)) return; if (this.nav.on) return; const w = m.cam.unproject(p.x, p.y), q = [x2lon(w[0]), y2lat(w[1])]; if (this.measure.on) return this.measure.add(q); const l = m.labels.hit(p.x, p.y); if (l && l.k === 'poi') return this.poi(l); if (this.dir.open) { this.dir.pick(q); return; } if (this.reach.on) return; if (this.view === 'place') this.home(); });
    m.on('context', p => { if (!this.nav.on) this.menu(p.x, p.y); }); m.on('longpress', async p => { if (this.nav.on) return; const w = m.cam.unproject(p.x, p.y), q = [x2lon(w[0]), y2lat(w[1])]; navigator.vibrate?.(12); if (this.measure.on) return this.measure.add(q); if (this.dir.open && this.dir.pick(q)) return; this.place(await this.nameAt(q)); });
    let hp = 0; m.on('hover', p => { const n = performance.now(); if (n - hp < 40) return; hp = n; const on = this.dir.hover(p) || (!this.measure.on && m.labels.hit(p.x, p.y)?.k === 'poi'); m.canvas.classList.toggle('over', !!on); });
    m.on('usermove', () => { this.closeMenus(); if (this.nav.on) this.nav.follow = false; if (this.mobile && this.view === 'home' && this.snap !== 'peek') this.sheet('peek'); });
    m.on('tileerror', ({ status }) => { if ((status === 404 || status === 410) && this.mode === 'live' && !(performance.now() - this.refreshed < 6e5)) { this.refreshed = performance.now(); openLive().then(l => { m.base.tpl = l.tpl; m.retry(); }).catch(() => { }); } clearTimeout(tm); tm = setTimeout(() => toast('Some map tiles did not load. Trying again.'), 300); }); m.on('lost', () => toast('The graphics driver restarted. Redrawing the map.', 5000));
    let la = 0; m.on('frame', () => { const c = m.cam, now = performance.now(); if (c.bearing !== this.lb) { this.lb = c.bearing; $('#b-compass').firstChild.style.transform = `rotate(${-c.bearing}deg)`; } if ((c.pitch > 5) !== this.tl) { this.tl = c.pitch > 5; $('#b-3d').setAttribute('aria-pressed', String(this.tl)); } if (now - la > 90) { la = now; this.scale(); } });
    addEventListener('hashchange', () => { const q = this.fromHash(); if (q) this.jump(q); });
    addEventListener('keydown', e => { const t = e.target; if (e.key === 'Escape') { if (!$('#menu').hidden || !$('#layers').hidden) return this.closeMenus(); if (this.nav.on) return this.nav.end(); if (this.view !== 'home') this.back(); return; } if (/INPUT|SELECT|TEXTAREA/.test(t.tagName) || e.metaKey || e.ctrlKey || e.altKey || this.nav.on) return; const f = { '/': () => $('#q').closest('[hidden]') ? this.home() || $('#q').focus() : $('#q').focus(), d: () => this.directions({ to: this.view === 'place' ? this.cur : null }), t: () => this.tilt(), l: () => lay.click(), m: () => this.tool('measure'), r: () => this.tool('reach'), '?': () => this.help() }[e.key.length === 1 ? e.key.toLowerCase() : e.key]; if (f) { e.preventDefault(); f(); } });
    // bottom sheet
    const g = $('#grab'), pn = $('#panel'); let sy, s0, mv; const dn = e => { if (!this.mobile || e.target.closest('input') || (e.currentTarget === $('#top') && e.target.closest('button'))) return; sy = e.clientY; s0 = this.sheetPx; mv = false; pn.classList.add('live'); e.currentTarget.setPointerCapture(e.pointerId); }; const mo = e => { if (sy === undefined) return; const d = sy - e.clientY; if (Math.abs(d) > 4) mv = true; this.sheetPx = clamp(s0 + d, 90, innerHeight - 56); document.documentElement.style.setProperty('--sheet', this.sheetPx + 'px'); }; const end = e => { if (sy === undefined) return; const d = sy - e.clientY; sy = undefined; pn.classList.remove('live'); const O = ['peek', 'half', 'full']; if (!mv) { if (e.currentTarget === g) this.sheet(this.snap === 'peek' ? 'half' : 'peek'); else this.sheet(this.snap); return; } const cur = this.sheetPx / innerHeight; let k = cur < .32 ? 0 : cur < .7 ? 1 : 2; if (Math.abs(d) > 50) k = clamp(O.indexOf(this.snap) + Math.sign(d) * Math.max(1, Math.abs(k - O.indexOf(this.snap))), 0, 2); this.sheet(O[k]); };
    for (const el of [g, $('#top')]) { el.addEventListener('pointerdown', dn); el.addEventListener('pointermove', mo); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); } g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.sheet(this.snap === 'peek' ? 'half' : 'peek'); } });
  }
  tilt() { const c = this.map.cam, up = c.pitch < 5; this.input.ease({ pitch: up ? 58 : 0, ...(up && c.zoom < 15 ? { zoom: 15.4 } : {}) }, 700); }
  scale() { const c = this.map.cam, mpp = 1 / c.ppm, ft = mpp * 3.28084 * 100, mi = mpp * 100 / 1609.344, nice = v => { const p = 10 ** Math.floor(Math.log10(v)), q = v / p; return (q >= 5 ? 5 : q >= 2 ? 2 : 1) * p; }; let t, w; if (ft < 1000) { const n = nice(ft); t = n + ' ft'; w = n / ft * 100; } else { const n = nice(mi); t = +n.toFixed(2) + ' mi'; w = n / mi * 100; } $('#scale b').textContent = t; $('#scale i').style.width = w + 'px'; }
}
let app; try { app = new App(); app.start().catch(e => { console.error(e); app.fail(e); }); } catch (e) { console.error(e); App.prototype.fail.call({}, e); }
