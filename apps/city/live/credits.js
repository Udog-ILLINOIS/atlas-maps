// Credit lines for the data behind the picture at one spot, from what the world says it uses. Loaded when the map first opens.
import { creditOf } from './ground/photos.js';
import { CREDIT as TERRAIN } from './ground/terrain.js';
import { usgs, ign } from './shapes/providers.js';
/** o: { photos: ids in use ('usgs s2'), scans: scan sources in use, lon, lat } */
export function sourceCredits({ photos, scans, lon, lat }) {
  const o = creditOf(photos); if (photos) o.push(TERRAIN); if (scans) for (const p of [usgs, ign]) if (p.near(lon, lat)) o.push(p.attribution); return [...new Set(o)];
}
