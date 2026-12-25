// Search box behaviour shared by the main box and the direction fields: instant suggestions, keyboard, highlighting.
import { h, $, badge, iconFor, marked, dist, hav, short, ic, store } from './util.js';
export class SearchUI {
  constructor(app) { this.app = app; this.box = $('#sugg'); this.home = this.box.parentNode; this.items = []; this.i = -1; this.stats = []; document.addEventListener('pointerdown', e => { if (!this.box.contains(e.target) && e.target !== this.inp) this.close(); }); }
  icon(r) { return r.kind === 'poi' ? iconFor(r.cat, r.icon) : r.kind === 'address' ? 'home' : r.kind === 'street' || r.kind === 'intersection' ? 'route' : 'city'; }
  near() { const c = this.app.map.cam; return c.lngLat; }
  bind(inp, pick, enter) {
    inp.addEventListener('input', () => this.type(inp, pick)); inp.addEventListener('focus', () => { if (inp.value.trim() && inp !== $('#q')) return; this.type(inp, pick); });
    inp.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!this.items.length) return; e.preventDefault(); const n = this.items.length; this.mark(this.i < 0 ? (e.key === 'ArrowDown' ? 0 : n - 1) : (this.i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n); }
      else if (e.key === 'Enter') { e.preventDefault(); if (this.i >= 0) this.take(this.i); else if (enter && inp.value.trim()) enter(inp.value.trim()); else this.first(inp, pick); }
      else if (e.key === 'Escape') { if (!this.box.hidden) { e.stopPropagation(); this.close(); } }
    });
  }
  async first(inp, pick) { const r = await this.query(inp.value.trim(), 1); if (r?.[0]) { this.close(); pick(this.app.toPlace(r[0])); } }
  async query(q, limit) { const o = await this.app.brain.call('search', { q, near: this.near(), limit }); return o.r; }
  async type(inp, pick) {
    this.inp = inp; this.pick = pick; const q = inp.value.trim(), main = inp === $('#q'); if (main) $('#clear').hidden = !inp.value;
    if (!q) { this.app.brain.drop('sugg'); const rec = store.get('recent', []).slice(0, 5); if (main || !rec.length) { this.close(); return; } this.render(rec, ''); return; }
    if (!this.app.searchReady) { this.place(); this.box.replaceChildren(h('p', { class: 'note' }, 'Search is still loading. Results appear here in a moment.')); this.box.hidden = false; this.app.onSearch = () => { if (document.activeElement === inp) this.type(inp, pick); }; return; }
    const t = performance.now(), o = await this.app.brain.latest('sugg', 'search', { q, near: this.near(), limit: 5 }); if (!o) return; this.stats.push(performance.now() - t); this.render(o.r.slice(0, 5), q); // undefined = a newer keystroke already asked
  }
  place() { const s = this.inp.closest('.stop'); if (s) s.after(this.box); else if (this.box.parentNode !== this.home) $('#top').after(this.box); }
  render(list, q) {
    this.place(); this.items = list; this.i = -1; const at = this.near(); this.app.sheet?.('full');
    this.box.replaceChildren(...list.map((r, i) => h('div', { class: 'row', role: 'option', id: 'opt' + i, 'aria-selected': 'false', onpointerdown: e => e.preventDefault(), onclick: () => this.take(i) }, badge(this.icon(r), this.app.dark, 19), h('span', {}, h('b', {}, marked(short(r.title), q)), h('small', {}, marked(short(r.subtitle || ''), q), r.precision && r.precision !== 'rooftop' && r.kind === 'address' ? `${r.subtitle ? ', ' : ''}${this.app.precision(r.precision)}` : null)), r.lonlat && h('span', { class: 'd num' }, dist(hav(at, r.lonlat))))));
    if (!list.length) this.box.append(h('p', { class: 'empty' }, h('b', {}, `Nothing matches “${q}”`), 'Check the spelling, or try a street, a place name or a category. The map covers Miami and Miami Beach.'));
    this.box.hidden = false; this.inp.setAttribute('aria-expanded', 'true');
  }
  mark(i) { this.i = i;[...this.box.children].forEach((c, k) => { c.setAttribute('aria-selected', String(k === i)); if (k === i) c.scrollIntoView({ block: 'nearest' }); }); this.inp.setAttribute('aria-activedescendant', 'opt' + i); }
  take(i) { const r = this.items[i]; this.close(); this.app.brain.drop('sugg'); this.inp.blur(); const p = this.app.toPlace(r); const rec = store.get('recent', []).filter(x => x.title !== r.title); rec.unshift({ kind: r.kind, title: r.title, subtitle: r.subtitle, lonlat: r.lonlat, cat: r.cat, id: r.id }); store.set('recent', rec.slice(0, 8)); this.pick(p); }
  close() { this.box.hidden = true; this.items = []; this.i = -1; this.inp?.setAttribute('aria-expanded', 'false'); this.inp?.removeAttribute('aria-activedescendant'); }
}
