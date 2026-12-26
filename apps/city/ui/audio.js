// All sound is synthesised here at start-up; no samples are loaded.
import { settings, onSetting } from './settings.js';
const TAU = Math.PI * 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), C_SOUND = 343;
const rand = (() => { let s = 7; return () => (s = Math.imul(s, 1103515245) + 12345 & 0x7fffffff) / 0x7fffffff; })();

// Engine classes: cylinders, reference rpm of the loop, body resonances, roughness.
export const ENGINES = {
  compact: { cyl: 4, idle: 850, max: 6500, res: [[180, 5, 1], [420, 4, 0.7], [1150, 3, 0.35]], rough: 0.25, gain: 0.5 },
  sedan: { cyl: 4, idle: 780, max: 6000, res: [[130, 5, 1], [340, 4, 0.7], [900, 3, 0.25]], rough: 0.22, gain: 0.5 },
  sport: { cyl: 6, idle: 950, max: 7800, res: [[210, 4, 1], [620, 4, 0.8], [1700, 3, 0.5]], rough: 0.18, gain: 0.6 },
  muscle: { cyl: 8, idle: 700, max: 5800, res: [[85, 5, 1.2], [230, 4, 0.9], [680, 3, 0.4]], rough: 0.45, gain: 0.7 },
  van: { cyl: 4, idle: 700, max: 4500, res: [[95, 5, 1.1], [260, 4, 0.7], [1900, 5, 0.22]], rough: 0.4, gain: 0.55 },
  bike: { cyl: 2, idle: 1100, max: 9500, res: [[260, 4, 1], [780, 3, 0.8], [2100, 3, 0.5]], rough: 0.35, gain: 0.5 },
  electric: { cyl: 0, idle: 0, max: 12000, res: [], rough: 0, gain: 0.25 },
};

