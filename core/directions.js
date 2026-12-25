// Turn-by-turn text from a path. Works on the engine's edge arrays; knows nothing about queries.
import { C, FLAG, wrap } from './roadgraph.js';
import { haversine } from './geo.js';
const D = 180 / Math.PI, DIR8 = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const compass = r => DIR8[Math.round(((r * D % 360) + 360) % 360 / 45) % 8];
const ord = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const brg = (p, q) => Math.atan2((q[0] - p[0]) * Math.cos(p[1] / D), q[1] - p[1]);
const modifier = a => { const x = Math.abs(a), s = a > 0 ? 'right' : 'left'; return x < 25 ? 'straight' : x < 55 ? 'slight ' + s : x <= 125 ? s : x < 170 ? 'sharp ' + s : 'uturn'; };
const TURN = { 'slight left': 'Turn slightly left', 'slight right': 'Turn slightly right', left: 'Turn left', right: 'Turn right', 'sharp left': 'Make a sharp left', 'sharp right': 'Make a sharp right', straight: 'Continue straight', uturn: 'Make a U-turn' };

// cardinal suffix for signed highways, from the direction actually driven (Florida: odd = north-south, even = east-west; 3-digit interstates go by bearing)
function cardinal(ref, b) {
  const m = /^(?:I|US|FL)-(\d+)/.exec(ref); if (!m) return ''; const n = +m[1], ns = Math.cos(b) >= 0 ? 'N' : 'S', ew = Math.sin(b) >= 0 ? 'E' : 'W';
  return ' ' + (n < 100 || ref[0] === 'F' ? (n % 2 ? ns : ew) : Math.abs(Math.cos(b)) > Math.abs(Math.sin(b)) ? ns : ew);
}
export function roadLabel(R, e, b = R.car.bearOut[e]) {
  const g = R.car, n = R.names[g.edgeNameIdx[e]], r = R.names[g.edgeRefIdx[e]];
  if (g.edgeClass[e] !== C.motorway) return n || r; const s = r ? r + cardinal(r, b) + (g.edgeFlags[e] & FLAG.EXPRESS ? ' Express' : '') : ''; return s && n ? `${s}/${n}` : s || n;
}
const same = (R, e, f) => { const g = R.car, a = g.edgeNameIdx, r = g.edgeRefIdx; if (r[e] && r[e] === r[f] && g.edgeClass[e] === C.motorway && g.edgeClass[f] === C.motorway) return true; return a[e] ? a[e] === a[f] || (!a[f] && r[e] && r[e] === r[f]) : r[e] ? r[e] === r[f] : !a[f] && !r[f]; };

