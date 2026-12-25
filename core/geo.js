// Web Mercator, tile math and the local metric frame. Spherical earth (mean radius) everywhere, so haversine and toLocal agree.
export const R = 6371008.8, BBOX = [-80.290, 25.700, -80.110, 25.870];
const D = Math.PI / 180, KY = R * D, MAXLAT = 85.0511287798066;
// The local metric frame is centred on Miami unless a page moves it. Set it once, before any graph, tile or sim is built,
// and set the same value inside every worker: numbers made in different frames must never meet.
export let LON0 = -80.2, LAT0 = 25.785;
let KX = KY * Math.cos(LAT0 * D);
export function setOrigin(lon, lat) { LON0 = lon; LAT0 = lat; KX = KY * Math.cos(lat * D); }

export function lonLatToWorld(lon, lat) {
  const s = Math.sin(Math.max(-MAXLAT, Math.min(MAXLAT, lat)) * D);
  return [lon / 360 + 0.5, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
}
export function worldToLonLat(x, y) {
  return [(x - 0.5) * 360, Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / D];
}
/** Tile containing the point, as [x, y]. */
export function lonLatToTile(lon, lat, z) {
  const n = 2 ** z, [x, y] = lonLatToWorld(lon, lat), c = v => Math.max(0, Math.min(n - 1, Math.floor(v * n)));
  return [c(x), c(y)];
}
/** [west, south, east, north] in degrees. */
export function tileBounds(z, x, y) {
  const n = 2 ** z, a = worldToLonLat(x / n, (y + 1) / n), b = worldToLonLat((x + 1) / n, y / n);
  return [a[0], a[1], b[0], b[1]];
}
export function haversine(a, b) {
  const s1 = Math.sin((b[1] - a[1]) * D / 2), s2 = Math.sin((b[0] - a[0]) * D / 2);
  const h = s1 * s1 + Math.cos(a[1] * D) * Math.cos(b[1] * D) * s2 * s2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export const toLocal = (lon, lat) => [(lon - LON0) * KX, (lat - LAT0) * KY];
export const fromLocal = (e, n) => [LON0 + e / KX, LAT0 + n / KY];
/** Converter for one tile's integer coordinates straight to local metres: f(px, py) -> [e, n]. */
export function tileToLocal(z, x, y, extent) {
  const n = 2 ** z;
  return (px, py) => { const p = worldToLonLat((x + px / extent) / n, (y + py / extent) / n); return toLocal(p[0], p[1]); };
}
