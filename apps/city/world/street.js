// What lies on and stands beside an American street, by rule from the map: gutters, bay marks, drains, manholes, stop bars, street names,
// traffic signs, pay stations, wires, billboards. All of it is placed by mesher.js cell by cell. Pure JS: no three.js, runs in a Worker.
import { M, P, S } from './geo.js';
import { D, KERB, clamp, hash1, offsetLine, segDist, walkWidth } from './worlddata.js';

const RANK = { trunk: 5, primary: 4, secondary: 3, tertiary: 2, unclassified: 1, residential: 0 }, rank = r => RANK[r.kind] ?? -1;
const GREEN = 0x0c6a3c, WHITE = 0xf4f4ef, BLACK = 0x15181a, RED = 0xb3202a;
const SHORT = [[/\bStreet\b/i, 'St'], [/\bAvenue\b/i, 'Ave'], [/\bDrive\b/i, 'Dr'], [/\bBoulevard\b/i, 'Blvd'], [/\bRoad\b/i, 'Rd'], [/\bCourt\b/i, 'Ct'], [/\bPlace\b/i, 'Pl'], [/\bTerrace\b/i, 'Ter'], [/\bLane\b/i, 'Ln'], [/\bParkway\b/i, 'Pkwy'], [/\bHighway\b/i, 'Hwy'], [/\bNorthwest\b/i, 'NW'], [/\bNortheast\b/i, 'NE'], [/\bSouthwest\b/i, 'SW'], [/\bSoutheast\b/i, 'SE'], [/^North\b/i, 'N'], [/^South\b/i, 'S'], [/^West\b/i, 'W'], [/^East\b/i, 'E']];
/** As it is lettered on a street sign: "Northwest 2nd Avenue" -> "NW 2nd Ave" */
export const shortName = s => SHORT.reduce((t, [a, b]) => t.replace(a, b), s || '').trim();

/** Who has to stop where no signal stands: the lesser street, or everybody where small streets of two names cross. arms: [[road, k, dir]] */
export function stopArms(arms) {
  const L = arms.filter(a => rank(a[0]) >= 0 && !a[0].link); if (L.length < 3) return []; const top = Math.max(...L.map(a => rank(a[0]))), names = new Set(L.map(a => a[0].name || a[0].id)), lesser = L.filter(a => rank(a[0]) < top);
  const go = lesser.length ? lesser : top < 2 && names.size > 1 && L.length > 3 ? L : names.size > 1 ? L.filter(a => L.filter(o => o[0].name === a[0].name).length === 1) : []; return go.filter(([r, , dir]) => !(r.oneway && r.oneway * dir > 0));
}

