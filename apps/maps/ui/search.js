// Search box behaviour shared by the main box and the direction fields: instant suggestions, keyboard, highlighting.
import { h, $, badge, iconFor, marked, dist, hav, short, ic, store, coords } from './util.js';
import { parsePoint, PAUSE } from '../world.js';
export class SearchUI {
  constructor(app) { this.app = app; this.box = $('#sugg'); this.home = this.box.parentNode; this.items = []; this.i = -1; this.stats = []; document.addEventListener('pointerdown', e => { if (!this.box.contains(e.target) && e.target !== this.inp) this.close(); }); }
  icon(r) { return r.kind === 'poi' ? iconFor(r.cat, r.icon) : r.kind === 'address' ? 'home' : r.kind === 'street' || r.kind === 'intersection' ? 'route' : r.kind === 'point' ? 'pin' : 'city'; }
  near() { const c = this.app.map.cam; return c.lngLat; }
  bind(inp, pick, enter) {
    inp.addEventListener('input', () => this.type(inp, pick)); inp.addEventListener('focus', () => { if (inp.value.trim() && inp !== $('#q')) return; this.type(inp, pick); });
    inp.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!this.items.length) return; e.preventDefault(); const n = this.items.length; this.mark(this.i < 0 ? (e.key === 'ArrowDown' ? 0 : n - 1) : (this.i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n); }
      else if (e.key === 'Enter') { e.preventDefault(); if (this.i >= 0) this.take(this.i); else if (enter && inp.value.trim()) enter(inp.value.trim()); else this.first(inp, pick); }
      else if (e.key === 'Escape') { if (!this.box.hidden) { e.stopPropagation(); this.close(); } }
    });
  }
  async first(inp, pick) { let r; try { r = await this.query(inp.value.trim(), 1); } catch { this.wide(inp.value.trim(), true); return; } if (r?.[0]) { this.close(); pick(this.app.toPlace(r[0])); } }
  /** a full answer: Miami's own index when the map is there, otherwise the world */
  async query(q, limit, everywhere) {
    const A = this.app, pt = parsePoint(q); if (pt) return [this.point(pt)]; if (A.inMiami && !everywhere) { await A.waitSearch(); return (await A.brain.call('search', { q, near: this.near(), limit })).r; }
    this.stopRemote(); const W = A.world, at = this.near(), mine = W.merge(await W.listed(q, at, limit), W.onMap(q, at, limit), limit); if (!W.live) return mine; try { return W.merge(await W.remote(q, at, Math.max(limit, 8)), mine, limit); } catch (e) { if (mine.length) return Object.assign(mine, { about: 'The world search did not answer. These are names on the map in view.' }); throw e; }
  }
  point(p) { return { kind: 'point', title: coords(p), subtitle: 'Coordinates', lonlat: p, dropped: true }; }
  stopRemote() { clearTimeout(this.timer); this.ctl?.abort(); this.ctl = null; }
  /** outside Miami: names on the map at once, the search service after a pause in typing */
  async wide(q, everywhere) {
    const A = this.app, W = A.world, at = this.near(), n = this.turn, live = W.live, mine = W.merge(await W.listed(q, at, 5), W.onMap(q, at, 5), 5); if (n !== this.turn) return; const ask = live && [...q].length >= 3;
    const told = 'What you type here is sent to photon.komoot.io, a public OpenStreetMap search.', own = 'This page has no connection to a world search. It finds names on its own map only.';
    this.render(mine, q, { note: live ? told : own, busy: ask && 'Searching the world', short: live && !ask }); if (!ask) return;
    this.timer = setTimeout(async () => { const ctl = this.ctl = new AbortController(); let r, bad = false, note = told; try { r = await W.remote(q, at, 8, ctl.signal); } catch (e) { if (n !== this.turn || ctl.signal.aborted) return; r = []; bad = true; note = e.busy ? 'The world search is busy. These are names on the map in view.' : 'The world search did not answer. These are names on the map in view.'; } if (n === this.turn) this.render(W.merge(r, mine, 6), q, { note, bad }); }, everywhere ? 0 : PAUSE);
  }
  async type(inp, pick) {
    this.inp = inp; this.pick = pick; this.turn = (this.turn || 0) + 1; this.stopRemote(); const q = inp.value.trim(), main = inp === $('#q'); if (main) $('#clear').hidden = !inp.value;
    if (!q) { this.app.brain.drop('sugg'); const rec = store.get('recent', []).slice(0, 5); if (main || !rec.length) { this.close(); return; } this.render(rec, ''); return; }
    const pt = parsePoint(q); if (pt) { this.app.brain.drop('sugg'); this.render([this.point(pt)], ''); return; }
    if (!this.app.inMiami) { this.app.brain.drop('sugg'); return this.wide(q); }
    if (!this.app.searchReady) { this.place(); this.box.replaceChildren(h('p', { class: 'note' }, 'Search is still loading. Results appear here in a moment.')); this.box.hidden = false; this.app.onSearch = () => { if (document.activeElement === inp) this.type(inp, pick); }; return; }
    const t = performance.now(), o = await this.app.brain.latest('sugg', 'search', { q, near: this.near(), limit: 5 }); if (!o) return; this.stats.push(performance.now() - t); this.render(o.r.slice(0, 5), q, { world: this.app.world.live }); // undefined = a newer keystroke already asked
  }
  place() { const s = this.inp.closest('.stop'); if (s) s.after(this.box); else if (this.box.parentNode !== this.home) $('#top').after(this.box); }
  render(list, q, { note, busy, world, short: few, bad } = {}) {
    this.place(); this.items = list; this.i = -1; const at = this.near(); this.app.sheet?.('full');
    this.box.replaceChildren(...list.map((r, i) => h('div', { class: 'row', role: 'option', id: 'opt' + i, 'aria-selected': 'false', onpointerdown: e => e.preventDefault(), onclick: () => this.take(i) }, badge(this.icon(r), this.app.dark, 19), h('span', {}, h('b', {}, marked(short(r.title), q)), h('small', {}, marked(short(r.subtitle || ''), q), r.precision && r.precision !== 'rooftop' && r.kind === 'address' ? `${r.subtitle ? ', ' : ''}${this.app.precision(r.precision)}` : null)), r.lonlat && h('span', { class: 'd num' }, dist(hav(at, r.lonlat))))));
    if (busy) this.box.append(h('p', { class: 'note', role: 'presentation' }, busy)); else if (few && !list.length) this.box.append(h('p', { class: 'note' }, 'Type at least three letters.')); else if (!list.length) this.box.append(h('p', { class: 'empty' }, h('b', {}, bad ? `“${q}” is not on the map in view` : `Nothing matches “${q}”`), bad ? '' : world ? 'This looked in Miami only.' : 'Check the spelling, or add the city.'));
    if (world) this.box.append(h('button', { class: 'row', id: 'wide', onpointerdown: e => e.preventDefault(), onclick: () => { this.turn++; this.wide(q, true); } }, badge('city', this.app.dark, 19), h('span', {}, h('b', {}, `Search the world for “${q}”`), h('small', {}, 'Sends this text to photon.komoot.io'))));
    if (bad && !list.length) note = note.replace(/ These are names.*/, ' Try again in a moment.');
    if (note) this.box.append(h('p', { class: 'note', id: 'sent' }, note));
    this.box.hidden = false; this.inp.setAttribute('aria-expanded', 'true');
  }
  mark(i) { this.i = i;[...this.box.querySelectorAll('[role=option]')].forEach((c, k) => { c.setAttribute('aria-selected', String(k === i)); if (k === i) c.scrollIntoView({ block: 'nearest' }); }); this.inp.setAttribute('aria-activedescendant', 'opt' + i); }
  take(i) { const r = this.items[i]; this.turn++; this.stopRemote(); this.close(); this.app.brain.drop('sugg'); this.inp.blur(); const p = this.app.toPlace(r); const rec = store.get('recent', []).filter(x => x.title !== r.title); rec.unshift({ kind: r.kind, extent: r.extent, dropped: r.dropped, title: r.title, subtitle: r.subtitle, lonlat: r.lonlat, cat: r.cat, id: r.id }); store.set('recent', rec.slice(0, 8)); this.pick(p); }
  close() { this.box.hidden = true; this.items = []; this.i = -1; this.inp?.setAttribute('aria-expanded', 'false'); this.inp?.removeAttribute('aria-activedescendant'); }
}
