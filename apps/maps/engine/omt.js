// Translator: OpenMapTiles schema (as served by OpenFreeMap) -> the layers and properties our own tiles use, so one tile
// builder, one style and one label engine draw both. Input and output are decoded tiles ({layer: {extent, features}}).
// Reference: https://openmaptiles.org/schema/ (CC-BY 4.0 schema, credited on the map).
const LATIN = /^[\u0000-\u024f\u1e00-\u1eff\u2000-\u206f\u20a0-\u20cf]*$/;
/** the name to draw: the local one if the reader can read it, else the English or romanised one */
export function pick(p) { const n = p.name || p.name_int || p.name_en; if (!n || LATIN.test(n)) return n; const e = p.name_en || p.name_int; return e && LATIN.test(e) ? e : n; }
/** both, for places: English first, the local script under it */
export function both(p) { const n = p.name, e = p.name_en || p.name_int; if (!n) return [e, null]; if (LATIN.test(n)) return [e && LATIN.test(e) ? e : n, null]; return e && LATIN.test(e) ? [e, COMPLEX.test(n) ? null : n] : [n, null]; }
// scripts whose letters join or reorder: fine as a label of their own, not as a second line
export const COMPLEX = /[\u0590-\u109f\u1200-\u137f\u1780-\u17ff\u1800-\u18af\u2d30-\u2d7f\ufb1d-\ufdff\ufe70-\ufeff]/;
const CONT = /^(Africa|Asia|Europe|North America|South America|Oceania|Antarctica)$/;
const ROAD = { motorway: 'motorway', trunk: 'trunk', primary: 'primary', secondary: 'secondary', tertiary: 'tertiary', minor: 'residential', service: 'service', track: 'service', busway: 'service', raceway: 'service' };
const PATH = { footway: 'footway', path: 'footway', bridleway: 'footway', corridor: 'footway', pedestrian: 'pedestrian', cycleway: 'cycleway', steps: 'steps' };
const COVER = { park: 'park', recreation_ground: 'park', village_green: 'park', garden: 'garden', flowerbed: 'garden', allotments: 'garden', golf_course: 'golf', wetland: 'wood', scrub: 'wood', heath: 'grass', orchard: 'garden', vineyard: 'garden' };
const USE = { residential: 'residential', suburb: 'residential', quarter: 'residential', neighbourhood: null, commercial: 'commercial', retail: 'retail', industrial: 'industrial', garages: 'industrial', quarry: 'industrial', railway: 'railway', cemetery: 'cemetery', hospital: 'hospital', school: 'school', kindergarten: 'school', university: 'school', college: 'school', library: 'school', stadium: 'pitch', pitch: 'pitch', track: 'pitch', playground: 'park', theme_park: 'park', zoo: 'park', military: 'military', dam: 'pier', bus_station: 'railway' };
const PLACE = { continent: 'continent', country: 'country', state: 'state', province: 'state', city: 'city', town: 'town', village: 'village', hamlet: 'hamlet', suburb: 'suburb', quarter: 'suburb', borough: 'suburb', neighbourhood: 'neighbourhood', isolated_dwelling: 'hamlet', island: 'island', aboriginal_lands: null };
// street furniture and unnamed clutter never becomes a label
const NOPOI = /^(bicycle_parking|bicycle_rental|parking|motorcycle_parking|gate|lift_gate|bollard|cycle_barrier|sally_port|stile|cattle_grid|swing_gate|toll_booth|border_control|waste_basket|recycling|post_box|telephone|shelter|drinking_water|toilets?|garden|entrance|subway_entrance|train_station_entrance|atm|bus_stop|tram_stop|charging_station|picnic_site|swimming_pool|swimming|pitch|basketball|tennis|playground|office|reservoir|dog_park|basin|brownfield|wastewater_plant)$/;
// how much a kind of place matters to someone reading the map (lower = earlier)
const WEIGHT = [[/^(aerodrome|airport|stadium|museum|zoo|attraction|castle|university|hospital|theme_park|aquarium|station|halt|subway)$/, 0], [/^(park|theatre|library|college|cinema|monument|town_hall|golf_course|golf|marina|beach|gallery|music)$/, 14], [/^(hotel|hostel|lodging|supermarket|grocery|mall|department_store|cafe|restaurant|bar|pub|beer)$/, 34], [/^(school|place_of_worship|fast_food|ice_cream|bakery|bank|pharmacy|police|fire_station|post_office|fuel)$/, 70]];
const SHIELD = { 'us-interstate': 'I ', 'us-highway': 'US ', 'us-state': 'SR ' };
const signed = r => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return a; };

