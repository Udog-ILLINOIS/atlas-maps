// createWorld: streams the city around a focus point and renders it. See API.md.
import * as THREE from 'three';
import { U, noiseTextureG } from './glsl.js';
import { Sky, WEATHER } from './sky.js';
import { PhysIndex, cellAt, tileBox, CZ, WATER_Y } from './worlddata.js';
import { groundMaterial, buildMaterial, staticDepth, waterMaterial, waterGeometry, splatMaterial, glowMaterial, rainMaterial } from './materials.js';
import { PropField, signAtlasG } from './props.js';
import { SignField } from './signs.js';
import { createShapes } from '../live/shapes/shapes.js';
import { createGround } from '../live/ground/ground.js';
import { TintField } from './tint.js';
import { setOrigin } from '../../../core/geo.js';
import { getBase } from '../../../core/load.js';
import { Post } from './post.js';
import { Entities } from './entities.js';

export const QUALITY = {
  // mp: most megapixels the scene is drawn at, whatever the window (the last pass scales it up); near/wide: frames between redraws of the two shadow maps
  low: { mp: .8, near: 2, wide: 14, far: 2200, scale: .75, msaa: 0, taps: 1, clouds: 3, base: 620, detail: 220, sh: 1024, sh1: 160, planar: 0, bloom: true, sharp: false, treeNear: 28, treeMid: 140, treeFar: 600, light: 256, workers: 2 },
  med: { mp: 1.45, near: 1, wide: 10, far: 3600, scale: 1, msaa: 0, taps: 3, clouds: 5, base: 1100, detail: 330, sh: 1536, sh1: 230, planar: .35, bloom: true, sharp: true, treeNear: 48, treeMid: 230, treeFar: 950, light: 512, workers: 3 },
  high: { mp: 2.5, near: 1, wide: 5, far: 5200, scale: 1, msaa: 4, taps: 4, clouds: 8, base: 1500, detail: 460, sh: 2048, sh1: 300, planar: .5, bloom: true, sharp: true, treeNear: 75, treeMid: 340, treeFar: 1300, light: 512, workers: 3 },
  ultra: { mp: 8.4, near: 1, wide: 2, far: 7000, scale: 1, msaa: 4, taps: 6, clouds: 12, base: 2100, detail: 650, sh: 4096, sh1: 380, planar: .7, bloom: true, sharp: true, treeNear: 110, treeMid: 500, treeFar: 1900, light: 1024, workers: 4 },
};
const key = (x, y) => x * 1048576 + y;

class Pool { // worker pool with tile affinity; falls back to the main thread
  constructor(n, base, live) { this.live = live && { ...live, start: true }; this.id = 0; this.wait = new Map(); this.w = []; this.busy = []; this.n = n; this.base = base; }
  async start() {
    let blob; const ways = [() => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }), () => new Worker(blob)]; // the second way works inside sandboxed frames whose origin is opaque
    if (this.n > 0 && typeof Worker !== 'undefined') for (const make of ways) try {
      if (make === ways[1]) blob = await (await import('./inline-worker.js')).inlineWorkerURL(new URL('./worker.js', import.meta.url).href); this.w = []; this.busy = []; await new Promise((ok, no) => { for (let i = 0; i < this.n; i++) { const w = make(); this.w.push(w); this.busy.push(0); w.onmessage = e => this.got(i, e.data); w.onerror = e => { e.preventDefault?.(); no(new Error(e.message || 'worker error')); for (const [, p] of this.wait) p.no(new Error('worker error')); this.wait.clear(); }; } setTimeout(() => no(new Error('worker start timeout')), 12000); Promise.all(this.w.map((_, i) => this.send(i, 'init', [this.base, this.live]))).then(ok, no); }); this.mode = make === ways[0] ? 'worker' : 'blob worker'; return;
    } catch (e) { if (/map tile/.test(e.message)) { this.w.forEach(w => w.terminate()); throw Object.assign(e, { code: 'TILES' }); } this.why = e.message; this.w.forEach(w => w.terminate()); this.wait.clear(); }
    this.mode = 'main thread'; this.w = []; this.busy = [0]; this.jobs = await import('./jobs.js'); this.jobs.setRunner(g => this.slice(g)); await this.jobs.init(this.base, this.live);
  }
  // main-thread mode: generators advance only inside a per-frame allowance that update() refills
  slice(g) { return new Promise((ok, no) => { (this.gens ||= []).push({ g, ok, no }); if (!this.kick) this.kick = setTimeout(() => this.idle(), 120); }); }
  idle() { this.kick = 0; this.tick(12); if (this.gens?.length) this.kick = setTimeout(() => this.idle(), 120); }
  tick(ms) { const L = this.gens; if (!L || !L.length) return; const t0 = performance.now(); while (L.length) { const q = L[0]; try { let r; do r = q.g.next(); while (!r.done && performance.now() - t0 < ms); if (!r.done) return; L.shift(); q.ok(r.value); return; } catch (e) { L.shift(); q.no(e); } } }
  got(i, { id, r, e }) { this.busy[i]--; const p = this.wait.get(id); this.wait.delete(id); if (p) e ? p.no(new Error(e)) : p.ok(r); }
  send(i, fn, args) { this.busy[i]++; const id = ++this.id; return new Promise((ok, no) => { this.wait.set(id, { ok, no }); this.w[i].postMessage({ id, fn, args }); }); }
  slot(tile) { if (!this.w.length) return this.busy[0] < 1 ? 0 : -1; const a = tile % this.w.length; if (this.busy[a] < 2) return a; for (let i = 0; i < this.w.length; i++) if (this.busy[i] < 1) return i; return -1; }
  run(i, fn, args) { if (this.dead) return new Promise(() => {}); if (this.w.length) return this.send(i, fn, args); this.busy[0]++; return new Promise(r => setTimeout(r)).then(() => this.jobs[fn](...args)).finally(() => { this.busy[0]--; }); }
}

