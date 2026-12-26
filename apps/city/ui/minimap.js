// Heading-up minimap: cached map tiles, route, search area, blips and the player arrow on one canvas.
import { drawBase } from './basemap.js';
import { drawIcon } from './dom.js';
import { settings } from './settings.js';
export const BLIP = { mission: '#ffb52e', way: '#ffb52e', target: '#ffb52e', friend: '#7fd0ee', shop: '#e9f3ee', home: '#8fe0b8', enemy: '#ff6b70', spray: '#e9f3ee', car: '#7fd0ee' };
export const blipCol = b => b.col || BLIP[b.kind] || '#e9f3ee';
export function arrowPath(g, q) { g.beginPath(); g.moveTo(0, -q * 1.15); g.lineTo(q * 0.82, q * 0.85); g.lineTo(0, q * 0.42); g.lineTo(-q * 0.82, q * 0.85); g.closePath(); }
export class Minimap {
  constructor(canvas) { this.cv = canvas; this.g = canvas.getContext('2d'); this.scale = 0.6; this.ms = 0; }
  resize() { const r = this.cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); const w = Math.round(r.width * d), h = Math.round(r.height * d); if (w && (this.cv.width !== w || this.cv.height !== h)) { this.cv.width = w; this.cv.height = h; } this.d = d; }
  /** Draws only if the picture would differ: moved 15 cm, turned a third of a degree, or something on it changed. */
  show(s, dt) {
    const q = v => Math.round(v * 6.7), a = s.area, z = s.zones || [], small = this.cv.width / (this.d || 1) < 170 ? 0.72 : 1, want = (s.inCar ? 0.62 - Math.min(1, s.speed / 40) * 0.3 : 0.95) * small; let k = `${q(s.x)},${q(s.z)},${Math.round(s.yaw * 180)},${Math.round(s.heading * 180)},${this.cv.width},${this.cv.height},${+!!s.hidden}${+!!s.seen}${+!!settings.colourSafe}`;
    if (a) k += `;${q(a.x)},${q(a.z)},${q(a.r)}${s.seen ? Math.round(s.pulse * 8) : ''}`; for (const o of z) k += `;${q(o.x)},${q(o.z)},${q(o.r)}`; for (const b of s.blips || []) k += `|${q(b.x)},${q(b.z)}${b.icon || ''}${b.kind || ''}`;
    if (k === this.key && s.nav?.route === this.route && !this.missing && Math.abs(want - this.scale) < 0.004) { this.kept = (this.kept || 0) + 1; return; } this.key = k; this.route = s.nav?.route; this.draws = (this.draws || 0) + 1; this.draw(s, dt);
  }
  // s: {x,z,yaw,heading,speed,inCar,nav,area:{x,z,r},zones,blips,seen,hidden,pulse}
  draw(s, dt) {
    const t0 = performance.now(), g = this.g, W = this.cv.width, H = this.cv.height, d = this.d || 1; if (!W) return;
    const small = W / d < 170 ? 0.72 : 1, want = (s.inCar ? 0.62 - Math.min(1, s.speed / 40) * 0.3 : 0.95) * small; this.scale += (want - this.scale) * (1 - Math.exp(-2.5 * dt));
    const k = this.scale * d, cx = W / 2, cy = H * (s.inCar ? 0.6 : 0.46), c = Math.cos(-s.yaw), sn = Math.sin(-s.yaw);
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#0b2b35'; g.fillRect(0, 0, W, H);
    // pixel = centre + R(-yaw) * k * (world - player); world x east and z south match the canvas axes
    g.setTransform(c * k, sn * k, -sn * k, c * k, cx - (c * s.x - sn * s.z) * k, cy - (sn * s.x + c * s.z) * k);
    const rad = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) / k;
    this.missing = drawBase(g, s.x, -s.z, rad, k).missing;
    for (const z of s.zones || []) { g.fillStyle = 'rgba(238,75,94,.16)'; g.strokeStyle = 'rgba(255,130,140,.7)'; g.lineWidth = 1.5 * d / k; g.setLineDash([8 * d / k, 6 * d / k]); g.beginPath(); g.arc(z.x, z.z, z.r, 0, 7); g.fill(); g.stroke(); g.setLineDash([]); }
    if (s.area) { const a = s.area; g.fillStyle = s.seen ? `rgba(238,75,94,${0.18 + 0.1 * s.pulse})` : 'rgba(92,195,232,.24)'; g.strokeStyle = s.seen ? '#ff7f86' : '#8edcf5'; g.lineWidth = 2 * d / k; g.beginPath(); g.arc(a.x, a.z, a.r, 0, 7); g.fill(); g.stroke(); if (!s.seen) { g.fillStyle = 'rgba(92,195,232,.22)'; g.beginPath(); g.arc(a.x, a.z, a.r * 0.45, 0, 7); g.fill(); } }
    if (s.nav?.route) { g.lineJoin = g.lineCap = 'round'; g.strokeStyle = '#0a2a30'; g.lineWidth = 9 * d / k; g.stroke(s.nav.route.path); g.strokeStyle = '#ffb52e'; g.lineWidth = 5.5 * d / k; g.stroke(s.nav.route.path); }
    g.setTransform(1, 0, 0, 1, 0, 0);
    const m = 13 * d, B = H - (small < 1 ? 26 : 46) * d, put = (x, z) => { const dx = (x - s.x) * k, dz = (z - s.z) * k; return [cx + c * dx - sn * dz, cy + sn * dx + c * dz]; };
    for (const b of s.blips || []) {
      let [x, y] = put(b.x, b.z); const out = x < m || y < m || x > W - m || y > B - m;
      if (out) { if (!b.pin) continue; const vx = x - cx, vy = y - cy, f = Math.min(vx > 0 ? (W - m - cx) / vx : vx < 0 ? (m - cx) / vx : 9, vy > 0 ? (B - m - cy) / vy : vy < 0 ? (m - cy) / vy : 9); x = cx + vx * f; y = cy + vy * f; }
      if (b.dot) { g.fillStyle = b.col || '#ff6b70'; g.strokeStyle = '#07252b'; g.lineWidth = 1.5 * d; g.beginPath(); if (settings.colourSafe) { g.moveTo(x, y - 5 * d); g.lineTo(x + 5 * d, y + 4 * d); g.lineTo(x - 5 * d, y + 4 * d); g.closePath(); } else g.arc(x, y, 3.6 * d, 0, 7); g.fill(); g.stroke(); continue; }
      const r = (b.big ? 10 : 8.5) * d; g.fillStyle = '#07252b'; g.beginPath(); g.arc(x, y, r + 1.5 * d, 0, 7); g.fill(); g.fillStyle = blipCol(b); g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); drawIcon(g, b.icon || 'flag', x, y, r * 1.35, '#07252b');
    }
    { // north mark on the rim
      const a = -s.yaw - Math.PI / 2, dx = Math.cos(a), dy = Math.sin(a), R = Math.min((dx > 0 ? W - m - cx : cx - m) / Math.max(1e-6, Math.abs(dx)), (dy > 0 ? B - m - cy : cy - m) / Math.max(1e-6, Math.abs(dy))), x = cx + dx * R, y = cy + dy * R;
      g.font = `800 ${11 * d}px Overpass`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 3 * d; g.strokeStyle = '#07252b'; g.strokeText('N', x, y); g.fillStyle = '#f3f6ef'; g.fillText('N', x, y);
    }
    // player arrow: solid white normally and when seen, hollow grey while hidden from a search
    g.translate(cx, cy); g.rotate(s.heading - s.yaw); arrowPath(g, 9.5 * d); g.lineJoin = 'round'; g.lineWidth = 4 * d; g.strokeStyle = '#07252b'; g.stroke(); g.fillStyle = s.hidden ? '#5d7f80' : '#fff'; g.fill(); if (s.hidden) { g.lineWidth = 1.6 * d; g.strokeStyle = '#cfe0da'; g.stroke(); }
    g.setTransform(1, 0, 0, 1, 0, 0); this.ms = performance.now() - t0;
  }
}
