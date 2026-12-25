// Pointer, wheel, touch and keyboard input with inertia; flyTo along the van Wijk and Nuij optimal path.
import { clamp } from './camera.js';
const RM = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export class Input {
  constructor(map) {
    this.map = map; const el = this.el = map.canvas; this.ptr = new Map(); this.vel = []; this.wheelTarget = null; el.style.touchAction = 'none';
    el.addEventListener('pointerdown', e => this.down(e)); el.addEventListener('pointermove', e => this.move(e)); for (const k of ['pointerup', 'pointercancel']) el.addEventListener(k, e => this.up(e, k === 'pointercancel'));
    el.addEventListener('wheel', e => this.wheel(e), { passive: false }); el.addEventListener('contextmenu', e => e.preventDefault()); el.addEventListener('keydown', e => this.key(e)); el.addEventListener('keyup', e => this.held?.delete(e.key)); el.addEventListener('blur', () => this.held?.clear());
  }
  xy(e) { const r = this.el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  stop() { this.anim?.(); this.anim = null; this.wheelTarget = null; this.zt = undefined; this.map.goal = null; }
  user() { this.map.emit('usermove'); }
  down(e) {
    this.stop(); this.el.setPointerCapture?.(e.pointerId); const p = this.xy(e); this.ptr.set(e.pointerId, p); this.el.focus({ preventScroll: true });
    if (this.ptr.size === 1) { this.start = p; this.moved = false; this.vel = [[performance.now(), ...p]]; this.mode = e.button === 2 || e.ctrlKey || (e.button === 0 && e.shiftKey) ? 'rotate' : 'pan'; this.world = this.map.cam.unproject(...p); this.button = e.button; clearTimeout(this.lp); if (e.pointerType === 'touch') this.lp = setTimeout(() => { if (!this.moved && this.ptr.size === 1) { this.moved = true; this.map.emit('longpress', { x: p[0], y: p[1] }); } }, 520); const t = performance.now(); if (this.tap && t - this.tap[0] < 320 && Math.hypot(p[0] - this.tap[1], p[1] - this.tap[2]) < 30 && e.pointerType === 'touch') this.mode = 'tapzoom'; }
    else { this.moved = true; clearTimeout(this.lp); this.pinch = null; this.mode = 'pinch'; }
  }
  move(e) {
    const p = this.xy(e), old = this.ptr.get(e.pointerId); if (!old) { this.map.emit('hover', { x: p[0], y: p[1] }); return; } this.ptr.set(e.pointerId, p); const m = this.map, c = m.cam;
    if (this.mode === 'pinch' && this.ptr.size >= 2) {
      const [a, b] = [...this.ptr.values()], mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d = Math.hypot(a[0] - b[0], a[1] - b[1]), an = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
      if (!this.pinch) { this.pinch = { d, an, z: c.zoom, br: c.bearing, pi: c.pitch, mid, w: c.unproject(...mid), a, b, tilt: null, rot: false }; return; } const q = this.pinch; let da = ((an - q.an + 540) % 360) - 180;
      if (q.tilt === null && Math.hypot(mid[0] - q.mid[0], mid[1] - q.mid[1]) > 8) q.tilt = Math.abs(d - q.d) < 14 && Math.abs(da) < 5 && Math.abs(mid[1] - q.mid[1]) > Math.abs(mid[0] - q.mid[0]) * 1.5 && Math.abs(a[1] - b[1]) < 90;
      if (q.tilt) { c.pitch = clamp(q.pi - (mid[1] - q.mid[1]) * .4, 0, 70); m.clampCam(); c.update(); } else { if (Math.abs(da) > 8) q.rot = true; c.zoom = clamp(q.z + Math.log2(d / q.d), m.minZoom, m.maxZoom); if (q.rot) c.bearing = q.br - da; c.update(); c.pin(q.w, ...mid); }
      m.need = true; this.user(); return;
    }
    if (!this.moved && Math.hypot(p[0] - this.start[0], p[1] - this.start[1]) < (e.pointerType === 'touch' ? 9 : 3)) return; if (!this.moved) { this.moved = true; clearTimeout(this.lp); this.el.classList.add('drag'); }
    if (this.mode === 'rotate') { const cx = c.ox, cy = c.oy; c.bearing += (p[0] - old[0]) * .35 * (p[1] < cy ? 1 : 1); c.pitch = clamp(c.pitch - (p[1] - old[1]) * .35, 0, 70); }
    else if (this.mode === 'tapzoom') { c.zoom = clamp(c.zoom + (p[1] - old[1]) * .012, m.minZoom, m.maxZoom); c.update(); c.pin(this.world, ...this.start); }
    else { c.pin(this.world, ...p); this.vel.push([performance.now(), ...p]); if (this.vel.length > 8) this.vel.shift(); }
    m.clampCam(); c.update(); m.need = true; this.user();
  }
  up(e, cancel) {
    clearTimeout(this.lp); const p = this.xy(e), was = this.mode; if (!this.ptr.delete(e.pointerId)) return; this.el.classList.remove('drag'); const m = this.map, now = performance.now();
    if (this.ptr.size) { this.mode = 'pan'; const q = [...this.ptr.values()][0]; this.start = q; this.world = m.cam.unproject(...q); this.vel = []; return; }
    if (cancel) return;
    if (!this.moved) {
      if (this.button === 2) return m.emit('context', { x: p[0], y: p[1] }); if (!m.fastClick && this.tap && now - this.tap[0] < 350 && Math.hypot(p[0] - this.tap[1], p[1] - this.tap[2]) < 30) { clearTimeout(this.click); this.tap = null; m.emit('dbl'); return this.zoomBy(e.shiftKey ? -1 : 1, p); }
      if (m.fastClick) return m.emit('click', { x: p[0], y: p[1] }); this.tap = [now, ...p]; clearTimeout(this.click); this.click = setTimeout(() => m.emit('click', { x: p[0], y: p[1] }), 230); return;
    }
    if (was === 'pan' && this.vel.length > 2 && !RM()) {
      const a = this.vel.find(v => now - v[0] < 90) || this.vel[0], b = this.vel[this.vel.length - 1], dt = b[0] - a[0]; if (dt < 5 || now - b[0] > 60) return; let vx = (b[1] - a[1]) / dt, vy = (b[2] - a[2]) / dt; const sp = Math.hypot(vx, vy); if (sp < .15) return; const k = Math.min(1, 4 / sp); vx *= k; vy *= k; let s = p.slice(); const w = this.world;
      this.anim = m.animate((t, d) => { const f = Math.exp(-d / 325); s = [s[0] + vx * 325 * (1 - f), s[1] + vy * 325 * (1 - f)]; vx *= f; vy *= f; m.cam.pin(w, ...s); m.clampCam(); m.need = true; if (Math.hypot(vx, vy) < .015) { this.anim = null; return false; } });
    }
  }
  wheel(e) {
    e.preventDefault(); const m = this.map, c = m.cam, p = this.xy(e); let d = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 300 : 1); if (e.ctrlKey) d *= 4; this.user(); const dz = -clamp(d, -240, 240) / 300;
    this.wheelAt = p; if (this.wheelTarget === null) { this.stop(); this.wheelTarget = c.zoom; this.anim = m.animate((t, dt) => { const at = this.wheelAt, w = c.unproject(...at), f = 1 - Math.exp(-dt / 70), dz = this.wheelTarget - c.zoom; c.zoom += Math.abs(dz) < .002 ? dz : dz * f; c.update(); c.pin(w, ...at); m.clampCam(); m.need = true; if (Math.abs(dz) < .002) { m.goal = this.wheelTarget = null; this.anim = null; return false; } }); }
    m.goal = this.wheelTarget = clamp(this.wheelTarget + dz, m.minZoom, m.maxZoom);
  }
  zoomBy(d, at) { const c = this.map.cam; at ||= [c.ox, c.oy]; const w = c.unproject(...at); this.ease({ zoom: clamp((this.zt ?? c.zoom) + d, this.map.minZoom, this.map.maxZoom) }, 260, () => c.pin(w, ...at)); }
  ease(to, ms = 400, each) {
    this.stop(); const m = this.map, c = m.cam, from = { zoom: c.zoom, bearing: c.bearing, pitch: c.pitch, x: c.x, y: c.y }; if (to.bearing !== undefined) to.bearing = from.bearing + ((to.bearing - from.bearing + 540) % 360 + 360) % 360 - 180; if (RM()) ms = 1; let t = 0; this.zt = to.zoom; m.goal = to.zoom ?? null;
    return new Promise(res => { this.anim = m.animate((n, dt) => { t += dt / ms; const q = Math.min(1, t), k = 1 - (1 - q) ** 3; for (const i in to) c[i] = from[i] + (to[i] - from[i]) * k; c.update(); each?.(); m.clampCam(); m.need = true; if (q >= 1) { this.anim = null; this.zt = undefined; m.goal = null; res(); return false; } }); });
  }
  /** to: {x,y,zoom,bearing,pitch} world units */
  fly(to, max = 2200) {
    this.stop(); const m = this.map, c = m.cam; to = { zoom: c.zoom, bearing: c.bearing, pitch: c.pitch, ...to }; m.goal = to.zoom = clamp(to.zoom, m.minZoom, m.maxZoom); if (to.x === undefined) to.x = c.x; if (to.y === undefined) to.y = c.y; to.x += Math.round(c.x - to.x); const x0 = c.x, y0 = c.y, z0 = c.zoom, b0 = c.bearing, p0 = c.pitch, db = ((to.bearing - b0 + 540) % 360 + 360) % 360 - 180;
    const R = 1.42, w0 = Math.max(c.w, c.h), w1 = w0 * 2 ** (z0 - to.zoom), u1 = Math.hypot(to.x - x0, to.y - y0) * c.ws, r2 = R * R; if (RM()) max = 1;
    const b = i => { const q = (w1 * w1 - w0 * w0 + (i ? -1 : 1) * r2 * r2 * u1 * u1) / (2 * (i ? w1 : w0) * r2 * u1); return Math.log(Math.sqrt(q * q + 1) - q); }; const flat = u1 < .5, r0 = flat ? 0 : b(0), S = flat ? Math.abs(Math.log(w1 / w0)) / R : (b(1) - r0) / R, W = s => flat ? Math.exp((w1 < w0 ? -1 : 1) * R * s) : Math.cosh(r0) / Math.cosh(r0 + R * s), U = s => flat ? 0 : w0 * (Math.cosh(r0) * Math.tanh(r0 + R * s) - Math.sinh(r0)) / r2 / u1;
    const ms = clamp(S * 700, Math.min(350, max), max); let t = 0; return new Promise(res => { this.anim = m.animate((n, dt) => { t += dt / ms; const q = Math.min(1, t), k = q < .5 ? 4 * q ** 3 : 1 - (-2 * q + 2) ** 3 / 2, s = k * S; if (q >= 1) { c.x = to.x; c.y = to.y; c.zoom = to.zoom; c.bearing = to.bearing; c.pitch = to.pitch; } else { const f = U(s); c.zoom = Math.max(m.minZoom, z0 - Math.log2(W(s))); c.x = x0 + (to.x - x0) * f; c.y = y0 + (to.y - y0) * f; c.bearing = b0 + db * k; c.pitch = p0 + (to.pitch - p0) * k; } m.clampCam(); c.update(); m.need = true; if (q >= 1) { this.anim = null; m.goal = null; res(); return false; } }); });
  }
  key(e) {
    const m = this.map, c = m.cam, k = e.key; if (e.metaKey || e.ctrlKey || e.altKey) return; const P = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
    if (P) { e.preventDefault(); this.user(); if (e.shiftKey) { if (P[0]) this.ease({ bearing: c.bearing + P[0] * 15 }, 220); else this.ease({ pitch: clamp(c.pitch - P[1] * 10, 0, 70) }, 220); return; } this.held ||= new Set(); this.held.add(k); if (!this.keyAnim) this.keyAnim = m.animate((t, dt) => { if (!this.held.size) { this.keyAnim = null; return false; } let x = 0, y = 0; for (const h of this.held) { x += { ArrowLeft: -1, ArrowRight: 1 }[h] || 0; y += { ArrowUp: -1, ArrowDown: 1 }[h] || 0; } const w = c.unproject(c.ox, c.oy); c.pin(w, c.ox - x * dt * .6, c.oy - y * dt * .6); m.clampCam(); m.need = true; }); return; }
    if (k === '+' || k === '=') this.zoomBy(1); else if (k === '-' || k === '_') this.zoomBy(-1); else if (k === '0' || k === 'n' || k === 'N') this.ease({ bearing: 0, pitch: 0 }, 400); else return; e.preventDefault();
  }
}
