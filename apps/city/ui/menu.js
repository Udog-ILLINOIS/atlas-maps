// Title screen and the pause / settings panel.
import { h, KEY } from './dom.js';
import { settings, setSetting, ACTIONS, resetKeys, saveCode, parseSaveCode } from './settings.js';
const NAME = 'BISCAYNE';

export class Title {
  constructor(root, api) { // api: {start(new), settings(tab), hasSave()}
    this.letters = [...NAME].map(c => h('i', {}, c));
    this.prog = h('p', { class: 'prog', role: 'status' }, 'Starting');
    this.list = h('div', { class: 'list', hidden: true });
    this.lead = h('p', { class: 'lead' }, 'Two partners, one debt, and every street in Miami to settle it on.');
    this.el = h('section', { class: 'title', 'aria-label': 'Biscayne' }, h('h1', { class: 'pylon', 'aria-label': 'Biscayne' }, this.letters), h('div', { class: 'menu' }, this.lead, this.prog, this.list),
      h('p', { class: 'credit' }, 'Streets and buildings: OpenStreetMap contributors and Overture Maps Foundation. An original game, all people and businesses invented.'));
    root.append(this.el); this.api = api; this.v = 0;
  }
  progress(p, text) { this.v = Math.max(this.v, p); const n = Math.floor(this.v * 8 + 1e-6); this.letters.forEach((l, i) => l.classList.toggle('lit', i < n)); if (text && this.prog.textContent !== text) this.prog.textContent = text; }
  ready() {
    this.progress(1); this.prog.hidden = true; const save = this.api.hasSave(), b = (t, f, c = '') => h('button', { class: 'btn ' + c, onclick: f }, t);
    this.list.replaceChildren(...[save && b('Continue', () => this.api.start(false), 'main'), b('New game', () => this.api.start(true), save ? '' : 'main'), b('Settings', () => this.api.settings('Game')), b('Controls', () => this.api.settings('Controls'))].filter(Boolean)); this.list.hidden = false; this.list.firstChild.focus({ preventScroll: true });
  }
  fail(msg) { this.prog.hidden = false; this.prog.textContent = msg; this.list.hidden = true; }
  show(on) { this.el.hidden = !on; }
}

