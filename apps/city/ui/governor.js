// How much to draw, and how often. One ladder from "nearly any computer" to "large graphics card"; every rung says detail, pixels and frames a second.
// Rules: start low and climb only on proof; step down fast; a step that did not hold is not tried again soon; a stall goes straight to the bottom.
// Pure logic: no DOM, no WebGL (measuring is in pace.js).
export const LADDER = [ // q: the world's quality (world.js QUALITY); px: largest pixel ratio; mp: largest picture in megapixels; fps: frames a second
  // detail and sharpness first at a steady 30, as on a console; 60 only where all of it fits
  { q: 'min', px: 0.5, mp: 0.3, fps: 30 }, { q: 'min', px: 0.75, mp: 0.45, fps: 30 }, { q: 'low', px: 0.75, mp: 0.6, fps: 30 }, { q: 'low', px: 1, mp: 0.8, fps: 30 },
  { q: 'med', px: 1, mp: 1.1, fps: 30 }, { q: 'med', px: 1.25, mp: 1.45, fps: 30 }, { q: 'high', px: 1.25, mp: 1.45, fps: 30 }, { q: 'high', px: 1.5, mp: 2, fps: 30 },
  { q: 'high', px: 1.5, mp: 2, fps: 60 }, { q: 'high', px: 1.75, mp: 2.5, fps: 60 }, { q: 'ultra', px: 2, mp: 4, fps: 60 }], CALM = LADDER.findLastIndex(l => l.fps === 30);
/** Where to begin: floor after trouble or on software graphics, unknown when nothing was measured, best = as far as a measurement alone may take the start. */
export const START = { floor: 0, unknown: 2, best: 7 }, STALL = 1000;
const WEIGHT = { min: 0.7, low: 1, med: 1.5, high: 2.3, ultra: 3.4 }, FULL = [0.5, 0.65, 0.8]; // cost of a pixel; how full the streets are on the lowest rungs (the menu says so)
export const loadOf = level => FULL[level] ?? 1;
/** Drawn by the processor, without a graphics chip. The only thing a name is trusted for: size and speed are measured. */
export const isSoftware = name => /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name || '');
/** Pixel ratio to draw at for a window of w by h points. */
export const ratioOf = (l, dpr, w, h) => Math.max(0.1, Math.min(dpr || 1, l.px, Math.sqrt(l.mp * 1e6 / Math.max(1, w * h))));
const mid = a => { a.sort((x, y) => x - y); return a[a.length >> 1]; };
/** The rung to start on. probe: { ms, mp, aborted } = graphics time of our own street at a size in megapixels, split into a fixed and a per-pixel part when two sizes were drawn.
 *  Half of the frame must stay free, since a real street is busier than a first look. trouble: the last visit stalled or never ended. */
