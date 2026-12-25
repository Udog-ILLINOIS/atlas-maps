// Three stations of generated music. A look-ahead scheduler writes 16th notes; every "song" is a seed: key, chords, bass and melody pattern.
import { settings, setSetting } from './settings.js';
const mtof = m => 440 * 2 ** ((m - 69) / 12);
const rng = s => () => { s = s + 0x6d2b79f5 | 0; let t = Math.imul(s ^ s >>> 15, s | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
export const STATIONS = [
  { name: 'Boulevard 88', line: 'Boogie and night-drive funk', bpm: 110, swing: 0.12 },
  { name: 'Calle Abierta', line: 'Piano, congas, house', bpm: 122, swing: 0.04 },
  { name: 'Low Tide', line: 'Slow water music', bpm: 76, swing: 0 },
];
const TITLES = [['Causeway After Ten', 'Two Lanes Of Chrome', 'Mango Season', 'Flagler Shuffle', 'Pay The Toll'], ['Ventanita', 'Domino At Noon', 'Sal En La Piel', 'La Ocho Sube', 'Azotea'], ['Mangrove', 'Slack Water', 'Lightship', 'Heat Lightning', 'Stiltsville']];
const NAMES = [['Nite Ferry', 'The Overtowners', 'Coral Gable'], ['Los Del Malecon', 'Tia Clave', 'Bembe Motor'], ['Seagrass', 'Port Of Call', 'Anhinga']];
const LOCAL = { 'Causeway After Ten': '{street} After Ten', 'Flagler Shuffle': '{street} Shuffle', 'Pay The Toll': 'Pay The Toll', 'La Ocho Sube': '{hood} Sube', 'Los Del Malecon': 'Los De {hood}', 'The Overtowners': 'The {hood} Four', 'Coral Gable': 'Copper Gable', 'Mangrove': 'Undertow', 'Stiltsville': '{hood}, Asleep', 'Mango Season': 'Long Season' };
// Chords as semitone offsets from the key, voiced close to middle C.
const PROG = [
  [[[2, 5, 9, 12, 16], 2], [[7, 11, 14, 17, 21], 7], [[0, 4, 7, 11, 14], 0], [[-3, 4, 7, 12, 14], -3]],
  [[[0, 3, 7, 10, 14], 0], [[5, 8, 12, 15, 19], 5], [[-2, 5, 8, 12, 14], -2], [[3, 7, 10, 14, 17], 3]],
  [[[5, 9, 12, 16, 19], 5], [[4, 7, 11, 14, 19], 4], [[2, 5, 9, 12, 16], 2], [[7, 11, 12, 17, 21], 7]],
];
const HOUSE = [
  [[[0, 3, 7, 12], 0], [[5, 8, 12, 17], 5], [[7, 11, 14, 17], 7], [[0, 3, 7, 12], 0]],
  [[[0, 3, 7, 12], 0], [[-2, 5, 10, 14], -2], [[-4, 3, 8, 12], -4], [[-5, 2, 7, 11], -5]],
];
const SLOW = [[[0, 7, 11, 14, 16], 0], [[-3, 4, 7, 12, 14], -3], [[5, 9, 12, 16, 19], 5], [[-5, 2, 7, 9, 14], -5]];

export class Radio {
  constructor(audio) { this.a = audio; this.on = false; this.station = settings.station; this.timer = 0; this.songNo = [0, 0, 0]; }
  /** In free roam the songs are named after where you are, not after Miami. place(): {city, hood, street} or null. */
  label(t) { const p = this.place?.(); if (!p) return t; const L = LOCAL[t]; return L ? L.replace('{street}', p.street || 'Main Street').replace('{hood}', p.hood || p.city || 'Downtown') : t; }
  get info() { return this.on ? { ...STATIONS[this.station], title: this.song && this.label(this.song.title), by: this.song && this.label(this.song.by) } : null; }
  play(on = true) {
    if (on === this.on || !this.a.ctx && on) return; this.on = on; const c = this.a.ctx;
    if (on) { this.tune(this.station); this.timer = setInterval(() => this.pump(), 60); } else { clearInterval(this.timer); this.fade(0, 0.15); this.bus = null; }
  }
  fade(v, tc) { this.bus?.out.gain.setTargetAtTime(v, this.a.ctx.currentTime, tc); }
  next() { this.station = (this.station + 1) % (STATIONS.length + 1); if (this.station === STATIONS.length) { this.station = -1; this.muted = true; this.fade(0, 0.1); this.bus = null; this.song = null; return null; } setSetting('station', this.station); this.tune(this.station); return STATIONS[this.station]; }
  set(i) { this.station = i; setSetting('station', i); if (this.on) this.tune(i); }
  tune(i) {
    this.fade(0, 0.05); if (i < 0) { this.bus = null; return; }
    const c = this.a.ctx, out = c.createGain(), dry = c.createGain(), dl = c.createDelay(2), fb = c.createGain(), dw = c.createGain(), hp = c.createBiquadFilter(), side = c.createGain();
    out.gain.value = 0; hp.type = 'highpass'; hp.frequency.value = 500; dl.delayTime.value = 60 / STATIONS[i].bpm * 0.75; fb.gain.value = i === 2 ? 0.55 : 0.32; dw.gain.value = i === 2 ? 0.5 : 0.25;
    side.connect(dry); dry.connect(out); dl.connect(hp).connect(fb).connect(dl); hp.connect(dw).connect(out); out.connect(this.a.music); if (i === 2) { const v = c.createGain(); v.gain.value = 0.5; dry.connect(v).connect(this.a.verb); }
    this.bus = { out, dry, dl, side }; out.gain.setTargetAtTime(1, c.currentTime + 0.05, 0.25);
    this.newSong(i); this.step = i === 2 ? 0 : 64; this.t = c.currentTime + 0.1; // join mid-song so there is a groove at once
  }
  newSong(i) {
    const n = this.songNo[i]++, r = rng(i * 991 + n * 77 + 5); this.r = rng(n * 13 + i + 3);
    const pr = i === 0 ? PROG[n % 3] : i === 1 ? HOUSE[n % 2] : SLOW, key = [[0, -2, 3, -4], [0, -3, 2, 5], [0, 3, -2, 5]][i][n % 4];
    const scale = i === 1 ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 7, 9]; const mel = []; let p = 4 + (r() * 3 | 0);
    for (let s = 0; s < 32; s++) { const strong = s % 4 === 0; if (r() < (strong ? 0.5 : 0.28) && s % 16 < 13) { p = Math.max(0, Math.min(11, p + [-2, -1, -1, 0, 1, 1, 2][r() * 7 | 0])); mel.push([s, scale[p % scale.length] + 12 * (p / scale.length | 0), r() < 0.4 ? 3 : 1.5]); } }
    const bass = i === 0 ? [[0, 0, 2], [3, 0, 0.7], [6, 12, 0.6], [7, 0, 0.6], [10, 7, 1], [11, 10, 0.7], [14, 12, 0.8], [15, r() < 0.5 ? 10 : 7, 0.6]].filter((_, k) => k < 1 || r() < 0.86) : null;
    this.song = { pr, key, mel, bass, bars: 48, title: TITLES[i][n % 5], by: NAMES[i][n % 3] }; this.changed?.(this.info);
  }
  /** The host talks over the first bars of a song: talk() gives the line, said(name, text, seconds) shows it. */
  host() { const text = this.talk?.(); if (!text || !this.bus) return; const d = this.a.murmur(text, 'host'), g = this.bus.out.gain, t = this.a.ctx.currentTime; g.setTargetAtTime(0.35, t, 0.1); g.setTargetAtTime(1, t + d, 0.4); this.said?.(STATIONS[this.station].name, text, d); }
  pump() {
    const c = this.a.ctx; if (!this.on || !this.bus || this.station < 0 || c.state !== 'running') return;
    if (this.t < c.currentTime - 0.2) this.t = c.currentTime + 0.05;
    const st = STATIONS[this.station], s16 = 60 / st.bpm / 4;
    while (this.t < c.currentTime + 0.35) { const sw = this.step % 2 ? s16 * st.swing : 0; this.note(this.step, this.t + sw, s16); this.t += s16; if (++this.step >= this.song.bars * 16) { this.newSong(this.station); this.step = 0; this.host(); } }
  }
  // ---- instruments
  env(t, a, d, g, dst) { const n = this.a.ctx.createGain(); n.gain.setValueAtTime(0.0001, t); n.gain.linearRampToValueAtTime(g, t + a); n.gain.exponentialRampToValueAtTime(0.0001, t + a + d); n.connect(dst); return n; }
  osc(t, type, f, dur, dst, det = 0) { const o = this.a.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); o.detune.value = det; o.connect(dst); o.start(t); o.stop(t + dur); return o; }
  nz(t, dur, f, type, g, q = 0.7) { const c = this.a.ctx, s = c.createBufferSource(), b = c.createBiquadFilter(); s.buffer = this.a.white; b.type = type; b.frequency.value = f; b.Q.value = q; s.connect(b).connect(this.env(t, 0.001, dur, g, this.bus.dry)); s.start(t, this.r() * 1.5, dur + 0.05); }
  kick(t, g = 0.75) { const o = this.osc(t, 'sine', 125, 0.32, this.env(t, 0.002, 0.26, g, this.bus.dry)); o.frequency.exponentialRampToValueAtTime(46, t + 0.09); this.bus.side.gain.setTargetAtTime(0.55, t, 0.005); this.bus.side.gain.setTargetAtTime(1, t + 0.06, 0.07); }
  clap(t, g = 0.42) { this.nz(t, 0.11, 3400, 'highpass', g * 0.35); for (const d of [0, 0.011, 0.023]) this.nz(t + d, d === 0.023 ? 0.16 : 0.02, 1500, 'bandpass', g, 0.9); }
  hat(t, open, g) { this.nz(t, open ? 0.17 : 0.035, 7600, 'highpass', g * 2.4); }
  bass(t, m, dur, g, bright) { const c = this.a.ctx, f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = bright ? 6 : 2; f.frequency.setValueAtTime(bright ? 1500 : 700, t); f.frequency.exponentialRampToValueAtTime(180, t + Math.max(0.09, dur * 0.8)); f.connect(this.env(t, 0.004, dur, g, this.bus.side)); this.osc(t, 'sawtooth', mtof(m), dur + 0.05, f); this.osc(t, 'square', mtof(m), dur + 0.05, f, 6); this.osc(t, 'sine', mtof(m), dur + 0.05, this.env(t, 0.004, dur, g * 0.65, this.bus.side)); }
  ep(t, m, dur, g) { // two-operator FM electric piano
    const c = this.a.ctx, f = mtof(m), mg = c.createGain(), o = this.osc(t, 'sine', f, dur + 0.1, this.env(t, 0.004, dur, g, this.bus.side)); mg.gain.setValueAtTime(f * 1.1, t); mg.gain.exponentialRampToValueAtTime(f * 0.08, t + dur * 0.5); this.osc(t, 'sine', f, dur + 0.1, mg); mg.connect(o.frequency); const tine = c.createGain(); tine.gain.setValueAtTime(f * 0.5, t); tine.gain.exponentialRampToValueAtTime(1, t + 0.08); this.osc(t, 'sine', f * 7, 0.12, tine); tine.connect(o.frequency);
  }
  piano(t, m, dur, g) { for (const [h, a, d] of [[1, 1, 1], [2, 0.5, 0.7], [3, 0.26, 0.5], [4, 0.16, 0.35], [6, 0.08, 0.2]]) this.osc(t, 'sine', mtof(m) * h * (1 + h * h * 0.00025), dur * d + 0.05, this.env(t, 0.002, dur * d, g * a, this.bus.side)); }
  lead(t, m, dur, g) { const c = this.a.ctx, f = c.createBiquadFilter(), e = this.env(t, 0.02, dur, g, this.bus.dry); f.type = 'lowpass'; f.frequency.value = 3200; f.Q.value = 1; f.connect(e); e.connect(this.bus.dl); this.osc(t, 'sawtooth', mtof(m), dur + 0.1, f, -5); this.osc(t, 'square', mtof(m), dur + 0.1, f, 5); }
  conga(t, f, g, slap) { const o = this.osc(t, 'sine', f * 1.12, 0.3, this.env(t, 0.001, slap ? 0.06 : 0.2, g, this.bus.dry)); o.frequency.exponentialRampToValueAtTime(f, t + 0.03); this.nz(t, 0.02, slap ? 2600 : 1200, 'bandpass', g * (slap ? 0.9 : 0.3), 1); }
  clave(t) { this.osc(t, 'sine', 2480, 0.06, this.env(t, 0.001, 0.045, 0.1, this.bus.dry)); }
  pad(t, m, dur, g) { const c = this.a.ctx, f = c.createBiquadFilter(), n = c.createGain(); f.type = 'lowpass'; f.frequency.setValueAtTime(350, t); f.frequency.linearRampToValueAtTime(1700, t + dur * 0.5); f.frequency.linearRampToValueAtTime(350, t + dur); n.gain.setValueAtTime(0, t); n.gain.linearRampToValueAtTime(g, t + dur * 0.35); n.gain.linearRampToValueAtTime(0, t + dur * 1.15); f.connect(n).connect(this.bus.dry); for (const d of [-8, 7]) this.osc(t, 'sawtooth', mtof(m), dur * 1.2, f, d); }
  // ---- arrangement
  note(step, t, s16) {
    const S = this.song, bar = step >> 4, s = step & 15, sec = bar >> 3, r = this.r, h = () => 0.85 + r() * 0.3;
    if (this.station === 0) {
      const [ch, root] = S.pr[bar % 4], K = 60 + S.key, brk = sec === 3 && bar % 8 < 6, full = sec !== 0;
      if (!brk) { if (s === 0 || s === 8 || (s === 7 && bar % 2) || (s === 10 && bar % 4 === 3)) this.kick(t); if (s === 4 || s === 12) this.clap(t); this.hat(t, s % 4 === 2, (s % 4 === 2 ? 0.07 : s % 2 ? 0.03 : 0.05) * h()); if (bar % 8 === 7 && s > 11) this.nz(t, 0.09, 420 - s * 12, 'bandpass', 0.35, 3); }
      for (const [q, o, l] of S.bass) if (q === s) this.bass(t, 36 + S.key + root + o - (root > 4 ? 12 : 0), s16 * l * 1.4, 0.24, true);
      if (s === 0 || (s === 6 && bar % 2 === 0) || (s === 10 && full)) for (const n of ch) this.ep(t, K + n, s === 0 ? s16 * 6 : s16 * 2.2, 0.05 * h());
      if (full && (sec % 2 === 0 || brk)) for (const [q, m, l] of S.mel) if (q === (step & 31)) this.lead(t, K + 12 + m, s16 * l * 1.6, 0.045);
    } else if (this.station === 1) {
      const [ch, root] = S.pr[bar % 4], K = 60 + S.key, brk = sec === 2 && bar % 8 < 7;
      if (!brk && s % 4 === 0) this.kick(t, 0.72); if (!brk && s % 4 === 2) this.hat(t, true, 0.06); if (s % 2) this.hat(t, false, 0.025 * h()); if (!brk && (s === 4 || s === 12)) this.clap(t, 0.17);
      const cl = bar % 2 ? [2, 4] : [0, 3, 6]; if (cl.includes(s >> 1 | 0) && s % 2 === 0 || (bar % 2 === 0 && s === 12)) if (sec % 3) this.clave(t);
      const cg = { 2: 1, 3: 0, 4: 2, 6: 1, 8: 2, 10: 1, 11: 0, 12: 2, 14: 3, 15: 3 }[s]; if (cg != null && sec > 0) this.conga(t, cg === 3 ? 185 : cg === 0 ? 250 : 262, [0.16, 0.2, 0.18, 0.36][cg] * h(), cg === 2);
      if (s === 0 && bar % 8 === 0) this.bass(t, 36 + S.key + root, s16 * 2, 0.2); const nx = S.pr[(bar + 1) % 4][1]; if (s === 6) this.bass(t, 36 + S.key + root + 7, s16 * 4, 0.24); if (s === 12) this.bass(t, 36 + S.key + nx, s16 * 5, 0.26);
      const mt = bar % 2 ? [0, 3, 6, 8, 11, 14] : [0, 2, 3, 6, 9, 11, 14]; const k = mt.indexOf(s); if (k >= 0 && sec !== 0) { const n = k % 2 ? ch[1 + (k >> 1) % (ch.length - 1)] : ch[0]; this.piano(t, K + n, s16 * 2.4, 0.09 * h()); this.piano(t, K + 12 + n, s16 * 2.4, 0.07 * h()); if (k === 0) this.piano(t, K + ch[2], s16 * 3, 0.05); }
      if (sec === 4 || brk) for (const [q, m, l] of S.mel) if (q === (step & 31) && q % 2 === 0) this.lead(t, K + 12 + m, s16 * l * 1.3, 0.035);
    } else {
      const seg = bar >> 1, [ch, root] = S.pr[seg % 4], K = 60 + S.key;
      if (step % 32 === 0) { for (const n of ch) this.pad(t, K + n - (n > 11 ? 12 : 0), s16 * 32, 0.035); this.osc(t, 'sine', mtof(36 + S.key + root), s16 * 32, this.env(t, 0.8, s16 * 30, 0.2, this.bus.dry)); }
      if (s % 2 === 0 && r() < 0.34) { const e = ch[r() * ch.length | 0], g = 0.05 + r() * 0.04, d = this.env(t, 0.005, 1.4, g, this.bus.dry); d.connect(this.bus.dl); this.osc(t, 'sine', mtof(K + 12 + e), 1.6, d); this.osc(t, 'triangle', mtof(K + 24 + e), 0.5, this.env(t, 0.003, 0.35, g * 0.25, this.bus.dl)); }
      if (bar > 7) { if (s === 0) this.kick(t, 0.32); if (s === 8) this.nz(t, 0.09, 1900, 'bandpass', 0.06, 1.2); if (s % 4 === 2) this.hat(t, false, 0.014); }
    }
  }
}
