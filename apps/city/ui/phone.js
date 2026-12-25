// The in-game phone. The world keeps running while it is open.
import { h, icon, money } from './dom.js';
import { settings } from './settings.js';
import { fmtDist } from './nav.js';
import { STATIONS } from './radio.js';
const APPS = [['map', 'Map', 'map'], ['jobs', 'Jobs', 'jobs'], ['contacts', 'Contacts', 'contacts'], ['messages', 'Messages', 'messages'], ['feed', 'Pelican', 'feed'], ['camera', 'Camera', 'camera'], ['bank', 'Bank', 'bank'], ['weather', 'Weather', 'weather'], ['radio', 'Radio', 'radio']];
const HUE = s => { let v = 0; for (const c of s) v = v * 31 + c.charCodeAt(0) >>> 0; return `hsl(${v % 360} 45% 34%)`; };
export const clock = s => { s = ((s % 86400) + 86400) % 86400; const H = Math.floor(s / 3600), M = Math.floor(s % 3600 / 60); return `${(H + 11) % 12 + 1}:${String(M).padStart(2, '0')} ${H < 12 ? 'am' : 'pm'}`; };
const WX = { clear: ['Clear', 'Dry roads. Good grip.'], cloudy: ['Cloudy', 'Dry for now.'], rain: ['Rain', 'Wet roads. Brake earlier.'], storm: ['Storm', 'Standing water and strong wind. Brake much earlier.'], fog: ['Fog', 'Short sight, for the police too.'] };

