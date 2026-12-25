// Polygon triangulation by ear clipping, written for this project.
// Holes are joined to the outer ring by bridges, then ears are cut from a doubly linked list held in typed arrays.
// Large rings use a uniform grid of reflex vertices, so an ear test looks only at vertices near the ear.
let X = new Float64Array(4096), Y = new Float64Array(4096), P = new Int32Array(4096), N = new Int32Array(4096), V = new Int32Array(4096);
let cap = 4096, n = 0;
function grow(need) {
  if (need <= cap) return;
  while (cap < need) cap *= 2;
  const g = (A, T) => { const b = new T(cap); b.set(A); return b; };
  X = g(X, Float64Array); Y = g(Y, Float64Array); P = g(P, Int32Array); N = g(N, Int32Array); V = g(V, Int32Array);
}
const cross = (a, b, c) => (X[b] - X[a]) * (Y[c] - Y[a]) - (Y[b] - Y[a]) * (X[c] - X[a]);
const same = (a, b) => X[a] === X[b] && Y[a] === Y[b];
const drop = i => { N[P[i]] = N[i]; P[N[i]] = P[i]; };
export function ringArea(r) {
  let s = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) s += r[j] * r[i + 1] - r[i] * r[j + 1];
  return s / 2;
}
// one ring into the list; `ccw` = required sign of the area. Returns a node or -1
function addRing(r, base, positive) {
  const m = r.length >> 1; if (m < 3) return -1;
  grow(n + m + 2);
  const fwd = (ringArea(r) > 0) === positive; let first = -1, last = -1;
  for (let k = 0; k < m; k++) {
    const i = fwd ? k : m - 1 - k, x = r[2 * i], y = r[2 * i + 1];
    if (last >= 0 && X[last] === x && Y[last] === y) continue;
    X[n] = x; Y[n] = y; V[n] = base + i; P[n] = last; if (last >= 0) N[last] = n; else first = n; last = n++;
  }
  while (last !== first && same(last, first)) last = P[last];
  if (last === first) return -1;
  N[last] = first; P[first] = last;
  return N[N[first]] === first ? -1 : first;
}
function inTri(a, b, c, p) { return cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0; }
// is b inside the interior angle at a
function locallyInside(a, b) {
  return cross(P[a], a, N[a]) > 0 ? cross(a, b, N[a]) <= 0 && cross(a, P[a], b) <= 0
    : !(cross(a, b, P[a]) < 0 && cross(a, N[a], b) < 0);
}
// Find an outer vertex visible from the hole's leftmost vertex: shoot a ray to the left, then prefer the
// reflex vertex inside the triangle (hole point, hit, edge end) with the smallest angle to the ray.
function findBridge(h, outer) {
  const hx = X[h], hy = Y[h]; let q = -Infinity, m = -1, p = outer;
  do {
    if (same(h, p)) return p;
    const y1 = Y[p], y2 = Y[N[p]];
    if (hy <= Math.max(y1, y2) && hy >= Math.min(y1, y2) && y1 !== y2) {
      const x = X[p] + (hy - y1) * (X[N[p]] - X[p]) / (y2 - y1);
      if (x <= hx && x > q) { q = x; m = X[p] < X[N[p]] ? p : N[p]; if (x === hx) return m; }
    }
    p = N[p];
  } while (p !== outer);
  if (m < 0) return -1;
  const stop = m, mx = X[m], my = Y[m]; let best = Infinity; p = m;
  const s = (ax, ay, bx, by, px, py) => (bx - ax) * (py - ay) - (by - ay) * (px - ax);
  do {
    const px = X[p], py = Y[p];
    if (hx >= px && px >= mx && hx !== px) {
      const ax = hy < my ? hx : q, cx = hy < my ? q : hx;
      if (s(ax, hy, mx, my, px, py) <= 0 && s(mx, my, cx, hy, px, py) <= 0 && s(cx, hy, ax, hy, px, py) <= 0 ||
          s(ax, hy, mx, my, px, py) >= 0 && s(mx, my, cx, hy, px, py) >= 0 && s(cx, hy, ax, hy, px, py) >= 0) {
        const t = Math.abs(hy - py) / (hx - px);
        if (locallyInside(p, h) && (t < best || (t === best && px > X[m]))) { m = p; best = t; }
      }
    }
    p = N[p];
  } while (p !== stop);
  return m;
}
function split(a, b) { // bridge a-b, returns nothing; the loop becomes one ring
  grow(n + 2);
  const a2 = n++, b2 = n++, an = N[a], bp = P[b];
  X[a2] = X[a]; Y[a2] = Y[a]; V[a2] = V[a]; X[b2] = X[b]; Y[b2] = Y[b]; V[b2] = V[b];
  N[a] = b; P[b] = a; N[a2] = an; P[an] = a2; N[b2] = a2; P[a2] = b2; N[bp] = b2; P[b2] = bp;
  return b2;
}
function clean(s) { // remove duplicates and collinear points
  let p = s, end = s, again;
  do {
    again = false;
    if (N[p] !== p && (same(p, N[p]) || cross(P[p], p, N[p]) === 0)) { drop(p); p = end = P[p]; if (p === N[p]) return -1; again = true; }
    else p = N[p];
  } while (again || p !== end);
  return end;
}
let grid = null; const cell = [];
function buildGrid(s) {
  let c = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, p = s;
  do { c++; if (X[p] < x0) x0 = X[p]; if (X[p] > x1) x1 = X[p]; if (Y[p] < y0) y0 = Y[p]; if (Y[p] > y1) y1 = Y[p]; p = N[p]; } while (p !== s);
  if (c < 60) { grid = null; return c; }
  const g = Math.min(64, Math.ceil(Math.sqrt(c / 2))), sx = g / (x1 - x0 + 1e-9), sy = g / (y1 - y0 + 1e-9);
  for (let i = 0; i < g * g; i++) (cell[i] ||= []).length = 0;
  p = s; do { if (cross(P[p], p, N[p]) <= 0) cell[Math.min(g - 1, (Y[p] - y0) * sy | 0) * g + Math.min(g - 1, (X[p] - x0) * sx | 0)].push(p); p = N[p]; } while (p !== s);
  grid = { g, sx, sy, x0, y0 }; return c;
}
function isEar(b) {
  const a = P[b], c = N[b];
  if (cross(a, b, c) <= 0) return false;
  const lx = Math.min(X[a], X[b], X[c]), hx = Math.max(X[a], X[b], X[c]), ly = Math.min(Y[a], Y[b], Y[c]), hy = Math.max(Y[a], Y[b], Y[c]);
  const hit = p => X[p] >= lx && X[p] <= hx && Y[p] >= ly && Y[p] <= hy && p !== a && p !== b && p !== c && !same(p, a) && !(same(p, b)) && !same(p, c) && inTri(a, b, c, p) && cross(P[p], p, N[p]) <= 0;
  if (grid) {
    const { g, sx, sy, x0, y0 } = grid, cl = v => v < 0 ? 0 : v >= g ? g - 1 : v | 0;
    const i1 = cl((hx - x0) * sx), j1 = cl((hy - y0) * sy);
    for (let j = cl((ly - y0) * sy); j <= j1; j++) for (let i = cl((lx - x0) * sx); i <= i1; i++) {
      const q = cell[j * g + i];
      for (let k = 0; k < q.length; k++) { const p = q[k]; if (N[P[p]] === p && N[p] >= 0 && hit(p)) return false; }
    }
    return true;
  }
  for (let p = N[c]; p !== a; p = N[p]) if (hit(p)) return false;
  return true;
}
const segX = (a, b, c, d) => { const s = Math.sign; return s(cross(a, b, c)) !== s(cross(a, b, d)) && s(cross(c, d, a)) !== s(cross(c, d, b)); };
/** rings: [outer, hole, ...] each a flat x,y array. Vertex numbering runs through the rings in order. Appends indices to `out`, offset by `base`. */
export function triangulate(rings, out, base = 0) {
  n = 0; let vb = base;
  let outer = addRing(rings[0], vb, true); vb += rings[0].length >> 1;
  if (outer < 0) return out;
  if (rings.length > 1) {
    const hs = [];
    for (let i = 1; i < rings.length; i++) {
      const s = addRing(rings[i], vb, false); vb += rings[i].length >> 1; if (s < 0) continue;
      let l = s, p = s; do { if (X[p] < X[l] || (X[p] === X[l] && Y[p] < Y[l])) l = p; p = N[p]; } while (p !== s); hs.push(l);
    }
    hs.sort((a, b) => X[a] - X[b]);
    for (const h of hs) { const b = findBridge(h, outer); if (b >= 0) split(b, h); }
  }
  let s = clean(outer); if (s < 0) return out;
  const run = [[s, 0]];
  while (run.length) {
    let [e, pass] = run.pop(); if (e < 0 || N[e] === P[e]) continue;
    buildGrid(e);
    let stop = e, done = false;
    while (P[e] !== N[e]) {
      const a = P[e], c = N[e];
      if (isEar(e)) { out.push(V[a], V[e], V[c]); drop(e); N[e] = -1; e = N[c]; stop = e; if (P[c] === N[c]) { done = true; break; } continue; }
      e = c;
      if (e === stop) break;
    }
    if (done || P[e] === N[e]) continue;
    // stuck: bad input. 1) clean, 2) cut small self intersections, 3) split along any valid diagonal
    if (pass === 0) { run.push([clean(e), 1]); continue; }
    if (pass === 1) {
      let p = e, end = e, guard = 0;
      do {
        const a = P[p], b = N[N[p]];
        if (b !== a && !same(a, b) && segX(a, p, N[p], b) && locallyInside(a, b) && locallyInside(b, a)) {
          out.push(V[a], V[p], V[b]); const q = N[p]; drop(p); drop(q); N[p] = N[q] = -1; p = end = b;
        }
        p = N[p];
      } while (p !== end && guard++ < 1e5);
      run.push([clean(p), 2]); continue;
    }
    let a = e, found = false, guard = 0;
    outerLoop: do {
      for (let b = N[N[a]]; b !== P[a]; b = N[b]) {
        if (guard++ > 2e5) break outerLoop;
        if (V[a] === V[b] || !locallyInside(a, b) || !locallyInside(b, a)) continue;
        let ok = true;
        for (let p = a; ;) { const q = N[p]; if (V[p] !== V[a] && V[q] !== V[a] && V[p] !== V[b] && V[q] !== V[b] && segX(p, q, a, b)) { ok = false; break; } p = q; if (p === a) break; }
        if (ok) { const c = split(a, b); run.push([clean(a), 0], [clean(c), 0]); found = true; break outerLoop; }
      }
      a = N[a];
    } while (a !== e);
    if (!found) continue;
  }
  return out;
}

