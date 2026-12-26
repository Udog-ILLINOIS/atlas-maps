// Measure and Reach tools, layers sheet, shortcuts.
import { WHAT } from './details.js';
import { h, ic, svg, $, dist, dur, toast, hav, clock, coords, copy, store } from './util.js';
import { pin } from './markers.js';
import { L, THEMES } from '../engine/style.js';
import { toOv, setOrigin } from '../engine/map.js';
import { MIA } from '../brain.js';
export class Measure {
  constructor(app) { this.app = app; this.pts = []; this.marks = []; }
  start(at) { this.on = this.app.map.fastClick = true; this.pts = at ? [at] : []; this.app.map.canvas.classList.add('aim'); this.draw(); }
  stop() { this.on = this.app.map.fastClick = false; this.pts = []; this.app.map.canvas.classList.remove('aim'); for (const m of this.marks) m.remove(); this.marks = []; this.app.map.setLine('measure', null); }
  add(p) { this.pts.push(p); this.draw(); }
  draw() {
    const A = this.app, P = this.pts; for (const m of this.marks) if (!m.grab) m.remove(); this.marks = this.marks.filter(m => m.grab); let tot = 0; const seg = []; if (P[0]) setOrigin(...P[0]);
    P.forEach((p, i) => { if (i) { const d = hav(P[i - 1], p); tot += d; seg.push(...toOv(...P[i - 1]), ...toOv(...p), L.measure, 0, 0, 0); this.marks.push(A.markers.add(h('span', { class: 'tag m num' }, dist(tot)), p)); } if (!this.marks.some(m => m.grab && m.idx === i)) this.marks.push(A.markers.add(h('button', { class: 'via', 'aria-label': `Point ${i + 1}. Drag to move.` }), p, { idx: i, ondrag: q => { P[i] = q; this.draw(); }, ondrop: () => this.draw() })); });
    A.map.setLine('measure', seg.length ? new Float32Array(seg) : null, { order: 8 });
    A.panel('measure', h('div', { class: 'pad place' }, h('h2', { class: 'num', id: 'mtotal' }, P.length > 1 ? dist(tot) : 'Measure distance'), h('p', { class: 'sub num' }, P.length > 1 ? `${tot < 10000 ? Math.round(tot).toLocaleString('en-US') + ' m' : (tot / 1000).toFixed(2) + ' km'} in a straight line through ${P.length} points` : 'Tap or click the map to add points. Drag a point to move it.'), h('div', { class: 'acts' }, h('button', { class: 'btn', disabled: !P.length, onclick: () => { P.pop(); this.draw(); } }, ic('undo', 18), 'Remove last'), h('button', { class: 'btn hot', onclick: () => A.home() }, 'Done'))), { bar: false, snap: 'peek', tool: true });
  }
}
export class Reach {
  constructor(app) { this.app = app; this.min = 10; }
  async start(p) { this.on = true; this.at = p; this.mark?.remove(); this.mark = this.app.markers.add(pin('', '', 'Reach from here. Drag to move.'), p, { ondrag: q => { this.at = q; this.live(); }, ondrop: q => { this.at = q; this.run(); } }); this.run(true); }
  stop() { this.on = false; this.mark?.remove(); this.mark = null; this.app.map.setLine('reach', null); this.app.brain.drop('reach'); }
  live() { if (this.lv) return; this.lv = true; requestAnimationFrame(() => { this.lv = false; this.run(); }); }
  async run(fit) {
    const A = this.app, t = performance.now(), r = await A.brain.latest('reach', 'reach', { at: this.at, minutes: this.min, styles: [0, 1, 2, 3].map(i => L['reach' + i]) }); if (!r || !this.on) return; if (r.error) { toast('No drivable road near this point. Drag the pin to a street.'); return; }
    this.ms = performance.now() - t; A.map.setLine('reach', r.segs, { ox: MIA[0], oy: MIA[1], order: 3 }); if (fit) A.input.fly({ ...A.w(this.at), zoom: { 5: 13.3, 10: 12.6, 15: 12, 20: 11.6 }[this.min], pitch: 0 });
    const css = i => ({ light: ['#0e7c86', '#4b63c9', '#a04cb0', '#e0567c'], dark: ['#8ff5e6', '#6fb7ff', '#b58cff', '#ff8ab0'] }[A.dark ? 'dark' : 'light'][i]);
    A.panel('reach', h('div', { class: 'pad place' }, h('h2', {}, `${this.min} minutes by car`), h('p', { class: 'sub num' }, 'Every street you can reach from this point on empty roads. Drag the pin to start somewhere else.'), h('div', { role: 'radiogroup', 'aria-label': 'Minutes', class: 'modes', style: 'margin:12px 0' }, [5, 10, 15, 20].map(m => h('button', { role: 'radio', 'aria-checked': String(m === this.min), onclick: () => { this.min = m; this.run(true); } }, `${m} min`))), h('div', { style: 'display:flex;gap:4px' }, [0, 1, 2, 3].map(i => h('div', { style: 'flex:1;font-size:13px', class: 'num' }, h('i', { style: `display:block;height:8px;border-radius:2px;background:${css(i)};margin-bottom:5px` }), `${this.min * i / 4}–${this.min * (i + 1) / 4} min`))), h('div', { class: 'acts' }, h('button', { class: 'btn hot', onclick: () => A.home() }, 'Done'))), { bar: false, snap: 'half', tool: true, keep: true });
  }
}
const swatch = t => { const q = THEMES[t], f = q.fill, l = q.line; return `<svg viewBox="0 0 84 62" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="84" height="62" fill="${f.water}"/><path d="M0 0h58l-6 16 8 12-10 14 4 20H0z" fill="${f.earth}" stroke="${l.coast2}" stroke-width="3"/><path d="M34 0h22l-6 15-16 3z" fill="${f.park}"/><path d="M0 24h56M22 0v62M0 46h50" stroke="${l.residential}" stroke-width="4"/><path d="M-4 62 40-4" stroke="${l.motorwayC}" stroke-width="8"/><path d="M-4 62 40-4" stroke="${l.motorway}" stroke-width="5.500"/>${t === 'relief' ? '<path d="M30 34h10l-9-8H21z" fill="#3b2f57" opacity=".35"/>' : ''}<path d="M30 34V24h10v10z" fill="${q.wall}"/><path d="M30 24l3-4h10l-3 4z" fill="${q.roof}"/><path d="M40 34l3-4V20l-3 4z" fill="${t === 'dark' ? '#23264a' : '#cbbfc9'}"/></svg>`; };
export function layers(app) {
  const el = $('#layers'), m = app.map; const chk = (t, sub, v, f) => { const c = h('input', { type: 'checkbox', checked: v, onchange: () => f(c.checked) }); return h('label', {}, h('span', {}, t, sub && h('small', {}, sub)), c); };
  const render = () => {
    const sunV = m.sunAz ?? 9.5, tm = v => clock(new Date(2026, 0, 1, Math.floor(v), Math.round(v % 1 * 60)));
    const sun = h('div', { class: 'lay', hidden: app.theme !== 'relief' }, h('label', {}, h('span', {}, 'Sun at ', h('b', { class: 'num' }, tm(sunV))))); const sr = h('input', { type: 'range', min: 6.6, max: 17.6, step: .1, value: String(sunV), 'aria-label': 'Time of day for sunlight', oninput: () => { m.sunAz = +sr.value; m.need = true; sun.querySelector('b').textContent = tm(+sr.value); } }); sun.append(sr);
    const th = app.trafficHour, tl = h('div', { hidden: !app.trafficOn }, h('label', {}, h('span', {}, 'Traffic at ', h('b', { class: 'num' }, tm(th))))), tr = h('input', { type: 'range', min: 0, max: 23.5, step: .5, value: String(th), 'aria-label': 'Hour for simulated traffic', oninput: () => { app.trafficHour = +tr.value; tl.querySelector('b').textContent = tm(+tr.value); app.drawTraffic(); } }); tl.append(tr);
    el.replaceChildren(...[m.level ? h('p', { class: 'note' }, `The map moved slowly on this computer, so it draws ${['', 'fewer pixels and no shadows', 'fewer pixels, no shadows, outlines or trees', 'the least it can: flat buildings and a softer picture'][m.level]}. `, h('button', { class: 'txtbtn', onclick: () => { m.opt.govern = false; m.setLevel(0); render(); } }, 'Draw everything')) : null, h('div', { class: 'looks', role: 'radiogroup', 'aria-label': 'Map look' }, ['light', 'dark', 'relief'].map(t => h('button', { role: 'radio', 'aria-checked': String(app.theme === t), 'data-look': t, onclick: () => { app.setTheme(t); render(); } }, h('span', { html: swatch(t) }), THEMES[t].name))), sun,
      h('div', { class: 'lay' }, chk('Traffic', 'Simulated from a modelled day, not live', app.trafficOn, v => { app.trafficOn = v; app.drawTraffic(); render(); el.querySelector('input[type=checkbox]').focus(); }), tl), h('div', { class: 'lay' }, chk('3D buildings', null, m.opt.buildings, v => { m.opt.buildings = v; m.need = true; }), chk('Places', null, m.labels.show.poi, v => { m.labels.show.poi = v; m.placeNow = m.need = true; }), app.mode === 'live' && chk('Photos and facts', WHAT, app.details.on, v => { app.details.on = v; store.set('details', v); if (!v) app.details.stop(); })),
      h('div', { class: 'tools' }, h('button', { onclick: () => { app.closeMenus(); app.tool('measure'); } }, ic('ruler', 20), h('span', {}, 'Measure distance'), h('kbd', {}, 'M')), h('button', { onclick: () => { app.closeMenus(); app.tool('reach', m.cam.lngLat); } }, ic('reach', 20), h('span', {}, 'How far can I drive?'), h('kbd', {}, 'R')), h('button', { id: 'save', onclick: () => app.saveOffline() }, ic('save', 20), h('span', {}, app.saved ? 'Area saved for this visit' : 'Save area offline')), h('button', { onclick: () => { app.closeMenus(); app.help(); } }, ic('help', 20), h('span', {}, 'Keyboard shortcuts'), h('kbd', {}, '?')))].filter(Boolean));
  }; render(); return render;
}
