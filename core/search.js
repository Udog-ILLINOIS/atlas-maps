// Offline geocoder + place search. No DOM: runs in a page, a worker or Node.
// Data: search.json (dictionaries) + search.bin (columns), written by pipeline/03_encode.mjs. Format is private to this file and that script.
import { loadBin, loadJSON } from './load.js';
import { BBOX } from './geo.js';

// ---------- text normalisation (also used by the build script, so both sides always agree) ----------
export function fold(s) { return s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
export const norm = s => fold(s).replace(/['’‘`.]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
export const words = s => { const n = norm(s); return n ? n.split(' ') : []; };
const DIR = { north: 'n', south: 's', east: 'e', west: 'w', northwest: 'nw', northeast: 'ne', southwest: 'sw', southeast: 'se', n: 'n', s: 's', e: 'e', w: 'w', nw: 'nw', ne: 'ne', sw: 'sw', se: 'se', no: 'n', so: 's' };
const TYPE = { street: 'st', st: 'st', str: 'st', avenue: 'ave', ave: 'ave', av: 'ave', aven: 'ave', avenu: 'ave', boulevard: 'blvd', blvd: 'blvd', boul: 'blvd', bl: 'blvd', road: 'rd', rd: 'rd', drive: 'dr', dr: 'dr', drv: 'dr', court: 'ct', ct: 'ct', terrace: 'ter', ter: 'ter', terr: 'ter', place: 'pl', pl: 'pl', lane: 'ln', ln: 'ln', circle: 'cir', cir: 'cir', highway: 'hwy', hwy: 'hwy', parkway: 'pkwy', pkwy: 'pkwy', causeway: 'cswy', cswy: 'cswy', csway: 'cswy', way: 'way', wy: 'way', plaza: 'plz', plz: 'plz', square: 'sq', sq: 'sq', trail: 'trl', trl: 'trl', expressway: 'expy', expy: 'expy', expwy: 'expy', concourse: 'conc', conc: 'conc', alley: 'aly', aly: 'aly', path: 'path', walk: 'walk' };
const ORDW = 'zeroth first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth'.split(' ');
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
export const ordinal = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
/** Canonical street tokens: "Southwest 8 Street" and "SW 8TH ST" -> ["sw","8th","st"]. */
export function streetTokens(input) {
  const t = (Array.isArray(input) ? input : words(input)).slice(), o = [];
  for (let i = 0; i < t.length; i++) {
    let w = t[i]; const nx = t[i + 1];
    if ((w === 'n' || w === 's' || w === 'north' || w === 'south') && (nx === 'w' || nx === 'e' || nx === 'west' || nx === 'east')) { o.push(DIR[w] + DIR[nx]); i++; continue; }
    if (/^\d+$/.test(w) && /^(st|nd|rd|th)$/.test(nx || '') && ordinal(+w) === w + nx && (nx !== 'st' || t[i + 2])) { o.push(w + nx); i++; continue; }
    const oi = ORDW.indexOf(w); if (oi > 0) { o.push(ordinal(oi)); continue; }
    if (TENS[w] && ORDW.indexOf(nx) > 0 && ORDW.indexOf(nx) < 10) { o.push(ordinal(TENS[w] + ORDW.indexOf(nx))); i++; continue; }
    if (/^\d{1,3}$/.test(w) && t[i - 1] !== 'us' && t[i - 1] !== 'i' && t[i - 1] !== 'fl' && t[i - 1] !== 'sr' && t[i - 1] !== 'highway' && t[i - 1] !== 'hwy') { o.push(ordinal(+w)); continue; }
    o.push(w);
  }
  for (let i = 0; i < o.length; i++) {
    if (DIR[o[i]] && (i === 0 || i === o.length - 1) && o.length > 1) o[i] = DIR[o[i]];
    else if (i > 0 && TYPE[o[i]]) o[i] = TYPE[o[i]];
  }
  for (let i = o.length - 1; i > 0; i--) if (o[i] === o[i - 1] && TYPE[o[i]] === o[i]) o.splice(i, 1);      // "Biscayne Blvd Blvd" in the address file
  // "8th st sw" -> "sw 8th st" (numbered grid only; "Lago Dr W" keeps its suffix)
  if (o.length > 2 && /^(nw|ne|sw|se|n|s|e|w)$/.test(o[o.length - 1]) && /^\d+(st|nd|rd|th)$/.test(o[0])) o.unshift(o.pop());
  return o;
}
const isDir = w => w.length < 3 && DIR[w] === w, isType = w => TYPE[w] === w, isOrd = w => /^\d+(st|nd|rd|th)$/.test(w);
const UP = new Set(['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w', 'us', 'i', 'fl', 'a1a', 'jfk']);
export const streetTitle = toks => toks.map(w => UP.has(w) ? w.toUpperCase() : /^\d/.test(w) ? w : w === 'cswy' ? 'Causeway' : w === 'conc' ? 'Concourse' : w === 'macarthur' ? 'MacArthur' : w === 'mccullar' ? 'McCullar' : w[0].toUpperCase() + w.slice(1)).join(' ').replace(/^(I|US|FL) (\d)/, '$1-$2');

// ---------- categories people type ----------
const ALIAS = { airport: 'airports', stadium: 'stadiums arena sports arena', hospital: 'hospitals emergency room er', university: 'college universities colleges campus', museum: 'museums', beach: 'beaches', marina: 'marinas boat dock', transit: 'metro|metrorail|metromover|train|trains|subway|station|public transit', theatre: 'theater|theaters|theatre|concert hall|live music|venue|music venue', cinema: 'movies|movie theater|cinemas|movie theatre', gallery: 'art gallery|galleries|art', nightlife: 'nightclub|club|clubs|night club|nightclubs|dance club', bar: 'bars|drinks|pub|cocktails|lounge', coffee: 'coffee|cafe|cafes|coffee shop|coffee shops|espresso', dessert: 'bakery|ice cream|dessert|desserts|donuts|bakeries', fastfood: 'fast food|quick bite', restaurant: 'restaurants|food|dinner|lunch|places to eat|eat|dining', hotel: 'hotels|motel|motels|lodging|places to stay|hostel', mall: 'malls|shopping mall|shopping center|department store', pharmacy: 'pharmacies|drugstore|drug store|chemist', grocery: 'groceries|grocery store|supermarket|supermarkets|convenience store|market|grocery stores', gas: 'gas station|gas stations|fuel|petrol|petrol station', charging: 'ev charging|ev charger|charging station|car charger|electric car charging', parking: 'parking lot|parking garage|car park|garage', carrental: 'rental car|car rental|rent a car|car hire|rental cars', carcare: 'mechanic|car repair|auto repair|car wash|tires|oil change|car dealer', library: 'libraries', school: 'schools|elementary school|high school', police: 'police station|cops', fire: 'fire station|fire department', post: 'post office|post offices|usps|mail', government: 'government office|government offices', worship: 'church|churches|temple', park: 'parks|playground|green space|dog park', gym: 'gyms|fitness|fitness center|workout', sports: 'sports|recreation', attraction: 'attractions|things to do|tourist attractions|sights|sightseeing|landmarks', bank: 'banks|credit union', atm: 'atms|cash machine|cash', dentist: 'dentists', vet: 'veterinarian|vets|animal hospital|pet store', doctor: 'doctors|clinic|urgent care|medical clinic', beauty: 'hair salon|salon|spa|nail salon|barber|barbershop|beauty salon|massage', laundry: 'laundromat|dry cleaner|dry cleaning|dry cleaners', clothing: 'clothes|clothing store|fashion|shoes|clothes store', electronics: 'electronics store|phone store|computer store', shop: 'shops|store|stores|shopping' };
for (const k of ['airport', 'stadium', 'hospital', 'university', 'museum', 'beach', 'marina']) ALIAS[k] = { stadium: 'stadiums|arena|sports arena', hospital: 'hospitals|emergency room|er', university: 'college|universities|colleges|campus', marina: 'marinas|boat dock' }[k] || ALIAS[k];
const SUBALIAS = { pizza: 'pizza_restaurant', 'pizza place': 'pizza_restaurant', pizzeria: 'pizza_restaurant', sushi: 'sushi_restaurant', burgers: 'burger_restaurant', burger: 'burger_restaurant', tacos: 'taco_restaurant', steak: 'steakhouse', seafood: 'seafood_restaurant', 'ice cream': 'ice_cream_shop', donuts: 'donut_shop', bagels: 'bagel_shop', 'juice bar': 'smoothie_juice_bar', smoothies: 'smoothie_juice_bar', brunch: 'breakfast_and_brunch_restaurant', breakfast: 'breakfast_and_brunch_restaurant', bbq: 'barbecue_restaurant', vegan: 'vegan_restaurant', 'urgent care': 'emergency_or_urgent_care_facility', 'car wash': 'car_wash', barber: 'barber', barbershop: 'barber', 'nail salon': 'nail_salon', nails: 'nail_salon', 'hair salon': 'hair_salon', spa: 'spa', massage: 'massage_therapy', 'dry cleaning': 'dry_cleaning', 'dry cleaner': 'dry_cleaning', laundromat: 'laundromat', bookstore: 'bookstore', 'liquor store': 'liquor_store', florist: 'florist', plumber: 'plumbing', electrician: 'electrician', locksmith: 'key_and_locksmith', lawyer: 'attorney_or_law_firm', 'dog park': 'dog_park', 'golf course': 'golf_course', tattoo: 'tattoo', yoga: 'yoga_studio', 'bike rental': 'bike_rental', embassy: 'embassy', consulate: 'embassy', playground: 'playground', 'elementary school': 'elementary_school', 'high school': 'high_school', 'hardware store': 'hardware_store', 'pet store': 'pet_store', bakery: 'bakery', 'art gallery': 'art_gallery', shoes: 'shoe_store', 'furniture store': 'furniture_store', 'movie theater': 'movie_theater', synagogue: 'jewish_place_of_worship', synagogues: 'jewish_place_of_worship', mosque: 'muslim_place_of_worship', mosques: 'muslim_place_of_worship', courthouse: 'courthouse', dmv: 'department_of_motor_vehicles', 'bus station': 'bus_station', 'train station': 'train_station', heliport: 'heliport', 'community center': 'community_center' };
const PLACEALIAS = { sobe: 'south beach', 'the grove': 'coconut grove', 'the gables': 'coral gables', downtown: 'downtown miami', 'midtown miami': 'midtown', 'the beach': 'miami beach' };
const STREETALIAS = { 's sr 5 hwy': 's dixie hwy', 's us 1 hwy': 's dixie hwy', 's us highway 1 hwy': 's dixie hwy', 'sr 934 cswy': 'john f kennedy cswy', 'kennedy cswy': 'john f kennedy cswy', 'grand conc': 'grand concourse', 'calle ocho': 'sw 8th st', 'calle 8': 'sw 8th st', tamiami: 'sw 8th st', 'us 41': 'sw 8th st', 'us1': 'us 1', 'i95': 'i 95', 'i195': 'i 195', 'i395': 'i 395', 'dolphin expressway': 'dolphin expy', 'sr 836': 'dolphin expy', 'fl 836': 'dolphin expy', '836': 'dolphin expy', 'state road 836': 'dolphin expy', 'sr 112': 'airport expy', 'fl 112': 'airport expy', 'state road 112': 'airport expy' };
const POIALIAS = { mia: 'miami international airport', 'miami airport': 'miami international airport', pamm: 'perez art museum', fiu: 'florida international university', mdc: 'miami dade college', 'american airlines arena': 'kaseya center', 'marlins park': 'loandepot park', 'marlins stadium': 'loandepot park', 'heat arena': 'kaseya center', 'port of miami': 'portmiami', bayside: 'bayside marketplace', 'miami int airport': 'miami international airport' };
const STOP = new Set(['the', 'a', 'of', 'in', 'at', 'on', 'and', 'by', 'near', 'to', 'for', 'miami', 'fl', 'florida', 'usa']);

const FAR = { airport: 40000, stadium: 5000, hospital: 6000, university: 6000, beach: 2500, museum: 1500, marina: 1500 };   // metres people happily travel for these; 700 for a coffee
const NEARME = /\b(near me|nearby|closest|nearest|near here|around here|open now|around me|close by)\b/g;
/** Decimal or degree-minute-second coordinates in either order, with or without N/S/E/W -> [lon, lat] or null. Bare pairs are lat, lon unless only the other order lies in the map area. */
export function parseCoord(q) {
  const s = q.toUpperCase().replace(/[\u2032\u2019]/g, "'").replace(/[\u2033\u201d]|''/g, '"').trim(), num = String.raw`([NSEW]?)\s*([-+]?\d{1,3}(?:\.\d+)?)\s*(?:°\s*(?:(\d{1,2}(?:\.\d+)?)\s*'\s*(?:(\d{1,2}(?:\.\d+)?)\s*"\s*)?)?)?([NSEW]?)`;
  const m = new RegExp(`^${num}\\s*[,; ]\\s*${num}$`).exec(s); if (!m) return null; if (!/[.°]/.test(s)) return null;
  const one = k => { const [h1, d, mi, se, h2] = m.slice(k, k + 5), v = Math.abs(+d) + (+mi || 0) / 60 + (+se || 0) / 3600, h = h1 || h2; return { v: d[0] === '-' || h === 'S' || h === 'W' ? -v : v, h, frac: /[.°]/.test(d) || s.includes('°') }; }, a = one(1), b = one(6);
  if (!a.frac || !b.frac) return null; const ew = h => h === 'E' || h === 'W', ns = h => h === 'N' || h === 'S'; if (a.h && b.h && ew(a.h) === ew(b.h)) return null;
  const inB = p => p[0] >= BBOX[0] - 1 && p[0] <= BBOX[2] + 1 && p[1] >= BBOX[1] - 1 && p[1] <= BBOX[3] + 1; let ll = ew(a.h) || ns(b.h) ? [a.v, b.v] : [b.v, a.v];
  if (!a.h && !b.h && (Math.abs(a.v) > 90 || !inB(ll) && inB([a.v, b.v]))) ll = [a.v, b.v]; return Math.abs(ll[1]) <= 90 && Math.abs(ll[0]) <= 180 ? ll : null;
}

// ---------- fuzzy matching ----------
/** Optimal string alignment distance, capped: returns k+1 when above k. With prefix=true, distance from q to the best prefix of t. */
const R0 = new Uint8Array(64), R1 = new Uint8Array(64), R2 = new Uint8Array(64);
export function editDistance(q, t, k, prefix = false) {
  const n = q.length, m = prefix ? Math.min(t.length, n + k) : t.length;
  if (n > 60 || m > 60 || (prefix ? m < n - k : Math.abs(n - m) > k)) return k + 1;
  let a = R0, b = R1, c = R2; for (let j = 0; j <= m; j++) b[j] = j;
  for (let i = 1; i <= n; i++) {
    c[0] = i; let lo = i; const qi = q.charCodeAt(i - 1);
    for (let j = 1; j <= m; j++) {
      const tj = t.charCodeAt(j - 1); let v = b[j - 1] + (qi === tj ? 0 : 1);
      if (b[j] + 1 < v) v = b[j] + 1; if (c[j - 1] + 1 < v) v = c[j - 1] + 1;
      if (i > 1 && j > 1 && qi === t.charCodeAt(j - 2) && tj === q.charCodeAt(i - 2) && a[j - 2] + 1 < v) v = a[j - 2] + 1;
      c[j] = v; if (v < lo) lo = v;
    }
    if (lo > k) return k + 1;
    const s = a; a = b; b = c; c = s;
  }
  if (!prefix) return Math.min(b[m], k + 1);
  let best = k + 1; for (let j = Math.max(0, n - k); j <= m; j++) if (b[j] < best) best = b[j]; return best;
}
const maskOf = s => { let m = 0; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); m |= 1 << (c >= 97 ? c - 97 : 26 + (c - 48 >> 1)); } return m; };
const pop = v => { v -= v >>> 1 & 0x55555555; v = (v & 0x33333333) + (v >>> 2 & 0x33333333); return (v + (v >>> 4) & 0x0f0f0f0f) * 0x01010101 >>> 24; };
const budget = q => /\d/.test(q) ? 0 : q.length >= 8 ? 2 : q.length >= 4 ? 1 : 0;

class Vocab {
  constructor(list) { this.w = list; this.mask = Int32Array.from(list, maskOf); this.cache = new Map(); }
  lower(q) { let a = 0, b = this.w.length; while (a < b) { const m = a + b >> 1; if (this.w[m] < q) a = m + 1; else b = m; } return a; }
  has(q) { const i = this.lower(q); return this.w[i] === q ? i : -1; }
  /** [tokenIndex, quality 0..1] pairs. Exact 1, prefix 0.72..0.95, fuzzy below. */
  match(q, prefix, fuzzy) {
    const key = q + (prefix ? '*' : '') + (fuzzy ? '~' : ''); let r = this.cache.get(key); if (r) return r; r = [];
    const s = this.lower(q);
    if (this.w[s] === q) r.push([s, 1]);
    if (prefix) for (let i = this.w[s] === q ? s + 1 : s; i < this.w.length && this.w[i].startsWith(q); i++) r.push([i, .7 + .25 * q.length / this.w[i].length]);
    const k = fuzzy ? budget(q) : 0;
    if (k) {
      const m = maskOf(q), n = q.length, W = this.w, M = this.mask, q0 = q.charCodeAt(0), q1 = q.charCodeAt(1);
      for (let i = 0; i < W.length; i++) {
        if (pop(m & ~M[i]) > k) continue; const t = W[i], a = t.charCodeAt(0), b = t.charCodeAt(1);
        if (t.length < n - k || !prefix && t.length > n + k || a !== q0 && b !== q1 && a !== q1 && b !== q0 || t.startsWith(q)) continue; // one edit always leaves one of the first two letters in reach
        let d = t.length <= n + k ? editDistance(q, t, k) : k + 1, p = 0;
        if (prefix && t.length > n) { const e = editDistance(q, t, k, true); if (e < d) { d = e; p = .06; } }
        if (d <= k) r.push([i, .66 - .16 * (d - 1) - p + (t[0] === q[0] ? .06 : -.05)]);
      }
    }
    if (this.cache.size > 400) this.cache.clear(); this.cache.set(key, r); return r;
  }
}

class Cur { constructor(b, p) { this.b = b; this.p = p; } u() { let v = 0, m = 1, c; do { c = this.b[this.p++]; v += (c & 127) * m; m *= 128; } while (c > 127); return v; } s() { const n = this.u(); return n & 1 ? -(n + 1) / 2 : n / 2; } }
const D2R = Math.PI / 180, KY = 111195, KX = KY * Math.cos(25.785 * D2R), QX = (BBOX[2] - BBOX[0]) / 65535, QY = (BBOX[3] - BBOX[1]) / 65535;
const dist = (a, b) => Math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY);
const qlon = x => +(BBOX[0] + x * QX).toFixed(6), qlat = y => +(BBOX[1] + y * QY).toFixed(6);
const inside = (p, r) => !r || p[0] >= r[0] && p[0] <= r[2] && p[1] >= r[1] && p[1] <= r[3];
export const PRECISION = ['ROOFTOP', 'RANGE_INTERPOLATED', 'GEOMETRIC_CENTER', 'APPROXIMATE'];

