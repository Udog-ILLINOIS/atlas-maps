// What is really painted on the streets of a place, where somebody has looked (seen.json, made by tools/paint.mjs). Elsewhere the mesher paints what is usual there.
import { toLocal } from '../../../../core/geo.js';
const N = 2 ** 14; let all = null; const done = new Map();
export const net = { load: async u => { const r = await fetch(u); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); } }; // replaced in tests
/** -> [{ t, period, dash, phase, p: [x, z, ..] in local metres }] of one z14 tile, or null */
export async function painted(x, y, at = toLocal) {
  const k = x + '/' + y; if (done.has(k)) return done.get(k); all ||= net.load(new URL('./seen.json', import.meta.url)).catch(() => { all = null; return null; }); const d = await all; if (!d) return null; const l = d.tiles[k]; let o = null;
  if (l) { o = []; for (const q of l) { const d = q.at(-1), p = []; let a = 0, b = 0; for (let i = 0; i < d.length; i += 2) { a += d[i]; b += d[i + 1]; const w = at((x + a / 32768) / N * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + b / 32768) / N))) * 180 / Math.PI); p.push(w[0], -w[1]); } o.push({ t: q[0], period: q[1] / 10, dash: q[2] / 10, phase: q[3] / 10, p }); } } done.set(k, o); return o;
}
export const forget = () => { done.clear(); all = null; };
