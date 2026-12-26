// What is known about the labelled places of an area, from open data, and nothing written by hand:
// OpenStreetMap tags (Overture base archive; Overpass for a single place), Overture places, Wikidata, Wikipedia, Wikimedia Commons.
// The page asks through a worker of this module. A fact with partial: true was made while Wikidata did not answer: ask again later.
//   detailsFor(area, { wiki, signal }) -> Fact[]      for drawing: sizes, heights, sports, surfaces (area: [w, s, e, n] in degrees or { z, x, y })
//   cardFor({ name, osm, lon, lat, kind }, { signal, onpart }) -> Fact + text, picture     for a place card
//   placeLine(fact) -> 'Opened 1926, 5 floors, by Huszagh & Hill'; sourcesOf(fact) -> [[name, link], ...]; factFor(facts, what)
import { baseTile, BASEZ } from './base.js';
import { landFacts } from './land.js';
import { wikiTile, wikiNames, wikiItems, addWiki, kindOf, isBuilt, article, picture } from './wiki.js';
import { once } from './keep.js';
import { pickSame, same, metres, fits } from './names.js';
import { osmTags, placesOf, pickPlace, addPlace, tagsOf } from './shops.js';
const X = (lon, z) => (lon + 180) / 360 * 2 ** z, Y = (lat, z) => { const s = Math.sin(lat * Math.PI / 180); return (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z; };
const page = typeof document !== 'undefined';
const boxOf = a => { if (Array.isArray(a)) return a; const n = 2 ** a.z, la = v => Math.atan(Math.sinh(Math.PI * (1 - 2 * v / n))) * 180 / Math.PI; return [a.x / n * 360 - 180, la(a.y + 1), (a.x + 1) / n * 360 - 180, la(a.y)]; };
const tilesOf = (b, z, most) => { const o = []; for (let x = Math.floor(X(b[0], z)); x <= Math.floor(X(b[2], z) - 1e-9); x++) for (let y = Math.floor(Y(b[3], z)); y <= Math.floor(Y(b[1], z) - 1e-9); y++) o.push([x, y]); return o.slice(0, most); };
/** land facts of a z13 tile: decoded once, then kept small */
export const landTile = (x, y, o) => once('tile', `l1/${x}/${y}`, 30, async () => { const u = await baseTile(x, y, o); return u ? landFacts(u, x, y, BASEZ) : []; });

// ---------- the page hands decoding to a worker, which goes away when nothing has been asked for a while
let W = null, seq = 0, rest; const wait = new Map();
function remote(fn, args, signal, part) {
  if (!W) { try { W = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); } catch { return null; } W.onmessage = ({ data: m }) => { const w = wait.get(m.id); if (!w) return; if (m.part) return w.part?.(m.part); wait.delete(m.id); m.error ? w.no(new Error(m.error)) : w.ok(m.value); idle(); }; W.onerror = e => { e.preventDefault?.(); stop('worker failed'); }; }
  clearTimeout(rest); const id = ++seq; return new Promise((ok, no) => { wait.set(id, { ok, no, part }); W.postMessage({ id, fn, args }); signal?.addEventListener('abort', () => { if (wait.delete(id)) { W?.postMessage({ stop: id }); no(signal.reason); idle(); } }, { once: true }); });
}
function idle() { if (!wait.size) { clearTimeout(rest); rest = setTimeout(() => stop(), 15000); } }
function stop(why) { W?.terminate(); W = null; for (const w of wait.values()) w.no(new Error(why || 'stopped')); wait.clear(); }
const run = (fn, args, signal, part) => (page && remote(fn, args, signal, part)) || local[fn](...args, { signal, part });

