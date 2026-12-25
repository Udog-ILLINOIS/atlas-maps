// Step 2 of the routing graph: Overture segments -> car graph (edge based, turn restrictions) + walk/bike graph,
// nested-dissection order, contraction topology, packed into data/out/graph.bin + graph.json.
// Run: python3 pipeline/04_graph_extract.py data/raw/graph_raw.json && node pipeline/04_graph.mjs
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { haversine, toLocal } from '../core/geo.js';
import { CLASSES, C, FLAG, CTL, buildCar, stateArcs, footArcs, writePack } from '../core/roadgraph.js';
import { buildTopology, CCH } from '../core/cch.js';

const t0 = Date.now(), log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a), report = {};
const raw = JSON.parse(readFileSync(new URL('../data/raw/graph_raw.json', import.meta.url)));
const conId = new Map(); let nodeSeq = 0;
const node = id => { let n = conId.get(id); if (n === undefined) conId.set(id, n = nodeSeq++); return n; };
const vkey = p => Math.round(p[0] * 1e6) * 1e9 + Math.round(p[1] * 1e6);

// ---------- 1. split segments at connectors and at every attribute change ----------
const has = (r, m) => !r.between || (m >= r.between[0] && m <= r.between[1]);
const CARMODES = ['motor_vehicle', 'car', 'vehicle'], BIKEMODES = ['bicycle', 'vehicle'], FOOTMODES = ['foot'];
function access(seg, m, modes, heading, base) {
  let ok = base, priv = false;
  for (const r of seg.access || []) {
    if (!has(r, m)) continue;
    const w = r.when || {};
    if (w.during || w.vehicle) continue;                                     // time and height conditions: not modelled
    if (w.mode && !w.mode.some(x => modes.includes(x))) continue;
    if (w.heading && (w.heading !== heading || (modes === FOOTMODES && !w.mode))) continue;   // one-way does not bind pedestrians
    if (w.recognized || w.using) { if (r.access_type !== 'denied' && !(w.using && w.using.includes('as_customer'))) { priv = true; if (w.mode) ok = true; } continue; }
    if (r.access_type === 'denied') ok = false;
    else if (base || w.mode) ok = true;
  }
  return [ok, priv];
}
const CARCLS = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'service']);
function classOf(s, link) {
  if (s.cls === 'service') return s.sub === 'parking_aisle' ? C.parking_aisle : s.sub === 'driveway' ? C.driveway : s.sub === 'alley' ? C.alley : C.service;
  if (s.cls === 'footway') return s.sub === 'sidewalk' ? C.sidewalk : s.sub === 'crosswalk' ? C.crosswalk : C.footway;
  if (s.cls === 'track' || s.cls === 'path') return C.path;
  return C[s.cls] ?? C.path;
}
const mph = r => r.max_speed ? r.max_speed.value * (r.max_speed.unit === 'km/h' ? 0.621371 : 1) : 0;
function speedOf(s, m, heading) {
  let v = 0, spec = -1;
  for (const r of s.speed || []) { if (!has(r, m) || r.when?.during || r.when?.mode || r.when?.vehicle) continue; if (r.when?.heading && r.when.heading !== heading) continue; const k = r.when?.heading ? 1 : 0; if (k >= spec && mph(r)) { v = mph(r); spec = k; } }
  return Math.round(v);
}
const NETS = { 'US:I': 'I-', 'US:I:Express': 'I-', 'US:US': 'US-', 'US:FL': 'FL-', 'US:FL:Toll': 'FL-' }, NETP = ['US:I', 'US:I:Express', 'US:US', 'US:FL:Toll', 'US:FL'];
// Toll roads: the route network says so, or the road is the tolled end of one of two county causeways that carry no toll tag in Overture.
// Only the mainland end counts (one plaza each): tagging the whole causeway sent "avoid tolls" trips that start on the island through car parks.
const TOLLENDS = [[/^Rickenbacker Causeway$/, -80.190], [/^Venetian (Way|Causeway)$/, -80.170]];
const names = [''], nameIx = new Map([['', 0]]), nameId = s => { s = s || ''; let i = nameIx.get(s); if (i === undefined) { nameIx.set(s, i = names.length); names.push(s); } return i; };
const cleanName = s => (s || '').split('/')[0].trim();
const barrier = new Map(); for (const k of ['bollard', 'block', 'barrier']) for (const p of raw.pts[k]) barrier.set(vkey(p), 1);
for (const k of ['gate', 'lift_gate']) for (const p of raw.pts[k]) barrier.set(vkey(p), 2);

