// Is this the same place? Names are compared strictly: a wrong match is worse than none. No imports.
const D = Math.PI / 180;
export const metres = (a, b, c, d) => { const x = (c - a) * D * Math.cos((b + d) / 2 * D), y = (d - b) * D; return Math.hypot(x, y) * 6371008.8; };
const SHORT = { street: 'st', saint: 'st', avenue: 'ave', av: 'ave', boulevard: 'blvd', road: 'rd', drive: 'dr', place: 'pl', square: 'sq', center: 'ctr', centre: 'ctr', theater: 'theatre', north: 'n', south: 's', east: 'e', west: 'w', and: '', the: '', of: '', building: 'bldg', mount: 'mt', memorial: 'mem' };
const fold = s => String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’'`.]/g, '').replace(/ß/g, 'ss');
const list = s => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(w => SHORT[w] ?? w).filter(Boolean);
/** one spelling for names that differ only in accents, case, small words and usual short forms */
export const norm = s => list(s).join(' ');
// words that say what a thing is, not which one
const TYPE = new Set('station bldg tower towers hotel theatre church school elementary high park beach harbor harbour museum hospital library cemetery cta metro branch ctr statue sculpture monument fountain temple shrine bridge restaurant cafe bar playlot playground fieldhouse chicago roma rome tokyo'.split(' '));
const CITY = new Set(['chicago', 'roma', 'rome', 'tokyo']);
const core = s => list(String(s).replace(/\([^)]*\)/g, ' ')).filter(w => !TYPE.has(w)).join(' ');
/** 2: same name, 1: same apart from words like "station" or "tower" or a part in brackets, 0: different */
export function same(a, b) {
  const x = norm(a), y = norm(b); if (!x || !y) return 0; if (x === y) return 2; const p = norm(String(a).replace(/\([^)]*\)/g, ' ')), q = norm(String(b).replace(/\([^)]*\)/g, ' ')); if (p && p === q) return x === p ? 2 : 1; /* "Cariño (restaurant)" in the data base is Cariño; "Asakusa (Water Bus Station)" on the map is not simply Asakusa */
  const u = core(a), v = core(b); if (!u || u !== v || u.length < 4 || /^\d+$/.test(u)) return 0; const [m, n] = [a, b].map(t => new Set(list(t).filter(w => TYPE.has(w) && !CITY.has(w)))), [few, many] = m.size < n.size ? [m, n] : [n, m]; return [...few].every(w => many.has(w)) ? 1 : 0; // Montrose Beach is not Montrose Harbor
}
// what sort of place, from the map's category or from the words of a data base
const GROUP = [
  ['transit', /station|subway|railway|\bhalt\b|metro|tram|terminal|airport|aerodrome/], ['worship', /worship|church|temple|synagogue|mosque|shrine|cathedral|chapel|basilica|christian|jewish|muslim|buddhist|shinto|parish/],
  ['school', /school|college|university|kindergarten|campus|educat|academy|faculty/], ['hospital', /hospital|clinic|medical|doctors/], ['stage', /theat|cinema|music venue|concert|opera|ballroom|nightclub|arts_centre|jazz club|auditorium|movie/], ['museum', /museum|gallery|library|archive/],
  ['hotel', /hotel|hostel|lodging|motel|inn$/], ['food', /restaurant|cafe|\bbar\b|\bpub\b|fast_food|coffee|cocktail|tavern|diner|bakery|ice_cream|brewery|steakhouse/], ['cemetery', /cemetery|graveyard|burial/], ['nature', /\bpark\b|garden|beach|nature|sanctuary|reserve|playground|pitch|sports|golf|marina|harbou?r|lake|river|pond|\bbay\b|square|plaza|piazza|\bhill\b|island|forest/],
  ['shop', /shop|store|supermarket|grocery|mall|retail|market/], ['monument', /statue|sculpture|monument|memorial|fountain|artwork|obelisk|tomb|column|arch\b|ruins|archaeolog|bridge|attraction|castle|palace|viewpoint/], ['office', /office|bank|police|fire_station|town_hall|courthouse|embassy|consulate|ministry|government/],
];
const plain = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); // café
export const group = s => { const t = plain(s); for (const [g, re] of GROUP) if (re.test(t)) return g; return ''; };
export const groups = s => { const t = plain(s); return GROUP.filter(([, re]) => re.test(t)).map(g => g[0]); };
const BUILT = /building|skyscraper|tower|house|mansion|high-rise|landmark|structure|tourist attraction|heritage/;
// things that share a name with a place and are not that place
const NEVER = /\bstreet\b|\broad\b|avenue|thoroughfare|route|\bline\b|neighbou?rhood|human settlement|quarter|ward|\bevent\b|shooting|attack|crash|fire of|festival|incident|\bbattle\b|disaster|film|series|album|song|human$|newspaper|magazine|radio|broadcast|television|election|riot|former railway|historic district|census|administrative|municipality|chōme|company|enterprise|\bbusiness\b|chain|\bbrand\b|airline|sports team|football club|baseball team|orchestra|class of/;
const HOOD = /neighbou?rhood|suburb|village|hamlet|borough|quarter|\btown\b|\bcity\b/, SETTLED = /neighbou?rhood|quarter|suburb|district|\btown|\bcity|village|hamlet|municipal|settlement|community|commune|borough|ward|urban area|frazione|rione|capital/;
const WIDE = new Set(['nature', 'cemetery', 'school', 'transit', 'hospital']);
/** how far a data base's point may lie from the label */
export const reach = (kind, level) => { if (HOOD.test(kind || '')) return level === 2 ? 1500 : 0; const w = WIDE.has(group(kind)), big = /golf|cemetery|university|airport|aerodrome|harbou?r|marina|beach|nature|reserve|\blake\b/.test(kind || ''); return level === 2 ? big ? 900 : w ? 300 : 120 : w ? 160 : 60; };
/** may something described by `is` be the thing the map calls `kind`? 2 clearly, 1 possibly, 0 no */
export function fits(kind, is, name = '') {
  const t = String(is || '').toLowerCase().replace(/(office|commercial|retail|bank) (building|tower|block)/g, 'building'); const boat = /ferry|water ?bus|boat/; if (t && boat.test(`${kind} ${name}`.toLowerCase()) !== boat.test(t) && /transit/.test(groups(kind) + '') && /transit/.test(groups(t) + '')) return 0; if (HOOD.test(kind || '')) return SETTLED.test(t) && !/station|event|street|shooting/.test(t) ? 2 : 0; if (!t) return 1; const a = groups(kind), b = groups(t);
  const lands = a.some(g => b.includes(g)); if (lands) return 2; const never = NEVER.test(t) && !(BUILT.test(t) && !/district|street/.test(t)); if (never && !/district|street|quarter/i.test(name)) return 0;
  if (!a.length || !b.length) return 1; if (BUILT.test(t) && !a.some(g => g === 'nature' || g === 'transit' || g === 'food' || g === 'shop')) return 1;
  const pair = [a, b].map(g => g[0]).sort().join(); return /^(monument,(museum|worship|stage|nature|office)|museum,(nature|office|stage)|museum,school|food,(hotel|stage)|(nature|monument),monument|monument,nature|hotel,monument|hospital,office|monument,office|monument,stage|office,school)$/.test(pair) ? 1 : 0;
}
// businesses inside a building that bears a similar name
const INSIDE = new Set(['food', 'shop', 'office', 'museum', 'nature']);
/** the one item that is surely this place, or null. what: { name, names, lon, lat, kind }; items: { lon, lat, names, is, gone } */
export function pickSame(what, items) {
  let best = null, bs = 0; const N = [what.name, ...(what.names || [])].filter(Boolean);
  for (const it of items) {
    if (it.gone) continue; const d = metres(what.lon, what.lat, it.lon, it.lat); if (d > 1500) continue; let lv = 0; for (const a of N) { for (const b of it.names) { lv = Math.max(lv, same(a, b)); if (lv === 2) break; } if (lv === 2) break; } if (!lv || d > (what.r || reach(what.kind, lv))) continue;
    const f = fits(what.kind, it.is || it.d, what.name); if (!f || f < 2 && it.is && /^(food|shop|office)$/.test(group(what.kind)) || lv === 1 && f < 2 && (groups(`${it.is}, ${it.d || ''}`).length || groups(what.kind).some(g => INSIDE.has(g)))) continue; /* "Chase" the bank is not Chase Tower */ const s = lv * 4 + f * 2 + 1 / (1 + d / 40); if (s > bs) { bs = s; best = { it, level: lv, fit: f, d }; }
  }
  return best;
}
