// Shop counter. The world waits while it is open; items come from the sim (state.shop) and are bought through sim.buy.
import { h, icon, money } from './dom.js';
const TITLES = { gun: 'What do you need?', clothes: 'New clothes change what the police look for.', respray: 'New paint clears this car. Parts stay with it.', safehouse: 'Home for now.', garage: 'Cars you keep are here whenever you come back.' };
export class Shop {
  constructor(root, api) { // api: {state(), buy(id), close(), sound(name)}
    this.api = api; this.list = h('div', { class: 'items' }); this.h = h('h2'); this.p = h('p'); this.cash = h('b', { class: 'num' }); this.msg = h('p', { class: 'msg', role: 'status' });
    this.el = h('section', { class: 'shop', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Shop' }, h('header', {}, h('div', {}, this.h, this.p), this.cash), this.list, h('footer', {}, this.msg, h('button', { class: 'btn main', onclick: () => api.close() }, 'Leave')));
    this.el.addEventListener('keydown', e => { const d = { ArrowDown: 1, KeyS: 1, ArrowUp: -1, KeyW: -1 }[e.code]; if (!d) return; e.preventDefault(); const b = [...this.el.querySelectorAll('button')], i = b.indexOf(document.activeElement); b[(i + d + b.length) % b.length].focus(); });
    root.append(this.el);
  }
  get open() { return !this.el.hidden; }
  show(on) { this.el.hidden = !on; if (on) { this.msg.textContent = ''; this.render(); this.list.scrollTop = 0; this.list.querySelector('button')?.focus({ preventScroll: true }); } }
  render(focus) {
    const s = this.api.state(), sh = s.shop; if (!sh) return; this.h.textContent = sh.name; this.p.textContent = TITLES[sh.kind] || ''; this.cash.textContent = money(s.player.money);
    this.list.replaceChildren(...sh.items.map(it => {
      const worn = it.id.startsWith('o:') && s.player.outfit?.id === it.id.slice(2), poor = !it.owned && it.price > s.player.money, dead = worn || (it.owned && /^[wug]:/.test(it.id));
      return h('button', { class: 'item' + (poor ? ' poor' : ''), 'aria-disabled': dead || poor ? 'true' : null, 'data-id': it.id, onclick: () => { if (dead) return; const r = this.api.buy(it.id); this.msg.textContent = r?.ok ? (it.id.startsWith('o:') ? `You are wearing ${it.name}.` : it.id.startsWith('g:') ? 'Done.' : it.swatch ? `Painted ${it.name.toLowerCase()}.` : `Bought: ${it.name}.`) : r?.reason || 'Not sold.'; this.api.sound(r?.ok ? 'cash' : 'back'); this.render(it.id); } },
        h('span', {}, it.swatch ? h('i', { class: 'swatch', style: `background:${it.swatch}` }) : null, it.name), h('b', { class: 'num' }, worn ? 'Wearing' : it.owned ? (it.id.startsWith('o:') ? 'Wear' : it.id.startsWith('g:') ? 'You are in it' : it.id.startsWith('u:') ? 'Fitted' : 'Owned') : it.price ? money(it.price) : it.id.startsWith('g:') ? '' : 'Free'));
    }));
    if (focus) [...this.list.children].find(b => b.dataset.id === focus)?.focus();
  }
}
