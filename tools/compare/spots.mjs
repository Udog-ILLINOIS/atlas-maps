// Draws random US places and keeps, for each, the nearest daylight street photo that has labels (what is road, wall, tree ...). node tools/compare/spots.mjs [how many]
// Places: 100 towns in all regions; a random point within 6 km; seeded, so the draw can be repeated. A third is held back ("test"): faults are looked for and fixed only on the rest ("work").
// Needs access to graph.mapillary.com. Photos and labels stay in .cache/compare (not in git); tools/compare/spots.json keeps only where, which photo and who took it (CC BY-SA 4.0).
import { execFile } from 'node:child_process'; import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'; import { Buffer } from 'node:buffer';
import { VectorTile } from '@mapbox/vector-tile'; import { PbfReader } from 'pbf'; import jpeg from 'jpeg-js'; import { CLASS, classOf } from './classes.mjs';
const N = +process.argv[2] || 240, dir = new URL('../../.cache/compare/', import.meta.url).pathname, out = new URL('./spots.json', import.meta.url).pathname; mkdirSync(dir, { recursive: true });
const TOWNS = readFileSync(new URL('./towns.txt', import.meta.url), 'utf8').trim().split('\n').map(l => l.split(',')).map(([n, a, b]) => [n, +a, +b]);
const rng = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const get = u => new Promise(ok => execFile('curl', ['-sL', '-m', '25', u], { maxBuffer: 1 << 26, encoding: 'buffer' }, (e, b) => ok(e ? null : b))), json = async u => { try { return JSON.parse(await get(u)).data || []; } catch { return []; } };
export const W = 160; // the label picture: 160 wide, one byte a pixel
/** labels (polygons over the photo) -> class picture. Large things first, so a sign on a wall ends up on top. */
function paint(D, ar) {
  const H = Math.round(W / ar), m = new Uint8Array(W * H), P = [];
  for (const d of D) { const c = classOf(d.value); if (c < 0) continue; let f; try { const t = new VectorTile(new PbfReader(Buffer.from(d.geometry, 'base64'))), l = t.layers[Object.keys(t.layers)[0]]; f = l.feature(0); const R = f.loadGeometry().map(r => r.map(p => [p.x / l.extent * W, (p.y / l.extent) * H])); let A = 0; for (const r of R) { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1]; A += a / 2; } P.push([Math.abs(A), c, R]); } catch { /* a broken outline */ } }
  P.sort((a, b) => b[0] - a[0]); for (const [, c, R] of P) for (let y = 0; y < H; y++) { const X = []; for (const r of R) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [x0, y0] = r[j], [x1, y1] = r[i], Y = y + .5; if (y0 > Y !== y1 > Y) X.push(x0 + (Y - y0) / (y1 - y0) * (x1 - x0)); } X.sort((a, b) => a - b); for (let k = 0; k + 1 < X.length; k += 2) for (let x = Math.max(0, Math.ceil(X[k] - .5)); x < Math.min(W, X[k + 1] - .5); x++) m[y * W + x] = c; }
  return { m, H, top: P };
}
async function one(i) {
  const r = rng(7919 * (i + 1)), [town, la0, lo0] = TOWNS[i % TOWNS.length];
  for (let k = 0; k < 8; k++) {
    const d = 6000 * Math.sqrt(r()), t = r() * 2 * Math.PI, la = la0 + d * Math.cos(t) / 111200, lo = lo0 + d * Math.sin(t) / 111200 / Math.cos(la0 * Math.PI / 180), s = .002;
    const D = (await json(`https://graph.mapillary.com/images?bbox=${[lo - s, la - s, lo + s, la + s].map(v => v.toFixed(5))}&is_pano=false&limit=50&fields=id,computed_geometry,computed_rotation,camera_parameters,camera_type,width,height,thumb_1024_url,captured_at,creator`))
      .filter(q => q.computed_geometry && q.computed_rotation && q.camera_type === 'perspective' && q.camera_parameters && q.width > q.height && q.captured_at > 1.48e12).map(q => [Math.hypot((q.computed_geometry.coordinates[0] - lo) * .77, q.computed_geometry.coordinates[1] - la), q]).sort((a, b) => a[0] - b[0]);
    for (const [, q] of D.slice(0, 3)) {
      const L = await json(`https://graph.mapillary.com/${q.id}/detections?fields=value,geometry`); if (L.length < 12) continue; const ar = q.width / q.height, { m, H } = paint(L, ar), n = new Array(CLASS.length).fill(0); for (const c of m) n[c]++; const all = W * H;
      if (n[0] / all > .2 || (n[CLASS.indexOf('vehicle')] + n[CLASS.indexOf('own')]) / all > .35) continue; // labels must cover it, and not mostly a dashboard or a lorry
      const b = await get(q.thumb_1024_url); let im; try { im = jpeg.decode(b, { useTArray: true }); } catch { continue; } let l = 0; for (let j = 0; j < im.data.length; j += 400) l += im.data[j + 1]; if (l / (im.data.length / 400) < 70) continue; // night
      const R = q.computed_rotation, a = Math.hypot(...R), [x, y, z] = R.map(v => v / a), c = Math.cos(a), sn = Math.sin(a), e = z * x * (1 - c) - y * sn, nn = z * y * (1 - c) + x * sn, u = c + z * z * (1 - c), roll = x * y * (1 - c) + z * sn; // where the camera looks; which way is up in it
      const pitch = Math.asin(u) * 180 / Math.PI; if (Math.abs(pitch) > 20) continue; const f = q.camera_parameters[0], [lon, lat] = q.computed_geometry.coordinates;
      writeFileSync(dir + i + '.jpg', b); writeFileSync(dir + i + '.lab', m);
      return { i, set: i % 3 === 2 ? 'test' : 'work', town, lon: +lon.toFixed(6), lat: +lat.toFixed(6), heading: +((Math.atan2(e, nn) * 180 / Math.PI + 360) % 360).toFixed(1), pitch: +pitch.toFixed(1), fov: +(2 * Math.atan(q.height / q.width / 2 / f) * 180 / Math.PI).toFixed(1), ar: +ar.toFixed(4), photo: q.id, by: q.creator?.username || '', year: new Date(q.captured_at).getUTCFullYear() };
    }
  } return null;
}
const have = existsSync(out) ? JSON.parse(readFileSync(out)) : [], known = new Map(have.map(s => [s.i, s])), todo = []; for (let i = 0; i < N; i++) if (!known.has(i) || !existsSync(dir + i + '.lab')) todo.push(i);
const t0 = Date.now(); let none = 0; await Promise.all(Array.from({ length: 8 }, async () => { while (todo.length && Date.now() - t0 < 85000) { const i = todo.shift(), s = await one(i); if (s) known.set(i, s); else none++; } }));
const L = [...known.values()].sort((a, b) => a.i - b.i); writeFileSync(out, '[\n' + L.map(s => JSON.stringify(s)).join(',\n') + '\n]\n'); console.log(`${L.length} spots, ${none} without a usable photo this time, ${todo.length} not asked yet`);
