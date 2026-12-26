// Heads-up display. Takes a plain view model (see main.js: model()) and touches the DOM only where a value changed.
import { h, icon, money, KEY, shortStreet } from './dom.js';
import { settings } from './settings.js';
import { Minimap } from './minimap.js';
import { turnIcon, fmtDist } from './nav.js';

const FLAGS = [['face', 'face', 'your face'], ['outfit', 'shirt', 'your clothes'], ['vehicle', 'car', 'your car'], ['weapon', 'pistol', 'your weapon'], ['partner', 'partner', 'your partner'], ['cctv', 'cctv', 'a camera recording']];
const PAD = { enter: 'Y', interact: 'D-pad →', attack: 'RT', aim: 'LT', jump: 'X', sprint: 'A', phone: 'D-pad ↑', map: 'View', wheel: 'LB', switchChar: 'D-pad ↓', horn: 'L3', radio: 'D-pad ←', forward: 'RT', back: 'LT', camera: 'R3', lookBack: 'B' };

export class Hud {
  constructor(root) {
    this.root = root; this.c = {}; // cache of last written values
    this.mm = h('canvas', { role: 'img', 'aria-label': 'Minimap' }); this.map = new Minimap(this.mm);
    this.lamps = Array.from({ length: 6 }, () => h('i'));
    this.flagEls = FLAGS.map(([k, ic, t]) => h('span', { title: t, 'data-k': k }, icon(ic)));
    const $ = this.e = {};
    this.el = h('div', { class: 'hud' },
      $.hurt = h('div', { class: 'hurt' }),
      $.obj = h('div', { class: 'obj shade nog', hidden: true }, $.objT = h('h2'), $.objP = h('p', { role: 'status' }), $.objM = h('div', { class: 'tm num' })),
      $.topr = h('div', { class: 'topr' },
        $.cash = h('div', { class: 'cash num shade' }, $.cashV = h('span'), $.cashD = h('small', { hidden: true })),
        $.gun = h('div', { class: 'gun shade num' }, $.gunN = h('span'), $.gunI = h('span')),
        $.pur = h('div', { class: 'pursuit', hidden: true, role: 'status' }, h('div', { class: 'lamps' }, this.lamps), $.pst = h('div', { class: 'pstate shade' }), $.ptm = h('div', { class: 'ptime', hidden: true }, $.pti = h('i')), $.kn = h('div', { class: 'known' }, this.flagEls))),
      $.chart = h('div', { class: 'chart' },
        $.guide = h('div', { class: 'guide', hidden: true }, $.gI = h('span'), h('div', {}, $.gD = h('b'), $.gN = h('span'))),
        h('div', { class: 'mm' }, this.mm, $.place = h('div', { class: 'place' }, $.st = h('div', { class: 'st' }), $.hd = h('div', { class: 'hd' }))), $.vit = h('div', { class: 'vit' }, h('div', { class: 'hp', role: 'meter', 'aria-label': 'Health' }, $.hp = h('i')), $.arB = h('div', { class: 'ar', role: 'meter', 'aria-label': 'Armor' }, $.ar = h('i'))),
        ),
      $.speed = h('div', { class: 'speed shade', hidden: true }, h('div', {}, $.sv = h('span', { class: 'v num' }), $.su = h('span', { class: 'u' })), $.tach = h('div', { class: 'tach' }, $.ti = h('i')), $.sn = h('div', { class: 'n' })),
      $.low = h('div', { class: 'low' }, $.prompt = h('div', { class: 'prompt', hidden: true }), $.sub = h('div', { class: 'sub', hidden: true })),
      $.cross = h('div', { class: 'cross', hidden: true }, h('i'), h('i'), h('i'), h('i'), h('span', { class: 'hit' }, icon('close'))),
      $.coach = h('div', { class: 'coach', hidden: true }),
      $.toast = h('div', { class: 'toast', role: 'status', style: 'opacity:0' }),
      $.result = h('div', { class: 'result', hidden: true, role: 'alert' }));
    root.append(this.el); this.toasts = []; this.cashShown = null; this.mapT = 0; this.hurtV = 0; this.subs = [];
  }
  set(k, v, f) { if (this.c[k] !== v) { this.c[k] = v; f(v); } }
  show(e, on) { this.set('v_' + e, on, v => { this.e[e].hidden = !v; }); }
  text(e, t) { this.set('t_' + e, t, v => { this.e[e].textContent = v; }); }
  scaleX(e, v) { v = Math.round(Math.max(0, Math.min(1, v)) * 200) / 200; this.set('s_' + e, v, x => { this.e[e].style.transform = `scaleX(${x})`; }); }
  key(act, dev) { return dev === 'pad' ? PAD[act] || act : act === 'aim' ? 'Right mouse' : KEY((settings.keys[act] || ['?'])[0]); }
  toast(t, ms = 3200) { if (this.toasts.at(-1)?.t === t) return; this.toasts.push({ t, ms }); if (this.toasts.length > 4) this.toasts.splice(1, 1); }
  say(who, text, dur) { this.subs.push({ who, text, dur: dur || Math.max(1.8, 0.9 + text.length * 0.055) }); if (this.subs.length > 6) this.subs.shift(); }
  clearSay() { this.subs.length = 0; }
  hurt(v) { this.hurtV = Math.min(1, this.hurtV + v); }
  hit() { this.e.cross.classList.add('hit'); clearTimeout(this.hitT); this.hitT = setTimeout(() => this.e.cross.classList.remove('hit'), 130); }
  result(kind, title, text) { const r = this.e.result; if (!title) { r.hidden = true; return; } r.className = 'result ' + kind; r.replaceChildren(h('h2', {}, title), text ? h('p', {}, text) : ''); r.hidden = false; }
  coach(list, dev) { const id = list ? JSON.stringify(list) + dev : ''; this.set('coach', id, () => { this.e.coach.hidden = !list; this.clear = 1; if (list) this.e.coach.replaceChildren(...list.map(([keys, t]) => h('span', {}, keys.map(k => h('kbd', {}, k.startsWith('=') ? k.slice(1) : this.key(k, dev))), t))); }); }

