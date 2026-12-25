// SIMULATED traffic. A deterministic, invented time-of-day shape so that the product has something to show; it is not observed data
// and must be labelled "simulated" wherever it is displayed. factor = 1 (free flow) .. ~3.
import { toLocal } from './geo.js';
import { FLAG } from './roadgraph.js';
const CLS = [1.25, .95, .8, .6, .35, .07, .1, 0, .04, 0, 0, 0], CBD = toLocal(-80.193, 25.774), BEACH = toLocal(-80.131, 25.783);
const bump = (h, c, s) => { let d = Math.abs(h - c); d = Math.min(d, 24 - d); return Math.exp(-d * d / (2 * s * s)); };
const hash = n => { n = Math.imul(n ^ n >>> 15, 0x2c1b3c6d); n = Math.imul(n ^ n >>> 12, 0x297a2d39); return ((n ^ n >>> 15) >>> 0) / 4294967296; };
let fmt;
export function miamiClock(date) {       // {day 0=Sunday, hour 0..24} in Miami, whatever the device's zone
  try { fmt ??= new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }); const p = {}; for (const x of fmt.formatToParts(date)) p[x.type] = x.value; return { day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), hour: +p.hour + p.minute / 60 }; }
  catch { return { day: date.getDay(), hour: date.getHours() + date.getMinutes() / 60 }; }
}
export class TrafficProfile {
  constructor(g) { this.g = g; this.bucketMs = 300000; }
  bucketKey(date) { return Math.floor(date.getTime() / 900000); }
  _prep() {
    if (this.am) return; const g = this.g, E = g.edgeCount, t = g.base; this.am = new Float32Array(E); this.pm = new Float32Array(E); this.mid = new Float32Array(E); this.night = new Float32Array(E);
    for (let e = 0; e < E; e++) {
      const l = g.edgeLink[e] >> 1, k = t.ptFirst[l], p = toLocal(-81 + t.px[k] / 1e6, 25 + t.py[k] / 1e6), dx = CBD[0] - p[0], dy = CBD[1] - p[1], d = Math.hypot(dx, dy) || 1;
      const inb = d < 900 ? 0 : (Math.sin(g.bearOut[e]) * dx + Math.cos(g.bearOut[e]) * dy) / d, near = Math.exp(-d / 12000);
      const corridor = g.edgeNameIdx[e] || g.edgeRefIdx[e] + 70000, noise = .65 + .7 * hash(corridor * 7919 + Math.round(p[0] / 1500) * 31 + Math.round(p[1] / 1500) * 101);
      const a = CLS[g.edgeClass[e]] * (g.edgeFlags[e] & FLAG.LINK ? .7 : 1) * near * noise, b = Math.exp(-((p[0] - BEACH[0]) ** 2 + (p[1] - BEACH[1]) ** 2) / (2 * 2200 ** 2));
      this.am[e] = a * (.5 + .9 * Math.max(0, inb)); this.pm[e] = a * (.6 + .9 * Math.max(0, -inb)); this.mid[e] = a * .4; this.night[e] = CLS[g.edgeClass[e]] * b * noise;
    }
  }
  curve(date) {
    this._prep(); const { day, hour: h } = miamiClock(date), we = day === 0 || day === 6;
    return { am: we ? 0 : bump(h, 8.1, 1.05), pm: we ? .25 * bump(h, 17, 2.5) : bump(h, 17.4, 1.5) * (day === 5 ? 1.12 : 1), mid: we ? 1.1 * bump(h, 14.5, 3.2) : .9 * bump(h, 13, 3), night: day === 5 || day === 6 ? bump(h, 22.5, 2.2) : .35 * bump(h, 20.5, 1.8) };
  }
  factor(e, c) { return 1 + this.am[e] * c.am + this.pm[e] * c.pm + this.mid[e] * c.mid + this.night[e] * c.night; }
  at(date) { const c = this.curve(date), a = new Float32Array(this.g.edgeCount); for (let e = 0; e < a.length; e++) a[e] = this.factor(e, c); return a; }
}
