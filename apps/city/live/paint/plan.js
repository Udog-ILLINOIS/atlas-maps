// From what was seen on one block (read.js) to what is painted there. A centre line is never guessed to be solid: only where the photo shows it. Pure.
export const Y2 = 0, YD = 1, W1 = 2, WD = 3; // double yellow, dashed yellow, solid white, dashed white
const near = (v, x, d) => { let b = null, m = d; for (const q of v) { const e = Math.abs(q.x - x); if (e < m) { m = e; b = q; } } return b; };
const at = (p, x) => { for (let i = 0; i + 3 < p.length; i += 2) if (x <= p[i + 2] || i + 5 > p.length) return p[i + 1] + (p[i + 3] - p[i + 1]) * Math.max(0, Math.min(1, (x - p[i]) / (p[i + 2] - p[i] || 1))); return p[1]; };
/** Dashes that stand out from everything else on the road and keep a beat */
export const sureDash = c => c.sure >= .7 && c.over >= 2.3;
/** blocks: [{ len, lines, centre }] of one street, in order -> per block [{ t, a, b, dash, period, phase, p: [along, across, ..] }]; always: this street has a centre line even where none can be seen */
export function plan(blocks, always = false) {
  const all = blocks.flatMap(b => b.centre.filter(sureDash)), solidOf = b => b.lines.filter(l => l.yellow && l.kind === 1 && l.u >= 8 && l.up >= 14 && l.sure >= .82 && l.p.at(-2) - l.p[0] >= 24 && Math.abs((l.p[1] + l.p.at(-1)) / 2) < 2.4), any = all.length >= 2 || blocks.some(b => solidOf(b).length), P = all.map(c => c.period).sort((a, b) => a - b), per = P[P.length >> 1] || 7.6, D = per > 10 ? 3 : 2.3;
  return blocks.map(b => { const out = []; if (any || always) {
      const S = solidOf(b).map(l => ({ a: l.p[0] < 14 ? 0 : l.p[0], b: l.p.at(-2) > b.len - 14 ? b.len : l.p.at(-2), p: l.p })).sort((x, y) => x.a - y.a); for (let i = 1; i < S.length; i++) if (S[i].a < S[i - 1].b) S[i].a = S[i - 1].b; const T = S.filter(s => s.b - s.a > 8);
      const K = b.centre.filter(sureDash).map(c => ({ x: (c.a + c.b) / 2, o: c.o })); for (const s of T) { K.push({ x: s.a, o: at(s.p, s.a) }, { x: s.b, o: at(s.p, s.b) }); out.push({ t: Y2, a: s.a, b: s.b, p: cut(s.p, s.a, s.b) }); } K.sort((x, y) => x.x - y.x);
      if (!K.length) { const o = blocks.flatMap(q => q.centre.filter(sureDash).map(c => c.o)).sort((x, y) => x - y); K.push({ x: 0, o: o[o.length >> 1] || 0 }); } const line = K.flatMap(k => [k.x, k.o]); if (line.length === 2) line.push(b.len, line[1]);
      let x = 0; for (const s of [...T, { a: b.len, b: b.len }]) { if (s.a - x > 3) { const c = near(b.centre.filter(sureDash).map(c => ({ x: (c.a + c.b) / 2, c })), (x + s.a) / 2, 1e9)?.c; out.push({ t: YD, a: x, b: s.a, dash: D, period: c && Math.abs(c.period - per) < .5 ? c.period : per, phase: c ? c.phase : 0, p: cut(line, x, s.a) }); } x = Math.max(x, s.b); } }
    // parking, bicycle and turn lanes: white, unbroken; a parked car or a tree hides a stretch of it
    const W = b.lines.filter(l => !l.yellow && l.kind === 1 && l.up >= 15 && l.sure >= .75 && l.p.at(-2) - l.p[0] >= 15).sort((x, y) => x.p[0] - y.p[0]), J = []; for (const l of W) { const o = Math.abs((l.p[1] + l.p.at(-1)) / 2), L = l.p.at(-2) - l.p[0]; if (o < 2.5 && !(l.up >= 20 && (l.p[0] < 20 || l.p.at(-2) > b.len - 20)) || o >= 2.5 && L < 22) continue; if (out.some(q => q.t !== W1 && Math.abs(at(q.p, (l.p[0] + l.p.at(-2)) / 2) - (l.p[1] + l.p.at(-1)) / 2) < 2.4)) continue; /* no lane is that narrow */
      const j = J.find(j => l.p[0] - j.at(-2) < 60 && l.p[0] > j.at(-2) - 6 && Math.abs(j.at(-1) - l.p[1]) < .9); if (j) { let k = 0; while (k < l.p.length && l.p[k] <= j.at(-2)) k += 2; j.push(...l.p.slice(k)); } else J.push(l.p.slice()); }
    for (const p of J) { if (p[0] < 12) p.unshift(0, p[1]); if (p.at(-2) > b.len - 12 && p.at(-2) < b.len) p.push(b.len, p.at(-1)); if (p.length >= 4 && p.at(-2) - p[0] >= 15) out.push({ t: W1, a: p[0], b: p.at(-2), p }); } return out; });
}
function cut(p, a, b) { const o = [a, at(p, a)]; for (let i = 0; i < p.length; i += 2) if (p[i] > a + 1 && p[i] < b - 1) o.push(p[i], p[i + 1]); o.push(b, at(p, b)); return o; }
