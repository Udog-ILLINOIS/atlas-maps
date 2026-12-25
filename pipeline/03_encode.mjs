// Intermediates from 03_search.py -> data/out/search.json + search.bin (layout read by core/search.js).
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { streetTokens, norm } from '../core/search.js';
import { BBOX } from '../core/geo.js';
const J = JSON.parse(readFileSync(process.argv[2], 'utf8')), out = process.env.ATLAS_OUT ? process.env.ATLAS_OUT.replace(/\/?$/, '/') : new URL('../data/out/', import.meta.url).pathname;
const qx = x => Math.max(0, Math.min(65535, Math.round((x - BBOX[0]) / (BBOX[2] - BBOX[0]) * 65535))), qy = y => Math.max(0, Math.min(65535, Math.round((y - BBOX[1]) / (BBOX[3] - BBOX[1]) * 65535)));
const KY = 111195, KX = KY * Math.cos(25.785 * Math.PI / 180), dist = (a, b, c, d) => Math.hypot((a - c) * KX, (b - d) * KY);
class W { constructor() { this.a = []; } u(v) { while (v > 127) { this.a.push(v % 128 | 128); v = Math.floor(v / 128); } this.a.push(v); } s(v) { this.u(v < 0 ? -v * 2 - 1 : v * 2); } done() { return Uint8Array.from(this.a); } }