const atoms = []; let nBlocked = 0, nClosed = 0, segKm = 0;
const segCon = new Map();     // seg index -> connectors
const segIx = new Map(raw.segs.map((s, i) => [s.id, i]));
raw.segs.forEach((s, si) => {
  const xy = s.xy, cum = [0]; for (let i = 1; i < xy.length; i++) cum.push(cum[i - 1] + haversine(xy[i - 1], xy[i]));
  const L = cum.at(-1); if (L < 0.01) return; segKm += L / 1000;
  const cuts = (s.con || []).map(c => ({ m: c.at * L, id: c.connector_id, p: raw.con[c.connector_id] }));   // connectors outside the extract have no position: first computed one is shared (below)
  if (!cuts.length || cuts[0].m > 0.5) cuts.push({ m: 0, id: s.id + ':s' });
  if (Math.max(...cuts.map(c => c.m)) < L - 0.5) cuts.push({ m: L, id: s.id + ':e' });
  const extra = new Set();
  for (const k of ['speed', 'access', 'flags', 'level', 'routes']) for (const r of s[k] || []) if (r.between && !(r.when?.vehicle)) for (const b of r.between) extra.add(b * L);
  for (const m of extra) if (!cuts.some(c => Math.abs(c.m - m) < 1)) cuts.push({ m, id: `${s.id}:${m.toFixed(1)}` });
  cuts.sort((a, b) => a.m - b.m);
  segCon.set(si, cuts);
  const at = m => { let i = 1; while (i < xy.length - 1 && cum[i] < m) i++; const f = Math.max(0, Math.min(1, (m - cum[i - 1]) / (cum[i] - cum[i - 1] || 1))); return [xy[i - 1][0] + (xy[i][0] - xy[i - 1][0]) * f, xy[i - 1][1] + (xy[i][1] - xy[i - 1][1]) * f]; };
  for (const c of cuts) if (!c.p) c.p = raw.con[c.id] ??= at(c.m);
  for (let k = 0; k + 1 < cuts.length; k++) {
    const a = cuts[k], b = cuts[k + 1]; if (b.m - a.m < 0.02 && a.id === b.id) continue;
    const pts = [a.p || at(a.m)]; for (let i = 0; i < xy.length; i++) if (cum[i] > a.m + 0.02 && cum[i] < b.m - 0.02) pts.push(xy[i]); pts.push(b.p || at(b.m));
    const mid = (a.m + b.m) / 2 / L, fl = new Set(); for (const r of s.flags || []) if (has(r, mid)) for (const v of r.values) fl.add(v);
    if (fl.has('is_abandoned')) continue;
    const under = fl.has('is_under_construction');
    let level = 0; for (const r of s.level || []) if (has(r, mid)) level = r.value;
    let ref = '', rp = 99, toll = TOLLENDS.some(([rx, x]) => rx.test(s.name || '') && at((a.m + b.m) / 2)[0] < x);
    for (const r of s.routes || []) { if (!has(r, mid) || !(r.network in NETS)) continue; if (/Toll|Express/.test(r.network)) toll = true; if (!r.ref) continue; const p = NETP.indexOf(r.network); if (p < rp) { rp = p; ref = NETS[r.network] + r.ref; } }
    const cls = classOf(s, 0), car = CARCLS.has(s.cls) && !under;
    let [cf, p1] = access(s, mid, CARMODES, 'forward', car), [cb, p2] = access(s, mid, CARMODES, 'backward', car);
    if (under) cf = cb = false;
    let blocked = 0; for (const p of pts) { const x = barrier.get(vkey(p)); if (x) blocked = Math.max(blocked, x === 1 ? 2 : 1); }
    if (blocked === 2 && (cf || cb)) { cf = cb = false; nBlocked++; }
    const footBase = !['motorway'].includes(s.cls) && !(s.cls === 'trunk' && fl.has('is_link')) && !under;
    const [wk, wp] = access(s, mid, FOOTMODES, 'forward', footBase);
    const bikeBase = footBase && s.cls !== 'steps';
    const [bf, bp] = access(s, mid, BIKEMODES, 'forward', bikeBase), [bb] = access(s, mid, BIKEMODES, 'backward', bikeBase);
    if (!cf && !cb && !wk && !bf && !bb) { nClosed++; continue; }
    const flags = (fl.has('is_link') ? FLAG.LINK : 0) | (toll ? FLAG.TOLL : 0) | (fl.has('is_bridge') ? FLAG.BRIDGE : 0) | (fl.has('is_tunnel') ? FLAG.TUNNEL : 0) | ((s.routes || []).some(r => r.network === 'US:I:Express') ? FLAG.EXPRESS : 0);
    atoms.push({ a: node(a.id), b: node(b.id), pts, cls, flags, level, name: nameId(cleanName(s.name)), ref: nameId(ref), cf, cb, cp: p1 || p2 || blocked === 1, wk, wp, bf, bb, bp, sf: speedOf(s, mid, 'forward'), sb: speedOf(s, mid, 'backward'), parts: [[si, 1]] });
  }
});
report.source = { segments: raw.segs.length, km: Math.round(segKm), atoms: atoms.length, blockedByBollards: nBlocked, noAccessAtAll: nClosed };
log('atoms', report.source);