const NOISE_HZ = 48000;
export class GameAudio {
  constructor() { this.ctx = null; this.voices = 0; this.sirens = new Map(); this.cars = new Map(); this.last = {}; this.duck = 1; this.beds = {}; }
  /** Call inside a user gesture. */
  start(offline) {
    if (this.ctx) { this.ctx.resume?.(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    try { this.ctx = offline || new AC({ latencyHint: 'interactive' }); } catch { return false; }
    const c = this.ctx;
    this.master = c.createGain(); this.lim = c.createDynamicsCompressor();
    Object.assign(this.lim.threshold, { value: -9 }); this.lim.ratio.value = 12; this.lim.attack.value = 0.002; this.lim.release.value = 0.18; this.lim.knee.value = 6;
    this.master.connect(this.lim).connect(c.destination);
    this.fx = c.createGain(); this.music = c.createGain(); this.ui = c.createGain();
    this.fx.connect(this.master); this.music.connect(this.master); this.ui.connect(this.master);
    this.verb = c.createConvolver(); const room = () => { this.verb.buffer = this.impulse(1.6, 3.2); }; offline ? room() : setTimeout(room, 60); // the echo comes a moment later, so that no key press waits for it
    this.verbIn = c.createGain(); this.verbIn.gain.value = 0.35; this.verbIn.connect(this.verb).connect(this.fx);
    this.white = this.noise(2, 0); this.brown = this.noise(4, 1);
    this.applyVolume(); onSetting(k => (k.startsWith('vol') || k === 'muted') && this.applyVolume());
    this.buildBeds();
    if (!offline) c.resume?.();
    return true;
  }
  applyVolume() {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(settings.muted ? 0 : settings.volMaster, t, 0.03);
    this.fx.gain.setTargetAtTime(settings.volFx * this.duck, t, 0.05); this.ui.gain.setTargetAtTime(settings.volFx * 0.6, t, 0.03);
    this.music.gain.setTargetAtTime(settings.volMusic * 1.15, t, 0.05);
  }
  setDuck(v) { if (v !== this.duck) { this.duck = v; this.applyVolume(); } }
  suspend(on) { if (this.ctx) on ? this.ctx.suspend() : this.ctx.resume(); }
  /** Computes the noise ahead of the first key press, one piece per turn. */
  prepare() { for (const [i, a] of [[2, 0], [4, 1]].entries()) setTimeout(() => this.noiseData(...a), 40 + i * 40); }
  noiseData(sec, brown) {
    const k = sec + '|' + brown, had = (this.pre ??= new Map()).get(k); if (had) return had; const n = NOISE_HZ * sec, d = new Float32Array(n); let l = 0;
    for (let i = 0; i < n; i++) { const w = rand() * 2 - 1; if (brown) { l = (l + 0.02 * w) / 1.02; d[i] = l * 3.5; } else d[i] = w; }
    const f = NOISE_HZ / 20; for (let i = 0; i < f; i++) { const q = i / f; d[i] = d[i] * q + d[n - f + i] * (1 - q); } // loop seam
    this.pre.set(k, d); return d;
  }
  noise(sec, brown) { const d = this.noiseData(sec, brown), b = this.ctx.createBuffer(1, d.length, NOISE_HZ); b.copyToChannel(d, 0); return b; }
  impulse(sec, decay) {
    const n = this.ctx.sampleRate * sec | 0, b = this.ctx.createBuffer(2, n, this.ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); let lp = 0; for (let i = 0; i < n; i++) { const t = i / n; lp += (rand() * 2 - 1 - lp) * (0.6 - 0.45 * t); d[i] = lp * (1 - t) ** decay * (i < 900 ? i / 900 : 1); } }
    return b;
  }
  // Exhaust pulses through body resonances, one buffer = 8 engine cycles at 3000 rpm. Pitch follows by playbackRate.
  engineLoop(spec) { // computed in the background, half a loop at a time (up to 15 ms each); null until it is there
    this.loops ??= new Map(); const e = this.loops.get(spec); if (e) return e.length === 2 ? e : null; this.loops.set(spec, []); if (!this.ctx.resume || typeof OfflineAudioContext !== 'undefined' && this.ctx instanceof OfflineAudioContext) { this.engineHalf(spec, 0); this.engineHalf(spec, 1); return this.loops.get(spec); } this.jobs = (this.jobs || Promise.resolve()).then(async () => { for (const load of [0, 1]) { await new Promise(r => setTimeout(r, 40)); this.engineHalf(spec, load); } }); return null;
  }
  engineHalf(spec, load) {
    const sr = this.ctx.sampleRate, rpm = 3000, cyc = sr * 120 / rpm, n = Math.round(cyc * 8), out = this.loops.get(spec);
    {
      const x = new Float32Array(n), y = new Float32Array(n);
      if (!spec.cyl) { for (let i = 0; i < n; i++) { const p = i / n * TAU; y[i] = Math.sin(p * 240) * 0.3 + Math.sin(p * 720) * 0.12 + Math.sin(p * 1440) * 0.06; } }
      else {
        for (let k = 0; k < 8 * spec.cyl; k++) {
          const uneven = spec.cyl === 8 ? [0, 0.12, -0.08, 0.05, 0, -0.1, 0.1, -0.04][k % 8] : spec.cyl === 2 ? [0, 0.22][k % 2] : 0;
          const at = (k + uneven) * cyc / spec.cyl, amp = 1 - spec.rough * rand(), len = sr * (load ? 0.0035 : 0.0055);
          for (let j = 0; j < len * 3; j++) { const u = j / len; x[Math.floor(at + j + n) % n] += amp * (Math.exp(-u * 2.2) * Math.sin(u * Math.PI) + (rand() - 0.5) * (load ? 0.35 : 0.12) * Math.exp(-u * 2)); }
        }
        for (const [f, q, g] of spec.res) { // run twice so the resonance wraps around the loop
          const w = TAU * f / sr, al = Math.sin(w) / (2 * q), a0 = 1 + al, b0 = al / a0, a1 = -2 * Math.cos(w) / a0, a2 = (1 - al) / a0; let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
          for (let p = 0; p < 2; p++) for (let i = 0; i < n; i++) { const o = b0 * (x[i] - x2) - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = o; if (p) y[i] += o * g * 3; }
        }
        for (let i = 0; i < n; i++) y[i] = Math.tanh((y[i] + x[i] * (load ? 0.35 : 0.12)) * (load ? 2.2 : 1.2));
      }
      let e = 0; for (const v of y) e += v * v; const k = 0.22 / Math.sqrt(e / n || 1); const b = this.ctx.createBuffer(1, n, sr), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = y[i] * k; out.push(b);
    }
  }
  makeEngine(cls) {
    const c = this.ctx, spec = ENGINES[cls] || ENGINES.sedan, loop = this.engineLoop(spec); if (!loop) return null; const [off, on] = loop, g = c.createGain(), lp = c.createBiquadFilter(), pan = c.createStereoPanner(), go = c.createGain(), gn = c.createGain();
    g.gain.value = 0; lp.type = 'lowpass'; lp.frequency.value = 900; const src = [off, on].map((b, i) => { const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.connect(i ? gn : go); s.start(0, rand() * b.duration); return s; });
    go.connect(lp); gn.connect(lp); lp.connect(g).connect(pan).connect(this.fx);
    return { spec, cls, g, lp, pan, go, gn, src, stop() { g.gain.setTargetAtTime(0, c.currentTime, 0.08); for (const s of src) s.stop(c.currentTime + 0.5); } };
  }
  setEngine(e, rpm, load, gain, pan = 0, rate = 1) {
    const t = this.ctx.currentTime, r = clamp(rpm / 3000 * rate, 0.15, 4);
    for (const s of e.src) s.playbackRate.setTargetAtTime(r, t, 0.03);
    e.gn.gain.setTargetAtTime(0.15 + load * 0.85, t, 0.06); e.go.gain.setTargetAtTime(0.75 - load * 0.45, t, 0.06);
    e.lp.frequency.setTargetAtTime(350 + r * 1100 + load * 2600, t, 0.05); e.g.gain.setTargetAtTime(gain * e.spec.gain, t, 0.05); e.pan.pan.setTargetAtTime(clamp(pan, -1, 1), t, 0.05);
  }
  loopNoise(buf, type, f, q) {
    const c = this.ctx, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = buf; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0; s.connect(b).connect(g).connect(this.fx); s.start(0, rand()); return { s, b, g };
  }
  buildBeds() {
    this.beds = { skid: this.loopNoise(this.white, 'bandpass', 1350, 5), skid2: this.loopNoise(this.white, 'bandpass', 2300, 9), wind: this.loopNoise(this.brown, 'lowpass', 700, 0.5), tyre: this.loopNoise(this.brown, 'bandpass', 420, 0.6), rain: this.loopNoise(this.white, 'highpass', 2600, 0.4), rainLow: this.loopNoise(this.brown, 'bandpass', 900, 0.4), surf: this.loopNoise(this.brown, 'lowpass', 900, 0.4), city: this.loopNoise(this.brown, 'lowpass', 240, 0.4), rotor: this.loopNoise(this.brown, 'lowpass', 220, 1) };
    const lfo = this.ctx.createOscillator(), lg = this.ctx.createGain(); lfo.frequency.value = 11; lg.gain.value = 0; lfo.connect(lg).connect(this.beds.rotor.g.gain); lfo.start(); this.beds.rotorLfo = lg;
  }
  bed(n, v, tc = 0.15) { const b = this.beds[n]; if (b && Math.abs((b.v ?? -1) - v) > 0.002) { b.v = v; b.g.gain.setTargetAtTime(v, this.ctx.currentTime, tc); } }

  // Listener-relative placement for one-shots
  place(p) {
    if (!p || !this.ear) return { gain: 1, pan: 0, lp: 18000 };
    const dx = p.x - this.ear.x, dz = p.z - this.ear.z, d = Math.hypot(dx, dz), r = dx * Math.cos(this.ear.yaw) + dz * Math.sin(this.ear.yaw);
    return { gain: 1 / (1 + (d / 14) ** 1.5), pan: d > 1 ? clamp(r / d * 0.8, -1, 1) : 0, lp: clamp(18000 / (1 + d / 60), 900, 18000), d };
  }
  out(pl, send = 0.25) {
    const c = this.ctx, g = c.createGain(), f = c.createBiquadFilter(), p = c.createStereoPanner(); f.type = 'lowpass'; f.frequency.value = pl.lp; g.gain.value = pl.gain; p.pan.value = pl.pan; g.connect(f).connect(p).connect(this.fx);
    if (send) { const s = c.createGain(); s.gain.value = send; f.connect(s).connect(this.verbIn); } return g;
  }
  burst(dst, { f = 1000, q = 0.7, type = 'bandpass', dur = 0.2, gain = 1, at = 0, sweep = 0, attack = 0.001 }) {
    const c = this.ctx, t = c.currentTime + at, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.white; b.type = type; b.frequency.setValueAtTime(f, t); if (sweep) b.frequency.exponentialRampToValueAtTime(sweep, t + dur); b.Q.value = q;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(b).connect(g).connect(dst); s.start(t, rand() * 1.5, dur + 0.05);
  }
  tone(dst, { f = 440, to = 0, type = 'sine', dur = 0.1, gain = 0.3, at = 0, attack = 0.002 }) {
    const c = this.ctx, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g).connect(dst); o.start(t); o.stop(t + dur + 0.02);
  }
  limit(name, ms) { const n = performance.now(); if (n - (this.last[name] || -1e9) < ms) return false; this.last[name] = n; return true; }
  shot(p, kind = 'pistol') {
    if (!this.ctx || !this.limit('shot' + (p ? 'n' : ''), 30)) return; const pl = this.place(p); if (pl.gain < 0.01) return; const o = this.out(pl, 0.9), big = kind === 'shotgun' ? 1.5 : kind === 'rifle' ? 1.2 : kind === 'smg' ? 0.8 : 1;
    this.burst(o, { f: 2400, q: 0.3, dur: 0.05, gain: 0.9 * big }); this.burst(o, { f: 900 / big, q: 0.5, dur: 0.16 * big, gain: 0.7, sweep: 220 }); this.tone(o, { f: 170 / big, to: 45, dur: 0.12 * big, gain: 0.8 }); this.burst(o, { f: 3600, q: 2, dur: 0.02, gain: 0.25, at: 0.055 });
  }
  impact(p, s = 0.5, kind = 'metal') {
    if (!this.ctx || !this.limit('impact', 70)) return; const pl = this.place(p); pl.gain *= clamp(s, 0.08, 1); if (pl.gain < 0.01) return; const o = this.out(pl, 0.3);
    this.tone(o, { f: 95, to: 38, dur: 0.18 + s * 0.12, gain: 0.9 }); this.burst(o, { f: 700, q: 0.4, dur: 0.12 + s * 0.2, gain: 0.7, sweep: 260 });
    if (kind === 'metal') for (const f of [311, 523, 877, 1390]) this.tone(o, { f: f * (0.9 + rand() * 0.2), dur: 0.1 + rand() * 0.25 * s, gain: 0.06 + 0.07 * s, type: 'triangle' });
    if (s > 0.55) for (let i = 0; i < 9; i++) this.burst(o, { f: 4200 + rand() * 4500, q: 14, dur: 0.05 + rand() * 0.07, gain: 0.35, at: 0.04 + rand() * 0.3 });
  }
  horn(p, on = true) { if (!this.ctx || !this.limit('horn' + (p ? 'n' : ''), 240)) return; const o = this.out(this.place(p), 0.2); for (const f of [392, 494]) { this.tone(o, { f, type: 'sawtooth', dur: 0.32, gain: 0.12, attack: 0.02 }); } }
  step(surface = 'hard', run = false, p = null) { if (!this.ctx || !this.limit('step', 120)) return; const pl = this.place(p); pl.gain *= run ? 0.4 : 0.22; const o = this.out(pl, 0.05); if (surface === 'sand') this.burst(o, { f: 700, q: 0.4, dur: 0.13, gain: 0.5, attack: 0.03 }); else { this.burst(o, { f: 1100 + rand() * 500, q: 0.8, dur: 0.045, gain: 0.9 }); this.tone(o, { f: 120, to: 60, dur: 0.05, gain: 0.5 }); } }
  punch(p) { if (!this.ctx) return; const o = this.out(this.place(p), 0.08); this.tone(o, { f: 150, to: 50, dur: 0.1, gain: 0.8 }); this.burst(o, { f: 500, q: 0.6, dur: 0.07, gain: 0.6 }); }
  splash(p) { if (!this.ctx) return; this.burst(this.out(this.place(p)), { f: 900, q: 0.3, dur: 0.9, gain: 0.8, sweep: 300, attack: 0.03 }); }
  door(p) { if (!this.ctx) return; const o = this.out(this.place(p), 0.05); this.burst(o, { f: 380, q: 0.8, dur: 0.09, gain: 0.7 }); this.tone(o, { f: 110, to: 60, dur: 0.1, gain: 0.5 }); this.burst(o, { f: 2100, q: 3, dur: 0.025, gain: 0.25, at: 0.03 }); }
  alarm(p) { if (!this.ctx || !this.limit('alarm', 900)) return; const o = this.out(this.place(p), 0.3); for (let i = 0; i < 6; i++) this.tone(o, { f: i % 2 ? 1050 : 1320, type: 'square', dur: 0.12, gain: 0.05, at: i * 0.15 }); }
  /** A human-like voice, made from a buzz and noise through moving mouth resonances. shape: [[time 0..1, pitch, [formant1, formant2, formant3]], ...] */
  vocal(dst, { at = 0, dur = 0.5, shape, gain = 0.5, breath = 0.12, wobble = 0.02 }) {
    const c = this.ctx, t = c.currentTime + at, src = c.createOscillator(), n = c.createBufferSource(), e = c.createGain(), ng = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
    src.type = 'sawtooth'; n.buffer = this.white; n.loop = true; ng.gain.value = breath; lfo.frequency.value = 6 + rand() * 3; lg.gain.value = shape[0][1] * wobble; lfo.connect(lg).connect(src.frequency); n.connect(ng);
    e.gain.setValueAtTime(0.0001, t); e.gain.linearRampToValueAtTime(gain, t + Math.min(0.05, dur * 0.2)); e.gain.setValueAtTime(gain, t + dur * 0.7); e.gain.exponentialRampToValueAtTime(0.0001, t + dur); e.connect(dst);
    const F = [0, 1, 2].map(i => { const f = c.createBiquadFilter(), g = c.createGain(); f.type = 'bandpass'; f.Q.value = [7, 10, 12][i]; g.gain.value = [1, 0.75, 0.4][i]; src.connect(f); ng.connect(f); f.connect(g).connect(e); return f; });
    shape.forEach(([k, p, fm], i) => { const w = t + k * dur, to = (q, v) => (i ? q.exponentialRampToValueAtTime(v, w) : q.setValueAtTime(v, w)); to(src.frequency, p); F.forEach((f, j) => to(f.frequency, fm[j])); });
    for (const o of [src, n, lfo]) { o.start(t); o.stop(t + dur + 0.05); } return dur;
  }
  /** scream | shout | grunt, at a place in the world */
  voice(p, kind = 'shout', female = rand() < 0.5) {
    if (!this.ctx || !this.limit('voice', 160)) return false; const pl = this.place(p); if (pl.gain < 0.012) return false; const o = this.out(pl, 0.35), k = (female ? 1.75 : 1) * (0.92 + rand() * 0.18), m = female ? 1.14 : 1, V = (a, b2, d) => [a * m, b2 * m, d * m];
    if (kind === 'scream') this.vocal(o, { dur: 0.7 + rand() * 0.5, gain: 0.55, breath: 0.3, wobble: 0.05, shape: [[0, 210 * k, V(650, 1100, 2600)], [0.15, 420 * k, V(900, 1400, 2900)], [0.6, 390 * k, V(880, 1350, 2800)], [1, 230 * k, V(700, 1150, 2500)]] });
    else if (kind === 'grunt') this.vocal(o, { dur: 0.2, gain: 0.5, breath: 0.35, shape: [[0, 150 * k, V(520, 1000, 2400)], [1, 95 * k, V(400, 850, 2300)]] });
    else { this.vocal(o, { dur: 0.3, gain: 0.55, breath: 0.2, shape: [[0, 170 * k, V(480, 1900, 2600)], [0.4, 235 * k, V(560, 1800, 2600)], [1, 165 * k, V(350, 2200, 2900)]] }); if (rand() < 0.5) this.vocal(o, { at: 0.34, dur: 0.28, gain: 0.5, breath: 0.2, shape: [[0, 200 * k, V(700, 1150, 2500)], [1, 140 * k, V(420, 900, 2300)]] }); }
    return true;
  }
  /** Speech-like murmur as long as the text, for a person on the police radio (squawk box) or on air (host). The words are in the caption. Returns seconds. */
  murmur(text, how = 'police') {
    if (!this.ctx) return 0; const c = this.ctx, bus = c.createGain(), hp = c.createBiquadFilter(), lp = c.createBiquadFilter(), police = how === 'police', words = text.split(/\s+/).slice(0, 26); hp.type = 'highpass'; lp.type = 'lowpass'; hp.frequency.value = police ? 480 : 110; lp.frequency.value = police ? 2700 : 6500;
    if (police) { const w = c.createWaveShaper(), q = new Float32Array(257); for (let i = 0; i < 257; i++) q[i] = Math.tanh((i / 128 - 1) * 5); w.curve = q; hp.connect(w).connect(lp); } else hp.connect(lp); lp.connect(bus); bus.gain.value = police ? 0.16 : 0.5; bus.connect(police ? this.fx : this.music);
    let t = police ? 0.16 : 0.05, seed = 0; for (const ch of text) seed = seed * 31 + ch.charCodeAt(0) >>> 0; const r = () => ((seed = Math.imul(seed, 1103515245) + 12345 >>> 0) >>> 8) / 16777216, base = police ? 118 : 104, VO = [[700, 1200, 2500], [400, 2000, 2600], [320, 2300, 3000], [500, 900, 2400], [350, 800, 2300], [560, 1700, 2500]];
    if (police) this.burst(hp, { f: 1800, q: 0.5, dur: 0.12, gain: 0.5 });
    for (const w of words) { const n = Math.max(1, Math.min(4, Math.round(w.replace(/[^a-z]/gi, '').length / 2.6))); for (let i = 0; i < n; i++) { const d = 0.085 + r() * 0.05, p = base * (1 + (r() - 0.5) * 0.22) * (/[.?]$/.test(w) && i === n - 1 ? 0.82 : 1), a = VO[r() * 6 | 0], b = VO[r() * 6 | 0]; this.vocal(hp, { at: t, dur: d + 0.03, gain: 0.5, breath: 0.1, shape: [[0, p, a], [1, p * 0.95, b]] }); if (r() < 0.45) this.burst(hp, { f: 3200 + r() * 2500, q: 1, dur: 0.05, gain: 0.12, at: t - 0.02 }); t += d; } t += /[.,?]$/.test(w) ? 0.2 : 0.035; }
    if (police) this.burst(hp, { f: 1500, q: 0.4, dur: 0.1, gain: 0.5, at: t + 0.05 }); setTimeout(() => { try { bus.disconnect(); } catch {} }, (t + 1) * 1000); return t;
  }
  uiSound(k) {
    if (!this.ctx) return; const o = this.ui;
    if (k === 'move') this.tone(o, { f: 660, dur: 0.04, gain: 0.1, type: 'triangle' });
    if (k === 'ok') { this.tone(o, { f: 587, dur: 0.08, gain: 0.16, type: 'triangle' }); this.tone(o, { f: 880, dur: 0.13, gain: 0.14, at: 0.05, type: 'triangle' }); }
    if (k === 'back') { this.tone(o, { f: 587, dur: 0.07, gain: 0.13, type: 'triangle' }); this.tone(o, { f: 392, dur: 0.12, gain: 0.12, at: 0.05, type: 'triangle' }); }
    if (k === 'cash') [1175, 1568, 2093].forEach((f, i) => this.tone(o, { f, dur: 0.16, gain: 0.09, at: i * 0.055 }));
    if (k === 'msg') { this.tone(o, { f: 784, dur: 0.12, gain: 0.14 }); this.tone(o, { f: 1047, dur: 0.2, gain: 0.12, at: 0.09 }); }
    if (k === 'shutter') { this.burst(o, { f: 3000, dur: 0.03, gain: 0.6 }); this.burst(o, { f: 2000, dur: 0.05, gain: 0.5, at: 0.07 }); }
    if (k === 'star') { this.tone(o, { f: 220, type: 'sawtooth', dur: 0.22, gain: 0.08 }); this.tone(o, { f: 208, type: 'sawtooth', dur: 0.3, gain: 0.08, at: 0.12 }); }
    if (k === 'pass') [392, 494, 587, 784, 988].forEach((f, i) => { this.tone(o, { f, dur: 0.9 - i * 0.08, gain: 0.13, at: i * 0.09, type: 'triangle' }); this.tone(o, { f: f / 2, dur: 0.9, gain: 0.07, at: i * 0.09 }); });
    if (k === 'fail') [392, 370, 330, 247].forEach((f, i) => this.tone(o, { f, dur: 0.6, gain: 0.13, at: i * 0.16, type: 'triangle' }));
  }