export class Phone {
  constructor(root, api) { // api: {state(), startJob(id), waypoint(p), openMap(), photo(), call(who, what), radio, audio, close()}
    this.api = api; this.app = 'home'; this.msgs = []; this.shots = []; this.unread = 0; this.feedSeen = 0; this.ledger = []; this.open = false;
    this.time = h('span'); this.wx = h('span'); this.scr = h('div', { class: 'scr' }); this.el = h('section', { class: 'phone in', hidden: true, role: 'dialog', 'aria-label': 'Phone' }, this.scr); root.append(this.el);
    this.el.addEventListener('keydown', e => this.key(e));
  }
  key(e) {
    const f = [...this.scr.querySelectorAll('button,input')], i = f.indexOf(document.activeElement), grid = this.app === 'home' ? 3 : 1, d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: grid, ArrowUp: -grid }[e.code];
    if (d && document.activeElement?.type !== 'range') { e.preventDefault(); e.stopPropagation(); f[Math.max(0, Math.min(f.length - 1, i + d))]?.focus(); this.api.audio.uiSound('move'); }
    if (e.code === 'Backspace') { e.preventDefault(); this.app === 'home' ? this.api.close() : this.go('home'); }
  }
  show(on, app = 'home') { if (on === this.open) return; this.open = on; this.el.parentElement.classList.toggle('phoneopen', on); clearTimeout(this.ht); if (on) { this.el.hidden = false; void this.el.offsetWidth; this.el.classList.remove('in'); this.go(app); } else { this.el.classList.add('in'); this.ht = setTimeout(() => { this.el.hidden = true; }, 230); } }
  message(who, text, mine = false) { this.msgs.push({ who, text, mine, t: this.api.state()?.time || 0 }); if (this.msgs.length > 60) this.msgs.shift(); if (!mine) { this.unread++; this.api.audio.uiSound('msg'); } if (this.open && this.app === 'messages') this.go('messages'); }
  money(amount, why) { this.ledger.unshift({ amount, why, t: this.api.state().time }); if (this.ledger.length > 40) this.ledger.pop(); if (this.open && this.app === 'bank') this.go('bank'); }
  go(app) {
    this.app = app; const s = this.api.state(); this.tick(); const name = APPS.find(a => a[0] === app)?.[1];
    const body = app === 'home' ? this.home(s) : h('div', { class: 'app' }, this['app_' + app](s));
    this.scr.replaceChildren(h('div', { class: 'sbar num' }, this.time, this.wx), app === 'home' ? '' : h('div', { class: 'bar' }, h('button', { 'aria-label': 'Back', onclick: () => this.go('home') }, icon('back')), h('h2', {}, name)), body);
    this.scr.querySelector(app === 'home' ? '.homegrid button' : '.app button, .bar button')?.focus({ preventScroll: true });
  }
  tick() { const s = this.api.state(); if (!s) return; this.time.textContent = clock(s.time); this.wx.textContent = WX[s.weather]?.[0] || ''; if (this.open && this.app === 'feed' && s.feed?.[0]?.id !== this.fid) { this.fid = s.feed?.[0]?.id; this.go('feed'); } }
  home(s) {
    const badge = { messages: this.unread, feed: (s.feed || []).filter(f => f.id > this.feedSeen).length, jobs: (s.jobs || []).filter(j => j.kind === 'story' && !j.locked).length };
    return h('div', { class: 'homegrid' }, APPS.map(([id, label, ic]) => h('button', { 'data-app': id, onclick: () => { this.api.audio.uiSound('ok'); if (id === 'map') return this.api.openMap(); if (id === 'camera') return this.api.photo(); this.go(id); } }, h('span', { class: 'ai' }, icon(ic)), label, badge[id] ? h('span', { class: 'bdg num' }, Math.min(99, badge[id])) : null)));
  }
  dist(s, o) { return fmtDist(Math.hypot(o.x - s.player.x, o.z - s.player.z), settings.units); }
  app_jobs(s) {
    const m = s.mission, act = m && m.state === 'active', js = [...(s.jobs || [])].sort((a, b) => (a.locked - b.locked) || ((b.kind === 'story') - (a.kind === 'story')) || Math.hypot(a.x - s.player.x, a.z - s.player.z) - Math.hypot(b.x - s.player.x, b.z - s.player.z));
    return [act && h('div', { class: 'item' }, h('b', {}, m.name), m.objective, h('div', { class: 'row', style: 'margin-top:9px' }, h('button', { class: 'btn', onclick: () => { this.api.abort(); this.go('jobs'); } }, 'Drop this job'))),
      js.length ? js.map(j => h('button', { class: 'item', disabled: j.locked, 'data-job': j.id, onclick: () => { this.api.waypoint(j); this.api.toast(`Waypoint set: ${j.name}`); this.api.close(); } }, h('b', {}, j.name), j.locked ? 'Not yet. Finish the job before it.' : j.desc || '', h('br'), h('small', {}, j.locked ? '' : `${this.dist(s, j)} away. Select to set a waypoint.`))) : !act && h('p', { class: 'item' }, 'No work right now. Drive around: shops can be robbed, and new jobs appear on the map.')];
  }
  app_contacts(s) {
    const o = s.protagonists.find(p => p.id !== s.player.id), c = (who, note, btns) => h('div', { class: 'item' }, h('b', {}, who), h('small', {}, note), h('div', { class: 'row', style: 'margin-top:8px' }, btns.map(([t, f]) => h('button', { class: 'btn', onclick: f }, t))));
    return [o && o.ai !== 'away' && c(o.name, o.ai === 'follow' ? 'With you' : `${this.dist(s, o)} away`, [[`Switch to ${o.name}`, () => { this.api.close(); this.api.switchChar(); }]]), c('Yolanda, repairs', s.garage ? `Has your ${s.garage.name || 'car'} and brings it for ${money(250)}` : `Brings a clean car to you for ${money(250)}`, [[s.garage ? 'Bring my car' : 'Order a car', () => this.api.call('car')]]), c(this.api.place ? 'City Cabs' : 'Bay Cabs', 'Takes you to your waypoint', [['Order a ride', () => this.api.call('taxi')]])];
  }
  app_messages() { this.unread = 0; const by = this.msgs.slice(-40); return by.length ? by.map((m, i) => [(!i || by[i - 1].who !== m.who || by[i - 1].mine !== m.mine) && !m.mine ? h('small', {}, `${m.who}, ${clock(m.t)}`) : null, h('div', { class: 'bub' + (m.mine ? ' me' : '') }, m.text)]) : h('p', { class: 'item' }, 'No messages yet. People write when they want something.'); }
  app_feed(s) {
    const f = s.feed || []; this.fid = f[0]?.id; this.feedSeen = Math.max(this.feedSeen, ...f.map(x => x.id), 0);
    const post = (who, text, likes, img) => h('div', { class: 'item post' }, h('div', { class: 'hdr' }, h('span', { class: 'av', style: `background:${HUE(who)}`, 'aria-hidden': 'true' }, who.replace(/^@/, '')[0]?.toUpperCase()), h('b', {}, who)), text, img ? h('img', { src: img, alt: 'Your photo' }) : null, h('div', {}, h('small', { class: 'num' }, `${likes} likes`)));
    const mine = this.shots.filter(x => x.posted).map(x => post('You', `${this.api.place?.() || 'Miami'}, just now.`, x.likes, x.url)); const all = [...mine, ...f.slice(0, 40).map(x => post(x.who, x.text, x.likes ?? 0))];
    return all.length ? all : h('p', { class: 'item' }, 'Quiet day. Do something people will talk about.');
  }
  app_bank(s) { const p = s.player, st = s.stats || {}; return [h('p', { class: 'bigbal num' }, money(p.money)), h('small', {}, `${p.name}'s account`), ...(this.ledger.length ? this.ledger.map(l => h('div', { class: 'item' }, h('span', { class: 'amt' }, (l.amount > 0 ? '+' : '') + money(l.amount)), l.why || 'Transfer', h('br'), h('small', { class: 'num' }, clock(l.t)))) : [h('p', { class: 'item' }, 'No transfers yet.')]), st.cash != null ? h('p', { class: 'item' }, h('small', {}, `Earned in total: ${money(st.cash)}`)) : null]; }
  app_weather(s) { const w = WX[s.weather] || WX.clear, H = s.time / 3600; return [h('p', { class: 'bigbal' }, w[0]), h('p', {}, w[1]), h('p', { class: 'item' }, h('b', {}, H > 6.7 && H < 19.6 ? 'Sun sets about 7:40 pm' : 'Sun rises about 6:45 am'), h('small', {}, 'After dark fewer people see your face.'))]; }
  app_radio() { const r = this.api.radio, now = r.info; return [now ? h('div', { class: 'item' }, h('b', {}, now.title), h('small', {}, `${now.by} on ${now.name}`)) : h('p', { class: 'item' }, 'Radio is off.'), ...STATIONS.map((st, i) => h('button', { class: 'item', 'aria-pressed': now && r.station === i ? 'true' : 'false', onclick: () => { this.api.playRadio(i); this.go('radio'); } }, h('b', {}, st.name + (now && r.station === i ? ', playing' : '')), h('small', {}, st.line))), h('div', { style: 'padding:14px 0' }, h('button', { class: 'btn', onclick: () => { this.api.playRadio(-1); this.go('radio'); } }, 'Turn off'))]; }
}
