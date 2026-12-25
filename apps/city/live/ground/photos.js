// Aerial photos that anyone may use and that a browser may fetch directly, as 256 px web-mercator tiles. Best source for a point first.
// Only sources whose licence allows re-use with a credit are listed; map companies' photos (Google, Bing, Esri, Mapbox) are not open and are not here.
//   { id, z, box: [[w, s, e, n], ...], url(z, x, y), licence, credit, trust }   trust: how far the colours count (10 m satellite pixels mix roof, street and tree)
const q = o => Object.entries(o).map(([k, v]) => k + '=' + v).join('&'), wmts = (base, layer, set, style, z, x, y) => base + '?' + q({ SERVICE: 'WMTS', REQUEST: 'GetTile', VERSION: '1.0.0', LAYER: layer, STYLE: style, TILEMATRIXSET: set, FORMAT: 'image/jpeg', TILEMATRIX: z, TILEROW: y, TILECOL: x });
export const PHOTOS = [
  { id: 'usgs', z: 16, trust: 1, box: [[-125, 24.3, -66.8, 49.5], [-172, 51, -129.9, 71.5], [-160.6, 18.8, -154.7, 22.3], [-67.4, 17.6, -64.5, 18.6]], url: (z, x, y) => `https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/${z}/${y}/${x}`, licence: 'public domain', credit: 'Aerial photos: USGS The National Map, USDA NAIP' },
  { id: 'gsi', z: 16, trust: 1, box: [[122.8, 24, 146, 45.7]], url: (z, x, y) => `https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/${z}/${x}/${y}.jpg`, licence: 'free for apps that load the tiles live, credit and link required (GSI tile list page)', credit: '国土地理院 地理院タイル（全国最新写真）を加工して作成 https://maps.gsi.go.jp/development/ichiran.html' },
  { id: 'swisstopo', z: 16, trust: 1, box: [[5.95, 45.8, 10.5, 47.82]], url: (z, x, y) => `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/${z}/${x}/${y}.jpeg`, licence: 'open government data, credit required', credit: '© swisstopo' },
  { id: 'pdok', z: 16, trust: 1, box: [[3.3, 50.74, 7.23, 53.6]], url: (z, x, y) => `https://service.pdok.nl/hwh/luchtfotorgb/wmts/v1_0/Actueel_orthoHR/EPSG:3857/${z}/${x}/${y}.jpeg`, licence: 'CC BY 4.0', credit: 'Luchtfoto: Beeldmateriaal Nederland' },
  { id: 'basemap.at', z: 16, trust: 1, box: [[9.5, 46.37, 17.17, 49.02]], url: (z, x, y) => `https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/${z}/${y}/${x}.jpeg`, licence: 'CC BY 4.0', credit: 'Datenquelle: basemap.at' },
  { id: 'pnoa', z: 16, trust: 1, box: [[-9.4, 35.9, 4.4, 43.85], [-18.3, 27.5, -13.3, 29.5]], url: (z, x, y) => wmts('https://www.ign.es/wmts/pnoa-ma', 'OI.OrthoimageCoverage', 'GoogleMapsCompatible', 'default', z, x, y), licence: 'CC BY 4.0', credit: 'PNOA © Instituto Geográfico Nacional de España' },
  { id: 'ign', z: 16, trust: 1, box: [[-5.2, 41.3, 9.6, 51.1], [55.2, -21.4, 55.9, -20.8], [-61.9, 14.3, -60.7, 16.6]], url: (z, x, y) => wmts('https://data.geopf.fr/wmts', 'ORTHOIMAGERY.ORTHOPHOTOS', 'PM', 'normal', z, x, y), licence: 'Licence Ouverte 2.0', credit: '© IGN BD ORTHO' },
  // whole world, 10 m: enough for the colour of parks, fields, sand and large roofs. The 2016 mosaic is CC BY 4.0; later years are non-commercial and must not be used.
  { id: 's2', z: 14, trust: .5, box: [[-180, -84, 180, 84]], url: (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${z}/${y}/${x}.jpg`, licence: 'CC BY 4.0', credit: 'Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)' },
];
export const photosAt = (lon, lat) => PHOTOS.filter(p => p.box.some(b => lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3]));

/** Pixels of an image file, RGBA. Replaced in Node. */
export const io = {
  async bytes(u, signal) { const r = await fetch(u, { signal, credentials: 'omit' }); if (r.status === 404 || r.status === 400 || r.status === 204) return null; if (!r.ok) throw new Error('HTTP ' + r.status); return /^image\//.test(r.headers.get('content-type') || 'image/') ? new Uint8Array(await r.arrayBuffer()) : null; },
  async pixels(u8) { const b = await createImageBitmap(new Blob([u8]), { colorSpaceConversion: 'none' }), c = new OffscreenCanvas(b.width, b.height), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0); b.close(); const d = g.getImageData(0, 0, c.width, c.height); return { w: d.width, h: d.height, data: d.data }; },
};
/** White, black or empty: the source has nothing here. At the border of a country part of a picture is cut to white or black. */
export function blank({ data }) { let n = 0, k = 0; for (let i = 0; i < data.length; i += 4 * 37) { const m = data[i] + data[i + 1] + data[i + 2]; k++; if (m > 750 || m < 6) n++; } return n > k * .5; }

/** Photo tiles on the z16 pixel grid from the best source that has them; coarser sources are enlarged. */
export class Photos {
  constructor(lon, lat, { keep = 40, parallel = 4 } = {}) { this.src = photosAt(lon, lat); this.m = new Map(); this.keep = keep; this.max = parallel; this.q = 0; this.wq = []; this.bytes = 0; this.bad = new Map(); }
  raw(s, z, x, y) {
    const k = s.id + z + '/' + x + '/' + y; let p = this.m.get(k); if (p) { this.m.delete(k); this.m.set(k, p); return p; }
    p = (async () => { while (this.q >= this.max) await new Promise(r => this.wq.push(r)); this.q++; try { for (let i = 0; ; i++) try { const u = await io.bytes(s.url(z, x, y)); if (!u) return null; this.bytes += u.length; const o = await io.pixels(u); return blank(o) ? null : o; } catch (e) { if (i > 1) throw e; await new Promise(r => setTimeout(r, 500 << i)); } } finally { this.q--; this.wq.shift()?.(); } })();
    p.catch(() => this.m.delete(k)); this.m.set(k, p); if (this.m.size > this.keep) this.m.delete(this.m.keys().next().value); return p;
  }
  /** -> { data (RGBA 256 x 256), trust, id } or null */
  async tile(x, y) {
    for (const s of this.src) {
      if ((this.bad.get(s.id) || 0) > 3) continue; const d = 16 - s.z; let t; try { t = await this.raw(s, s.z, x >> d, y >> d); this.bad.set(s.id, 0); } catch { this.bad.set(s.id, (this.bad.get(s.id) || 0) + 1); continue; } if (!t) continue; if (!d && t.w === 256) return { data: t.data, trust: s.trust, id: s.id };
      const o = new Uint8ClampedArray(256 * 256 * 4), f = t.w / 256 / (1 << d), ox = (x - (x >> d << d)) * 256 * f, oy = (y - (y >> d << d)) * 256 * f;
      for (let j = 0; j < 256; j++) { const v = Math.max(0, Math.min(t.h - 1.001, oy + (j + .5) * f - .5)), b = v | 0, vf = v - b; for (let i = 0; i < 256; i++) { const u = Math.max(0, Math.min(t.w - 1.001, ox + (i + .5) * f - .5)), a = u | 0, uf = u - a, p = (b * t.w + a) * 4, q = p + t.w * 4, k = (j * 256 + i) * 4; for (let c = 0; c < 3; c++) o[k + c] = (t.data[p + c] * (1 - uf) + t.data[p + 4 + c] * uf) * (1 - vf) + (t.data[q + c] * (1 - uf) + t.data[q + 4 + c] * uf) * vf; o[k + 3] = 255; } }
      return { data: o, trust: s.trust, id: s.id };
    }
    return null;
  }
  /** Square of n x n coarse tiles (zoom z) around a tile, for the distance -> { data (RGBA), size, trust } or null */
  async wide(z, x0, y0, n) {
    for (const s of this.src) { if (z > s.z) continue; const S = 256 * n, o = new Uint8ClampedArray(S * S * 4), js = []; let got = 0; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) js.push(this.raw(s, z, x0 + i, y0 + j).catch(() => null).then(t => { if (!t || t.w !== 256) return; got++; for (let y = 0; y < 256; y++) o.set(t.data.subarray(y * 1024, y * 1024 + 1024), ((j * 256 + y) * S + i * 256) * 4); })); await Promise.all(js); if (got > n * n * .3) return { data: o, size: S, trust: s.trust }; } return null;
  }
}
/** Credit lines for ids like 'usgs s2' (stats.source). */
export const creditOf = ids => String(ids || '').split(' ').map(i => PHOTOS.find(p => p.id === i)?.credit).filter(Boolean);