/** On the carriageway of one street. k: helpers of the mesher */
export function dressRoad(r, k) {
  const { own, quad, strip, outside, near, minor, props, signs, texts, street, hfAt, cell, sigNear } = k; if (r.lev || r.link || minor(r) || rank(r) < 0 || r.w < 3.8) return;
  const p = r.pts, w = r.w / 2, dd = k.dist, [pl, pr] = r.parking || [0, 0]; let s = 0; const seed = hash1(r.id) * 40 | 0;
  const G = [-1, 1].map(q => walkWidth(r, dd, q) ? offsetLine(p, q * (w - .2)) : null), B = [pl > 1.4 ? offsetLine(p, -w + pl) : null, pr > 1.4 ? offsetLine(p, w - pr) : null];
  const edge = r.oneway && r.w > 3.9 && !k.striped(r) ? [[-w + .65, r.oneway > 0 ? M.YELLOW : M.WHITE, pl], [w - .65, r.oneway > 0 ? M.WHITE : M.YELLOW, pr]].filter(e => !(e[2] > 1.4)).map(([o, m]) => [offsetLine(p, o), m]) : [];
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i], az = p[i + 1], dx = p[i + 2] - ax, dz = p[i + 3] - az, l = Math.hypot(dx, dz); if (l < .2) { s += l; continue; } const ux = dx / l, uz = dz / l, mx = ax + dx / 2, mz = az + dz / 2; if (r.y[i / 2] > .3 || r.y[i / 2 + 1] > .3) { s += l; continue; }
    const yo = cell.hf ? Math.max(0, hfAt(mx, mz)) : 0, cross = near(mx, mz).filter(o => o !== r && !k.cont(r, o) && !o.lev), here = own(mx, mz);
    const line = (L, pad, hw, mat, list = cross) => { for (const [a, b] of outside(L[i], L[i + 1], L[i + 2], L[i + 3], 0, list, r, pad)) { const X = t => L[i] + (L[i + 2] - L[i]) * t, Z = t => L[i + 1] + (L[i + 3] - L[i + 1]) * t; quad(strip(X(a), Z(a), X(b), Z(b), hw), [yo, yo, yo, yo], mat, 8, 0, 0, [s + a * l, -hw, s + a * l, hw, s + b * l, hw, s + b * l, -hw]); } };
    if (here) { for (const g of G) if (g) line(g, .15, .2, M.KERB); for (const b of B) if (b) line(b, 6.5, .05, M.WHITE, cross.filter(o => !minor(o))); for (const [e, m] of edge) line(e, 5.6, .055, m, cross.filter(o => !minor(o))); }
    // things that repeat along the street, each at its own step
    for (let c = Math.ceil(s); c < s + l; c++) {
      const t = c - s, x = ax + ux * t, z = az + uz * t, q = c + seed; if (!own(x, z)) continue; const gap = m => !cross.some(o => { for (let e = 0; e + 3 < o.pts.length; e += 2) if (segDist(x, z, o.pts[e], o.pts[e + 1], o.pts[e + 2], o.pts[e + 3]) < o.w / 2 + m) return true; return false; });
      const at = (v, a = 0) => [x - uz * v + ux * a, z + ux * v + uz * a], slab = (v, a, hv, ha, mat, p1) => { const [X, Z] = at(v, a), A = [X - ux * ha + uz * hv, Z - uz * ha - ux * hv, X - ux * ha - uz * hv, Z - uz * ha + ux * hv, X + ux * ha - uz * hv, Z + uz * ha + ux * hv, X + ux * ha + uz * hv, Z + uz * ha - ux * hv]; quad(A, [yo, yo, yo, yo], mat, 8, p1, 0, mat === M.COVER ? [-1, -1, -1, 1, 1, 1, 1, -1] : [c - ha, v - hv, c - ha, v + hv, c + ha, v + hv, c + ha, v - hv]); };
      if (q % 7 === 0) for (const [b, sd, pk] of [[B[0], -1, pl], [B[1], 1, pr]]) if (b && gap(7)) slab(sd * (w - pk / 2), 0, pk / 2 - .1, .05, M.WHITE, 0);
      if (q % 46 === 9 && gap(4)) slab((r.oneway ? 0 : .25 * (w - pr)) + (hash1(r.id + c) - .5) * .8, 0, .36, .36, M.COVER, 0);
      if (q % 83 === 30 && gap(3)) slab((hash1(r.id * 3 + c) - .5) * w, 0, .15, .15, M.COVER, 120);
      if (q % 52 === 20) for (const sd of [-1, 1]) if (G[sd > 0 ? 1 : 0] && gap(5)) slab(sd * (w - .24), 0, .22, .5, M.COVER, 255);
      // signs at the kerb: speed limit on through streets, the rules of the bays, a pay station per row of bays
      const side = (sd, a = 0) => { const ww = walkWidth(r, dd, sd), o = at(sd * (w + (ww ? .45 : .9)), a); return own(...o) && street(...o) ? o : null; }, fore = r.oneway < 0 ? -1 : 1, face = sd => { const g = r.oneway ? fore : sd; return Math.atan2(-ux * g, uz * g); };
      if (rank(r) > 1 && q % 210 === 60 && gap(12)) { const o = side(r.oneway ? fore : 1); if (o) plate(k, o, face(1), rank(r) > 3 ? ['SPEED', 'LIMIT', '35'] : ['SPEED', 'LIMIT', '25']); }
      for (const [pk, sd] of [[pl, -1], [pr, 1]]) if (pk > 1.4) { if (q % 66 === 15 && gap(9)) { const o = side(sd); if (o) plate(k, o, face(sd), ['2 HOUR', 'PARKING', '9 - 6'], GREEN); } if (q % 66 === 44 && gap(7) && rank(r) > 0) { const o = side(sd, 2); if (o) props.push(o[0], KERB, o[1], Math.atan2(-uz * sd, -ux * sd), 1, P.METER, 0); } }
      if (q % 120 === 77 && rank(r) > 1) { const o = side(1, 1); if (o) props.push(o[0] , KERB, o[1], Math.atan2(uz, ux), 1, P.CABINET, 0); }
    }
    s += l;
  }
}
// Everything advertised is invented: [large words, small words, board, ink, stripe]
const ADS = [['MANGO COLA', 'cold since forever', 0xd8432e, 0xfff4dc, 0xf2b632], ['LAGARTO AIR', 'Havana, Nassau, nowhere else', 0x1d5f8a, 0xf7f7f2, 0xf0894a], ['DOLORES LAW', 'Somebody hit you? Call Dolores', 0x14202e, 0xf3d36b, 0xb3202a], ['TIDEWATER BEER', 'for when it is this hot', 0xf3efe2, 0x1c6b5c, 0xe39a2c], ['CAFE ABUELO', 'small cup, loud morning', 0x5a2a1c, 0xf9e9c8, 0xd9a24a], ['SUNSPOOL 97.3', 'all coast, no talk', 0xe8558a, 0xfff7f0, 0x35b7c4], ['GATOR MATTRESS', 'you will not get up', 0x2f7a3e, 0xfdf6d8, 0xf0c23a], ['PERLA CONDOS', 'from the low nine hundreds', 0xe9e4d8, 0x2c4a66, 0xc9a25a]];
/** Big boards on a steel column along the main roads of the working districts. busy: is there anything in the way here */
export function billboards(r, k, clear) {
  if (r.lev || !(rank(r) >= 3 || r.kind === 'motorway')) return; const p = r.pts; let s = hash1(r.id * 13) * 380;
  for (let i = 0; i + 3 < p.length; i += 2) { const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l = Math.hypot(dx, dz); while (s < l) { const t = s / l, x = p[i] + dx * t, z = p[i + 1] + dz * t, ux = dx / l, uz = dz / l, v = hash1(r.id * 7 + (x | 0) * 3 + (z | 0)); s += 380; if (!k.own(x, z) || k.boards) continue; // one to a cell at most
      for (const o of [1, -1].flatMap(a => [7, 11, 15, 20].map(b => a * (r.w / 2 + b)))) { const X = x - uz * o, Z = z + ux * o; if (!clear(X, Z)) continue; const h = Math.atan2(-ux, uz) + (o > 0 ? -.28 : .28), n = [Math.sin(h), -Math.cos(h)], A = ADS[v * ADS.length | 0], put = (up, w, hh, b, ink, t2, d) => { k.signs.push(X + n[0] * d, up, Z + n[1] * d, h, w, hh, b, ink, 1); k.texts.push(t2); }; k.boards = 1; k.props.push(X, 0, Z, h, 1, P.BILLBOARD, 0); put(10.3, 14.1, 4.25, A[2], A[2], '', .03); put(8.75, 14.1, .5, A[4], A[4], '', .05); put(11.0, 12.6, 2.1, -1, A[3], A[0], .07); put(9.45, 9.5, .75, -1, A[3], A[1], .07); k.lamps.push(X + n[0] * 3, 8, Z + n[1] * 3, .9, .9, .85, 12, 1); break; } } s -= l; }
}
/** Small white plate on its own post: 2 or 3 rows of words, the last one large */
function plate(k, [x, z], h, rows, ink = BLACK) {
  k.props.push(x, KERB, z, h, 1, P.PLATE, 0); const n = [Math.sin(h), -Math.cos(h)]; rows.forEach((t, i) => { const big = i === rows.length - 1 && /^\d+$/.test(t); k.signs.push(x + n[0] * .045, KERB + 2.48 - i * .15 - (big ? .07 : 0), z + n[1] * .045, h, .42, big ? .27 : .13, -1, ink, 0); k.texts.push(t); });
}

