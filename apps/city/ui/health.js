// What this browser remembers about its own graphics chip: how the last visit ended, and which rung held. Stays on this device.
const KEY = 'biscayne.machine';
export class Health {
  constructor(store = (() => { try { return localStorage; } catch { return null; } })(), now = Date.now) { this.st = store; this.now = now; try { this.d = JSON.parse(store.getItem(KEY)) || {}; } catch { this.d = {}; } if (typeof this.d !== 'object') this.d = {}; this.d.chips ??= {}; }
  put() { try { this.st.setItem(KEY, JSON.stringify(this.d)); } catch {} }
  /** Before anything heavy. -> { trouble: '' | 'stall' | 'unfinished', saved: rung or undefined, probe } */
  open(gpu) {
    const r = this.d.run, c = this.d.chips[gpu]; this.gpu = gpu; const mine = r && r.gpu === gpu ? r : null, trouble = mine ? (mine.stalls > 0 ? 'stall' : mine.open ? 'unfinished' : '') : '';
    this.d.run = { gpu, open: true, stalls: 0, t: this.now() }; this.put(); return this.was = { trouble, saved: c?.level, probe: c?.probe };
  }
  stall() { if (!this.d.run) return; this.d.run.stalls++; this.put(); }
  /** The page is left or hidden in good order; again() when it comes back. */
  close(level) { if (!this.d.run || !this.gpu) return; this.d.run.open = false; if (level != null) this.level(level); this.put(); }
  again() { if (this.d.run && this.gpu) { this.d.run.open = true; this.put(); } }
  level(n) { const c = this.d.chips[this.gpu] ??= {}; c.level = n; const k = Object.keys(this.d.chips); if (k.length > 6) delete this.d.chips[k.find(q => q !== this.gpu)]; }
  probed(p) { const c = this.d.chips[this.gpu] ??= {}; c.probe = p && { fixed: +p.fixed.toFixed(2), per: +p.per.toFixed(2), aborted: p.aborted, took: p.took }; this.put(); }
}