  update(v, dt) {
    const e = this.e;
    // vitals
    this.scaleX('hp', v.health); this.scaleX('ar', v.armor); this.set('arB', v.armor > 0.01, on => { e.arB.style.visibility = on ? '' : 'hidden'; }); this.set('low', v.health < 0.28, on => e.vit.classList.toggle('low', on));
    // money ticks towards the new value and shows the difference
    if (this.cashShown == null) this.cashShown = this.cashTo = v.money;
    if (v.money !== this.cashTo) { const d = v.money - this.cashTo; this.cashDiff = (this.cashDiff || 0) + d; this.cashTo = v.money; this.cashT = 3.2; e.cashD.textContent = (this.cashDiff > 0 ? '+' : '') + money(this.cashDiff); e.cashD.className = this.cashDiff > 0 ? 'up' : 'down'; e.cashD.hidden = false; }
    if (this.cashT > 0 && (this.cashT -= dt) <= 0) { e.cashD.hidden = true; this.cashDiff = 0; }
    this.cashShown = Math.abs(this.cashTo - this.cashShown) < 1 ? this.cashTo : this.cashShown + (this.cashTo - this.cashShown) * (1 - Math.exp(-7 * dt)); this.text('cashV', money(this.cashShown));
    // weapon
    this.show('gun', !v.inCar && !!v.weapon && v.weapon.name !== 'Hands'); if (v.weapon) { this.set('gunIc', v.weapon.icon, x => e.gunI.replaceChildren(icon(x))); this.text('gunN', v.weapon.mag != null ? `${v.weapon.mag} / ${v.weapon.ammo}` : v.weapon.name); }
    // pursuit
    const w = v.wanted; this.show('pur', !!w.show); this.set('pl', w.level, n => this.lamps.forEach((l, i) => l.classList.toggle('on', i < n))); this.set('ps', w.style, s => { e.pur.dataset.s = s; e.chart.classList.toggle('seen', s === 'seen'); e.chart.classList.toggle('search', s === 'search'); });
    this.text('pst', w.label || ''); this.show('ptm', w.timer != null); if (w.timer != null) this.scaleX('pti', w.timer);
    this.set('kn', FLAGS.map(f => w.known?.[f[0]] ? 1 : 0).join(''), s => { this.flagEls.forEach((el, i) => el.classList.toggle('on', s[i] === '1')); e.kn.setAttribute('aria-label', 'Police know: ' + (FLAGS.filter((_, i) => s[i] === '1').map(f => f[2]).join(', ') || 'nothing')); });
    // car
    this.show('speed', v.inCar); if (v.inCar) { this.text('sv', Math.round(Math.abs(v.speed) * (settings.units === 'kmh' ? 3.6 : 2.23694))); this.text('su', settings.units === 'kmh' ? 'km/h' : 'mph'); this.scaleX('ti', v.rpm); this.set('red', v.rpm > 0.9, on => e.tach.classList.toggle('red', on)); this.text('sn', v.carLine || ''); }
    // place
    this.text('st', shortStreet(v.street) || v.hood || ''); this.text('hd', v.street ? v.hood || '' : ''); this.show('place', !!(v.street || v.hood));
    // next turn
    const g = settings.turnHints && v.nav && v.nav.left > (v.inCar ? 25 : 60) ? v.nav : null, n = g?.next; this.show('guide', !!g);
    if (g) { this.set('gi', n ? turnIcon(n) : 't_straight', x => e.gI.replaceChildren(icon(x))); this.text('gD', fmtDist(n ? n.in : g.left, settings.units)); this.text('gN', n ? (n.type?.includes('arrive') ? 'Your stop' : shortStreet(n.name || n.ref) || 'Turn') : 'To your stop'); }
    this.set('nog', !g, on => e.obj.classList.toggle('nog', on));
    // objective, prompt, subtitle, toast
    const o = v.objective; this.show('obj', !!o); if (o) { this.text('objT', o.title || ''); this.text('objP', o.text || ''); this.text('objM', o.timer || ''); }
    this.set('pr', v.prompt ? v.prompt.act + '|' + v.prompt.text + '|' + v.dev : '', s => { e.prompt.hidden = !s; if (s) e.prompt.replaceChildren(v.dev === 'touch' ? icon(v.prompt.act === 'enter' ? 'enter' : v.prompt.act === 'aim' ? 'aim' : 'hand') : h('kbd', {}, this.key(v.prompt.act, v.dev)), v.prompt.text); });
    const s = this.subs[0]; if (s) { s.dur -= dt; if (s.dur <= 0) this.subs.shift(); }
    this.set('sb', settings.subtitles && this.subs[0] || null, q => { e.sub.hidden = !q; if (q) e.sub.replaceChildren(...(q.who ? [h('b', {}, q.who), ' '] : []), q.text); });
    const t = this.toasts[0]; if (t) { if (!t.on) { t.on = 1; e.toast.textContent = t.t; e.toast.style.opacity = 1; this.clear = 1; } t.ms -= dt * 1000; if (t.ms <= 0) { this.toasts.shift(); if (!this.toasts.length) { e.toast.style.opacity = 0; this.clear = 1; } } }
    if (this.clear) { this.clear = 0; e.coach.style.marginTop = ''; if (t && this.toasts.length && !e.coach.hidden && e.coach.parentElement === this.el) { const a = e.toast.getBoundingClientRect(), b = e.coach.getBoundingClientRect(); if (a.bottom + 8 > b.top && a.right > b.left && a.left < b.right) e.coach.style.marginTop = Math.ceil(a.bottom + 8 - b.top) + 'px'; } } // the key hints make room for a notice
    // aim
    this.show('cross', !!v.aim); if (v.aim) { this.set('sp', Math.round(v.spread || 4), x => e.cross.style.setProperty('--sp', x + 'px')); this.set('hot', !!v.hot, on => e.cross.classList.toggle('hot', on)); }
    this.hurtV = Math.max(0, this.hurtV - dt * 1.6); this.set('hu', Math.round(this.hurtV * 20) / 20, x => { e.hurt.style.opacity = x; });
    // minimap: at most 20 pictures a second, and only when something on it moved
    const on = settings.minimap === 'on' || (settings.minimap === 'dynamic' && (v.inCar || w.show || v.nav)); this.set('mmOn', on, x => { this.mm.parentElement.hidden = !x; });
    this.mapT += dt; if (on && this.mapT > 0.045) { this.map.show(v.map(), Math.min(0.25, this.mapT)); this.mapT = 0; }
  }
  resize() { this.map.resize(); const t = this.root.classList.contains('istouch'), c = this.e.coach; if (t && c.parentElement !== this.e.low) this.e.low.prepend(c); else if (!t && c.parentElement !== this.el) this.el.append(c); }
}

