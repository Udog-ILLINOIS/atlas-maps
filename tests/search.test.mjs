import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { Search, streetTokens, highlight, createSession, PRECISION, editDistance } from '../core/search.js'; import { haversine } from '../core/geo.js'; import { QUERIES } from '../bench/queries.mjs';
const t0 = performance.now(), S = await Search.load(), loadMs = Math.min(performance.now() - t0, await (async () => { const a = performance.now(); await Search.load(); return performance.now() - a; })()), /* best of two: other test files run in parallel */ F = JSON.parse(readFileSync(new URL('./fixtures/tiles-search.json', import.meta.url)));
const near = [-80.1918, 25.7683], title = s => s.toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase()), pct = (a, b) => (100 * a / b).toFixed(1) + '%';
let seed = 11; const rnd = n => (seed = seed * 16807 % 2147483647) % n;

test('street normalisation', () => {
  for (const [a, b] of [['Southwest 8 Street', 'SW 8TH ST'], ['N.W. 7th Ave', 'northwest seventh avenue'], ['8th St SW', 'SW 8th St'], ['fifth st', '5th Street'], ['Biscayne Boulevard', 'BISCAYNE BLVD'], ['north west 22nd terrace', 'NW 22 TER'], ['twenty third street', '23rd st'], ['N Bay Rd', 'North Bay Road'], ['MacArthur Causeway', 'MACARTHUR CSWY']]) assert.deepEqual(streetTokens(a), streetTokens(b), a);
  assert.notDeepEqual(streetTokens('NW 7th St'), streetTokens('NW 7th Ave'));
});
test('edit distance against a plain full-matrix implementation', () => {
  const slow = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 0; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) { d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] !== b[j - 1])); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); } return d[a.length][b.length]; };
  const w = () => Array.from({ length: 2 + rnd(9) }, () => 'abcd'[rnd(4)]).join('');
  for (let i = 0; i < 5000; i++) { const a = w(), b = w(); assert.equal(editDistance(a, b, 2), Math.min(3, slow(a, b))); let p = 3; for (let k = 0; k <= b.length; k++) p = Math.min(p, slow(a, b.slice(0, k))); assert.equal(editDistance(a, b, 2, true), p, a + ' ' + b); }
});
test('M18 geocoder: raw addresses, top-1 within 50 m >= 90 %, top-3 >= 95 %, top-5 >= 97 %', t => {
  let n = 0, bare = [0, 0, 0], zipd = [0, 0, 0]; const miss = [];
  for (const [num, street, unit, zip, x, y] of F.addresses) { n++;
    for (const [q, acc, opt] of [[`${num} ${title(street)}`, bare, { near: [x + .012, y - .009] }], [`${num} ${street}${unit ? ' #' + unit : ''}, FL ${zip}`, zipd, {}]]) {
      const i = S.search(q, { ...opt, limit: 5 }).findIndex(r => r.kind === 'address' && r.precision === 'ROOFTOP' && haversine(r.lonlat, [x, y]) <= 50);
      if (i === 0) acc[0]++; if (i >= 0 && i < 3) acc[1]++; if (i >= 0) acc[2]++; if (i < 0 || i > 2) miss.push(q);
    } }
  t.diagnostic(`biased, no city: top1 ${pct(bare[0], n)} top3 ${pct(bare[1], n)} top5 ${pct(bare[2], n)} | with zip+unit: top1 ${pct(zipd[0], n)} top3 ${pct(zipd[1], n)} top5 ${pct(zipd[2], n)} | n=${n}`); t.diagnostic('misses: ' + miss.slice(0, 25).join(' ; '));
  for (const a of [bare, zipd]) { assert.ok(a[0] >= .9 * n); assert.ok(a[1] >= .95 * n); assert.ok(a[2] >= .97 * n); }
});
test('intersections from raw connectors: top-3 within 60 m >= 95 %', t => {
  let ok = 0; const miss = []; for (const [a, b, x, y] of F.crossings) { const r = S.search(`${a} & ${b}`, { near: [x + .01, y], limit: 3 }); if (r.some(r => r.kind === 'intersection' && haversine(r.lonlat, [x, y]) < 60)) ok++; else miss.push(`${a} & ${b}`); }
  t.diagnostic(`${pct(ok, F.crossings.length)}; misses: ${miss.join(' ; ')}`); assert.ok(ok >= .95 * F.crossings.length);
  assert.equal(S.search('Washington Ave & 5th St')[0].title, 'Washington Ave & 5th St'); assert.equal(S.search('5th and washington')[0].kind, 'intersection');
});
const poiHit = (q, name, p) => S.search(q, { near, limit: 5 }).some(r => haversine(r.lonlat, p) < 200 && (r.title.toLowerCase() === name.toLowerCase() || r.kind === 'poi' && r.title.toLowerCase().split(' ')[0] === name.toLowerCase().split(' ')[0]));
test('places by exact raw name: top-5 >= 95 %', t => {
  let ok = 0; const miss = []; for (const [n, x, y] of F.pois) poiHit(n, n, [x, y]) ? ok++ : miss.push(n); t.diagnostic(`${pct(ok, F.pois.length)}; misses: ${miss.slice(0, 20).join(' ; ')}`); assert.ok(ok >= .95 * F.pois.length);
});
test('M21 one random edit in names >= 5 letters: top-5 >= 85 % of 200', t => {
  let ok = 0, n = 0; const miss = [], al = 'abcdefghijklmnopqrstuvwxyz';
  for (const [name, x, y] of F.pois) {
    if (n >= 200) break; const c = [...name].map((c, i) => /[a-z]/i.test(c) ? i : -1).filter(i => i >= 0); if (c.length < 5) continue; n++;
    const i = c[rnd(c.length)], op = rnd(4), L = al[rnd(26)], q = op === 0 ? name.slice(0, i) + name.slice(i + 1) : op === 1 ? name.slice(0, i) + L + name.slice(i) : op === 2 ? name.slice(0, i) + L + name.slice(i + 1) : i + 1 < name.length ? name.slice(0, i) + name[i + 1] + name[i] + name.slice(i + 2) : name + L;
    poiHit(q, name, [x, y]) || S.search(q, { near, limit: 5 }).some(r => haversine(r.lonlat, [x, y]) < 5 && r.title === name) ? ok++ : miss.push(`${q} (${name})`);
  }
  t.diagnostic(`${pct(ok, n)} of ${n}; misses: ${miss.slice(0, 15).join(' ; ')}`); assert.equal(n, 200); assert.ok(ok >= .85 * n);
});
test('M19 autocomplete: <= 5 results, correct highlight offsets, p95 <= 50 ms per keystroke, stale answers dropped', async t => {
  const T = []; for (const q of QUERIES) for (let i = 1; i <= q.length; i++) { const s = q.slice(0, i), a = performance.now(), r = S.search(s, { near }); T.push(performance.now() - a); assert.ok(r.length <= 5); for (const x of r) { let last = 0; for (const [b, e] of x.highlights) { assert.ok(b >= last && e > b && e <= x.title.length); last = e; } } }
  T.sort((a, b) => a - b); t.diagnostic(`p95 ${T[Math.floor(T.length * .95)].toFixed(2)} ms over ${T.length} keystrokes, load ${loadMs.toFixed(0)} ms`); assert.ok(T[Math.floor(T.length * .95)] <= 50); assert.ok(loadMs < 4000); /* wall clock on a shared machine: a sanity bound; bench/search.mjs measures it */
  const pick = (q, s) => highlight(q, s).map(([a, b]) => s.slice(a, b)); assert.deepEqual(pick('wash', 'Washington Ave'), ['Wash']); assert.deepEqual(pick('perez ar', 'Pérez Art Museum Miami'), ['Pérez', 'Ar']); assert.deepEqual(pick('joes st', "Joe's Stone Crab"), ["Joe's", 'St']); assert.deepEqual(pick('5th avenue', '5th Ave'), ['5th', 'Ave']);
  const s = createSession(q => new Promise(r => setTimeout(() => r([q]), q === 'a' ? 30 : 1))), a = s.query('a'); await new Promise(r => setTimeout(r, 2)); const b = s.query('ab'); assert.equal((await b).results[0], 'ab'); assert.equal(await a, null);
});
test('M22 restriction excludes, bias does not; one of four precision levels; interpolated never rooftop', () => {
  const box = [-80.15, 25.76, -80.12, 25.80]; for (const q of QUERIES) for (const r of S.search(q, { near, restrict: box, limit: 5 })) assert.ok(r.lonlat[0] >= box[0] && r.lonlat[0] <= box[2] && r.lonlat[1] >= box[1] && r.lonlat[1] <= box[3], q + ' ' + r.title);
  for (const q of QUERIES) for (const r of S.search(q, { near })) assert.ok(PRECISION.includes(r.precision));
  const far = F.pois.map(p => [p, haversine(p.slice(1), near)]).filter(p => p[1] > 9000).slice(0, 30); let ok = 0; for (const [p] of far) if (poiHit(p[0], p[0], [p[1], p[2]])) ok++; assert.ok(far.length >= 20 && ok >= far.length * .95, `${ok}/${far.length}`);
  const known = new Set(F.addresses.map(a => a[0] + a[1])); let interp = 0;
  for (const [num, street, , , x, y] of F.addresses.slice(0, 300)) for (const d of [1, 2, 3]) { const n = +num + d, r = S.search(`${n} ${street}`, { near: [x, y] })[0]; if (r?.kind === 'address' && r.details.number === n && r.precision === 'RANGE_INTERPOLATED') { interp++; let exact = false; for (const g of S.groups.keys()) { const G = S.groups[g]; if (S.streets[G.street].title === r.details.street) for (let i = G.start; i < G.end; i++) if (S.an[i] === n && S.ag[i] === +r.id.slice(1).split(':')[0]) exact = true; } assert.ok(!exact, r.title); assert.ok(haversine(r.lonlat, [x, y]) < 400, r.title); } }
  assert.ok(interp > 50, 'interpolated ' + interp); void known;
});
test('category, place, landmark and coordinate queries', () => {
  const q = (s, o = {}) => S.search(s, { near, ...o }), top = s => q(s)[0];
  for (const [s, cat] of [['coffee near me', 'coffee'], ['gas', 'gas'], ['pharmacy', 'pharmacy'], ['grocery store', 'grocery'], ['parks', 'park'], ['hospital', 'hospital'], ['atm', 'atm'], ['cofee', 'coffee']]) { const r = q(s); assert.equal(r.length, 5, s); assert.ok(r.filter(x => x.cat === cat).length >= 4, s + ' ' + r.map(x => x.title + ':' + x.cat)); assert.ok(r.every(x => haversine(x.lonlat, near) < 5000), s); }
  for (const r of q('sushi in brickell')) assert.ok(haversine(r.lonlat, [-80.1929, 25.7615]) < 2000);
  for (const r of q('hotels south beach')) assert.ok(haversine(r.lonlat, [-80.1332, 25.7744]) < 2500);
  assert.equal(top('Wynwood').kind, 'place'); assert.equal(top('wynwod').title, 'Wynwood'); assert.equal(top('brickell').kind, 'place'); assert.equal(top('33139').title, '33139'); assert.equal(top('calle ocho').title, 'SW 8th St'); assert.equal(top('ocean dr').title, 'Ocean Dr');
  for (const [s, rx] of [['vizcya museum', /^Vizcaya Museum/], ['loan depot park', /^loanDepot Park$/i], ['joes stone crab', /^Joe's Stone Crab/], ['american airlines arena', /^Kaseya Center/], ['mia', /Miami International Airport/], ['fontainbleau', /Fontainebleau/], ['perez art museum', /Pérez Art Museum/]]) assert.match(top(s).title, rx, s);
  assert.deepEqual(top('25.7907, -80.1300').lonlat, [-80.13, 25.7907]); assert.deepEqual(q(''), []); assert.deepEqual(q('   '), []); assert.deepEqual(q('zzzzqqqxx'), []);
});
test('nearby is sorted by true distance and equals brute force', () => {
  const p = [-80.1302, 25.7803], r = S.nearby('coffee', p, 10); assert.equal(r.length, 10); assert.ok(r.every((x, i) => x.cat === 'coffee' && (!i || x.distance >= r[i - 1].distance)));
  const c = S.cats.indexOf('coffee'); let b = Infinity; for (let i = 0; i < S.pn; i++) if (S.pcat[i] === c) b = Math.min(b, haversine(p, S.poi(i, 0).lonlat)); assert.ok(Math.abs(b - r[0].distance) < 1.5);
});
test('reverse: raw address points come back as that address; water and empty land are not addresses', t => {
  let ok = 0; const miss = []; for (const [num, street, , , x, y] of F.addresses) { const r = S.reverse([x, y]); if (r.kind === 'address' && r.distance < 3 && r.details.number === +num) ok++; else miss.push(`${num} ${street} -> ${r.title}`); }
  t.diagnostic(`${pct(ok, F.addresses.length)}; misses: ${miss.slice(0, 8).join(' ; ')}`); assert.ok(ok >= .95 * F.addresses.length);
  assert.equal(S.reverse([-80.168, 25.803]).title, 'Biscayne Bay'); assert.equal(S.reverse([-80.114, 25.775]).title, 'Atlantic Ocean');
});

test('M18b geocoder against sources the index does not hold', t => {
  // 1. what 227 businesses say their address is, against where they are pinned (pins are up to a block off, a few are simply wrong: the bound is looser)
  const A = JSON.parse(readFileSync(new URL('./fixtures/place-addresses.json', import.meta.url))), e = A.map(([a, z, x, y]) => { const r = S.search(`${a}, Miami, FL ${z}`, { near })[0]; assert.ok(r, a); return haversine(r.lonlat, [x, y]); }), within = (e, m) => e.filter(d => d <= m).length / e.length;
  // 2. truly held out: take one address point out of the index and ask for it; it has to be interpolated from its neighbours
  const h = []; for (let i = 97; i < S.an.length - 3; i += 719) { const g = S.groups[S.ag[i]]; if (i <= g.start + 1 || i >= g.end - 2 || S.an[i - 1] === S.an[i] || S.an[i + 1] === S.an[i]) continue; const num = S.an[i], r0 = S.address(S.ag[i], num, S.ax[i], S.ay[i], 1, ''); S.an[i] = S.an[i - 1]; const r = S.search(`${num} ${r0.details.street}, ${r0.details.city}, FL ${r0.details.zip || ''}`)[0]; S.an[i] = num; if (r?.precision === 'ROOFTOP' && r.title === r0.title && haversine(r.lonlat, r0.lonlat) < 60) continue; /* listed twice (two zips): not really withheld */ h.push(r ? haversine(r.lonlat, r0.lonlat) : Infinity); }
  t.diagnostic(`stated business addresses (${e.length}): ${(100 * within(e, 50)).toFixed(1)}% within 50 m of the pin, ${(100 * within(e, 200)).toFixed(1)}% within 200 m; withheld addresses (${h.length}): ${(100 * within(h, 50)).toFixed(1)}% within 50 m`);
  assert.ok(A.length >= 200 && within(e, 200) >= .85); assert.ok(h.length >= 150 && within(h, 50) >= .9);
});
test('review regressions: queries people really type', () => {
  const top = (q, o = {}) => S.search(q, { near, ...o })[0], at = (q, ll, m, o) => { const r = top(q, o); assert.ok(r && haversine(r.lonlat, ll) < m, `${q} -> ${r?.title} ${r?.lonlat}`); return r; };
  for (const q of ['25.7617, -80.1918', '-80.1918 25.7617', '25.7617 N 80.1918 W', '25.7617N, 80.1918W', 'W80.1918 N25.7617', `25°45'42.1"N 80°11'30.5"W`]) at(q, [-80.1918, 25.7617], 20);
  assert.ok(!S.search('12, 5').some(r => r.cat === 'coordinate'));
  for (const [q, name, ll, m] of [['publix near me', /^publix/i, near, 2500], ['walgreens near brickell', /^walgreens/i, near, 2500], ['starbucks brickell', /^starbucks/i, near, 2500], ['cvs south beach', /^cvs/i, [-80.1332, 25.7744], 2500], ['chevron near airport', /^chevron/i, [-80.272, 25.795], 4000]]) assert.match(at(q, ll, m).title, name);
  for (const q of ['miami international airport', 'mia', 'airport', 'miami airport']) assert.equal(at(q, [-80.2757, 25.797], 1200).cat, 'airport');
  at('biltmore hotel', [-80.279, 25.741], 300); at('coconut grove', [-80.241, 25.729], 700); assert.equal(at('adrienne arsht center', [-80.1901, 25.7876], 200).cat, 'theatre');
  assert.equal(top('i-95 & nw 79th st').kind, 'intersection'); assert.equal(top('dolphin expy & nw 57th ave').kind, 'intersection'); assert.equal(top('sr 836').title, 'Dolphin Expy');
  assert.equal(top('1200brickell ave').title, '1200 Brickell Ave'); assert.equal(top('10 st').kind, 'street'); assert.equal(top('macarthur causeway').title, 'MacArthur Causeway'); assert.equal(top('the roads').kind, 'place');
  for (const q of ['1221 Brickell Ave L120, Miami, FL 33131', '1221 Brickell Ave 9th Floor, Miami, FL', '1221 Brickell Ave Ste 109 Rm 30, Miami, FL 33131']) assert.equal(top(q).title, '1221 Brickell Ave');
  assert.ok(!S.streets.some(s => / (\w+) \1$/.test(s.title) && !/^\d/.test(s.title)), 'doubled street type');
  for (const q of ['&&&&', '🍕🍕', '...', '']) assert.deepEqual(S.search(q), []);
  assert.ok(!S.places.some(p => /mobile home|trailer/i.test(p.title))); assert.ok(!S.search('mosque', { near }).slice(0, 3).some(r => /presbyterian/i.test(r.title))); assert.ok(S.search('gym', { near }).every(r => r.cat === 'gym' && !/fishing/i.test(r.title)));
});
