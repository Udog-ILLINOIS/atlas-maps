// When a server does not answer: how long to leave it alone. 5, 15, 45 seconds, then once a minute; a single success clears it.
export class Backoff {
  static steps = [5, 15, 45, 60];
  constructor() { this.n = 0; this.until = 0; this.probe = null; }
  get open() { return Date.now() >= this.until; }
  get wait() { return Math.max(0, this.until - Date.now()); }
  fail() { const s = Backoff.steps; this.until = Date.now() + s[Math.min(this.n++, s.length - 1)] * 1000; return this; }
  good() { this.n = 0; this.until = 0; this.strikes = 0; }
}
const hosts = new Map();
export const hostOf = u => { let h = u; try { h = new URL(u).host; } catch { /* relative */ } let g = hosts.get(h); if (!g) hosts.set(h, g = new Backoff()); return g; };
/** Runs get() against a host. It counts as down after three failures in a row; from then on calls fail at once with { down: true }, and when the wait is over
 *  one call goes first while the others wait for its result. get() must throw when the host gives no usable answer. */
export async function polite(g, get, { tries = 3, pause = 400, signal } = {}) {
  const no = e => Object.assign(e, { down: true, until: g.until });
  for (let i = 0; ; i++) {
    while (g.probe) await g.probe; signal?.throwIfAborted?.();
    if (!g.open) throw no(new Error('server not answering'));
    let done; if (g.n) g.probe = new Promise(r => { done = r; });
    try { const r = await get(); g.good(); return r; }
    catch (e) {
      if (signal?.aborted) throw e; if (done) { g.fail(); throw no(e); }
      if (g.open && !g.n) { g.strikes = (g.strikes || 0) + 1; if (g.strikes >= 3) { g.strikes = 0; g.fail(); } } if (!g.open) throw no(e); if (i + 1 >= tries) throw e;
    } finally { if (done) { g.probe = null; done(); } }
    await new Promise(r => setTimeout(r, pause << i));
  }
}