/** Radial selector. Slots around a ring; pointer, stick or digits choose; releasing the key applies. */
export class Wheel {
  constructor(root) { this.el = h('div', { class: 'wheel', hidden: true, role: 'dialog', 'aria-label': 'Weapons' }); root.append(this.el); this.sel = 0; this.items = []; this.ax = 0; this.ay = 0; this.el.addEventListener('pointermove', e => this.point(e)); this.el.addEventListener('pointerdown', e => { this.point(e); this.tapped?.(); }); }
  point(e) { const r = this.el.getBoundingClientRect(), x = e.clientX - r.width / 2, y = e.clientY - r.height / 2; if (Math.hypot(x, y) > 40) this.aim(x, y); }
  move(dx, dy) { this.ax = this.ax * 0.86 + dx; this.ay = this.ay * 0.86 + dy; if (Math.hypot(this.ax, this.ay) > 0.02) this.aim(this.ax, this.ay); }
  aim(x, y) { const n = this.items.length, a = (Math.atan2(x, -y) + Math.PI * 2 + Math.PI / n) % (Math.PI * 2); this.pick(Math.floor(a / (Math.PI * 2) * n)); }
  pick(i) { if (i === this.sel || !this.items[i]) return; this.sel = i; this.gs.forEach((g, k) => g.classList.toggle('on', k === i)); this.label(); this.onmove?.(); }
  label() { const it = this.items[this.sel]; this.mid.textContent = it.name; this.mid2.textContent = it.note || ''; }
  open(items, sel) {
    this.items = items; this.sel = Math.max(0, sel); this.ax = this.ay = 0; const N = 'http://www.w3.org/2000/svg', el = (t, a, ...k) => { const e = document.createElementNS(N, t); for (const q in a) e.setAttribute(q, a[q]); e.append(...k); return e; }, n = items.length, R = 190, r = 88, P = (q, a) => `${(Math.sin(a) * q).toFixed(1)} ${(-Math.cos(a) * q).toFixed(1)}`;
    this.gs = items.map((it, i) => { const a0 = (i - 0.5) / n * Math.PI * 2 + 0.02, a1 = (i + 0.5) / n * Math.PI * 2 - 0.02, big = a1 - a0 > Math.PI ? 1 : 0, m = i / n * Math.PI * 2, x = Math.sin(m) * 140, y = -Math.cos(m) * 140, ic = icon(it.icon); ic.setAttribute('x', x - 23); ic.setAttribute('y', y - 32); ic.setAttribute('width', 46); ic.setAttribute('height', 46); ic.removeAttribute('class'); return el('g', { class: (i === this.sel ? 'on ' : '') + (it.none ? 'none' : '') }, el('path', { class: 's', d: `M${P(r, a0)}L${P(R, a0)}A${R} ${R} 0 ${big} 1 ${P(R, a1)}L${P(r, a1)}A${r} ${r} 0 ${big} 0 ${P(r, a0)}Z` }), ic, el('text', { x, y: y + 29 }, it.ammo ?? '')); });
    this.mid = el('text', { class: 'mid', y: 0 }); this.mid2 = el('text', { class: 'mid2', y: 22 }); this.el.replaceChildren(el('svg', { viewBox: '-200 -200 400 400' }, el('circle', { r: 83, class: 'hub' }), ...this.gs, this.mid, this.mid2)); this.label(); this.el.hidden = false; this.isOpen = true;
  }
  close() { this.el.hidden = true; this.isOpen = false; return this.items[this.sel]; }
}
