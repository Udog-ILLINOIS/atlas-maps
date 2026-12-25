// One gate for every data request to a photo service: few at a time, a pause between them, the same address asked once, and a real
// back-off when the service says it is busy (429, 503) or keeps refusing (other 4xx).
const gone = () => Object.assign(new Error('cancelled'), { name: 'AbortError' });
export class Polite {
  constructor({ max = 4, gap = 70, base = 2000, cap = 60000, wait = 9000, fetch: f, now = () => Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
    Object.assign(this, { max, gap, base, cap, wait, now, sleep }); this.f = f || ((...a) => globalThis.fetch(...a)); this.queue = []; this.live = new Map(); this.active = 0; this.last = -1e9; this.until = 0; this.strikes = 0; this.refused = 0; this.sent = 0;
  }
  /** resolves to parsed JSON or an ArrayBuffer (null for 204/404). pri: lower goes first */
  get(url, { signal, bin = false, pri = 1 } = {}) {
    if (signal?.aborted) return Promise.reject(gone()); let job = this.live.get(url);
    if (!job) { job = { url, bin, pri, users: 0, ctl: new AbortController() }; job.done = new Promise((ok, no) => { job.ok = ok; job.no = no; }); job.done.catch(() => { }); this.live.set(url, job); this.queue.push(job); this.pump(); }
    job.pri = Math.min(job.pri, pri); job.users++;
    return new Promise((ok, no) => {
      const leave = () => { no(gone()); if (--job.users === 0 && !job.over) { this.drop(job); job.ctl.abort(); job.no(gone()); } }; signal?.addEventListener('abort', leave, { once: true });
      job.done.then(v => { signal?.removeEventListener('abort', leave); ok(v); }, e => { signal?.removeEventListener('abort', leave); no(e); });
    });
  }
  drop(job) { job.over = true; if (this.live.get(job.url) === job) this.live.delete(job.url); const i = this.queue.indexOf(job); if (i >= 0) this.queue.splice(i, 1); }
  get busyFor() { return Math.max(0, this.until - this.now()); }
  pump() {
    if (this.timer || !this.queue.length || this.active >= this.max) return; const t = this.now(), at = Math.max(this.last + this.gap, this.until);
    if (this.until - t > this.wait) { for (const j of [...this.queue]) { this.drop(j); j.no(this.busy()); } return; }
    if (at > t) { this.timer = true; this.sleep(at - t).then(() => { this.timer = false; this.pump(); }); return; }
    this.queue.sort((a, b) => a.pri - b.pri); const j = this.queue.shift(); this.last = t; this.active++; this.run(j).finally(() => { this.active--; this.pump(); }); this.pump();
  }
  busy() { return Object.assign(new Error('the photo service is busy'), { busy: true, retryIn: this.busyFor }); }
  /** hold everything back; the wait doubles each time in a row */
  hold(after) { const ms = Math.min(this.cap, Math.max(after || 0, this.base * 2 ** Math.min(6, this.strikes++))); this.until = Math.max(this.until, this.now() + ms); }
  async run(j) {
    this.sent++; try {
      const r = await this.f(j.url, { signal: j.ctl.signal, credentials: 'omit' });
      if (r.status === 429 || r.status === 503) { const h = r.headers?.get?.('retry-after'), s = h && (isFinite(h) ? h * 1000 : Date.parse(h) - this.now()); this.hold(s > 0 ? s : 0); if (!j.tried && this.busyFor <= this.wait && !j.over) { j.tried = true; this.queue.push(j); return; } throw this.busy(); }
      if (r.status === 404 || r.status === 204) { this.strikes = 0; this.drop(j); j.ok(null); return; }
      if (!r.ok) { const denied = r.status === 401 || r.status === 403; if (++this.refused >= 3 || denied) this.hold(); throw Object.assign(new Error('HTTP ' + r.status), { status: r.status, denied }); }
      const v = j.bin ? await r.arrayBuffer() : await r.json(); this.strikes = 0; this.refused = 0; this.drop(j); j.ok(v);
    } catch (e) { if (j.over) return; this.drop(j); if (!e.status && !e.busy && e.name !== 'AbortError') this.hold(); j.no(e); }
  }
}