export class Search {
  static async load() { const [j, b] = await Promise.all([loadJSON('search.json'), loadBin('search.bin')]); return new Search(j, b); }

  constructor(j, buf) {
    const t0 = performance.now(), u8 = new Uint8Array(buf), td = new TextDecoder();
    const sec = n => u8.subarray(j.sections[n][0], j.sections[n][0] + j.sections[n][1]);
    const arr = (n, T) => { const s = sec(n); return new T(s.slice().buffer); }, text = n => { const s = td.decode(sec(n)); return s ? s.split('\n') : []; };
    this.meta = j; this.cats = j.cats.map(c => c[0]); this.catLabel = Object.fromEntries(j.cats); this.subs = j.subs; this.zips = j.zips;
    this.categories = j.cats.map(([id, label]) => ({ id, icon: id, label }));
    // POIs
    this.pn = j.pois; this.pname = text('pname'); this.pcat = arr('pcat', Uint8Array); this.psub = arr('psub', Uint16Array); this.prank = arr('prank', Uint16Array); this.pid = arr('pid', Uint32Array);
    this.px = arr('px', Uint16Array); this.py = arr('py', Uint16Array); this.ptel = sec('ptel'); this.pweb = text('pweb'); this.paddr = text('paddr');
    // streets
    this.streets = j.streets.map(s => { const tok = s[0].split(' '); return { tok, title: streetTitle(tok), cls: s[1], len: s[2], x: s[3], y: s[4], bbox: s[5] }; });
    this.buildAddresses(sec('addr')); this.buildCross(sec('cross')); this.buildIndex(); this.buildPlaces(j);
    this.loadMs = performance.now() - t0;
  }

