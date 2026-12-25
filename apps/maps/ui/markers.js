// DOM markers pinned to map positions: focusable, draggable, and always upright.
import { h } from './util.js';
import { lon2x, lat2y, x2lon, y2lat } from '../engine/camera.js';
export class Markers {
  constructor(map) { this.map = map; this.root = document.getElementById('markers'); this.set = new Set(); map.on('frame', () => this.sync()); }
  add(el, lonlat, o = {}) {
    const m = { el, ...o, move: p => { m.lonlat = p; m.x = lon2x(p[0]); m.y = lat2y(p[1]); this.one(m); }, remove: () => { el.remove(); this.set.delete(m); } }; el.classList.add('mk'); m.move(lonlat); this.set.add(m); this.root.append(el);
    if (o.onclick) el.addEventListener('click', e => { if (!m.dragged) o.onclick(e); }); if (o.ondrag || o.ondrop) this.drag(m); return m;
  }
  drag(m) {
    const el = m.el; el.classList.add('drag'); let off;
    el.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); e.stopPropagation(); el.setPointerCapture(e.pointerId); const p = this.map.cam.project(m.x, m.y); off = [p[0] - e.clientX, p[1] - e.clientY]; m.dragged = false; m.grab = true; m.onstart?.(); });
    el.addEventListener('pointermove', e => { if (!m.grab) return; m.dragged = true; const w = this.map.cam.unproject(e.clientX + off[0], e.clientY + off[1]); m.move([x2lon(w[0]), y2lat(w[1])]); m.ondrag?.(m.lonlat); });
    const up = () => { if (!m.grab) return; m.grab = false; if (m.dragged) m.ondrop?.(m.lonlat); setTimeout(() => m.dragged = false, 50); }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }
  one(m) { const c = this.map.cam, p = c.project(m.x, m.y); const off = p[2] < c.near || p[0] < -80 || p[1] < -80 || p[0] > c.w + 80 || p[1] > c.h + 80; m.el.style.visibility = off ? 'hidden' : ''; if (!off) m.el.style.transform = `translate(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px)`; }
  sync() { for (const m of this.set) this.one(m); }
}
export function pin(label = '', cls = '', name = 'Pin') {
  const b = h('button', { class: `pin ${cls}`, 'aria-label': name, title: name }); b.innerHTML = `<svg width="100%" height="100%" viewBox="0 0 34 42" aria-hidden="true"><path d="M17 41C11 33 2 27 2 16.500 2 8 8.500 2 17 2s15 6 15 14.500C32 27 23 33 17 41z" fill="currentColor" stroke="#fff" stroke-width="2.200"/>${label ? `<text x="17" y="22">${label}</text>` : '<circle cx="17" cy="16.500" r="5" fill="#fff"/>'}</svg>`; return b;
}