/** One junction. J.arms: [road, k, dir]; lit: signals stand here */
export function dressJoint(J, lit, k) {
  const { props, signs, texts, own, street, onRoad, band, minor } = k, A = J.arms.filter(a => !a[0].lev && !minor(a[0]) && rank(a[0]) >= 0 && !a[0].link && !(a[0].y[a[1]] > .3)); if (A.length < 3) return;
  const dirOf = ([r, kk, d]) => { const n = r.pts.length / 2, q = clamp(kk + 2 * d, 0, n - 1), x = r.pts[2 * q] - J.x, z = r.pts[2 * q + 1] - J.z, l = Math.hypot(x, z) || 1; return [x / l, z / l, l]; }, D2 = A.map(dirOf);
  const stop = lit ? [] : stopArms(A), posts = [], nameOf = a => shortName(a[0].name), names = [...new Set(A.map(nameOf).filter(Boolean))];
  const blades = (x, z, y) => { let i = 0; for (const t of names.slice(0, 2)) { const q = A.findIndex(a => nameOf(a) === t), [ux, uz] = D2[q], W = clamp(.3 + t.length * .095, .75, 1.5); signs.push(x, y + i * .25, z, Math.atan2(-uz, -ux), W, .22, GREEN, WHITE, 4); texts.push(t); i++; } };
  A.forEach((a, i) => {
    const [r, , dir] = a, [dx, dz, l] = D2[i]; if (l < 9) return; const nx = -dz, nz = dx; let c = 1.5; A.forEach((o, j) => { if (j === i) return; const s = Math.abs(D2[j][0] * dz - D2[j][1] * dx); if (s > .35) c = Math.max(c, o[0].w / 2 / s); }); c = Math.min(c, 22); const zebra = k.zebraAt(J.x + dx * (c + 2.6), J.z + dz * (c + 2.6)), d0 = c + (zebra ? 5 : 1.3), w = r.w / 2 - .25;
    const post = s => { for (let g = 0, out = r.w / 2 + .55; g < 4; g++, out += .7) { const x = J.x + dx * d0 - nx * out * s, z = J.z + dz * d0 - nz * out * s; if (street(x, z) && !onRoad(x, z)) return [x, z]; } return null; }, h = Math.atan2(dx, -dz);
    if (stop.includes(a)) { band(J, dx, dz, d0, d0 + .5, M.WHITE, -w, r.oneway ? w : -.1); const q = post(1) || post(-1); if (q) { props.push(q[0], KERB, q[1], h, 1, P.STOP, 0); signs.push(q[0] + dx * .05, KERB + 2.15, q[1] + dz * .05, h, .62, .26, -1, WHITE, 0); texts.push('STOP'); posts.push(q); } }
    if (r.oneway && r.oneway * dir > 0 && names.length > 1) { const q = post(-1); if (q && !posts.some(o => Math.hypot(o[0] - q[0], o[1] - q[1]) < 1.5)) { const g = Math.atan2(nx, -nz); props.push(q[0], KERB, q[1], g, dir > 0 ? 1 : 1, P.ONEWAY, 0); posts.push([...q, 1]); } }
    if (lit) { const o = A.find(b => nameOf(b) && nameOf(b) !== nameOf(a)); if (o && nameOf(o) && !(r.oneway && r.oneway * dir > 0)) { const q = k.sigs(J, dx, dz); if (q) { const t = nameOf(o), s = q[3] > 0 ? 1 : -1; signs.push(q[0] + nx * 1.9 * s + dx * .12, 5.3, q[1] + nz * 1.9 * s + dz * .12, h, clamp(.5 + t.length * .17, 1.3, 2.6), .42, GREEN, WHITE, 4); texts.push(t); } } }
  });
  if (names.length > 1) { const q = posts.find(o => o.length === 2); if (q) blades(q[0], q[1], KERB + 2.78); else corner: for (let i = 0; i < A.length; i++) for (const s of [1, -1]) { const [dx, dz] = D2[i]; let c = 2; A.forEach((o, j) => { if (j !== i && Math.abs(D2[j][0] * dz - D2[j][1] * dx) > .35) c = Math.max(c, o[0].w / 2); }); for (const e of [.8, 1.6, 2.6]) { const x = J.x + dx * (c + e) + dz * (A[i][0].w / 2 + e) * s, z = J.z + dz * (c + e) - dx * (A[i][0].w / 2 + e) * s; if (street(x, z) && !onRoad(x, z)) { props.push(x, KERB, z, 0, 1, P.NAMEPOST, 0); blades(x, z, KERB + 2.72); break corner; } } } }
}