  buildAddresses(b) {
    const c = new Cur(b, 0), G = c.u(), N = c.u(); this.an = new Uint32Array(N); this.ax = new Uint16Array(N); this.ay = new Uint16Array(N); this.ag = new Uint16Array(N);
    this.groups = []; this.streetGroups = this.streets.map(() => []); let i = 0;
    for (let g = 0; g < G; g++) {
      const street = c.u(), zip = c.u(), n = c.u(), start = i; let num = 0, x = c.u(), y = c.u();
      for (let k = 0; k < n; k++, i++) { num += c.u(); x += c.s(); y += c.s(); this.an[i] = num; this.ax[i] = x; this.ay[i] = y; this.ag[i] = g; }
      this.groups.push({ street, zip, start, end: i }); this.streetGroups[street].push(g);
    }
    this.agrid = this.grid(this.ax, this.ay);
  }
  buildCross(b) {
    const c = new Cur(b, 0), N = c.u(); this.cross = new Map(); this.cx = new Uint16Array(N); this.cy = new Uint16Array(N); this.ca = new Uint16Array(N); this.cb = new Uint16Array(N); let a = 0;
    for (let i = 0; i < N; i++) {
      a += c.u(); const s = c.u(), x = c.u(), y = c.u(); this.ca[i] = a; this.cb[i] = s; this.cx[i] = x; this.cy[i] = y;
      const k = a * 65536 + s; let l = this.cross.get(k); if (!l) this.cross.set(k, l = []); l.push(i);
    }
    this.xgrid = this.grid(this.cx, this.cy);
  }
  /** CSR grid over quantised coordinates, 128 x 128 cells (~140 m). */
  grid(X, Y) {
    const n = X.length, first = new Uint32Array(16385), items = new Uint32Array(n), cell = i => (Y[i] >> 9) << 7 | X[i] >> 9;
    for (let i = 0; i < n; i++) first[cell(i) + 1]++; for (let i = 0; i < 16384; i++) first[i + 1] += first[i];
    const p = first.slice(); for (let i = 0; i < n; i++) items[p[cell(i)]++] = i; return { first, items, X, Y };
  }
  /** Visit items ring by ring around a point until fn has what it needs: fn(i, metres); stop(ringMetres) -> bool. */
  ring(g, ll, fn, stop) {
    const qx = (ll[0] - BBOX[0]) / QX, qy = (ll[1] - BBOX[1]) / QY, cx = Math.max(0, Math.min(127, qx >> 9)), cy = Math.max(0, Math.min(127, qy >> 9)), mx = QX * KX, my = QY * KY;
    for (let r = 0; r < 128; r++) {
      if (r && stop((r - 1) * 512 * my)) return;
      for (let y = cy - r; y <= cy + r; y++) {
        if (y < 0 || y > 127) continue; const edge = y === cy - r || y === cy + r;
        for (let x = cx - r; x <= cx + r; x += edge || !r ? 1 : 2 * r) {
          if (x < 0 || x > 127) continue; const c = y << 7 | x;
          for (let k = g.first[c]; k < g.first[c + 1]; k++) { const i = g.items[k]; fn(i, Math.hypot((g.X[i] - qx) * mx, (g.Y[i] - qy) * my)); }
        }
      }
    }
  }
  buildIndex() {
    const map = new Map(), list = [], n = this.pn, D = [], T = []; this.plen = new Uint8Array(n);
    const add = (w, d) => { let t = map.get(w); if (t === undefined) { map.set(w, t = list.length); list.push(w); } D.push(d); T.push(t); };
    const simple = /^[A-Za-z0-9 ]+$/;
    for (let d = 0; d < n; d++) {
      const s = this.pname[d], ws = simple.test(s) ? s.toLowerCase().trim().split(/ +/) : words(s); this.plen[d] = Math.min(255, ws.length);
      for (let i = 0; i < ws.length; i++) if (ws.indexOf(ws[i]) === i) add(ws[i], d);
    }
    const order = list.map((_, i) => i).sort((a, b) => list[a] < list[b] ? -1 : 1), to = new Uint32Array(list.length); order.forEach((o, i) => { to[o] = i; });
    this.vocab = new Vocab(order.map(i => list[i])); const first = this.pfirst = new Uint32Array(list.length + 1);
    for (let i = 0; i < T.length; i++) first[to[T[i]] + 1]++; for (let i = 0; i < list.length; i++) first[i + 1] += first[i];
    const p = first.slice(), post = this.post = new Uint32Array(D.length); for (let i = 0; i < D.length; i++) post[p[to[T[i]]]++] = D[i];
    this.acc = new Float32Array(n); this.hit = new Uint32Array(n); this.epoch = 1;
    // streets: own vocabulary
    const sv = [...new Set(this.streets.flatMap(s => s.tok))].sort(); this.svocab = new Vocab(sv); const si = new Map(sv.map((w, i) => [w, i]));
    for (const s of this.streets) s.t = Uint16Array.from(s.tok, w => si.get(w));
    this.sq = new Float32Array(sv.length);
    this.byCat = this.cats.map(() => []); this.bySub = this.subs.map(() => []);
    for (let i = 0; i < n; i++) { this.byCat[this.pcat[i]].push(i); this.bySub[this.psub[i]].push(i); }
  }
  buildPlaces(j) {
    this.places = j.places.map(([title, kind, x, y, w]) => ({ title, kind, ll: [x, y], w, tok: words(title), key: norm(title) }));
    const z = new Map(); for (const g of this.groups) { const a = z.get(g.zip) || [0, 0, 0]; for (let i = g.start; i < g.end; i++) { a[0] += this.ax[i]; a[1] += this.ay[i]; a[2]++; } z.set(g.zip, a); }
    for (const [i, a] of z) if (this.zips[i][0]) this.places.push({ title: this.zips[i][0], kind: 'zip', ll: [qlon(a[0] / a[2]), qlat(a[1] / a[2])], w: .6, tok: [this.zips[i][0]], key: this.zips[i][0], sub: this.zips[i][1] + ', FL' });
    // phrase -> { cat } or { sub }
    const I = this.intents = new Map(), put = (k, v) => { k = norm(k); if (k && !I.has(k)) I.set(k, v); }, sub = new Map(this.subs.map((s, i) => [s, i])), catI = new Map(this.cats.map((c, i) => [c, i]));
    for (const [k, v] of Object.entries(SUBALIAS)) if (sub.has(v)) put(k, { sub: sub.get(v), label: k });
    for (const [k, l] of j.cats) { if (['office', 'realestate', 'home', 'finance', 'law', 'travel', 'education'].includes(k)) { put(l, { cat: catI.get(k), label: l }); continue; } put(k, { cat: catI.get(k), label: l }); put(l, { cat: catI.get(k), label: l }); for (const a of (ALIAS[k] || '').split('|')) put(a, { cat: catI.get(k), label: l }); }
    for (const [i, s] of this.subs.entries()) if (this.bySub[i].length >= 3 && s) { const l = s.replace(/_/g, ' '); put(l, { sub: i, label: l }); put(l + 's', { sub: i, label: l }); if (/ restaurant$/.test(l)) put(l.replace(/ restaurant$/, ' food'), { sub: i, label: l }), put(l.replace(/ restaurant$/, ''), { sub: i, label: l }); }
    this.intentKeys = [...I.keys()].sort(); this.intentMask = this.intentKeys.map(maskOf); for (const p of this.places) p.mask = maskOf(p.key);
  }