// ---------- 2. generic chain contraction ----------
const len = p => { let L = 0; for (let i = 1; i < p.length; i++) L += haversine(p[i - 1], p[i]); return L; };
const flip = (l, sw) => { const r = { ...l, a: l.b, b: l.a, pts: l.pts.slice().reverse(), parts: l.parts.map(([s, d]) => [s, 1 - d]).reverse() }; for (const [x, y] of sw) { r[x] = l[y]; r[y] = l[x]; } return r; };
function contract(links, key, sw, hard) {
  const inc = new Map(), add = (n, l) => { let s = inc.get(n); if (!s) inc.set(n, s = new Set()); s.add(l); };
  const live = new Set(links); for (const l of links) { add(l.a, l); add(l.b, l); }
  for (const n of [...inc.keys()]) {
    const s = inc.get(n); if (s.size !== 2 || hard.has(n)) continue;
    let [p, q] = s; if (p.a === p.b || q.a === q.b) continue;
    const P = p.b === n ? p : flip(p, sw), Q = q.a === n ? q : flip(q, sw);
    if (key(P) !== key(Q)) continue;
    const m = { ...P, b: Q.b, pts: P.pts.concat(Q.pts.slice(1)), parts: P.parts.concat(Q.parts) };
    live.delete(p); live.delete(q); live.add(m);
    for (const [x, l] of [[p.a, p], [p.b, p], [q.a, q], [q.b, q]]) inc.get(x).delete(l);
    add(m.a, m); add(m.b, m);
  }
  return [...live];
}
// Tarjan (iterative); returns component id per vertex
function scc(n, first, to) {
  const comp = new Int32Array(n).fill(-1), low = new Int32Array(n), num = new Int32Array(n).fill(-1), st = [], it = new Uint32Array(n); let t = 0, c = 0;
  for (let r = 0; r < n; r++) {
    if (num[r] >= 0) continue; const cs = [r]; num[r] = low[r] = t++; st.push(r); it[r] = first[r];
    while (cs.length) {
      const v = cs.at(-1);
      if (it[v] < first[v + 1]) { const w = to[it[v]++]; if (num[w] < 0) { num[w] = low[w] = t++; st.push(w); it[w] = first[w]; cs.push(w); } else if (comp[w] < 0) low[v] = Math.min(low[v], num[w]); }
      else { cs.pop(); if (cs.length) low[cs.at(-1)] = Math.min(low[cs.at(-1)], low[v]); if (low[v] === num[v]) { let w; do { w = st.pop(); comp[w] = c; } while (w !== v); c++; } }
    }
  }
  return { comp, count: c };
}