export async function createWorld({ renderer, scene, camera, quality = 'med', dataBase, live, options = {} }) {
  if (live) { setOrigin(...live.origin); live = { parallel: 2, ...live }; } // each of three workers fetches two tiles at a time
  const outside = new Set(scene.children), texs = []; let dead = false; U.uSeaClamp.value = live ? 1 : 0;
  let Q = { ...QUALITY[quality] || QUALITY.med, ...options.q }; const gl = renderer.getContext(), phys = new PhysIndex(), opt = { timeSlice: true, budgetMs: 2.5, budgetKB: 320, dynamicRes: true, ...options };
  const inSlices = async g => { for (let t = performance.now(), r; ;) { r = g.next(); if (r.done) return r.value; if (performance.now() - t > 6) { await new Promise(k => setTimeout(k)); t = performance.now(); } } }; const noise = await inSlices(noiseTextureG(256)), signs = await inSlices(signAtlasG()); U.uNoise.value = noise; U.uSigns.value = signs; renderer.info.autoReset = false; renderer.shadowMap.enabled = false;
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); black.needsUpdate = true; for (const k of ['uLight', 'uPlanar', 'uSea', 'uMask', 'uTint', 'uWide']) U[k].value = black;
  const sky = new Sky(renderer, scene, Q), post = new Post(renderer, Q), stats = { drawCalls: 0, triangles: 0, chunks: 0, loadMs: 0, updateMs: 0, uploadMs: 0, queued: 0, bytes: 0, latency: [], scale: 1 };
  const mats = { g: groundMaterial(Q), b: buildMaterial(Q), gf: groundMaterial(Q, true), bf: buildMaterial(Q, true), depth: staticDepth(), water: waterMaterial(Q) }; for (const m of [mats.b, mats.bf]) m.side = THREE.DoubleSide;
  const shadowScene = new THREE.Scene(); shadowScene.matrixWorldAutoUpdate = false; const statics = new THREE.Group(); statics.matrixAutoUpdate = false; scene.add(statics); const names = live ? new SignField(renderer, scene, { slots: Q.light < 512 ? 128 : 256, range: Math.min(200, Q.detail * .55) }) : null;
  const base = dataBase || getBase(), pool = new Pool(options.workers ?? Math.min(Q.workers, Math.max(1, (navigator.hardwareConcurrency || 4) - 1)), base, live); await pool.start();

  // ---- GPU buffers are filled by hand so that uploads can be sliced to a time budget
  const uploads = []; let bytes = 0;
  const FMT = { position: [3, 'pos', gl.FLOAT, 4, false], aUV: [2, 'uv', gl.FLOAT, 4, false], aN: [4, 'nrm', gl.BYTE, 1, true], aM: [4, 'dat', gl.UNSIGNED_BYTE, 1, false], aB: [4, 'dat', gl.UNSIGNED_BYTE, 1, false], aC: [4, 'col', gl.UNSIGNED_BYTE, 1, false], aCen: [2, 'cen', gl.FLOAT, 4, false] };
  function makeGeometry(o, names) {
    const g = new THREE.BufferGeometry(); g.userData = { bufs: [], bytes: 0 }; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const put = (arr, target, set) => { const b = gl.createBuffer(); g.userData.bufs.push(b); g.userData.bytes += arr.byteLength; uploads.push({ g, b, arr, target, off: -1 }); set(b); };
    for (const n of names) { const [k, src, type, sz, norm] = FMT[n]; put(o[src], gl.ARRAY_BUFFER, b => g.setAttribute(n, new THREE.GLBufferAttribute(b, type, k, sz, o.n, norm))); }
    put(o.idx, gl.ELEMENT_ARRAY_BUFFER, b => { const big = o.idx.BYTES_PER_ELEMENT === 4, a = new THREE.GLBufferAttribute(b, big ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 1, big ? 4 : 2, o.idx.length); g.setIndex(a); }); bytes += g.userData.bytes; return g;
  }
  const CHUNK = 192 * 1024;
  let sent = 0; // bytes this frame: the driver may copy later, so time alone does not bound the cost
  function pump(ms) { // returns true when the queue is empty
    if (!uploads.length) return true; const t0 = performance.now(), vao = gl.getParameter(gl.VERTEX_ARRAY_BINDING); gl.bindVertexArray(null); // three caches which vertex array is bound, so put it back
   
    while (uploads.length) { const u = uploads[0]; if (u.g.userData.dead) { uploads.shift(); continue; } gl.bindBuffer(u.target, u.b); if (u.off < 0) { if (u.arr.byteLength <= CHUNK || !opt.timeSlice) { gl.bufferData(u.target, u.arr, gl.STATIC_DRAW); u.off = u.arr.byteLength; sent += u.off; } else { gl.bufferData(u.target, u.arr.byteLength, gl.STATIC_DRAW); u.off = 0; } } else { const n = Math.min(CHUNK, u.arr.byteLength - u.off); sent += n; gl.bufferSubData(u.target, u.off, new Uint8Array(u.arr.buffer, u.arr.byteOffset + u.off, n)); u.off += n; } if (u.off >= u.arr.byteLength) { uploads.shift(); u.done?.(); } if (opt.timeSlice && (performance.now() - t0 > ms || !waiters.length && sent > opt.budgetKB * 1024)) break; }
    gl.bindBuffer(gl.ARRAY_BUFFER, null); gl.bindVertexArray(vao); stats.uploadMs = Math.max(stats.uploadMs, performance.now() - t0); return !uploads.length;
  }
  function freeGeometry(g) { if (!g) return; bytes -= g.userData.bytes; g.userData.dead = true; g.dispose(); for (const b of g.userData.bufs) gl.deleteBuffer(b); }
  const mesh = (g, m, order, cast) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.matrixAutoUpdate = false; o.matrixWorldAutoUpdate = false; o.renderOrder = order; o.visible = false; statics.add(o); if (cast) { const s = o.userData.shadow = new THREE.Mesh(g, mats.depth); s.frustumCulled = false; s.matrixAutoUpdate = false; s.visible = false; shadowScene.add(s); } return o; };
  const setFade = (o, a, out) => { const e = o.matrixWorld.elements; e[3] = a; e[7] = out ? 1 : 0; };

  // ---- cells
  const cells = new Map(), arrived = [], M0 = live ? cellAt(0, 0).map(v => v - 64) : cellAt(-9300, -9700), MN = 128, mask = new Uint8Array(MN * MN * 4), maskTex = new THREE.DataTexture(mask, MN, MN); maskTex.minFilter = maskTex.magFilter = THREE.NearestFilter; maskTex.needsUpdate = true; U.uMask.value = maskTex;
  { const a = tileBox(CZ, M0[0], M0[1]), b = tileBox(CZ, M0[0] + MN - 1, M0[1] + MN - 1), m = tileBox(CZ, M0[0] + 34, M0[1] + 34), w = m[2] - m[0], h = m[3] - m[1]; void b; U.uMaskX.value.set(a[0], m[1] - 34 * h, 1 / (w * MN), 1 / (h * MN)); }
  const setMask = (c, r, g) => { const i = ((c.cy - M0[1]) * MN + c.cx - M0[0]) * 4; if (i < 0 || i >= mask.length) return; if (mask[i] !== r || mask[i + 1] !== g) { mask[i] = r; mask[i + 1] = g; maskTex.needsUpdate = true; } };
  const tint = live ? new TintField(renderer) : null; { U.uTintX.value.set(U.uMaskX.value.x - (M0[0] & 15) / (U.uMaskX.value.z * MN), U.uMaskX.value.y - (M0[1] & 15) / (U.uMaskX.value.w * MN), 0, tint ? 1 : 0); }
  let gnd = 0, inflight = 0, listDirty = true, want = [], fcx = 0, fcy = 0, lastErr = null;
  const cellBox = (cx, cy) => tileBox(CZ, cx, cy), distBox = (b, x, z) => Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - z, 0, z - b[3]));
  function finish(c, r) {
    c.t1 = performance.now(); stats.latency.push(c.t1 - c.t0); if (stats.latency.length > 100) stats.latency.shift(); stats.loadMs = stats.loadMs * .9 + (c.t1 - c.t0) * .1; c.data = r; phys.add(r.phys); c.state = 'phys'; arrived.push(c); stats.tileError = null;
  }
  function materialise(c) {
    if (c.old) c.p = c.data.phys;
    const m = c.data.mesh; c.soft = c.data.soft; c.trees = m.trees; c.props = m.props; c.lamps = m.lamps; c.sigs = m.sigs; c.stalls = m.stalls; c.signs = m.signs; c.texts = m.texts; let y = 6; const G = m.ground.pos; for (let i = 1; i < G.length; i += 3) if (G[i] + 6 > y) y = G[i] + 6; c.data = null; const p = m.build.pos; for (let i = 1; i < p.length; i += 3) if (p[i] > y) y = p[i]; c.top = y; { const v = c.vb = [c.box[0] - 25, c.box[1] - 25, c.box[2] + 25, c.box[3] + 25]; for (let i = 0; i < p.length; i += 3) { if (p[i] < v[0]) v[0] = p[i]; else if (p[i] > v[2]) v[2] = p[i]; if (p[i + 2] < v[1]) v[1] = p[i + 2]; else if (p[i + 2] > v[3]) v[3] = p[i + 2]; } } // a long building reaches far out of its own cell
    if (m.ground.n) c.g = mesh(makeGeometry(m.ground, ['position', 'aUV', 'aN', 'aM']), mats.g, 20, false); if (m.build.n) c.b = mesh(makeGeometry(m.build, ['position', 'aUV', 'aN', 'aB', 'aC']), mats.b, 5, true); if (m.detail.n) c.d = mesh(makeGeometry(m.detail, ['position', 'aUV', 'aN', 'aB', 'aC']), mats.b, 6, true); c.state = 'upload'; const last = uploads[uploads.length - 1], done = () => { c.state = 'live'; c.fade = 0; c.born = clock; if (c.old) swap(c); propsDirty = true; lightDirty = true; if (c.dist < 260) cellsV++; }; if (last && (c.g || c.b)) last.done = done; else done();
  }
  /** Measured shapes for one cell (see live/hooks.js): remembered for later, and a cell already drawn is rebuilt and swapped once its buffers are uploaded. */
  let reworking = false; const known = new Map(), redo = [], FIELDS = ['shapes', 'roofs', 'types', 'trees'];
  /** Merges measured data into a cell, loaded or not (API.md, Real data). -> true once it is on screen, false when the cell is not loaded */
  function setCell(i, j, patch) {
    if (dead) return Promise.resolve(false); if ('tint' in patch) tint?.set(i, j, patch.tint); const F = FIELDS.filter(f => f in patch); if (!F.length) return Promise.resolve(true); const k = key(i, j), o = { ...known.get(k) }; for (const f of F) if (patch[f]) o[f] = patch[f]; else delete o[f]; known.delete(k); known.set(k, o); if (known.size > 900) known.delete(known.keys().next().value); return rebuild(i, j);
  }
  const refresh = (i, j, shapes) => setCell(i, j, { shapes: shapes || null });
  function rebuild(i, j) { const k = key(i, j); if (!cells.has(k)) return Promise.resolve(false); return new Promise(ok => { const old = redo.find(r => r.k === k); if (old) old.ok(false); if (old) old.ok = ok; else redo.push({ k, i, j, ok }); }); }
  function rework() { // one at a time, and only when nothing else waits
    if (!redo.length || reworking) return; let q = null, c = null, bd = 1e9; const ex = U.uEye.value.x, ez = U.uEye.value.z; for (let i = redo.length - 1; i >= 0; i--) { const r = redo[i], e = cells.get(r.k); if (!e || e.dying) { redo.splice(i, 1); r.ok(false); continue; } if (e.state !== 'live') continue; const d = distBox(e.box, ex, ez); if (d < bd) { bd = d; q = r; c = e; } } if (!q) return;
    if (bd > 250 && (inflight || want.length || arrived.length || uploads.length)) return; // what stands around the player comes first
    const s = pool.slot((q.i >> 3) * 7 + (q.j >> 3) * 3); if (s < 0) return; redo.splice(redo.indexOf(q), 1); inflight++; reworking = true; { const f = q.ok; q.ok = v => { reworking = false; f(v); }; } // one in flight until it is swapped in
    pool.run(s, 'cell', [q.i, q.j, known.get(q.k)]).then(r => { inflight--; if (dead || cells.get(q.k) !== c || c.state !== 'live') return q.ok(false); const n = { cx: q.i, cy: q.j, box: c.box, state: 'phys', t0: 0, fade: 1, dist: c.dist, data: r, old: c, ok: q.ok }; arrived.push(n); }).catch(e => { inflight--; console.warn('cell rebuild', e.message); q.ok(false); });
  }
  /** Cells drawn from the plain map because the building layer was late: ask now and then, nearest first, and rebuild that tile's cells. */
  let softT = 0, softBusy = false; async function firm() {
    if (softBusy || clock < softT || dead) return; softT = clock + 3; let b = null; for (const c of cells.values()) if (c.soft && c.state === 'live' && !c.dying && (!b || c.dist < b.dist)) b = c; if (!b) return; const x = b.cx >> 3, y = b.cy >> 3, s = pool.slot(x * 7 + y * 3); if (s < 0) return; softBusy = true;
    try { const r = await pool.run(s, 'late', [x, y]); if (r && !dead) for (const c of [...cells.values()]) if (c.soft && c.cx >> 3 === x && c.cy >> 3 === y) { c.soft = false; if (r > 0) rebuild(c.cx, c.cy); } } catch { /* asked again later */ } softBusy = false;
  }
  function swap(n) { const c = n.old; n.old = null; if (cells.get(key(c.cx, c.cy)) !== c) { free(n); n.ok(false); return; } phys.add(n.p); n.p = null; cells.set(key(c.cx, c.cy), n); free(c); c.state = 'dead'; n.fade = c.fade; n.ok(true); }
  const free = c => { for (const o of [c.g, c.b, c.d]) if (o) { statics.remove(o); if (o.userData.shadow) shadowScene.remove(o.userData.shadow); freeGeometry(o.geometry); } };
  function drop(c) { for (const o of [c.g, c.b, c.d]) if (o) { statics.remove(o); if (o.userData.shadow) shadowScene.remove(o.userData.shadow); freeGeometry(o.geometry); } phys.remove(c.cx, c.cy); setMask(c, 0, 0); cells.delete(key(c.cx, c.cy)); c.state = 'dead'; propsDirty = lightDirty = true; }
  function plan(x, z, vx, vz, R) {
    const a = cellAt(x - R, z - R), b = cellAt(x + R, z + R), sp = Math.hypot(vx, vz), ux = sp > 3 ? vx / sp : 0, uz = sp > 3 ? vz / sp : 0; want = [];
    for (let i = a[0]; i <= b[0]; i++) for (let j = a[1]; j <= b[1]; j++) { const q = cellBox(i, j), d = distBox(q, x, z); if (d > R) continue; const mx = (q[0] + q[2]) / 2 - x, mz = (q[1] + q[3]) / 2 - z; if (cells.has(key(i, j))) continue; let u = 0; for (const w of waiters) if (w.r && distBox(q, w.x, w.z) < w.r) { u = 1e5; break; } want.push([d - u - Math.min(1, sp / 40) * .55 * (mx * ux + mz * uz), i, j]); }
    want.sort((p, q) => q[0] - p[0]); for (const c of [...cells.values()]) { const d = distBox(c.box, x, z); c.dist = d; if (d > R + 320 && c.state !== 'loading') c.dying ? 0 : c.state === 'live' ? c.dying = true : drop(c); else if (d < R + 200) c.dying = false; }
  }
  function dispatch() {
    while (want.length && inflight < Math.max(1, pool.w.length * 2)) { const [, i, j] = want[want.length - 1], s = pool.slot((i >> 3) * 7 + (j >> 3) * 3); if (s < 0) break; want.pop(); if (cells.has(key(i, j))) continue; const c = { cx: i, cy: j, box: cellBox(i, j), state: 'loading', t0: performance.now(), fade: 0, dist: distBox(cellBox(i, j), fx0.x, fx0.z) }; cells.set(key(i, j), c); inflight++; pool.run(s, 'cell', [i, j, known.get(key(i, j))]).then(r => { inflight--; if (c.state === 'loading') finish(c, r); }).catch(e => { inflight--; cells.delete(key(i, j)); if (/map tile/.test(e.message)) stats.tileError = e.message; if (!lastErr) console.error('cell', i, j, e); lastErr = e; }); }
  }

  // ---- far city, sea map, water
  const fars = [], lastW = () => Math.max(0, pool.w.length - 1);
  function addFar(r, more) {
    const f = { box: r.box, ...more }; if (r.ground.n) f.g = mesh(makeGeometry(r.ground, ['position', 'aUV', 'aN', 'aM']), mats.gf, 25, false); if (r.build.n) { f.b = mesh(makeGeometry(r.build, ['position', 'aUV', 'aN', 'aB', 'aC', 'aCen']), mats.bf, 12, false); f.tall = r.tall; f.all = r.build.idx.length; }
    for (const o of [f.g, f.b]) if (o) { setFade(o, 1, 0); o.layers.enable(1); } const w = (f.g || f.b) && uploads[uploads.length - 1], ok = () => { f.live = true; if (f.old) dropFar(f.old); f.old = null; }; if (w) w.done = ok; else ok(); fars.push(f); return f;
  }
  function dropFar(f) { for (const o of [f.g, f.b]) if (o) { statics.remove(o); freeGeometry(o.geometry); } const i = fars.indexOf(f); if (i >= 0) fars.splice(i, 1); }
  // live worlds: distant street tiles come one at a time, nearest first, once everything near is built
  let farBusy = false, farT = 0, seaReady = false; const farMiss = new Map(), tileAt = (x, z) => { const c = cellAt(x, z); return [c[0] >> 3, c[1] >> 3]; };
  function farPlan(x, z) {
    if (farBusy || clock < farT || waiters.length || want.length || !seaReady) return; farT = clock + .3;  const FR = opt.farRadius || Q.far, a = tileAt(x - FR, z - FR), b = tileAt(x + FR, z + FR); let best = null, bd = 1e9;
    for (const f of [...fars]) if (f.k && f.live && distBox(f.box, x, z) > FR + 2200) dropFar(f);
    for (let i = a[0]; i <= b[0]; i++) for (let j = a[1]; j <= b[1]; j++) { const d = distBox(tileBox(14, i, j), x, z), k = i + '/' + j, low = d < 1700; if (d > FR || d >= bd || (farMiss.get(k) || 0) > clock) continue; const f = fars.find(q => q.k === k && !q.old); if (f && (f.low || !low)) continue; best = [i, j, low, k, f]; bd = d; }
    stats.farTodo = !!best; if (!best) return; farBusy = true; const [i, j, low, k, old] = best; pool.run(lastW(), 'farLive', [i, j, low]).then(r => { addFar(r, { k, low, old }); }).catch(() => { farMiss.set(k, clock + 20); }).finally(() => { farBusy = false; });
  }
  const farDone = (async () => {
    const S = await pool.run(Math.max(0, pool.w.length - 1), 'sea', []), t = new THREE.DataTexture(S.data, S.n, S.n); t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; if (dead) return; texs.push(t); U.uSea.value = t; U.uSeaX.value.set(S.x0, S.z0, 1 / S.S, 1 / S.S); water.visible = true; seaReady = true;
    if (live) addFar(await pool.run(lastW(), 'wide', []));
    else for (const [x, y] of await pool.run(0, 'farList', [])) addFar(await pool.run(lastW(), 'far', [x, y]));
  })().catch(e => console.error('far city', e));
  const water = new THREE.Mesh(waterGeometry(), mats.water); water.frustumCulled = false; water.renderOrder = 60; water.visible = false; scene.add(water); sky.mesh.layers.enable(1);

  // ---- light map: every lamp, sign and headlight near the camera, seen from above
  const LCAP = 6144, quad = new THREE.InstancedBufferGeometry(); quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), 2)); quad.setIndex([0, 1, 2, 0, 2, 3]);
  const lp = new THREE.InstancedBufferAttribute(new Float32Array(LCAP * 4), 4), lc = new THREE.InstancedBufferAttribute(new Float32Array(LCAP * 4), 4); lp.setUsage(THREE.DynamicDrawUsage); lc.setUsage(THREE.DynamicDrawUsage); quad.setAttribute('iP', lp); quad.setAttribute('iC', lc);
  const lightScene = new THREE.Scene(), splat = new THREE.Mesh(quad, splatMaterial()); splat.frustumCulled = false; lightScene.add(splat); const lightRT = new THREE.WebGLRenderTarget(Q.light, Q.light, { type: THREE.HalfFloatType, depthBuffer: false }), nullCam = new THREE.Camera();
  const GCAP = 9000, gq = new THREE.InstancedBufferGeometry(); gq.setAttribute('position', quad.getAttribute('position')); gq.setIndex([0, 1, 2, 0, 2, 3]); quad.boundingSphere = gq.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); const gp = new THREE.InstancedBufferAttribute(new Float32Array(GCAP * 4), 4), gc = new THREE.InstancedBufferAttribute(new Float32Array(GCAP * 4), 4); gp.setUsage(THREE.DynamicDrawUsage); gc.setUsage(THREE.DynamicDrawUsage); gq.setAttribute('iP', gp); gq.setAttribute('iC', gc); const glow = new THREE.Mesh(gq, glowMaterial()); glow.frustumCulled = false; glow.renderOrder = 70; glow.layers.enable(1); scene.add(glow);
  let lightDirty = true, nStatic = 0, nGlow = 0, lightC = new THREE.Vector2(1e9, 0), glowC = new THREE.Vector3(1e9, 0, 0), lightT = 0; const LS = 330;
  function lights(eye) {
    const on = Math.min(1, U.uNight.value * 1.4 + U.uOvercast.value * .55), dyn = entities.lights; if (on <= .001 && !dyn.n) { if (U.uLight.value !== black) { U.uLight.value = black; } glow.visible = false; return; }
    const fx = camera.matrixWorld.elements[8], fz = camera.matrixWorld.elements[10], l = Math.hypot(fx, fz) || 1, cx = eye.x - fx / l * LS * .28, cz = eye.z - fz / l * LS * .28;
    if (lightDirty || Math.hypot(cx - lightC.x, cz - lightC.y) > 24) { lightDirty = false; lightC.set(cx, cz); let n = 0, m = 0; const A = lp.array, B = lc.array, G = gp.array, H = gc.array; for (const c of cells.values()) { if (!c.lamps || c.state !== 'live') continue; const L = c.lamps, d = distBox(c.box, cx, cz); for (let i = 0; i < L.length; i += 8) { const x = L[i], z = L[i + 2]; if (d < LS * .55 && n < LCAP - 700 && Math.abs(x - cx) < LS * .56 && Math.abs(z - cz) < LS * .56) { const k = L[i + 7] ? 1 : 1.25; A[4 * n] = x; A[4 * n + 1] = z; A[4 * n + 2] = L[i + 6]; A[4 * n + 3] = 0; B[4 * n] = L[i + 3] * k; B[4 * n + 1] = L[i + 4] * k; B[4 * n + 2] = L[i + 5] * k; B[4 * n + 3] = 0; n++; } if (!L[i + 7] && m < GCAP - 700) { G[4 * m] = x; G[4 * m + 1] = L[i + 1] - .12; G[4 * m + 2] = z; G[4 * m + 3] = L[i + 6] > 12 ? 1.5 : 1.1; H[4 * m] = L[i + 3]; H[4 * m + 1] = L[i + 4]; H[4 * m + 2] = L[i + 5]; H[4 * m + 3] = 0; m++; } } } nStatic = n; nGlow = m; lp.clearUpdateRanges(); lc.clearUpdateRanges(); }
    const E = on * .62 / U.uExposure.value; splat.material.uniforms.uK && (splat.material.uniforms.uK.value = E); let n = nStatic; for (let i = 0; i < dyn.n && n < LCAP; i++, n++) { const o = i * 8, k = on > .02 ? 1 / on : 1; lp.array.set(dyn.a.subarray(o, o + 4), n * 4); lc.array.set(dyn.a.subarray(o + 4, o + 8), n * 4); void k; } let m = nGlow; for (let i = 0; i < dyn.g && m < GCAP; i++, m++) { gp.array.set(dyn.gp.subarray(i * 4, i * 4 + 4), m * 4); gc.array.set(dyn.gc.subarray(i * 4, i * 4 + 4), m * 4); }
    for (const [a, k] of [[lp, n], [lc, n], [gp, m], [gc, m]]) { a.clearUpdateRanges(); a.addUpdateRange(0, k * 4); a.needsUpdate = true; }  quad.instanceCount = n; gq.instanceCount = m; glow.visible = m > 0; U.uLightX.value.set(lightC.x, lightC.y, 1 / LS, E); U.uLight.value = black; renderer.setRenderTarget(lightRT); renderer.setClearColor(0, 1); renderer.clear(true, false, false); renderer.render(lightScene, nullCam); renderer.setRenderTarget(null); U.uLight.value = lightRT.texture;
  }

  // ---- shadows: a tight map for the street and a wide one for the block
  const SH = [0, 1].map(() => { const rt = new THREE.WebGLRenderTarget(Q.sh, Q.sh, { depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); rt.depthTexture = new THREE.DepthTexture(Q.sh, Q.sh, THREE.UnsignedIntType); rt.depthTexture.compareFunction = THREE.LessEqualCompare; rt.depthTexture.minFilter = rt.depthTexture.magFilter = THREE.LinearFilter; return { rt, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 1000), c: new THREE.Vector3(1e9, 0, 0), sun: new THREE.Vector3(), at: -99, v: 0 }; });
  U.uShadow0.value = SH[0].rt.depthTexture; U.uShadow1.value = SH[1].rt.depthTexture; U.uShPar.value.set(1 / Q.sh, 1 / Q.sh, 0, 0); const bias = new THREE.Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1), tmp = new THREE.Vector3(), fwd = new THREE.Vector3(), rgt = new THREE.Vector3(), up = new THREE.Vector3(); let frame = 0, clock = 0, cellsV = 0;
  function shadows(eye) {
    const strength = Math.max(U.uSunCol.value.x, U.uSunCol.value.y); U.uShadowOn.value = strength > .012 && !opt.cheap ? 1 : 0; if (!U.uShadowOn.value) return; const sun = U.uSunDir.value; camera.getWorldDirection(fwd); const alt = Math.max(0, eye.y - gnd - 20);
    for (let i = 0; i < 2; i++) {
      const s = SH[i], R = (i ? Q.sh1 : 34) * (1 + alt / 60), res = Q.sh; tmp.copy(eye).addScaledVector(fwd, R * (i ? .72 : .78)); if (tmp.y < gnd || i) { tmp.y = Math.max(gnd, Math.min(tmp.y, i ? gnd + 10 : tmp.y)); }
      if (!opt.everyShadow && frame - s.at < (i ? Q.wide : Q.near) && s.sun.distanceTo(sun) < .002 && s.c.distanceTo(tmp) < R * .10 && s.v === cellsV) continue; if (i && Q.near > 1 && s.c.x < 1e8 && SH[0].at === frame && frame - s.at < Q.wide * 2 && !opt.everyShadow) continue; /* not both maps in one frame: the next one skips the near map. A map just resized (c.x = 1e9) must be drawn before anything reads it */ s.at = frame; s.v = cellsV; // the wide map holds little that moves: redraw when the view has moved on, the city has changed, or some frames have passed
      s.c.copy(tmp); s.sun.copy(sun); rgt.set(0, 1, 0).cross(sun).normalize(); if (!isFinite(rgt.x) || rgt.lengthSq() < .1) rgt.set(1, 0, 0); up.crossVectors(sun, rgt); const tx = 2 * R / res, a = Math.round(tmp.dot(rgt) / tx) * tx, b = Math.round(tmp.dot(up) / tx) * tx, c = tmp.dot(sun), D = i ? 420 : 160; const cam = s.cam; cam.left = cam.bottom = -R; cam.right = cam.top = R; cam.near = 1; cam.far = D + R * 1.6 + 60; cam.position.set(0, 0, 0).addScaledVector(rgt, a).addScaledVector(up, b).addScaledVector(sun, c + D); cam.up.copy(up); cam.matrix.makeBasis(rgt, up, sun).setPosition(cam.position); cam.matrixAutoUpdate = false; cam.matrixWorld.copy(cam.matrix); cam.matrixWorldInverse.copy(cam.matrixWorld).invert(); cam.matrixWorldAutoUpdate = false; cam.updateProjectionMatrix(); (i ? U.uShM1 : U.uShM0).value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).premultiply(bias);
      for (const q of cells.values()) if (q.state === 'live') { const ext = R + Math.min(260, q.top / Math.max(.12, sun.y)) , v = distBox(q.box, tmp.x, tmp.z) < ext; for (const o of [q.b, q.d]) if (o) o.userData.shadow.visible = v && (o === q.b || q.dist < (i ? 160 : 90)); }
      field.shadowPass(shadowScene, i); entities.shadowPass(shadowScene, i); const U0 = i ? U.uShadow1 : U.uShadow0, dt = U0.value; U0.value = null; renderer.setRenderTarget(s.rt); renderer.clear(true, true, false); renderer.render(shadowScene, cam); renderer.setRenderTarget(null); U0.value = dt;
    }
  }

  // ---- planar reflection for bay and wet streets
  const vcam = new THREE.PerspectiveCamera(); let plRT = null; vcam.layers.set(1); vcam.matrixAutoUpdate = false; vcam.matrixWorldAutoUpdate = false;
  function reflection(eye) {
    const use = Q.planar > 0 && !opt.cheap && eye.y < 260 && (U.uWet.value > .05 || nearWater(eye)); U.uPlanarOn.value = use ? 1 : 0; if (!use) return; if (frame % (Q.planar > .4 ? 2 : 3) && plRT && !opt.everyShadow) return;
    const w = Math.round(post.w * Q.planar), h = Math.round(post.h * Q.planar); if (!plRT || plRT.width !== w || plRT.height !== h) { plRT?.dispose(); plRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }); }
    const Y = eye.y < gnd + 6 && U.uWet.value > .05 && phys.ground.height(eye.x, eye.z, 0) > gnd - .5 ? gnd : WATER_Y, f = fwd.set(0, 0, -1).transformDirection(camera.matrixWorld), uu = up.set(0, 1, 0).transformDirection(camera.matrixWorld); vcam.position.set(eye.x, 2 * Y - eye.y, eye.z); tmp.set(-f.x, f.y, -f.z); uu.set(-uu.x, uu.y, -uu.z); rgt.crossVectors(uu, tmp).normalize(); vcam.matrixWorld.makeBasis(rgt, uu, tmp).setPosition(vcam.position); vcam.matrix.copy(vcam.matrixWorld); vcam.matrixWorldInverse.copy(vcam.matrixWorld).invert(); vcam.projectionMatrix.copy(camera.projectionMatrix); vcam.projectionMatrixInverse.copy(camera.projectionMatrixInverse); U.uPlM.value.multiplyMatrices(vcam.projectionMatrix, vcam.matrixWorldInverse);
    const e0 = U.uEye.value.clone(), inv = sky.inv.value.clone(); U.uEye.value.copy(vcam.position); sky.inv.value.copy(U.uPlM.value).invert(); U.uClipY.value = Y + .05; U.uMaskOn.value = 0; U.uPlanar.value = black; U.uPlanarOn.value = 0; renderer.setRenderTarget(plRT); renderer.setClearColor(0, 1); renderer.clear(); renderer.render(scene, vcam); renderer.setRenderTarget(null); U.uEye.value.copy(e0); sky.inv.value.copy(inv); U.uClipY.value = -1e5; U.uMaskOn.value = 1; U.uPlanar.value = plRT.texture; U.uPlanarOn.value = 1;
  }
  let nwT = 0, nwV = true; function nearWater(eye) { if (frame - nwT > 20) { nwT = frame; nwV = eye.y > 12; for (let a = 0; a < 8 && !nwV; a++) for (const r of Q.planar > .4 ? [25, 80, 200] : [20, 55]) if (phys.isWater(eye.x + Math.cos(a * .785) * r, eye.z + Math.sin(a * .785) * r)) { nwV = true; break; } } return nwV; }

  // ---- rain
  const rg = new THREE.InstancedBufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3)); rg.setIndex([0, 1, 2, 0, 2, 3]); rg.boundingSphere = quad.boundingSphere; { const n = 5200, a = new Float32Array(n * 3); for (let i = 0; i < a.length; i++) a[i] = (Math.sin(i * 127.1 + 3) * 43758.5453) % 1 + (Math.sin(i * 127.1 + 3) < 0 ? 1 : 0); rg.setAttribute('iP', new THREE.InstancedBufferAttribute(a, 3)); rg.instanceCount = n; } const rain = new THREE.Mesh(rg, rainMaterial()); rain.frustumCulled = false; rain.renderOrder = 80; rain.visible = false; scene.add(rain);

  const field = new PropField(scene, Q, shadowScene), entities = new Entities({ scene, shadowScene, q: Q, phys, camera }); let propsDirty = true, wasCheap = false; const pEye = new THREE.Vector3(1e9, 0, 0), pDir = new THREE.Vector3(), frustum = new THREE.Frustum(), PV = new THREE.Matrix4(), bx = new THREE.Box3();
  // ---- per frame
  let speed = { x: 0, z: 0 }, fx0 = null, planT = 0, W = 0, Hh = 0, acc = 16, last = { x: 0, z: 0 }, todLocked = false; const size = new THREE.Vector2(), waiters = []; const farOff = 24000;
  const cpu = []; let curFrame = 0;
  function update(dt, focus = camera.position, state) {
    const t0 = performance.now(); frame++; dt = Math.min(dt, .25); clock += dt; U.uTime.value = clock % 3600; stats.uploadMs = 0; if (state) { if (state.time !== undefined && !todLocked) sky.time = state.time; if (state.weather && state.weather !== sky.name && WEATHER[state.weather] && !todLocked) sky.setWeather(state.weather); }
    const x = focus.x, z = focus.z; if (fx0) { const k = Math.min(1, dt * 3); if (focus.vx !== undefined) speed = { x: focus.vx, z: focus.vz }; else if (dt > 0) { const vx = (x - fx0.x) / dt, vz = (z - fx0.z) / dt; if (Math.hypot(vx, vz) < 150) { speed.x += (vx - speed.x) * k; speed.z += (vz - speed.z) * k; } } } fx0 = { x, z }; last = fx0;
    // near/far for this altitude
    const eye = camera.position; const nr = .18 + Math.max(0, eye.y - 6) * .012; if (Math.abs(camera.near - nr) > nr * .15 || camera.far !== farOff) { camera.near = nr; camera.far = farOff; camera.updateProjectionMatrix(); }
    { const p = phys.cell(eye.x, eye.z); if (p) gnd = phys.rel(p, eye.x, eye.z); U.uGndY.value = gnd; } const c = cellAt(x, z); planT -= dt; const R = Q.base + Math.min(500, Math.max(0, eye.y - gnd - 40) * 1.5); if (planT <= 0 || c[0] !== fcx || c[1] !== fcy) { fcx = c[0]; fcy = c[1]; planT = .25; plan(x, z, speed.x, speed.z, R); } dispatch(); if (live) firm(); if (redo.length) rework(); ground?.update(x, z, speed.x, speed.z, dt); shapes?.update(x, z, speed.x, speed.z, dt); if (tint) { const [i, j] = cellAt(x, z); sent += tint.update(i, j, waiters.length ? 8 : 1); } if (live) farPlan(x, z); pool.tick(waiters.length ? 24 : opt.sliceMs || 4);
    // time-sliced upload; geometry objects are only created while there is budget left
    sent = 0; const b0 = performance.now(); let B = opt.timeSlice ? opt.budgetMs * (waiters.length ? Math.max(1, Math.min(8, dt / .016)) : 1) : 1e9; arrived.sort((p, q) => q.dist - p.dist); pump(B); while (arrived.length && (waiters.length || !opt.timeSlice || sent < opt.budgetKB * 1024) && (performance.now() - b0 < B * .6) && uploads.length < 40) { const a = arrived.pop(); if (a.state !== 'phys') continue; materialise(a); pump(Math.max(0, B - (performance.now() - b0))); }
    sky.update(dt); U.uEye.value.copy(eye); entities.sync(state, dt, clock);
    for (let i = waiters.length - 1; i >= 0; i--) { const w = waiters[i]; if (w.test()) { waiters.splice(i, 1); w.ok(); } }
    stats.chunks = cells.size; stats.queued = want.length + inflight + arrived.length; stats.bytes = bytes; stats.updateMs = performance.now() - t0; curFrame = stats.updateMs; stats.dt = dt;
  }
  function cull(dt) {
    camera.updateMatrixWorld(); PV.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(PV); sky.inv.value.copy(PV).invert(); const eye = U.uEye.value.setFromMatrixPosition(camera.matrixWorld), wet = U.uWet.value > .05;
    for (const c of [...cells.values()]) {
      if (c.state !== 'live') continue; if (c.dying) { c.fade -= dt * 1.5; if (c.fade <= 0) { drop(c); continue; } } else if (c.fade < 1) c.fade = Math.min(1, c.fade + dt * (c.dist < 60 ? 6 : 1.6)); const b = c.box, d = distBox(b, eye.x, eye.z); bx.min.set(c.vb[0], -5, c.vb[1]); bx.max.set(c.vb[2], c.top + 30, c.vb[3]); const v = frustum.intersectsBox(bx); setMask(c, Math.round(c.fade * 255), Math.round(c.fade * 255));
      if (c.g) { c.g.visible = v; setFade(c.g, c.fade, 0); } if (c.b) { c.b.visible = v; setFade(c.b, c.fade, 0); c.b.renderOrder = 5 + Math.min(6, d / 200 | 0); c.d && (c.d.renderOrder = c.b.renderOrder); } const dd = Math.max(0, Math.min(1, (Q.detail - Math.hypot(d, eye.y * .7)) / 30)) * c.fade; if (c.d) { c.d.visible = v && dd > 0; setFade(c.d, dd, 0); }
      const L = d < 170 && (wet || true); for (const o of [c.b, c.d]) if (o) L ? o.layers.enable(1) : o.layers.disable(1);
    }
    for (const f of fars) { const b = f.box; bx.min.set(b[0], -5, b[1]); bx.max.set(b[2], 700, b[3]); const v = !!f.live && frustum.intersectsBox(bx); /* a real boolean: three only skips objects whose visible is exactly false */ if (f.g) f.g.visible = v; if (f.b) { f.b.visible = v; if (f.tall !== undefined && f.k) { const n = eye.y > 24 ? f.all : f.tall; f.b.geometry.setDrawRange(0, n); if (!n) f.b.visible = false; } } }
    camera.getWorldDirection(fwd); if (!!opt.cheap !== wasCheap) { wasCheap = !!opt.cheap; propsDirty = true; } if (propsDirty || pEye.distanceTo(eye) > 6 || pDir.dot(fwd) < .995) { propsDirty = false; pEye.copy(eye); pDir.copy(fwd); // widen the frustum a little so small turns need no rebuild
      if (opt.noLod) { Q.treeNear = Q.treeMid = Q.treeFar = 1300; frustum.planes.forEach(p => { p.constant = 1e9; }); } const near = [...cells.values()].filter(c => c.state === 'live' && (!opt.cheap || distBox(c.box, eye.x, eye.z) < 150)); stats.props = field.rebuild(near, eye, frustum, 1); names?.pick(near, eye); } names?.update(); field.updateSignals(entities.signals, clock);
    const step = eye.y > 60 ? 8 : 2; mats.water.uniforms.uOff.value.set(Math.round(eye.x / step) * step, Math.round(eye.z / step) * step); rain.visible = U.uRain.value > .02 && eye.y < 300;
  }
  function render(target = null) {
    const t0 = performance.now(), info = renderer.info; info.reset(); renderer.getDrawingBufferSize(size); if (opt.dynamicRes && stats.dt) { acc += (stats.dt * 1000 - acc) * .05; if (frame % 40 === 0) { if (acc > 21 && stats.scale > .6) stats.scale = Math.max(.6, stats.scale - .08); else if (acc < 17.2 && stats.scale < 1) stats.scale = Math.min(1, stats.scale + .04); } } else if (!opt.dynamicRes) stats.scale = 1; const s = Math.min(Q.scale, Math.sqrt(Q.mp * 1e6 / ((W || size.x) * (Hh || size.y)))) * stats.scale; post.size((W || size.x) * s, (Hh || size.y) * s); U.uRes.value.set(post.w, post.h);
    const asp = (W || size.x) / (Hh || size.y); if (Math.abs(camera.aspect - asp) > .001) { camera.aspect = asp; camera.updateProjectionMatrix(); } cull(stats.dt || .016); const eye = U.uEye.value, ac = renderer.autoClear; renderer.autoClear = false; U.uTone.value = 0; entities.frame(camera, clock); lights(eye); sky.clouds(); shadows(eye); reflection(eye);
    renderer.setRenderTarget(post.main); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.render(scene, camera); post.finish(target, sky.sunY); renderer.setRenderTarget(null); U.uTone.value = 1; renderer.autoClear = ac;
    stats.drawCalls = info.render.calls; stats.triangles = info.render.triangles; stats.renderMs = performance.now() - t0; stats.cpuMs = curFrame + stats.renderMs; cpu.push(stats.cpuMs); if (cpu.length > 600) cpu.shift();
  }
  /** Resolves when every cell within r metres is drawn and solid; these cells are built before all others. onProgress(0..1). */
  const whenReady = (x, z, r = 250, onProgress) => new Promise(ok => { planT = 0; let best = -1; waiters.push({ x, z, r, ok, test: () => { let n = 0, d = 0; const a = cellAt(x - r, z - r), b = cellAt(x + r, z + r); for (let i = a[0]; i <= b[0]; i++) for (let j = a[1]; j <= b[1]; j++) if (distBox(cellBox(i, j), x, z) < r) { const c = cells.get(key(i, j)); n++; if (c) d += { loading: .1, phys: .6, upload: .8, live: 1 }[c.state] || 0; } const f = n ? d / n : 1; if (f > best) onProgress?.(best = f); return f > .9999; } }); });
  const ground = live && opt.ground !== false ? createGround({ live, setCell, ready: () => ready, setWide: w => { if (!dead) tint?.setWide(w); } }) : null; // colours, roofs and trees seen from the air
  const shapes = live && opt.shapes !== false ? createShapes({ live, refresh, cells, ready: () => ready, onTrees: (i, j, t) => ground?.trees(i, j, t) }) : null; // measured roofs and walls arrive after the first picture
  const mine = scene.children.filter(o => !outside.has(o));
  let readyOk; const ready = new Promise(ok => { readyOk = ok; }); if (live) ready.then(() => { const p = fx0 || { x: 0, z: 0 }, c = cellAt(p.x, p.z); for (let i = 0; i < Math.max(1, pool.w.length) && !dead; i++) pool.run(i, 'go', [c[0] / 8 - .5, c[1] / 8 - .5]).catch(() => {}); }); /* now the large building layer */ waiters.push({ ok: () => readyOk(), test: () => { const p = fx0; if (!p) return false; const c = cells.get(key(...cellAt(p.x, p.z))); if (!c || c.state !== 'live') return false; for (const q of cells.values()) if (q.dist < 200 && q.state !== 'live') return false; return want.every(w => distBox(cellBox(w[1], w[2]), p.x, p.z) > 200); } });
  return {
    /** marked parking bays on lots near a point, flat [x, z, heading] */ stallsNear(x, z, r) { const o = []; for (const c of cells.values()) if (c.stalls && x > c.box[0] - r && x < c.box[2] + r && z > c.box[1] - r && z < c.box[3] + r) for (let i = 0; i < c.stalls.length; i += 3) if (Math.hypot(c.stalls[i] - x, c.stalls[i + 1] - z) < r) o.push(c.stalls[i], c.stalls[i + 1], c.stalls[i + 2]); return o; },
    update, render, ready, whenReady, refresh, setCell, scene, shapes, measured: ground, main: () => post.main, farDone, stats, entities, sky, get colliders() { return phys.colliders; }, get water() { return phys.water; }, get ground() { return phys.ground; }, phys, cells, cpu, options: opt, mats, field, pool,
    setTimeOfDay(s) { sky.time = ((s % 86400) + 86400) % 86400; }, setWeather(w, snap) { sky.setWeather(w); if (snap) sky.snap(); }, lockSky(v) { todLocked = v; }, setSize(w, h, dpr = 1) { dpr = Math.min(dpr, Math.max(1, Math.sqrt(3.7e6 / (w * h)))); W = Math.round(w * dpr); Hh = Math.round(h * dpr); renderer.setPixelRatio(1); renderer.setSize(W, Hh, false); }, lightning: () => sky.strike,
    setQuality(q) { const n = QUALITY[q]; if (!n) return; const keep = Q; Q = Object.assign(Q, n); void keep; post.q = Q; post.w = 0; for (const m of [mats.g, mats.b, mats.gf, mats.bf, field.mat]) { m.defines.SH_TAPS = Q.taps; m.needsUpdate = true; } for (const s of SH) { s.rt.setSize(Q.sh, Q.sh); s.c.set(1e9, 0, 0); } U.uShPar.value.set(1 / Q.sh, 1 / Q.sh, 0, 0); lightRT.setSize(Q.light, Q.light); planT = 0; propsDirty = true; quality = q; }, get quality() { return quality; },
    /** Compiles every shader without blocking where the browser can (KHR_parallel_shader_compile). Await it before the first draw. */
    async warm() {
      const set = new Set([...Object.values(mats), post.down, post.up, post.final]), add = o => { for (const m of [o.material].flat()) if (m) set.add(m); }; for (const o of mine) o.traverse(add); for (const q of [shadowScene, lightScene, sky.lutScene, sky.cloudScene]) q?.traverse(add);
      const s = new THREE.Scene(), g = new THREE.BufferGeometry(), cam = new THREE.PerspectiveCamera(), t = performance.now(), list = [...set].filter(m => m.isMaterial); let blocked = 0; const jobs = []; for (const m of list) { if (dead) return; s.clear(); s.add(new THREE.Mesh(g, m)); const a = performance.now(); jobs.push(renderer.compileAsync(s, cam)); const d = performance.now() - a; blocked = Math.max(blocked, d); if (d > 4) await new Promise(k => setTimeout(k)); }
      await Promise.all(jobs); const step = async f => { const a = performance.now(); f(); const d = performance.now() - a; blocked = Math.max(blocked, d); if (d > 4) await new Promise(k => setTimeout(k)); };
      for (const p of [...renderer.info.programs]) { if (dead) return; await step(() => { p.getUniforms(); p.getAttributes(); }); } const bones = {}; for (const m of list) for (const k in m.uniforms || {}) { const v = m.uniforms[k]?.value; if (v?.isTexture && v !== field.tex && v.version > 0) bones[k + m.id] = { value: v }; } const TX = { ...bones, ...U }; for (const k in TX) if (TX[k].value?.isTexture && !TX[k].value.isRenderTargetTexture && !TX[k].value.isDepthTexture) { if (dead) return; await step(() => renderer.initTexture(TX[k].value)); }
      return stats.warm = { programs: list.length, ms: Math.round(performance.now() - t), longest: +blocked.toFixed(1) };
    },
    /** Frees everything this world made on the GPU and in the scene; createWorld may then be called again on the same renderer. */
    dispose() {
      if (dead) return; dead = pool.dead = true; pool.w.forEach(w => w.terminate()); for (const c of [...cells.values()]) drop(c); for (const f of [...fars]) dropFar(f); uploads.length = arrived.length = waiters.length = 0;
      const free = o => { if (o.geometry) { if (o.geometry.userData?.bufs) freeGeometry(o.geometry); else o.geometry.dispose(); } for (const m of [o.material].flat()) m?.dispose?.(); };
      shapes?.dispose(); ground?.dispose(); tint?.dispose(); names?.dispose(); for (const o of mine) { o.traverse(free); scene.remove(o); } for (const s of [shadowScene, lightScene, post.scene, sky.lutScene, sky.cloudScene]) s?.traverse(free); for (const m of [...Object.values(mats), post.down, post.up, post.final]) m.dispose?.();
      for (const o of [entities, field]) for (const v of Object.values(o)) for (const t of [v].flat()) { if (t?.isTexture || t?.isMaterial || t?.isBufferGeometry) t.dispose(); }
      for (const t of [post.main, ...post.pyr || [], sky.rt, ...sky.cl, lightRT, plRT, ...SH.map(s => s.rt), black, maskTex, U.uNoise.value, U.uSigns.value, ...texs]) { t?.depthTexture?.dispose(); t?.dispose(); }
      for (const k in U) if (U[k].value?.isTexture) U[k].value = null; renderer.setRenderTarget(null); renderer.resetState();
    },
  };
}
