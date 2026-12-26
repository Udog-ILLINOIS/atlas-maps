// Render state = sim state blended between the last two fixed steps. Sim objects are never modified.
const wrap = a => { a %= 6.283185307; return a > Math.PI ? a - 6.283185307 : a < -Math.PI ? a + 6.283185307 : a; };
const MOVE = ['x', 'y', 'z'], TURN = ['heading', 'steer', 'wheelSpin', 'pitch', 'roll'];
const FAR = 200; // metres: beyond this the step itself is shown, a quarter of a metre there is under a pixel or two
class Track {
  constructor() { this.m = new Map(); this.list = []; this.gen = 0; this.step = 0; }
  before(src, at) { this.step++; for (let i = 0; i < src.length; i++) { const s = src[i]; if (at && Math.abs(s.x - at.x) + Math.abs(s.z - at.z) > FAR) continue; let r = this.m.get(s); if (!r) this.m.set(s, r = { s, o: {}, x: s.x, y: s.y, z: s.z, heading: s.heading, steer: s.steer, wheelSpin: s.wheelSpin, pitch: s.pitch, roll: s.roll }); else { r.x = s.x; r.y = s.y; r.z = s.z; r.heading = s.heading; r.steer = s.steer; r.wheelSpin = s.wheelSpin; r.pitch = s.pitch; r.roll = s.roll; } r.step = this.step; } }
  after(src, a, at) {
    this.gen++; const L = this.list; L.length = src.length;
    for (let i = 0; i < src.length; i++) {
      const s = src[i]; if (at && Math.abs(s.x - at.x) + Math.abs(s.z - at.z) > FAR) { L[i] = s; continue; } let r = this.m.get(s); if (!r) { const n = this.step; this.before([s]); this.step = n; r = this.m.get(s); r.step = n; } r.g = this.gen; const o = r.o; for (const k in s) if (k.charCodeAt(0) !== 95) o[k] = s[k];
      if (r.step === this.step && Math.abs(s.x - r.x) + Math.abs(s.z - r.z) < 8) { o.x = r.x + (s.x - r.x) * a; o.y = r.y + (s.y - r.y) * a; o.z = r.z + (s.z - r.z) * a; o.heading = r.heading + wrap(s.heading - r.heading) * a; if (s.pitch !== undefined) { o.pitch = r.pitch + (s.pitch - r.pitch) * a; o.roll = r.roll + (s.roll - r.roll) * a; o.steer = r.steer + (s.steer - r.steer) * a; } if (s.wheelSpin !== undefined) o.wheelSpin = r.wheelSpin + wrap(s.wheelSpin - r.wheelSpin) * a; }
      L[i] = o;
    }
    if (this.m.size > src.length * 2 + 40) for (const [k, r] of this.m) if (r.g !== this.gen) this.m.delete(k);
    return L;
  }
}
export class Interp {
  constructor() { this.v = new Track(); this.p = new Track(); this.h = new Track(); this.f = new Track(); this.out = {}; }
  before(s) { this.v.before(s.vehicles, s.player); this.p.before(s.peds, s.player); this.h.before(s.protagonists); if (s.heli) this.f.before([s.heli]); }
  view(s, a) {
    const o = Object.assign(this.out, s); o.vehicles = this.v.after(s.vehicles, a, s.player); o.peds = this.p.after(s.peds, a, s.player); o.protagonists = this.h.after(s.protagonists, a);
    const i = s.protagonists.indexOf(s.player); o.player = i >= 0 ? o.protagonists[i] : s.player; o.heli = s.heli ? this.f.after([s.heli], a)[0] : null; return o;
  }
}
