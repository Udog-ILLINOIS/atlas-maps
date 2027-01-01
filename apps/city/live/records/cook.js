// Cook County (Chicago and its suburbs): what the assessor wrote down about every house and small apartment building. Open data, no key.
// Lots with their position come from the parcel list, the description from the improvement list; they share the parcel number.
const HOST = 'https://datacatalog.cookcountyil.gov/resource/', LOTS = 'nj4t-kc8j', HOMES = 'x54s-btds', N = 250;
export const cook = {
  id: 'cook', attribution: 'Building records: Cook County Assessor', link: 'https://datacatalog.cookcountyil.gov/',
  near: (lon, lat) => lon > -88.27 && lon < -87.52 && lat > 41.46 && lat < 42.16,
  /** box: [west, south, east, north]; ask(url) -> parsed JSON. -> [[lon, lat, record]] */
  async load([w, s, e, n], ask) {
    const url = (d, o) => HOST + d + '.json?' + new URLSearchParams(o), lots = await ask(url(LOTS, { $select: 'pin,class,lon,lat', $where: `year='2023' AND lon::number>=${w} AND lon::number<${e} AND lat::number>=${s} AND lat::number<${n} AND class!='299'`, $limit: '30000' }));
    const at = new Map(), out = []; for (const p of lots) { const c = p.class || ''; if (c[0] === '2' && !/^2(00|01|41|40)$/.test(c)) at.set(p.pin, p); else if (c[0] === '3') out.push([+p.lon, +p.lat, { units: c === '318' ? 0 : 7, kind: 'flats' }]); }
    const pins = [...at.keys()].sort(), jobs = []; for (let i = 0; i < pins.length; i += N) jobs.push(pins.slice(i, i + N)); // neighbours have neighbouring numbers
    const one = async () => { for (let l; (l = jobs.shift());) for (const r of await ask(url(HOMES, { $select: 'pin,class,char_yrblt,char_type_resd,char_ext_wall,char_roof_cnst,char_apts,char_gar1_size,char_gar1_att,char_bsmt,char_porch', $where: `year=2025 AND pin in(${l.map(p => `'${p}'`).join()})`, $limit: '3000' }))) { const p = at.get(r.pin); if (p) out.push([+p.lon, +p.lat, homeOf(r)]); } };
    await Promise.all([one(), one(), one(), one()]); return out;
  },
};
const UNITS = { two: 2, three: 3, four: 4, five: 5, six: 6 }, WALL = { masonry: 'brick', frame: 'siding', stucco: 'stucco', 'frame + masonry': 'mixed' };
/** One line of the assessor's list -> { kind, units, floors, attic, wall, pitched, year, garage } ; what it does not say is left out */
export function homeOf(r) {
  const o = {}, low = k => String(r[k] || '').toLowerCase(), t = low('char_type_resd'), f = parseFloat(t), y = Math.round(+r.char_yrblt), roof = low('char_roof_cnst'), wall = WALL[low('char_ext_wall')];
  o.units = UNITS[low('char_apts')] || 1; o.kind = o.units > 1 ? 'flats' : /^2(10|95)$/.test(r.class) ? 'row' : 'house';
  if (f) { o.floors = Math.floor(f); if (f % 1) o.attic = true; if (/\+/.test(t)) o.more = true; } if (y > 1700 && y < 2100) o.year = y; if (wall) o.wall = wall;
  if (/shingle|slate|shake|tile/.test(roof)) o.pitched = true; else if (/tar/.test(roof)) o.pitched = false; if (low('char_gar1_att') === 'yes' && parseFloat(low('char_gar1_size')) > 0) o.garage = parseFloat(low('char_gar1_size')); const b = String(r.char_bsmt || ''), po = String(r.char_porch || ''); if (/^(Full|Partial|Slab|Crawl)/.test(b)) o.bsmt = b.split(' ')[0]; if (po && po !== 'None') o.porch = po; return o;
}
