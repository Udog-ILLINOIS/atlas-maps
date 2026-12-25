// Street-level photos: a person button, streets that light up where photos exist, and a viewer that stays in step with the map.
// Nothing is asked of any photo service before the person switches this on. While directions or navigation are open it is off
// (Mapillary's terms do not allow its photos there); in a page that may not reach other hosts the button is not shown at all.
import { h, dist, toast, $, hav, short } from '../ui/util.js';
import { lon2x, lat2y, x2lon, y2lat } from '../engine/camera.js';
import { L } from '../engine/style.js';
import { OVU } from '../engine/map.js';
import { Photos } from './photos.js';
import { Flat } from './flat.js';
import { Sphere, tilesInView } from './sphere.js';
import { norm, turn, bearing, stepToward, pickSteps, snapTo, photoDate } from './steps.js';
const ZMIN = 14.3, still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const P = (d, s = 22, w = 2) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const PERSON = s => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5.200" r="3.200"/><path d="M12 9.600c-3 0-4.700 1.500-4.700 4.100v2.600c0 .8.500 1.300 1.300 1.300h.5l.5 3.200c.1.700.6 1.200 1.300 1.200h2.200c.7 0 1.200-.5 1.300-1.200l.5-3.200h.5c.8 0 1.300-.5 1.300-1.300v-2.600c0-2.600-1.700-4.100-4.700-4.100z"/></svg>`;
const I = { back: 'M15 5l-7 7 7 7', close: 'M6 6l12 12M18 6 6 18', full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', unfull: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', grow: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7', shrink: 'M19 10h-5V5M14 10l6-6M5 14h5v5M10 14l-6 6' };
const isStop = e => e?.name === 'AbortError';
/** a picture the page may read back; cancelled by its signal */
function load(url, signal) {
  return new Promise((ok, no) => { const i = new Image(), stop = () => { i.onload = i.onerror = null; i.src = ''; no(Object.assign(new Error('cancelled'), { name: 'AbortError' })); }; if (signal?.aborted) return stop(); signal?.addEventListener('abort', stop, { once: true }); i.crossOrigin = 'anonymous'; i.decoding = 'async'; i.referrerPolicy = 'strict-origin-when-cross-origin'; i.onload = () => { signal?.removeEventListener('abort', stop); ok(i); }; i.onerror = () => { signal?.removeEventListener('abort', stop); no(new Error('the photo did not load')); }; i.src = url; });
}
export class StreetView {
  constructor(app, { photos } = {}) {
    this.app = app; this.map = app.map; this.photos = photos || new Photos(); this.mode = 'off'; this.cover = new Map(); this.steps = []; this.ahead = new Map(); this.n = 0;
    const css = h('link', { rel: 'stylesheet', href: new URL('./style.css', import.meta.url).href }); document.head.append(css);
    this.btn = h('button', { id: 'b-street', class: 'ic', 'aria-pressed': 'false', 'aria-label': 'Street photos', title: 'Street photos (S). Click, or drag onto the map', html: PERSON(26) }); $('#ctl').prepend(this.btn); this.dragging();
    this.map.on('frame', () => this.frame()); this.map.on('hover', p => this.hover(p.x, p.y)); this.map.on('settled', () => { if (this.cur && !this.named) this.title(); });
    this.watch = new MutationObserver(() => this.sync()); this.watch.observe($('#view'), { childList: true }); this.watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    addEventListener('resize', () => { if (this.mode === 'view') this.layout(); }); addEventListener('keydown', e => this.key(e), true); addEventListener('keyup', e => this.pic?.key?.(e.key, false), true); addEventListener('blur', () => this.sphere?.held.clear()); document.addEventListener('fullscreenchange', () => this.fullIcon()); this.sync();
  }
  get enabled() { return this.app.mode === 'live' || this.app.q?.get('street') === '1'; }
  /** true while a route is being planned or driven */
  get routing() { return !!(this.app.dir?.open || this.app.nav?.on); }
  sync() { const e = this.enabled, r = this.routing, k = `${e}${r}`; if (k === this.sk) return; this.sk = k; this.btn.hidden = !e; this.btn.setAttribute('aria-disabled', String(r)); this.btn.title = r ? 'Street photos are off while directions are open' : 'Street photos (S). Click, or drag onto the map'; if ((r || !e) && this.mode !== 'off') this.off(); }
  refuse() { if (!this.enabled) return true; if (!this.routing) return false; toast('Street photos are off while directions are open. Close directions to use them.', 4500); return true; }
  // ---------- choosing a place
  toggle() { if (this.refuse()) return; if (this.mode === 'off') this.pick(); else this.off(); }
  pick() { this.mode = 'pick'; document.body.classList.add('sv-pick'); this.btn.setAttribute('aria-pressed', 'true'); this.map.canvas.classList.add('aim'); if (this.app.mobile) this.app.sheet('peek'); this.hintKey = ''; this.idle(); this.frame(true); }
  off() {
    const was = this.mode; this.mode = 'off'; this.stop(); this.seek?.abort(); for (const c of this.cover.values()) c.ctl.abort(); this.cover.clear(); this.lines = []; this.drawn = null; this.map.setLine('street', null); this.map.canvas.classList.remove('aim'); this.snap?.remove(); this.snap = null; this.hint?.remove(); this.hint = null; this.btn.setAttribute('aria-pressed', 'false'); document.body.classList.remove('sv-pick');
    if (was !== 'view') return; if (document.fullscreenElement) document.exitFullscreen?.(); this.cur = null; this.steps = []; this.root.hidden = true; this.tool.hidden = true; this.sphere?.clear(); this.flat?.clear(); this.pic = null; this.me?.remove(); this.me = null; document.body.classList.remove('sv-open', 'sv-big'); const m = this.map, c = m.cam, [lon, lat] = this.at; this.app.input.stop(); m.resize(); this.app.pads(); this.app.sheet(this.app.snap || 'peek'); c.x = lon2x(lon); c.y = lat2y(lat); if (this.zoomWas) c.zoom = this.zoomWas; m.clampCam(); c.update(); m.need = m.placeNow = true; if (!this.routing) this.btn.focus({ preventScroll: true });
  }
  say(text, ...acts) { if (!this.hint) document.body.append(this.hint = h('div', { id: 'sv-hint', role: 'status' })); this.hint.replaceChildren(h('div', { class: 'sv-t' }, text), ...acts.filter(Boolean), h('button', { class: 'ic', 'aria-label': 'Close street photos', onclick: () => this.off(), html: P(I.close, 18) })); }
  idle() {
    if (this.mode !== 'pick' || this.busy) return; const low = this.map.cam.zoom < ZMIN, k = this.trouble ? 'x' : low ? 'low' : 'on'; if (k === this.hintKey) return; this.hintKey = k; const who = this.photos.list.map(p => p.name).join(' and '), note = h('small', {}, `Looking for photos sends the map position to ${who}.`);
    if (k === 'x') this.say([h('b', {}, 'Photo coverage did not load'), h('small', {}, 'The photo service is busy or out of reach.')], h('button', { class: 'btn', onclick: () => { this.trouble = false; this.frame(true); } }, 'Try again')); else if (low) this.say([h('b', {}, 'Zoom in to see streets with photos'), note], h('button', { class: 'btn', onclick: () => { const c = this.map.cam; this.app.input.fly({ x: c.x, y: c.y, zoom: 15.2 }); } }, 'Zoom in')); else this.say([h('b', {}, 'Choose a highlighted street'), note]);
  }
  /** map clicks belong to us while choosing or looking */
  click(p) { if (this.mode === 'off') return false; const w = this.map.cam.unproject(p.x, p.y), q = [x2lon(w[0]), y2lat(w[1])], s = snapTo(this.lines || [], q, 26 / this.map.cam.ppm); this.openAt(s ? s.lonlat : q, { radius: this.reach }); return true; }
  get reach() { return Math.min(400, Math.max(30, 30 / this.map.cam.ppm)); }
  hover(x, y) { if (this.mode === 'off' || !this.lines?.length || performance.now() - (this.hp || 0) < 30) return; this.hp = performance.now(); const w = this.map.cam.unproject(x, y), s = snapTo(this.lines, [x2lon(w[0]), y2lat(w[1])], 30 / this.map.cam.ppm); this.ring(s?.lonlat); return s; }
  ring(p) { if (!p) { this.snap?.remove(); this.snap = null; } else if (this.snap) this.snap.move(p); else this.snap = this.app.markers.add(h('span', { class: 'sv-snap' }), p); }
  dragging() {
    const b = this.btn; let s = null, g = null; const end = () => { s = null; g?.remove(); g = null; document.body.classList.remove('sv-carry'); };
    b.addEventListener('pointerdown', e => { if (e.button) return; s = [e.clientX, e.clientY]; b.setPointerCapture(e.pointerId); }); b.addEventListener('pointermove', e => {
      if (!s) return; if (!g) { if (Math.hypot(e.clientX - s[0], e.clientY - s[1]) < 7) return; if (this.refuse()) return end(); if (this.mode === 'off') this.pick(); document.body.append(g = h('div', { class: 'sv-ghost', html: PERSON(40) })); document.body.classList.add('sv-carry'); }
      g.style.transform = `translate(${e.clientX}px,${e.clientY}px) rotate(${Math.max(-18, Math.min(18, e.movementX * 1.6))}deg)`; const r = this.map.canvas.getBoundingClientRect(); this.hover(e.clientX - r.left, e.clientY - r.top); });
    b.addEventListener('pointerup', e => { const had = !!g; end(); if (!had) return; this.dropped = performance.now(); const on = document.elementFromPoint(e.clientX, e.clientY); if (on === this.map.canvas || on?.closest?.('#markers')) { const r = this.map.canvas.getBoundingClientRect(); this.click({ x: e.clientX - r.left, y: e.clientY - r.top }); } else this.off(); });
    b.addEventListener('pointercancel', end); b.addEventListener('click', () => { if (performance.now() - (this.dropped || -1e9) > 120) this.toggle(); });
  }
  /** the best photo near a point. face: look toward the point (when it is a place rather than a street) */
  async openAt(p, { radius = 60, face = false } = {}) {
    if (this.refuse()) return; if (this.mode === 'off') this.pick(); this.seek?.abort(); const ctl = this.seek = new AbortController(), signal = ctl.signal; this.busy = true; this.hintKey = ''; const slow = setTimeout(() => this.say(h('b', {}, 'Looking for photos')), 250), done = () => { clearTimeout(slow); };
    try {
      const L = await this.photos.near(p, radius, { signal }); if (L[0]) { done(); this.busy = false; const d = hav(L[0].lonlat, p); return this.open(L[0], face && d > 5 ? { yaw: bearing(L[0].lonlat, p) } : {}); }
      const N = await this.photos.nearest(p, { signal }); done(); if (!N) this.say([h('b', {}, 'No street photos here'), h('small', {}, 'There are none for about 250 miles around.')]); else this.say([h('b', {}, 'No street photos here'), h('small', {}, `The nearest is ${dist(N.dist)} away.`)], h('button', { class: 'btn hot', onclick: () => this.open(N) }, 'Go there'));
    } catch (e) { done(); if (isStop(e)) return; const s = Math.ceil((e.retryIn || 0) / 1000); this.say([h('b', {}, e.busy ? 'The photo service is busy' : 'The photo service did not answer'), h('small', {}, s ? `It asked us to wait ${s} s.` : 'Check your connection.')], h('button', { class: 'btn', onclick: () => this.openAt(p, { radius, face }) }, 'Try again')); }
    finally { if (this.seek === ctl) { this.seek = null; this.free = true; } }
  }
  // ---------- streets that light up
  frame(now) {
    this.sync(); this.cone(); if (this.mode === 'off') return; const c = this.map.cam, k = `${c.x.toFixed(6)}|${c.y.toFixed(6)}|${c.zoom.toFixed(2)}|${c.w}`; if (k === this.ck && !now) return; if (k !== this.ck && this.busy && this.free) { this.busy = false; this.free = false; this.hintKey = ''; } this.ck = k; clearTimeout(this.ct); this.ct = setTimeout(() => { if (this.mode === 'off') return; this.idle(); this.coverage(); }, now ? 0 : 200);
  }
  wanted() {
    const c = this.map.cam, z = 15, n = 2 ** z; if (c.zoom < ZMIN) return []; const F = c.footprint(), mx = c.w * .8 / c.ws + c.h * .5 / c.ws, my = c.h * .8 / c.ws + c.w * .3 / c.ws, X = F.map(p => p[0]), Y = F.map(p => p[1]), x0 = Math.max(Math.min(...X), c.x - mx), x1 = Math.min(Math.max(...X), c.x + mx), y0 = Math.max(Math.min(...Y), c.y - my), y1 = Math.min(Math.max(...Y), c.y + my), mid = c.unproject(c.ox, c.oy), o = [];
    for (let y = Math.floor(y0 * n); y <= Math.floor(y1 * n); y++) for (let x = Math.floor(x0 * n); x <= Math.floor(x1 * n); x++) o.push({ z, x: (x + n) % n, y, d: Math.hypot((x + .5) / n - mid[0], (y + .5) / n - mid[1]) }); return o.sort((a, b) => a.d - b.d).slice(0, 28);
  }
  coverage() {
    const W = this.wanted(), want = new Set(W.map(t => `${t.x}/${t.y}`)); for (const [k, c] of this.cover) if (!want.has(k)) { c.ctl.abort(); this.cover.delete(k); }
    for (const t of W) { const k = `${t.x}/${t.y}`; if (this.cover.has(k)) continue; const ctl = new AbortController(), c = { ctl }; this.cover.set(k, c); this.photos.coverage(t, { signal: ctl.signal }).then(v => { c.v = v; this.trouble = false; this.lay(); }, e => { if (isStop(e) || this.cover.get(k) !== c) return; this.cover.delete(k); this.trouble = true; this.idle(); }); } this.lay();
  }
  lay() { if (this.layT) return; this.layT = setTimeout(() => { this.layT = 0; this.draw(); }, 40); }
  draw() {
    if (this.mode === 'off') return; const S = new Set(), Q = new Set(); for (const c of this.cover.values()) { c.v?.lines.forEach(l => S.add(l)); c.v?.points.forEach(p => Q.add(p)); } if (S.size + Q.size === this.drawn && this.drawnN === this.cover.size) return; this.drawn = S.size + Q.size; this.drawnN = this.cover.size; this.lines = [...S, ...[...Q].map(p => ({ pts: [p.lonlat] }))];
    if (!this.lines.length) return this.map.setLine('street', null); const a = [], o = this.lines[0].pts[0], ox = lon2x(o[0]), oy = lat2y(o[1]), w = p => [(lon2x(p[0]) - ox) / OVU, (lat2y(p[1]) - oy) / OVU]; for (const l of this.lines) { let q = w(l.pts[0]); if (l.pts.length === 1) a.push(...q, ...q, L.reach0, 0, 0, 0); for (let i = 1; i < l.pts.length; i++) { const r = w(l.pts[i]); a.push(...q, ...r, L.reach0, 0, 0, 0); q = r; } } this.map.setLine('street', new Float32Array(a), { ox, oy, order: 3, alpha: .85 });
  }
  // ---------- the viewer
  build() {
    const b = (n, t, f, x = '') => h('button', { class: 'ic ' + x, 'aria-label': t, title: t, onclick: f, html: P(I[n]) });
    this.root = h('section', { id: 'sv', 'aria-label': 'Street photo', hidden: true }, this.stage = h('div', { class: 'sv-stage', tabindex: '0', role: 'img', 'aria-label': 'Street photo' }), this.wait = h('div', { class: 'sv-wait', hidden: true }), this.note = h('div', { class: 'sv-note', role: 'alert', hidden: true }),
      h('header', { class: 'sv-head' }, b('back', 'Close street photos (Esc)', () => this.off()), h('div', {}, this.elT = h('h2', {}), this.elD = h('p', { class: 'num' }))),
      h('div', { class: 'sv-side' }, this.bFull = b('full', 'Full screen', () => this.full()), h('span', { class: 'pair' }, b('plus', 'Zoom in', () => this.pic?.zoomBy(1)), b('minus', 'Zoom out', () => this.pic?.zoomBy(-1)))),
      h('div', { class: 'sv-ring' }, this.floor = h('div', { class: 'sv-floor' })), this.credit = h('footer', { class: 'sv-credit' }), this.live = h('p', { class: 'sv-live', 'aria-live': 'polite' })); this.bFull.hidden = !document.documentElement.requestFullscreen;
    this.tool = h('div', { id: 'sv-map', hidden: true }, this.bBig = b('grow', 'Bigger map', () => { document.body.classList.toggle('sv-big'); this.layout(); })); document.body.append(this.root, this.tool);
    this.flat = new Flat({ onview: () => this.turned(), onsharp: () => this.sharpFlat() }); this.flat.el.hidden = true; this.stage.append(this.flat.el); try { this.sphere = new Sphere({ onview: () => this.turned(), onidle: () => this.sharpen() }); this.sphere.el.hidden = true; this.stage.append(this.sphere.el); } catch { this.sphere = null; }
  }
  /** cancel everything asked for the photo on screen */
  stop() { this.ctl?.abort(); this.ctl = null; clearTimeout(this.pre); }
  async open(what, { yaw } = {}) {
    if (this.refuse()) return; if (!this.root) this.build(); this.stop(); const ctl = this.ctl = new AbortController(), signal = ctl.signal, first = this.mode !== 'view', id = this.n + 1; this.n = id;
    if (first) { this.mode = 'view'; this.zoomWas = Math.max(ZMIN, this.map.cam.zoom); this.at = what.lonlat; this.hint?.remove(); this.hint = null; this.root.hidden = this.tool.hidden = false; document.body.classList.remove('sv-pick'); document.body.classList.add('sv-open'); this.layout(true); this.stage.focus({ preventScroll: true }); } this.hint?.remove(); this.hint = null; this.hintKey = 'view'; this.ring(null); this.note.hidden = true; const slow = setTimeout(() => this.wait.hidden = false, 200);
    const settle = () => { clearTimeout(slow); if (this.n === id) this.wait.hidden = true; };
    try {
      const im = typeof what === 'string' || !what.thumb ? await this.photos.image(what.id || what, { signal }) : what, pano = im.pano && !!this.sphere, small = await this.get(im.thumb, signal); this.cur = im; this.at = im.lonlat; this.steps = pickSteps(im, [], im.links); this.drawSteps(); const az = im.heading ?? 0;
      this.flat.el.hidden = pano; if (this.sphere) this.sphere.el.hidden = !pano; this.pic = pano ? this.sphere : this.flat;
      if (pano) { this.flat.clear(); this.sphere.yaw = norm(yaw ?? az); if (first) { this.sphere.pitch = 0; this.sphere.fov = this.app.mobile ? 80 : 90; } this.sphere.show(small, az); } else { this.sphere?.clear(); this.flat.show(small); }
      this.title(); this.credits(); this.place(first); this.turned(); settle(); const said = `${im.pano ? '360-degree photo' : 'Photo'}${this.named ? ', ' + this.named : ''}, ${photoDate(im.date) || 'undated'}, by ${im.author}`; this.stage.setAttribute('aria-label', said); this.live.textContent = said;
      const near = this.photos.neighbours(im, { signal }).then(S => { if (this.n === id) { this.steps = S; this.drawSteps(); } }, () => { });
      const big = await this.get(im.sd, signal).catch(e => { if (isStop(e)) throw e; return null; }); if (this.n !== id) return; if (big) { if (pano) this.sphere.show(big, az, { fresh: false }); else this.flat.show(big, { fresh: false }); this.sd = id; } else toast('Only the small version of this photo loaded.'); await near; if (this.n === id) this.pre = setTimeout(() => this.preload(signal), 350);
    } catch (e) { settle(); if (isStop(e) || this.n !== id) return; this.note.hidden = false; this.note.replaceChildren(h('b', {}, e.busy ? 'The photo service is busy' : 'This photo did not load'), h('button', { class: 'btn', onclick: () => this.open(what, { yaw }) }, 'Try again')); }
  }
  /** a picture, taken from the one that was loaded ahead when it is that one */
  get(url, signal) { const p = this.ahead.get(url); this.ahead.delete(url); return p ? p.catch(() => load(url, signal)) : load(url, signal); }
  /** only the photo one step on in the direction looked at */
  async preload(signal) {
    const s = stepToward(this.steps, this.yaw, 60); if (!s || navigator.connection?.saveData) return; try { const im = await this.photos.image(s.id, { signal, pri: 5 }); if (this.preId === im.id || signal.aborted) return; this.preId = im.id; this.ahead.clear(); const t = load(im.thumb, signal); t.catch(() => { }); this.ahead.set(im.thumb, t); await t; const b = load(im.sd, signal); b.catch(() => { }); this.ahead.set(im.sd, b); await b; } catch { this.preId = null; }
  }
  /** the original file of a flat photo, asked for once the zoom needs it */
  sharpFlat() { const im = this.cur, id = this.n; if (!im?.hd || im.hd === im.sd) return; load(im.hd, this.ctl?.signal).then(i => { if (this.n === id && this.pic === this.flat) this.flat.show(i, { fresh: false }); }, () => { }); }
  /** sharp tiles for the part in view, once the view rests */
  async sharpen() {
    const S = this.sphere, im = this.cur, id = this.n; if (this.pic !== S || !im?.tiles || this.sd !== id || navigator.connection?.saveData) return; const { url, cols, rows } = im.tiles, mark = this.sharpN = (this.sharpN || 0) + 1, Q = tilesInView(S.view, cols, rows).filter(k => !S.touch(k)).slice(0, 24), signal = this.ctl?.signal;
    const work = async () => { while (Q.length && this.sharpN === mark && this.n === id) { const k = Q.shift(), [x, y] = k.split('_'); try { const i = await load(url.replace('{TileCol}', x).replace('{TileRow}', y), signal); if (this.n === id) S.addSharp(k, cols, rows, i); } catch { if (signal?.aborted) return; Q.length = 0; } } }; await Promise.all([work(), work(), work(), work()]);
  }
  title() { const im = this.cur; if (!im) return; const W = this.app.world, w = W && (W.nameAt.call({ *labels() { for (const l of W.labels()) if (l[0].k === 'road') yield l; } }, im.lonlat) || W.nameAt(im.lonlat)), n = w ? (w.poi ? 'Near ' : '') + short(w.near) : ''; this.named = n; this.elT.textContent = n || 'Street photo'; this.elD.textContent = [photoDate(im.date) || 'Date unknown', im.pano ? '360°' : ''].filter(Boolean).join(', '); }
  credits() {
    const im = this.cur, a = (t, u, c) => h('a', { href: u, target: '_blank', rel: 'noopener', class: c }, t); this.credit.replaceChildren(h('span', {}, 'Photo: ', h('b', {}, im.author)), a(im.licence.name, im.licence.url), a(im.provider, im.link, 'sv-by')); this.credit.title = `See or report this photo on ${im.provider}${im.host ? ` (${im.host})` : ''}`;
  }
  /** compass direction looked at */
  get yaw() { if (this.pic === this.sphere && this.sphere) return this.sphere.yaw; const f = this.cur?.fov || 62; return norm((this.cur?.heading ?? 0) + (this.flat ? this.flat.window.mid * f : 0)); }
  get spread() { return this.pic === this.sphere && this.sphere ? this.sphere.hfov : (this.cur?.fov || 62) * (this.flat?.window.part || 1); }
  turned() { const y = this.yaw; if (this.floor) { this.floor.style.setProperty('--yaw', `${-y}deg`); } this.cone(); }
  drawSteps() {
    const rel = b => { const d = turn(this.yaw, b); return Math.abs(d) < 45 ? 'ahead' : Math.abs(d) > 135 ? 'back' : d < 0 ? 'left' : 'right'; }; this.floor.replaceChildren(...this.steps.map(s => h('button', { class: 'sv-step', style: `--b:${s.bearing.toFixed(1)}deg`, 'aria-label': `Step ${rel(s.bearing)}, ${dist(s.dist)}`, title: dist(s.dist), onclick: () => this.step(s), html: '<svg width="62" height="46" viewBox="0 0 62 46" aria-hidden="true"><path d="M8 34 31 11l23 23" fill="none" stroke="#1b1430" stroke-opacity=".72" stroke-width="15" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 34 31 11l23 23" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/></svg>' })));
  }
  /** one step on: a 360-degree view keeps looking the same way */
  step(s) { if (s) this.open(s.id, this.pic === this.sphere ? { yaw: this.yaw } : {}); }
  go(dir) { this.step(stepToward(this.steps, norm(this.yaw + dir), 80)); }
  // ---------- map in step with the photo
  place(first) {
    const im = this.cur, A = this.app; if (!this.me) { const el = h('button', { class: 'sv-me', 'aria-label': 'You are here. Drag to another street.', html: `<svg class="sv-cone" width="150" height="150" viewBox="-75 -75 150 150" aria-hidden="true"><defs><radialGradient id="sv-g" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="72"><stop offset=".12" stop-color="currentColor" stop-opacity=".75"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></radialGradient></defs><path fill="url(#sv-g)"/></svg><span class="sv-dot">${PERSON(20)}</span>` }); this.me = A.markers.add(el, im.lonlat, { ondrag: p => { const s = snapTo(this.lines || [], p, 30 / this.map.cam.ppm); this.ring(s?.lonlat); }, ondrop: async p => { const s = snapTo(this.lines || [], p, 30 / this.map.cam.ppm); this.ring(null); await this.moveTo(s ? s.lonlat : p); } }); } else this.me.move(im.lonlat);
    const w = { x: lon2x(im.lonlat[0]), y: lat2y(im.lonlat[1]) }; if (!first) A.input.ease(w, still() ? 1 : 380); this.cone();
  }
  async moveTo(p) { await this.openAt(p, { radius: this.reach }); }
  cone() { const me = this.me; if (!me) return; const f = Math.min(150, Math.max(12, this.spread)) / 2 * Math.PI / 180, k = f.toFixed(2); if (k !== this.fk) { this.fk = k; const x = Math.sin(f) * 72, y = -Math.cos(f) * 72; me.el.querySelector('.sv-cone path').setAttribute('d', `M0 0L${-x} ${y}A72 72 0 0 1 ${x} ${y}Z`); } const c = me.el.querySelector('.sv-cone'); c.style.transform = `rotate(${(this.yaw - this.map.cam.bearing).toFixed(1)}deg)`; }
  /** the map moves into its own small frame (CSS) and gets no padding there */
  layout(first) { const m = this.map, c = m.cam; c.pad = { l: 0, r: 0, t: 0, b: 0 }; const big = document.body.classList.contains('sv-big'), t = big ? 'Smaller map' : 'Bigger map'; this.bBig.innerHTML = P(I[big ? 'shrink' : 'grow'], 19); this.bBig.title = t; this.bBig.setAttribute('aria-label', t); this.app.input.stop(); m.resize(); if (this.at) { c.x = lon2x(this.at[0]); c.y = lat2y(this.at[1]); } if (first) { c.zoom = 16.4; c.pitch = 0; } m.clampCam(); c.update(); m.need = m.placeNow = true; this.sphere?.draw(); }
  full() { const d = document; if (d.fullscreenElement) d.exitFullscreen(); else d.documentElement.requestFullscreen?.().catch(() => toast('Your browser does not allow full screen here.')); }
  fullIcon() { if (!this.bFull) return; const on = !!document.fullscreenElement; this.bFull.innerHTML = P(I[on ? 'unfull' : 'full']); this.bFull.title = on ? 'Leave full screen' : 'Full screen'; this.bFull.setAttribute('aria-label', this.bFull.title); }
  key(e) {
    const t = e.target, typing = /INPUT|SELECT|TEXTAREA/.test(t.tagName); if (e.metaKey || e.ctrlKey || e.altKey) return; const eat = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (this.mode === 'off') { if ((e.key === 's' || e.key === 'S') && !typing && this.enabled && !this.app.nav?.on) { eat(); this.toggle(); } return; } if (e.key === 'Escape') { eat(); if (!document.fullscreenElement) this.off(); return; } if (this.mode !== 'view') { if ((e.key === 's' || e.key === 'S') && !typing) { eat(); this.off(); } return; }
    if (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ') return; const k = e.key; if (t === this.map.canvas && /^Arrow|^[-+=_0]$/.test(k)) return; if (this.pic?.key(k, true)) return eat(); if (k === 'ArrowUp') { eat(); if (!e.repeat) this.go(0); } else if (k === 'ArrowDown') { eat(); if (!e.repeat) this.go(180); } else if (k === 'ArrowLeft') { eat(); if (!e.repeat) this.go(-90); } else if (k === 'ArrowRight') { eat(); if (!e.repeat) this.go(90); } else if (k === '+' || k === '=') { eat(); this.pic?.zoomBy(1); } else if (k === '-' || k === '_') { eat(); this.pic?.zoomBy(-1); } else if (k.length === 1) { eat(); if (k === 'f') this.full(); }
  }
}
