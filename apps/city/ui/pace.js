// When to draw: never more than the screen shows evenly, never ahead of the graphics chip. And what the chip really does with our own street.
/** Screen refreshes per drawn frame, for a wanted rate. 60 on a 120 Hz screen is every second one; uneven steps are never chosen. */
export const stepsOf = (hz, fps) => Math.max(1, Math.round(hz / fps));
export class Pacer {
  constructor() { this.hz = 60; this.iv = []; this.last = 0; this.n = 0; this.due = 0; this.fps = 60; }
  /** Called on every refresh; true when this one gets a frame. */
  tick(now) {
    const d = now - this.last; this.last = now; if (d > 2 && d < 50) { this.iv.push(d); if (this.iv.length >= 40) { const a = this.iv.sort((x, y) => x - y), m = a[a.length >> 2]; this.iv = []; this.hz = Math.min(500, Math.max(24, 1000 / m)); } } // the quick quarter: slow frames say nothing about the screen
    if (++this.n < this.steps) return false; this.n = 0; return true;
  }
  /** A refresh that had to be passed over (the chip was behind): take the next one. */
  again() { this.n = this.steps; }
  get steps() { return stepsOf(this.hz, this.fps); }
  get want() { return 1000 / this.hz * this.steps; }
}
/** Keeps count of frames the graphics chip has not finished. At most two: more only makes the whole computer stutter.
 *  It can never stop the picture for good: a chip that has gone quiet gets a frame every quarter of a second, and fences that never come back are given up. */
export class Fences {
  constructor(gl, now = () => performance.now()) { this.gl = gl; this.now = now; this.q = []; this.ms = null; this.done = null; this.skipped = this.forced = this.lost = this.missed = this.every = 0; this.ever = this.broken = false; this.at = this.sign = -1e9; }
  mark(now = this.now()) { this.at = now; if (this.broken) return; const s = this.gl.fenceSync(this.gl.SYNC_GPU_COMMANDS_COMPLETE, 0); if (!s) return; this.gl.flush(); this.q.push({ s, t: now }); this.poke(); }
  poke() { if (this.timer) return; this.timer = setTimeout(() => { this.timer = 0; this.poll(); if (this.q.length) this.poke(); }, 4); } // looks between refreshes too, else 3 ms and 16 ms look the same
  poll(now = this.now()) {
    const gl = this.gl; if (this.q.length && gl.isContextLost()) this.q.length = 0;
    while (this.q.length) {
      const f = this.q[0]; if (gl.getSyncParameter(f.s, gl.SYNC_STATUS) === gl.SIGNALED) { gl.deleteSync(f.s); this.q.shift(); this.done = now - f.t; this.ms = this.ms == null ? this.done : this.ms + (this.done - this.ms) * 0.1; const e = now - Math.max(f.t, this.sign); this.every = this.ever ? this.every + (e - this.every) * 0.3 : e; this.sign = now; this.ever = true; this.missed = 0; continue; }
      if (now - f.t < Math.max(1000, this.every * 6)) break; gl.deleteSync(f.s); this.q.shift(); if (this.ever) this.lost++; if (!this.ever || ++this.missed >= 3) { this.broken = true; this.clear(); } // fences do not work here: go on without them
    }
    return this.q.length;
  }
  /** May another frame be made now? */
  ready(now = this.now()) {
    if (this.poll(now) < 2) return true; if (now - Math.max(this.at, this.sign) >= Math.max(250, this.every * 1.5)) { this.forced++; return true; } this.skipped++; return false;
  }
  take() { const v = this.done; this.done = null; return v; }
  clear() { for (const f of this.q) try { this.gl.deleteSync(f.s); } catch {} this.q.length = 0; }
}
/** Time on the graphics chip, where the browser tells (EXT_disjoint_timer_query_webgl2). ms stays null where it does not. */
export class GpuTimer {
  constructor(gl) { this.gl = gl; this.x = null; try { this.x = gl.getExtension('EXT_disjoint_timer_query_webgl2'); } catch {} this.wait = []; this.free = []; this.ms = null; this.open = null; }
  begin() { if (!this.x || this.open || this.wait.length > 4) return; const q = this.free.pop() || this.gl.createQuery(); if (!q) return; this.gl.beginQuery(this.x.TIME_ELAPSED_EXT, q); this.open = q; }
  end() { if (!this.open) return; this.gl.endQuery(this.x.TIME_ELAPSED_EXT); this.wait.push(this.open); this.open = null; }
  /** the newest finished measurement since the last call, or null */
  read() { let v = null; if (!this.x) return v; const gl = this.gl; if (gl.isContextLost()) { this.wait.length = this.free.length = 0; return v; } const bad = gl.getParameter(this.x.GPU_DISJOINT_EXT); while (this.wait.length && gl.getQueryParameter(this.wait[0], gl.QUERY_RESULT_AVAILABLE)) { const q = this.wait.shift(), ns = gl.getQueryParameter(q, gl.QUERY_RESULT); if (!bad && ns > 0) v = ns / 1e6; this.free.push(q); } if (v != null) this.ms = this.ms == null ? v : this.ms + (v - this.ms) * 0.1; return v; }
}
/** Draws our own street a few times, small, and times it. draw(w, h) draws once at that size. Never waits for the chip: it looks every few ms and gives up at the limit.
 *  -> { fixed, per, ms, n, aborted, took }: ms a frame = fixed + per x megapixels. */
export async function probe(gl, draw, { limit = 300, small = [320, 200], large = [720, 450], now = () => performance.now(), sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const t0 = now(), left = () => limit - (now() - t0), out = { fixed: 0, per: -1, ms: null, n: 0, aborted: false, took: 0 };
  const once = async ([w, h]) => { const a = now(); draw(w, h); const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); if (!s) return null; for (;;) { if (gl.isContextLost()) return null; if (gl.getSyncParameter(s, gl.SYNC_STATUS) === gl.SIGNALED) { gl.deleteSync(s); out.n++; return now() - a; } if (left() <= 0) { gl.deleteSync(s); out.aborted = true; return null; } await sleep(1); } };
  await once(small); const A = [], B = []; // the first draw also builds pipelines and does not count
  for (let i = 0; i < 6 && !out.aborted && left() > limit * 0.4; i++) { const v = await once(small); if (v == null) break; A.push(v); }
  const a = A.length ? Math.min(...A) : null, pa = small[0] * small[1] / 1e6, pb = large[0] * large[1] / 1e6;
  if (a != null && a > 60) out.aborted = true; // a tiny picture that takes this long: do not even try the larger one
  for (let i = 0; i < 6 && a != null && !out.aborted && left() > Math.max(20, a * 3); i++) { const v = await once(large); if (v == null) break; B.push(v); }
  if (a != null && B.length) { const b = Math.min(...B); out.per = Math.max(0, (b - a) / (pb - pa)); out.fixed = Math.max(0, a - out.per * pa); out.ms = b; } out.took = Math.round(now() - t0); return out;
}