  /** Per-frame continuous sounds. s = {ear:{x,z,yaw,vx,vz}, car, near:[cars], sirens:[], rain, coast, city, heli, speed} */
  frame(s, dt) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.ear = s.ear; const t = this.ctx.currentTime;
    if (s.car) {
      if (!this.mine || this.mine.cls !== s.car.cls) { this.mine?.stop(); this.mine = this.makeEngine(s.car.cls); }
      if (this.mine) this.setEngine(this.mine, s.car.rpm, s.car.load, 0.5);
      const sk = clamp(s.car.skid, 0, 1); this.bed('skid', sk * 0.5, 0.05); this.bed('skid2', sk * sk * 0.22, 0.05); this.beds.skid.b.frequency.setTargetAtTime(1050 + s.car.speed * 14, t, 0.1);
      this.bed('tyre', clamp(s.car.speed / 45, 0, 1) * 0.32); this.bed('wind', clamp((s.car.speed - 14) / 45, 0, 1) ** 1.4 * 0.5);
    } else { if (this.mine) { this.mine.stop(); this.mine = null; } for (const b of ['skid', 'skid2', 'tyre', 'wind']) this.bed(b, 0); }
    // up to 5 other engines, nearest first
    const seen = new Set();
    for (const v of (s.near || []).slice(0, 5)) { seen.add(v.id); let e = this.cars.get(v.id); if (!e) { e = this.makeEngine(v.cls); if (!e) continue; this.cars.set(v.id, e); } const pl = this.place(v); this.setEngine(e, 900 + v.speed * 130 % 2600 + 200, 0.35, pl.gain * 0.34, pl.pan, this.doppler(v, pl)); }
    for (const [id, e] of this.cars) if (!seen.has(id)) { e.stop(); this.cars.delete(id); }
    // sirens: three patterns, doppler from relative velocity
    seen.clear();
    for (const v of (s.sirens || []).slice(0, 4)) {
      seen.add(v.id); let o = this.sirens.get(v.id);
      if (!o) { const c = this.ctx, a = c.createOscillator(), b = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter(), p = c.createStereoPanner(); a.type = 'sawtooth'; b.type = 'square'; f.type = 'bandpass'; f.frequency.value = 1300; f.Q.value = 0.9; g.gain.value = 0; a.connect(f); b.connect(f); f.connect(g).connect(p).connect(this.fx); const sd = c.createGain(); sd.gain.value = 0.3; g.connect(sd).connect(this.verbIn); a.start(); b.start(); this.sirens.set(v.id, o = { a, b, g, p, ph: rand() * 6 }); }
      o.ph += dt; const pl = this.place(v), yelp = pl.d < 45, u = yelp ? (o.ph * 3.2) % 1 : 0.5 - 0.5 * Math.cos(o.ph * TAU / 4.6), f = (yelp ? 620 + 820 * (1 - Math.abs(u * 2 - 1)) : 560 + 760 * u) * this.doppler(v, pl);
      o.a.frequency.setTargetAtTime(f, t, 0.015); o.b.frequency.setTargetAtTime(f * 1.005, t, 0.015); o.g.gain.setTargetAtTime(Math.min(0.13, pl.gain * 0.2 + (pl.d < 250 ? 0.012 : 0)), t, 0.08); o.p.pan.setTargetAtTime(pl.pan, t, 0.08);
    }
    for (const [id, o] of this.sirens) if (!seen.has(id)) { o.g.gain.setTargetAtTime(0, t, 0.1); o.a.stop(t + 0.6); o.b.stop(t + 0.6); this.sirens.delete(id); }
    const inCar = s.car ? 0.6 : 1;
    this.bed('rain', s.rain * 0.13 * inCar, 0.6); this.bed('rainLow', s.rain * 0.3, 0.6); this.bed('city', s.city * 0.5, 0.8);
    const swell = 0.55 + 0.45 * Math.sin(t * 0.8) * Math.sin(t * 0.31 + 1); this.bed('surf', s.coast * 0.42 * swell * inCar, 0.4);
    if (s.heli) { const pl = this.place(s.heli); this.bed('rotor', Math.max(0.1, pl.gain) * 0.6); this.beds.rotorLfo.gain.setTargetAtTime(Math.max(0.1, pl.gain) * 0.5, t, 0.1); } else { this.bed('rotor', 0); this.beds.rotorLfo.gain.setTargetAtTime(0, t, 0.1); }
    if (s.coast > 0.25 && !s.night && !s.rain && rand() < dt * 0.22) this.gull();
    if (s.city > 0.4 && rand() < dt * 0.05) { const a = rand() * TAU, d = 60 + rand() * 80; this.last.hornn = 0; this.horn({ x: s.ear.x + Math.cos(a) * d, z: s.ear.z + Math.sin(a) * d }); }
  }
  doppler(v, pl) { const dx = v.x - this.ear.x, dz = v.z - this.ear.z, d = pl.d || 1, rel = ((v.vx || 0) - (this.ear.vx || 0)) * dx / d + ((v.vz || 0) - (this.ear.vz || 0)) * dz / d; return C_SOUND / (C_SOUND + clamp(rel, -120, 120)); }
  gull() { const o = this.out({ gain: 0.05 + rand() * 0.05, pan: rand() * 1.4 - 0.7, lp: 7000 }, 0.6), n = 2 + (rand() * 4 | 0); for (let i = 0; i < n; i++) { const f = 1500 + rand() * 350; this.tone(o, { f: f * 1.35, to: f * 0.8, type: 'sawtooth', dur: 0.22, gain: 0.35, at: i * 0.29, attack: 0.03 }); this.tone(o, { f: f * 2.02, to: f * 1.2, dur: 0.2, gain: 0.3, at: i * 0.29, attack: 0.03 }); } }
}
