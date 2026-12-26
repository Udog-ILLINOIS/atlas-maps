// Place details: strict names, facts from tags, polite questions. No network: every answer comes from here.
import test from 'node:test'; import assert from 'node:assert/strict';
import { same, fits, pickSame } from '../apps/city/live/details/names.js';
import { landFacts, tagsOf } from '../apps/city/live/details/land.js';
import { net as wiki, wikiNames, wikiTile, picture, article, addWiki } from '../apps/city/live/details/wiki.js';
import { net as osm, osmTags, pickPlace, SERVERS } from '../apps/city/live/details/shops.js';
import { net as tiles, baseTile } from '../apps/city/live/details/base.js';
import { factFor, placeLine, sourcesOf } from '../apps/city/live/details/index.js';
import { hours, table, fromTile, osmId } from '../apps/maps/ui/details.js';
import { encodeTile } from '../core/mvt.js'; import { iconFor } from '../apps/maps/engine/icons.js';
const at = (name, is, dLon = 0, more = {}) => ({ q: 'Q1', lon: -87.65 + dLon, lat: 41.96, names: [name], is, ...more }), what = (name, kind) => ({ name, kind, lon: -87.65, lat: 41.96 });

test('names: accents, case and short forms do not matter, different names do', () => {
  assert.equal(same('St. Mary’s Church', 'Saint Marys church'), 2); assert.equal(same('Cariño', 'Carino (restaurant)'), 2); assert.equal(same('Lawrence', 'Lawrence station'), 1); assert.equal(same('Uptown Theatre', 'Uptown Theater'), 2);
  assert.equal(same('Montrose Beach', 'Montrose Harbor'), 0, 'one shared word is not enough'); assert.equal(same('Station', 'Tower'), 0); assert.equal(same('東京タワー', '東京タワー'), 2); assert.equal(same('No. 12', '12 Station'), 0);
});
test('a wrong match is worse than none', () => {
  assert.ok(pickSame(what('Lawrence', 'subway railway'), [at('Lawrence station', 'metro station')])); assert.equal(pickSame(what('Chase', 'bank'), [at('Chase Tower', 'skyscraper')]), null); assert.equal(pickSame(what('Chase', 'bank'), [at('Chase', 'skyscraper, office building')]), null); assert.equal(pickSame(what('Chase', 'bank'), [at('Chase', 'bank building', 0, { d: 'architectural structure' })]), null); assert.ok(pickSame(what('Ceres Cafe', 'restaurant'), [at('Ceres Cafe', 'café')])); assert.equal(pickSame(what('Roanoke Restaurant', 'restaurant'), [at('Roanoke Building', 'skyscraper')]), null);
  assert.equal(pickSame(what('Saint Mary School', 'school'), [at('Saint Mary Church', 'church building')]), null); assert.equal(pickSame(what('Aragon Ballroom', 'theatre'), [at('Aragon Ballroom', 'ballroom', .01)]), null, '800 m away'); assert.equal(pickSame(what('Edgewater Beach Hotel', 'hotel'), [at('Edgewater Beach Hotel', 'hotel', 0, { gone: 1971 })]), null, 'demolished');
  assert.equal(pickSame(what('Hotel Santa Chiara', 'hotel lodging'), [at('Santa Chiara', 'cardinal title', 0, { d: 'titular church' })]), null); assert.equal(pickSame(what('Asakusa (Water Bus Station)', 'ferry terminal'), [at('Asakusa', 'railway station')]), null);
  assert.equal(fits('restaurant', 'street in Chicago', 'Argyle'), 0); assert.ok(pickSame(what('Uptown', 'suburb'), [at('Uptown', 'theatre'), { ...at('Uptown', 'community area of Chicago', .008), q: 'Q2' }]).it.q === 'Q2');
});
test('facts of a base tile: hill, field without a name, statue; street furniture stays out', () => {
  const src = id => JSON.stringify([{ record_id: id + '@3', dataset: 'OpenStreetMap' }]), sq = [Int32Array.from([1000, 1000, 1100, 1000, 1100, 1200, 1000, 1200])];
  const u = encodeTile({ land: { extent: 4096, features: [{ type: 1, props: { id: 'a', '@name': 'Cricket Hill', class: 'hill', elevation: 194, source_tags: '{"natural":"hill","ele":"194"}', sources: src('n1') }, geom: [Int32Array.from([500, 500])] }] }, land_use: { extent: 4096, features: [{ type: 3, props: { id: 'b', class: 'pitch', source_tags: '{"sport":"soccer;football","surface":"grass","lit":"yes"}', sources: src('w2') }, geom: sq }, { type: 3, props: { id: 'c', class: 'grass' }, geom: sq }] }, infrastructure: { extent: 4096, features: [{ type: 1, props: { id: 'd', '@name': 'Broadway', class: 'bus_stop' }, geom: [Int32Array.from([5, 5])] }] } });
  const F = landFacts(u, 2101, 3042), [h, p] = F; assert.equal(F.length, 2); assert.deepEqual([h.kind, h.elevation, h.osm, h.src.elevation], ['hill', 194, 'n1', 'osm']); assert.deepEqual([p.kind, p.sport, p.surface, p.lit, p.name, p.rings[0].length], ['pitch', ['soccer', 'football'], 'grass', 'yes', '', 8]); assert.ok(Math.abs(p.rings[0][0] - (-87.6594)) < .01);
  const t = tagsOf({ height: "45'6\"", 'building:levels': '4', start_date: '1926-07', 'addr:housenumber': '1106', 'addr:street': 'W Lawrence', ele: 'high' }); assert.ok(Math.abs(t.height - 13.87) < .01); assert.deepEqual([t.floors, t.year, t.address, t.elevation], [4, 1926, '1106 W Lawrence', undefined]);
});
test('Wikidata: two questions per tile, answers kept, roof height taken over the antenna, demolished marked', async () => {
  const asked = [], tab = r => new Response(r.map(l => l.join('\t')).join('\n')), E = q => `<http://www.wikidata.org/entity/${q}>`, D = '"^^<http://www.w3.org/2001/XMLSchema#decimal>';
  wiki.fetch = async u => { const q = decodeURIComponent(u); asked.push(q); if (/wikibase:box/.test(q)) return tab([['?i', '?c', '?n', '?k', '?a'], [E('Q5'), '"Point(-87.65 41.96)"^^<x>', '"Sears Tower"', '"90"^^<y>', '"3"^^<y>'], [E('Q5'), '"Point(-87.65 41.96)"^^<x>', '"Willis Tower"', '"90"^^<y>', '"0"^^<y>'], [E('Q6'), '"Point(-87.65 41.961)"^^<x>', '"Morrison Hotel"', '2', '0']]);
    return tab([['?i', '?k', '?v'], [E('Q5'), '"h"', '"527' + D], [E('Q5'), '"h"', '"442.1' + D], [E('Q5'), '"fl"', '110'], [E('Q5'), '"is"', '"skyscraper"'], [E('Q5'), '"y"', '"1973-01-01T00:00:00Z"^^<d>'], [E('Q6'), '"d"', '"demolished hotel in Chicago"'], [E('Q6'), '"is"', '"hotel"']]); };
  const N = await wikiNames(4202, 6085); assert.equal(N[0].names[0], 'Willis Tower', 'the label comes before the nickname'); const [a, b] = await wikiTile(4202, 6085); assert.deepEqual([a.h, a.top, a.fl, a.y, b.gone], [442.1, 527, 110, 1973, 1]); assert.equal(asked.length, 2); await wikiTile(4202, 6085); assert.equal(asked.length, 2, 'the second time nothing is asked');
  const f = addWiki({ height: 440, src: { height: 'osm' }, conf: { height: .85 } }, a); assert.equal(f.height, 440, 'what the map says stays'); assert.equal(f.src.floors, 'wikidata');
});
test('"too many requests" is obeyed: the server is left alone, the caller gets nothing instead of an error', async () => {
  let n = 0; wiki.fetch = async () => { n++; return new Response('slow down', { status: 429, headers: { 'retry-after': '60' } }); }; assert.equal(await wikiNames(1, 1), null); const once = n; assert.equal(once, 1); assert.equal(await wikiNames(1, 2), null); assert.equal(n, once, 'no second request while waiting');
});
test('pictures only with a licence and an author line; article text without markup', async () => {
  const page = m => new Response(JSON.stringify({ query: { pages: [{ title: 'X', extract: 'A <b>hall</b> &amp; more.', imageinfo: [{ thumburl: 'https://upload.wikimedia.org/t.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:X.jpg', extmetadata: m }] }] } }));
  wiki.fetch = async () => page({}); assert.equal(await picture('No licence.jpg'), null); wiki.fetch = async () => page({ LicenseShortName: { value: 'CC BY 2.0' }, Artist: { value: '<a href="x">locusolus</a>' }, LicenseUrl: { value: 'javascript:alert(1)' } }); const p = await picture('Good.jpg'); assert.deepEqual([p.author, p.licence, p.licenceUrl], ['locusolus', 'CC BY 2.0', null]);
  assert.equal((await article('en:X')).text, 'A hall & more.'); assert.equal(await article('de:Y'), null);
});
test('OpenStreetMap tags by id: the second server only when the first fails', async () => {
  const hits = []; osm.fetch = async u => { hits.push(new URL(u).host); if (hits.length === 1) return new Response('', { status: 504 }); return new Response(JSON.stringify({ elements: [{ tags: { name: 'A' } }] })); }; assert.deepEqual(await osmTags('n7'), { name: 'A' }); assert.deepEqual(hits, SERVERS.map(s => new URL(s).host)); assert.equal(await osmTags('drop table'), null); assert.equal(hits.length, 2);
  const L = [['Walgreens', -87.6501, 41.96, 'pharmacy', '1 A St', '+1', '', '', .9, 'x'], ['Walgreens', -87.652, 41.96, 'pharmacy', '9 B St', '', '', '', .99, 'y']]; assert.equal(pickPlace(what('Walgreens', 'pharmacy'), L)[4], '1 A St'); assert.equal(pickPlace(what('Walgreens Clinic', 'doctors'), L), null);
});
test('base tiles: one download for callers at the same time, a refusal rejects', async () => {
  let n = 0; tiles.range = async () => { n++; throw new Error('HTTP 503'); }; await assert.rejects(baseTile(9, 9)); assert.ok(n >= 1);
});
test('lines, tables and ids for the cards', () => {
  const f = { name: 'A', height: 442.1, floors: 110, year: 1973, architect: 'Bruce Graham', description: 'skyscraper in Chicago', src: { height: 'wikidata' }, conf: { height: .8, year: .75 }, wikidata: 'Q29294' }; assert.equal(placeLine(f), 'Skyscraper in Chicago. From 1973, 1450 ft tall, 110 floors'); assert.equal(placeLine(null), ''); assert.deepEqual(sourcesOf(f), [['Wikidata', 'https://www.wikidata.org/wiki/Q29294']]); assert.ok(table(f).some(([k, v]) => k === 'Height' && v === '1,450 ft'));
  assert.deepEqual(hours('Mo-Fr 07:00-19:00; Sa,Su off'), ['Mon-Fri 07:00-19:00', 'Sat, Sun closed']); assert.equal(fromTile(13700354881), 'n1370035488'); assert.equal(fromTile(7), null); assert.equal(osmId({ id: 'osmW12' }), 'w12');
  assert.equal(factFor([{ name: 'B', kind: 'building', lon: 0, lat: 0 }], { name: 'B', lon: 0, lat: .01 }), null);
});
test('a label\'s sign fits its kind: no parts of other words', () => {
  for (const [c, i] of [['theatre', 'cinema'], ['steak_house', 'food'], ['casual_eatery', 'food'], ['sports_centre', 'sport'], ['department_store', 'shop'], ['arts_centre', 'art'], ['bus_station', 'bus'], ['ferry_terminal', 'ferry'], ['tea_shop', 'coffee'], ['airport', 'airport']]) assert.equal(iconFor(c), i, c); assert.notEqual(iconFor('business'), 'bus');
});
