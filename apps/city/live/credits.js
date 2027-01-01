// Credit lines for the data behind the picture at one spot, from what the world says it is using. The licences ask for them to be seen.
import { creditOf } from './ground/photos.js';
import { airCredit } from './air/sources.js';
import { CREDIT as TERRAIN } from './ground/terrain.js';
import { CURB_CREDIT, curbsAt } from './curbs/index.js';
import { supplier } from './records/index.js';
import { covers, CREDIT as HOMES } from './homes/index.js';
import { usgs, ign } from './shapes/providers.js';
import { LIVE_CREDIT } from '../../../core/source.js';
/** An address inside a credit line becomes its link. */
const split = t => { const m = /\s*(https?:\/\/\S+)\s*$/.exec(t); return m ? [t.slice(0, m.index).replace(/\s*-$/, ''), m[1]] : [t, null]; };
/** o: { photos: photo ids in use ('usgs s2'), scans: names of scan surveys in use, measured: building heights in use, lon, lat } -> [[text, link or null], ...] */
export function sourceCredits({ photos, scans, measured, fronts, air, lon, lat }) {
  const o = LIVE_CREDIT.map(c => [...c]); if (measured) o.push(['Overture Maps Foundation', 'https://docs.overturemaps.org/attribution/']);
  if (measured) { const s = supplier(lon, lat); if (s) o.push([s.attribution, s.link]); } if (fronts) o.push(['Building fronts from street photos: Mapillary contributors, CC BY-SA 4.0', 'https://www.mapillary.com/']);
  if (covers(lon, lat)) o.push([HOMES.attribution, HOMES.link]);
  if (scans) for (const p of [usgs, ign]) if (p.near(lon, lat)) o.push([p.attribution, null]);
  for (const t of airCredit(air)) o.push(split(t));
  for (const t of creditOf(photos)) o.push(split(t)); if (photos) o.push([TERRAIN, 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md']);
  if (curbsAt(lon, lat)) o.push(CURB_CREDIT);
  return o.filter((c, i) => o.findIndex(q => q[0] === c[0]) === i);
}
