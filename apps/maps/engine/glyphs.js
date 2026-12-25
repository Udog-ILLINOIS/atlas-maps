// Signed distance field glyphs made at run time: draw with canvas 2D, exact Euclidean distance transform
// (Felzenszwalb and Huttenlocher), pack in shelves.
import { ICON, GROUP, CAT } from './icons.js';
import { COMPLEX } from './omt.js';
const PX = 40, PAD = 12, INF = 1e20, W = 2048, H = 2048;
const f = new Float64Array(1024), d = new Float64Array(1024), v = new Int32Array(1024), zz = new Float64Array(1025);
function edt1(g, o, s, n) {
  for (let q = 0; q < n; q++) f[q] = g[o + q * s];
  let k = 0; v[0] = 0; zz[0] = -INF; zz[1] = INF;
  for (let q = 1; q < n; q++) { let s2; do { const r = v[k]; s2 = (f[q] - f[r] + q * q - r * r) / (q - r) / 2; } while (s2 <= zz[k] && --k > -1); v[++k] = q; zz[k] = s2; zz[k + 1] = INF; }
  for (let q = 0, k2 = 0; q < n; q++) { while (zz[k2 + 1] < q) k2++; const r = v[k2]; g[o + q * s] = f[r] + (q - r) * (q - r); }
}
const edt = (g, w, h) => { for (let x = 0; x < w; x++) edt1(g, x, w, h); for (let y = 0; y < h; y++) edt1(g, y * w, 1, w); };
export class Glyphs {
  constructor() {
    this.px = PX; this.pad = PAD; this.W = W; this.H = H; this.data = new Uint8Array(W * H); this.map = [new Map(), new Map()]; this.dirty = null; this.x = 0; this.y = 0; this.row = 0; this.ms = 0;
    this.fonts = [`600 ${PX}px Overpass, "Helvetica Neue", Arial, sans-serif`, `800 ${PX}px Overpass, "Helvetica Neue", Arial, sans-serif`];
    this.c = document.createElement('canvas'); this.c.width = 1000; this.c.height = 96; this.g = this.c.getContext('2d', { willReadFrequently: true }); this.asc = 34; this.h = 46 + 2 * PAD;
  }
  get(font, ch) {
    let e = this.map[font].get(ch); if (e) return e; const t0 = performance.now(), g = this.g; g.font = this.fonts[font]; g.textBaseline = 'alphabetic';
    const adv = g.measureText(ch).width, w = Math.min(980, Math.ceil(adv) + 2 * PAD + 4), h = this.h;
    e = { adv, x: 0, y: 0, w, h };
    if (ch !== ' ') {
      if (this.x + w > W) { this.x = 0; this.y += h; } if (this.y + h > H) { this.map = [new Map(), new Map()]; this.x = this.y = 0; this.data.fill(0); this.reset = true; }
      e.x = this.x; e.y = this.y; this.x += w;
      g.clearRect(0, 0, 1000, 96); g.fillStyle = '#000'; g.fillText(ch, PAD + 2, PAD + this.asc);
      const im = g.getImageData(0, 0, w, h).data, n = w * h, out = new Float64Array(n), inn = new Float64Array(n);
      for (let i = 0; i < n; i++) { const a = im[i * 4 + 3] / 255; out[i] = a === 1 ? 0 : a === 0 ? INF : Math.max(0, .5 - a) ** 2; inn[i] = a === 1 ? INF : a === 0 ? 0 : Math.max(0, a - .5) ** 2; }
      edt(out, w, h); edt(inn, w, h);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = j * w + i, q = Math.sqrt(out[k]) - Math.sqrt(inn[k]); this.data[(e.y + j) * W + e.x + i] = Math.max(0, Math.min(255, Math.round(255 * (.75 - q / 16)))); }
      const D = this.dirty; this.dirty = D ? [Math.min(D[0], e.y), Math.max(D[1], e.y + h)] : [e.y, e.y + h];
    }
    this.map[font].set(ch, e); this.ms += performance.now() - t0; return e;
  }
  /** units that can be drawn on their own: letters, or the whole text where letters join, stack or run right to left */
  parts(s) { return COMPLEX.test(s) ? [s] : s; }
  width(font, s) { let w = 0; for (const c of this.parts(s)) w += this.get(font, c).adv; return w; }
}
// Icon and road shield sprites
export class Sprites {
  constructor(dpr) { this.dpr = Math.max(1, Math.min(3, dpr)); this.c = document.createElement('canvas'); this.c.width = this.W = 1024; this.c.height = this.H = 1024; this.g = this.c.getContext('2d'); this.map = new Map(); this.x = 1; this.y = 1; this.row = 0; this.dirty = false; this.fresh = []; }
  slot(w, h) { w = Math.ceil(w * this.dpr); h = Math.ceil(h * this.dpr); if (this.x + w + 1 > this.W) { this.x = 1; this.y += this.row + 1; this.row = 0; } if (this.y + h + 1 > this.H) { this.map.clear(); this.g.clearRect(0, 0, this.W, this.H); this.x = this.y = 1; this.row = 0; this.dirty = true; } const s = { x: this.x, y: this.y, w, h }; this.x += w + 1; this.row = Math.max(this.row, h); this.fresh.push(s); return s; }
  poi(icon, theme) {
    const k = icon + theme; let s = this.map.get(k); if (s) return s; const S = 22; s = this.slot(S, S); const g = this.g, dk = theme === 'dark', q = GROUP[CAT[icon] || 'civic'];
    g.save(); g.translate(s.x, s.y); g.scale(this.dpr, this.dpr); g.lineCap = g.lineJoin = 'round';
    g.beginPath(); g.roundRect(1.6, 1.6, 18.8, 18.8, 6.2); g.fillStyle = dk ? '#12152a' : '#ffffff'; g.fill(); g.beginPath(); g.roundRect(2.9, 2.9, 16.2, 16.2, 5); g.fillStyle = q[dk ? 1 : 0]; g.fill();
    g.translate(4.9, 4.9); g.scale(12.2 / 24, 12.2 / 24); g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.stroke(new Path2D(ICON[icon] || ICON.dot)); g.restore(); this.map.set(k, s); return s;
  }
  dot(theme, cap) {
    const k = 'dot' + theme + (cap ? 1 : 0); let s = this.map.get(k); if (s) return s; const S = 12, g = this.g, dk = theme === 'dark'; s = this.slot(S, S); g.save(); g.translate(s.x, s.y); g.scale(this.dpr, this.dpr);
    g.beginPath(); if (cap) g.roundRect(1.6, 1.6, 8.8, 8.8, 2); else g.arc(6, 6, 3.7, 0, 7); g.fillStyle = dk ? '#141729' : '#2b2440'; g.fill(); g.beginPath(); if (cap) g.roundRect(3.4, 3.4, 5.2, 5.2, 1); else g.arc(6, 6, 2.1, 0, 7); g.fillStyle = '#fff'; g.fill(); g.restore(); this.map.set(k, s); return s;
  }
  shield(key) {
    let s = this.map.get(key); if (s) return s; const [t, n] = key.split('|'), g = this.g; const w = Math.max(20, 9 + n.length * 7.2), h = 20; s = this.slot(w, h);
    g.save(); g.translate(s.x, s.y); g.scale(this.dpr, this.dpr); g.beginPath();
    if (t === 'I') { g.moveTo(3, 1.5); g.quadraticCurveTo(w / 2, 4, w - 3, 1.5); g.quadraticCurveTo(w + 1, 13, w / 2, 19); g.quadraticCurveTo(-1, 13, 3, 1.5); }
    else if (t === 'U') { g.moveTo(3, 1.5); g.lineTo(w - 3, 1.5); g.quadraticCurveTo(w - 3, 5, w - 1, 7); g.quadraticCurveTo(w - 1, 16, w / 2, 18.700); g.quadraticCurveTo(1, 16, 1, 7); g.quadraticCurveTo(3, 5, 3, 1.5); }
    else g.roundRect(1, 2.500, w - 2, 15, 7.500);
    g.fillStyle = t === 'I' ? '#274b9b' : '#fff'; g.fill(); g.lineWidth = t === 'I' ? 1.2 : 1.4; g.strokeStyle = t === 'I' ? '#fff' : '#2b2440'; g.stroke();
    g.fillStyle = t === 'I' ? '#fff' : '#2b2440'; g.font = '800 11px Overpass, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText(n, w / 2, 14.200); g.restore(); this.map.set(key, s); return s;
  }
}