export function translate(T, z) {
  const o = {}, put = (l, ext, f) => (o[l] ??= { extent: ext, features: [] }).features.push(f);
  const each = (l, f) => { const L = T[l]; if (L) for (const q of L.features) f(q, q.props, L.extent); };
  each('landcover', (q, p, E) => { const s = p.subclass; let k = p.class === 'ice' ? 'ice' : p.class === 'sand' ? (s === 'beach' ? 'beach' : 'sand') : p.class === 'rock' ? 'rockland' : p.class === 'farmland' ? 'farm' : COVER[s] || (p.class === 'wood' ? 'wood' : p.class === 'wetland' ? 'wood' : 'grass'); if (q.type === 3) put('landuse', E, { type: 3, props: { kind: k }, geom: q.geom }); });
  each('landuse', (q, p, E) => { const k = USE[p.class]; if (k && q.type === 3) put('landuse', E, { type: 3, props: { kind: k }, geom: q.geom }); });
  each('park', (q, p, E) => {
    if (/marine|aboriginal|historic|hunting/.test(p.class)) return;
    if (q.type === 3) { if (z < 13) put('landuse', E, { type: 3, props: { kind: 'reserve' }, geom: q.geom }); }
    else if (q.type === 1 && p.rank && z > 6 && p.rank <= (z < 10 ? 2 : 6)) put('places', E, { type: 1, props: { name: pick(p), kind: 'reserve', rank: 200 + p.rank * 60 }, geom: q.geom });
  });
  each('water', (q, p, E) => {
    if (p.brunnel === 'tunnel') return; const pool = p.class === 'swimming_pool';
    if (pool && z < 14) return; put('water', E, { type: 3, props: { kind: pool ? 'swimming_pool' : p.class === 'ocean' ? 'sea' : p.class, glow: !pool && p.class !== 'pond' }, geom: q.geom });
  });
  each('waterway', (q, p, E) => { if (p.brunnel !== 'tunnel' && !(p.intermittent && z < 13)) put('waterway', E, { type: 2, props: { kind: p.class, name: z > 8 && /river|canal/.test(p.class) ? pick(p) : undefined }, geom: q.geom }); });
  each('aeroway', (q, p, E) => { if (q.type === 3) put('landuse', E, { type: 3, props: { kind: /runway|taxiway|apron|helipad/.test(p.class) ? p.class : 'aerodrome' }, geom: q.geom }); else if (q.type === 2 && /runway|taxiway/.test(p.class)) put('airlines', E, { type: 2, props: { kind: p.class }, geom: q.geom }); });
  each('transportation', (q, p, E) => {
    const c = p.class || ''; if (p.indoor || /construction$/.test(c)) return;
    if (q.type === 3) { if (c === 'pier' || p.subclass === 'pier') put('landuse', E, { type: 3, props: { kind: 'pier' }, geom: q.geom }); else if (c === 'path' && z === 14) put('landuse', E, { type: 3, props: { kind: 'plaza' }, geom: q.geom }); return; }
    if (q.type !== 2) return;
    if (c === 'ferry') { put('waterway', E, { type: 2, props: { kind: 'ferry' }, geom: q.geom }); return; }
    if (c === 'pier') { put('roads', E, { type: 2, props: { kind: 'pedestrian' }, geom: q.geom }); return; }
    let k = ROAD[c] || (c === 'path' ? PATH[p.subclass] : null);
    if (c === 'rail' || c === 'transit') { if (p.brunnel === 'tunnel' || p.service) return; k = 'rail'; }
    if (!k) return;
    put('roads', E, { type: 2, props: { kind: k, link: p.ramp ? 1 : undefined, bridge: p.brunnel === 'bridge' ? Math.max(1, p.layer | 0) : undefined, tunnel: p.brunnel === 'tunnel' ? 1 : undefined, oneway: p.oneway || undefined, toll: p.toll || undefined, sub: p.service === 'driveway' || p.service === 'parking_aisle' ? 'aisle' : undefined, car: p.access === 'no' || c === 'busway' ? 0 : undefined, foot: p.foot, bike: p.bicycle }, geom: q.geom });
  });
  each('transportation_name', (q, p, E) => {
    if (q.type !== 2 || p.indoor) return; const k = ROAD[p.class] || (p.class === 'path' ? PATH[p.subclass] : null); if (!k) return;
    const R = String(p.ref || '').split(';')[0].trim(), s = SHIELD[p.network] || (/^(I|US) \d/.test(R) ? ' ' : ''), ref = p.ref && String(p.ref).length <= 6 ? (s ? (s + R).trim() : '#' + R) : undefined;
    put('roadnames', E, { type: 2, props: { kind: k, name: z > 10 ? pick(p) : undefined, ref }, geom: q.geom });
  });
  each('building', (q, p, E) => { if (p.hide_3d) return; put('buildings', E, { type: 3, props: { h: p.render_height ?? 5, mh: p.render_min_height || 0, id: q.id ?? p.id ?? 0 }, geom: q.geom }); });
  each('housenumber', (q, p, E) => put('housenumbers', E, { type: 1, props: { n: String(p.housenumber).split(';')[0] }, geom: q.geom }));
  each('boundary', (q, p, E) => { if (p.maritime || p.admin_level === undefined || p.admin_level > 4 || p.admin_level === 3 && z < 7) return; put('boundaries', E, { type: 2, props: { kind: p.disputed ? 'disputed' : p.admin_level === 2 ? 'country' : 'state' }, geom: q.geom }); });
  each('place', (q, p, E) => { const k = PLACE[p.class]; if (!k) return; const [a, b] = both(p); if (a && (k !== 'continent' || CONT.test(a))) put('places', E, { type: 1, props: { name: a, sub: b && !/continent|country|state/.test(k) ? b : undefined, kind: k, rank: p.rank ?? 20, cap: p.capital === 2 ? 1 : 0, w: 1 }, geom: q.geom }); });
  each('water_name', (q, p, E) => {
    const n = p.name_en && LATIN.test(p.name_en) && p.class !== 'lake' ? p.name_en : pick(p); if (!n || /\bpool\b/i.test(n)) return; const k = p.class;
    if (q.type === 2) put('waternames', E, { type: 2, props: { name: n, kind: k }, geom: q.geom });
    else if (q.type === 1) put('places', E, { type: 1, props: { name: n, kind: k === 'ocean' || k === 'sea' && /ocean/i.test(n) ? 'ocean' : k === 'lake' ? 'lake' : 'sea', rank: k === 'lake' ? 300 : 100, w: 1 }, geom: q.geom });
  });
  each('aerodrome_label', (q, p, E) => { if (z < 10 && !p.iata || z < 9 && p.class !== 'international') return; put('pois', E, { type: 1, props: { name: p.iata && z > 10 ? `${pick(p)} (${p.iata})` : z > 10 ? pick(p) : p.iata, cat: 'airport', icon: 'airport', rank: p.class === 'international' ? 1 : p.iata ? 12 : 90, id: q.id ?? p.id }, geom: q.geom }); });
  each('mountain_peak', (q, p, E) => { if (p.rank > 3 || !p.name || p.class !== 'peak' && p.class !== 'volcano' || !(p.ele > 300)) return; put('places', E, { type: 1, props: { name: pick(p), kind: 'peak', rank: p.rank, cap: p.ele, w: 1 }, geom: q.geom }); });
  each('poi', (q, p, E) => {
    const n = pick(p), s = p.subclass, c = p.class; if (!n || p.indoor || NOPOI.test(s) || NOPOI.test(c) || c === 'bus' || s === 'platform' || s === 'artwork') return;
    let w = 105; for (const [re, v] of WEIGHT) if (re.test(s) || re.test(c)) { w = v; break; }
    put('pois', E, { type: 1, props: { name: n, cat: s === c ? s : `${s}_${c}`, icon: s, rank: Math.round(w + Math.min(500, (p.rank || 1)) * 1.7), id: q.id ?? p.id }, geom: q.geom });
  });
  o.live = true; return o;
}
export { LATIN, signed };
