// Sharp aerial photos of the ground, fetched live for the few hundred metres around the player. Only sources that are open and that a browser may ask directly.
// { id, z: finest useful zoom, box, url(z, x, y, size), credit }; first match with a picture wins. Plain tiles are 256 px; services that cut their own pictures (cut: true) give 512 px for four tiles at once.
const W = 40075016.6855785, cut = base => (z, x, y, s = 512) => { const w = W / 2 ** z, a = x * w - W / 2, b = W / 2 - y * w; return `${base}/exportImage?bbox=${a},${b - w},${a + w},${b}&bboxSR=3857&imageSR=3857&size=${s},${s}&format=jpg&f=image`; };
const wmts = (base, layer, style, set) => (z, x, y) => `${base}?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=${style}&TILEMATRIXSET=${set}&FORMAT=image/jpeg&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`;
export const AIR = [
  { id: 'cook', z: 20, cut: true, box: [[-88.27, 41.45, -87.52, 42.16]], url: cut('https://gis.cookcountyil.gov/imagery/rest/services/CookOrtho2025/ImageServer'), credit: 'Aerial photos: Cook County GIS, 2025' },
  { id: 'nyc', z: 20, box: [[-74.27, 40.49, -73.69, 40.92]], url: (z, x, y) => `https://maps.nyc.gov/xyz/1.0.0/photo/2022/${z}/${x}/${y}.png8`, credit: 'Aerial photos: NYC OTI, 2022' },
  { id: 'swisstopo', z: 20, box: [[5.95, 45.8, 10.5, 47.82]], url: (z, x, y) => `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/${z}/${x}/${y}.jpeg`, credit: '© swisstopo' },
  { id: 'pdok', z: 20, box: [[3.3, 50.74, 7.23, 53.6]], url: (z, x, y) => `https://service.pdok.nl/hwh/luchtfotorgb/wmts/v1_0/Actueel_orthoHR/EPSG:3857/${z}/${x}/${y}.jpeg`, credit: 'Luchtfoto: Beeldmateriaal Nederland, CC BY 4.0' },
  { id: 'basemap.at', z: 19, box: [[9.5, 46.37, 17.17, 49.02]], url: (z, x, y) => `https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/${z}/${y}/${x}.jpeg`, credit: 'Datenquelle: basemap.at' },
  { id: 'pnoa', z: 19, box: [[-9.4, 35.9, 4.4, 43.85], [-18.3, 27.5, -13.3, 29.5]], url: wmts('https://www.ign.es/wmts/pnoa-ma', 'OI.OrthoimageCoverage', 'default', 'GoogleMapsCompatible'), credit: 'PNOA © Instituto Geográfico Nacional de España' },
  { id: 'ign', z: 19, box: [[-5.2, 41.3, 9.6, 51.1], [55.2, -21.4, 55.9, -20.8], [-61.9, 14.3, -60.7, 16.6]], url: wmts('https://data.geopf.fr/wmts', 'ORTHOIMAGERY.ORTHOPHOTOS', 'normal', 'PM'), credit: '© IGN BD ORTHO' },
  { id: 'gsi', z: 18, box: [[122.8, 24, 146, 45.7]], url: (z, x, y) => `https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/${z}/${x}/${y}.jpg`, credit: '国土地理院 地理院タイル' },
  { id: 'naip', z: 18, cut: true, box: [[-125, 24.3, -66.8, 49.5]], url: cut('https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer'), credit: 'Aerial photos: USGS The National Map, USDA NAIP' },
];
export const airAt = (lon, lat) => AIR.filter(p => p.box.some(b => lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3]));
export const airCredit = ids => String(ids || '').split(' ').map(i => AIR.find(p => p.id === i)?.credit).filter(Boolean);
/** Which 512 px pieces (each one tile of zoom z) a ring of n x n pieces around a point (in tiles, fractional) holds, nearest first */
export function ring(tx, ty, n = 4) { const x0 = Math.round(tx) - n / 2, y0 = Math.round(ty) - n / 2, L = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = x0 + i, y = y0 + j; L.push([Math.hypot(x + .5 - tx, y + .5 - ty), x, y]); } return L.sort((a, b) => a[0] - b[0]).map(e => [e[1], e[2]]); }
/** Smaller and smaller copies of a square RGBA picture (sRGB bytes; averaging them so is close enough here), down to 2^levels less */
export function mips(d, n, levels) { const out = [d]; for (let l = 1; l < levels; l++) { const s = out[l - 1], m = n >> 1, o = new Uint8Array(m * m * 4); for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) { const a = (y * 2 * n + x * 2) * 4, b = a + n * 4, k = (y * m + x) * 4; for (let c = 0; c < 4; c++) o[k + c] = s[a + c] + s[a + 4 + c] + s[b + c] + s[b + 4 + c] + 2 >> 2; } out.push(o); n = m; } return out; }
