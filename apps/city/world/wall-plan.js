// ONE plan per wall. First its true outline: the base and the line where it really ends, gables, low wings and measured parapets included. Then places are taken in order of evidence:
// entrance, shop fronts, name. Whoever comes later gets what is left, and windows come last: a window that would not fit wholly under the roof line or beside a door is not drawn. No three.js.
import { segDist, clamp } from './worlddata.js';
import { S } from './geo.js';
import { FRONT } from '../live/identity.js';

/** What stands at a street without a door of its own */
export const DOORLESS = /^(garage|kiosk|structure|none|monument|stadium|gas|canopy|entrance)$/;
/** Does the map say that somebody trades here? Without that no shop front is drawn. */
export const traded = q => !!q.use && (q.use.shops.length > 0 || !!FRONT[q.use.type] && q.use.source === 'data');

/** The outer edges of a ring with the street each looks at. face: 0 none, 1 a service way, 2 a street; gap: metres to its kerb; main: a main street. The outside is on the right of a -> c. */
export function streetEdges(q, T, ring = q.rings[0], all = true) {
  const E = [], n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = ring[2 * i], az = ring[2 * i + 1], cx = ring[2 * j], cz = ring[2 * j + 1], l = Math.hypot(cx - ax, cz - az); if (l < .02) continue;
    const nx = (cz - az) / l, nz = -(cx - ax) / l, mx = (ax + cx) / 2, mz = (az + cz) / 2; let face = 0, main = false, gap = 40;
    if (T && l > 3.5 && q.mh < 1) for (const r of T.solved.near(mx, mz)) { if (r.lev) continue; const p = r.pts, lim = r.w / 2 + (r.kind === 'service' ? 5 : 15); for (let k = 0; k + 3 < p.length; k += 2) { const e = segDist(mx + nx * 2, mz + nz * 2, p[k], p[k + 1], p[k + 2], p[k + 3]); if (e < lim && segDist(mx, mz, p[k], p[k + 1], p[k + 2], p[k + 3]) > e + 1.2) { gap = Math.min(gap, e + 2 - r.w / 2); face = Math.max(face, r.kind === 'service' ? 1 : 2); if (/^(prim|seco|tert)/.test(r.kind)) main = true; } } /* all of the street: its first piece within reach is seldom the nearest */ if (face === 2 && !all) break; }
    E.push({ gap, main, ax, az, cx, cz, l, nx, nz, mx, mz, face });
  } return E;
}
/** The window of one bay and storey as the facade shader draws it (materials.js): [left, right, sill, head] as shares of the bay and the storey, at their widest. null: a curtain of glass, or no windows */
export function windowRect(st, seed, row, nf) {
  switch (st) {
    case S.HOUSE: return [.27, .73, .31, .75]; case S.DECO: return seed > .5 ? [.1, .9, .32, .76] : [.2, .8, .28, .76]; case S.CONDO: return [.07, .93, .03, .8]; case S.OFFICE: return seed > .5 ? [0, 1, .34, .84] : [.16, .84, .26, .82]; case S.WAREHOUSE: return [.15, .85, .72, .88]; case S.SHOP: return [.13, .87, .28, .78]; case S.GARAGE: return [.03, .97, .36, .86];
    case S.MIDRISE: return seed > .7 ? [.18, .82, .27, .76] : seed > .35 ? [.25, .75, .25, .77] : [.31, .69, .22, .79]; case S.BRICK: return nf < 4.5 ? [.29, .71, .2, .82] : seed > .6 ? [.27, .73, .24, .76] : [.22, .78, .22, .74]; case S.STONE: return row ? [.29, .71, .1, .8] : [.29, .71, .3, .84]; case S.SCHOOL: return [.08, .92, .2, .86]; case S.GOTHIC: return [.32, .68, .18, .7];
  } return null;
}
/** One wall. k: { st, seed (0..255), nf: storeys of the building, fh: storey height, mh: its foot, h: its height, n: bays }; parts: [[t0, t1, h0, h1]..] where the measured wall ends, or null when it is level at h */
export class Wall {
  constructor(l, parts, k) {
    this.l = l; this.parts = parts?.length ? parts : null; this.n = k.n || (parts ? 1 : 0); this.st = k.st; this.seed = k.seed / 255; this.nf = k.nf; this.mh = parts ? 0 : k.mh; this.h = k.h; this.fh = k.fh; this.slots = []; this.shut = null; this.rows = null; this.fit = !!windowRect(k.st, this.seed, 0, k.nf);
    if (this.parts) { let low = 1e9; for (const [a, b, c, d] of this.parts) if (b - a > .12) low = Math.min(low, c, d); if (low > 1e8) low = this.parts.reduce((m, p) => Math.min(m, p[2], p[3]), 1e9); const r = low / this.fh, m = Math.max(1, Math.round(r)); if (m < 9 && Math.abs(r - m) * this.fh > .4) this.fh = Math.max(2.3, low / m); } // a low wing has its own storeys, not the slices of the high part's
    if (this.fit && this.n) { const R = this.rows = new Int16Array(this.n), w = l / this.n, most = this.parts ? 126 : Math.min(126, k.nf); if (this.parts) for (let i = 0; i < this.n; i++) { const e = windowRect(this.st, this.seed, 0, this.nf), t = this.top((i + e[0]) * w - .05, (i + e[1]) * w + .05) - .12; let j = 0; while (j < most && this.head(j) < t) j++; R[i] = k.n ? j : 0; } else R.fill(most); }
  }
  /** The wall keeps its brick or boards but the shader draws no windows on it: they are set one by one (world/openings.js) */
  blank() { this.own = this.rows; this.fit = false; this.shut = null; this.trim = true; if (this.n) this.rows = new Int16Array(this.n); return this; }
  /** Lowest point of the roof line between m0 and m1 metres along the wall; 0 where the wall is missing */
  top(m0, m1) {
    if (!this.parts) return this.h; const a = Math.max(0, m0 / this.l), b = Math.min(1, m1 / this.l); let y = 1e9, seen = 0; for (const [t0, t1, h0, h1] of this.parts) { const p = Math.max(a, t0), q = Math.min(b, t1); if (q - p < 1e-4) continue; seen += q - p; const at = t => h0 + (h1 - h0) * (t - t0) / (t1 - t0 || 1); y = Math.min(y, at(p), at(q)); } return seen > (b - a) - .3 / this.l ? y : 0;
  }
  sill(j) { const r = windowRect(this.st, this.seed, j, this.nf); return this.mh + (j + (r ? r[2] : .25)) * this.fh; }
  head(j) { const r = windowRect(this.st, this.seed, j, this.nf); return this.mh + (j + (r ? r[3] : .8)) * this.fh; }
  free(m0, m1, y0, y1) { return m0 > -.01 && m1 < this.l + .01 && y1 < this.top(m0, m1) + .01 && !this.slots.some(s => m0 < s[1] - .02 && m1 > s[0] + .02 && y0 < s[3] - .02 && y1 > s[2] + .02); }
  /** No window may touch this part of the wall: on the ground floor the bay is closed, higher up its rows end below */
  clear(m0, m1, y0, y1) {
    const w = this.l / this.n; if (!this.fit || !this.n) return; const e = windowRect(this.st, this.seed, 0, this.nf), i0 = Math.max(0, Math.floor(m0 / w) - 1), i1 = Math.min(this.n, Math.ceil(m1 / w) + 1);
    for (let i = i0; i < i1; i++) if ((i + e[0]) * w - .08 < m1 && (i + e[1]) * w + .08 > m0) for (let j = 0; j < this.rows[i]; j++) if (y0 < this.head(j) && y1 > this.sill(j) - .06) { if (!j) (this.shut ||= new Uint8Array(this.n))[i] = 1; else { this.rows[i] = j; this.trim = true; } }
  }
  /** Takes a place on the wall: nothing else is put there, and the windows it would touch are left out. -> false when it is not wholly inside the outline or somebody has it */
  take(m0, m1, y0, y1, keep = false /* what stands there hides whole windows */) { if (!this.free(m0, m1, y0, y1)) return false; this.slots.push([m0, m1, y0, y1]); if (!keep) this.clear(m0, m1, y0, y1); return true; }
  /** How high something can be between m0 and m1 without reaching the windows above it or the roof line */
  lift(m0, m1, y) { const w = this.l / this.n; y = Math.min(y, this.top(m0, m1) - .15); if (this.rows) for (let i = Math.max(0, Math.floor(m0 / w)); i < Math.min(this.n, Math.ceil(m1 / w)); i++) if (this.rows[i] > 1) return Math.min(y, this.sill(1) - .14); return y; }
  /** The free place of width w nearest to m, in the middle of a bay when `bay` is set. Taken when found. -> its middle, or null */
  spot(m, w, y0, y1, bay = false, keep = false) {
    const C = []; if (bay && this.n > 1) for (let i = 0; i < this.n; i++) C.push((i + .5) * this.l / this.n); else for (let i = 0; i * .5 < this.l; i++) { C.push(m + i * .5); if (i) C.push(m - i * .5); } C.sort((a, b) => Math.abs(a - m) - Math.abs(b - m)); for (const c of C) if (this.take(c - w / 2, c + w / 2, y0, y1, keep)) return c; return bay && !keep ? this.spot(m, w, y0, y1) : null;
  }
  /** A strip between two rows of windows, or between the last row and the roof line, for something hh high (or down to `least`), nearest to height y. -> [middle, height] or null */
  band(m0, m1, y, hh, least = hh, from = 2.3) {
    const t = this.top(m0, m1) - .1; let rows = 0, best = null; if (this.rows) { const w = this.l / this.n; for (let i = Math.max(0, Math.floor(m0 / w)); i < Math.min(this.n, Math.ceil(m1 / w)); i++) rows = Math.max(rows, this.rows[i]); if (this.shut && this.shut.subarray(Math.max(0, Math.floor(m0 / w)), Math.ceil(m1 / w)).every(v => v)) from = Math.max(from, 0); }
    for (let j = 0; j <= rows; j++) { const lo = Math.max(from, j ? this.head(j - 1) + .06 : 0), hi = Math.min(t, j < rows ? this.sill(j) - .06 : 1e9), k = Math.min(hh, hi - lo); if (k < least - 1e-3) continue; const c = clamp(y, lo + k / 2, hi - k / 2); if (this.slots.some(s => m0 < s[1] && m1 > s[0] && c - k / 2 < s[3] - .02 && c + k / 2 > s[2] + .02)) continue; const v = Math.abs(c - y) + (hh - k) * 2; if (!best || v < best[2]) best = [c, k, v]; } return best;
  }
  /** The nearest rectangle made of whole bays and storeys, or null where the wall has none */
  snap(m0, m1, y0, y1) {
    if (!this.fit || !this.n) return null; const w = this.l / this.n, a = Math.round(m0 / w), c = Math.ceil((y0 - this.mh) / this.fh - .1), b = Math.min(this.n, Math.max(a + 1, Math.round(m1 / w))), d = Math.max(c + 1, Math.floor((y1 - this.mh) / this.fh + .1)); return [Math.min(a, b - 1) * w, b * w, this.mh + c * this.fh, this.mh + d * this.fh];
  }
  /** The stretch u0..u1 (bays) as pieces in which every bay has the same rows of windows and the closed bays are one run: [[ua, ub, rows, first closed bay, closed bays]..] */
  cut(u0, u1) {
    if (!this.rows && !this.shut || u1 - u0 < 1e-6) return [[u0, u1, 0, 0, 0]]; const out = []; let c = null; const a = Math.floor(u0 + 1e-6), b = Math.ceil(u1 - 1e-6), tag = !!this.parts || this.trim;
    for (let i = a; i < b; i++) { const r = this.rows ? this.rows[Math.min(this.n - 1, i)] : 0, s = this.shut?.[i] ? 1 : 0; if (c && c[2] === r && (!s || !c[4] || c[3] + c[4] === i) && (!s || i < 250 && c[4] < 60)) { c[1] = i + 1; if (s) { if (!c[4]) c[3] = i; c[4]++; } } else out.push(c = [i, i + 1, r, s ? i : 0, s]); }
    out[0][0] = u0; out[out.length - 1][1] = u1; return out.map(p => [p[0], p[1], tag && this.rows ? p[2] + 1 : 0, p[3], p[4]]);
  }
}