// ---------- 3. car graph ----------
const bansRaw = [], hard = new Set();
raw.segs.forEach((s, si) => { for (const b of s.ban || []) { const q = b.sequence.map(x => ({ c: conId.get(x.connector_id), s: segIx.get(x.segment_id) })); if (q.some(x => x.c === undefined || x.s === undefined)) { bansRaw.push(null); continue; } for (const x of q) hard.add(x.c); bansRaw.push({ from: si, head: b.when?.heading, q, fin: b.final_heading }); } });
report.restrictions = { rows: bansRaw.length, outsideArea: bansRaw.filter(x => !x).length };
const CSW = [['cf', 'cb'], ['sf', 'sb']];
const ckey = l => [l.cls, l.flags, l.level, l.name, l.ref, l.cf, l.cb, l.cp, l.cf ? l.sf : 0, l.cb ? l.sb : 0].join();
let car = atoms.filter(l => (l.cf || l.cb) && l.cls <= C.driveway);
const carKm0 = car.reduce((s, l) => s + len(l.pts), 0) / 1000;
function resolveBans(car) {     // seg/heading/connector restrictions -> sequences of directed edge ids
  const endAt = new Map(), startAt = new Map(), put = (m, k, v) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };
  car.forEach((l, i) => {
    const f = l.parts[0], z = l.parts.at(-1);
    if (l.cf) { put(startAt, `${l.a}|${f[0]}|${f[1]}`, 2 * i); put(endAt, `${l.b}|${z[0]}|${z[1]}`, 2 * i); }
    if (l.cb) { put(startAt, `${l.b}|${z[0]}|${1 - z[1]}`, 2 * i + 1); put(endAt, `${l.a}|${f[0]}|${1 - f[1]}`, 2 * i + 1); }
  });
  const out = [], reasons = {}; let unresolved = 0;
  const headTo = e => e & 1 ? car[e >> 1].a : car[e >> 1].b;
  for (const b of bansRaw) {
    if (!b) continue;
    let seqs = [[]]; for (const e of endAt.get(`${b.q[0].c}|${b.from}|${b.head === 'forward' ? 1 : 0}`) || []) seqs[0].push(e);
    seqs = seqs[0].map(e => [e]);
    for (let i = 0; i < b.q.length; i++) {
      const last = i === b.q.length - 1, next = [];
      for (const s of seqs) for (const d of last ? [b.fin === 'forward' ? 1 : 0] : [0, 1]) {
        if (last) { for (const e of startAt.get(`${b.q[i].c}|${b.q[i].s}|${d}`) || []) next.push([...s, e]); continue; }
        let v = b.q[i].c; const p = s.slice();
        for (let g = 0; g < 60; g++) { const e = (startAt.get(`${v}|${b.q[i].s}|${d}`) || [])[0]; if (e === undefined) break; p.push(e); v = headTo(e); if (v === b.q[i + 1].c) { next.push(p); break; } }
      }
      seqs = next;
    }
    if (seqs.length) out.push(...seqs); else { unresolved++; const why = !endAt.has(`${b.q[0].c}|${b.from}|${b.head === 'forward' ? 1 : 0}`) ? 'fromNotDrivable' : !startAt.has(`${b.q.at(-1).c}|${b.q.at(-1).s}|${b.fin === 'forward' ? 1 : 0}`) ? 'toNotDrivable' : 'viaNotConnected'; reasons[why] = (reasons[why] || 0) + 1; }
  }
  return { bans: out, unresolved, reasons };
}
let carBase, dropLog = [];
for (let round = 0; ; round++) {
  car = contract(car, ckey, CSW, hard);
  const r = resolveBans(car);
  report.restrictions.unresolved = round ? report.restrictions.unresolved : r.unresolved;
  if (!round) report.restrictions.unresolvedBecause = r.reasons;
  report.restrictions.pairs = r.bans.filter(b => b.length === 2).length; report.restrictions.viaWay = r.bans.filter(b => b.length > 2).length;
  carBase = tableCar(car, r.bans);
  const g = buildCar(carBase), arcs = g.turns, { comp, count } = scc(g.stateCount, arcs.first, arcs.to);
  const w = new Float64Array(count); for (let s = 0; s < g.edgeCount; s++) w[comp[s]] += g.edgeLen[s];
  let big = 0; for (let i = 0; i < count; i++) if (w[i] > w[big]) big = i;
  const keepF = car.map((l, i) => l.cf && comp[carBase.edgeOf[2 * i]] === big), keepB = car.map((l, i) => l.cb && comp[carBase.edgeOf[2 * i + 1]] === big);
  let dropE = 0; car.forEach((l, i) => { dropE += (l.cf && !keepF[i]) + (l.cb && !keepB[i]); });
  dropLog.push(dropE); log(`car round ${round}: links ${car.length}, directed ${g.edgeCount}, turns ${arcs.to.length}, dropped edges ${dropE}`);
  if (!dropE) break;
  car = car.map((l, i) => ({ ...l, cf: keepF[i], cb: keepB[i] })).filter(l => l.cf || l.cb);
}
function tableCar(car, bans) {
  const nid = new Map(), nodes = []; const N = (n, p) => { let i = nid.get(n); if (i === undefined) { nid.set(n, i = nodes.length); nodes.push(p); } return i; };
  // spatial (Hilbert-ish) link order for locality and small deltas
  const t = { linkCount: car.length, from: new Uint32Array(car.length), to: new Uint32Array(car.length), cls: new Uint8Array(car.length), flags: new Uint8Array(car.length), level: new Int8Array(car.length), name: new Uint16Array(car.length), ref: new Uint16Array(car.length), dirs: new Uint8Array(car.length), sf: new Uint8Array(car.length), sb: new Uint8Array(car.length), ctlF: new Uint8Array(car.length), ctlB: new Uint8Array(car.length), pts: car.map(l => l.pts) };
  car.forEach((l, i) => { t.from[i] = N(l.a, l.pts[0]); t.to[i] = N(l.b, l.pts.at(-1)); t.cls[i] = l.cls; t.flags[i] = l.flags | (l.cp ? FLAG.PRIVATE : 0) | (l.round ? FLAG.ROUNDABOUT : 0); t.level[i] = l.level; t.name[i] = l.name; t.ref[i] = l.ref; t.dirs[i] = (l.cf ? 1 : 0) | (l.cb ? 2 : 0); t.sf[i] = l.sf; t.sb[i] = l.sb; });
  t.nodeCount = nodes.length; t.nodeSignal = new Uint8Array(nodes.length);
  t.edgeOf = new Int32Array(2 * car.length).fill(-1); let e = 0; car.forEach((l, i) => { if (l.cf) t.edgeOf[2 * i] = e++; if (l.cb) t.edgeOf[2 * i + 1] = e++; });
  t.bans = bans.map(b => b.map(x => t.edgeOf[x])).filter(b => b.every(x => x >= 0));
  return t;
}
const hil = p => { let x = Math.floor((p[0] + 80.4) * 1e5) & 0xffff, y = Math.floor((p[1] - 25.6) * 1e5) & 0xffff, d = 0; for (let s = 32768; s; s >>= 1) { const rx = x & s ? 1 : 0, ry = y & s ? 1 : 0; d = d * 4 + ((3 * rx) ^ ry); if (!ry) { if (rx) { x = 65535 - x; y = 65535 - y; } [x, y] = [y, x]; } } return d; };
const sortLinks = ls => ls.map(l => [hil(l.pts[l.pts.length >> 1]), l]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
car = sortLinks(car);
// roundabouts: small one-way loops, counter-clockwise, round (no sharp corner)
{
  const outOf = new Map(); car.forEach((l, i) => { if (l.cf !== l.cb) { const L = l.cf ? l : flip(l, CSW); const a = outOf.get(L.a) || []; a.push([L, i]); outOf.set(L.a, a); } });
  const brg = (p, q) => Math.atan2((q[0] - p[0]) * Math.cos(p[1] * Math.PI / 180), q[1] - p[1]), nrm = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  let found = 0; const done = new Set();
  for (const arr of outOf.values()) for (const [L0, i0] of arr) {
    if (done.has(i0) || L0.cls > C.unclassified && L0.cls !== C.service) continue;
    let path = [[L0, i0]], v = L0.b, total = len(L0.pts), last = L0;
    while (v !== L0.a && path.length < 14 && total < 320) {
      const inB = brg(last.pts.at(-2), last.pts.at(-1)); let best = null, ba = 9;
      for (const [M, j] of outOf.get(v) || []) { const t = nrm(brg(M.pts[0], M.pts[1]) - inB); if (t < 0.35 && t > -1.3 && t < ba) { ba = t; best = [M, j]; } }   // most left
      if (!best) break; path.push(best); last = best[0]; v = last.b; total += len(last.pts);
    }
    if (v !== L0.a || total > 320 || total < 25) continue;
    const ring = []; for (const [M] of path) for (const p of M.pts) { const q = toLocal(...p); if (!ring.length || Math.hypot(q[0] - ring.at(-1)[0], q[1] - ring.at(-1)[1]) > 0.5) ring.push(q); }
    let A = 0, P = 0, sharp = 0; for (let i = 1; i < ring.length; i++) { A += ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1]; P += Math.hypot(ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1]); if (i + 1 < ring.length) { const t = nrm(Math.atan2(ring[i + 1][0] - ring[i][0], ring[i + 1][1] - ring[i][1]) - Math.atan2(ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1])); sharp = Math.max(sharp, Math.abs(t)); } }
    if (A / 2 * 4 * Math.PI / (P * P) < 0.82 || sharp > 1.2) continue;
    found++; for (const [, i] of path) { done.add(i); car[i].round = true; }
  }
  report.roundabouts = found;
}
const rb = resolveBans(car); carBase = tableCar(car, rb.bans);
// signals and stop signs sit on the approach, a few metres before the junction: walk to the junction they control
{
  const arms = Array.from({ length: carBase.nodeCount }, () => []); car.forEach((l, i) => { arms[carBase.from[i]].push(i); if (carBase.to[i] !== carBase.from[i]) arms[carBase.to[i]].push(i); });
  const at = new Map(); car.forEach((l, i) => l.pts.forEach((p, k) => { const q = vkey(p); (at.get(q) || at.set(q, []).get(q)).push([i, k]); }));
  const stat = { signals: 0, stops: 0, yields: 0, midblock: 0, offRoad: 0 };
  const seg = i => len(car[i].pts);
  const setE = (i, d, c) => { const a = d ? carBase.ctlB : carBase.ctlF; if (c > a[i]) a[i] = c; };
  for (const [kind, c, st] of [['traffic_signals', CTL.SIGNAL, 'signals'], ['stop', CTL.STOP, 'stops'], ['give_way', CTL.YIELD, 'yields']]) for (const p of raw.pts[kind]) {
    const hits = at.get(vkey(p)); if (!hits) { stat.offRoad++; continue; }
    const [i0, k0] = hits[0], l0 = car[i0], nd = k0 === 0 ? carBase.from[i0] : k0 === l0.pts.length - 1 ? carBase.to[i0] : -1;
    if (nd >= 0 && arms[nd].length >= 3) { for (const i of arms[nd]) { if (carBase.to[i] === nd && l_(i, 1)) setE(i, 0, c); if (carBase.from[i] === nd && l_(i, 2)) setE(i, 1, c); } if (c === CTL.SIGNAL) carBase.nodeSignal[nd] = 1; stat[st]++; continue; }
    const starts = []; for (const [i, k] of hits.slice(0, 2)) { const l = car[i]; if (l.cf && k < l.pts.length - 1) starts.push([i, 0, len(l.pts.slice(k))]); if (l.cb && k > 0) starts.push([i, 1, len(l.pts.slice(0, k + 1))]); if (l.cf && k === l.pts.length - 1 && hits.length === 1) starts.push([i, 0, 0]); }
    let best = null;
    for (let [i, d, dist] of starts) {
      for (let g = 0; g < 8 && dist <= 60; g++) {
        const v = d ? carBase.from[i] : carBase.to[i];
        if (arms[v].length >= 3) { if (!best || dist < best[2]) best = [i, d, dist, v]; break; }
        const j = arms[v].find(x => x !== i); if (j === undefined) break;
        const nd = carBase.from[j] === v ? 0 : 1; if (!(nd ? car[j].cb : car[j].cf)) break; i = j; d = nd; dist += seg(j);
      }
    }
    if (!best) { stat.midblock++; continue; }
    setE(best[0], best[1], c); if (c === CTL.SIGNAL) carBase.nodeSignal[best[3]] = 1; stat[st]++;
  }
  function l_(i, bit) { return carBase.dirs[i] & bit; }
  // uniform rule: every approach to a signalled junction waits at the signal once; short links between two signalled nodes of the same junction do not
  car.forEach((l, i) => { const L = seg(i), a = carBase.from[i], b = carBase.to[i], inner = L < 35 && carBase.nodeSignal[a] && carBase.nodeSignal[b]; if (l.cf) carBase.ctlF[i] = inner ? 0 : carBase.nodeSignal[b] ? CTL.SIGNAL : carBase.ctlF[i]; if (l.cb) carBase.ctlB[i] = inner ? 0 : carBase.nodeSignal[a] ? CTL.SIGNAL : carBase.ctlB[i]; });
  stat.signalNodes = carBase.nodeSignal.reduce((a, b) => a + b, 0); report.controls = stat;
}
const carKm = car.reduce((s, l) => s + len(l.pts), 0) / 1000;
const G = buildCar(carBase);
report.car = { nodes: G.nodeCount, links: car.length, edges: G.edgeCount, states: G.stateCount, turns: G.turns.to.length, km: Math.round(carKm), kmBeforeScc: Math.round(carKm0), droppedKmPct: +(100 * (1 - carKm / carKm0)).toFixed(2), droppedEdgesPerRound: dropLog };
log('car', report.car, report.restrictions, report.controls, 'roundabouts', report.roundabouts);