/** Overhead lines from this pole to the next one of the same street: three on the crossbar, two thicker ones below. d: Geo of near detail */
export function wires(d, ax, az, bx, bz, y = 0) {
  const l = Math.hypot(bx - ax, bz - az); if (l < 8 || l > 60) return; const ux = (bx - ax) / l, uz = (bz - az) / l, N = 6;
  for (const [o, h, r, sag] of [[-1.1, 10.95, .018, .55], [.5, 10.95, .018, .6], [1.1, 10.95, .018, .5], [0, 8.1, .03, .75], [0, 7.2, .045, .9]]) { let P0 = null; for (let i = 0; i <= N; i++) { const t = i / N, x = ax + ux * l * t - uz * o, z = az + uz * l * t + ux * o, q = [x, y + h - sag * 4 * t * (1 - t), z]; if (P0) for (const [ex, ey, ez, nx, ny, nz] of [[0, r, 0, -uz, 0, ux], [-uz * r, 0, ux * r, 0, 1, 0]]) { const v = (p, s) => d.v(p[0] + ex * s, p[1] + ey * s, p[2] + ez * s, nx, ny, nz, 0, 0, S.PLAIN, 0, 0, 0, 26, 27, 29), a = v(P0, -1), b = v(P0, 1), c = v(q, 1), e = v(q, -1); d.t[6].push(a, b, c, a, c, e, a, c, b, a, e, c); } P0 = q; } }
}
