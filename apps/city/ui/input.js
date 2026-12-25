// Keyboard + mouse, gamepad and touch, merged into the sim's input object. Edge actions survive until a fixed step consumes them.
import { settings } from './settings.js';
const EDGE = ['jump', 'enter', 'interact', 'switchChar', 'radio', 'weaponNext', 'reload', 'crouch', 'greet', 'antagonize', 'mask', 'surrender', 'holster', 'cover', 'dodge'];
const UI = new Set(['phone', 'map', 'pause', 'camera', 'radio']); // handled by the page, not by the sim
const dz = (v, d = 0.16) => Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d);

export class Input {
  constructor(canvas) {
    this.canvas = canvas; this.down = new Set(); this.edges = new Set(); this.handlers = {}; this.enabled = false; this.vehicle = false;
    this.look = { x: 0, y: 0 }; this.zoom = 0; this.mouse = { l: false, r: false }; this.locked = false; this.lockRefused = false;
    this.pad = null; this.padPrev = []; this.device = 'keys'; this.lastLook = -9;
    this.touch = { x: 0, y: 0, active: false, buttons: new Set(), lookId: null, aim: false };
    this.capture = null; // remapping: next key goes here
    this.wheelHeld = false;
    addEventListener('keydown', e => this.key(e, true)); addEventListener('keyup', e => this.key(e, false));
    addEventListener('blur', () => this.release());
    canvas.addEventListener('mousedown', e => {
      if (!this.enabled) return; e.preventDefault(); this.device = 'keys';
      if (e.button === 2) this.mouse.r = true;
      if (e.button === 0) {
        if (this.locked || this.mouse.r) this.mouse.l = true; else this.drag = { t: performance.now(), moved: 0 };
        if (!this.locked && !this.lockRefused) this.lock();
      }
      if (e.button === 1) this.edges.add('weaponNext');
    });
    addEventListener('mouseup', e => {
      if (e.button === 2) this.mouse.r = false;
      if (e.button === 0) {
        // Without pointer lock a drag looks around and a short click attacks.
        if (this.drag && this.lockRefused && this.enabled && performance.now() - this.drag.t < 220 && this.drag.moved < 6) this.clickAttack = 3;
        this.mouse.l = false; this.drag = null;
      }
    });
    addEventListener('mousemove', e => {
      if (!this.enabled) return;
      if (this.locked || this.drag || this.mouse.r) {
        const lx = e.movementX, ly = e.movementY; if (Math.abs(lx) > 300 || Math.abs(ly) > 300) return;
        this.look.x += lx * 0.0024 * settings.sensitivity; this.look.y += ly * 0.0021 * settings.sensitivity * (settings.invertY ? -1 : 1);
        if (this.drag) this.drag.moved += Math.abs(lx) + Math.abs(ly);
        if (lx || ly) this.lastLook = performance.now();
      }
    });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('wheel', e => { if (!this.enabled) return; e.preventDefault(); if (this.vehicle) this.zoom += Math.sign(e.deltaY); else this.edges.add('weaponNext'); }, { passive: false });
    document.addEventListener('pointerlockchange', () => { const was = this.locked; this.locked = document.pointerLockElement === canvas; if (this.locked) this.lockRefused = false; if (this.locked && !this.want) { this.unlocking = true; document.exitPointerLock(); return; } if (was && !this.locked) { this.freed = performance.now(); this.mouse.l = this.mouse.r = false; if (!this.unlocking) this.emit('unlock'); } this.unlocking = false; });
    document.addEventListener('pointerlockerror', () => this.refused());
  }
  on(name, f) { this.handlers[name] = f; }
  emit(name, v) { this.handlers[name]?.(v); }
  lock() {
    this.want = true; // the browser answers later: by then a phone or a map may be open and the mouse is needed there
    try { const p = this.canvas.requestPointerLock?.(); if (p?.catch) p.catch(() => this.refused()); else if (!this.canvas.requestPointerLock) this.lockRefused = true; }
    catch { this.lockRefused = true; }
  }
  /** Right after Escape a browser refuses to capture the mouse for about a second: ask again later. Any other refusal is final. */
  refused() {
    if (performance.now() - (this.freed ?? -1e9) > 2500) { this.lockRefused = true; return; }
    clearTimeout(this.again); this.again = setTimeout(() => { if (this.want && this.enabled && !this.locked && this.device === 'keys') this.lock(); }, 1300);
  }
  unlock() {
    this.want = false; clearTimeout(this.again);
    if (this.locked) { this.unlocking = true; try { document.exitPointerLock(); } catch {} } }
  release() { this.down.clear(); this.mouse.l = this.mouse.r = false; this.drag = null; this.touch.buttons.clear(); this.touch.x = this.touch.y = 0; if (this.wheelHeld) { this.wheelHeld = false; this.emit('wheel', false); } }
  key(e, on) {
    if (this.capture) { if (on) { e.preventDefault(); const c = this.capture; this.capture = null; c(e.code === 'Escape' ? null : e.code); } return; }
    if (e.target?.matches?.('input,textarea,select')) return;
    if (e.code === 'Escape') { if (on && !e.repeat) this.emit('pause'); return; }
    let act = null; for (const a in settings.keys) if (settings.keys[a].includes(e.code)) { act = a; break; }
    const digit = /^Digit([1-9])$/.exec(e.code);
    if (on && !e.repeat && digit && this.enabled) { this.emit('digit', +digit[1]); return; }
    if (!act) return;
    if (act === 'radio' && !this.vehicle && this.enabled) { if (on && !e.repeat && !(e.ctrlKey || e.metaKey)) this.edges.add('cover'); return; } // Q: cover on foot, radio in a car
    if (UI.has(act)) { if (on && !e.repeat && !(e.ctrlKey || e.metaKey)) this.emit(act); return; }
    if (!this.enabled) return;
    if (e.ctrlKey && act !== 'crouch' || e.metaKey) return;
    e.preventDefault(); this.device = 'keys';
    if (act === 'wheel') { if (on !== this.wheelHeld) { this.wheelHeld = on; this.emit('wheel', on); } return; }
    if (on) { if (!this.down.has(act) && EDGE.includes(act)) this.edges.add(act); this.down.add(act); } else this.down.delete(act);
  }
  press(act, on) { // touch buttons
    this.device = 'touch';
    if (act === 'wheel') { this.wheelHeld = on; this.emit('wheel', on); return; }
    if (UI.has(act)) { if (on) this.emit(act); return; }
    if (on) { this.touch.buttons.add(act); if (EDGE.includes(act)) this.edges.add(act); } else this.touch.buttons.delete(act);
  }
  pollPad(dt) {
    let gp = null; try { for (const g of navigator.getGamepads?.() || []) if (g?.connected && (!gp || g.mapping === 'standard')) gp = g; } catch {}
    if (!gp) { this.pad = null; return; }
    const b = i => gp.buttons[i]?.value || 0, pv = this.padPrev, hit = i => b(i) > 0.5 && !(pv[i] > 0.5), up = i => b(i) <= 0.5 && pv[i] > 0.5;
    const lx = dz(gp.axes[0] || 0), ly = dz(gp.axes[1] || 0), rx = dz(gp.axes[2] || 0), ry = dz(gp.axes[3] || 0);
    if (lx || ly || rx || ry || gp.buttons.some(x => x.pressed)) this.device = 'pad';
    if (hit(9)) this.emit('pause'); if (hit(8)) this.emit('map'); if (hit(12)) this.emit('phone');
    if (hit(0)) this.emit('padA'); if (hit(1)) this.emit('padB'); // menus
    if (this.enabled) {
      if (hit(4) && !this.vehicle) { this.wheelHeld = true; this.emit('wheel', true); } if (up(4) && this.wheelHeld) { this.wheelHeld = false; this.emit('wheel', false); }
      if (this.wheelHeld) { this.emit('wheelAim', { x: rx || lx, y: ry || ly }); }
      else {
        const c = v => Math.sign(v) * v * v;
        this.look.x += c(rx) * dt * 3.2 * settings.sensitivity; this.look.y += c(ry) * dt * 2.2 * settings.sensitivity * (settings.invertY ? -1 : 1);
        if (rx || ry) this.lastLook = performance.now();
      }
      if (hit(3)) this.edges.add('enter'); if (hit(2)) this.edges.add(this.vehicle ? 'interact' : 'jump'); if (hit(1)) this.edges.add(this.vehicle ? 'radio_' : 'crouch');
      if (hit(15)) this.edges.add('interact'); if (hit(13)) this.edges.add('switchChar'); if (hit(14)) { if (this.vehicle) this.emit('radio'); else this.edges.add('weaponNext'); } if (hit(11)) this.emit('camera');
      if (hit(5) && !this.vehicle) this.edges.add('cover');
    }
    this.pad = { lx, ly, rt: b(7), lt: b(6), a: b(0) > 0.5, x: b(2) > 0.5, rb: b(5) > 0.5, lb: b(4) > 0.5, l3: b(10) > 0.5, b: b(1) > 0.5 };
    this.padPrev = gp.buttons.map(x => x.value);
  }
  takeLook() { const l = { ...this.look }; this.look.x = this.look.y = 0; return l; }
  held(a) { return this.down.has(a) || this.touch.buttons.has(a); }
  get aiming() { return !this.wheelHeld && !!(this.mouse.r || this.held('aim') || this.touch.aim || (this.pad && (this.vehicle ? this.pad.lb : this.pad.lt > 0.4))); }
  get firing() { return !this.wheelHeld && !!(this.mouse.l || this.held('attack') || (this.pad && (this.vehicle ? this.pad.lb && this.pad.rb : this.pad.rt > 0.4))); }
  get lookBack() { return this.held('lookBack') || (this.vehicle && this.pad?.b); }
  get focus() { return this.held('focus'); }
  /** Give back the one-shot presses of a step the sim did not take. */
  keep(i) { for (const e of EDGE) if (i[e] === true) this.edges.add(e); }
  // Input for one fixed step. Edges are delivered once, in the first step after they happened.
  sample(vehicle) {
    const d = a => this.held(a) ? 1 : 0, p = this.pad, t = this.touch;
    let mx = d('right') - d('left'), my = d('forward') - d('back');
    if (p && (p.lx || p.ly)) { mx = p.lx; my = -p.ly; } if (t.active) { mx = t.x; my = -t.y; }
    const l = Math.hypot(mx, my); if (l > 1) { mx /= l; my /= l; }
    let throttle = d('forward'), brake = d('back'), steer = d('right') - d('left');
    if (p) { throttle = Math.max(throttle, p.rt); brake = Math.max(brake, p.lt); if (p.lx) steer = p.lx; }
    if (this.device === 'touch') { throttle = Math.max(throttle, d('gas')); brake = Math.max(brake, d('brake')); if (t.active) steer = Math.sign(t.x) * Math.abs(t.x) ** 1.4; }
    const wheel = this.wheelHeld, ck = this.clickAttack > 0; if (ck) this.clickAttack--;
    const i = {
      moveX: vehicle ? 0 : mx, moveY: vehicle ? 0 : my, throttle, brake, steer,
      handbrake: !!(vehicle && (d('jump') || d('handbrake') || p?.a || (p?.rb && !p.lb))),
      sprint: !!(!vehicle && (d('sprint') || p?.a || p?.l3 || (t.active && Math.hypot(t.x, t.y) > 0.92))),
      attack: !wheel && !!(this.mouse.l || ck || d('attack') || (p && (vehicle ? p.lb && p.rb : p.rt > 0.4))),
      aim: !wheel && !!(this.mouse.r || d('aim') || t.aim || (p && (vehicle ? p.lb : p.lt > 0.4))),
      horn: !!(d('horn') || (vehicle && p?.l3)),
    };
    for (const e of EDGE) i[e] = this.edges.has(e);
    if (vehicle) i.jump = i.cover = false; else if (i.jump && i.aim) { i.jump = false; i.dodge = true; } // jump while aiming is a dodge
    this.edges.clear();
    return i;
  }
}
