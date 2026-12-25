// Draws vector tiles into 512 px bitmaps. Runs in map-worker.js, or on the page when workers are not allowed.
import { decodeTile } from '../../../core/mvt.js';
import { loadBin, loadJSON, setBase } from '../../../core/load.js';
import { tileToLocal, setOrigin, lonLatToTile, worldToLonLat } from '../../../core/geo.js';
import { translate } from '../../maps/engine/omt.js';
export { setBase };
export const PX = 512;
export const C = {
  water: '#0b2b35', land: '#24484a', green: '#2c5d4b', wood: '#27574a', sand: '#5b6a55', pitch: '#33705a', paved: '#2e5153', airport: '#2b4c50', campus: '#294f50',
  building: '#3a6263', buildingTop: '#48726f', casing: '#17373b', path: '#6f8f88',
  motorway: '#e9dfb8', trunk: '#e4dcbc', primary: '#d8dccb', secondary: '#c3d0c5', tertiary: '#a9bfb7', residential: '#8fa9a3', service: '#6b8985',
};
const LU = { park: 'green', grass: 'green', garden: 'green', golf: 'pitch', cemetery: 'green', pitch: 'pitch', beach: 'sand', sand: 'sand', wood: 'wood', forest: 'wood', airport: 'airport', runway: 'paved', parking: 'paved', pier: 'sand', pool: 'water', school: 'campus', hospital: 'campus', retail: 'campus' };
const RK = ['service', 'residential', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway'];
const MINPX = { service: 0, residential: 0.7, tertiary: 1.1, secondary: 1.5, primary: 1.9, trunk: 2.2, motorway: 2.6 };
const DEFW = { service: 4, residential: 7, tertiary: 9, secondary: 11, primary: 13, trunk: 13, motorway: 14 };
let index, live = null; const cache = new Map();
/** Draw the live planet instead of our own Miami tiles; also moves the metric frame. */
export function setLive(o) { live = o.live; setOrigin(...o.origin); cache.clear(); }
export async function liveTile(tpl, z, x, y) { const r = await fetch(tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y), { credentials: 'omit' }); if (r.status === 404 || r.status === 204) return null; if (!r.ok) throw new Error('HTTP ' + r.status); return new Uint8Array(await r.arrayBuffer()); }

async function tile(z, x, y) {
  const k = `${z}/${x}/${y}`; let t = cache.get(k);
  if (t) { cache.delete(k); cache.set(k, t); return t; }
  t = (async () => {
    let d;
    if (live) { const b = await liveTile(live.tpl, z, x, y); if (!b) return null; d = translate(decodeTile(b), z); delete d.live; }
    else {
      index ??= loadJSON('tiles/index.json').then(j => new Set(j.tiles)).catch(() => null);
      const has = await index; if (has && !has.has(k)) return null;
      try { d = decodeTile(new Uint8Array(await loadBin(`tiles/${k}.bin`))); } catch { return null; }
    }
    for (const n in d) for (const f of d[n].features) {
      let a = 1e9, b = 1e9, c = -1e9, e = -1e9;
      for (const r of f.geom) for (let i = 0; i < r.length; i += 2) { const X = r[i], Y = r[i + 1]; if (X < a) a = X; if (X > c) c = X; if (Y < b) b = Y; if (Y > e) e = Y; }
      f.bb = [a, b, c, e];
    }
    return d;
  })();
  cache.set(k, t); t.catch(() => cache.delete(k)); if (cache.size > 40) cache.delete(cache.keys().next().value);
  return t;
}