// streets
const S = new Map(), street = name => { const k = streetTokens(name).join(' '); let s = S.get(k); if (!s) S.set(k, s = { k, cls: 9, len: 0, sx: 0, sy: 0, segs: [], bb: [180, 90, -180, -90] }); return s; };
const grow = (b, x0, y0, x1, y1) => { b[0] = Math.min(b[0], x0); b[1] = Math.min(b[1], y0); b[2] = Math.max(b[2], x1); b[3] = Math.max(b[3], y1); };
for (const [names, cls, len, x, y, x0, y0, x1, y1] of J.seg) for (const n of names) { const s = street(n); s.cls = Math.min(s.cls, cls); s.len += len; s.sx += x * len; s.sy += y * len; s.segs.push([x, y]); grow(s.bb, x0, y0, x1, y1); }
const cleanStreet = s => s.replace(/ # ?\d+$/, '').replace(/^S SR 5 HWY$|^S US HIGHWAY 1 HWY$|^S US 1 HWY$/, 'S DIXIE HWY').replace(/^JOHN F\.? KENNEDY CSWY$|^KENNEDY CSWY$|^SR 934 CSWY$/, 'JOHN F KENNEDY CSWY').replace(/^GRAND CONCOURSE CONC$|^GRAND CONC$/, 'GRAND CONCOURSE');
const groups = new Map();
for (const a of J.addr) { const s = street(cleanStreet(a[1])); grow(s.bb, a[3], a[4], a[3], a[4]); if (!s.segs.length || s.len === 0) s.segs.push([a[3], a[4]]); const g = s.k + '|' + a[2]; let l = groups.get(g); if (!l) groups.set(g, l = { s, zip: a[2], list: [] }); l.list.push(a); }
const streets = [...S.values()].filter(s => s.k).sort((a, b) => a.k < b.k ? -1 : 1); streets.forEach((s, i) => { s.i = i; });
for (const s of streets) { // representative point: segment midpoint nearest the length-weighted centre
  const cx = s.len ? s.sx / s.len : s.segs.reduce((a, p) => a + p[0], 0) / s.segs.length, cy = s.len ? s.sy / s.len : s.segs.reduce((a, p) => a + p[1], 0) / s.segs.length;
  s.p = s.segs.reduce((b, p) => dist(...p, cx, cy) < dist(...b, cx, cy) ? p : b);
}
// zips
const zips = [['', 'Miami']], zi = new Map([['', 0]]); const fix = c => ({ 'North Miami Beach': 'Miami', 'Miami Bch': 'Miami Beach', 'Bal Harbour': 'Miami Beach' }[c] || c);
for (const g of groups.values()) if (!zi.has(g.zip)) { zi.set(g.zip, zips.length); zips.push([g.zip, fix(J.zipcity[g.zip] || 'Miami')]); }
// addresses: per (street, zip) sorted by number; same number kept twice only when > 45 m apart
const aw = new W(), GL = [...groups.values()].sort((a, b) => a.s.i - b.s.i || (a.zip < b.zip ? -1 : 1)); let n = 0;
for (const g of GL) { g.list.sort((a, b) => a[0] - b[0]); const o = []; for (const a of g.list) { let dup = false; for (let i = o.length - 1; i >= 0 && o[i][0] === a[0]; i--) if (dist(o[i][3], o[i][4], a[3], a[4]) < 45) { dup = true; break; } if (!dup) o.push(a); } g.o = o; n += o.length; }
aw.u(GL.length); aw.u(n);
for (const g of GL) { aw.u(g.s.i); aw.u(zi.get(g.zip)); aw.u(g.o.length); let num = 0, x = qx(g.o[0][3]), y = qy(g.o[0][4]); aw.u(x); aw.u(y); for (const a of g.o) { const X = qx(a[3]), Y = qy(a[4]); aw.u(a[0] - num); aw.s(X - x); aw.s(Y - y); num = a[0]; x = X; y = Y; } }
// intersections: two different names on different segments of one connector; dual carriageways collapse within 60 m
const X = new Map();
for (const [x, y, segs] of J.con) {
  const sets = segs.map(ns => [...new Set(ns.map(m => S.get(streetTokens(m).join(' ')).i))]), together = new Set();
  for (const s of sets) for (const a of s) for (const b of s) if (a < b) together.add(a * 65536 + b);
  for (let i = 0; i < sets.length; i++) for (let j = i + 1; j < sets.length; j++) for (const p of sets[i]) for (const q of sets[j]) { if (p === q) continue; const k = Math.min(p, q) * 65536 + Math.max(p, q); if (together.has(k)) continue; let l = X.get(k); if (!l) X.set(k, l = []); if (!l.some(c => { if (dist(c.x / c.n, c.y / c.n, x, y) > 60) return false; c.x += x; c.y += y; c.n++; return true; })) l.push({ x, y, n: 1 }); }
}
const xw = new W(), XL = [...X].sort((a, b) => a[0] - b[0]); xw.u(XL.reduce((a, [, l]) => a + l.length, 0)); let pa = 0;
for (const [k, l] of XL) for (const c of l) { const a = Math.floor(k / 65536); xw.u(a - pa); pa = a; xw.u(k % 65536); xw.u(qx(c.x / c.n)); xw.u(qy(c.y / c.n)); }
// POIs, spatially ordered is not needed; importance order gives good early candidates
const P = J.pois, cats = J.cats, ci = new Map(cats.map((c, i) => [c[0], i])), subs = [''], si = new Map([['', 0]]);
const col = { cat: new Uint8Array(P.length), sub: new Uint16Array(P.length), rank: new Uint16Array(P.length), id: new Uint32Array(P.length), x: new Uint16Array(P.length), y: new Uint16Array(P.length), tel: new Uint8Array(P.length * 5) }, names = [], webs = [], addrs = [];
let parsed = 0;
const web = u => { if (!u) return ''; let s = u.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/[?#].*$/, '').replace(/\/+$/, ''); if (/\s|\\/.test(s) || !/^[^/]+\.[a-z]{2,}/i.test(s)) return ''; if (s.length > 42) s = s.split('/')[0]; return s; };
const clean = s => s.replace(/[\x00-\x1f]+/g, ' ');
const addr = a => {
  if (!a) return ''; a = clean(a).split(',')[0].trim(); const m = a.match(/^(\d{1,5})\s+(.+?)(?:\s+((?:ste|suite|unit|apt|fl|floor|ph|bldg|rm)\b.*|#.*))?$/i); if (!m) return a.slice(0, 48);
  const s = S.get(streetTokens(cleanStreet(m[2].toUpperCase())).join(' ')); if (!s) return a.slice(0, 48); parsed++; return `\x01${m[1]}\x02${s.i}${m[3] ? '\x02' + m[3].slice(0, 16) : ''}`;
};
P.forEach((p, i) => {
  if (!si.has(p.sub || '')) { si.set(p.sub, subs.length); subs.push(p.sub); }
  col.cat[i] = ci.get(p.cat); col.sub[i] = si.get(p.sub || ''); col.rank[i] = p.rank; col.id[i] = p.id; col.x[i] = qx(p.x); col.y[i] = qy(p.y);
  const t = (p.tel || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); if (t.length === 10) { let v = +t; for (let k = 0; k < 5; k++) { col.tel[i * 5 + k] = v % 256; v = Math.floor(v / 256); } }
  names.push(clean(p.name).slice(0, 80)); webs.push(web(p.web)); addrs.push(addr(p.addr));
});
const te = new TextEncoder(), u8 = a => new Uint8Array(a.buffer, a.byteOffset, a.byteLength), sections = {}, parts = []; let off = 0;
const put = (k, b) => { sections[k] = [off, b.length]; parts.push(b); off += b.length; };
put('pid', u8(col.id)); put('psub', u8(col.sub)); put('prank', u8(col.rank)); put('px', u8(col.x)); put('py', u8(col.y)); put('pcat', col.cat); put('ptel', col.tel);
put('pname', te.encode(names.join('\n'))); put('pweb', te.encode(webs.join('\n'))); put('paddr', te.encode(addrs.join('\n'))); put('addr', aw.done()); put('cross', xw.done());
const bin = new Uint8Array(off); let o = 0; for (const b of parts) { bin.set(b, o); o += b.length; }
const r5 = v => +v.toFixed(5);
const js = JSON.stringify({ version: 1, sections, pois: P.length, cats, subs, zips, streets: streets.map(s => [s.k, s.cls, Math.round(s.len), r5(s.p[0]), r5(s.p[1]), s.bb.map(r5)]), places: J.places.map(p => [p[0], p[1], r5(p[2]), r5(p[3]), p[4]]) });
writeFileSync(out + 'search.bin.tmp', bin); writeFileSync(out + 'search.json.tmp', js); renameSync(out + 'search.bin.tmp', out + 'search.bin'); renameSync(out + 'search.json.tmp', out + 'search.json');   // readers never see a half-written file
console.log({ streets: streets.length, addresses: n, groups: GL.length, intersections: XL.length, pois: P.length, poiAddrParsed: parsed, bin: bin.length, json: js.length, total: bin.length + js.length, sections: Object.fromEntries(Object.entries(sections).map(([k, v]) => [k, v[1]])) });
