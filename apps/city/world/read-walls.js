// What was read off street photos about the walls of a home (live/photos/read-front.js), laid onto the walls of its outline. No three.js.
import { W } from './openings.js';
/** e.read = { spans: [[m0, m1]..] metres of the wall that were read, windows: [[m0, m1, y0, y1]..], door, wall, mat, trust } for each wall of E with a reading -> the surest of them or null */
export function readWalls(E, readings) {
  let best = null; if (readings) for (const e of E) for (const r of readings) {
    const ux = (e.cx - e.ax) / e.l, uz = (e.cz - e.az) / e.l, at = p => (p[0] - e.ax) * ux + (p[1] - e.az) * uz, off = p => Math.abs((p[0] - e.ax) * uz - (p[1] - e.az) * ux), m0 = at(r.a), m1 = at(r.b); if (off(r.a) > 1 || off(r.b) > 1 || m1 - m0 < .9 * r.len || m0 < -1 || m1 > e.l + 1) continue;
    const o = e.read ||= { spans: [], windows: [], door: null, trust: 0 }; o.spans.push([m0, m1]); for (const w of r.windows) o.windows.push([w[0] + m0, w[1] + m0, w[2], w[3]]); if (r.door && !o.door) o.door = [r.door[0] + m0, r.door[1] + m0, ...r.door.slice(2)]; if (r.trust > o.trust) { o.trust = r.trust; o.wall = r.wall; o.mat = r.mat; } if (!best || o.trust > best.trust) best = o;
  } return best;
}
/** Is this stretch of the wall free of read windows? */
export const clear = (rd, a, b, y0, y1) => !rd || rd.windows.every(w => w[1] <= a || w[0] >= b || w[3] <= y0 || w[2] >= y1);
/** Where a door w metres wide fits between the windows that were seen: as near as can be to where custom would put it; null if nowhere */
export function doorway(rd, l, want, w, y0, y1) { let best = null; for (let m = w / 2 + .3; m <= l - w / 2 - .3; m += .1) if (clear(rd, m - w / 2 - .18, m + w / 2 + .18, y0, y1) && (best === null || Math.abs(m - want) < Math.abs(best - want))) best = m; return best; }
/** Was this place of the wall read? */
export const seen = (rd, m) => !!rd && rd.spans.some(s => m > s[0] && m < s[1]);
/** What kind of window has these measures */
export const kindOf = (H, w, h, y0) => h < .8 && y0 < 1.3 ? W.FIXED : w > 2 ? W.WIDE : w > h * .95 ? W.PAIR : H.kind === W.CASEMENT ? W.CASEMENT : W.SASH;