/** Renders tile z/x/y (z 10..18) and returns {canvas, labels}. */
export async function renderTile(z, x, y, makeCanvas) {
  const dz = Math.min(14, z), k = z - dz, n = 1 << k, px = x >> k, py = y >> k, sx = x & (n - 1), sy = y & (n - 1);
  const parts = [[px, py]];
  if (z >= 14) for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]])
    if ((ox === 0 || (ox < 0 ? sx === 0 : sx === n - 1)) && (oy === 0 || (oy < 0 ? sy === 0 : sy === n - 1))) parts.push([px + ox, py + oy]);
  const tiles = await Promise.all(parts.map(p => tile(dz, p[0], p[1])));
  const cv = makeCanvas(PX, PX), g = cv.getContext('2d', { alpha: false }), labels = [];
  g.fillStyle = C.water; g.fillRect(0, 0, PX, PX); g.lineJoin = 'round';
  const mPerPx = 36043000 / 2 ** z / PX;
  const each = (layer, fn, only0 = true) => tiles.forEach((t, i) => {
    const L = t?.[layer]; if (!L || (only0 && i)) return;
    const s = PX * n / L.extent, ox = (parts[i][0] - px) * PX * n - sx * PX, oy = (parts[i][1] - py) * PX * n - sy * PX;
    const m = 24 / s;
    for (const f of L.features) {
      if (f.bb[2] < -ox / s - m || f.bb[0] > (PX - ox) / s + m || f.bb[3] < -oy / s - m || f.bb[1] > (PX - oy) / s + m) continue;
      fn(f, s, ox, oy, L.extent);
    }
  });
  const path = (f, s, ox, oy, close) => { for (const r of f.geom) { g.moveTo(r[0] * s + ox, r[1] * s + oy); for (let i = 2; i < r.length; i += 2) g.lineTo(r[i] * s + ox, r[i + 1] * s + oy); if (close) g.closePath(); } };
  const fill = (layer, col, only0) => { each(layer, (f, s, ox, oy) => { const c = col(f.props); if (!c) return; g.fillStyle = c; g.beginPath(); path(f, s, ox, oy, true); g.fill('evenodd'); }, only0); };
  if (live) { if (tiles[0]) { g.fillStyle = C.land; g.fillRect(0, 0, PX, PX); } } else fill('earth', () => C.land); // the live schema maps water, not land
  fill('landuse', p => C[LU[p.kind]]); fill('water', () => C.water);
  each('waterway', (f, s, ox, oy) => { g.strokeStyle = C.water; g.lineWidth = Math.max(1, 8 / mPerPx); g.beginPath(); path(f, s, ox, oy); g.stroke(); });
  if (z >= 15) { // taller buildings get a lighter top, so towers are readable as landmarks
    each('buildings', (f, s, ox, oy) => { if (z === 15 && (f.bb[2] - f.bb[0]) * s < 4) return; const h = f.props.h || 4; g.fillStyle = h > 45 ? '#5d8a84' : h > 18 ? C.buildingTop : C.building; g.beginPath(); path(f, s, ox, oy, true); g.fill('evenodd'); if (z >= 17) { g.strokeStyle = '#1d3f42'; g.lineWidth = 1.2; g.stroke(); } }, false);
  }
  const groups = RK.map(() => []); const paths = [];
  each('roads', (f, s, ox, oy) => {
    const kd = f.props.kind, r = RK.indexOf(kd === 'unclassified' || kd === 'living_street' ? 'residential' : kd === 'track' ? 'service' : kd);
    if (r < 0) { if (z >= 16 && kd !== 'rail') paths.push([f, s, ox, oy]); return; }
    if (r === 0 && z < 16) return; groups[r].push([f, s, ox, oy]);
  });
  if (paths.length) { g.strokeStyle = C.path; g.globalAlpha = 0.5; g.lineWidth = Math.max(1, 2 / mPerPx); g.beginPath(); for (const p of paths) path(...p); g.stroke(); g.globalAlpha = 1; }
  const width = (p, r) => Math.max(MINPX[RK[r]] * (z < 13 ? 0.8 : 1.3), (p.w || DEFW[RK[r]]) / mPerPx);
  g.lineCap = 'round';
  for (const bridge of [0, 1]) for (const pass of [0, 1]) groups.forEach((list, r) => {
    if (pass === 0 && z < 14) return;
    const byW = new Map();
    for (const e of list) { const p = e[0].props; if ((p.bridge > 0 ? 1 : 0) !== bridge) continue; const w = Math.round(width(p, r) * 2) / 2; let a = byW.get(w); if (!a) byW.set(w, a = []); a.push(e); }
    for (const [w, a] of byW) { g.strokeStyle = pass ? C[RK[r]] : C.casing; g.lineWidth = pass ? w : w + (z >= 16 ? 3 : 1.5); g.beginPath(); for (const e of a) path(...e); g.stroke(); }
  });
  const loc = tileToLocal(z, x, y, PX);
  if (live) for (const l of groups) l.length = 0; // there the names travel in a layer of their own
  if (live) each('roadnames', (f, s, ox, oy) => { const r = RK.indexOf(f.props.kind); if (r >= 0) groups[r].push([f, s, ox, oy]); });
  if (z >= 12) for (let r = z >= 15 ? 1 : z >= 14 ? 3 : 4; r < RK.length; r++) for (const [f, s, ox, oy] of groups[r]) {
    if (!f.props.name) continue;
    let best = 0, b = null; for (const q of f.geom) for (let i = 2; i < q.length; i += 2) { const dx = (q[i] - q[i - 2]) * s, dy = (q[i + 1] - q[i - 1]) * s, l = Math.hypot(dx, dy), mx = (q[i] + q[i - 2]) / 2 * s + ox, my = (q[i + 1] + q[i - 1]) / 2 * s + oy; if (l > best && mx >= 0 && my >= 0 && mx < PX && my < PX) { best = l; b = [mx, my, Math.atan2(dy, dx)]; } }
    if (best > 46) { const [e, no] = loc(b[0], b[1]); labels.push({ t: 'road', name: f.props.name, r, e, n: no, a: b[2], l: best * mPerPx }); }
  }
  each('places', (f, s, ox, oy) => { const X = f.geom[0][0] * s + ox, Y = f.geom[0][1] * s + oy; if (X < 0 || Y < 0 || X >= PX || Y >= PX) return; const [e, no] = loc(X, Y); labels.push({ t: 'place', name: f.props.name, kind: f.props.kind, rank: f.props.rank ?? 500, e, n: no }); });
  return { canvas: cv, labels };
}
/** Live only: neighbourhood names and places within one z14 tile of a point. */
export async function around(lon, lat) {
  const [cx, cy] = lonLatToTile(lon, lat, 14), hoods = new Map(), pois = [];
  await Promise.all([-1, 0, 1].flatMap(j => [-1, 0, 1].map(async i => {
    const x = cx + i, y = cy + j, t = await tile(14, x, y); if (!t) return; const loc = tileToLocal(14, x, y, 1);
    for (const f of t.places?.features || []) { const E = t.places.extent, k = f.props.kind, u = f.geom[0][0] / E, v = f.geom[0][1] / E; if (!/suburb|neighbourhood|village|town|hamlet|city/.test(k) || u < 0 || v < 0 || u >= 1 || v >= 1) continue; const [e, n] = loc(u, v); hoods.set(f.props.name, { name: f.props.name, kind: k, e, n }); }
    for (const f of t.pois?.features || []) { const E = t.pois.extent, u = f.geom[0][0] / E, v = f.geom[0][1] / E; if (u < 0 || v < 0 || u >= 1 || v >= 1) continue; const [lo, la] = worldToLonLat((x + u) / 16384, (y + v) / 16384); pois.push({ cat: String(f.props.cat), name: f.props.name, lon: lo, lat: la }); }
  })));
  pois.sort((a, b) => a.lon - b.lon || a.lat - b.lat); return { hoods: [...hoods.values()], pois };
}
export async function allPlaces() {
  const out = new Map();
  index ??= loadJSON('tiles/index.json').then(j => new Set(j.tiles)).catch(() => null);
  const has = await index; if (!has) return [];
  for (const k of has) { const [z, x, y] = k.split('/').map(Number); if (z !== 12) continue; const t = await tile(z, x, y), L = t?.places; if (!L) continue; const loc = tileToLocal(z, x, y, L.extent); for (const f of L.features) { const [e, n] = loc(f.geom[0][0], f.geom[0][1]); out.set(f.props.name, { name: f.props.name, kind: f.props.kind, e, n }); } }
  return [...out.values()];
}
