// On-screen controls. A stick appears where the left thumb lands; the free right side turns the camera; buttons depend on what you do.
import { h, icon } from './dom.js';
import { settings } from './settings.js';
const R = 56;
// name, icon, label, class, position from the right/bottom corner (landscape), portrait offset
const FOOT = [['attack', 'fist', 'Attack', 'big', 24, 30], ['aim', 'aim', 'Aim', '', 112, 26], ['jump', 'jump', 'Jump', '', 28, 118], ['enter', 'enter', 'Get in', '', 100, 98], ['interact', 'hand', 'Interact', '', 172, 60], ['wheel', 'pistol', 'Weapons', '', 104, 166], ['crouch', 'crouch', 'Crouch', 'sm', 36, 184]];
const CAR = [['gas', 'gas', 'Accelerate', 'ped', 22, 26], ['brake', 'brake', 'Brake', 'ped b', 110, 26], ['jump', 'hbrake', 'Handbrake', '', 32, 144], ['enter', 'enter', 'Get out', '', 108, 120], ['attack', 'pistol', 'Shoot', 'sm', 196, 30], ['horn', 'horn', 'Horn', 'sm', 196, 88], ['radio', 'radio', 'Radio', 'sm', 176, 146]];
const TOP = [['pause', 'pause', 'Pause'], ['map', 'map', 'Map'], ['phone', 'phone', 'Phone'], ['switchChar', 'swap', 'Switch character']];

export class Touch {
  constructor(root, input, canvas) {
    this.input = input; this.on = false; this.root = root;
    this.knob = h('i'); this.stick = h('div', { class: 'stick' }, this.knob); this.set = h('div'); this.el = h('div', { class: 'touch', hidden: true }, this.stick, this.set,
      TOP.map(([a, ic, l], i) => this.button(a, ic, l, 'sm', `right:calc(${12 + i * 54}px + var(--sr));top:calc(12px + var(--st))`)));
    root.append(this.el); this.sid = this.lid = null; this.mode = null;
    canvas.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && settings.touch !== 'on') return; if (settings.touch === 'off') return; if (!this.on) this.enable(true); if (!input.enabled) return;
      e.preventDefault(); input.device = 'touch'; try { canvas.setPointerCapture(e.pointerId); } catch {}
      if (e.clientX < innerWidth * 0.45 && this.sid == null) { this.sid = e.pointerId; const m = R + 10, x = Math.max(m, e.clientX), y = Math.min(innerHeight - m, e.clientY); this.o = [x, y]; Object.assign(this.stick.style, { left: x - 66 + 'px', top: y - 66 + 'px', bottom: 'auto' }); this.move(e); }
      else if (this.lid == null) { this.lid = e.pointerId; this.lp = [e.clientX, e.clientY]; }
    });
    canvas.addEventListener('pointermove', e => {
      if (e.pointerId === this.sid) this.move(e);
      else if (e.pointerId === this.lid) { const dx = e.clientX - this.lp[0], dy = e.clientY - this.lp[1]; this.lp = [e.clientX, e.clientY]; input.look.x += dx * 0.0062 * settings.sensitivity; input.look.y += dy * 0.0048 * settings.sensitivity * (settings.invertY ? -1 : 1); input.lastLook = performance.now(); }
    });
    const up = e => { if (e.pointerId === this.sid) { this.sid = null; input.touch.active = false; input.touch.x = input.touch.y = 0; this.knob.style.transform = ''; this.stick.removeAttribute('style'); } if (e.pointerId === this.lid) this.lid = null; };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  }
  move(e) { let x = (e.clientX - this.o[0]) / R, y = (e.clientY - this.o[1]) / R; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } const t = this.input.touch; t.active = l > 0.12; t.x = x; t.y = y; this.knob.style.transform = `translate(${x * R}px,${y * R}px)`; }
  button(a, ic, label, cls, style) {
    const b = h('button', { class: 'tb ' + cls, style, 'aria-label': label, 'data-act': a, type: 'button' }, icon(ic)); const inp = this.input;
    b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); inp.device = 'touch'; if (a === 'pause') { inp.emit('pause'); return; } if (a === 'aim') { inp.touch.aim = !inp.touch.aim; b.classList.toggle('on', inp.touch.aim); return; } try { b.setPointerCapture(e.pointerId); } catch {} b.classList.add('on'); inp.press(a, true); });
    // while shooting or aiming, sliding the same thumb turns the camera
    let lx = null; b.addEventListener('pointermove', e => { if (a !== 'attack' || !b.classList.contains('on')) { lx = null; return; } if (lx) { inp.look.x += (e.clientX - lx[0]) * 0.005; inp.look.y += (e.clientY - lx[1]) * 0.004; } lx = [e.clientX, e.clientY]; });
    const off = () => { lx = null; if (a !== 'aim' && a !== 'pause' && b.classList.contains('on')) { b.classList.remove('on'); inp.press(a, false); } }; b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('contextmenu', e => e.preventDefault()); return b;
  }
  enable(on) { this.on = on; this.root.classList.toggle('istouch', on); this.el.hidden = !on || this.hiddenBy; this.onchange?.(); }
  hide(h) { this.hiddenBy = h; this.el.hidden = !this.on || h; }
  update(inCar, s) {
    if (!this.on) return; const m = inCar ? 'car' : 'foot';
    if (m !== this.mode) { this.mode = m; this.input.touch.aim = false; this.input.touch.buttons.clear(); this.set.replaceChildren(...(inCar ? CAR : FOOT).map(([a, ic, l, c, r, b]) => this.button(a, ic, l, c, `right:calc(${r}px + var(--sr));bottom:calc(${b}px + var(--sb))`))); this.vis = null; }
    const v = `${s.enter}|${s.interact}|${s.weapon}`; if (v !== this.vis) { this.vis = v; const q = a => this.set.querySelector(`[data-act=${a}]`); if (!inCar) { q('enter').style.visibility = s.enter ? '' : 'hidden'; q('attack').replaceChildren(icon(s.weapon || 'fist')); } const i = q('interact'); if (i) i.style.visibility = s.interact ? '' : 'hidden'; }
  }
}
