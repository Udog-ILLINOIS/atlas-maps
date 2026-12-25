// Label placement (greedy by priority over a collision grid), persistent identities with 300 ms fades, and per-frame glyph layout.
import { iconFor, GROUP, CAT } from './icons.js';
import { hex, THEMES, lin } from './style.js';
const KT = { road: 0, big: 1, place: 2, hood: 3, water: 4, park: 5, poi: 6, num: 7 }, GR = Object.keys(GROUP);
export const FADE = 300;
const CELL = 48;
class Grid {
  reset(w, h, m) { this.m = m; this.w = Math.ceil((w + 2 * m) / CELL); this.h = Math.ceil((h + 2 * m) / CELL); this.c = Array.from({ length: this.w * this.h }, () => null); this.boxes = []; }
  each(b, f) { const { m, w, h } = this, i0 = Math.max(0, (b[0] + m) / CELL | 0), i1 = Math.min(w - 1, (b[2] + m) / CELL | 0), j0 = Math.max(0, (b[1] + m) / CELL | 0), j1 = Math.min(h - 1, (b[3] + m) / CELL | 0); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (f(j * w + i)) return true; return false; }
  hit(b) { return this.each(b, k => { const l = this.c[k]; if (l) for (const o of l) if (b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) return true; return false; }); }
  add(b) { this.boxes.push(b); this.each(b, k => { (this.c[k] ||= []).push(b); return false; }); }
}
const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
export class Labels {
  constructor(glyphs, sprites) { this.g = glyphs; this.s = sprites; this.live = new Map(); this.grid = new Grid(); this.out = new Float32Array(15 * 4096); this.n = 0; this.icons = new Float32Array(15 * 512); this.ni = 0; this.show = { poi: true, num: true }; this.lastBoxes = []; this.t = 0; this.instant = false; }
  colors(theme) {
    const t = THEMES[theme].text, o = new Float32Array(36 * 4), dk = THEMES[theme].dark; for (const k in KT) { o.set(hex(t[k][0]), KT[k] * 8); o.set(hex(t[k][1]), KT[k] * 8 + 4); }
    GR.forEach((g, i) => { o.set(hex(GROUP[g][dk ? 3 : 2]), (8 + i) * 8); o.set(hex(t.poi[1]), (8 + i) * 8 + 4); }); return o;
  }
  /** attach identity, priority and world position once per tile */
  /** unpack house numbers the first time they can be seen */
  unpackNums(tile) { const n = tile.nums; tile.nums = null; const S = n.s.split('\n'), o = tile.numLab = []; for (let i = 0; i < S.length; i++) { const l = { k: 'num', t: S[i], x: n.xy[2 * i], y: n.xy[2 * i + 1], tile, pri: 2000, h: 0 }; l.wx = tile.ox + l.x * tile.u; l.wy = tile.oy + l.y * tile.u; l.key = `n|${l.t}|${tile.x}/${tile.y}|${l.x},${l.y}`; o.push(l); } }
  prepare(tile) {
    const u = 1 / 2 ** tile.z / tile.E, ox = tile.x / 2 ** tile.z, oy = tile.y / 2 ** tile.z, L = tile.lab; tile.u = u; tile.ox = ox; tile.oy = oy;
    for (let i = 0; i < L.length; i++) {
      const l = L[i]; if (l.p) { const n = l.p.length >> 1, c = l.cum = new Float32Array(n); for (let j = 1; j < n; j++) c[j] = c[j - 1] + Math.hypot(l.p[2 * j] - l.p[2 * j - 2], l.p[2 * j + 1] - l.p[2 * j - 1]); }
      else { l.wx = ox + l.x * u; l.wy = oy + l.y * u; }
      l.tile = tile; l.h = hash(l.t || '');
      if (l.k === 'place' && l.w) this.world(l);
      else if (l.k === 'place') { const k = l.kind || ''; l.st = /city|town|locality|municip|county/.test(k) ? 'place' : /water|bay|ocean|river|lake|sea|channel|creek/.test(k) ? 'water' : /park|garden|golf|beach|reserve|cemetery/.test(k) ? 'park' : 'hood'; l.pri = l.st === 'place' ? l.rank * .1 : /park|golf|airport|marina|beach|cemetery/.test(k) ? 225 + l.rank * .2 : 110 + l.rank * .1; l.key = `p|${l.t}|${l.st}`; }
      else if (l.k === 'poi') { l.icon = iconFor(l.cat, l.icon); l.gr = 8 + GR.indexOf(CAT[l.icon] || 'civic'); l.pri = 215 + l.rank * .6; l.key = `o|${l.id ?? l.t + l.wx.toFixed(6)}`; }
      else if (l.k === 'shield') { l.pri = 205 + l.c * 4; l.key = `s|${tile.z}/${tile.x}/${tile.y}|${i}`; }
      else { l.pri = [236, 246, 262, 300, 340, 560, 700, 900, 900, 950, 520][l.c] ?? 900; l.key = `r|${tile.z}/${tile.x}/${tile.y}|${i}`; }
    }
    tile.prepared = true;
  }
  /** labels of the streamed planet: what they look like, when they show, who wins */
  world(l) {
    const k = l.kind, r = l.rank, big = l.cap || r <= 4, S = { continent: ['hood', 8 + r, 0, 1.35], country: ['place', 10 + r * 7, r <= 2 ? .8 : r <= 4 ? 2.2 : 3, 7.6 + r * .2], ocean: ['water', 20, 0, 6], sea: ['water', 74 + r * .1, 2.4, 14], lake: ['water', 96, 5, 17], state: ['state', 64 + r * 6, 3.7 + Math.min(1.4, r * .15), 8.6], city: ['place', 14 + r * 8 - (l.cap ? 14 : 0), big ? 2.6 : 3.6, 13.6], town: ['place', 90 + r * 5, 7, 14.4], village: ['town', 150 + r * 4, 9.4, 15.6], hamlet: ['hood', 190 + r * 3, 12, 16], suburb: ['hood', 120 + r * 3, 10.4, 15.6], neighbourhood: ['hood', 150 + r * 2, 12.6, 17], island: ['hood', 150 + r * 4, 8, 16], peak: ['park', 180 + r * 8, 9, 17] }[k] || ['hood', 260, 12, 17];
    [l.st, l.pri, l.z0, l.z1] = S; l.key = `p|${l.t}|${k}|${Math.round(l.wx * 40)}`; l.dot = k === 'city' || k === 'town';
    if (k === 'peak') { l.t = '▲ ' + l.t.replace(/^▲ /, ''); l.z0 = l.cap > 3500 ? 7.5 : l.cap > 1800 ? 9 : l.cap > 900 ? 11 : 13; }
  }
  size(l, z) {
    if (l.w && l.k === 'place') { const r = l.rank, k = l.kind; return k === 'continent' ? 15 : k === 'country' ? 11.5 + Math.max(0, 5 - r) * .9 + lin(z, 1, 6) * 5 : k === 'state' ? 11 + lin(z, 4, 8) * 3 : k === 'ocean' ? 14 + lin(z, 1, 4) * 3 : k === 'city' ? 11.5 + Math.max(0, 8 - r) * .45 + lin(z, 3, 9) * 3 + lin(z, 8, 11) * Math.max(1, 7 - r * .5) : k === 'town' ? 11.8 + lin(z, 7, 13) * 4 : k === 'village' ? 11.5 + lin(z, 9, 14) * 3 : k === 'suburb' ? 12 + lin(z, 11, 14) * 2.5 : 11.8 + lin(z, 12, 15) * 1.6; }
    if (l.k === 'road') return l.c < 3 ? 12.5 + lin(z, 14, 17) * 1.5 : 11.2 + lin(z, 14, 17) * 1.8; if (l.k === 'poi') return 12; if (l.k === 'num') return 10.5;
    if (l.st === 'place') return Math.max(14, 21 - Math.min(7, l.rank / 60)) + lin(z, 11, 13) * 3; return l.st === 'hood' ? 12.5 + lin(z, 12, 15) * 2 : 12.5 + lin(z, 12, 15) * 1.5;
  }
  wrap(l, font, max) {
    if (l.lines && l.maxw === max) return l.lines; const w = l.t.split(' '), g = this.g, tot = g.width(font, l.t), n = Math.min(3, Math.max(1, Math.ceil(tot / max))), tgt = tot / n * 1.08, L = []; let cur = '';
    for (const q of w) { const c = cur ? cur + ' ' + q : q; if (cur && L.length < 2 && g.width(font, c) > Math.max(tgt, 100)) { L.push(cur); cur = q; } else cur = c; } L.push(cur); if (l.sub && max > 300) L.push(l.sub);
    l.maxw = max; return l.lines = L.map(s => ({ s, w: g.width(font, s) }));
  }
  poiLimit(z) { return z < 12 ? 40 : z < 13 ? 70 : z < 14 ? 110 : z < 15 ? 110 + (z - 14) * 90 : z < 16 ? 200 + (z - 15) * 150 : z < 17 ? 350 + (z - 16) * 220 : 570 + (z - 17) * 450; }
  /** is a ground point hidden behind a building? marches towards the eye over the worker-made height grids */
  hidden(cam, wx, wy, skip) {
    if (cam.pitch < 25 || cam.zoom < 14.4) return false; const m = cam.ppm, run = cam.D * cam.sp, ex = cam.x - cam.sb * run / cam.ws, ey = cam.y + cam.cb * run / cam.ws, H = cam.D * cam.cp / m, dx = ex - wx, dy = ey - wy, L = Math.hypot(dx, dy) * cam.ws / m; if (L < 1) return false;
    const n = 1 << 14; for (let d = skip; d < L; d += 13) { const h = H * d / L; if (h > 330) return false; const x = (wx + dx * d / L) * n, y = (wy + dy * d / L) * n, tx = Math.floor(x), ty = Math.floor(y), g = this.og.get(tx * n + ty); if (g && g[((y - ty) * 128 | 0) * 128 + ((x - tx) * 128 | 0)] * 2 > h + 1) return true; } return false;
  }
  place(cam, tiles) { const g = this.job(cam, tiles); while (!g.next().done); return this.placeMs; }
  /** placement as a resumable job: the map gives it a few milliseconds per frame, so it can never cost a frame */
  *job(cam0, tiles) {
    const cam = Object.assign(Object.create(Object.getPrototypeOf(cam0)), cam0); let busy = 0, t1 = performance.now(), i = 0; const tick = () => { const n = performance.now(); busy += n - t1; t1 = n; };
    const M = 80, G = this.grid, z = cam.zoom, zi = Math.floor(z), W = cam.w, H = cam.h; G.reset(W, H, M); const cand = [], q = [0, 0, 0], lim = this.quiet ? 190 : this.poiLimit(z), maxD = cam.D * 2.6;
    const holes = this.holes || []; let TK = 0, TB = false, J = 0; // copy of the world and source of the tile at hand
    const vis = (x, y) => { if (TB) for (const h of holes) if (x > h[0] && x < h[2] && y > h[1] && y < h[3]) return false; J = TK + Math.round(x - cam.x); cam.raw(x + TK, y, 0, q); return q[2] < maxD && q[2] > 0 && q[0] > -M && q[0] < W + M && q[1] > -M && q[1] < H + M; };
    this.og = new Map(); for (const t of tiles) if (t.z === 14 && t.og) this.og.set(t.x * 16384 + t.y, t.og);
    for (const tile of tiles) {
      if (!tile.lab) continue; if (!tile.prepared) { this.prepare(tile); tick(); yield; t1 = performance.now(); } const clip = tile.clip; TK = tile.k || 0; TB = tile.base; const pxu = tile.u * cam.ws;
      if (z >= 16.6 && this.show.num && !this.quiet && tile.nums) this.unpackNums(tile); const all = z >= 16.6 && this.show.num && !this.quiet && tile.numLab ? [tile.lab, tile.numLab] : [tile.lab];
      for (const list of all) for (const l of list) {
        if ((++i & 63) === 0) { tick(); yield; t1 = performance.now(); }
        if (l.k === 'poi' && l.rank > lim) break; // sorted by rank
        if (l.p) {
          const Lp = l.len * pxu; if (l.k === 'road') { if (l.c === 5 && z < 14.2 || l.c >= 6 && l.c < 10 && z < 15.8 || l.c === 10 && z < 12.5 && !l.w10 || l.c === 4 && z < 13 || l.c === 3 && z < 12) continue; if (Lp < l.t.length * 5.2) continue; } else if (Lp < 60 || z < 11 || (z < 13 && l.c > 1)) continue;
          // dyadic anchors: 1/2, 1/4, 3/4 ... stay fixed on the ground while zooming
          const sp = l.k === 'road' ? 330 : 420; let depth = Math.max(0, Math.floor(Math.log2(Lp / sp)) + 1); depth = Math.min(depth, 7);
          for (let d = 0; d <= depth; d++) for (let k = 1; k < 2 ** (d + 1); k += 2) { const fr = k / 2 ** (d + 1), w = this.at(l, fr * l.cum[l.cum.length - 1]); if (clip && (w[0] < clip[0] || w[1] < clip[1] || w[0] >= clip[2] || w[1] >= clip[3])) continue; if (vis(w[0], w[1])) cand.push({ l, fr, wx: w[0], wy: w[1], j: J, key: l.key + '|' + fr + (J ? '@' + J : ''), pri: l.pri + d * 1.5, x: q[0], y: q[1], d: q[2] }); }
          continue;
        }
        if (l.k === 'poi' && (!this.show.poi || l.rank > lim) || l.k === 'place' && (l.w ? z < l.z0 || z > l.z1 : l.st === 'place' ? z > 15.5 : z < 11.6 || z > 17)) continue;
        if (clip && (l.wx < clip[0] || l.wy < clip[1] || l.wx >= clip[2] || l.wy >= clip[3])) continue;
        if (vis(l.wx, l.wy) && (l.k !== 'num' || q[2] < cam.D * 1.15) && (l.k !== 'poi' || q[2] < cam.D * 1.12 || l.rank <= this.poiLimit(z - Math.log2(q[2] / cam.D) * 1.6))) cand.push({ l, wx: l.wx, wy: l.wy, j: J, key: l.key + (J ? '@' + J : ''), pri: l.pri, x: q[0], y: q[1], d: q[2] });
      }
    }
    cand.sort((a, b) => a.pri - b.pri || a.l.h - b.l.h || (a.key < b.key ? -1 : 1));
    const seen = new Map(), used = new Set(), res = []; const last = [];
    if (this.block) for (const b of this.block) G.add(b);
    for (const c of cand) {
      if ((++i & 7) === 0) { tick(); yield; t1 = performance.now(); }
      const l = c.l; if (used.has(c.key)) continue; const s = this.size(l, z), k = s / this.g.px; c.s = s; c.fs = Math.min(1, (cam.D / c.d) ** .35);
      if (l.p) { const near = seen.get(l.k + l.t), md = l.k === 'road' ? 300 : 260; if (near && near.some(p => Math.hypot(p[0] - c.x, p[1] - c.y) < md)) continue; }
      if (l.k === 'poi') { const near = seen.get(l.t); if (near && near.some(p => Math.hypot(p[0] - c.x, p[1] - c.y) < 220)) continue; }
      let boxes = null;
      if (l.k === 'road') { const r = this.path(cam, c, (l.w ??= this.g.width(0, l.t)) * k, s); if (!r) continue; boxes = r; if (boxes.some(b => G.hit(b)) || this.hidden(cam, c.wx, c.wy, 6)) continue; }
      else if (l.k === 'shield') { const sp = this.s.shield(l.t), w = sp.w / this.s.dpr / 2 + 3, h = 13; boxes = [[c.x - w, c.y - h, c.x + w, c.y + h]]; if (G.hit(boxes[0])) continue; }
      else if (l.k === 'poi') {
        const L = this.wrap(l, 0, 360), tw = Math.max(...L.map(a => a.w)) * k, th = L.length * s * 1.08, old = this.live.get(c.key)?.side, pd = Math.max(1, 16 - (z - 14) * 5), ic = [c.x - 11 - pd, c.y - 11 - pd, c.x + 11 + pd, c.y + 11 + pd];
        if (G.hit(ic) || this.hidden(cam, c.wx, c.wy, 45)) continue; let ok = -1; const icb = [c.x - 11, c.y - 11, c.x + 11, c.y + 11];
        for (const side of old >= 0 ? [old, 0, 1, 2] : [0, 1, 2]) { const b = side === 0 ? [c.x + 12, c.y - th / 2, c.x + 16 + tw, c.y + th / 2] : side === 1 ? [c.x - 16 - tw, c.y - th / 2, c.x - 12, c.y + th / 2] : [c.x - tw / 2 - 1, c.y + 11, c.x + tw / 2 + 1, c.y + 13 + th]; if (!G.hit(b)) { ok = side; boxes = [icb, b]; break; } }
        if (ok < 0) { if (z < 15.5) continue; boxes = [icb]; } c.side = ok;
      } else if (l.dot && z < 8.6) { // a dot with the name beside it
        const L = this.wrap(l, 1, 300), tw = Math.max(...L.map(a => a.w)) * k, th = L.length * s * 1.08, old = this.live.get(c.key)?.side; let ok = -1; const d0 = [c.x - 5, c.y - 5, c.x + 5, c.y + 5]; if (G.hit(d0)) continue;
        for (const side of old >= 0 ? [old, 0, 1, 2] : [0, 1, 2]) { const b = side === 0 ? [c.x + 4, c.y - th / 2 - 1, c.x + 11 + tw, c.y + th / 2 + 1] : side === 1 ? [c.x - 11 - tw, c.y - th / 2 - 1, c.x - 4, c.y + th / 2 + 1] : [c.x - tw / 2 - 2, c.y + 5, c.x + tw / 2 + 2, c.y + 8 + th]; if (!G.hit(b)) { ok = side; boxes = [d0, b]; break; } } if (ok < 0) continue; c.side = ok;
      } else { const f = l.st === 'place' ? 1 : 0, L = this.wrap(l, f, 380), tw = Math.max(...L.map(a => a.w)) * k * (l.st === 'hood' ? 1.04 : 1), th = L.length * s * 1.1, p = l.k === 'num' ? 3 : 5; boxes = [[c.x - tw / 2 - p, c.y - th / 2 - p, c.x + tw / 2 + p, c.y + th / 2 + p]]; if (G.hit(boxes[0]) || this.hidden(cam, c.wx, c.wy, 6)) continue; }
      for (const b of boxes) G.add(b); used.add(c.key); c.boxes = boxes; res.push(c); if (l.k === 'poi' || l.k === 'place') { const a = seen.get(l.t); a ? a.push([c.x, c.y]) : seen.set(l.t, [[c.x, c.y]]); } if (l.p) { const a = seen.get(l.k + l.t); a ? a.push([c.x, c.y]) : seen.set(l.k + l.t, [[c.x, c.y]]); }
      if (l.k === 'poi' || l.k === 'place') last.push([boxes, l]);
    }
    this.lastBoxes = last; for (const e of this.live.values()) e.on = false;
    const fresh = [];
    for (const c of res) { const e = this.live.get(c.key); if (e) { e.c = c; e.side = c.side; e.on = true; e.z = z; } else fresh.push(c); }
    for (const c of fresh) { let o = this.instant || !this.live.size ? (this.instant ? 1 : 0) : -.34; if (c.l.p) for (const [k, e] of this.live) if (!e.on && e.c.l.t === c.l.t && e.c.l.k === c.l.k) { this.at0(cam, e.c, q); if (Math.hypot(q[0] - c.x, q[1] - c.y) < 60) { o = Math.max(o, e.o); this.live.delete(k); break; } } this.live.set(c.key, { c, o, on: true, side: c.side, z }); }
    if (this.instant) for (const [k, e] of this.live) if (!e.on) this.live.delete(k);
    this.placed = res; tick(); this.placeMs = busy;
  }
  /** screen position of an anchor, in the copy of the world it was placed in */
  at0(cam, c, q) { return cam.raw(c.wx + (c.j || 0) - Math.round(c.wx - cam.x), c.wy, 0, q); }
  at(l, dist) { const c = l.cum, p = l.p, T = l.tile; let a = 0, b = c.length - 1; while (b - a > 1) { const m = a + b >> 1; if (c[m] <= dist) a = m; else b = m; } const f = (dist - c[a]) / (c[b] - c[a] || 1); this.si = a; return [T.ox + (p[2 * a] + (p[2 * b] - p[2 * a]) * f) * T.u, T.oy + (p[2 * a + 1] + (p[2 * b + 1] - p[2 * a + 1]) * f) * T.u]; }
  /** screen polyline of length len around the anchor; returns collision boxes or null if too bent or too short */
  path(cam, c, len, s) {
    const l = c.l, T = l.tile, p = l.p; this.at(l, c.fr * l.cum[l.cum.length - 1]); const S = (c.j || 0) - Math.round(c.wx - cam.x), i0 = this.si, q = cam.raw(c.wx + S, c.wy, 0, [0, 0, 0]), half = len / 2 + 2, A = [], B = [];
    for (const [arr, st, end] of [[A, i0, -1], [B, i0 + 1, p.length >> 1]]) { let px = q[0], py = q[1], d = 0; const inc = end < 0 ? -1 : 1; for (let i = st; i !== end && d < half; i += inc) { const o = cam.raw(T.ox + S + p[2 * i] * T.u, T.oy + p[2 * i + 1] * T.u, 0, [0, 0, 0]); if (o[2] < cam.near) return null; const e = Math.hypot(o[0] - px, o[1] - py); if (e < .5) continue; d += e; arr.push(o[0], o[1]); px = o[0]; py = o[1]; } if (d < half) return null; }
    const P = []; for (let i = A.length - 2; i >= 0; i -= 2) P.push(A[i], A[i + 1]); P.push(q[0], q[1]); const mid = P.length / 2 - 1; for (const v of B) P.push(v);
    let sum = 0; const cum = [0]; for (let i = 2; i < P.length; i += 2) cum.push(sum += Math.hypot(P[i] - P[i - 2], P[i + 1] - P[i - 1])); let s0 = cum[mid] - len / 2;
    const pt = d => { let i = 1; while (i < cum.length - 1 && cum[i] < d) i++; const f = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1), dx = P[2 * i] - P[2 * i - 2], dy = P[2 * i + 1] - P[2 * i - 1], h = Math.hypot(dx, dy) || 1; return [P[2 * i - 2] + dx * f, P[2 * i - 1] + dy * f, dx / h, dy / h]; };
    const a = pt(s0), b = pt(s0 + len), flip = b[0] < a[0] - .01; c.pt = pt; c.s0 = s0; c.len = len; c.flip = flip;
    // reject sharp bends
    let prev = null, turn = 0; const step = Math.max(6, s * .9), bx = [], r = s * .55 + 1.5; for (let d = 0; d <= len + .01; d += step) { const u = pt(s0 + Math.min(d, len)); if (prev) { const an = Math.abs(Math.atan2(prev[2] * u[3] - prev[3] * u[2], prev[2] * u[2] + prev[3] * u[3])); turn += an; if (an > .36 || turn > 1.3) return null; } prev = u; bx.push([u[0] - r, u[1] - r, u[0] + r, u[1] + r]); }
    bx.push([b[0] - r, b[1] - r, b[0] + r, b[1] + r]); return bx;
  }
  glyph(ax, ay, cs, sn, ox, oy, e, k, col, op, dpr) { if (this.n * 15 + 15 > this.out.length) { const b = new Float32Array(this.out.length * 2); b.set(this.out); this.out = b; } const o = this.out, i = this.n++ * 15; o[i] = ax * dpr; o[i + 1] = ay * dpr; o[i + 2] = cs; o[i + 3] = sn; o[i + 4] = (ox - (this.g.pad + 2) * k) * dpr; o[i + 5] = (oy - (this.g.pad + this.g.asc) * k) * dpr; o[i + 6] = e.w * k * dpr; o[i + 7] = e.h * k * dpr; o[i + 8] = e.x; o[i + 9] = e.y; o[i + 10] = e.w; o[i + 11] = e.h; o[i + 12] = col; o[i + 13] = op; o[i + 14] = k * dpr; }
  sprite(x, y, sp, op, dpr, sc = 1) { if (this.ni * 15 + 15 > this.icons.length) { const b = new Float32Array(this.icons.length * 2); b.set(this.icons); this.icons = b; } const o = this.icons, i = this.ni++ * 15, r = dpr / this.s.dpr * sc; o[i] = Math.round(x * dpr); o[i + 1] = Math.round(y * dpr); o[i + 2] = 1; o[i + 3] = 0; o[i + 4] = -Math.floor(sp.w * r / 2); o[i + 5] = -Math.floor(sp.h * r / 2); o[i + 6] = sp.w * r; o[i + 7] = sp.h * r; o[i + 8] = sp.x; o[i + 9] = sp.y; o[i + 10] = sp.w; o[i + 11] = sp.h; o[i + 12] = 0; o[i + 13] = op; o[i + 14] = 1; }
  /** lay out all live labels for this frame; returns true while fading */
  frame(cam, dt, theme, dpr) {
    this.n = this.ni = 0; let busy = false; const q = [0, 0, 0], g = this.g, z = cam.zoom, st = this.instant ? 1 : dt / FADE;
    for (const [key, e] of this.live) {
      e.o = Math.max(e.on ? -1 : 0, Math.min(1, e.o + (e.on ? st : -st * 3))); // leaving labels go three times as fast, and new ones wait for them: two generations never overlap
      if (e.on && e.o <= 0) { busy = true; continue; } const dz = Math.abs(z - (e.z ?? z)); if (dz > .6) e.on = false; // placed for another zoom: out of date
      if (e.o <= 0 && !e.on) { this.live.delete(key); continue; } if (e.on ? e.o < 1 : true) busy = true;
      const c = e.c, l = c.l, op = e.o * e.o * (3 - 2 * e.o); this.at0(cam, c, q); if (q[2] < cam.near || q[0] < -300 || q[0] > cam.w + 300 || q[1] < -300 || q[1] > cam.h + 300) continue; const s = this.size(l, z) * c.fs, k = s / g.px, x = q[0], y = q[1];
      if (l.k === 'road') {
        const len = (l.w ??= g.width(0, l.t)) * k; if (!this.path(cam, c, len, s)) continue; const col = l.c === 10 ? KT.water : l.c < 2 ? KT.big : KT.road; let d = 0; const base = s * .34;
        for (const ch of g.parts(l.t)) { const G = g.get(0, ch), w = G.adv * k; if (ch !== ' ') { const m = c.pt(c.flip ? c.s0 + c.len - d - w / 2 : c.s0 + d + w / 2), cs = c.flip ? -m[2] : m[2], sn = c.flip ? -m[3] : m[3]; this.glyph(m[0], m[1], cs, sn, -w / 2, base, G, k, col, op, dpr); } d += w; }
      } else if (l.k === 'shield') this.sprite(x, y, this.s.shield(l.t), op, dpr);
      else {
        const f = l.st === 'place' ? 1 : 0, L = this.wrap(l, f, l.k === 'poi' ? 360 : l.dot && z < 8.6 ? 300 : 380), lh = s * (l.k === 'poi' ? 1.08 : 1.1); let col = l.k === 'poi' ? l.gr : l.k === 'num' ? KT.num : KT[l.st] ?? (l.st === 'town' ? KT.place : KT.hood);
        if (l.k === 'poi') { this.sprite(x, y, this.s.poi(l.icon, theme), op, dpr); if (!(e.side >= 0)) continue; }
        const dot = l.dot && z < 8.6; if (dot) this.sprite(x, y, this.s.dot(theme, l.cap), op, dpr); const sd = l.k === 'poi' || dot, ox = dot ? 6.5 : 13.5;
        for (let i = 0; i < L.length; i++) { const w = L[i].w * k, yy = y + (sd && e.side === 2 ? (dot ? 6 : 12) + (i + .5) * lh : (i - (L.length - 1) / 2) * lh) + s * .34; let xx = sd ? e.side === 0 ? x + ox : e.side === 1 ? x - ox - w : x - w / 2 : x - w / 2; if (cam.still) { xx = Math.round(xx * dpr) / dpr; } const yr = cam.still ? Math.round(yy * dpr) / dpr : yy; for (const ch of g.parts(L[i].s)) { const G = g.get(f, ch); if (ch !== ' ') this.glyph(xx, yr, 1, 0, 0, 0, G, k, col, op, dpr); xx += G.adv * k; } }
      }
    }
    return busy;
  }
  hit(x, y) { for (const [bs, l] of this.lastBoxes) for (const b of bs) if (x >= b[0] - 4 && x <= b[2] + 4 && y >= b[1] - 4 && y <= b[3] + 4) return l; return null; }
}
