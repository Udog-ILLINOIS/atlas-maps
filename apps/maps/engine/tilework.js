// Turns one vector tile into GPU-ready buffers and label candidates. Runs in a worker; also importable on the main
// thread (fallback, and the "no worker" ablation).
import { loadBin, loader } from '../../../core/load.js';
import { decodeTile } from '../../../core/mvt.js';
import { triangulate, trapezoids, ringArea } from './triangulate.js';
import { translate } from './omt.js';
import { F, FILL_ALIAS, L, CLASS, CLASSN } from './style.js';

const ORDER = ['farm', 'reserve', 'ice', 'urban', 'residential', 'airport', 'industrial', 'retail', 'school', 'hospital', 'park', 'golf', 'cemetery', 'wood', 'grass', 'garden', 'beach', 'runway', 'pitch', 'parking'];
const ORD = Object.fromEntries(ORDER.map((k, i) => [k, i]));
const ABB = { Street: 'St', Avenue: 'Ave', Boulevard: 'Blvd', Road: 'Rd', Drive: 'Dr', Court: 'Ct', Place: 'Pl', Terrace: 'Ter', Lane: 'Ln', Highway: 'Hwy', Expressway: 'Expy', Causeway: 'Cswy', Parkway: 'Pkwy', Circle: 'Cir', Square: 'Sq', Trail: 'Trl' };
const DIR = { Northwest: 'NW', Northeast: 'NE', Southwest: 'SW', Southeast: 'SE', North: 'N', South: 'S', East: 'E', West: 'W' };
export function abbr(s) {
  const w = s.split(' '); if (w.length < 2) return s;
  if (DIR[w[0]] && w.length > 2) w[0] = DIR[w[0]];
  const e = w.length - 1; if (DIR[w[e]] && w.length > 2) { w[e] = DIR[w[e]]; if (ABB[w[e - 1]]) w[e - 1] = ABB[w[e - 1]]; } else if (ABB[w[e]]) w[e] = ABB[w[e]];
  return w.join(' ');
}
class Buf { // growing typed array
  constructor(T, n) { this.a = new T(n); this.n = 0; }
  need(k) { if (this.n + k > this.a.length) { const b = new this.a.constructor(Math.max(this.a.length * 2, this.n + k)); b.set(this.a); this.a = b; } }
  done() { return this.a.slice(0, this.n); }
}
function polys(geom) { // group rings into [outer, holes...]
  const out = []; let cur = null;
  for (const r of geom) { if (r.length < 6) continue; const a = ringArea(r); if (a === 0) continue; if (a > 0 || !cur) out.push(cur = [r]); else cur.push(r); }
  return out;
}
const closeTrim = r => { const n = r.length; return n > 6 && r[0] === r[n - 2] && r[1] === r[n - 1] ? r.subarray ? r.subarray(0, n - 2) : r.slice(0, -2) : r; };

