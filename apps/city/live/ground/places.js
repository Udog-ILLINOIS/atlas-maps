// What the street map leaves out of the ground: sports fields with their sport and surface, running tracks, golf greens and bunkers, playgrounds, parking lots,
// docks, fences and every mapped tree. Read from OpenStreetMap through Overture's base archive (z13 tiles), cut down here to what is drawn. No three.js, no DOM.
import { decodeTileG } from '../../../../core/mvt.js';
import { baseTile } from '../details/base.js';
import { heavy, slices } from '../budget.js';
import { hooks } from '../hooks.js';
import { drawField } from './fields.js';
import { M } from '../../world/geo.js';
import { clipPoly, ringArea, ringBox, inPoly } from '../../world/worlddata.js';

const E = 4096, num = v => { const n = parseFloat(v); return isFinite(n) ? n : undefined; };
const group = geom => { const o = []; for (const g of geom) { if (g.length < 6) continue; const r = Array.from(g), a = ringArea(r); if (!a) continue; if (a > 0 || !o.length) o.push([a > 0 ? r : r.reverse()]); else o[o.length - 1].push(r); } return o; };
const GOLF = { fairway: 'fairway', green: 'green', tee: 'tee', bunker: 'bunker', rough: 'rough', water_hazard: 'basin', lateral_water_hazard: 'basin' }, BARRIER = { fence: 1, hedge: 1, wall: 1 };
const COURTS = /tennis|basketball|netball|volleyball|handball|futsal|badminton|padel|pickleball|hockey_rink|multi|streetball|paddle|squash|pelota/;
/** The usual surface of a sport where the map does not say it */
export function surfaceOf(sport, tag, A) {
  if (/skate|bmx/.test(sport)) return 'concrete'; const s = String(tag || '').split(';')[0]; if (s === 'artificial_turf') return 'turf'; if (/^(grass|sand|clay|ice|asphalt|concrete)$/.test(s)) return s; if (/tartan|rubber/.test(s)) return 'rubber'; if (/dirt|earth|ground|compacted|gravel/.test(s)) return 'dirt'; if (/paved|acrylic|plastic|paving|metal|hard|carpet/.test(s)) return 'court';
  if (/beach/.test(sport)) return 'sand'; if (/^(boules|petanque|horseshoes|equestrian|horse)/.test(sport)) return 'dirt'; if (/soccer|football|rugby|cricket|baseball|softball|bowls|croquet|hockey|lacrosse|archery|athletics|hurling|gaelic/.test(sport)) return 'grass'; return COURTS.test(sport) || !sport && A < 1100 ? 'court' : 'grass';
}
/** landuse kind for the occupancy raster, and the ground material [material, layer, , p1] */
const LOOKS = { grass: ['field', [M.FAIR, 3, 5, 0]], turf: ['field', [M.FAIR, 3, 5, 255]], sand: ['pitch', [M.SAND, 3, 5, 0]], clay: ['pitch', [M.COURT, 3, 5, 190]], dirt: ['pitch', [M.DIRT, 3, 5, 0]], ice: ['pitch', [M.CONC, 3, 5, 0]], rubber: ['pitch', [M.TRACK, 3, 5, 0]], asphalt: ['pitch', [M.ASPHALT, 3, 5, 0]], concrete: ['pitch', [M.PAVE, 3, 5, 0]] };
const court = (sport, id) => /basketball|multi|netball/.test(sport) ? LOOKS.asphalt : ['pitch', [M.COURT, 3, 5, id % 3 ? 130 : 40]];
const code = s => { let h = 0; for (let i = 0; i < s.length; i++) h = h * 31 + s.charCodeAt(i) | 0; return h >>> 0; };