// ---------- 4. walk + bike graph (node based, shared topology) ----------
const FSW = [['bf', 'bb']];
const fkey = l => [l.cls, l.flags & (FLAG.BRIDGE | FLAG.TUNNEL), l.level, l.name, l.wk, l.bf, l.bb, l.wp || l.bp].join();
let foot = atoms.filter(l => l.wk || l.bf || l.bb).map(l => ({ ...l, parts: [] }));
const footKm0 = foot.reduce((s, l) => s + len(l.pts), 0) / 1000;
for (let round = 0; ; round++) {   // keep what the largest walking component reaches; bike uses its own SCC flag
  foot = contract(foot, fkey, FSW, new Set());
  const id = new Map(), N = n => { let i = id.get(n); if (i === undefined) id.set(n, i = id.size); return i; };
  const run = (f, b) => { const E = []; foot.forEach(l => { const a = N(l.a), c = N(l.b); if (f(l)) E.push([a, c]); if (b(l)) E.push([c, a]); }); const n = id.size, first = new Uint32Array(n + 1); for (const [a] of E) first[a + 1]++; for (let i = 0; i < n; i++) first[i + 1] += first[i]; const pos = first.slice(), to = new Uint32Array(E.length); for (const [a, c] of E) to[pos[a]++] = c; const { comp, count } = scc(n, first, to), w = new Uint32Array(count); for (const c of comp) w[c]++; let big = 0; for (let i = 0; i < count; i++) if (w[i] > w[big]) big = i; return l => comp[id.get(l.a)] === big && comp[id.get(l.b)] === big; };
  foot.forEach(l => { N(l.a); N(l.b); });
  const okW = run(l => l.wk, l => l.wk), okB = run(l => l.bf, l => l.bb); let drop = 0;
  foot = foot.map(l => { const w = l.wk && okW(l), b = okB(l), bf = l.bf && b, bb = l.bb && b; if (w !== l.wk || bf !== l.bf || bb !== l.bb) drop++; return { ...l, wk: w, bf, bb }; }).filter(l => l.wk || l.bf || l.bb);
  log(`foot round ${round}: links ${foot.length}, changed ${drop}`); if (!drop) break;
}
foot = sortLinks(foot);
// unnamed footways borrow the name of the street they run along; crosswalks the name of the street they cross
{
  const cell = 60, grid = new Map(); for (const l of atoms) { if (!l.name || l.cls > C.living_street || l.cls === C.motorway) continue; for (let i = 1; i < l.pts.length; i++) { const p = toLocal(...l.pts[i - 1]), q = toLocal(...l.pts[i]), s = { p, q, name: l.name, L: Math.hypot(q[0] - p[0], q[1] - p[1]) }; if (!s.L) continue; const n = Math.ceil(s.L / cell), seen = new Set(); for (let k = 0; k <= n; k++) { const x = Math.floor((p[0] + (q[0] - p[0]) * k / n) / cell), y = Math.floor((p[1] + (q[1] - p[1]) * k / n) / cell), g = x * 1e5 + y; if (!seen.has(g)) { seen.add(g); (grid.get(g) || grid.set(g, []).get(g)).push(s); } } } }
  let along = 0, cross = 0;
  for (const l of foot) {
    l.side = 0; if (l.name || l.cls < C.footway) continue;
    const pts = l.pts.map(p => toLocal(...p)), vote = new Map(), L = len(l.pts), isX = l.cls === C.crosswalk; if (L < 4) continue;
    const step = isX ? L / 4 : Math.max(5, L / 12); let next = step / 2, d = 0;
    for (let i = 1; i < pts.length; i++) { const [p, q] = [pts[i - 1], pts[i]], s = Math.hypot(q[0] - p[0], q[1] - p[1]); while (next <= d + s && s > 0) {
      const f = (next - d) / s, x = p[0] + (q[0] - p[0]) * f, y = p[1] + (q[1] - p[1]) * f, ux = (q[0] - p[0]) / s, uy = (q[1] - p[1]) / s; let bd = isX ? 14 : 24, bn = 0;
      for (let cx = -1; cx <= 1; cx++) for (let cy = -1; cy <= 1; cy++) for (const r of grid.get((Math.floor(x / cell) + cx) * 1e5 + Math.floor(y / cell) + cy) || []) { const rx = (r.q[0] - r.p[0]) / r.L, ry = (r.q[1] - r.p[1]) / r.L, cos = Math.abs(rx * ux + ry * uy); if (isX ? cos > 0.6 : cos < 0.94) continue; const t = Math.max(0, Math.min(r.L, (x - r.p[0]) * rx + (y - r.p[1]) * ry)), dd = Math.hypot(x - r.p[0] - rx * t, y - r.p[1] - ry * t); if (dd < bd) { bd = dd; bn = r.name; } }
      vote.set(bn, (vote.get(bn) || 0) + 1); next += step; } d += s; }
    let tot = 0, bn = 0, bv = 0; for (const [n, v] of vote) { tot += v; if (n && v > bv) { bv = v; bn = n; } }
    if (bn && bv / tot > (isX ? 0.4 : 0.55)) { l.name = bn; l.side = 1; isX ? cross++ : along++; }
  }
  report.inferredNames = { along, cross };
}
const nid = new Map(), F = { linkCount: foot.length, from: new Uint32Array(foot.length), to: new Uint32Array(foot.length), cls: new Uint8Array(foot.length), flags: new Uint8Array(foot.length), level: new Int8Array(foot.length), name: new Uint16Array(foot.length), dirs: new Uint8Array(foot.length), pts: foot.map(l => l.pts) };
foot.forEach((l, i) => { for (const n of [l.a, l.b]) if (!nid.has(n)) nid.set(n, nid.size); F.from[i] = nid.get(l.a); F.to[i] = nid.get(l.b); F.cls[i] = l.cls; F.flags[i] = l.flags & (FLAG.BRIDGE | FLAG.TUNNEL) | (l.wp || l.bp ? FLAG.PRIVATE : 0) | (l.side ? FLAG.INFERRED : 0); F.level[i] = l.level; F.name[i] = l.name; F.dirs[i] = (l.wk ? 1 : 0) | (l.bf ? 2 : 0) | (l.bb ? 4 : 0); });
F.nodeCount = nid.size;
const footKm = foot.reduce((s, l) => s + len(l.pts), 0) / 1000;
report.foot = { nodes: F.nodeCount, links: foot.length, km: Math.round(footKm), droppedKmPct: +(100 * (1 - footKm / footKm0)).toFixed(2), walkLinks: foot.filter(l => l.wk).length, bikeLinks: foot.filter(l => l.bf || l.bb).length };
log('foot', report.foot, report.inferredNames);