const LAND = /park|garden|beach|nature|reserve|golf|marina|harbou?r|cemetery|station|railway|subway|school|college|university|hospital|playground|stadium|viewpoint|lake|artwork|monument|island/;
export const local = {
  async area(a, wiki, { signal } = {}) {
    const b = boxOf(a), L = (await Promise.all(tilesOf(b, BASEZ, 9).map(([x, y]) => landTile(x, y, { signal }).catch(() => [])))).flat().filter(f => { if (!f.rings) return f.lon >= b[0] && f.lon <= b[2] && f.lat >= b[1] && f.lat <= b[3]; const r = f.rings[0]; let w = 1e9, s = 1e9, e = -1e9, n = -1e9; for (let i = 0; i < r.length; i += 2) { w = Math.min(w, r[i]); e = Math.max(e, r[i]); s = Math.min(s, r[i + 1]); n = Math.max(n, r[i + 1]); } return e >= b[0] && w <= b[2] && n >= b[1] && s <= b[3]; });
    if (!wiki) return L; const items = []; for (const [x, y] of tilesOf(b, 14, 9)) items.push(...(await wikiTile(x, y, { signal })) || []); const byQ = new Map(items.map(o => [o.q, o])), used = new Set();
    for (const f of L) { const o = f.wikidata ? byQ.get(f.wikidata) : f.name ? pickSame({ ...f, kind: f.kind + ' ' + f.cls }, items)?.it : null; if (o && !o.gone) { used.add(o.q); addWiki(f, o, f.wikidata ? .9 : .75); } }
    for (const o of items) if (!used.has(o.q) && !o.gone && isBuilt(o) && (o.h || o.fl || o.mat || o.y || o.arch) && o.lon >= b[0] && o.lon <= b[2] && o.lat >= b[1] && o.lat <= b[3]) L.push(addWiki({ id: o.q, osm: '', name: o.names[0], names: o.names, kind: kindOf(o), is: o.is, lon: o.lon, lat: o.lat, rings: null }, o, .8));
    return L;
  },
  /** What the tiles around a place say about it, joined with its own OpenStreetMap tags. When those take long, part() gets the card without them first. */
  async card(w, { signal, part } = {}) {
    const x = Math.floor(X(w.lon, 14)), y = Math.floor(Y(w.lat, 14)), fx = X(w.lon, 14) - x, fy = Y(w.lat, 14) - y, edge = [[x, y]]; if (fx < .12 || fx > .88) edge.push([fx < .5 ? x - 1 : x + 1, y]); if (fy < .12 || fy > .88) edge.push([x, fy < .5 ? y - 1 : y + 1]);
    const near = Promise.all(edge.map(([a, b]) => wikiNames(a, b, { signal }))), shops = placesOf(x, y, { signal }).catch(() => []), land = LAND.test(w.kind), asked = osmTags(w.osm, { signal });
    const build = async (tags, last) => {
      const f = { id: w.osm || w.name, osm: w.osm || '', name: w.name, kind: w.kind || '', lon: w.lon, lat: w.lat, src: {}, conf: {} }; if (tags) tagsOf(tags, f); else if (last && land) { const l = await landTile(x >> 1, y >> 1, { signal }).catch(() => []), m = w.osm ? l.find(q => q.osm === w.osm) : l.find(q => q.name === w.name && metres(q.lon, q.lat, w.lon, w.lat) < 400); if (m) for (const k in m.src) if (!(k in f)) { f[k] = m[k]; f.src[k] = m.src[k]; f.conf[k] = m.conf[k]; } }
      const N = await near; if (N.includes(null)) f.partial = true; const names = [tags?.['name:en'], tags?.name, tags?.alt_name, tags?.official_name, tags?.old_name].filter(Boolean); let o;
      if (f.wikidata) { const L = await wikiItems([{ q: f.wikidata, lon: w.lon, lat: w.lat }], { signal }); if (!L) f.partial = true; o = L?.[0]; } // an id given by the mapper is trusted, whatever the names
      else { const like = N.flatMap(l => l || []).filter(i => metres(w.lon, w.lat, i.lon, i.lat) < 1500 && i.names.some(n => same(w.name, n) || names.some(m => same(m, n)))).slice(0, 12), L = await wikiItems(like, { signal }); if (!L) f.partial = true; o = pickSame({ ...f, names }, L || [])?.it; }
      if (o) addWiki(f, o, f.wikidata ? .9 : .75); const p = pickPlace({ ...f, name: w.name }, await shops); if (p) addPlace(f, p); return f;
    };
    let t; const first = await Promise.race([asked, new Promise(ok => { t = setTimeout(() => ok(undefined), 1200); })]); clearTimeout(t); if (first !== undefined) return build(first, true);
    if (part) build(null, false).then(f => { if (!done && Object.keys(f.src).length) part(f); }, () => {}); let done = false; const f = await build(await asked, true); done = true; return f;
  },
};
/** never rejects, except when the caller aborts */
export async function detailsFor(area, { wiki = false, signal } = {}) { try { return await run('area', [area, wiki], signal); } catch (e) { if (signal?.aborted) throw e; return []; } }
/** facts of one place at once, then again through onpart when the article and the picture are there */
export async function cardFor(what, { signal, onpart, text = true, image = true } = {}) {
  let f; try { f = await run('card', [what], signal, onpart); } catch (e) { if (signal?.aborted) throw e; return null; } onpart?.(f);
  const [a, p] = await Promise.all([text && f.wikipedia ? article(f.wikipedia, { signal }) : null, image && f.image ? picture(f.image, { signal }) : null]); if (a) { f.text = a.text; f.textUrl = a.url; } if (p) f.picture = p; if (a || p) onpart?.(f); return f;
}
/** the fact that is surely about this thing, or null */
export function factFor(facts, { name, osm, lon, lat, kind = 'building', r = 60 }) {
  if (osm) { const f = facts.find(q => q.osm === osm); if (f) return f; } if (!name) return null; let best = null, bd = r; for (const f of facts) { const d = metres(lon, lat, f.lon, f.lat); if (d >= bd || !(same(name, f.name) === 2 || f.names?.some(n => same(name, n) === 2)) || !fits(kind, f.is || f.kind, name)) continue; bd = d; best = f; } return best;
}
const FT = 3.28084, cap = s => s && s[0].toUpperCase() + s.slice(1), WHO = /^(unknown|unspecified|anonymous)/i;
/** one short line for a card in the game, or '' */
export function placeLine(f, { metric = false } = {}) {
  if (!f) return ''; const o = [], len = m => metric ? `${Math.round(m)} m` : `${Math.round(m * FT)} ft`; if (f.description && f.description.length < 90) o.push(cap(f.description)); else if (f.cuisine) o.push(cap(f.cuisine.slice(0, 2).join(' and '))); else if (f.sport) o.push(cap(f.sport.join(' and ').replace(/_/g, ' '))); else if (f.category) o.push(cap(f.category));
  const g = []; if (f.year && f.conf.year >= .6 && Math.abs(f.year) < 2100) g.push(f.year < 0 ? `from ${-f.year} BC` : `from ${f.year}`); if (f.height > 2) g.push(`${len(f.height)} tall`); if (f.floors > 1) g.push(`${Math.round(f.floors)} floors`); if (f.architect && !WHO.test(f.architect)) g.push('by ' + f.architect); if (f.capacity > 100) g.push(`${Math.round(f.capacity).toLocaleString('en-US')} places`); if (g.length) o.push(cap(g.slice(0, 3).join(', '))); if (!o.length && f.address) o.push(f.address); return o.join('. ');
}
const CREDIT = { osm: ['OpenStreetMap', 'https://www.openstreetmap.org/copyright'], overture: ['Overture Maps', 'https://docs.overturemaps.org/attribution/'], wikidata: ['Wikidata', 'https://www.wikidata.org/'] };
export function sourcesOf(f) { const s = new Set(Object.values(f.src || {})), o = []; for (const k of ['osm', 'overture', 'wikidata']) if (s.has(k)) o.push(k === 'wikidata' && f.wikidata ? ['Wikidata', 'https://www.wikidata.org/wiki/' + f.wikidata] : CREDIT[k]); if (f.text) o.push(['Wikipedia, CC BY-SA', f.textUrl]); return o; }
/** For the game: name and one line about a place, or null when nothing certain is known. Ask when the player stands still near a named place, not while driving past. */
export async function placeCard(what, { signal, metric } = {}) { const f = await cardFor(what, { signal, text: false, image: false }), line = placeLine(f, { metric }); return line ? { title: f.name, line, sources: sourcesOf(f), fact: f } : null; }