export function startOf({ probe, saved, trouble, software, w = 1440, h = 900, dpr = 1, max = LADDER.length - 1 } = {}) {
  if (trouble || software) return START.floor; if (probe?.aborted) return START.floor; let top = START.unknown;
  if (probe && probe.per >= 0) { top = 0; for (let i = 1; i <= Math.min(START.best, max); i++) { const l = LADDER[i], r = ratioOf(l, dpr, w, h), ms = probe.fixed + probe.per * w * h * r * r / 1e6 * WEIGHT[l.q]; if (ms < 500 / l.fps) top = i; else break; } }
  return Math.min(max, saved == null ? top : probe?.per >= 0 ? Math.min(saved, top + 2) : saved); // what held last time is proof too, unless today's measurement says otherwise
}
export class Governor {
  constructor({ level = START.unknown, max = LADDER.length - 1, wary = false } = {}) { this.level = Math.min(level, max); this.max = max; this.wary = wary; /* after a stall: climb three times slower */ this.held = null; this.since = 0; this.wantOf = l => 1000 / l.fps; this.log = []; this.t = 0; this.rest = 2; this.good = 0; this.no = new Map(); this.falls = new Map(); this.stalls = 0; this.slow = 0; this.last = { g: 0, c: 0, u: null }; this.clear(); }
  get now() { return LADDER[this.level]; }
  clear() { this.gaps = []; this.cpus = []; this.gpus = []; this.sum = 0; }
  /** After a pause, a menu, loading or a hidden tab: what was measured no longer counts. */
  hold(s = 1) { this.clear(); this.good = 0; this.rest = Math.max(this.rest, s); }
  /** gap: ms since the last drawn frame (never across a hidden tab: the caller calls hold() then); cpu: our own work; gpu: ms on the graphics chip, or null;
   *  calm: standing still, so a change of detail would not show. Returns true when the rung changed. */
  frame(gap, cpu, gpu, calm = true) {
    this.t += gap / 1000; if ((this.since += gap / 1000) > 30) this.held = this.level;
    if (gap >= STALL) { this.stalls++; this.slow += gap / 1000; this.clear(); return this.fall(gap, gpu); }
    if (gap > 100) this.slow += gap / 1000; else this.slow = Math.max(0, this.slow - gap / 250);
    if ((this.rest -= gap / 1000) > 0) return false; this.gaps.push(gap); this.cpus.push(cpu); if (gpu != null) this.gpus.push(gpu); this.sum += gap;
    if (this.sum < 1000 || this.gaps.length < 4) return false;
    const g = mid(this.gaps), c = mid(this.cpus), u = this.gpus.length > 2 ? mid(this.gpus) : null, B = this.wantOf(this.now); this.last = { g, c, u }; this.clear();
    if (g > B * 1.18 || u != null && u > B * 0.75) { // most frames late: a single hitch does not move the median
      this.good = 0; const ours = c > B * 0.85 && (u == null || u < B * 0.6); if (ours) return this.wantOf(this.now) < 25 && this.wantOf(LADDER[CALM]) > 25 ? this.to(CALM) : false; // our own code is late: fewer pixels would not help, fewer frames do
      const over = Math.max(g, u || 0) / B; if (over > 4) return this.fall(g, u); return this.go(-(over > 2.4 ? 3 : over > 1.5 ? 2 : 1));
    }
    // up: only where the next rung would still leave room, measured; without any measure of the chip it takes longer
    const next = LADDER[this.level + 1], N = next && this.wantOf(next), more = next ? Math.max(1, next.mp / this.now.mp * WEIGHT[next.q] / WEIGHT[this.now.q]) : 1;
    if (!next || this.level >= this.max || g > B * 1.06 || c > N * 0.6 || (u != null ? u * more > N * 0.6 : N < B && g > B * 1.02)) { this.good = 0; return false; }
    if (++this.good < (u != null ? 3 : 8) * (this.wary ? 3 : 1) || (this.no.get(this.level + 1) || 0) > this.t || !calm && next.q !== this.now.q) return false; return this.go(1);
  }
  fall(gap, gpu) { this.last = { g: gap, c: 0, u: gpu ?? null }; if (gap >= STALL) this.wary = true; return this.to(0, 180); }
  to(level, wait) { return level < this.level ? this.go(level - this.level, wait) : false; }
  go(d, wait = 60) {
    const to = Math.max(0, Math.min(this.max, this.level + d)); if (to === this.level) return false;
    if (d < 0) for (let i = to + 1; i <= this.level; i++) { const n = (this.falls.get(i) || 0) + (i === this.level ? 1 : 0); this.falls.set(i, n); if (i === this.level) this.no.set(i, this.t + (n > 1 ? 1e9 : wait)); else if (wait > 100) this.no.set(i, this.t + 20); }
    this.level = to; this.good = 0; this.slow = 0; this.since = 0; this.rest = 1.5; if (this.held != null) this.held = Math.min(this.held, to); const f = x => x == null ? null : Math.round(x * 10) / 10; this.log.push([Math.round(this.t), to, f(this.last.g), f(this.last.u)]); if (this.log.length > 30) this.log.shift(); return true;
  }
  /** The lowest rung is still too slow: about five seconds under 10 frames a second, or two stalls. Then drawing on would only hold the computer up. */
  get hopeless() { return this.level === 0 && this.slow > 5; }
}