// ---------- 5. nested dissection by inertial flow ----------
function inertialFlow(n, A, B, X, Y, wantNodes) {
  const m = A.length, first = new Uint32Array(n + 1); for (let i = 0; i < m; i++) { first[A[i] + 1]++; first[B[i] + 1]++; } for (let i = 0; i < n; i++) first[i + 1] += first[i];
  const inc = new Uint32Array(2 * m), pos = first.slice(); for (let i = 0; i < m; i++) { inc[pos[A[i]]++] = i; inc[pos[B[i]]++] = i; }
  const cell = new Int32Array(n), flow = new Int8Array(m), lvl = new Int32Array(n), side = new Int8Array(n), itr = new Uint32Array(n), gone = new Uint8Array(n), out = []; let cid = 0;
  const other = (e, v) => A[e] === v ? B[e] : A[e];
  const alive = e => cell[A[e]] === cell[B[e]] && !gone[A[e]] && !gone[B[e]];
  function cut(nodes) {
    let best = null, N = nodes.length;
    const dirs = N > 400 ? 12 : 6;
    for (let k = 0; k < dirs; k++) for (const frac of N > 2000 ? [0.2, 0.35] : [0.25]) {
      const th = Math.PI * k / dirs, cx = Math.cos(th), cy = Math.sin(th), key = Float64Array.from(nodes, v => X[v] * cx + Y[v] * cy), ord = Array.from(nodes.keys()).sort((a, b) => key[a] - key[b]), q = Math.max(1, Math.floor(N * frac));
      for (const v of nodes) { side[v] = 0; for (let i = first[v]; i < first[v + 1]; i++) flow[inc[i]] = 0; }
      const S = [], T = []; for (let i = 0; i < q; i++) { S.push(nodes[ord[i]]); T.push(nodes[ord[N - 1 - i]]); } for (const v of S) side[v] = 1; for (const v of T) side[v] = 2;
      let F = 0; const cap = (e, v) => A[e] === v ? 1 - flow[e] : 1 + flow[e], lim = best ? best.score * N / 2 + 1 : 1e9;
      const bfs = (src, stopSide, rev) => { for (const v of nodes) lvl[v] = -1; const Q = src.slice(); for (const v of Q) lvl[v] = 0; let hit = false; for (let h = 0; h < Q.length; h++) { const v = Q[h]; for (let i = first[v]; i < first[v + 1]; i++) { const e = inc[i]; if (!alive(e)) continue; const w = other(e, v); if (w === v || lvl[w] >= 0 || (rev ? cap(e, w) : cap(e, v)) <= 0) continue; lvl[w] = lvl[v] + 1; if (side[w] === stopSide) hit = true; Q.push(w); } } return hit; };
      while (F <= lim && bfs(S, 2, false)) {
        for (const v of nodes) itr[v] = first[v];
        for (const s of S) for (;;) {        // iterative DFS for one augmenting path at a time
          const path = [], vs = [s]; let ok = false;
          while (vs.length) { const v = vs.at(-1); if (side[v] === 2) { ok = true; break; } let adv = false; for (; itr[v] < first[v + 1]; itr[v]++) { const e = inc[itr[v]]; if (!alive(e)) continue; const w = other(e, v); if (w !== v && lvl[w] === lvl[v] + 1 && cap(e, v) > 0) { path.push([e, v]); vs.push(w); adv = true; break; } } if (!adv) { vs.pop(); const p = path.pop(); if (p) itr[p[1]]++; } }
          if (!ok) break; F++; for (const [e, v] of path) flow[e] += A[e] === v ? 1 : -1;
        }
      }
      if (F > lim) continue;
      for (const [src, rev] of [[S, false], [T, true]]) { bfs(src, 9, rev); let c = 0; for (const v of nodes) if (lvl[v] >= 0) c++; const bal = Math.min(c, N - c); if (!bal) continue; const score = F / bal; if (!best || score < best.score) best = { score, F, set: nodes.filter(v => lvl[v] >= 0) }; }
    }
    return best;
  }
  const comps = nodes => { const id = cell[nodes[0]], res = [], seen = new Set(); for (const s of nodes) { if (seen.has(s)) continue; const Q = [s]; seen.add(s); for (let h = 0; h < Q.length; h++) for (let i = first[Q[h]]; i < first[Q[h] + 1]; i++) { const e = inc[i]; if (!alive(e)) continue; const w = other(e, Q[h]); if (cell[w] === id && !seen.has(w)) { seen.add(w); Q.push(w); } } res.push(Q); } return res; };
  const loops = v => { const r = []; for (let i = first[v]; i < first[v + 1]; i++) if (A[inc[i]] === B[inc[i]] && r.at(-1) !== inc[i]) r.push(inc[i]); return r; };
  function rec(nodes) {
    if (!nodes.length) return;
    if (nodes.length === 1) { if (wantNodes) out.push(nodes[0]); else out.push(...loops(nodes[0])); return; }
    const cs = comps(nodes); if (cs.length > 1) { for (const c of cs) { cid++; for (const v of c) cell[v] = cid; } for (const c of cs) rec(c); return; }
    const c = cut(nodes); const inA = new Set(c.set), a = c.set, b = nodes.filter(v => !inA.has(v)), ce = new Set();
    for (const v of a) for (let i = first[v]; i < first[v + 1]; i++) { const e = inc[i]; if (alive(e) && !inA.has(other(e, v))) ce.add(e); }
    if (!wantNodes) { cid++; for (const v of b) cell[v] = cid; rec(a); rec(b); out.push(...ce); return; }
    // node separator = minimum vertex cover of the cut edges (greedy, by degree in the cut)
    const sep = [], left = new Set(ce); while (left.size) { const d = new Map(); let bv = -1, bd = 0; for (const e of left) for (const v of [A[e], B[e]]) { const x = (d.get(v) || 0) + 1; d.set(v, x); if (x > bd) { bd = x; bv = v; } } sep.push(bv); for (const e of left) if (A[e] === bv || B[e] === bv) left.delete(e); }
    for (const v of sep) gone[v] = 1; const S = new Set(sep), a2 = a.filter(v => !S.has(v)), b2 = b.filter(v => !S.has(v)); cid++; for (const v of b2) cell[v] = cid; rec(a2); rec(b2); out.push(...sep);
  }
  rec(Array.from({ length: n }, (_, i) => i)); return out;
}
function pack(n, tail, head, rank) {       // topology, with arcs that are infinite for every metric removed
  const T = Uint32Array.from(tail, v => rank[v]), H = Uint32Array.from(head, v => rank[v]), t = buildTopology(n, T, H), full = t.head.length;
  const c = new CCH(t), met = c.customize(c.slots(T, H), new Int32Array(T.length).fill(1));
  const keep = []; const firstUp = new Uint32Array(n + 1);
  for (let v = 0; v < n; v++) { for (let a = t.firstUp[v]; a < t.firstUp[v + 1]; a++) if (met.up[a] < 1e9 || met.dn[a] < 1e9) keep.push(t.head[a]); firstUp[v + 1] = keep.length; }
  let tri = 0; const deg = v => firstUp[v + 1] - firstUp[v]; for (let v = 0; v < n; v++) tri += deg(v) * (deg(v) - 1) / 2;
  let depth = 0, dmax = 0; const dep = new Uint32Array(n); for (let v = n - 1; v >= 0; v--) { dep[v] = t.parent[v] < 0 ? 1 : dep[t.parent[v]] + 1; depth += dep[v]; dmax = Math.max(dmax, dep[v]); }
  return { topo: { n, firstUp, head: Uint32Array.from(keep), parent: t.parent }, stats: { vertices: n, inputArcs: T.length, chordalArcs: full, keptArcs: keep.length, triangles: tri, avgDepth: Math.round(depth / n), maxDepth: dmax } };
}
const carNX = new Float64Array(G.nodeCount), carNY = new Float64Array(G.nodeCount); car.forEach((l, i) => { [carNX[carBase.from[i]], carNY[carBase.from[i]]] = toLocal(...l.pts[0]);[carNX[carBase.to[i]], carNY[carBase.to[i]]] = toLocal(...l.pts.at(-1)); });
const linkOrder = inertialFlow(G.nodeCount, carBase.from, carBase.to, carNX, carNY, false);
if (new Set(linkOrder).size !== car.length) throw new Error('order misses links ' + new Set(linkOrder).size + ' of ' + car.length);
const byLink = Array.from({ length: car.length }, () => []); for (let s = 0; s < G.stateCount; s++) byLink[G.edgeLink[G.stateEdge[s]] >> 1].push(s);
const rank = new Uint32Array(G.stateCount); let r0 = 0; for (const l of linkOrder) for (const s of byLink[l]) rank[s] = r0++;
const sa = stateArcs(G), cp = pack(G.stateCount, sa.tail, sa.head, rank); report.carCch = cp.stats; log('car CCH', cp.stats);
const fx = new Float64Array(F.nodeCount), fy = new Float64Array(F.nodeCount); foot.forEach((l, i) => { [fx[F.from[i]], fy[F.from[i]]] = toLocal(...l.pts[0]);[fx[F.to[i]], fy[F.to[i]]] = toLocal(...l.pts.at(-1)); });
const nOrder = inertialFlow(F.nodeCount, F.from, F.to, fx, fy, true); if (nOrder.length !== F.nodeCount) throw new Error('foot order');
const frank = new Uint32Array(F.nodeCount); nOrder.forEach((v, i) => { frank[v] = i; });
const fa = footArcs(F), fp = pack(F.nodeCount, fa.tail, fa.head, frank); report.footCch = fp.stats; log('foot CCH', fp.stats);

// ---------- 6. write ----------
const outDir = process.env.ATLAS_OUT ? new URL(`file://${process.env.ATLAS_OUT}/`) : new URL('../data/out/', import.meta.url); mkdirSync(outDir, { recursive: true });
const { bin, meta } = writePack({ car: carBase, carRank: rank, carTopo: cp.topo, foot: F, footRank: frank, footTopo: fp.topo });
meta.names = names; meta.report = report; meta.classes = CLASSES;
const js = JSON.stringify(meta), put = [['graph.bin', bin], ['graph.json', js]]; for (const [f, d] of put) writeFileSync(new URL(f + '.tmp', outDir), d); for (const [f] of put) renameSync(new URL(f + '.tmp', outDir), new URL(f, outDir));   // readers never see half a file
log(`graph.bin ${(bin.length / 1e6).toFixed(2)} MB, graph.json ${(js.length / 1e6).toFixed(2)} MB`, Object.fromEntries(Object.entries(meta.sections).map(([k, v]) => [k, v.bytes])));
