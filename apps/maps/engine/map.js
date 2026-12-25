// The map engine: tile scheduler, WebGL2 renderer, overlays. No DOM beyond its canvas.
import { Camera, clamp, lon2x, lat2y } from './camera.js';
import { THEMES, palette, lineParams, hex, lin, L } from './style.js';
import { Glyphs, Sprites } from './glyphs.js';
import { Labels } from './labels.js';
import * as SH from './shaders.js';
import { loadJSON, getBase } from '../../../core/load.js';

export const BBOX = [-80.290, 25.700, -80.110, 25.870];
const B = { x0: lon2x(BBOX[0]), x1: lon2x(BBOX[2]), y0: lat2y(BBOX[3]), y1: lat2y(BBOX[1]) };
export const OVX = (B.x0 + B.x1) / 2, OVY = (B.y0 + B.y1) / 2, OVU = 1 / 2 ** 27; // overlay units = z14 tile units
export const toOv = (lon, lat) => [(lon2x(lon) - OVX) / OVU, (lat2y(lat) - OVY) / OVU];
const MAXZ = 14, key = (z, x, y) => z + '/' + x + '/' + y;
const ease = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);

export class AtlasMap {
  constructor(canvas, opt = {}) {
    this.canvas = canvas; this.opt = { labels: true, buildings: true, worker: true, aa: true, fade: 220, cacheBytes: 220e6, labelBudget: 3, ...opt };
    this.cam = new Camera(); this.cam.lngLat = [-80.19, 25.782]; this.cam.zoom = 12.5; this.minZoom = 10; this.maxZoom = 22;
    this.theme = 'light'; this.tiles = new Map(); this.queue = []; this.inflight = new Map(); this.uploads = []; this.listeners = {}; this.overlays = new Map(); this.has = null; this.frameNo = 0; this.need = true; this.lastPlace = 0; this.nextId = 1;
    this.stats = { drawCalls: 0, triangles: 0, tilesLoaded: 0, tilesFailed: 0, tilesCancelled: 0, frameCpuMs: [], labelMs: [], labelSliceMs: [], decodeMs: [], buildMs: [], uploadMs: [], bytes: 0, gpuBytes: 0, frames: 0 };
    this.sunAz = null; this.traffic = false; this.animators = new Set(); this.fps = [];
    this.gl = canvas.getContext('webgl2', { antialias: this.opt.aa, stencil: true, depth: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!this.opt.preserve });
    if (!this.gl) throw new Error('WebGL2 is not available');
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; this.emit('lost'); });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; for (const t of this.tiles.values()) if (t.data) { t.gpu = null; } this.initGL(); this.need = true; this.emit('restored'); });
    this.resize(); this.initGL(); this.initWorkers();
    this.loop = this.loop.bind(this); requestAnimationFrame(this.loop);
  }
  on(e, f) { (this.listeners[e] ||= new Set()).add(f); return () => this.listeners[e].delete(f); }
  emit(e, d) { const l = this.listeners[e]; if (l) for (const f of l) f(d); }
  // ---------- workers and tiles
  initWorkers() {
    this.workers = []; const n = this.opt.worker ? clamp((navigator.hardwareConcurrency || 4) - 2, 1, 3) : 0;
    try {
      for (let i = 0; i < n; i++) { const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); w.load = 0; w.postMessage({ base: getBase() }); w.onmessage = e => this.onTile(w, e.data); w.onerror = e => { e.preventDefault?.(); this.workerFail(w); }; this.workers.push(w); }
    } catch { this.workers = []; }
    this.mode = this.workers.length ? 'worker' : 'main';
  }
  workerFail(w) { this.workers = this.workers.filter(x => x !== w); w.terminate(); for (const [id, r] of this.inflight) if (r.w === w) { this.inflight.delete(id); r.t.state = 'idle'; } if (!this.workers.length) this.mode = 'main'; this.need = true; }
  async loadIndex() {
    const j = await loadJSON('tiles/index.json'); this.index = j; this.has = new Set(j.tiles.map(t => typeof t === 'string' ? t : t.join('/'))); this.need = true; return j;
  }
  exists(z, x, y) { return this.has ? this.has.has(key(z, x, y)) : false; }
  tile(z, x, y) { const k = key(z, x, y); let t = this.tiles.get(k); if (!t && this.exists(z, x, y)) this.tiles.set(k, t = { k, z, x, y, state: 'idle', used: 0, shown: 0, tries: 0 }); return t; }
  pump() {
    const cap = this.workers.length ? this.workers.length * 3 : 1; this.queue.sort((a, b) => a.pr - b.pr);
    while (this.queue.length && this.inflight.size < cap) {
      const t = this.queue.shift(); t.state = 'loading'; const id = this.nextId++;
      if (this.workers.length) { const w = this.workers.reduce((a, b) => b.load < a.load ? b : a); w.load++; this.inflight.set(id, { t, w }); w.postMessage({ id, z: t.z, x: t.x, y: t.y }); }
      else { this.inflight.set(id, { t }); import('./tilework.js').then(m => m.loadTile(t.z, t.x, t.y)).then(tile => this.onTile(null, { id, tile }), e => this.onTile(null, { id, error: String(e) })); }
    }
  }
  onTile(w, m) {
    const r = this.inflight.get(m.id); if (!r) return; this.inflight.delete(m.id); if (w) w.load--; const t = r.t;
    if (m.cancelled) { t.state = 'idle'; this.stats.tilesCancelled++; }
    else if (m.error) { t.tries++; this.stats.tilesFailed++; t.state = t.tries < 3 ? 'idle' : 'failed'; t.retryAt = performance.now() + 800 * t.tries; this.emit('tileerror', { t, error: m.error }); }
    else { t.state = 'ready'; t.data = m.tile; const d = m.tile, s = this.stats; s.tilesLoaded++; s.bytes += d.bytes; push(s.decodeMs, d.decodeMs); push(s.buildMs, d.buildMs); this.uploads.push(t); this.emit('tile', t); }
    this.need = true; this.pump();
  }
  upload(t) {
    const t0 = performance.now(), gl = this.gl, d = t.data, g = t.gpu = { bufs: [], vaos: [], bytes: 0 };
    const buf = (a, target = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, a, gl.STATIC_DRAW); g.bufs.push(b); g.bytes += a.byteLength; return b; };
    const vao = f => { const v = gl.createVertexArray(); gl.bindVertexArray(v); f(); gl.bindVertexArray(null); g.vaos.push(v); return v; };
    const at = (i, n, stride, off, div = 0) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.SHORT, false, stride, off); if (div) gl.vertexAttribDivisor(i, div); };
    if (d.fi.length) { g.fill = vao(() => { buf(d.fv); at(0, 2, 8, 0); at(1, 1, 8, 4); buf(d.fi, gl.ELEMENT_ARRAY_BUFFER); }); g.fn = d.fi.length; g.ft = d.fi.BYTES_PER_ELEMENT === 2 ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT; }
    if (d.lines.length) { const b = buf(d.lines), n = d.lines.length / 8; const mk = o => vao(() => { gl.bindBuffer(gl.ARRAY_BUFFER, b); at(0, 4, 16, o * 16, 1); at(1, 4, 16, o * 16 + 8, 1); }); g.cn = d.coast; if (d.coast) g.coast = mk(0); g.ln = n - d.coast; if (g.ln) g.line = mk(d.coast); }
    if (d.walls.length) { g.wall = vao(() => { buf(d.walls); at(0, 4, 16, 0, 1); at(1, 4, 16, 8, 1); }); g.wn = d.walls.length / 8; g.roof = vao(() => { buf(d.rv); at(0, 2, 8, 0); at(1, 2, 8, 4); buf(d.ri, gl.ELEMENT_ARRAY_BUFFER); }); g.rn = d.ri.length; g.rt = d.ri.BYTES_PER_ELEMENT === 2 ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT; }
    if (d.trees.length) { g.tree = vao(() => { buf(d.trees); at(0, 2, 4, 0, 1); }); g.tn = d.trees.length / 2; }
    if (!t.lab) { t.lab = d.lab; t.E = d.E; t.og = d.og; t.nums = d.nums; } this.stats.gpuBytes += g.bytes; push(this.stats.uploadMs, performance.now() - t0);
  }
  free(t) { const gl = this.gl, g = t.gpu; if (g) { for (const b of g.bufs) gl.deleteBuffer(b); for (const v of g.vaos) gl.deleteVertexArray(v); this.stats.gpuBytes -= g.bytes; } this.tiles.delete(t.k); }
  /** quadtree walk: coarser tiles far away when pitched */
  ideal() {
    const c = this.cam, out = [], quad = c.footprint(40), zf = clamp(Math.floor(c.zoom + 1e-6), 10, MAXZ), E = quad.map((p, i) => { const q = quad[(i + 1) % 4]; return [p[1] - q[1], q[0] - p[0]]; });
    const over = (x0, y0, x1, y1) => {
      let a = Infinity, b = -Infinity, d = Infinity, e = -Infinity; for (const p of quad) { a = Math.min(a, p[0]); b = Math.max(b, p[0]); d = Math.min(d, p[1]); e = Math.max(e, p[1]); }
      if (x1 < a || x0 > b || y1 < d || y0 > e) return false;
      for (const n of E) { let m0 = Infinity, m1 = -Infinity, k0 = Infinity, k1 = -Infinity; for (const p of quad) { const v = p[0] * n[0] + p[1] * n[1]; m0 = Math.min(m0, v); m1 = Math.max(m1, v); } for (const p of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) { const v = p[0] * n[0] + p[1] * n[1]; k0 = Math.min(k0, v); k1 = Math.max(k1, v); } if (k1 < m0 || k0 > m1) return false; }
      return true;
    };
    const cx = this.cam.unproject(c.ox, c.oy);
    const walk = (z, x, y) => {
      const s = 1 / 2 ** z; if (z >= 10 && !this.exists(z, x, y)) return; if (!over(x * s, y * s, x * s + s, y * s + s)) return;
      if (z >= 10) {
        const nx = clamp(c.x, x * s, x * s + s), ny = clamp(c.y, y * s, y * s + s), dx = (nx - c.x) * c.ws, dy = (ny - c.y) * c.ws, dist = Math.max(c.D * .5, c.D - (-c.sb * dx + c.cb * dy) * c.sp);
        const want = c.pitch < 20 ? zf : Math.min(zf, Math.floor(c.zoom - Math.log2(Math.max(1, dist / c.D / 1.7)) + 1e-6));
        if (z >= Math.max(10, want)) { out.push({ z, x, y, pr: Math.hypot(nx - cx[0], ny - cx[1]) * c.ws }); return; }
        let any = false; for (let i = 0; i < 4; i++) any ||= this.exists(z + 1, 2 * x + (i & 1), 2 * y + (i >> 1)); if (!any) { out.push({ z, x, y, pr: 0 }); return; }
      }
      for (let i = 0; i < 4; i++) walk(z + 1, 2 * x + (i & 1), 2 * y + (i >> 1));
    };
    const s10 = 1024; for (let x = Math.floor(B.x0 * s10); x <= Math.floor(B.x1 * s10); x++) for (let y = Math.floor(B.y0 * s10); y <= Math.floor(B.y1 * s10); y++) walk(10, x, y);
    return out;
  }
  schedule(now) {
    const ideal = this.ideal(), want = new Set(), under = [], main = []; this.pending = 0;
    const ask = (z, x, y, pr) => { const t = this.tile(z, x, y); if (!t) return null; t.used = this.frameNo; want.add(t.k); if (t.state === 'idle' && !(t.retryAt > now)) { t.pr = pr; if (!t.queued) { t.queued = true; this.queue.push(t); } } else if (t.state === 'idle' && t.retryAt) setTimeout(() => this.need = true, 500); return t; };
    for (const q of ideal) {
      const t = ask(q.z, q.x, q.y, q.pr); const ready = t && t.gpu; if (!ready) this.pending++;
      let f = 1; if (ready) { if (t.last !== this.frameNo - 1) { if (!t.shown || now - (t.lastT || 0) > 0) t.t0 = now; } t.last = this.frameNo; t.lastT = now; t.shown = t.shown || now; f = this.opt.fade ? ease((now - t.t0) / this.opt.fade) : 1; if (f < 1) this.need = true; main.push({ t, f }); }
      if (f < 1) {
        const n = 1 / 2 ** q.z, clip = [q.x * n, q.y * n, (q.x + 1) * n, (q.y + 1) * n]; let found = false;
        for (let z = q.z - 1; z >= 10; z--) { const p = this.tiles.get(key(z, q.x >> (q.z - z), q.y >> (q.z - z))); if (p?.gpu) { p.used = this.frameNo; under.push({ t: p, f: 1, clip }); found = true; break; } }
        const kids = (z, x, y, d) => { for (let i = 0; i < 4; i++) { const a = 2 * x + (i & 1), b = 2 * y + (i >> 1), p = this.tiles.get(key(z + 1, a, b)); if (p?.gpu) { p.used = this.frameNo; under.push({ t: p, f: 1, kid: true }); } else if (d > 1 && z + 2 <= MAXZ) kids(z + 1, a, b, d - 1); } }; if (q.z < MAXZ) kids(q.z, q.x, q.y, 2);
        if (!found && !ready && q.z > 10) ask(Math.max(10, q.z - 2), q.x >> Math.min(2, q.z - 10), q.y >> Math.min(2, q.z - 10), q.pr * .3 - 100); // a coarse parent first
      }
    }
    // cancel: queued tiles nobody wants any more, and loading ones that left the view
    this.queue = this.queue.filter(t => { if (want.has(t.k) && t.state === 'idle') return true; t.queued = false; if (t.state === 'idle') this.stats.tilesCancelled++; return false; });
    for (const [id, r] of this.inflight) if (!want.has(r.t.k) && r.w && !r.cancel && !r.t.keep) { r.cancel = true; r.w.postMessage({ cancel: id }); }
    this.pump(); for (const r of this.inflight.values()) r.t.queued = false;
    if (this.stats.gpuBytes > this.opt.cacheBytes) { const old = [...this.tiles.values()].filter(t => t.gpu && t.used < this.frameNo && t.z > 11).sort((a, b) => a.used - b.used); for (const t of old) { if (this.stats.gpuBytes < this.opt.cacheBytes * .85) break; this.free(t); } }
    return { under, main };
  }
  /** load every tile into memory (Save area offline) */
  async preload(onp) { const all = [...this.has]; let done = 0; for (const k of all) { const [z, x, y] = k.split('/').map(Number), t = this.tile(z, x, y); t.keep = true; if (t.state === 'idle' && !t.queued) { t.pr = 1e6; } } this.opt.cacheBytes = Infinity;
    const step = () => { for (const k of all) { const t = this.tiles.get(k); if (t.state === 'idle' && !t.queued && this.inflight.size < this.workers.length * 3) { t.state = 'loading'; const id = this.nextId++; if (this.workers.length) { const w = this.workers.reduce((a, b) => b.load < a.load ? b : a); w.load++; this.inflight.set(id, { t, w }); w.postMessage({ id, z: t.z, x: t.x, y: t.y }); } } } };
    while (done < all.length) { step(); this.pump(); await new Promise(r => setTimeout(r, 40)); done = all.filter(k => ['ready', 'failed'].includes(this.tiles.get(k).state)).length; onp?.(done, all.length); this.need = true; } return all.filter(k => this.tiles.get(k).state === 'failed').length; }
  // ---------- GL
  initGL() {
    const gl = this.gl; this.prog = {};
    for (const k of ['FILL', 'LINE', 'WALL', 'ROOF', 'TREE', 'TEXT']) { const p = gl.createProgram(); SH[k].forEach((s, i) => { const o = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(k + (i ? ' fs ' : ' vs ') + gl.getShaderInfoLog(o)); gl.attachShader(p, o); }); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(k + gl.getProgramInfoLog(p)); const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[a] = gl.getUniformLocation(p, a); } this.prog[k] = { p, u }; }
    const tex = (f) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); f(); return t; };
    this.glyphs ||= new Glyphs(); this.sprites ||= new Sprites(this.dpr); this.labels ||= new Labels(this.glyphs, this.sprites); this.labels.sheet = B;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); this.texG = tex(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, this.glyphs.W, this.glyphs.H, 0, gl.RED, gl.UNSIGNED_BYTE, this.glyphs.data)); this.texS = tex(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.sprites.W, this.sprites.H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)); this.sprites.dirty = true;
    const dyn = () => { const v = gl.createVertexArray(), b = gl.createBuffer(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); [[4, 0], [4, 16], [4, 32], [3, 48]].forEach(([n, o], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 60, o); gl.vertexAttribDivisor(i, 1); }); gl.bindVertexArray(null); return { v, b }; }; this.dynT = dyn(); this.dynI = dyn();
    // sheet: water base, paper mask outside coverage, neatline
    const [w, n] = [(B.x0 - OVX) / OVU, (B.y0 - OVY) / OVU], e = -w, s = -n, Z = 4e6, quad = (a, b, c, d, st) => [a, b, st, c, b, st, c, d, st, a, b, st, c, d, st, a, d, st];
    const mk = arr => { const v = gl.createVertexArray(), b = gl.createBuffer(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 12, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 12, 8); gl.bindVertexArray(null); return { v, n: arr.length / 3 }; };
    this.base = mk(quad(w, n, e, s, 17)); this.mask = mk([...quad(-Z, -Z, Z, n, 20), ...quad(-Z, s, Z, Z, 20), ...quad(-Z, n, w, s, 20), ...quad(e, n, Z, s, 20)]);
    const seg = []; const tick = (a, b, k0, k1, f) => { let i = 0; for (let v = a; v < b - 1e-9; v += .01, i++) { const p = f(v), q = f(Math.min(b, v + .01)); seg.push(...p, ...q, i % 2 ? L.neat : L.neatB, 0, 0, 3); } };
    seg.push(w, n, e, n, L.neat, 0, 0, 0, e, n, e, s, L.neat, 0, 0, 0, e, s, w, s, L.neat, 0, 0, 0, w, s, w, n, L.neat, 0, 0, 0);
    tick(BBOX[0], BBOX[2], 0, 0, v => [toOv(v, 25)[0], n]); tick(BBOX[0], BBOX[2], 0, 0, v => [toOv(v, 25)[0], s]); tick(BBOX[1], BBOX[3], 0, 0, v => [w, toOv(-80, v)[1]]); tick(BBOX[1], BBOX[3], 0, 0, v => [e, toOv(-80, v)[1]]);
    const old = this.overlays; this.overlays = new Map(); this.setLine('neat', new Float32Array(seg), { order: 0 }); for (const [id, o] of old) if (id !== 'neat') this.setLine(id, o.data, o);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); for (const t of this.tiles.values()) if (t.data && !t.gpu) this.uploads.push(t); this.lw = new Float32Array(256);
  }
  /** overlay lines. data: 8 floats per segment (x0,y0,x1,y1 in overlay units, style, width dm, distance, flags) */
  setLine(id, data, opt = {}) {
    const gl = this.gl; let o = this.overlays.get(id); if (o) { gl.deleteBuffer(o.b); gl.deleteVertexArray(o.v); } const sort = () => { this.sorted = [...this.overlays.values()].sort((a, b) => a.order - b.order); this.need = true; }; if (!data || !data.length) { this.overlays.delete(id); sort(); return; }
    o = { order: 1, off: 0, alpha: 1, progress: 0, ghost: false, visible: true, ...opt, data, n: data.length / 8, v: gl.createVertexArray(), b: gl.createBuffer() }; gl.bindVertexArray(o.v); gl.bindBuffer(gl.ARRAY_BUFFER, o.b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); gl.vertexAttribDivisor(i, 1); } gl.bindVertexArray(null); this.overlays.set(id, o); sort(); return o;
  }
  setTheme(t) { this.theme = t; this.need = true; this.placeNow = true; this.emit('theme', t); }
  resize() {
    const c = this.canvas, w = c.clientWidth || 800, h = c.clientHeight || 600, dpr = Math.min(this.opt.maxDpr || 2, window.devicePixelRatio || 1); if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); } this.dpr = dpr; this.cam.w = w; this.cam.h = h;
    if (this.sprites && this.sprites.dpr !== Math.max(1, dpr)) { this.sprites = new Sprites(dpr); this.labels.s = this.sprites; this.sprites.dirty = true; }
    const fit = Math.log2(Math.min((w - 40) / 512 / (B.x1 - B.x0), (h - 40) / 512 / (B.y1 - B.y0))); this.minZoom = Math.max(9, Math.min(12, fit - .25)); this.clampCam(); this.cam.update(); this.need = this.placeNow = true;
  }
  clampCam() { const c = this.cam; c.zoom = clamp(c.zoom, this.minZoom, this.maxZoom); c.pitch = clamp(c.pitch, 0, 70); c.x = clamp(c.x, B.x0, B.x1); c.y = clamp(c.y, B.y0, B.y1); c.bearing = ((c.bearing % 360) + 540) % 360 - 180; }
  loop(now) {
    requestAnimationFrame(this.loop); const dt = Math.min(100, now - (this.prevT || now)); this.prevT = now;
    if (this.lost) return; const busyBefore = this.animators.size; for (const f of [...this.animators]) if (f(now, dt) === false) this.animators.delete(f);
    if (!this.need && !busyBefore && !this.uploads.length) { this.idleT ??= now; return; } this.idleT = null; this.need = false; const t0 = performance.now(); this.render(now, dt); const ms = performance.now() - t0; push(this.stats.frameCpuMs, ms, 2000); this.stats.frames++; push(this.fps, dt, 60); this.emit('frame', ms);
  }
  animate(f) { this.animators.add(f); this.need = true; return () => this.animators.delete(f); }
  sun(t) { if (this.sunAz === null) return t.sun; const h = this.sunAz, a = (h - 12) / 6.4 * Math.PI / 2, el = Math.max(.16, Math.cos(a)); return [Math.sin(a) * -1, .45, el * 1.1].map((v, i) => i === 1 ? .45 : v); }
  render(now, dt) {
    const gl = this.gl, c = this.cam, S = this.stats, th = THEMES[this.theme], pal = palette(this.theme), dpr = this.dpr; this.frameNo++; this.clampCam(); c.update(); S.drawCalls = 0; S.triangles = 0;
    let up = 0; const u0 = performance.now(); while (this.uploads.length && (up++ < 1 || performance.now() - u0 < 3)) { const t = this.uploads.shift(); if (this.tiles.get(t.k) === t && !t.gpu) this.upload(t); } if (this.uploads.length) this.need = true;
    const { under, main } = this.has ? this.schedule(now) : { under: [], main: [] }; this.visible = main; const sky = hex(th.sky), fk = c.pitch > 35 ? lin(c.pitch, 35, 55) : 0, fogD = c.D * 1.9, zoom = c.zoom;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height); const bg = c.pitch > 50 ? sky : hex(th.fill.paper); gl.clearColor(bg[0], bg[1], bg[2], 1); gl.stencilMask(255); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT); gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST); gl.depthMask(false);
    const M = this._m ||= new Float32Array(16), ALL = [-1e9, -1e9, 1e9, 1e9]; let cur;
    const use = k => { cur = this.prog[k]; gl.useProgram(cur.p); const u = cur.u; if (u.uFog) { gl.uniform4f(u.uFog, sky[0], sky[1], sky[2], fogD); gl.uniform1f(u.uFogK, fk); } if (u.uFade) gl.uniform1f(u.uFade, 1); if (u.uClip) gl.uniform4fv(u.uClip, ALL); return u; };
    const count = tri => { S.drawCalls++; S.triangles += tri; };
    const setTile = (u, q) => { const t = q.t, un = 1 / 2 ** t.z / t.E; gl.uniformMatrix4fv(u.uM, false, c.matrix(t.x / 2 ** t.z, t.y / 2 ** t.z, un, M)); const e = (c.pitch ? 1 : .3) / (un * c.ws); let cl = [-e, -e, t.E + e, t.E + e]; if (q.clip) { const f = 2 ** t.z * t.E, ox = t.x * t.E, oy = t.y * t.E; cl = [q.clip[0] * f - ox - e, q.clip[1] * f - oy - e, q.clip[2] * f - ox + e, q.clip[3] * f - oy + e]; } gl.uniform4fv(u.uClip, cl); gl.uniform1f(u.uFade, q.f); return un * c.ws; };
    lineParams(zoom, this.lw); const ovPx = 1 / (OVU * c.ws); const ovM = u => gl.uniformMatrix4fv(u.uM, false, c.matrix(OVX, OVY, OVU, M));
    const lineU = u => { gl.uniform4fv(u.uC, pal.line); gl.uniform4fv(u.uW, this.lw); gl.uniform1f(u.uDm, .1 * c.ppm); gl.uniform1f(u.uOff, 0); gl.uniform1f(u.uAlpha, 1); gl.uniform2f(u.uProg, 0, 0); gl.uniform1f(u.uDpr, dpr); };
    let u = use('FILL'); gl.uniform4fv(u.uC, pal.fill); ovM(u); gl.bindVertexArray(this.base.v); gl.drawArrays(gl.TRIANGLES, 0, 6); count(2);
    for (const set of [under, main]) {
      if (!set.length) continue; let first = true; const lines = (vk, nk) => { for (const q of set) { const g = q.t.gpu; if (!g[vk]) continue; if (first) { u = use('LINE'); lineU(u); first = false; } const s = setTile(u, q); gl.uniform1f(u.uPx, 1 / s); gl.uniform1f(u.uZf, zoom - q.t.z - Math.log2(8192 / q.t.E) + (q.t.E === 8192 ? 0 : 1)); gl.bindVertexArray(g[vk]); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, g[nk]); count(g[nk] * 2); } first = true; };
      lines('coast', 'cn'); u = use('FILL'); gl.uniform4fv(u.uC, pal.fill); for (const q of set) { const g = q.t.gpu; if (!g.fill) continue; setTile(u, q); gl.bindVertexArray(g.fill); gl.drawElements(gl.TRIANGLES, g.fn, g.ft, 0); count(g.fn / 3); } lines('line', 'ln');
    }
    // paper outside coverage
    u = use('FILL'); gl.uniform4fv(u.uC, pal.fill); ovM(u); gl.bindVertexArray(this.mask.v); gl.drawArrays(gl.TRIANGLES, 0, 24); count(8);
    // ---- buildings
    const rise = ease(lin(zoom, 14, 15.2)), doB = this.opt.buildings && zoom > 13; const bset = doB ? main : [], sun = this.sun(th);
    const bUni = (u, q) => { const t = q.t, un = 1 / 2 ** t.z / t.E; t.b0 ??= now; const r = ease((now - t.b0) / 600); if (r < 1) this.need = true; gl.uniformMatrix4fv(u.uM, false, c.matrix(t.x / 2 ** t.z, t.y / 2 ** t.z, un, M)); gl.uniform1f(u.uRise, rise * r); if (u.uM2) gl.uniform1f(u.uM2, un * c.ws / c.ppm); gl.uniform1f(u.uFade, q.f); return un; };
    const bCom = (u, col) => { gl.uniform3fv(u.uSun, sun); gl.uniform1f(u.uCap, c.D * c.cp / c.ppm * .32); gl.uniform1f(u.uAmb, th.ambient); gl.uniform3fv(u.uWarm, hex(th.warm || '#ffffff').slice(0, 3)); gl.uniform3fv(u.uCool, hex(th.cool || '#5a5570').slice(0, 3)); gl.uniform3fv(u.uCol, hex(col).slice(0, 3)); gl.uniform4f(u.uShadow, 0, 0, 0, 0); gl.uniform4f(u.uShade, 0, 0, 0, 0); };
    if (bset.length && th.shadow && rise > .01) {
      gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR); const sh = hex(th.shadow), hl = Math.hypot(sun[0], sun[1]), len = Math.min(3.2, hl / sun[2]);
      for (const k of ['WALL', 'ROOF']) { u = use(k); bCom(u, th.wall); gl.uniform4f(u.uShade, sh[0], sh[1], sh[2], .3 * rise); if (k === 'WALL') { gl.uniform1f(u.uEdge, 0); gl.uniform4f(u.uEdgeC, 0, 0, 0, 0); } for (const q of bset) { const g = q.t.gpu; if (!g.wall) continue; const un = bUni(u, q); gl.uniform4f(u.uShadow, 0, 0, 1, len * c.ppm / c.ws / un); gl.bindVertexArray(k === 'WALL' ? g.wall : g.roof); if (k === 'WALL') { gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, g.wn); count(g.wn * 2); } else { gl.drawElements(gl.TRIANGLES, g.rn, g.rt, 0); count(g.rn / 3); } } }
      gl.disable(gl.STENCIL_TEST);
    }
    const overlay = (o, ghost) => { u = use('LINE'); lineU(u); ovM(u); gl.uniform1f(u.uPx, ovPx); gl.uniform1f(u.uZf, zoom - 14); gl.uniform1f(u.uOff, o.off * this.lw[L.tr1 * 4]); gl.uniform1f(u.uAlpha, o.alpha * (ghost ? .32 : 1)); gl.uniform2f(u.uProg, o.progress, 0); const d = hex(this.theme === 'dark' ? '#4a5672' : '#a5abc2'); gl.uniform4fv(u.uDone, d); gl.bindVertexArray(o.v); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, o.n); count(o.n * 2); };
    for (const o of this.sorted || []) if (o.visible) overlay(o, false);
    if (bset.length) {
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LEQUAL); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1);
      u = use('WALL'); bCom(u, th.wall); gl.uniform1f(u.uAO, th.ao); gl.uniform1f(u.uWin, th.win); gl.uniform1f(u.uEdge, 0); gl.uniform4f(u.uEdgeC, 0, 0, 0, 0); if (rise > .01) for (const q of bset) { const g = q.t.gpu; if (!g.wall) continue; bUni(u, q); gl.bindVertexArray(g.wall); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, g.wn); count(g.wn * 2); }
      u = use('ROOF'); bCom(u, th.roof); for (const q of bset) { const g = q.t.gpu; if (!g.roof) continue; bUni(u, q); gl.bindVertexArray(g.roof); gl.drawElements(gl.TRIANGLES, g.rn, g.rt, 0); count(g.rn / 3); }
      gl.disable(gl.POLYGON_OFFSET_FILL); const ea = lin(zoom, 14, 15.5) * .8; if (ea > .01) { u = use('WALL'); bCom(u, th.wall); gl.uniform1f(u.uEdge, 1); const e = hex(th.edge); gl.uniform4f(u.uEdgeC, e[0], e[1], e[2], ea); for (const q of bset) { const g = q.t.gpu; if (!g.wall) continue; bUni(u, q); gl.bindVertexArray(g.wall); gl.drawArraysInstanced(gl.LINES, 0, 2, g.wn); count(0); } }
      const ta = lin(zoom, 15.2, 16.2); if (ta > 0) { u = use('TREE'); gl.uniform3fv(u.uA, hex(th.tree[0]).slice(0, 3)); gl.uniform3fv(u.uB, hex(th.tree[1]).slice(0, 3)); gl.uniform1f(u.uAlpha, ta); gl.uniform1f(u.uR, clamp(2.6 * c.ppm, 1.5, 60)); gl.uniform2f(u.uView, c.w, c.h); gl.uniform1f(u.uD, c.D); for (const q of bset) { const g = q.t.gpu; if (!g.tree) continue; bUni(u, q); gl.uniform1f(u.uRise, rise * ta); gl.bindVertexArray(g.tree); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, g.tn); count(g.tn * 2); } }
      gl.depthMask(false); gl.depthFunc(gl.GREATER); for (const o of this.sorted || []) if (o.visible && o.ghost && rise > 0) overlay(o, true); gl.depthFunc(gl.LEQUAL); gl.disable(gl.DEPTH_TEST);
    }
    if (this.opt.labels) this.drawLabels(now, dt, under, main);
    gl.bindVertexArray(null); if (main.length && !this.firstPaint) { this.firstPaint = now; this.emit('first'); } if (!this.pending && !this.inflight.size && !this.uploads.length && !this.need) this.emit('settled');
  }
  drawLabels(now, dt, under, main) {
    const gl = this.gl, c = this.cam, S = this.stats, lb = this.labels; c.still = !this.animators.size && c.pitch === 0 && c.bearing === 0; const sig = [c.x, c.y, c.zoom, c.bearing, c.pitch, main.length, this.theme, c.w, c.h].join(), due = !this.job && this.placeNow || !this.job && now - this.lastPlace > 180 && (sig !== this.sig || this.labDirty);
    const nTiles = main.reduce((s, q) => s + q.t.x * 31 + q.t.y * 17 + q.t.z, main.length); if (nTiles !== this.nT) { this.nT = nTiles; this.labDirty = true; }
    if (due) {
      this.placeNow = this.labDirty = false; this.lastPlace = now; this.sig = sig; const T = []; for (const q of main) { q.t.clip = null; T.push(q.t); }
      const have = new Set(main.map(q => q.t.k)); for (const q of under) if (!have.has(q.t.k)) { if (!q.kid && !main.some(m => m.t.z >= q.t.z && m.f >= 0 && inside(q.clip, m.t))) { T.push(Object.assign(Object.create(q.t), { clip: q.clip })); if (!q.t.prepared) lb.prepare(q.t); } }
      this.job = lb.job(c, T); this.jobT = 0;
    } else if (sig !== this.sig || this.labDirty || this.placeNow) this.need = true;
    if (this.job) { const j0 = performance.now(); let r; do r = this.job.next(); while (!r.done && performance.now() - j0 < this.opt.labelBudget); push(this.stats.labelSliceMs, performance.now() - j0); this.need = true; if (r.done) { this.job = null; push(S.labelMs, lb.placeMs, 600); this.emit('labels'); } }
    if (lb.frame(c, dt, this.theme, this.dpr)) this.need = true; const G = this.glyphs, P = this.sprites;
    if (G.reset) { G.reset = false; G.dirty = [0, G.H]; this.placeNow = this.need = true; }
    if (G.dirty) { const [a, b] = G.dirty; gl.bindTexture(gl.TEXTURE_2D, this.texG); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, a, G.W, Math.min(b, G.H) - a, gl.RED, gl.UNSIGNED_BYTE, G.data, a * G.W); G.dirty = null; }
    if (P.fresh.length && !P.dirty) { // only the new sprites, not the whole sheet
      const t = P.tmp ||= document.createElement('canvas'), g = P.tg ||= t.getContext('2d', { willReadFrequently: true }); gl.bindTexture(gl.TEXTURE_2D, this.texS); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      for (const s of P.fresh) { t.width = s.w; t.height = s.h; g.drawImage(P.c, s.x, s.y, s.w, s.h, 0, 0, s.w, s.h); gl.texSubImage2D(gl.TEXTURE_2D, 0, s.x, s.y, gl.RGBA, gl.UNSIGNED_BYTE, t); } gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); }
    P.fresh.length = 0;
    if (P.dirty) { gl.bindTexture(gl.TEXTURE_2D, this.texS); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, P.c); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); P.dirty = false; }
    const pr = this.prog.TEXT, u = pr.u; gl.useProgram(pr.p); gl.uniform2f(u.uView, this.canvas.width, this.canvas.height); gl.uniform1i(u.uS, 0); if (this.colT !== this.theme) { this.colT = this.theme; this.col = lb.colors(this.theme); } gl.uniform4fv(u.uT, this.col);
    const send = (d, arr, n) => { gl.bindVertexArray(d.v); gl.bindBuffer(gl.ARRAY_BUFFER, d.b); gl.bufferData(gl.ARRAY_BUFFER, arr.subarray(0, n * 15), gl.STREAM_DRAW); };
    if (lb.n) { send(this.dynT, lb.out, lb.n); gl.bindTexture(gl.TEXTURE_2D, this.texG); gl.uniform2f(u.uTex, G.W, G.H); gl.uniform1i(u.uMode, 0); gl.uniform1f(u.uHalo, 1.5 * this.dpr); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, lb.n); gl.uniform1f(u.uHalo, 0); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, lb.n); S.drawCalls += 2; S.triangles += lb.n * 4; }
    if (lb.ni) { send(this.dynI, lb.icons, lb.ni); gl.bindTexture(gl.TEXTURE_2D, this.texS); gl.uniform2f(u.uTex, P.W, P.H); gl.uniform1i(u.uMode, 1); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, lb.ni); S.drawCalls++; S.triangles += lb.ni * 2; }
  }
  get settled() { return !!this.has && !this.need && !this.pending && !this.inflight.size && !this.uploads.length && !this.animators.size && !this.job; }
}
const inside = (c, t) => { const s = 1 / 2 ** t.z, x = (t.x + .5) * s, y = (t.y + .5) * s; return x > c[0] && x < c[2] && y > c[1] && y < c[3]; };
function push(a, v, max = 1000) { a.push(v); if (a.length > max) a.splice(0, a.length - max); }
export { push };
