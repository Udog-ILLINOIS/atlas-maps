// Planar arrangement: a footprint cut by inner lines -> faces that share their edges exactly, so that roofs and walls built on them have no gaps.
import { earcut } from '../../world/earcut.js';
const Q = 64;
export const area = p => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return a / 2; };
export const inRings = (R, x, y) => { let c = false; for (const p of R) for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
/** rings: footprint [outer, hole...]; lines: [[x,y,x,y...]] inner cuts (they may stick out). label(x, y) -> int >= 0.
 *  -> { vx, vy, faces: [{ label, tris: [v...], loops: [[v...]], A }], edges: [{ a, b, l, r, src, t0, t1 }] }  l/r = face on the left/right of a -> b (-1 outside), src = footprint edge number or -1. */
/** Runs a generator to its end at once */
export const drain = g => { let r; while (!(r = g.next()).done); return r.value; };
export const arrange = (...a) => drain(arrangeG(...a));
/** The same in small steps */
export function* arrangeG(rings, lines, label) {
  const vx = [], vy = [], key = new Map(), sn = v => Math.round(v * Q) / Q, V = (x, y) => { x = sn(x); y = sn(y); const k = (Math.round(x * Q) + 1048576) * 4194304 + Math.round(y * Q) + 1048576; let i = key.get(k); if (i === undefined) { i = vx.length; vx.push(x); vy.push(y); key.set(k, i); } return i; };
  const S = []; let id = 0; const add = (ax, ay, bx, by, src) => { ax = sn(ax); ay = sn(ay); bx = sn(bx); by = sn(by); if (ax !== bx || ay !== by) S.push({ ax, ay, bx, by, src, t: [], x0: Math.min(ax, bx) - .02, x1: Math.max(ax, bx) + .02, y0: Math.min(ay, by) - .02, y1: Math.max(ay, by) + .02 }); };
  for (const r of rings) for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; add(r[i], r[i + 1], r[j], r[j + 1], id++); }
  for (const l of lines) for (let i = 0; i + 3 < l.length; i += 2) add(l[i], l[i + 1], l[i + 2], l[i + 3], -1);
  S.sort((a, b) => a.x0 - b.x0); yield;
  for (let i = 0; i < S.length; i++) { if (!(i & 255)) yield; for (let j = i + 1; j < S.length && S[j].x0 <= S[i].x1; j++) {
    const a = S[i], b = S[j]; if (a.y0 > b.y1 || b.y0 > a.y1) continue; const dx = a.bx - a.ax, dy = a.by - a.ay, ex = b.bx - b.ax, ey = b.by - b.ay, la = dx * dx + dy * dy, lb = ex * ex + ey * ey;
    const on = (s, sx, sy, l, x, y) => { const t = ((x - s.ax) * sx + (y - s.ay) * sy) / l; if (t > 0 && t < 1 && Math.abs((x - s.ax) * sy - (y - s.ay) * sx) / Math.sqrt(l) < .017) s.t.push([t, x, y]); };
    on(a, dx, dy, la, b.ax, b.ay); on(a, dx, dy, la, b.bx, b.by); on(b, ex, ey, lb, a.ax, a.ay); on(b, ex, ey, lb, a.bx, a.by);
    const d = dx * ey - dy * ex; if (Math.abs(d) < 1e-9) continue; const t = ((b.ax - a.ax) * ey - (b.ay - a.ay) * ex) / d, q = ((b.ax - a.ax) * dy - (b.ay - a.ay) * dx) / d; if (t > 0 && t < 1 && q > 0 && q < 1) { const x = sn(a.ax + dx * t), y = sn(a.ay + dy * t); a.t.push([t, x, y]); b.t.push([q, x, y]); }
  } }
  const E = new Map(); yield; let step = 0;
  for (const s of S.sort((a, b) => (b.src >= 0) - (a.src >= 0))) { if (!(++step & 255)) yield; const p = [[0, s.ax, s.ay], ...s.t.sort((a, b) => a[0] - b[0]), [1, s.bx, s.by]]; for (let i = 1; i < p.length; i++) { const a = V(p[i - 1][1], p[i - 1][2]), b = V(p[i][1], p[i][2]); if (a === b) continue; const k = a < b ? a * 1048576 + b : b * 1048576 + a; if (E.has(k)) continue; if (s.src < 0 && !inRings(rings, (vx[a] + vx[b]) / 2, (vy[a] + vy[b]) / 2)) continue; E.set(k, { a, b, l: -1, r: -1, src: s.src, t0: p[i - 1][0], t1: p[i][0] }); } }
  yield; // loose ends go
  const at = vx.map(() => []); for (const e of E.values()) { at[e.a].push(e); at[e.b].push(e); } const st = []; at.forEach((l, i) => { if (l.length === 1) st.push(i); }); while (st.length) { const i = st.pop(), e = at[i].pop(); if (!e || e.dead) continue; e.dead = true; const o = e.a === i ? e.b : e.a; at[o] = at[o].filter(q => q !== e); if (at[o].length === 1) st.push(o); }
  // half edges: 2k = a->b, 2k+1 = b->a; next = turn as far clockwise as possible at the head, which keeps the face on the left
  const L = [...E.values()].filter(e => !e.dead), H = L.length * 2, from = h => h & 1 ? L[h >> 1].b : L[h >> 1].a, to = h => h & 1 ? L[h >> 1].a : L[h >> 1].b, out = vx.map(() => []); for (let h = 0; h < H; h++) out[from(h)].push([Math.atan2(vy[to(h)] - vy[from(h)], vx[to(h)] - vx[from(h)]), h]); const nx = new Int32Array(H); for (const o of out) { o.sort((a, b) => a[0] - b[0]); for (let i = 0; i < o.length; i++) nx[o[i][1] ^ 1] = o[(i - 1 + o.length) % o.length][1]; }
  const loop = new Int32Array(H).fill(-1), loops = []; for (let h = 0; h < H; h++) if (loop[h] < 0) { const v = [], hs = []; let q = h; do { loop[q] = loops.length; v.push(from(q)); hs.push(q); q = nx[q]; } while (q !== h && hs.length <= H); const f = []; for (const i of v) f.push(vx[i], vy[i]); loops.push({ v, f, A: area(f) }); }
  yield; const pos = loops.filter(l => l.A > 1e-4).sort((a, b) => a.A - b.A), faces = []; for (const l of pos) l.holes = [];
  for (const l of loops) if (l.A <= 1e-4) { if (l.A > -1e-4) continue; let mx = 0; for (let i = 0; i < l.f.length; i += 2) if (l.f[i] > l.f[mx]) mx = i; /* the vertex furthest right, a hair outside the hole */ for (const p of pos) if (p.A > -l.A * .999 && !p.v.includes(l.v[mx / 2]) && inRings([p.f], l.f[mx] + 1e-4, l.f[mx + 1])) { p.holes.push(l); break; } }
  for (const l of pos) { yield;
    const f = [...l.f], v = [...l.v], hs = []; for (const h of l.holes) { hs.push(v.length); f.push(...h.f); v.push(...h.v); } const t = earcut(f, hs.length ? hs : null), vote = new Map(); let inn = 0, tot = 0;
    for (let i = 0; i < t.length; i += 3) { const [a, b, c] = [t[i] * 2, t[i + 1] * 2, t[i + 2] * 2], A = Math.abs((f[b] - f[a]) * (f[c + 1] - f[a + 1]) - (f[b + 1] - f[a + 1]) * (f[c] - f[a])), x = (f[a] + f[b] + f[c]) / 3, y = (f[a + 1] + f[b + 1] + f[c + 1]) / 3; tot += A; if (inRings(rings, x, y)) inn += A; for (const [u, w] of [[0, 1], [.5, .6]]) for (const [px, py] of u ? [[f[a], f[a + 1]], [f[b], f[b + 1]], [f[c], f[c + 1]]] : [[x, y]]) { const k = label(x + (px - x) * u, y + (py - y) * u); vote.set(k, (vote.get(k) || 0) + A * w); } }
    if (inn < tot * .5) continue; let best = 0, bv = -1; for (const [k, w] of vote) if (w > bv) { bv = w; best = k; } l.face = faces.length; faces.push({ label: best, tris: Array.from(t, i => v[i]), loops: [l.v, ...l.holes.map(h => h.v)], A: tot / 2 });
  }
  const owner = new Map(); for (const l of pos) if (l.face !== undefined) { owner.set(l, l.face); for (const h of l.holes) owner.set(h, l.face); }
  L.forEach((e, i) => { e.l = owner.get(loops[loop[2 * i]]) ?? -1; e.r = owner.get(loops[loop[2 * i + 1]]) ?? -1; delete e.dead; });
  return { vx, vy, faces, edges: L.filter(e => e.l !== e.r) };
}