/** Fallback for rings that cross or touch each other (heavily simplified coasts): cut the area into trapezoids between the
 *  y values of all vertices, inside = odd number of edges to the left. Any input works. Returns flat x,y triples of triangles. */
export function trapezoids(rings) {
  const E = [], ys = new Set();
  for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const x0 = r[j], y0 = r[j + 1], x1 = r[i], y1 = r[i + 1]; ys.add(y1); if (y0 !== y1) E.push(y0 < y1 ? [x0, y0, x1, y1] : [x1, y1, x0, y0]); }
  E.sort((a, b) => a[1] - b[1]); const Y = [...ys].sort((a, b) => a - b), at = (e, y) => e[0] + (e[2] - e[0]) * (y - e[1]) / (e[3] - e[1]), out = []; let act = [], k = 0, open = [];
  const close = (o, y) => { const [l, r, y0] = o, a = at(l, y0), b = at(r, y0), c = at(l, y), d = at(r, y); out.push(a, y0, b, y0, d, y, a, y0, d, y, c, y); };
  for (let i = 0; i + 1 < Y.length; i++) {
    const y = Y[i], m = (y + Y[i + 1]) / 2; act = act.filter(e => e[3] > y); while (k < E.length && E[k][1] <= y) { if (E[k][3] > y) act.push(E[k]); k++; }
    act.sort((a, b) => at(a, m) - at(b, m)); const next = [];
    for (let j = 0; j + 1 < act.length; j += 2) { const o = open.find(q => q[0] === act[j] && q[1] === act[j + 1]); next.push(o || [act[j], act[j + 1], y]); }
    for (const o of open) if (!next.includes(o)) close(o, y); open = next;
  }
  for (const o of open) close(o, Y[Y.length - 1]); return out;
}