export function carSteps(R, p) {
  const g = R.car, E = p.edges, n = E.length, G = p.geometry, F = g.edgeFlags, K = g.edgeClass, isLink = e => F[e] & FLAG.LINK, isRound = e => F[e] & FLAG.ROUNDABOUT, key = e => g.edgeNameIdx[e] || (g.edgeRefIdx[e] ? -g.edgeRefIdx[e] : 0);
  const ang = (e, f) => (g.edgeReverse[e] === f ? Math.PI : wrap(g.bearOut[f] - g.bearIn[e])) * D;
  const others = (e, f) => { const v = g.edgeTo[e], r = []; for (let i = g.firstOut[v]; i < g.firstOut[v + 1]; i++) { const x = g.outEdges[i]; if (x !== f && x !== g.edgeReverse[e]) r.push(x); } return r; };
  // where a highway leads: bearing over the next ~2 km of the same road
  const label = i => { const a = p.pos[i]; let j = i, L = 0; while (j < n && L < 2000 && same(R, E[i], E[j])) L += p.segLen[j++]; const q = G[p.pos[j]]; return roadLabel(R, E[i], G[a] === q ? undefined : brg(G[a], q)); };
  const ev = []; let cur = key(E[0]);
  const add = (i, type, mod, li, extra) => { ev.push({ i, type, modifier: mod, li, ...extra }); if (li !== undefined && li !== null) cur = key(E[li]) || cur; };
  let i = 1;
  while (i < n) {
    const e = E[i - 1], f = E[i], a = ang(e, f);
    if (isRound(f) && !isRound(e)) {
      let j = i, exits = 0; while (j < n && isRound(E[j])) { const v = g.edgeTo[E[j]]; let out = false; for (let k = g.firstOut[v]; k < g.firstOut[v + 1]; k++) { const x = g.outEdges[k]; if (!isRound(x) && K[x] < C.service || x === E[j + 1] && !isRound(x)) out = true; } if (out) exits++; j++; }
      if (j < n) { const t = wrap(g.bearOut[E[j]] - g.bearIn[e]) * D, stay = same(R, e, E[j]) && key(e); add(i, 'roundabout', modifier(t), j, { exit: exits, stay }); } else add(i, 'roundabout', 'right', null, {});
      i = j + 1; continue;
    }
    if (isLink(f) && !isLink(e)) {
      let j = i, L = 0; while (j < n && isLink(E[j])) L += p.segLen[j++]; const t = j < n ? E[j] : -1, hw = t >= 0 && K[t] === C.motorway;
      if (K[e] !== C.motorway && !hw && L < 220 && t >= 0) {           // slip lane: part of one ordinary turn
        const tot = wrap(g.bearOut[t] - g.bearIn[e]) * D; if (same(R, e, t) && Math.abs(tot) < 50) { /* stays on its road */ } else if (Math.abs(tot) < 25) { if (key(t) && key(t) !== cur) add(i, 'new name', 'straight', j); } else add(i, Math.abs(tot) > 165 ? 'uturn' : 'turn', modifier(tot), j, { stay: same(R, e, t) && key(t) });
        cur = key(t) || cur; i = j + 1; continue;
      }
      const o = others(e, f), side = o.length && ang(e, o[0]) > a ? 'left' : 'right';
      if (K[e] === C.motorway || !isRound(e)) add(i, K[e] === C.motorway ? 'off ramp' : 'on ramp', Math.abs(a) > 50 && K[e] !== C.motorway ? modifier(a) : 'slight ' + side, t >= 0 ? j : null, { side });
      cur = -1e6; i++; continue;
    }
    if (isLink(e)) {
      const o = others(e, f).filter(x => Math.abs(ang(e, x)) < 60);
      if (isLink(f)) { const forks = o.filter(x => isLink(x) || K[x] === C.motorway); if (forks.length && Math.abs(a) < 60) { let j = i; while (j < n && isLink(E[j])) j++; const s = a > ang(e, forks[0]) ? 'right' : 'left'; add(i, 'fork', 'slight ' + s, j < n ? j : null, { side: s }); cur = -1e6; } else if (Math.abs(a) >= 60 && g.arms[g.edgeTo[e]] > 2) { let j = i; while (j < n && isLink(E[j])) j++; add(i, 'turn', modifier(a), j < n ? j : null, {}); } i++; continue; }
      if (key(f) && key(f) === cur) { i++; continue; }
      if (K[f] <= C.trunk && Math.abs(a) < 40) add(i, 'merge', a > 0 ? 'slight right' : 'slight left', i); else if (Math.abs(a) < 30) { if (key(f)) add(i, 'new name', 'straight', i); } else add(i, 'turn', modifier(a), i);
      cur = key(f) || cur; i++; continue;
    }
    if (isRound(e)) { cur = key(f) || cur; i++; continue; }
    const o = others(e, f), x = Math.abs(a), st = same(R, e, f), rel = K[f] >= C.service ? o : o.filter(q => K[q] < C.service), straighter = rel.some(q => Math.abs(ang(e, q)) < x - 5 && Math.abs(ang(e, q)) < 50);
    // still the same road. A motorway name that starts under the same number is held back until the number ends ("I-395" -> "MacArthur Causeway")
    const onward = () => { if (K[e] !== C.motorway || !g.edgeRefIdx[e]) cur = key(f) || cur; else if (g.edgeRefIdx[f] !== g.edgeRefIdx[e] && key(f) && key(f) !== cur) add(i, 'new name', 'straight', i); };
    if (g.edgeReverse[e] === f || x > 168) add(i, 'uturn', 'uturn', i, {});
    else if (!o.length || !rel.length && x < 60) { if (st) onward(); else if (key(f) && key(f) !== cur) add(i, 'new name', 'straight', i); }
    else if (st) { if (K[f] === C.motorway) onward(); else if (K[e] === C.motorway && key(f) && key(f) !== cur && x < 50) add(i, 'new name', 'straight', i); else if (x >= 50 && (straighter || x > 75) || x > 25 && straighter && key(f) && K[f] > C.motorway && x > 40) add(i, 'turn', modifier(a), i, { stay: !!key(f) }); }
    else if (x < 28 || x < 48 && !straighter) {
      if (K[e] === C.motorway && K[f] === C.motorway) { const h = o.filter(q => K[q] === C.motorway && !isLink(q) && Math.abs(ang(e, q)) < 50); if (h.length && key(f) !== cur) { const s = a > ang(e, h[0]) ? 'right' : 'left'; add(i, 'fork', 'slight ' + s, i, { side: s }); } else if (key(f) && key(f) !== cur) add(i, 'new name', 'straight', i); }
      else if (key(f) && key(f) !== cur) add(i, 'new name', 'straight', i);
    } else if (!key(f) && !key(e) && x < 45) { /* bend inside a car park */ }
    else if (key(f) && key(f) === cur && x < 45) { /* back on the road we were on */ }
    else add(i, 'turn', modifier(a), i, {});
    i++;
  }
  // ---- clean-up: maneuvers a person would describe as one ----
  const gap = (a, b) => { let L = 0; for (let k = a.i; k < b.i; k++) L += p.segLen[k]; return L; }, before = s => { for (let k = s.i - 1; k >= 0; k--) if (key(E[k]) && !isLink(E[k])) return key(E[k]); return 0; }, nameOf = s => s.li == null ? 0 : key(E[s.li]);
  const alike = (a, b) => { const x = R.names[a] || '', y = R.names[b] || ''; return !!x && !!y && (x.endsWith(y) || y.endsWith(x)); };   // "Dixie Highway" / "South Dixie Highway"
  const turnish = s => s.type === 'turn';
  for (let k = 0; k + 1 < ev.length;) {
    const s = ev[k], t = ev[k + 1], L = gap(s, t);
    if (s.type === 'new name' && (t.type === 'new name' ? L < 80 : L < 45)) { ev.splice(k, 1); k = Math.max(0, k - 1); continue; }
    if (s.type === 'new name' && t.type === 'new name' && L < (alike(nameOf(s), nameOf(t)) ? 3000 : 250) && nameOf(t) === before(s)) { ev.splice(k, 2); k = Math.max(0, k - 1); continue; }
    if (turnish(s) && turnish(t) && L < 45) {
      const tot = wrap(g.bearOut[E[t.i]] - g.bearIn[E[s.i - 1]]) * D, l1 = s.modifier.includes('left'), l2 = t.modifier.includes('left');
      if (l1 === l2) { const u = Math.abs(tot) > 150 || l1 !== tot < 0, cont = nameOf(t) && nameOf(t) === before(s); if (u && !cont && L >= 20) { k++; continue; } ev.splice(k, 2, { ...t, i: s.i, type: u ? 'uturn' : 'turn', modifier: u ? 'uturn' : modifier(Math.abs(tot) < 28 ? (l1 ? -60 : 60) : tot), stay: !u && nameOf(t) === before(s) && nameOf(t) }); if (u) k = Math.max(0, k - 1); continue; }
      if (L < 22 && Math.abs(tot) < 30) { const nm = nameOf(t); ev.splice(k, 2, ...(nm && nm !== before(s) ? [{ ...t, i: s.i, type: 'new name', modifier: 'straight', stay: false }] : [])); k = Math.max(0, k - 1); continue; }
    }
    if (turnish(s) && t.type === 'new name' && L < 45) { const tot = wrap(g.bearOut[E[t.i]] - g.bearIn[E[s.i - 1]]) * D, u = Math.abs(tot) > 150 && nameOf(t) === before(s); ev.splice(k, 2, { ...s, li: t.li, type: u ? 'uturn' : 'turn', modifier: u ? 'uturn' : s.modifier, stay: !u && nameOf(t) === before(s) }); if (u) k = Math.max(0, k - 1); continue; }
    if (s.type === 'uturn' && !nameOf(s) && t.type === 'new name' && L < 400) { ev.splice(k, 2, { ...s, li: t.li }); continue; }
    if (s.type === 'merge' && t.type === 'new name' && L < 120) { ev.splice(k, 2, { ...s, li: t.li }); continue; }
    if (s.type === 'fork' && t.type === 'fork' && s.side === t.side && (L < 120 || L < 600 && nameOf(s) && nameOf(s) === nameOf(t))) { ev.splice(k + 1, 1); continue; }
    // into a side street or driveway, round, and out again: one maneuver for the driver
    const w = ev[k + 2];
    if (turnish(s) && t.type === 'uturn' && w && turnish(w) && (!nameOf(s) || gap(s, w) < 150) && gap(s, w) < 600) {
      const tot = wrap(g.bearOut[E[w.i]] - g.bearIn[E[s.i - 1]]) * D, back = nameOf(w) === before(s) || !nameOf(w);
      if (Math.abs(tot) > 150 && back) { ev.splice(k, 3, { ...w, i: s.i, type: 'uturn', modifier: 'uturn', stay: false }); continue; }
      if (Math.abs(tot) > 30 && Math.abs(tot) < 150) { ev.splice(k, 3, { ...w, i: s.i, type: 'turn', modifier: modifier(tot), stay: false }); continue; }
    }
    if (s.type === 'fork' && t.type === 'merge' && L < 60) { ev.splice(k, 2, { ...s, li: t.li }); continue; }
    k++;
  }
  for (const s of ev) {   // doubling back onto a road with another name is a sharp turn, not a U-turn
    const nm = nameOf(s), was = before(s); if (s.type !== 'uturn' || !nm || !was || nm === was || alike(nm, was) || g.edgeReverse[E[s.i - 1]] === E[s.i]) continue;
    const a = ang(E[s.i - 1], E[s.i]), t = wrap(g.bearOut[E[s.li]] - g.bearIn[E[s.i - 1]]) * D; s.type = 'turn'; s.modifier = 'sharp ' + ((Math.abs(a) > 10 && Math.abs(a) < 170 ? a : t) > 0 ? 'right' : 'left');
  }
  while (ev.length > 0 && ev.at(-1).type !== 'uturn') { let L = 0; for (let k = ev.at(-1).i; k < n; k++) L += p.segLen[k]; if (L < 12) ev.pop(); else break; }   // no turn announced for the last few metres
  let head0 = 0; if (ev.length && ev[0].type !== 'uturn' && (() => { let L = 0; for (let k = 0; k < ev[0].i; k++) L += p.segLen[k]; return L < (ev[0].type === 'new name' ? 30 : 8); })()) { head0 = ev[0].i; ev.shift(); }   // starting at a corner: just head along the first street
  // same road as the step before: "to stay on", or nothing to say at all
  for (let k = 0, road = key(E[head0]) || 0; k < ev.length; k++) { const s = ev[k], nm = nameOf(s); if (nm && nm === road && s.type === 'new name') { ev.splice(k--, 1); continue; } if (nm && nm === road && s.type === 'turn') s.stay = true; if (s.li == null || s.type === 'off ramp' && !nm) { let L = 0; for (let q = s.i; q < n && L < 1500 && s.type === 'off ramp'; L += p.segLen[q++]) if (key(E[q])) { s.li = q; break; } } road = s.type === 'on ramp' || s.type === 'off ramp' || s.type === 'fork' ? 0 : nm || road; }
  // ---- text ----
  const steps = [], N = ev.length, lab = s => s.li == null ? '' : label(s.li);
  const mk = (k, from, to, o) => { let d = 0, s = 0; for (let q = from; q < to; q++) { d += p.segLen[q]; s += p.segSec[q] + p.delay[q]; } const ix = p.pos[from]; steps.push({ type: o.type, modifier: o.modifier, name: o.name || '', ref: o.ref || '', distance_m: d, duration_s: s, instruction: o.text, index: ix, maneuver_lonlat: G[ix], ...(o.exit ? { exit: o.exit } : {}) }); };
  const refOf = i => i == null ? '' : R.names[g.edgeRefIdx[E[i]]];
  let first = head0; while (first < n - 1 && first < (N ? ev[0].i - 1 : n - 1) && !key(E[first])) first++;
  const l0 = key(E[first]) ? label(first) : '', b0 = startBearing(G, p.pos[head0], p.pos[Math.min(n, N ? ev[0].i : n)]), nx = N && lab(ev[0]);
  mk(0, 0, N ? ev[0].i : n, { type: p.leg ? 'continue' : 'depart', modifier: compass(b0), name: l0, ref: refOf(first), text: `${p.leg ? 'Continue' : 'Head'} ${compass(b0)}${l0 ? ' on ' + l0 : ''}${nx && nx !== l0 ? ' toward ' + nx : ''}` });
  ev.forEach((s, k) => {
    const nm = lab(s), on = nm ? ' onto ' + nm : '', to = k + 1 < N ? ev[k + 1].i : n; let text;
    if (s.type === 'roundabout') text = !s.exit ? 'Enter the roundabout' : `At the ${ev[k - 1]?.type === 'roundabout' && steps.at(-1).distance_m < 1000 ? 'next ' : ''}roundabout, take the ${ord(s.exit)} exit${s.stay ? ` and stay on ${nm}` : on}`;
    else if (s.type === 'off ramp') text = `Take the exit${s.side === 'left' ? ' on the left' : ''}${nm ? ' toward ' + nm : ''}`;
    else if (s.type === 'on ramp') text = `Take the ramp${s.side === 'left' && s.modifier === 'slight left' ? ' on the left' : ''}${on}`;
    else if (s.type === 'fork') text = `Keep ${s.side}${s.li != null && !isLink(E[s.i]) ? ` to continue on ${nm}` : ` at the fork${nm ? ' toward ' + nm : ''}`}`;
    else if (s.type === 'merge') text = `Merge${on}`;
    else if (s.type === 'new name') text = `Continue${on}`;
    else if (s.type === 'uturn') text = `Make a U-turn${nm ? (nameOf(s) === before(s) ? ' to stay on ' : ' onto ') + nm : ''}`;
    else text = TURN[s.modifier] + (s.stay && nm ? ` to stay on ${nm}` : on);
    if (s.type === 'fork' && text === steps.at(-1).instruction) text = text.replace(/ at the fork/, ' again at the next fork');   // two real decisions with the same answer
    mk(k + 1, s.i, to, { ...s, name: nm, ref: refOf(s.li), text });
  });
  arrive(p, steps, n); return steps;
}
function startBearing(G, a, b) { let j = a + 1; while (j < b && haversine(G[a], G[j]) < 25) j++; return j < G.length ? brg(G[a], G[j]) : 0; }
function arrive(p, steps, n) {
  const G = p.geometry, z = p.pos[n], e = G[z], t = p.target; let j = z - 1; while (j > p.pos[0] && haversine(G[j], e) < 8) j--; let mod = '';
  if (j >= 0 && haversine(e, t) > 6) { const a = wrap(brg(e, t) - brg(G[j], e)) * D; if (Math.abs(a) > 25 && Math.abs(a) < 155) mod = a > 0 ? 'right' : 'left'; }
  const last = p.leg === p.legCount - 1, what = last ? 'your destination' : `stop ${p.leg + 1}`;
  steps.push({ type: 'arrive', modifier: mod, name: steps.at(-1).name, ref: '', distance_m: 0, duration_s: 0, instruction: `Arrive at ${what}${mod ? `, on the ${mod}` : ''}`, index: z, maneuver_lonlat: e });
}