/** Decoded z13 tile -> what its z14 quarter (qx, qy: 0 or 1) shows, in units of that quarter's tile (0..4096). m: metres per unit there. */
export function placesOf(L, qx, qy, m = .45) {
  const areas = [], fields = [], trees = [], lines = [], yards = [], k = E * 2 / (L.land_use?.extent || L.land?.extent || E), ox = qx * E, oy = qy * E, loc = r => { const o = new Array(r.length); for (let i = 0; i < r.length; i += 2) { o[i] = r[i] * k - ox; o[i + 1] = r[i + 1] * k - oy; } return o; };
  const off = g => { const r = g[0]; let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < r.length; i += 2) { a = Math.min(a, r[i]); c = Math.max(c, r[i]); b = Math.min(b, r[i + 1]); d = Math.max(d, r[i + 1]); } return c * k - ox < 0 || a * k - ox > E || d * k - oy < 0 || b * k - oy > E; };
  const tagsOf = p => { try { return typeof p.source_tags === 'string' ? JSON.parse(p.source_tags) : p.source_tags || {}; } catch { return {}; } };
  const area = (rings, kind, mat) => { const c = clipPoly(rings, [0, 0, E, E]); if (c) areas.push({ rings: c, kind, mat }); };
  const edge = 2 * E + 110; // the archive's tiles reach a little over their border; what goes on beyond that is cut off
  /** the quarter that holds the middle draws the markings */
  const field = (rings, o) => { const b = ringBox(rings[0]), x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2; if (x >= 0 && x < E && y >= 0 && y < E) fields.push({ ...o, rings, cut: b[0] + ox < -110 || b[1] + oy < -110 || b[2] + ox > edge || b[3] + oy > edge }); };
  const tracks = [], pitches = [], each = (F, f) => { for (const g of group(F.geom)) f(g.map(loc)); };
  for (const F of L.land_use?.features || []) {
    const c = F.props.class, id = code(String(F.props.id || '')); if (F.type === 1 || c === 'residential' || off(F.geom)) continue;
    if (c === 'track') { const t = tagsOf(F.props); if (/horse|motor|cycling|bmx|dog|equest/.test(t.sport || '')) { if (F.type === 3 && F.geom.length > 1) each(F, r => area(r, 'pitch', [M.DIRT, 2, 5, 0])); } else tracks.push([F, t, id]); continue; }
    if (F.type !== 3) continue; if (c === 'pitch') { pitches.push([F, id]); continue; }
    if (GOLF[c]) each(F, r => { area(r, GOLF[c]); if (c === 'green') field(r, { kind: 'green', id }); });
    else if (c === 'playground') each(F, r => { area(r, 'playground', [M.COURT, 2, 5, 190]); field(r, { kind: 'playground', id }); });
    else if (/^(school|kindergarten)$/.test(c)) each(F, r => { const A = ringArea(r[0]) * m * m, q = Math.abs(A) > 1500 && grow(r[0], -2.4 / m); if (q) { yards.push(r); lines.push({ kind: 'yard', pts: [...q, q[0], q[1]], h: 1.8, inner: Math.sign(ringArea(q)), id }); } }); // school grounds are fenced; the outline is often drawn down the middle of the pavement
    else if (c === 'dog_park') { const beach = tagsOf(F.props).natural === 'beach'; each(F, r => { if (!beach) area(r, 'dog_park'); lines.push({ kind: 'fence', pts: [...r[0], r[0][0], r[0][1]], h: 1.3 }); }); }
    else if (c === 'grave_yard' || c === 'cemetery') each(F, r => { area(r, 'cemetery'); field(r, { kind: 'graves', id }); });
    else if (c === 'flowerbed') each(F, r => area(r, 'flowerbed'));
  }
  for (const [F, t, id] of tracks) { // a closed line is the middle of the lanes; a ring with a hole shows their two edges
    const o = { kind: 'track', lanes: num(t.lanes), id }; if (F.type === 3 && F.geom.length > 1) { each(F, r0 => { const r = r0.map(arcs); area(r, 'track', [M.TRACK, 2, 5, 0]); field(r, o); }); continue; }
    for (const g of F.geom) { const q0 = loc(g), shut = Math.hypot(q0[0] - q0[q0.length - 2], q0[1] - q0[q0.length - 1]) < .01, r = q0.length < 10 ? q0 : arcs(shut ? q0.slice(0, -2) : q0), n = r.length; if (n < 10) continue; const A = Math.abs(ringArea(r)) * m * m; if (F.type === 2 && Math.hypot(q0[0] - q0[q0.length - 2], q0[1] - q0[q0.length - 1]) * m > 3 || A < 900) continue; const w = Math.min(6.1, Math.sqrt(A) * .06, (o.lanes || 6) * .61) / m, a = grow(r, w), b = grow(r, -w); if (!a || !b) continue; const R = [ringArea(a) > 0 ? a : a.reverse(), ringArea(b) > 0 ? b.reverse() : b]; area(R, 'track', [M.TRACK, 2, 5, 0]); field(R, o); }
  }
  for (const [F, id] of pitches) { const t = tagsOf(F.props), s = String(t.sport || ''); if (num(t.min_height) > 2 || num(t.level) > 0 || t.indoor === 'yes' || t.location === 'rooftop') continue; // on a roof
    each(F, r => { const A = Math.abs(ringArea(r[0])) * m * m, su = surfaceOf(s, t.surface, A), [kind, mat] = su === 'court' ? court(s, id) : LOOKS[su]; area(r, kind, mat); if (su === 'turf' && yards.some(y => inPoly(y, (r[0][0] + r[0][4]) / 2, (r[0][1] + r[0][5]) / 2))) { const q = grow(r[0], .7 / m); if (q) lines.push({ kind: 'mesh', pts: [...q, q[0], q[1]], h: 2.4, inner: Math.sign(ringArea(q)), id }); } field(r, { kind: 'pitch', sport: s, surface: su, hoops: num(t.hoops), id }); }); }
  const rank = f => /american_foot|canadian/.test(f.sport) ? 0 : /soccer|^football/.test(f.sport) ? 1 : /rugby/.test(f.sport) ? 2 : 3, P = fields.filter(f => f.kind === 'pitch'), mid = f => { const b = ringBox(f.rings[0]); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; }; // two sports on one turf: the second in another colour
  for (let i = 0; i < P.length; i++) for (let j = 0; j < i; j++) if (P[i].sport !== P[j].sport) { const a = mid(P[i]), b = mid(P[j]); if (Math.hypot(a[0] - b[0], a[1] - b[1]) * m < 12) (rank(P[i]) < rank(P[j]) ? P[j] : P[i]).second = true; }
  for (const F of L.infrastructure?.features || []) {
    const c = F.props.class; if (F.type === 1 || c !== 'parking' && c !== 'pier' && !BARRIER[c] || off(F.geom)) continue; const t = tagsOf(F.props);
    if (c === 'parking') { if (F.type === 3 && !/multi|under|roof|carport|sheds/.test(t.parking || '') && !(num(t.level) > 0)) each(F, r => area(r, 'parking', [M.ASPHALT, 1, 5, 0])); }
    else if (c === 'pier') { if (F.type === 3) each(F, r => area(r, 'pier')); else { const w = Math.min(12, num(t.width) || 2.2) / 2 / m; for (const g of F.geom) { const r = loc(g); for (let i = 0; i + 3 < r.length; i += 2) { const dx = r[i + 2] - r[i], dy = r[i + 3] - r[i + 1], l = Math.hypot(dx, dy); if (l < .5) continue; const nx = -dy / l * w, ny = dx / l * w, q = [r[i] - nx, r[i + 1] - ny, r[i + 2] - nx, r[i + 3] - ny, r[i + 2] + nx, r[i + 3] + ny, r[i] + nx, r[i + 1] + ny]; area([ringArea(q) > 0 ? q : grow(q, 0) || q], 'pier'); } } } }
    else { const h = Math.min(12, num(t.height) || (c === 'wall' ? 1.6 : c === 'hedge' ? 1.4 : 1.5)); for (const g of F.geom) { const r = loc(g); if (F.type === 3) r.push(r[0], r[1]); lines.push({ kind: c, pts: r, h }); } }
  }
  const put = (x, y, h, r, kind) => { if (x >= 0 && y >= 0 && x < E && y < E) trees.push([x, y, h, r, kind]); };
  for (const F of L.land?.features || []) {
    const c = F.props.class; if (c !== 'tree' && c !== 'tree_row' || F.type === 3 || off(F.geom)) continue; const t = tagsOf(F.props), h = num(t.height) || 0, r = num(t.diameter_crown) / 2 || 0, kind = /palm/i.test([t.leaf_type, t.species, t.genus, t.taxon].join()) ? 2 : /needle/.test(t.leaf_type || '') ? 1 : 0;
    if (F.type === 1) { for (const g of F.geom) put(g[0] * k - ox, g[1] * k - oy, h, r, kind); continue; }
    for (const g of F.geom) { const q = loc(g), st = 8 / m; let s = 0; for (let i = 0; i + 3 < q.length; i += 2) { const l = Math.hypot(q[i + 2] - q[i], q[i + 3] - q[i + 1]); if (!l) continue; for (; s <= l; s += st) put(q[i] + (q[i + 2] - q[i]) * s / l, q[i + 1] + (q[i + 3] - q[i + 1]) * s / l, h, r, kind); s -= l; } }
  }
  return { areas, fields, trees, lines };
}
/** The bends of a running track, mapped with a few corners, as the arcs they are: a corner that turns gently belongs to a bend, a sharp one (a chute, a gate) stays. */
export function arcs(r) {
  const n = r.length / 2; if (n < 8) return r; const X = i => r[2 * ((i + n) % n)], Y = i => r[2 * ((i + n) % n) + 1], len = [], turn = []; for (let i = 0; i < n; i++) len.push(Math.hypot(X(i + 1) - X(i), Y(i + 1) - Y(i)) || 1e-6);
  for (let i = 0; i < n; i++) { const h = (i + n - 1) % n, a = (X(i) - X(h)) * (Y(i + 1) - Y(i)) - (Y(i) - Y(h)) * (X(i + 1) - X(i)), b = (X(i) - X(h)) * (X(i + 1) - X(i)) + (Y(i) - Y(h)) * (Y(i + 1) - Y(i)); turn.push(Math.atan2(a, b)); }
  const mid = [...len].sort((a, b) => a - b)[n >> 1], o = []; for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, l = len[i]; o.push(X(i), Y(i)); if (l > mid * 2.6) continue; // a straight
    const end = (k, other) => Math.abs(turn[k]) > .75 ? null : turn[k] * (len[other] > mid * 2.6 ? 2 : 1), a = end(i, (i + n - 1) % n), b = end(j, j), t = a === null ? b : b === null ? a : a * b < 0 ? 0 : (a + b) / 2; if (!t || Math.abs(t) < .06 || Math.abs(t) > 1.2) continue;
    const m = Math.ceil(Math.abs(t) / .09), R = l / 2 / Math.sin(t / 2), ux = (X(j) - X(i)) / l, uy = (Y(j) - Y(i)) / l, cx = X(i) + ux * l / 2 - uy * R * Math.cos(t / 2), cy = Y(i) + uy * l / 2 + ux * R * Math.cos(t / 2), x = X(i) - cx, y = Y(i) - cy; // the circle through both ends that turns by t between them
    for (let q = 1; q < m; q++) { const w = t * q / m, c = Math.cos(w), z = Math.sin(w); o.push(cx + x * c - y * z, cy + x * z + y * c); }
  } return o;
}
/** A closed ring moved outwards by d (inwards when negative), corner by corner; null when it folds */
export function grow(r, d) {
  const q = Array.from(r); let n = q.length; while (n > 6 && Math.hypot(q[0] - q[n - 2], q[1] - q[n - 1]) < 1e-3) q.length = n -= 2; const A = ringArea(q), g = A > 0 ? 1 : -1, o = [];
  for (let i = 0; i < n; i += 2) { const h = (i + n - 2) % n, j = (i + 2) % n, ax = q[i] - q[h], ay = q[i + 1] - q[h + 1], bx = q[j] - q[i], by = q[j + 1] - q[i + 1], la = Math.hypot(ax, ay) || 1, lb = Math.hypot(bx, by) || 1, nx = ay / la + by / lb, ny = -ax / la - bx / lb, l2 = nx * nx + ny * ny; if (l2 < .3) { o.push(q[i] + g * d * ay / la, q[i + 1] - g * d * ax / la); continue; } o.push(q[i] + g * d * 2 * nx / l2, q[i + 1] + g * d * 2 * ny / l2); }
  return ringArea(o) * g > 0 ? o : null;
}