/** buf: tile bytes. src.kind 'live' = OpenMapTiles schema; src.hole = [x0,y0,x1,y1] world box where another source draws the buildings */
export function buildTile(buf, z, x, y, src) {
  const t0 = performance.now(), live = src?.kind === 'live' || !!src?.omt, T = live ? translate(decodeTile(buf), z) : decodeTile(buf), t1 = performance.now(), low = z < 10; delete T.live;
  const fv = new Buf(Int16Array, 8192), fi = [], unknown = {};
  const each = (l, f) => { const la = T[l]; if (la) for (const q of la.features) f(q, la.extent); };
  let E = 4096; for (const k in T) { E = T[k].extent; break; }
  const put = (r, s) => { fv.need(r.length * 2); const a = fv.a; let n = fv.n; for (let i = 0; i < r.length; i += 2) { a[n++] = r[i]; a[n++] = r[i + 1]; a[n++] = s; a[n++] = 0; } fv.n = n; };
  const fill = (geom, s) => { for (let p of polys(geom)) {
    p = p.map(closeTrim); const base = fv.n >> 2, i0 = fi.length; for (const r of p) put(r, s); triangulate(p, fi, base); if (p.length < 2 && p[0].length < 200) continue;
    // simplified rings can cross each other; if the triangles do not add up to the area, take the slower method that always works
    let A = 0, want = 0; const a = fv.a; for (const r of p) want += ringArea(r); for (let i = i0; i < fi.length; i += 3) { const u = fi[i] * 4, v = fi[i + 1] * 4, w = fi[i + 2] * 4; A += Math.abs((a[v] - a[u]) * (a[w + 1] - a[u + 1]) - (a[w] - a[u]) * (a[v + 1] - a[u + 1])) / 2; }
    if (Math.abs(A - Math.abs(want)) > Math.max(E * E * .0004, Math.abs(want) * .004)) { fv.n = base * 4; fi.length = i0; const t = trapezoids(p); put(t, s); for (let i = 0; i < t.length / 2; i++) fi.push(base + i); }
  } };
  // ---- line segments, bucketed by draw order then flattened
  const buckets = new Map();
  const seg = (ord, line, s, w, flags) => {
    let b = buckets.get(ord); if (!b) buckets.set(ord, b = new Buf(Int16Array, 512));
    let d = 0; const n = line.length; b.need(n * 4); const a = b.a; let k = b.n;
    for (let i = 0; i + 3 < n; i += 2) {
      const x0 = line[i], y0 = line[i + 1], x1 = line[i + 2], y1 = line[i + 3], l = Math.hypot(x1 - x0, y1 - y0); if (!l) continue;
      a[k++] = x0; a[k++] = y0; a[k++] = x1; a[k++] = y1; a[k++] = s; a[k++] = w; a[k++] = d; a[k++] = (flags & 1 && i === 0 ? 1 : 0) | (flags & 2 && i + 4 >= n ? 2 : 0);
      d = (d + l) % 16384;
    }
    b.n = k;
  };
  const lab = [];
  // earth, coast glow (skip the edges made by tile clipping)
  const lim = E / 64 * .98, B0 = -lim, B1 = E + lim;
  each('earth', q => { fill(q.geom, F.earth); for (const r of q.geom) { let run = []; const m = r.length;
    for (let i = 0; i < m; i += 2) { const j = (i + 2) % m, x0 = r[i], y0 = r[i + 1], x1 = r[j], y1 = r[j + 1];
      const cut = (x0 === x1 && (x0 <= B0 || x0 >= B1)) || (y0 === y1 && (y0 <= B0 || y0 >= B1)) || (x0 === x1 || y0 === y1) && Math.hypot(x1 - x0, y1 - y0) > E * .3;
      if (cut) { if (run.length > 2) { seg(0, run, L.coast, 0, 0); seg(1, run, L.coast2, 0, 0); } run = []; } else { if (!run.length) run.push(x0, y0); run.push(x1, y1); } }
    if (run.length > 2) { seg(0, run, L.coast, 0, 0); seg(1, run, L.coast2, 0, 0); } } });
  const lu = []; each('landuse', q => { let k = q.props.kind; k = low && k === 'residential' ? 'urban' : FILL_ALIAS[k] || k; if (k in ORD) lu.push([ORD[k], F[k], q.geom]); else if (!(k in F)) unknown[k] = (unknown[k] || 0) + 1; else if (k !== 'pool' && k !== 'pier') lu.push([0, F[k], q.geom]); });
  lu.sort((a, b) => a[0] - b[0]); for (const l of lu) fill(l[2], l[1]);
  const bestName = new Map(); each('landuse', q => { const p = q.props, k = FILL_ALIAS[p.kind] || p.kind; if (!p.name || !/^(park|golf|cemetery|beach|wood|airport|garden|marina)$/.test(k)) return;
    for (const pg of polys(q.geom)) { const a = Math.abs(ringArea(pg[0])) / E / E, e = bestName.get(p.name); if (a < (z === 14 ? .0004 : .0012) || e && e.a > a) continue; const c = centre(pg[0]); if (c[0] < 0 || c[1] < 0 || c[0] >= E || c[1] >= E) continue; bestName.set(p.name, { a, k: 'place', t: p.name, kind: k === 'airport' ? 'airport' : k === 'marina' ? 'marina' : k === 'beach' ? 'beach' : 'park', rank: Math.round(Math.max(0, 900 - Math.sqrt(a) * 2500)), x: c[0], y: c[1] }); } });
  for (const v of bestName.values()) lab.push(v);
  const w0 = fi.length; each('water', q => q.props.kind !== 'ocean' && fill(q.geom, q.props.kind === 'swimming_pool' || q.props.kind === 'pool' ? F.pool : F.water));
  const w1 = fi.length;
  // streamed tiles have water polygons and no land polygons: the glow is drawn over the water only (stencil), from the shore edges
  if (live) each('water', q => { if (!q.props.glow) return; for (const r of q.geom) { const m = r.length; if (m < 6) continue; if (q.props.kind !== 'sea' && Math.abs(ringArea(r)) < E * E * .0006) continue; let run = [];
    const flush = () => { if (run.length > 2) { seg(0, run, L.coast, 0, 0); seg(1, run, L.coast2, 0, 0); } run = []; };
    for (let i = 0; i < m; i += 2) { const j = (i + 2) % m, x0 = r[i], y0 = r[i + 1], x1 = r[j], y1 = r[j + 1], cut = (x0 === x1 && (x0 <= B0 || x0 >= B1)) || (y0 === y1 && (y0 <= B0 || y0 >= B1)) || (x0 === x1 || y0 === y1) && Math.hypot(x1 - x0, y1 - y0) > E * .06 || x === 0 && x0 < 12 && x1 < 12 || x === 2 ** z - 1 && x0 > E - 12 && x1 > E - 12; if (cut) flush(); else { if (!run.length) run.push(x0, y0); run.push(x1, y1); } } flush(); } });
  each('landuse', q => { const k = FILL_ALIAS[q.props.kind] || q.props.kind; if (k === 'pool' || k === 'pier') fill(q.geom, F[k]); });
  each('waterway', q => { const fy = q.props.kind === 'ferry'; for (const l of q.geom) seg(fy ? 6 : 5, l, fy ? L.ferry : L.waterway, 0, 0); if (q.props.name && !fy) for (const l of join(q.geom)) { const len = plen(l); if (len > E * .1) lab.push({ k: 'road', t: q.props.name, c: 10, p: Int16Array.from(l), len }); } });
  each('waternames', q => { for (const l of join(q.geom)) { const len = plen(l); if (len > E * .06) lab.push({ k: 'road', t: q.props.name, c: 10, w10: 1, p: Int16Array.from(l), len }); } });
  each('airlines', q => { for (const l of q.geom) seg(8, l, q.props.kind === 'runway' ? L.runwayL : L.taxiL, 0, 0); });
  each('boundaries', q => { const k = q.props.kind; for (const l of q.geom) { if (k === 'state') seg(90, l, L.state, 0, 0); else { seg(91, l, L.borderC, 0, 0); seg(92, l, k === 'disputed' ? L.disputed : L.border, 0, 0); } } });
  // ---- roads
  const named = new Map(), refs = new Map();
  each('roads', q => {
    const p = q.props, c = CLASS[p.kind]; if (c === undefined) { unknown['road:' + p.kind] = 1; return; }
    const sub = p.sub || ''; const lv = p.tunnel ? -1 : Math.max(0, Math.min(6, p.bridge | 0)), base = lv < 0 ? 10 : 100 + lv * 100, cls = CLASSN[c], w = Math.round((p.w || 0) * 10);
    for (const l of q.geom) {
      if (l.length < 4) continue;
      if (lv < 0) { if (c > 6) continue; seg(base, l, L.tunnelC, 0, 0); seg(base + 1, l, c < 3 ? L.tunnelBig : L.tunnel, 0, 0); }
      else if (c === 8) seg(base + 8, l, L.cycleway, 0, 0); else if (c === 9) seg(base + 8, l, L.steps, 0, 0);
      else if (sub === 'sidewalk' || sub === 'crosswalk') seg(base + 8, l, L.sidewalk, 0, 0);
      else if (c === 7) { seg(base + 7, l, L.footwayC, 0, 0); seg(base + 8, l, L.footway, 0, 0); }
      else if (c === 10) { seg(base + 40, l, L.railC, 0, 0); seg(base + 41, l, L.rail, 0, 0); }
      else {
        seg(base + (p.link && c < 3 ? 14 : 20 - c), l, L[cls + 'C'], w, lv > 0 ? 3 : 0);
        // links are drawn under their parent class
        seg(base + 30 + (6 - c) - (p.link ? 3.5 : 0), l, L[cls], w, 0);
        if (z === 14 && p.oneway && c < 6) { const g = p.oneway === -1 || p.oneway === '-1' ? rev(l) : l; seg(base + 45, g, L.arrow, 0, 3); }
      }
      if (p.name && c < 10 && !p.link && c !== 7) add(named, p.name, l, c); else if (p.name && c === 7 && z === 14) add(named, p.name, l, c);
      if (p.ref && c < 4 && !p.link) for (const r of String(p.ref).split(/[;,]/).slice(0, 2)) add(refs, r.trim(), l, c);
    }
  });
  each('roadnames', q => { const p = q.props, c = CLASS[p.kind]; if (c === undefined) return; for (const l of q.geom) { if (l.length < 4) continue; if (p.name && (c !== 7 && c !== 8 && c !== 9 || z === 14)) add(named, p.name, l, c); if (p.ref && c < 4) add(refs, p.ref, l, c); } });
  function add(m, k, l, c) { const e = m.get(k); if (e) { e.l.push(l); if (c < e.c) e.c = c; } else m.set(k, { l: [l], c }); }
  const minLen = E * (z === 14 ? .035 : .1);
  for (const [name, e] of named) { const t = abbr(name); for (const p of join(e.l)) { const len = plen(p); if (len > Math.max(minLen, t.length * E * (z === 14 ? .0012 : .006))) lab.push({ k: 'road', t, c: e.c, p: Int16Array.from(p), len }); } }
  for (const [ref, e] of refs) { const s = shield(ref, e.c); if (s) for (const p of join(e.l)) { const len = plen(p); if (len > E * .08) lab.push({ k: 'shield', t: s, c: e.c, p: Int16Array.from(p), len }); } }
  // ---- buildings: one instance per wall, roofs triangulated
  const wl = new Buf(Int16Array, 8192), rv = new Buf(Int16Array, 8192), ri = []; let nb = 0; const G = 128, og = z === 14 ? new Uint8Array(G * G) : null, gs = G / E; // og: coarse max-height grid (2 m units) for label occlusion
  const hole = src?.hole && src.hole.map((v, i) => (v * 2 ** z - (i & 1 ? y : x)) * E), inHole = g => g[0] > hole[0] && g[1] > hole[1] && g[0] < hole[2] && g[1] < hole[3];
  each('buildings', q => {
    nb++; if (hole && inHole(q.geom[0])) return; const p = q.props, h = Math.round(Math.min(400, p.h || 5) * 10), mh = Math.round((p.mh || 0) * 10), tint = (p.id >>> 3) % 16;
    for (let pg of polys(q.geom)) { pg = pg.map(closeTrim); const base = rv.n >> 2;
      for (const r of pg) { const m = r.length; rv.need(m * 2); wl.need(m * 4); let n = rv.n, k = wl.n; const a = rv.a, w = wl.a;
        for (let i = 0; i < m; i += 2) { const j = (i + 2) % m; a[n++] = r[i]; a[n++] = r[i + 1]; a[n++] = h; a[n++] = tint; w[k++] = r[i]; w[k++] = r[i + 1]; w[k++] = r[j]; w[k++] = r[j + 1]; w[k++] = h; w[k++] = mh; w[k++] = tint; w[k++] = 0; }
        rv.n = n; wl.n = k; }
      triangulate(pg, ri, base);
      if (og && h > 70) { const r = pg[0]; let a0 = 1e9, b0 = 1e9, a1 = -1e9, b1 = -1e9; for (let i = 0; i < r.length; i += 2) { a0 = Math.min(a0, r[i]); a1 = Math.max(a1, r[i]); b0 = Math.min(b0, r[i + 1]); b1 = Math.max(b1, r[i + 1]); } const v = Math.min(255, h / 20), i0 = Math.max(0, a0 * gs | 0), i1 = Math.min(G - 1, a1 * gs | 0), j0 = Math.max(0, b0 * gs | 0), j1 = Math.min(G - 1, b1 * gs | 0), small = i1 - i0 < 2 || j1 - j0 < 2;
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (og[j * G + i] < v && (small || pip(r, (i + .5) / gs, (j + .5) / gs))) og[j * G + i] = v; } }
  });
  // ---- points
  const inside = g => g[0] >= 0 && g[1] >= 0 && g[0] < E && g[1] < E;
  const pts = (l, f) => each(l, q => { for (const g of q.geom) for (let i = 0; i < g.length; i += 2) if (g[i] >= 0 && g[i + 1] >= 0 && g[i] < E && g[i + 1] < E) f(q.props, g[i], g[i + 1]); });
  pts('places', (p, a, b) => lab.push({ k: 'place', t: p.name, kind: p.kind, rank: p.rank ?? 500, x: a, y: b, ...(p.w ? { w: 1, sub: p.sub, cap: p.cap } : null) }));
  pts('pois', (p, a, b) => lab.push({ k: 'poi', t: p.name, cat: p.cat, icon: p.icon, rank: p.rank ?? 900, id: p.id, x: a, y: b }));
  // house numbers travel packed: thousands of small objects would cost milliseconds of main-thread cloning
  const nxy = [], ns = []; pts('housenumbers', (p, a, b) => { nxy.push(a, b); ns.push(p.n); }); lab.sort((a, b) => (a.k === 'poi') - (b.k === 'poi') || (a.k === 'poi' ? a.rank - b.rank : 0));
  const tr = []; pts('trees', (p, a, b) => tr.push(a, b));
  // flatten lines
  const keys = [...buckets.keys()].sort((a, b) => a - b); let total = 0, coast = 0; for (const k of keys) total += buckets.get(k).n;
  const lines = new Int16Array(total); let o = 0; for (const k of keys) { const b = buckets.get(k); lines.set(b.a.subarray(0, b.n), o); o += b.n; if (k < 2) coast = o / 8; }
  const nv = fv.n >> 2, nr = rv.n >> 2;
  const out = { z, x, y, E, fv: fv.done(), fi: nv < 65536 ? Uint16Array.from(fi) : Uint32Array.from(fi), lines, coast, walls: wl.done(), rv: rv.done(), ri: nr < 65536 ? Uint16Array.from(ri) : Uint32Array.from(ri), trees: Int16Array.from(tr), lab, base: live && !src.sea ? F.earth : F.water, water: live && coast ? [w0, w1 - w0] : null, nums: ns.length ? { xy: Int16Array.from(nxy), s: ns.join('\n') } : null, nb, og, unknown, decodeMs: t1 - t0, buildMs: performance.now() - t1 };
  out.transfer = [out.fv.buffer, out.fi.buffer, out.lines.buffer, out.walls.buffer, out.rv.buffer, out.ri.buffer, out.trees.buffer, ...(og ? [og.buffer] : []), ...(out.nums ? [out.nums.xy.buffer] : []), ...lab.filter(l => l.p).map(l => l.p.buffer)];
  return out;
}
// centroid, or the middle of the widest horizontal span through it when the centroid falls outside
function centre(r) { let a = 0, x = 0, y = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const c = r[j] * r[i + 1] - r[i] * r[j + 1]; a += c; x += (r[j] + r[i]) * c; y += (r[j + 1] + r[i + 1]) * c; } x /= 3 * a; y /= 3 * a; const h = []; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y)) h.push(r[i] + (y - r[i + 1]) * (r[j] - r[i]) / (r[j + 1] - r[i + 1])); h.sort((p, q) => p - q); let b = 0, bx = x; for (let i = 0; i + 1 < h.length; i += 2) { if (x >= h[i] && x <= h[i + 1]) return [Math.round(x), Math.round(y)]; if (h[i + 1] - h[i] > b) { b = h[i + 1] - h[i]; bx = (h[i] + h[i + 1]) / 2; } } return [Math.round(bx), Math.round(y)]; }
const pip = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < (r[j] - r[i]) * (y - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
const rev = l => { const o = []; for (let i = l.length - 2; i >= 0; i -= 2) o.push(l[i], l[i + 1]); return o; };
const plen = p => { let s = 0; for (let i = 2; i < p.length; i += 2) s += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return s; };
// join pieces that share end points, choosing the straightest continuation
function join(ls) {
  if (ls.length === 1) return [Array.from(ls[0])];
  const ends = new Map(), used = new Uint8Array(ls.length), key = (a, b) => (a + 4096) * 65536 + b + 4096, put = (k, i) => { const e = ends.get(k); e ? e.push(i) : ends.set(k, [i]); };
  ls.forEach((l, i) => { put(key(l[0], l[1]), i); put(key(l[l.length - 2], l[l.length - 1]), i); });
  const out = [];
  for (let i = 0; i < ls.length; i++) {
    if (used[i]) continue; used[i] = 1; let cur = Array.from(ls[i]);
    for (let side = 0; side < 2; side++) {
      for (;;) {
        const n = cur.length, ex = cur[n - 2], ey = cur[n - 1], dx = ex - cur[n - 4], dy = ey - cur[n - 3], dl = Math.hypot(dx, dy) || 1; let best = .5, bi = -1, bl;
        for (const j of ends.get(key(ex, ey)) || []) { if (used[j]) continue; let l = ls[j]; if (l[0] !== ex || l[1] !== ey) l = rev(l); const ax = l[2] - ex, ay = l[3] - ey, c = (ax * dx + ay * dy) / dl / (Math.hypot(ax, ay) || 1); if (c > best) { best = c; bi = j; bl = l; } }
        if (bi < 0) break; used[bi] = 1; for (let k = 2; k < bl.length; k++) cur.push(bl[k]);
      }
      if (side === 0) cur = rev(cur);
    }
    out.push(cur);
  }
  return out;
}
function shield(r, c) {
  let m; if (r[0] === '#') return 'S|' + r.slice(1); if ((m = r.match(/^I[ -]?(\d+)/))) return 'I|' + m[1]; if ((m = r.match(/^US[ -]?(\d+\w?)/))) return 'U|' + m[1]; if ((m = r.match(/^(?:FL|SR)[ -]?(\w+)/))) return 'S|' + m[1];
  return /^\d{1,4}\w?$/.test(r) && c < 3 ? 'S|' + r : null;
}
/** src: {kind:'live', tpl} streams one tile from the public planet; {kind:'pack', base} reads our own files */
export async function loadTile(z, x, y, src, signal) {
  const t = performance.now(); let b;
  if (src?.kind === 'live') {
    const r = await fetch(src.tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y), { signal, credentials: 'omit' });
    if (!r.ok && r.status !== 204) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status }); b = r.status === 204 ? new ArrayBuffer(0) : await r.arrayBuffer();
  } else if (src?.sea) b = new ArrayBuffer(0); else b = await (src?.base ? loader(src.base).loadBin : loadBin)(`tiles/${z}/${x}/${y}.bin`);
  if (signal?.aborted) throw new Error('cancelled'); const t1 = performance.now(), o = buildTile(b, z, x, y, src); o.fetchMs = t1 - t; o.bytes = b.byteLength; return o;
}
