// Wikidata (CC0), Wikipedia (CC BY-SA) and Wikimedia Commons, asked politely: one z14 tile at a time and one request at a time, only what is near the view,
// kept 60 days, and left alone when they say "too many". They see the map tile (about 2 km) or the place asked for, and nothing about the player.
import { once } from './keep.js';
import { hostOf, polite } from '../backoff.js';
import { groups } from './names.js';
const WDQS = 'https://query.wikidata.org/sparql', DAYS = 60, BATCH = 120, MOST = 720; // items per question and per tile
export const net = { fetch: (...a) => fetch(...a) }; // replaced in tests
const pause = ms => new Promise(r => setTimeout(r, ms));
let line = Promise.resolve(); const queued = f => { const p = line.then(f, f); line = p.catch(() => {}); return p; };
async function ask(url, { signal, ms = 20000, accept = 'application/json' } = {}) {
  const g = hostOf(url); return polite(g, async () => { const s = signal && AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms), r = await net.fetch(url, { headers: { Accept: accept }, credentials: 'omit', signal: s });
    if (r.status === 429 || r.status === 503) { r.body?.cancel(); g.fail(); g.until = Math.max(g.until, Date.now() + Math.min(600, +r.headers.get('retry-after') || 30) * 1000); } if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status }); return r; }, { tries: 2, pause: 1500, signal });
}
/** SPARQL answer as rows of plain strings */
async function rows(q, signal) {
  const s = await (await ask(`${WDQS}?query=${encodeURIComponent(q)}`, { signal, accept: 'text/tab-separated-values' })).text(); if (!s.startsWith('?')) throw new Error('not a table');
  return s.trim().split('\n').slice(1).map(l => l.split('\t').map(v => { if (v[0] === '<') return v.slice(1, -1); if (/^"\d+"\^\^/.test(v)) return v.slice(1, v.indexOf('"', 1)); const m = /^"((?:[^"\\]|\\.)*)"/.exec(v); return m ? m[1].replace(/\\(["\\nt])/g, (_, c) => c === 'n' || c === 't' ? ' ' : c).replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))) : v; }));
}
const LANG = '"en","mul","es","fr","de","it","pt","nl","pl","ja","zh","ko","ru"';
const deg = (z, x, y) => { const n = 2 ** z, la = v => Math.atan(Math.sinh(Math.PI * (1 - 2 * v / n))) * 180 / Math.PI; return [x / n * 360 - 180, la(y + 1), (x + 1) / n * 360 - 180, la(y)].map(v => +v.toFixed(5)); };
const Q = s => +s.slice(s.lastIndexOf('/Q') + 2), n1 = v => { const x = parseFloat(v); return Number.isFinite(x) ? Math.round(x * 10) / 10 : undefined; }, year = v => { const m = /^(-?\d{1,6})-/.exec(v); return m ? +m[1] : undefined; };
/** the names around a place: { q, lon, lat, names, links }[]; null when Wikidata does not answer. One question per z14 tile. */
export const wikiNames = (x, y, { signal } = {}) => once('tile', `w1/${x}/${y}`, DAYS, () => queued(async () => {
  signal?.throwIfAborted(); const [w, s, e, n] = deg(14, x, y), M = new Map();
  for (const [i, c, l, k] of (await rows(`SELECT DISTINCT ?i ?c (STR(?l) AS ?n) ?k ?a WHERE { SERVICE wikibase:box { ?i wdt:P625 ?c . bd:serviceParam wikibase:cornerSouthWest "Point(${w} ${s})"^^geo:wktLiteral ; wikibase:cornerNorthEast "Point(${e} ${n})"^^geo:wktLiteral . } ?i wikibase:sitelinks ?k . { ?i rdfs:label ?l FILTER(LANG(?l) IN (${LANG})) BIND(IF(LANG(?l) = "en", 0, IF(LANG(?l) = "mul", 1, 2)) AS ?a) } UNION { ?i skos:altLabel ?l FILTER(LANG(?l) IN ("en","mul")) BIND(3 AS ?a) } }`, signal)).sort((a, b) => parseInt(a[4]) - parseInt(b[4]))) {
    const p = /Point\((\S+) (\S+)\)/.exec(c); if (!p) continue; const q = Q(i); let o = M.get(q); if (!o) M.set(q, o = { q: 'Q' + q, lon: +(+p[1]).toFixed(6), lat: +(+p[2]).toFixed(6), names: [], is: '', links: +k || 0 }); if (o.names.length < 24 && !o.names.includes(l)) o.names.push(l);
  }
  return [...M.values()].sort((a, b) => b.links - a.links).slice(0, 2500);
})).catch(e => { if (signal?.aborted) throw e; return null; });
/** -> items: { q, lon, lat, names, is, links, d, h, top, fl, y, yo, gone, cap, img, web, wp, arch, sty, mat, col, ele, wid, len }, all in Wikidata's words; lengths in metres */
export const wikiTile = (x, y, { signal } = {}) => once('tile', `w2/${x}/${y}`, DAYS, async () => {
  const N = await wikiNames(x, y, { signal }); if (!N) throw new Error('no names'); const L = N.slice(0, MOST).map(o => ({ ...o, is: '' }));
  for (let i = 0; i < L.length; i += BATCH) { if (i) await pause(400); await queued(() => facts(L.slice(i, i + BATCH), signal)); } return L;
}).catch(e => { if (signal?.aborted) throw e; return null; });
/** the same for a few items only; null when Wikidata does not answer */
export const wikiItems = (L, { signal } = {}) => L.length ? once('card', 'q/' + L.map(o => o.q).sort().join(), DAYS, async () => { const C = L.map(o => ({ names: [], ...o, is: '' })); await queued(() => facts(C, signal)); return C; }).catch(e => { if (signal?.aborted) throw e; return null; }) : Promise.resolve([]);
/** fills items in place */
async function facts(L, signal) {
  const by = new Map(L.map(o => [+o.q.slice(1), o]));
  const R = await rows(`SELECT ?i ?k ?v WHERE { VALUES ?i { ${L.map(o => 'wd:' + o.q).join(' ')} }
{ ?i schema:description ?w FILTER(LANG(?w) = "en") BIND(STR(?w) AS ?v) BIND("d" AS ?k) }
UNION { VALUES (?p ?k) { (wdt:P1101 "fl") (wdt:P571 "y") (wdt:P1619 "yo") (wdt:P576 "gone") (wdt:P3999 "gone") (wdt:P1083 "cap") (wdt:P18 "img") (wdt:P856 "web") } ?i ?p ?v }
UNION { VALUES (?p ?s ?k) { (p:P2048 psn:P2048 "h") (p:P2044 psn:P2044 "ele") (p:P2049 psn:P2049 "wid") (p:P2043 psn:P2043 "len") } ?i ?p ?st . ?st a wikibase:BestRank ; ?s ?q . ?q wikibase:quantityAmount ?v }
UNION { VALUES (?p ?k) { (wdt:P31 "is") (wdt:P84 "arch") (wdt:P170 "art") (wdt:P149 "sty") (wdt:P186 "mat") (wdt:P462 "col") } ?i ?p ?o . ?o rdfs:label ?w FILTER(LANG(?w) = "en") BIND(STR(?w) AS ?v) }
UNION { ?a schema:about ?i ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?w BIND(STR(?w) AS ?v) BIND("wp" AS ?k) } }`, signal);
  for (const [i, k, v] of R) {
    const o = by.get(Q(i)); if (!o) continue;
    if (k === 'h') { const x = n1(v); if (x > 0) { o.top = Math.max(o.top ?? 0, x); o.h = Math.min(o.h ?? 1e9, x); } } else if (k === 'ele' || k === 'wid' || k === 'len' || k === 'fl' || k === 'cap') { const x = n1(v); if (x > 0) o[k] = Math.max(o[k] ?? 0, x); }
    else if (k === 'y' || k === 'yo') { const x = year(v); if (x) o[k] = Math.min(o[k] ?? 9999, x); } else if (k === 'gone') o.gone = year(v) || 1; else if (k === 'img') o.img ??= safe(v.slice(v.lastIndexOf('/') + 1)); else if (k === 'web') o.web ??= v;
    else if (k === 'is') o.is = o.is ? o.is.includes(v) ? o.is : o.is + ', ' + v : v; else if (k === 'd' || k === 'wp') o[k] ??= v; else if (!(o[k] ||= []).includes(v) && o[k].length < 4) o[k].push(v);
  }
  for (const o of L) if (/demolished|destroyed|\b(former|razed) (building|hotel|skyscraper|stadium|arena|office building|high-rise|structure|tower|mansion)\b/i.test(`${o.d || ''}, ${o.is}`)) o.gone ||= 1;
}
const safe = s => { try { return decodeURIComponent(s); } catch { return s; } };
const HOUSE = /building|skyscraper|tower|house|hotel|theat|church|cathedral|temple|station|stadium|arena|museum|library|school|hospital|palace|castle|villa|bridge|monument|statue|sculpture|fountain|basilica|shrine|ballroom|cinema|pavilion|mansion|apartment|residential|mill\b/i;
/** adds what Wikidata knows to a fact, never replacing what the map already says */
export function addWiki(f, o, conf = .8) {
  const S = f.src ||= {}, C = f.conf ||= {}, set = (k, v, c = conf) => { if (v === undefined || v === null || v === '' || k in f) return; f[k] = v; S[k] = 'wikidata'; C[k] = c; };
  set('wikidata', o.q); const built = HOUSE.test(o.is), one = o.h === o.top; if (o.h && !(o.h > 1000 && !/peak|mountain/i.test(o.is))) { set('height', o.h, one ? conf : conf - .2); if (!one) set('top', o.top, conf - .1); }
  if (o.fl < 200) set('floors', o.fl); set('year', o.y ?? o.yo, built ? conf - .05 : conf - .3); set('architect', o.arch?.join(', ')); set('artist', o.art?.join(', ')); set('style', o.sty?.join(', ')); set('material', o.mat?.join(', ')); set('colour', o.col?.[0]); set('capacity', o.cap); set('elevation', o.ele); set('width', o.wid); set('length', o.len);
  if (o.d) set('description', o.d); set('image', o.img); set('website', o.web); if (o.wp) set('wikipedia', 'en:' + o.wp); return f;
}
export const kindOf = o => { const g = groups(o.is)[0]; return { transit: 'station', worship: 'sight', monument: 'monument', nature: 'park', school: 'school', shop: 'shop', food: 'food', cemetery: 'cemetery', hospital: 'hospital' }[g] || (HOUSE.test(o.is) ? 'building' : 'other'); };
export const isBuilt = o => HOUSE.test(o.is);
const plain = s => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
/** first sentences of the English article: { text, url } or null */
export async function article(title, { signal } = {}) {
  if (!title) return null; const t = title.replace(/^en:/, ''); if (/^[a-z-]{2,12}:/.test(t) && !title.startsWith('en:')) return null;
  return once('card', 'p/' + t, DAYS, async () => { const u = `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&exintro=1&explaintext=1&exsentences=3&redirects=1&format=json&formatversion=2&origin=*&titles=${encodeURIComponent(t)}`, p = (await (await ask(u, { signal, ms: 9000 })).json()).query?.pages?.[0]; return p?.extract ? { text: plain(p.extract).slice(0, 520), url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(p.title.replace(/ /g, '_')) } : null; }).catch(() => null);
}
/** a picture with who made it and on what terms: { src, page, author, licence, licenceUrl } or null. Without a known licence there is no picture. */
export async function picture(file, { signal, width = 480 } = {}) {
  if (!file || !/\.(jpe?g|png|webp|tiff?)$/i.test(file)) return null;
  return once('card', 'i/' + file, DAYS, async () => { const u = `https://commons.wikimedia.org/w/api.php?action=query&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=${width}&iiextmetadatafilter=Artist|LicenseShortName|LicenseUrl|AttributionRequired|Credit&format=json&formatversion=2&origin=*&titles=${encodeURIComponent('File:' + file)}`, i = (await (await ask(u, { signal, ms: 9000 })).json()).query?.pages?.[0]?.imageinfo?.[0], m = i?.extmetadata; const lic = plain(m?.LicenseShortName?.value); if (!i?.thumburl || !lic) return null; const lu = m.LicenseUrl?.value; return { src: i.thumburl, page: i.descriptionurl, author: plain(m.Artist?.value).slice(0, 90) || 'unknown author', licence: lic, licenceUrl: /^https?:/.test(lu || '') ? lu : null }; }).catch(() => null);
}