  // ---------- result builders ----------
  cityAt(ll) { let best = -1, bd = 1500; this.ring(this.agrid, ll, (i, d) => { if (d < bd) { bd = d; best = i; } }, r => r > bd); return best < 0 ? 'Miami, FL' : this.zipText(this.groups[this.ag[best]].zip); }
  zipText(z) { const [zip, city] = this.zips[z]; return `${city}, FL${zip ? ' ' + zip : ''}`; }
  poi(i, score) {
    const cat = this.cats[this.pcat[i]], ll = [qlon(this.px[i]), qlat(this.py[i])], web = this.pweb[i], a = this.paddr[i], sub = this.subs[this.psub[i]];
    let addr = a; if (a && a.charCodeAt(0) === 1) { const [n, s, rest] = a.slice(1).split('\x02'); addr = `${n} ${this.streets[+s].title}${rest ? ' ' + rest : ''}`; }
    const T = this.ptel, o = i * 5; let tel = 0; for (let k = 4; k >= 0; k--) tel = tel * 256 + T[o + k];
    const label = sub ? sub.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()) : this.catLabel[cat];
    return { kind: 'poi', title: this.pname[i], subtitle: addr ? `${label} · ${addr}` : label, cat, icon: cat, lonlat: ll, score, id: this.pid[i], precision: 'GEOMETRIC_CENTER',
      details: { category: label, address: addr || undefined, phone: tel ? `+1 ${String(tel).padStart(10, '0').replace(/(...)(...)(....)/, '($1) $2-$3')}` : undefined, website: web ? 'https://' + web : undefined, rank: this.prank[i] } };
  }
  address(g, num, x, y, score, precision) {
    const G = this.groups[g], s = this.streets[G.street];
    return { kind: 'address', title: `${num} ${s.title}`, subtitle: this.zipText(G.zip), cat: 'address', icon: 'address', lonlat: [qlon(x), qlat(y)], score, id: `a${g}:${num}`, precision, details: { number: num, street: s.title, zip: this.zips[G.zip][0] || undefined, city: this.zips[G.zip][1] } };
  }
  street(si, score, near) {
    const s = this.streets[si]; let ll = [s.x, s.y], bd = Infinity;
    if (near) for (const g of this.streetGroups[si]) for (let i = this.groups[g].start; i < this.groups[g].end; i += 1) { const p = [qlon(this.ax[i]), qlat(this.ay[i])], d = dist(p, near); if (d < bd) { bd = d; if (d < 3000) ll = p; } }
    return { kind: 'street', title: s.title, subtitle: 'Street · ' + this.cityAt(ll), cat: 'street', icon: 'street', lonlat: ll, score, id: 's' + si, precision: 'GEOMETRIC_CENTER', details: { bbox: s.bbox, center: [s.x, s.y] } };
  }
  intersection(i, score, flip) {
    const a = this.streets[flip ? this.cb[i] : this.ca[i]].title, b = this.streets[flip ? this.ca[i] : this.cb[i]].title, ll = [qlon(this.cx[i]), qlat(this.cy[i])];
    return { kind: 'intersection', title: `${a} & ${b}`, subtitle: 'Intersection · ' + this.cityAt(ll), cat: 'intersection', icon: 'intersection', lonlat: ll, score, id: 'x' + i, precision: 'GEOMETRIC_CENTER', details: {} };
  }
  place(p, score) { return { kind: 'place', title: p.title, subtitle: p.sub || { city: 'City · Florida', neighborhood: 'Neighborhood', island: 'Island', water: 'Water' }[p.kind], cat: p.kind, icon: 'place', lonlat: p.ll, score, id: 'p' + this.places.indexOf(p), precision: 'APPROXIMATE', details: { placeKind: p.kind } }; }

  // ---------- matchers ----------
  prox(ll, near) { return near ? 1 / (1 + dist(ll, near) / 1200) : 0; }
  /** Streets matching canonical tokens: [[streetIndex, quality]] best first. */
  matchStreets(tok, last, near, max = 12) {
    if (!tok.length || tok.length > 7) return [];
    const S = this.svocab, qn = tok.length, tab = [];
    for (let i = 0; i < qn; i++) {
      const w = tok[i], pre = last && i === qn - 1, m = S.match(w, pre || (w.length > 2 && !isOrd(w) && !isType(w)), !isDir(w) && !isType(w)); if (!m.length && !isDir(w)) return []; tab.push(m);
    }
    const need = tok.map(w => isDir(w) ? .15 : isType(w) ? .35 : 1), out = [], tot = need.reduce((a, b) => a + b, 0), sc = new Float32Array(this.streets.length), core = new Uint8Array(this.streets.length); let cores = 0;
    for (const w of tok) if (!isDir(w) && !isType(w)) cores++;
    for (let i = 0; i < qn; i++) {
      this.sq.fill(0); for (const [t, q] of tab[i]) this.sq[t] = Math.max(this.sq[t], q);
      const isCore = !isDir(tok[i]) && !isType(tok[i]);
      for (let s = 0; s < this.streets.length; s++) { const T = this.streets[s].t; let b = 0; for (let k = 0; k < T.length; k++) if (this.sq[T[k]] > b) b = this.sq[T[k]]; if (b) { sc[s] += b * need[i]; if (isCore) core[s]++; } }
    }
    for (let s = 0; s < sc.length; s++) {
      if (!sc[s] || core[s] < cores || !cores && sc[s] < tot * .7) continue;
      const st = this.streets[s]; let q = sc[s] / tot;
      for (const w of st.tok) if (!tok.includes(w)) q -= isDir(w) ? .06 : isType(w) ? (tok.some(isType) ? .10 : .04) : tab.some(m => m.some(([t]) => S.w[t] === w)) ? .02 : .16;
      const im = .12 * Math.min(1, Math.log10(1 + st.len) / 4.3) + .02 * (5 - Math.min(5, st.cls));
      if (q > .45) out.push([s, q, q + im + (near ? .12 * this.prox([st.x, st.y], near) : 0)]);
    }
    return out.sort((a, b) => b[2] - a[2]).slice(0, max);
  }
  findAddress(num, sq, near, restrict) {
    const out = [];
    for (const [si, q] of sq) {
      let exact = false, best = null;
      for (const g of this.streetGroups[si]) {
        const G = this.groups[g]; let a = G.start, b = G.end; while (a < b) { const m = a + b >> 1; if (this.an[m] < num) a = m + 1; else b = m; }
        for (let i = a; i < G.end && this.an[i] === num; i++) {
          const ll = [qlon(this.ax[i]), qlat(this.ay[i])]; if (!inside(ll, restrict)) continue; exact = true;
          out.push(this.address(g, num, this.ax[i], this.ay[i], 1.15 + q + .25 * this.prox(ll, near) - .02 * (i - a), 'ROOFTOP'));
        }
        if (a > G.start && a < G.end && this.an[a] !== num) { // neighbours on both sides, same parity preferred
          let lo = a - 1, hi = a; while (lo > G.start && (this.an[lo] ^ num) & 1 && this.an[a] - this.an[lo - 1] < 200) lo--; while (hi < G.end - 1 && (this.an[hi] ^ num) & 1 && this.an[hi + 1] - this.an[a - 1] < 200) hi++;
          const gap = this.an[hi] - this.an[lo]; if (gap <= 200 && this.an[lo] < num && this.an[hi] > num && (!best || gap < best.gap)) {
            const f = (num - this.an[lo]) / gap, x = Math.round(this.ax[lo] + (this.ax[hi] - this.ax[lo]) * f), y = Math.round(this.ay[lo] + (this.ay[hi] - this.ay[lo]) * f);
            if (Math.hypot(this.ax[hi] - this.ax[lo], this.ay[hi] - this.ay[lo]) < 1800 && inside([qlon(x), qlat(y)], restrict)) best = { gap, g, x, y };
          }
        }
      }
      if (!exact && best) out.push(this.address(best.g, num, best.x, best.y, .55 + q + .2 * this.prox([qlon(best.x), qlat(best.y)], near), 'RANGE_INTERPOLATED'));
    }
    return out;
  }
  matchPois(tok, last, near, restrict, limit, fuzzy) {
    const n = tok.length; if (!n) return [];
    if (++this.epoch > 4e6) { this.hit.fill(0); this.epoch = 1; }
    const E = this.epoch * 1024, acc = this.acc, hit = this.hit, V = this.vocab, req = []; let touched = [];
    // rarest token first keeps the candidate set small
    const lists = tok.map((w, i) => { const m = V.match(w, last && i === n - 1, fuzzy); let c = 0; for (const [t] of m) c += this.pfirst[t + 1] - this.pfirst[t]; return { m, c, w }; });
    for (const l of lists) { if (!l.c) { if (STOP.has(l.w) && n > 1) continue; return []; } req.push(l); }
    const opt = req.filter(l => STOP.has(l.w)), must = req.filter(l => !STOP.has(l.w)); if (!must.length) must.push(...opt.splice(0));
    must.sort((a, b) => a.c - b.c); let k = 0;
    for (const l of must) {
      const nt = [];
      const tail = must.length === 1 && l.c > 6000 ? 24000 : Infinity; // ids are in importance order, so a one-letter prefix only needs the head
      for (const [t, q] of l.m) for (let p = this.pfirst[t]; p < this.pfirst[t + 1]; p++) {
        const d = this.post[p], h = hit[d]; if (d > tail) break;
        if (h === E + k) { acc[d] += q; hit[d] = E + k + 1; nt.push(d); }
        else if (k === 0 && h < E) { acc[d] = q; hit[d] = E + 1; nt.push(d); }
      }
      touched = nt; k++; if (!nt.length) return [];
    }
    for (const l of opt) for (const [t, q] of l.m) if (q === 1) for (let p = this.pfirst[t]; p < this.pfirst[t + 1]; p++) { const d = this.post[p]; if (hit[d] === E + k) acc[d] += .01; }
    const N = must.length, top = [], cap = Math.max(40, limit * 6); let floor = -1;
    for (const d of touched) {
      const qual = acc[d] / N, imp = 1 - this.prank[d] / 1000, cov = Math.min(1, (N + (opt.length ? opt.length * .8 : 0)) / this.plen[d]);
      let s = qual + .2 * cov + .62 * imp; const x = BBOX[0] + this.px[d] * QX, y = BBOX[1] + this.py[d] * QY;
      if (restrict && !inside([x, y], restrict)) continue;
      if (near) s += .42 / (1 + Math.hypot((x - near[0]) * KX, (y - near[1]) * KY) / 1500);
      if (s > floor || top.length < cap) { top.push([d, s]); if (top.length >= cap * 4) { top.sort((a, b) => b[1] - a[1]); top.length = cap; floor = top[cap - 1][1]; } }
    }
    const qs = tok.join(' ');
    for (const t of top) { const nm = norm(this.pname[t[0]]); if (nm === qs) t[1] += .25; else if ((nm + ' ').startsWith(qs + ' ')) t[1] += .17; else if (nm.startsWith(qs)) t[1] += .1; else if ((' ' + nm).includes(' ' + qs)) t[1] += .1; }
    const tc = this.cats.indexOf('transit'); if (!/\b(stat|metro|stop|train|bus)/.test(qs)) for (const t of top) if (this.pcat[t[0]] === tc) t[1] -= .15;      // the sight, not the stop named after it
    return top.sort((a, b) => b[1] - a[1]).slice(0, limit);
  }
  intent(q) {
    const t = q.replace(NEARME, ' ').replace(/^\s*(best|good|cheap|find me|find|show me|where is|where are)\s+/, '').replace(/\s+/g, ' ').trim(), asked = t !== q.trim(), s = t.replace(/^the\s+/, '');
    const get = (s, loose) => {
      let v = this.intents.get(s); if (v) return { ...v, q: 1 };
      if (!loose || s.length < 3) return null;
      const K = this.intentKeys; let a = 0, b = K.length; while (a < b) { const m = a + b >> 1; if (K[m] < s) a = m + 1; else b = m; }
      let bi = null; for (let i = a; i < K.length && K[i].startsWith(s); i++) { if (s.length < K[i].length * .45) continue; const t = this.intents.get(K[i]), n = (t.cat !== undefined ? this.byCat[t.cat] : this.bySub[t.sub]).length; if (!bi || (t.cat !== undefined && bi.sub !== undefined) || n > bi.n && !(bi.cat !== undefined && t.sub !== undefined)) bi = { ...t, q: .75, n }; }
      if (bi) return bi;
      if (s.length >= 4) { const k = s.length >= 8 ? 2 : 1; let bd = k + 1; const m = maskOf(s); for (let i = 0; i < K.length; i++) { const key = K[i]; if (Math.abs(key.length - s.length) > k || pop(m & ~this.intentMask[i]) > k || key[0] !== s[0] && key.length < 6) continue; const d = editDistance(s, key, k); if (d < bd) { bd = d; bi = { ...this.intents.get(key), q: .85 - .1 * d }; } } }
      return bi;
    };
    const whole = get(s, true); if (whole && (whole.q === 1 || asked)) return { ...whole, asked };
    const w = s.split(' ');
    for (let i = w.length - 1; i > 0; i--) { // "sushi in brickell", "hotels south beach"
      let tail = w.slice(i), head = w.slice(0, i); if (/^(in|near|at|on|around|by)$/.test(tail[0])) continue; const explicit = /^(in|near|at|on|around|by)$/.test(head[head.length - 1]); if (explicit) head = head.slice(0, -1);
      const h = get(head.join(' '), false); if (!h) continue;
      const pl = this.findPlace(tail.join(' '), explicit); if (pl) return { ...h, at: pl, asked: true };
    }
    return whole ? { ...whole, asked } : null;
  }
  findPlace(s, loose) {
    s = PLACEALIAS[s] || s; let b = null; for (const p of this.places) if (p.key === s && (!b || p.w > b.w)) b = p; if (b) return b; const al = POIALIAS[s];
    if (s.length >= 4) for (const p of this.places) if ((s.length > 4 && p.key.startsWith(s) || s.length > 5 && editDistance(s, p.key, 1) <= 1) && (!b || p.w > b.w)) b = p; if (b || !loose) return b;
    const m = this.matchPois(words(al || s), !al, null, null, 1, false)[0]; return m ? { title: this.pname[m[0]], ll: [qlon(this.px[m[0]]), qlat(this.py[m[0]])] } : null;
  }

  /** opts: near [lon,lat] biases; restrict [w,s,e,n] excludes everything outside; limit (default 5); kinds filter. */
  search(q, { near = null, restrict = null, limit = 5, kinds = null } = {}) {
    if (typeof q !== 'string' || !/[\p{L}\p{N}]/u.test(q)) return []; q = q.slice(0, 120);
    const cc = parseCoord(q);
    if (cc) return inside(cc, restrict) ? [{ kind: 'place', title: `${cc[1].toFixed(5)}, ${cc[0].toFixed(5)}`, subtitle: 'Coordinates', cat: 'coordinate', icon: 'place', lonlat: cc, score: 9, id: 'c' + cc, precision: 'ROOFTOP', details: {}, highlights: [] }] : [];
    const full = norm(q), nq = full.replace(NEARME, ' ').replace(/\s+/g, ' ').trim().replace(/^(\d{2,5})(?!(?:st|nd|rd|th)\b)([a-z]{4,})/, '$1 $2'); if (!nq) return [];   // "publix near me", "1200brickell ave"
    const out = [], open = !/\s$/.test(q), push = r => { if (inside(r.lonlat, restrict) && (!kinds || kinds.includes(r.kind))) out.push(r); };
    let body = nq, zip = null; const lead = q.split(',')[0];
    // trailing locality: ", Miami Beach, FL 33139", unit numbers
    const zm = nq.match(/^(.+?)\s(33\d{3})( \d{4})?$/); if (zm) { zip = zm[2]; body = zm[1]; }
    let ctx = null;
    if (/\d/.test(body) || /,/.test(q)) {
      body = body.replace(/ (united states|usa|us)$/, '').replace(/ (fl|florida)$/, '');
      if (/^\d+ |,/.test(q)) for (const p of this.places) if (p.kind === 'city' && body.endsWith(' ' + p.key) && body.length > p.key.length + 4) { ctx = p; body = body.slice(0, -p.key.length - 1); break; }
      if (!ctx && /^\d+ .* (st|street|ave|avenue|rd|road|dr|drive|blvd|ct|ter|pl|ln|cir|way) (miami beach|miami|hialeah|coral gables)$/.test(body)) body = body.replace(/ (miami beach|miami|hialeah|coral gables)$/, '');
    }
    if (body !== nq && /^\d/.test(body)) body = body.replace(/ (apt|unit|suite|ste|no|floor|fl|rm|room|ph|bldg) ?[a-z0-9-]+$/, '');
    else if (/^\d+ /.test(body)) body = body.replace(/ (apt|unit|suite|ste) ?[a-z0-9-]+$/, '').replace(/ (apt|unit|suite|ste)$/, '');
    if (/#/.test(q) && /^\d+ /.test(body)) { const h = norm(q.slice(q.indexOf('#') + 1).split(',')[0]); if (h) body = body.replace(' ' + h, ''); }
    if (/^\d+ /.test(body)) body = body.replace(/( (?:st|street|ave|avenue|rd|road|dr|drive|blvd|boulevard|ct|court|ter|terrace|pl|place|ln|lane|cir|way|wy|cswy|causeway|hwy|pkwy))(?: (?:apt|unit|suite|ste|rm|room|fl|floor|ph|bldg|no|[a-dfg-mo-rt-vx-z]|[a-z]?\d+[a-z]?|\d+(?:st|nd|rd|th)))+$/, '$1').replace(/\bmac arthur\b/, 'macarthur');   // "9th Floor", "L120", "Ste 109 Rm 30"
    if (zip) { const z = this.places.find(p => p.kind === 'zip' && p.key === zip); if (z) near = z.ll; } else if (ctx) near = ctx.ll;      // the address names its area: look there
    const w = body.split(' ');

    // 1. intersection
    const im = lead.length && fold(q).split(/[&@]/.test(q) ? /\s*[&@]\s*/ : /\s*(?:\/|\band\b|\bat\b|\bwith\b|\by\b)\s*/); let xs = 0;
    if (im && im.length === 2 && im[0].trim() && im[1].trim()) {
      const cut = s => { let t = norm(s.split('/')[0]).replace(/^(corner of|intersection of) /, '').replace(/ (miami beach|miami|hialeah|coral gables|fl|florida)( fl| florida)?( 33\d{3})?$/, ''); return streetTokens(STREETALIAS[t] || t); };
      const A = this.matchStreets(cut(im[0]), false, near, 60), B = this.matchStreets(cut(im[1]), open, near, 60), found = [];
      for (const [a, qa] of A) for (const [b, qb] of B) { const l = a < b ? this.cross.get(a * 65536 + b) : this.cross.get(b * 65536 + a); if (l) for (const i of l) found.push([i, .55 + (qa + qb) * .7 + .3 * this.prox([qlon(this.cx[i]), qlat(this.cy[i])], near) + .04 * (5 - Math.min(5, this.streets[a].cls)) / 5, a > b]); }
      found.sort((a, b) => b[1] - a[1]); for (const f of found.slice(0, limit * 2)) { push(this.intersection(...f)); xs++; }
    }
    // 2. address
    let hasAddr = false;
    if (/^\d{1,5}$/.test(w[0]) && w.length > 1 && !(w.length === 2 && TYPE[w[1]] && +w[0] < 200)) {
      const rest = w.slice(1).join(' '), st = this.matchStreets(streetTokens(STREETALIAS[rest] || w.slice(1)), open && !zip && !ctx, near, 40);
      if (st.length) {
        const full = st.filter(s => s[1] > .97); let L = this.findAddress(+w[0], full, near, restrict); const best = Math.max(...st.map(s => s[1]));
        if (!L.length && full.length) push(this.street(full[0][0], 1.75, near));
        L = L.concat(this.findAddress(+w[0], st.filter(s => s[1] <= .97 && s[1] > best - .3), near, restrict));
        for (const r of L) { if (zip) r.score += r.details.zip === zip ? .5 : -.4; if (ctx) r.score += r.details.city === ctx.title ? .4 : -.1; push(r); hasAddr = true; }
        if (!L.length && !full.length && best > .8) push(this.street(st[0][0], .7 + .3 * best, near));
      }
    }
    // 3. streets
    if (!xs) { const al = STREETALIAS[body], t = streetTokens(al || w); if (!/^\d{1,5}$/.test(w[0]) || w.length <= 2 && TYPE[w.at(-1)] || w.length === 1 || isOrd(t[0])) for (const [s, quality, sc] of this.matchStreets(t, open, near, limit + 2)) if (!hasAddr || quality > .8) push(this.street(s, .25 + sc * (al ? 1.35 : 1) + (t.some(isType) ? .3 : 0) + (quality > .97 ? .2 : 0), near)); }
    // 4. places
    const pq = PLACEALIAS[body] || body;
    for (const p of this.places) {
      let s = 0; if (p.key === pq) s = p.kind === 'island' || p.kind === 'water' ? 1.8 : 2.2; else if (p.key.startsWith(pq) && pq.length > 1) s = .95 + .4 * pq.length / p.key.length; else if ((' ' + p.key).includes(' ' + pq) && pq.length > 2) s = .85; else if (budget(pq)) { const k = budget(pq), d = pop(maskOf(pq) & ~p.mask) > k ? k + 1 : editDistance(pq, p.key, k, open); if (d <= k) s = 1.85 - .3 * d; }
      if (s) push(this.place(p, s + .45 * p.w + .1 * this.prox(p.ll, near)));
    }
    // 5. category
    const it = this.intent(full === nq ? nq : full);
    if (it && (!kinds || kinds.includes('poi'))) {
      const list = it.cat !== undefined ? this.byCat[it.cat] : this.bySub[it.sub], c = it.at ? it.at.ll : near, top = []; const strong = it.asked || it.q === 1, reach = FAR[this.cats[it.cat]] || 700;
      for (const i of list) { const ll = [BBOX[0] + this.px[i] * QX, BBOX[1] + this.py[i] * QY]; if (restrict && !inside(ll, restrict)) continue; top.push([i, (strong ? 1.55 : .8 + .35 * it.q) + .8 * (1 - this.prank[i] / 1000) + (c ? .95 / (1 + dist(ll, c) / reach) : 0)]); }
      top.sort((a, b) => b[1] - a[1]); for (const [i, s] of top.slice(0, limit)) push(this.poi(i, s));
      if (it.at || it.asked) { out.sort((a, b) => b.score - a.score); if (out.length >= limit && it.asked) return this.finish(out, q, limit); }
    }
    // 5b. "walgreens near brickell", "starbucks brickell": a name plus a place, when the words are not a name by themselves
    if (!xs && !hasAddr && !POIALIAS[nq] && (!it || !it.at)) {
      const m = /^(.+?) (near|in|at|around|by) (.+)$/.exec(nq); let head = m && m[1], tail = m && m[3], whole = false;
      if (!m) for (let k = w.length - 1; k > 0 && !head; k--) { const p = PLACEALIAS[w.slice(k).join(' ')] || w.slice(k).join(' '); if (this.places.some(x => x.key === p)) { head = w.slice(0, k).join(' '); tail = p; } }
      if (head && STOP.has(head.split(' ').at(-1))) head = '';
      if (head) { const e = this.matchPois(nq.split(' '), open, null, null, 1, false)[0]; whole = !!e && norm(this.pname[e[0]]).startsWith(nq); }
      const at = head && !whole && this.findPlace(tail, !!m);
      if (at) {
        const N = this.matchPois(head.split(' '), false, at.ll, restrict, 60, false).filter(([i]) => (norm(this.pname[i]) + ' ').startsWith(head + ' ')).map(([i]) => [i, dist([qlon(this.px[i]), qlat(this.py[i])], at.ll)]).filter(x => x[1] < 6000).sort((a, b) => a[1] - b[1]);
        for (const [i, d] of N.slice(0, limit)) push(this.poi(i, 3.2 + .3 / (1 + d / 500)));
      }
    }
    // 6. named POIs, falling back to more typo tolerance only when strict matching is thin
    const alias = POIALIAS[nq], pt = alias ? alias.split(' ') : nq.split(' ');
    let P = this.matchPois(pt, open && !alias, near, restrict, limit * 2, false);
    const cover = P.length && P[0][1] > 1.3;
    if (P.length < limit || !cover) { const F = this.matchPois(pt, open && !alias, near, restrict, limit * 2, true), have = new Set(P.map(p => p[0])); for (const f of F) if (!have.has(f[0])) P.push(f); }
    if (P.length < 3 && pt.length > 1) for (let i = 0; i + 1 < pt.length; i++) { const j = [...pt.slice(0, i), pt[i] + pt[i + 1], ...pt.slice(i + 2)]; if (this.vocab.has(pt[i] + pt[i + 1]) >= 0 || i + 2 === pt.length) P.push(...this.matchPois(j, open, near, restrict, limit, false).map(p => [p[0], p[1] - .1])); }
    if (P.length < 3) for (let i = 0; i < pt.length; i++) { const t = pt[i]; for (let c = 3; c + 2 < t.length; c++) if (this.vocab.has(t.slice(0, c)) >= 0 && this.vocab.has(t.slice(c)) >= 0) P.push(...this.matchPois([...pt.slice(0, i), t.slice(0, c), t.slice(c), ...pt.slice(i + 1)], open, near, restrict, limit, false).map(p => [p[0], p[1] - .15])); }
    if (!P.length && !out.length && pt.length > 2) for (let i = 0; i < pt.length; i++) P.push(...this.matchPois(pt.filter((_, k) => k !== i), open, near, restrict, limit, true).map(p => [p[0], p[1] - .4]));
    for (const [i, s] of P) push(this.poi(i, alias ? s + .8 : s));
    if (!out.length && zip) { const z = this.places.find(p => p.kind === 'zip' && p.key === zip); if (z) push(this.place(z, .5)); }      // unknown street, known area
    return this.finish(out, q, limit);
  }
  finish(out, q, limit) {
    out.sort((a, b) => b.score - a.score); const res = [];
    for (const r of out) {
      if (res.length >= limit) break;
      if (res.some(o => o.id === r.id || o.kind === r.kind && o.title === r.title && dist(o.lonlat, r.lonlat) < (r.kind === 'poi' ? 60 : 250))) continue;
      r.highlights = highlight(q, r.title); res.push(r);
    }
    return res;
  }
  nearby(cat, ll, limit = 20, { restrict = null, maxDist = 20000 } = {}) {
    let list; const it = this.cats.indexOf(cat); if (it >= 0) list = this.byCat[it]; else { const v = this.intents.get(norm(cat)); if (!v) return []; list = v.cat !== undefined ? this.byCat[v.cat] : this.bySub[v.sub]; }
    const a = []; for (const i of list) { const p = [BBOX[0] + this.px[i] * QX, BBOX[1] + this.py[i] * QY], d = dist(p, ll); if (d <= maxDist && inside(p, restrict)) a.push([i, d]); }
    return a.sort((x, y) => x[1] - y[1]).slice(0, limit).map(([i, d]) => ({ ...this.poi(i, 1 / (1 + d / 1000)), distance: d }));
  }
  /** What is here: nearest address (within 120 m), else intersection/street, else neighbourhood. `nearby` carries the closest POI and junction. */
  reverse(ll) {
    let ai = -1, ad = 1200, xi = -1, xd = 1200, pi = -1, pd = 60;
    this.ring(this.agrid, ll, (i, d) => { if (d < ad) { ad = d; ai = i; } }, r => r > ad);
    this.ring(this.xgrid, ll, (i, d) => { if (d < xd) { xd = d; xi = i; } }, r => r > xd);
    this.ring(this.pgrid ??= this.grid(this.px, this.py), ll, (i, d) => { const e = d + this.prank[i] * .02; if (d < 60 && e < pd) { pd = e; pi = i; } }, r => r > 60);
    let hood = null, hd = Infinity; for (const p of this.places) if (p.kind !== 'zip' && p.kind !== 'water') { const d = dist(p.ll, ll) * (p.kind === 'city' ? 1.6 : 1); if (d < hd && p.w > .4) { hd = d; hood = p; } }
    const near = { poi: pi < 0 ? null : this.poi(pi, 0), intersection: xi < 0 ? null : { ...this.intersection(xi, 0), distance: xd }, place: hood && hd < 4000 ? hood.title : null };
    let r; if (ai >= 0 && ad < 120) r = this.address(this.ag[ai], this.an[ai], this.ax[ai], this.ay[ai], 1, ad < 40 ? 'ROOFTOP' : 'GEOMETRIC_CENTER');
    else if (xi >= 0 && xd < 300) r = this.intersection(xi, 1);
    else if (hood && hd > 500 && ad > 250 && (r = this.places.filter(p => p.kind === 'water' && dist(p.ll, ll) < 4500).sort((a, b) => dist(a.ll, ll) - dist(b.ll, ll))[0])) r = this.place(r, 1);
    else r = hood && hd < 2500 ? this.place(hood, 1) : { kind: 'place', title: `${ll[1].toFixed(5)}, ${ll[0].toFixed(5)}`, subtitle: 'Dropped pin', cat: 'coordinate', icon: 'place', lonlat: ll, score: 1, id: 'c' + ll, precision: 'APPROXIMATE', details: {} };
    r.distance = dist(r.lonlat, ll); r.nearby = near; return r;
  }
  /** Keystroke session: query() resolves to null when a newer keystroke has been issued, so stale lists never overwrite newer ones. */
  session(opts = {}) { return createSession((q, o) => this.search(q, o), opts); }
}
/** Works with a sync engine or an async (worker) one. */
export function createSession(run, base = {}) {
  let seq = 0; return { async query(q, opts = {}) { const id = ++seq; await null; if (id !== seq) return null; const results = await run(q, { ...base, ...opts }); return id === seq ? { seq: id, q, results } : null; } };
}
/** [start, end) character ranges of title words that the query matched. */
export function highlight(q, title) {
  const Q = words(q), S = new Set([...streetTokens(Q), ...Q.map(w => TYPE[w] || DIR[w] || w)]), out = [], rx = /[\p{L}\p{N}'’.]+/gu; let m;
  while ((m = rx.exec(title))) {
    const w = norm(m[0]); if (!w) continue; let n = 0;
    if (Q.includes(w) || S.has(w) || S.has(TYPE[w]) || S.has(DIR[w])) n = m[0].length;
    else for (const t of Q) { if (t.length && w.startsWith(t)) { let k = 0, i = 0; while (i < m[0].length && k < t.length) { k += norm(m[0][i]).length; i++; } n = Math.max(n, i); } else if (budget(t) && editDistance(t, w, budget(t)) <= budget(t)) n = m[0].length; }
    if (n) out.push([m.index, m.index + n]);
  }
  return out;
}
