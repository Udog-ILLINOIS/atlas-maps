// Finds the street photos in front of each wall asked for and sends back one flat picture of it. Own thread; keeps what it made on this device (live/cache.js).
import { setOrigin, toLocal, fromLocal, lonLatToTile } from '../../../../core/geo.js';
import { once, get, put } from '../cache.js';
import { rotation, cost, framed, hidden, depth, blend, mips, trust, view, sharpen } from './core.js';
import { readFront, settle } from './read-front.js';
const API = 'https://graph.mapillary.com', S = 256, LEVELS = 5, VIEWS = 6, FIELDS = 'id,computed_geometry,computed_rotation,is_pano,captured_at,sequence', Z = 17, KEPT = 18, REV = 'p36';
let token = '', queue = [], blocks = new Float32Array(0), busy = 0, off = 0; const areas = new Map(), pics = new Map(), n17 = 2 ** Z, text = new TextDecoder();
const ask = async u => { if (Date.now() < off) throw new Error('paused'); const r = await fetch(API + u, { headers: { Authorization: 'OAuth ' + token }, credentials: 'omit', signal: AbortSignal.timeout(25000) }); if (r.status === 401 || r.status === 403 || r.status === 400) { off = Date.now() + 3e5; postMessage({ bad: true }); } else if (r.status === 429) off = Date.now() + 6e4; if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
const lonOf = x => x / n17 * 360 - 180, latOf = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n17))) * 180 / Math.PI;
/** All panoramas of a square of `d` tiles; the service gives up on squares with too many photos, those are asked for in quarters */
async function panos(x, y, d, all = true) {
  try { const L = (await ask(`/images?fields=${FIELDS}${all ? '' : ',camera_type,camera_parameters,width,height'}&bbox=${[lonOf(x), latOf(y + d), lonOf(x + d), latOf(y)].map(v => v.toFixed(6)).join()}&is_pano=${all}&limit=2000`)).data || []; if (all || L.length < 2000 || d < .5) return L; }
  catch (e) { if (e.message !== 'HTTP 500' || d < .2) throw e; }
  const h = d / 2; return (await Promise.all([[0, 0], [h, 0], [0, h], [h, h]].map(([a, b]) => panos(x + a, y + b, h, all)))).flat();
}
/** every panorama of one z17 tile: [id, lon, lat, rx, ry, rz, days since 1970] */
function area(x, y) {
  const k = x + '/' + y; let p = areas.get(k); if (p) return p; p = once('photos|' + k, async () => { const L = []; for (const i of await panos(x, y, 1)) if (i.computed_geometry && i.computed_rotation) L.push([i.id, ...i.computed_geometry.coordinates, ...i.computed_rotation.map(v => +v.toFixed(5)), i.captured_at / 864e5 | 0]); return new TextEncoder().encode(JSON.stringify(L)); }).then(u => thin(JSON.parse(text.decode(u)).map(a => { const [e, n] = toLocal(a[1], a[2]); return { id: a[0], e, n, rot: a.slice(3, 6), day: a[6] }; }), latOf(y)));
  areas.set(k, p); p.catch(() => areas.delete(k)); return p;
}
/** The ordinary photos of one z17 tile: many streets have only these. Asked for only when a wall there has too few panoramas. */
const flats = new Map(); function flat(x, y) {
  const k = x + '/' + y; let p = flats.get(k); if (p) return p; p = once('flats|' + k, async () => { const L = []; for (const i of await panos(x, y, 1, false)) if (i.computed_geometry && i.computed_rotation && i.camera_parameters?.[0] > .3 && /^(perspective|fisheye|brown)$/.test(i.camera_type) && i.width > 700) L.push([i.id, ...i.computed_geometry.coordinates, ...i.computed_rotation.map(v => +v.toFixed(5)), i.captured_at / 864e5 | 0, i.camera_type === 'fisheye' ? 1 : 0, +(i.height / i.width).toFixed(4), ...(i.camera_type === 'brown' ? [i.camera_parameters[0], 0, 0] : i.camera_parameters.slice(0, 3)).map(v => +v.toFixed(5))]); return new TextEncoder().encode(JSON.stringify(L)); })
    .then(u => { const lat = latOf(y), L = JSON.parse(text.decode(u)).map(a => { const [e, n] = toLocal(a[1], a[2]), R = rotation(a.slice(3, 6)); return { id: a[0], e, n, R, day: a[6], fish: a[7], w: 1, full: a[8], cam: a.slice(9, 12), up: 1.7, flat: true, yaw: Math.atan2(R[6], R[7]) }; }), G = new Map(), out = []; for (const p of L) p.rank = p.day + bare(p, lat); L.sort((a, b) => b.rank - a.rank || (a.id < b.id ? -1 : 1)); for (const p of L) { const k = Math.floor(p.e / 5) + '/' + Math.floor(p.n / 5) + '/' + Math.round(p.yaw / .5), c = G.get(k) || 0; if (c < 2) { G.set(k, c + 1); out.push(p); } } return out; }); // two a direction every five metres, the newest
  flats.set(k, p); p.catch(() => flats.delete(k)); return p;
}
/** Bare trees hide less: where winters are leafless, a photo from then counts as four years newer. */
const bare = (p, lat) => { if (Math.abs(lat) < 33) return 0; const m = (new Date(p.day * 864e5).getUTCMonth() + (lat < 0 ? 6 : 0)) % 12; return m < 4 || m > 10 ? 1500 : 0; };
/** One picture every six metres is enough, the best day first: neighbouring houses then share the same few downloads. */
function thin(L, lat) { for (const p of L) p.rank = p.day + bare(p, lat); L.sort((a, b) => b.rank - a.rank || (a.id < b.id ? -1 : 1)); const out = []; for (const p of L) if (!out.some(q => Math.abs(q.day - p.day) < 2 ? Math.hypot(q.e - p.e, q.n - p.n) < 6 : Math.hypot(q.e - p.e, q.n - p.n) < 4)) out.push(p); return out; }
async function picture(p, url) {
  let e = pics.get(p.id); if (e) { pics.delete(p.id); pics.set(p.id, e); return e; } e = (async () => { const r = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(25000) }); if (!r.ok) throw new Error('HTTP ' + r.status); const b = await r.blob(), full = p.far ? await createImageBitmap(b, { resizeWidth: 4096, resizeHeight: 2048, resizeQuality: 'medium' }) : await createImageBitmap(b), w = full.width, H = full.height, top = p.flat ? 0 : H * (p.far ? .28 : .16) | 0, h = p.flat ? H : H * (p.far ? .27 : .5) | 0, c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(full, 0, -top); full.close(); const data = x.getImageData(0, 0, w, h).data; const s = [0, 0, 0]; let m = 0; for (let q = w * (h * .5 | 0) * 4; q < data.length; q += 404) { for (let c = 0; c < 3; c++) s[c] += data[q + c]; m++; } return { ...(p.flat ? { R: p.R, cam: p.cam, fish: p.fish, up: p.up } : { R: rotation(p.rot), pano: true }), e: p.e, n: p.n, src: p, w, h, full: H, top, data, mean: s.map(v => v / m) }; })();
  pics.set(p.id, e); e.catch(() => pics.delete(p.id)); while (pics.size > KEPT) pics.delete(pics.keys().next().value); return e;
}
/** Which photos to use for a wall: the best ones, not two from nearly the same spot */
async function choose(wall, not) {
  const m = [(wall.l[0] + wall.r[0]) / 2, (wall.l[1] + wall.r[1]) / 2], T = new Set(); for (const [a, b] of [[-28, -28], [28, -28], [-28, 28], [28, 28]]) T.add(lonLatToTile(...fromLocal(m[0] + a, m[1] + b), Z).slice(0, 2).map(Math.floor).join('/')); const near = async f => (await Promise.all([...T].map(t => f(...t.split('/').map(Number))))).flat().filter(p => !not.has(p.day)), A = await near(area); let out = pick(wall, A), back = 30; if (!out.length) { const w = Math.hypot(wall.r[0] - wall.l[0], wall.r[1] - wall.l[1]), nx = -(wall.l[1] - wall.r[1]) / w, ny = -(wall.r[0] - wall.l[0]) / w; for (const k of [-25, 25]) T.add(lonLatToTile(...fromLocal(m[0] + nx * 48 - ny * k, m[1] + ny * 48 + nx * k), Z).slice(0, 2).map(Math.floor).join('/')); out = pick(wall, await near(area), [], FAR).slice(0, 4).map(p => ({ ...p, id: p.id + '+', src: p.id, far: true })); /* from so far the small copy is too soft */ if (out.length) back = FAR; } if (out.length < 3) {
    // an ordinary photo seldom reaches the top of a tall house: then only the lower floors, where the shops are, come from photos
    const L = (await near(flat).catch(() => [])).filter(p => cost(wall, p.e, p.n, 1.9, back) < 1e9); let best = null, bs = -1; for (const h of [wall.h, 14, 9.5, 6.5]) { if (h !== wall.h && h > wall.h - 2) continue; const P = pick(wall, L.filter(p => framed(p, { ...wall, h }) > .8), h === wall.h ? [...out] : []), s = Math.min(3, P.length) * 10 + h / 10; if (P.length && s > bs) { bs = s; best = [h, P]; } if (P.length > 2) break; }
    if (best) { if (best[0] !== wall.h) { wall.h = best[0]; wall.part = true; } return best[1]; }
  } return out;
}
/** Across a school yard or a lawn a wall is still seen well enough, as long as nothing stands between */
const FAR = 60;
function pick(wall, L, out = [], far = 30) {
  const C = [], slant = L[0]?.flat ? 1.9 : 1.1;
  for (const p of L) { const c = cost(wall, p.e, p.n, slant, far); if (c < Infinity) C.push([c, p]); } const top = Math.max(...C.map(c => c[1].rank)); for (const c of C) c[0] += Math.min(40, (top - c[1].rank) / 40); /* one day's light for one wall, unless that day has too few */ C.sort((a, b) => a[0] - b[0]); if (!C.length || C[0][0] > (slant > 1.5 ? 48 : 34) * far / 30) return out; for (const [, p] of C) { if (out.length >= VIEWS) break; if (out.some(q => Math.hypot(q.e - p.e, q.n - p.n) < 2.5) || hidden(wall, p.e, p.n, blocks)) continue; out.push(p); } return out;
}
const urls = new Map(); async function links(P) { for (const [size, f] of [['thumb_1024_url', p => p.flat], ['thumb_original_url', p => p.far], ['thumb_2048_url', p => !p.flat && !p.far]]) await linksOf(P.filter(f), size); } async function linksOf(P, size) { const miss = P.filter(p => !pics.has(p.id) && !urls.has(p.id)); if (miss.length) for (const i of (await ask(`/images?image_ids=${miss.map(p => p.src || p.id).join()}&fields=id,${size}`)).data || []) urls.set(size === 'thumb_original_url' ? i.id + '+' : i.id, i[size]); if (urls.size > 400) for (const k of [...urls.keys()].slice(0, 200)) urls.delete(k); }
async function make(q) {
  // a drive whose compass or place was off spoils a whole day's photos: then those of other days are tried
  const not = new Set(); let last = null; for (let turn = 0; turn < 3; turn++) { const r = await tryOne(q, not); if (!r) return last; if (r.px || q.read?.trust >= .6) return r.px ? r : last?.colour ? last : r; if (r.colour && !last) last = r; if (!r.days?.length) return last; for (const d of r.days) not.add(d); } return last;
}
/** Homes are not papered with photos: what the photos show is read off them (read-front.js) and the game draws it. The best reading of all days counts. */
const PPM = 16, MX = 2.5, MY = 3;
function reading(q, wall, len, I, o, D) {
  if (I.length < 2 || len < 3.2 || q.h < 3) return; const ux = (wall.r[0] - wall.l[0]) / len * MX, uy = (wall.r[1] - wall.l[1]) / len * MX, big = { l: [wall.l[0] - ux, wall.l[1] - uy], r: [wall.r[0] + ux, wall.r[1] + uy], h: wall.h + MY }, W = Math.round((len + 2 * MX) * PPM), H = Math.round((wall.h + MY) * PPM);
  const t0 = performance.now(); try { const r = settle(readFront(I.map((im, i) => view(im, big, W, H, o, undefined, D?.[i])), W, H, { ppm: PPM, mx: MX, len, h: wall.h, means: I.map(i => i.mean) }), len, wall.h, q.whole); if (r && !(q.read?.trust >= r.trust)) q.read = r; q.ms = (q.ms || 0) + performance.now() - t0; } catch (e) { console.warn('front reading', e.message); }
}
async function tryOne(q, not) {
  const wall = { l: q.l, r: q.r, h: q.h, sure: q.sure }, len = Math.hypot(q.l[0] - q.r[0], q.l[1] - q.r[1]), P = await choose(wall, not); if (!P.length) return null; await links(P); const I = (await Promise.all(P.map(p => urls.has(p.id) || pics.has(p.id) ? picture(p, urls.get(p.id)).catch(() => null) : null))).filter(Boolean), days = [...new Set(P.map(p => p.day))]; if (!I.length) return null;
  const [o, agree, D] = depth(I, wall, len), loose = agree < .1; if (q.home) { reading(q, wall, len, I, loose ? 0 : o, D); if (q.read?.trust >= .6) return { weak: true, days: [], colour: q.read.wall }; /* no picture is wanted then */ } const b = loose ? blend(I, wall, S, S, 0, undefined, true) : blend(I, wall, S, S, o, D), r = b && { ...b, o, agree, flat: I.filter(i => !i.pano).length > I.length / 2, top: wall.part ? wall.h : 0, far: P.some(p => p.far), views: I.length }, sure = r ? trust(r, kin.has(q.g)) : 0, ok = sure === 2 && (q.home || r.green > .2) ? 1 : sure; /* a home is built from parts: what an unsure photo gives it is its colour, never the picture; nor is a tree pasted on any wall */ if (r) { const s = I[r.how.i].src; r.how = s.far ? null : { ...r.how, o: loose ? 0 : o, h: wall.h, id: s.id, ll: fromLocal(s.e, s.n), rot: s.rot, flat: s.flat, R: s.R, cam: s.cam, fish: s.fish, up: s.up }; }
  if (r && !q.home && ok < 2 && r.green <= .2 && trust(r, true) === 2) { wait.set(q.k, { q, r }); if (wait.size > 14) wait.delete(wait.keys().next().value); }
  if (ok === 2) { wait.delete(q.k); if (!kin.has(q.g)) { kin.add(q.g); if (kin.size > 500) kin.delete(kin.values().next().value); for (const [k, w] of [...wait]) if (w.q.g === q.g) { wait.delete(k); setTimeout(() => { keepIt(w.q, w.r); send(w.q, w.r, 0); }); } } }
  return ok === 2 ? r : { weak: true, days, ...(ok ? { colour: r.colour } : {}) };
}
/** pieces that were not sure enough by themselves wait for a sure one of the same wall (q.g) */
const kin = new Set(), wait = new Map();
async function front(q) {
  const ll = fromLocal((q.l[0] + q.r[0]) / 2, (q.l[1] + q.r[1]) / 2), k = `front|${REV}|${ll.map(v => v.toFixed(5)).join()}|${Math.hypot(q.l[0] - q.r[0], q.l[1] - q.r[1]).toFixed(1)}|${q.h.toFixed(1)}${q.home ? '|h' : ''}`, was = await get(k); q.key = k; if (was) { q.read = was.read; if (was.none || q.home) return was.colour ? { colour: was.colour, weak: true } : null; const m = await createImageBitmap(new Blob([was.u], { type: was.type })), c = new OffscreenCanvas(S, S), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(m, 0, 0); m.close(); return { px: x.getImageData(0, 0, S, S).data, colour: was.colour, top: was.top, how: was.how, agree: was.agree, kept: true }; }
  const r = await make(q); if (!r || r.weak) { if (!wait.has(q.k)) put(k, { none: true, colour: r?.colour, read: q.read }, 70 + (q.read ? 500 : 0)); return r; } keepIt(q, r); return r;
}
function keepIt({ key: k, read }, r) { const c = new OffscreenCanvas(S, S); c.getContext('2d').putImageData(new ImageData(r.px, S, S), 0, 0); c.convertToBlob({ type: 'image/webp', quality: .86 }).then(async b => put(k, { u: new Uint8Array(await b.arrayBuffer()), type: b.type, colour: r.colour, top: r.top, how: r.how, agree: r.agree, read }, b.size)).catch(() => {}); }
/** what a finished picture was made from: enough to make it again, sharper, from the one big photo */
const made = new Map(); let fine = [], fining = false;
async function sharp() {
  if (fining) return; fining = true; try { while (fine.length) {
    const k = fine.shift(), e = made.get(k); if (!e || e.done) continue; e.done = true; const { q, px, how, key } = e, N = S * 2; let out = null; const was = await get(key + '|2'); if (was) { const m = await createImageBitmap(new Blob([was.u], { type: was.type })), c = new OffscreenCanvas(N, N), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(m, 0, 0); m.close(); out = x.getImageData(0, 0, N, N).data; }
    else try {
      const size = how.flat ? 'thumb_2048_url' : 'thumb_original_url', u = (await ask(`/images?image_ids=${how.id}&fields=id,${size}`)).data?.[0]?.[size]; if (!u) continue; const f = await fetch(u, { credentials: 'omit', signal: AbortSignal.timeout(30000) }); if (!f.ok) continue; const full = await createImageBitmap(await f.blob(), how.flat ? {} : { resizeWidth: 4096, resizeHeight: 2048, resizeQuality: 'medium' }), w = full.width, H = full.height, top = how.flat ? 0 : H * .16 | 0, h = how.flat ? H : H * .5 | 0, c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(full, 0, -top); full.close(); const [a, b] = toLocal(...how.ll);
      const im = { ...(how.flat ? { R: how.R, cam: how.cam, fish: how.fish, up: how.up } : { R: rotation(how.rot), pano: true }), e: a, n: b, w, h, full: H, top, data: x.getImageData(0, 0, w, h).data }; let B = view(im, { l: q.l, r: q.r, h: how.h }, N, N, how.o, undefined, how.d);
      if (how.cut) { const s = B, K = how.cut * N; B = new Float32Array(s.length); for (let j = 0; j < N; j++) { const y = Math.min(N - 1, K + j * (N - K) / N), y0 = y | 0, y1 = Math.min(N - 1, y0 + 1), t = y - y0; for (let i = 0; i < N * 3; i++) { const p = s[y0 * N * 3 + i], r = s[y1 * N * 3 + i]; B[j * N * 3 + i] = p < 0 || r < 0 ? -1 : p * (1 - t) + r * t; } } }
      for (let i = 0; i < B.length; i += 3) if (B[i] >= 0) for (let c = 0; c < 3; c++) B[i + c] *= how.light[c] * how.g; out = sharpen(px, B, S); const cv = new OffscreenCanvas(N, N); cv.getContext('2d').putImageData(new ImageData(out, N, N), 0, 0); const img = await cv.convertToBlob({ type: 'image/webp', quality: .82 }); put(key + '|2', { u: new Uint8Array(await img.arrayBuffer()), type: img.type }, img.size);
    } catch { e.done = false; await new Promise(r => setTimeout(r, 2000)); continue; }
    const L = mips(out, N, N, LEVELS); postMessage({ k, sharp: true, h: q.h, out: L }, L.map(a => a.buffer));
  } } finally { fining = false; }
}
function send(q, r, ms) { if (r.how && q.key) { made.delete(q.k); made.set(q.k, { q, px: r.px.slice(), how: r.how, key: q.key }); if (made.size > 70) made.delete(made.keys().next().value); } const L = mips(r.px, S, S, LEVELS); postMessage({ k: q.k, h: q.h, top: r.top || 0, out: L, colour: r.colour, agree: r.agree, views: r.views, read: q.read, q: [r.agree, r.off, r.patched, r.green, r.sharp, r.seen, r.o], kept: !!r.kept, ms }, L.map(a => a.buffer)); }
async function run() { while (queue.length && busy < 8) { const q = queue.shift(); busy++; postMessage({ start: q.k }); const t0 = performance.now(); front(q).then(r => { if (!r || r.weak) return postMessage({ k: q.k, h: q.h, ms: q.ms, none: true, colour: r?.colour, read: q.read }); if (r.kept) kin.add(q.g); send(q, r, performance.now() - t0); }, e => postMessage({ k: q.k, fail: e.message })).finally(() => { busy--; run(); }); } }
onmessage = ({ data: m }) => { if (m.init) { setOrigin(...m.init.origin); } if (m.token !== undefined) { token = m.token; off = 0; } if (m.blocks) blocks = m.blocks; if (m.want) { queue = m.want; run(); } if (m.fine) { fine = m.fine; sharp(); } };
