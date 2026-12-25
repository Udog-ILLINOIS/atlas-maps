// Pure geometry of the street photos: distances, bearings, which photo to step to. Runs in Node too.
import { x2lon, y2lat, lon2x, lat2y } from '../engine/camera.js';
import { hav } from '../ui/util.js';
export { hav };
export const norm = d => ((d % 360) + 360) % 360, turn = (a, b) => ((b - a + 540) % 360 + 360) % 360 - 180;
export const bearing = (a, b) => norm(Math.atan2((b[0] - a[0]) * Math.cos((a[1] + b[1]) / 2 * Math.PI / 180), b[1] - a[1]) * 180 / Math.PI);
export const tileAt = ([lon, lat], z) => { const n = 2 ** z; return { z, x: Math.floor(lon2x(lon) * n), y: Math.floor(lat2y(lat) * n) }; };
export const fromTile = (t, E, x, y) => { const n = 2 ** t.z; return [x2lon((t.x + x / E) / n), y2lat((t.y + y / E) / n)]; };
/** the tiles of zoom z within r metres of a point */
export function tilesNear(p, r, z) {
  const m = 40075016.686 * Math.cos(p[1] * Math.PI / 180), d = r / m, n = 2 ** z, X = lon2x(p[0]), Y = lat2y(p[1]), o = [];
  for (let y = Math.floor((Y - d) * n); y <= Math.floor((Y + d) * n); y++) for (let x = Math.floor((X - d) * n); x <= Math.floor((X + d) * n); x++) o.push({ z, x: (x + n) % n, y }); return o;
}
export const bboxAround = ([lon, lat], r) => { const a = r / 111195, b = a / Math.max(.05, Math.cos(lat * Math.PI / 180)); return [lon - b, lat - a, lon + b, lat + a]; };
const IDEAL = 10, FAR = 42;
/**
 * The places one can step to from a photo, at most one for every 60 degrees and four in all. Mapping cars take a photo every 2.5 m, so the photo
 * about 10 m on is taken instead of the very next. The same drive (sequence) wins, then the same kind of photo.
 * cur {id, lonlat, heading, pano, seq}; points [{id, lonlat, heading, pano, seq}]; links [{id, lonlat, rel}] = the neighbours in the sequence
 */
export function pickSteps(cur, points, links = []) {
  const nx = links.find(l => l.rel === 'next'), pv = links.find(l => l.rel === 'prev'), off = typeof cur.heading !== 'number' ? 0 : nx ? cur.heading - bearing(cur.lonlat, nx.lonlat) : pv ? cur.heading - bearing(pv.lonlat, cur.lonlat) : 0; // some rigs do not point their picture's middle along the drive
  const C = [], seen = new Set([cur.id]);
  for (const p of [...points, ...links]) {
    if (seen.has(p.id) || !p.lonlat) continue; seen.add(p.id); const d = hav(cur.lonlat, p.lonlat), link = links.find(l => l.id === p.id), same = !!link || p.seq && p.seq === cur.seq; if (d < 1.2 || d > (link ? 400 : FAR)) continue;
    const b = bearing(cur.lonlat, p.lonlat); if (!same && p.pano === false && Math.abs(turn(p.heading ?? b, b)) > 60) continue; // a single photo that looks elsewhere is no step ahead
    if (!same && cur.pano && p.pano === false) continue;
    // a photo of another pass counts as a side street or the road ahead, not as the lane next to this one: its own direction must run along the step
    if (!link && p.pano && (!same && d < 7 || typeof p.heading === 'number' && Math.abs(Math.cos((p.heading - (same ? off : 0) - b) * Math.PI / 180)) < .8)) continue;
    C.push({ id: p.id, lonlat: p.lonlat, bearing: b, dist: d, rel: link?.rel, cost: Math.abs(Math.min(d, 60) - IDEAL) + (d < 5 ? 6 : 0) + (same ? 0 : 9) + (p.pano === cur.pano || p.pano === undefined ? 0 : 6) });
  }
  C.sort((a, b) => a.cost - b.cost); const o = []; for (const c of C) if (o.length < 4 && !o.some(x => Math.abs(turn(x.bearing, c.bearing)) < 60)) o.push(c); return o;
}
/** the step nearest to a direction, if any lies within `within` degrees of it */
export const stepToward = (steps, dir, within = 70) => { let b = null, d = within; for (const s of steps) { const a = Math.abs(turn(dir, s.bearing)); if (a <= d) { d = a; b = s; } } return b; };
/** nearest point of the drawn lines to p, within max metres */
export function snapTo(lines, p, max) {
  const k = Math.cos(p[1] * Math.PI / 180) * 111195; let best = null, bd = max;
  for (const l of lines) for (let i = 0; i < l.pts.length; i++) { const a = l.pts[Math.max(0, i - 1)], b = l.pts[i], ax = (a[0] - p[0]) * k, ay = (a[1] - p[1]) * 111195, dx = (b[0] - a[0]) * k, dy = (b[1] - a[1]) * 111195, f = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(ax + dx * f, ay + dy * f); if (d < bd) { bd = d; best = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; } }
  return best && { lonlat: best, dist: bd };
}
export const LICENCES = { 'CC-BY-SA-4.0': ['CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/'], 'CC-BY-4.0': ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'], 'CC-BY-NC-SA-4.0': ['CC BY-NC-SA 4.0', 'https://creativecommons.org/licenses/by-nc-sa/4.0/'], 'CC0-1.0': ['CC0 1.0', 'https://creativecommons.org/publicdomain/zero/1.0/'], 'etalab-2.0': ['Licence Ouverte 2.0', 'https://www.etalab.gouv.fr/licence-ouverte-open-licence/'] };
/** the date as the camera saw it: taken from the text, never moved to the reader's time zone */
export function photoDate(iso) { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(iso || ''); if (!m || +m[1] < 1990) return ''; return new Date(Date.UTC(+m[1], m[2] - 1, +m[3])).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }); }
