// Ordinary photos: fit to the frame, then pan and zoom. The full-size file is asked for only when the zoom needs it.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export class Flat {
  constructor({ onview = () => { }, onsharp = () => { } } = {}) {
    const el = this.el = document.createElement('div'); el.className = 'sv-flat'; this.back = el.appendChild(document.createElement('div')); this.back.className = 'sv-blur'; this.onview = onview; this.onsharp = onsharp; this.ptr = new Map(); this.reset();
    el.addEventListener('pointerdown', e => { el.setPointerCapture?.(e.pointerId); this.ptr.set(e.pointerId, [e.clientX, e.clientY]); this.pin = null; el.classList.add('drag'); }); el.addEventListener('pointermove', e => this.move(e)); for (const k of ['pointerup', 'pointercancel']) el.addEventListener(k, e => { this.ptr.delete(e.pointerId); this.pin = null; if (!this.ptr.size) el.classList.remove('drag'); });
    el.addEventListener('wheel', e => { e.preventDefault(); this.zoomTo(this.s * Math.exp(-clamp(e.deltaY * (e.deltaMode ? 30 : 1), -120, 120) * (e.ctrlKey ? .01 : .0025)), e.clientX, e.clientY); }, { passive: false }); el.addEventListener('dblclick', e => this.zoomTo(this.s > 1.5 ? 1 : 2.5, e.clientX, e.clientY)); new ResizeObserver(() => this.place()).observe(el);
  }
  reset() { this.s = 1; this.x = this.y = 0; }
  show(img, { fresh = true } = {}) {
    const im = img; im.draggable = false; im.alt = ''; im.className = 'sv-img'; const old = this.img; if (fresh) { this.reset(); this.asked = false; this.back.style.backgroundImage = `url("${img.src}")`; }
    this.img = im; this.el.append(im); this.place(); if (old) { if (fresh && !still()) { im.classList.add('in'); setTimeout(() => old.remove(), 240); } else im.decode?.().catch(() => { }).then(() => old.remove()); }
  }
  clear() { for (const i of this.el.querySelectorAll('.sv-img')) i.remove(); this.img = null; this.back.style.backgroundImage = ''; this.ptr.clear(); }
  /** size of the photo at zoom 1 */
  get fit() { const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1, a = (this.img?.naturalWidth || 4) / (this.img?.naturalHeight || 3); return w / h > a ? [h * a, h] : [w, w / a]; }
  place() { if (!this.img) return; const w = this.el.clientWidth, h = this.el.clientHeight, [fw, fh] = this.fit, mx = Math.max(0, (fw * this.s - w) / 2), my = Math.max(0, (fh * this.s - h) / 2); this.x = clamp(this.x, -mx, mx); this.y = clamp(this.y, -my, my); const st = this.img.style; st.width = fw + 'px'; st.height = fh + 'px'; st.transform = `translate(-50%,-50%) translate(${this.x}px,${this.y}px) scale(${this.s})`; this.onview(); if (!this.asked && fw * this.s * Math.min(2, devicePixelRatio || 1) > 2048 * 1.35 && this.s > 1.3) { this.asked = true; this.onsharp(); } }
  zoomTo(s, cx, cy) { s = clamp(s, 1, 8); const r = this.el.getBoundingClientRect(), px = cx === undefined ? 0 : cx - r.left - r.width / 2, py = cy === undefined ? 0 : cy - r.top - r.height / 2, k = s / this.s; this.x = px - (px - this.x) * k; this.y = py - (py - this.y) * k; this.s = s; this.place(); }
  zoomBy(d) { this.zoomTo(this.s * (d > 0 ? 1.5 : 1 / 1.5)); }
  move(e) { const o = this.ptr.get(e.pointerId); if (!o) return; const p = [e.clientX, e.clientY]; this.ptr.set(e.pointerId, p); if (this.ptr.size > 1) { const [a, b] = [...this.ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); this.pin ||= { d, s: this.s }; this.zoomTo(this.pin.s * d / this.pin.d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); return; } this.x += p[0] - o[0]; this.y += p[1] - o[1]; this.place(); }
  key(k, down) { if (this.s <= 1.01 || !/^Arrow/.test(k)) return false; if (down) { const q = 60; this.x += { ArrowLeft: q, ArrowRight: -q }[k] || 0; this.y += { ArrowUp: q, ArrowDown: -q }[k] || 0; this.place(); } return true; }
  /** part of the photo's width in view (0..1) and where its middle is (-.5..5) */
  get window() { const w = this.el.clientWidth || 1, f = this.fit[0] * this.s; return { part: Math.min(1, w / f), mid: -this.x / f }; }
}