// ---- loading: together with the building layer, never before it
const memo = new Map(), ROUND = Math.PI * 2 * 6378137, wait = (p, ms) => Promise.race([p, new Promise(r => { setTimeout(r, ms, false).unref?.(); })]);
let last = null; // the four quarters are asked for close together; then the big tile goes
const whole = (x, y) => { const k = x + '/' + y; if (last?.k === k) return last.p; const p = baseTile(x, y).then(u => u ? slices('street', decodeTileG(u)) : null), me = last = { k, p }, drop = () => { if (last === me) last = null; }; p.catch(drop); setTimeout(drop, 20000).unref?.(); return p; };
function quarter(x, y) {
  const k = x + '/' + y; let e = memo.get(k); if (e) return e; e = { d: null, given: false }; memo.set(k, e); if (memo.size > 40) memo.delete(memo.keys().next().value);
  e.p = whole(x >> 1, y >> 1).then(L => heavy('street', () => { const n = 2 ** 14, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + .5) / n))); e.d = L ? placesOf(L, x & 1, y & 1, ROUND / n / E * Math.cos(lat)) : null; return !!e.d; })).catch(() => { if (memo.get(k) === e) memo.delete(k); return false; }); return e;
}
/** What is known of z14 tile (x, y) now, or null */
export const places = (x, y) => { const e = memo.get(x + '/' + y); if (e) e.given = !e.d; return e?.d || null; };
let plugged = false;
/** Rides on the building layer: the same start, the same patience, the same second reading of a tile when the data comes late. */
export function plug() {
  if (plugged) return; plugged = true; const b = hooks.buildings, l = hooks.late; hooks.places = places; hooks.fields = drawField;
  hooks.buildings = async (x, y, ms = 12000) => (await Promise.all([b ? b(x, y, ms) : null, wait(quarter(x, y).p, ms)]))[0];
  hooks.late = (x, y) => { const e = memo.get(x + '/' + y); return Promise.all([l ? l(x, y) : false, e && e.given ? e.p : false]).then(a => a[0] || a[1]); };
}