// Walking/cycling: group edges into runs of one street and speak only where the street changes; crossings and kerb wiggles stay silent.
export function footSteps(R, p, mode) {
  const f = R.ft.g.base, G = p.geometry, E = p.edges, n = E.length, cls = i => f.cls[E[i] >> 1], nm = i => f.name[E[i] >> 1]; let runs = [];
  for (let i = 0; i < n; i++) { const last = runs.at(-1), k = cls(i) === C.crosswalk && last ? last.k : nm(i); if (last && last.k === k) { last.b = i + 1; last.L += p.segLen[i]; } else runs.push({ a: i, b: i + 1, k, L: p.segLen[i] }); }
  const join = () => { const o = []; for (const r of runs) { const l = o.at(-1); if (l && l.k === r.k) { l.b = r.b; l.L += r.L; } else o.push(r); } runs = o; };
  for (;;) { let w = -1; runs.forEach((r, i) => { const lim = r.k ? 35 : 70; if (r.L < lim && (w < 0 || r.L < runs[w].L)) w = i; }); if (w < 0 || runs.length < 2) break; const r = runs[w], l = runs[w - 1], q = runs[w + 1]; if (l && (!q || l.L >= q.L || l.k === q.k)) { l.b = r.b; l.L += r.L; } else { q.a = r.a; q.L += r.L; } runs.splice(w, 1); join(); }
  const verb = mode === 'bike' ? 'Ride' : 'Walk', steps = [];
  const back = j => { let k = j; while (k > p.pos[0] && haversine(G[k], G[j]) < 25) k--; return k; }, fwd = j => { let k = j; while (k < p.pos[n] && haversine(G[k], G[j]) < 25) k++; return k; };
  runs.forEach((r, k) => {
    const ix = p.pos[r.a], name = R.names[r.k]; let d = 0, s = 0; for (let i = r.a; i < r.b; i++) { d += p.segLen[i]; s += p.segSec[i]; }
    const stairs = (() => { let x = 0; for (let i = r.a; i < r.b; i++) if (cls(i) === C.steps) x += p.segLen[i]; return x > 0.5 * d; })(), what = name || (stairs ? 'the stairs' : (() => { for (let i = r.a; i < r.b; i++) if (cls(i) >= C.footway) return 'the path'; return 'the service road'; })());
    let type, modi, text;
    if (!k) { const c = compass(startBearing(G, ix, p.pos[r.b])); type = p.leg ? 'continue' : 'depart'; modi = c; text = `${p.leg ? 'Continue' : verb} ${c}${name ? ' on ' : ' along '}${what}`; }
    else { const a = wrap(brg(G[ix], G[fwd(ix)]) - brg(G[back(ix)], G[ix])) * D; modi = modifier(a); type = modi === 'straight' ? 'new name' : 'turn'; text = modi === 'straight' ? `Continue onto ${what}` : modi === 'uturn' ? `Turn around onto ${what}` : `${TURN[modi]} onto ${what}`; }
    steps.push({ type, modifier: modi, name, ref: '', distance_m: d, duration_s: s, instruction: text, index: ix, maneuver_lonlat: G[ix] });
  });
  arrive(p, steps, n); return steps;
}
export function summarize(routes) {
  const tops = routes.map(r => { const m = new Map(); for (const s of r.steps) { const k = s.name.replace(/ [NSEW](?=$|\/| Express)/, ''); if (k) m.set(k, (m.get(k) || 0) + s.distance_m); } return [...m].sort((a, b) => b[1] - a[1]).map(x => x[0]); });
  const used = new Set(); routes.forEach((r, i) => { const t = tops[i]; let s = t[0] || 'local roads'; if (used.has(s)) { const o = t.slice(1).find(x => !used.has(`${s} and ${x}`)); if (o) s += ' and ' + o; } used.add(s); r.summary = 'via ' + s; });
}
