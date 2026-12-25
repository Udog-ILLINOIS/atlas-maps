// Automatic picture quality: holds 60 frames a second by moving along a ladder of detail and resolution.
// Down fast, up slowly, and a step up that did not hold is not tried again for a long while. Pure logic: no DOM, no WebGL (see GpuTimer).
export const LADDER = [ // q: the world's quality; px: largest pixel ratio; mp: largest picture in megapixels
  { q: 'low', px: 0.5, mp: 1 }, { q: 'low', px: 0.6, mp: 1.2 }, { q: 'low', px: 0.75, mp: 1.6 }, { q: 'low', px: 1, mp: 2.1 }, { q: 'med', px: 0.85, mp: 2.1 }, { q: 'med', px: 1, mp: 2.4 },
  { q: 'high', px: 1, mp: 2.4 }, { q: 'high', px: 1.25, mp: 3.7 }, { q: 'high', px: 1.6, mp: 5 }];
export const START = { software: 1, integrated: 3, touch: 3, desktop: 5 };
/** What draws, from the name the browser gives: 'software', 'integrated' (Intel and AMD graphics inside the processor, or a name that says nothing) or 'desktop'.
 *  Only the start depends on it; measured time decides from there. Apple chips start as desktop, which is pixel ratio 1 too. */
export function chipOf(name) {
  const n = String(name || '').replace(/\((tm|r)\)/gi, ''); if (/swiftshader|llvmpipe|software|basic render/i.test(n)) return 'software';
  if (/nvidia|geforce|quadro|\brtx\b|\bgtx\b|apple/i.test(n)) return 'desktop';
  if (/\bintel\b/i.test(n)) return /\barc (pro )?[ab]\d{2,3}m?\b/i.test(n) && !/\d{3}[vtuh]\b/i.test(n) ? 'desktop' : 'integrated';
  if (/radeon|\bamd\b|\bati\b/i.test(n)) return /radeon graphics|vega ([3-9]|1[01])\b|radeon (r[2-7] )?graphics|radeon \d{3}m\b/i.test(n) ? 'integrated' : 'desktop';
  return 'integrated';
}
/** Pixel ratio to draw at for a window of w by h points. */
export const ratioOf = (l, dpr, w, h) => Math.max(0.25, Math.min(dpr || 1, l.px, Math.sqrt(l.mp * 1e6 / Math.max(1, w * h))));
const mid = a => { a.sort((x, y) => x - y); return a[a.length >> 1]; };
export class Governor {
  constructor({ level = START.desktop, max = LADDER.length - 1, budget = 1000 / 60 } = {}) { this.level = Math.min(level, max); this.max = max; this.budget = budget; this.log = []; this.t = 0; this.rest = 2; this.good = 0; this.no = new Map(); this.clear(); }
  get now() { return LADDER[this.level]; }
  clear() { this.gaps = []; this.cpus = []; this.gpus = []; this.sum = 0; }
  /** After a pause, a menu or a hidden tab. */
  hold(s = 1) { this.clear(); this.good = 0; this.rest = Math.max(this.rest, s); }
  /** gap: ms since the last frame; cpu: our own work in it; gpu: ms on the graphics chip, or null;
   *  calm: a short stall would not hurt now (standing still). More detail means new shaders, so that step up waits for it. Returns true when the level changed. */
  frame(gap, cpu, gpu, calm = true) {
    this.t += gap / 1000; if (gap > 1000) { this.hold(1); return false; } if ((this.rest -= gap / 1000) > 0) return false; this.gaps.push(gap); this.cpus.push(cpu); if (gpu != null) this.gpus.push(gpu); this.sum += gap;
    if (this.sum < 1000 || this.gaps.length < 5) return false;
    const n = this.gaps.length, avg = this.sum / n, g = mid(this.gaps), c = mid(this.cpus), u = this.gpus.length > 3 ? mid(this.gpus) : null, B = this.budget; this.last = { avg, g, c, u }; this.clear();
    if (g > B * 1.18 || u != null && u > B * 0.98) { // most frames late: a single hitch does not move the median
      this.good = 0; if (c > B && (u == null || u < B * 0.7) && this.now.q === 'low') return false; // our own code is late: fewer pixels would not help
      const over = Math.max(g, u || 0) / B; return this.go(-(over > 3 ? 3 : over > 1.7 ? 2 : 1));
    }
    const room = u != null ? u < B * 0.55 : g < B * 1.06; if (!room || c > B * 0.6) { this.good = 0; return false; }
    if (++this.good < (u != null ? 4 : 7) || this.level >= this.max || (this.no.get(this.level + 1) || 0) > this.t || !calm && LADDER[this.level + 1].q !== this.now.q) return false; return this.go(1);
  }
  go(d) {
    const to = Math.max(0, Math.min(this.max, this.level + d)); if (to === this.level) return false;
    if (d < 0) for (let i = to + 1; i <= this.level; i++) { const k = 'n' + i, n = this.no[k] = (this.no[k] || 0) + 1; this.no.set(i, this.t + (n > 1 ? 1e9 : 90)); }
    this.level = to; this.good = 0; this.rest = 1.5; this.log.push([Math.round(this.t), to, Math.round(this.last.g * 10) / 10, this.last.u == null ? null : Math.round(this.last.u * 10) / 10]); if (this.log.length > 30) this.log.shift(); return true;
  }
}
/** Time on the graphics chip, where the browser tells (EXT_disjoint_timer_query_webgl2). ms stays null where it does not. */
export class GpuTimer {
  constructor(gl) { this.gl = gl; this.x = null; try { this.x = gl.getExtension('EXT_disjoint_timer_query_webgl2'); } catch {} this.wait = []; this.free = []; this.ms = null; this.open = null; }
  begin() { if (!this.x || this.open || this.wait.length > 4) return; const q = this.free.pop() || this.gl.createQuery(); if (!q) return; this.gl.beginQuery(this.x.TIME_ELAPSED_EXT, q); this.open = q; }
  end() { if (!this.open) return; this.gl.endQuery(this.x.TIME_ELAPSED_EXT); this.wait.push(this.open); this.open = null; }
  /** the newest finished measurement since the last call, or null */
  read() { let v = null; if (!this.x) return v; const gl = this.gl; if (gl.isContextLost()) { this.wait.length = this.free.length = 0; return v; } const bad = gl.getParameter(this.x.GPU_DISJOINT_EXT); while (this.wait.length && gl.getQueryParameter(this.wait[0], gl.QUERY_RESULT_AVAILABLE)) { const q = this.wait.shift(), ns = gl.getQueryParameter(q, gl.QUERY_RESULT); if (!bad && ns > 0) v = ns / 1e6; this.free.push(q); } if (v != null) this.ms = this.ms == null ? v : this.ms + (v - this.ms) * 0.1; return v; }
}