const pct = v => Math.round(v * 100) + '%';
export class Panel {
  constructor(root, api) { // api: {close(), toTitle(), getSave(), loadSave(obj), input, inGame(), map(), photo()}
    this.api = api; this.nav = h('nav', { 'aria-label': 'Menu' }); this.body = h('div', { class: 'body', tabindex: -1 }); this.el = h('section', { class: 'panel', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Menu' }, this.nav, this.body); root.append(this.el); this.tab = 'Game';
  }
  show(tab) { this.el.hidden = false; this.tab = tab || (this.api.inGame() ? 'Paused' : 'Game'); this.render(); this.nav.querySelector('.main').focus({ preventScroll: true }); }
  hide() { this.el.hidden = true; this.api.input.capture = null; }
  get open() { return !this.el.hidden; }
  render() {
    const ig = this.api.inGame();
    this.nav.replaceChildren(h('h2', {}, ig ? 'Paused' : 'Settings'), h('button', { class: 'btn main', onclick: () => this.api.close() }, ig ? 'Resume' : 'Back'), ...['Game', 'Display', 'Sound', 'Controls', ...(this.api.live ? [] : ['Save'])].map(t => h('button', { class: 'btn', 'aria-current': t === this.tab ? 'true' : null, onclick: () => { this.tab = t; this.render(); this.body.scrollTop = 0; } }, t)), ig ? h('button', { class: 'btn', onclick: () => this.api.toTitle() }, this.api.live ? 'Back to map' : 'Save and quit') : '');
    this.body.replaceChildren(...this['tab' + this.tab]().filter(Boolean));
  }
  row(label, note, ctl) { const id = 'f' + (this.n = (this.n || 0) + 1); ctl.id = id; return h('div', { class: 'set' }, h('label', { for: id }, label, note ? h('small', {}, note) : null), ctl); }
  check(label, k, note) { const i = h('input', { type: 'checkbox', onchange: e => setSetting(k, e.target.checked) }); i.checked = settings[k]; return this.row(label, note, i); }
  pick(label, k, opts, note) { const s = h('select', { onchange: e => setSetting(k, typeof settings[k] === 'number' ? +e.target.value : e.target.value) }, opts.map(([v, t]) => h('option', { value: v }, t))); s.value = settings[k]; return this.row(label, note, s); }
  range(label, k, min, max, step, f = pct) { const n = h('small', {}, f(settings[k])), i = h('input', { type: 'range', min, max, step, oninput: e => { setSetting(k, +e.target.value); n.textContent = f(+e.target.value); } }); i.value = settings[k]; const r = this.row(label, null, i); r.firstChild.append(n); return r; }
  tabPaused() {
    const s = this.api.summary?.() || [];
    return [h('h3', {}, this.api.missionTitle?.() || 'Free roam'), ...s.map(([a, b]) => h('div', { class: 'set' }, h('span', {}, a), h('b', { class: 'num', style: 'text-align:right' }, b))), h('div', { class: 'row', style: 'margin-top:18px' }, h('button', { class: 'btn', onclick: () => this.api.map() }, 'Open map'), h('button', { class: 'btn', onclick: () => this.api.photo() }, 'Photo mode'), this.api.canRetry?.() ? h('button', { class: 'btn', onclick: () => this.api.retry() }, 'Drop this job') : null), this.tabReport(), this.api.credit && h('p', { class: 'pausecredit' }, 'Map, photos and shapes: ', this.api.credit())];
  }
  tabReport() { // copied to the clipboard on this device; nothing is sent
    const out = h('textarea', { class: 'code', readonly: true, hidden: true, rows: 6, 'aria-label': 'Performance report' }), msg = h('small', { role: 'status' }, 'Speed and graphics details, copied on this device only. Nothing is sent.');
    const go = async () => { out.value = this.api.report(); out.hidden = false; out.select(); let ok = false; try { await navigator.clipboard.writeText(out.value); ok = true; } catch { try { ok = document.execCommand('copy'); } catch {} } msg.textContent = ok ? 'Copied. Paste it where you want to share it.' : 'Copying was blocked. The report is selected: press Ctrl+C.'; };
    return h('div', { class: 'report' }, h('div', { class: 'row' }, h('button', { class: 'btn', onclick: go }, 'Copy performance report')), msg, out);
  }
  tabGame() { return [h('h3', {}, 'Game'), this.pick('Difficulty', 'difficulty', [['easy', 'Relaxed'], ['normal', 'Normal'], ['hard', 'Hard']], 'Changes damage and how hard the police push.'), this.check('Subtitles', 'subtitles'), this.pick('Minimap', 'minimap', [['on', 'Always'], ['dynamic', 'When needed'], ['off', 'Never']]), this.check('Turn directions', 'turnHints', 'Shows the next turn above the minimap.'), this.pick('Speed and distance', 'units', [['mph', 'Miles'], ['kmh', 'Kilometres']]), this.check('Reduced motion', 'reducedMotion', 'No shake, calmer lens, shorter flights.'), this.check('Colour-blind safe markers', 'colourSafe', 'Uses shapes as well as colour.')]; }
  /** Real house fronts need a photo service, and that needs the player's own key. */
  photoKey() { const say = () => settings.photoKey ? this.api.photoState?.() || 'Saved. Real fronts appear as you drive.' : 'Off: shopfronts are guessed. Make a free Mapillary client token (mapillary.com/dashboard/developers, it starts with MLY) and paste it here to see the real ones. It stays in this browser and is sent only to Mapillary.', msg = h('small', { role: 'status' }, say()), i = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'MLY|...', 'aria-label': 'Street photo key', onchange: () => { setSetting('photoKey', i.value.trim()); msg.textContent = say(); } }); i.value = settings.photoKey; const r = this.row('Street photo key', null, i); r.firstChild.append(msg); return r; }
  tabDisplay() { return [h('h3', {}, 'Display'), this.photoKey(), this.pick('Quality', 'quality', [['auto', 'Automatic'], ['low', 'Low'], ['med', 'Medium'], ['high', 'High'], ['ultra', 'Very high']], 'Automatic starts simple, measures this computer and adds detail only while it keeps up. The lowest steps leave things out: rooms behind glass, near shadows and road cracks, and there are fewer cars and people.'), this.pick('Frames per second', 'frameRate', [['auto', 'Automatic'], ['30', 'Steady 30'], ['60', '60'], ['max', 'As many as the screen shows']], 'Automatic picks a steady 30 where 60 cannot be held.'), this.range('Resolution', 'resScale', 0.5, 1.5, 0.05), this.pick('Touch controls', 'touch', [['auto', 'When touched'], ['on', 'Always'], ['off', 'Never']])]; }
  tabSound() { return [h('h3', {}, 'Sound'), this.range('Overall', 'volMaster', 0, 1, 0.01), this.range('Effects', 'volFx', 0, 1, 0.01), this.range('Radio', 'volMusic', 0, 1, 0.01), this.check('Mute everything', 'muted'), typeof speechSynthesis !== 'undefined' && this.check('Read police radio aloud', 'spokenDispatch', 'Uses a voice installed on this device, if there is one.')]; }
  tabControls() {
    const keys = h('div', { class: 'keys' }, Object.entries(ACTIONS).map(([a, [label]]) => {
      const b = h('button', { type: 'button', 'aria-label': `Change key for ${label}`, onclick: () => { b.textContent = 'Press a key'; b.classList.add('wait'); this.api.input.capture = c => { if (c) { const m = {}; for (const k in settings.keys) m[k] = settings.keys[k].filter(x => x !== c); m[a] = [c, ...m[a].slice(1)]; setSetting('keys', m); } this.render(); }; } }, settings.keys[a].map(KEY).join(' or ') || 'None');
      return h('div', { class: 'set' }, h('span', {}, label), b);
    }));
    return [h('h3', {}, 'Mouse and stick'), this.range('Look speed', 'sensitivity', 0.2, 3, 0.05), this.check('Invert up and down', 'invertY'), h('h3', {}, 'Keyboard'), keys, h('div', { class: 'row', style: 'margin-top:14px' }, h('button', { class: 'btn', onclick: () => { resetKeys(); this.render(); } }, 'Restore defaults')), h('h3', {}, 'Gamepad'), h('p', {}, 'Left stick moves, right stick looks. Triggers drive, or aim and fire on foot. Y gets in and out, X jumps, A sprints or pulls the handbrake. On foot RB takes cover and holding LB opens the weapons. In a car hold LB to aim and press RB to fire. D-pad: up phone, down switch, left radio or next weapon, right interact.')];
  }
  tabSave() {
    const cur = this.api.getSave(), out = h('textarea', { class: 'code', readonly: true, 'aria-label': 'Your save code' }), inp = h('textarea', { class: 'code', 'aria-label': 'Paste a save code', spellcheck: 'false' }), msg = h('p', { role: 'status', style: 'min-height:1.5em;margin:6px 0' }); out.value = cur ? saveCode(cur) : '';
    const copy = async () => { out.select(); let ok = false; try { await navigator.clipboard.writeText(out.value); ok = true; } catch { try { ok = document.execCommand('copy'); } catch {} } msg.textContent = ok ? 'Code copied.' : 'Copy was blocked. The code is selected: press Ctrl+C.'; };
    const load = () => { const o = parseSaveCode(inp.value); if (!o) { msg.textContent = 'That code is incomplete or damaged. Copy all of it, starting with BSC1.'; return; } this.api.loadSave(o); };
    return [h('h3', {}, 'Save code'), h('p', { style: 'margin-bottom:10px' }, cur ? 'The game saves by itself. Copy this code to continue on another device, or if your browser clears its storage.' : 'Start a game first. Your save code then appears here.'), cur && out, cur && h('div', { class: 'row', style: 'margin:10px 0' }, h('button', { class: 'btn', onclick: copy }, 'Copy code')), h('h3', {}, 'Load a code'), inp, h('div', { class: 'row', style: 'margin:10px 0' }, h('button', { class: 'btn', onclick: load }, 'Load code')), msg];
  }
}
