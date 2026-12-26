// The map engine: tile scheduler, WebGL2 renderer, overlays. No DOM beyond its canvas.
import { Camera, clamp, lon2x, lat2y } from './camera.js';
import { THEMES, palette, lineParams, hex, lin, L, F } from './style.js';
import { Glyphs, Sprites } from './glyphs.js';
import { Labels } from './labels.js';
import * as SH from './shaders.js';
import { getBase } from '../../../core/load.js';

// overlay lines are float32: they are stored relative to an origin that follows the area being drawn (units = z14 tile units)
export let OVX = lon2x(-87.65), OVY = lat2y(41.94); export const OVU = 1 / 2 ** 27;
export function setOrigin(lon, lat) { const x = lon2x(lon), y = lat2y(lat); if (Math.hypot(x - OVX, y - OVY) > .004) { OVX = x; OVY = y; } }
export const toOv = (lon, lat) => [(lon2x(lon) - OVX) / OVU, (lat2y(lat) - OVY) / OVU];
const MAXZ = 14, key = (id, z, x, y) => (id === 'base' ? '' : id + ':') + z + '/' + x + '/' + y;
const box = b => [lon2x(b[0]), lat2y(b[3]), lon2x(b[2]) || 1, lat2y(b[1])];
const ease = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);

export class AtlasMap {
  constructor(canvas, opt = {}) {
    this.canvas = canvas; this.opt = { labels: true, buildings: true, worker: true, aa: true, fade: 220, cacheBytes: 120e6, govern: true, labelBudget: 3, ...opt };
    this.cam = new Camera(); this.minZoom = 0; this.maxZoom = 20; this.base = null; this.regions = []; this.mv = [0, 0]; this.pre = new Map();
    this.theme = 'light'; this.tiles = new Map(); this.queue = []; this.inflight = new Map(); this.uploads = []; this.listeners = {}; this.overlays = new Map(); this.frameNo = 0; this.need = true; this.lastPlace = 0; this.nextId = 1;
    this.stats = { drawCalls: 0, triangles: 0, tilesLoaded: 0, tilesFailed: 0, tilesCancelled: 0, tilesPrefetched: 0, requested: [], frameCpuMs: [], labelMs: [], labelSliceMs: [], decodeMs: [], buildMs: [], uploadMs: [], bytes: 0, gpuBytes: 0, frames: 0 };
    this.sunAz = null; this.traffic = false; this.animators = new Set(); this.fps = [];
    this.level = 0; this.raf = 0; this.gaps = [];
    // on dense screens the shaders' own soft edges are enough, and multisampling there would cost four times 5 million pixels
    this.gl = canvas.getContext('webgl2', { antialias: this.opt.aa && (window.devicePixelRatio || 1) < 1.5, stencil: true, depth: true, alpha: false, powerPreference: 'default', preserveDrawingBuffer: !!this.opt.preserve });
    if (!this.gl) throw new Error('WebGL2 is not available');
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; this.emit('lost'); });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.stats.gpuBytes = 0; for (const t of [...this.tiles.values()]) if (t.data) t.gpu = null; else if (t.state === 'ready') this.tiles.delete(t.k); /* asked for again, usually from the browser's cache */ this.initGL(); this.need = true; this.emit('restored'); });
    this.resize(); this.initGL(); this.initWorkers();
    this.loop = this.loop.bind(this); document.addEventListener('visibilitychange', () => { this.fresh = true; }); this.need = true;
  }
  /** something changed: draw. At rest no frame is asked for at all. */
  get need() { return this._need; }
  set need(v) { this._need = v; if (v) this.wake(); }
  wake() { if (!this.raf && this.loop !== AtlasMap.prototype.loop) this.raf = requestAnimationFrame(this.loop); }
  on(e, f) { (this.listeners[e] ||= new Set()).add(f); return () => this.listeners[e].delete(f); }
  emit(e, d) { const l = this.listeners[e]; if (l) for (const f of l) f(d); }
  // ---------- workers and tiles
  initWorkers() { this.workers = []; this.most = this.opt.worker && typeof Worker === 'function' ? clamp((navigator.hardwareConcurrency || 4) - 2, 1, 2) : 0; if (this.most) this.hire(); this.mode = this.workers.length ? 'worker' : 'main'; }
  /** workers start when there is work and leave after a while without */
  hire() {
    try { const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); w.load = 0; w.postMessage({ base: getBase() }); w.onmessage = e => this.onTile(w, e.data); w.onerror = e => { e.preventDefault?.(); this.workerFail(w); }; this.workers.push(w); return w; } catch { this.most = 0; this.mode = this.workers.length ? 'worker' : 'main'; return null; }
  }
  worker() { const w = this.workers.length ? this.workers.reduce((a, b) => b.load < a.load ? b : a) : null; return (!w || w.load) && this.workers.length < this.most ? this.hire() || w : w; }
  rest() { clearTimeout(this.restT); this.restT = setTimeout(() => { if (this.inflight.size || this.queue.length) return this.rest(); for (const w of this.workers) w.terminate(); this.workers = []; }, this.opt.rest ?? 20000); }
  workerFail(w) { this.workers = this.workers.filter(x => x !== w); w.terminate(); for (const [id, r] of this.inflight) if (r.w === w) { this.inflight.delete(id); r.t.state = 'idle'; } if (!this.workers.length) { this.most = 0; this.mode = 'main'; } this.need = true; }
  // ---------- sources: one base that covers the planet, plus regions with their own tiles that win where they exist
  /** base: provider from core/source.js; regions: [{id, bbox, from, open()}], opened the first time the view needs them */
  setSources(base, regions = []) {
    for (const t of [...this.tiles.values()]) this.free(t); this.queue = []; base.id = 'base'; this.base = base;
    this.regions = regions.map(r => ({ from: 10, ...r, wb: box(r.bbox), src: r.src || null, state: r.src ? 'ready' : 'idle' })); this.need = true;
  }
  open(r) {
    if (r.state !== 'idle' || r.retryAt > performance.now()) return r.job; r.state = 'loading';
    return r.job = r.open().then(p => { r.src = p; r.state = 'ready'; this.need = true; this.emit('region', r); }, e => { r.tries = (r.tries || 0) + 1; r.state = 'idle'; r.retryAt = performance.now() + 1500 * 2 ** Math.min(5, r.tries); r.error = e; this.emit('regionerror', r); setTimeout(() => this.need = true, 1600 * 2 ** Math.min(5, r.tries)); });
  }
  get has() { return this.base; }
  tile(id, src, z, x, y) { const k = key(id, z, x, y); let t = this.tiles.get(k); if (!t && src.has(z, x, y)) this.tiles.set(k, t = { k, id, src, z, x, y, state: 'idle', used: 0, shown: 0, tries: 0 }); return t; }
  /** what the worker needs to load a tile */
  spec(t) {
    if (t.src.kind === 'live') { let hole = null; if (t.z >= 13) { const s = 1 / 2 ** t.z; for (const r of this.regions) if (r.state === 'ready' && t.x * s < r.wb[2] && t.x * s + s > r.wb[0] && t.y * s < r.wb[3] && t.y * s + s > r.wb[1]) { hole = r.wb; t.holed = r.id; } } return { kind: 'live', tpl: t.src.tpl, hole }; }
    return { kind: 'pack', base: t.src.base, omt: t.src.omt, sea: !!t.src.sea?.has(`${t.z}/${t.x}/${t.y}`) };
  }
  get cap() { return this.base?.kind === 'live' ? 6 : this.most ? this.most * 3 : 1; }
  send(t) {
    t.state = 'loading'; t.queued = false; const id = this.nextId++, src = this.spec(t); if (this.opt.log) this.stats.requested.push(t.k + (t.pre ? '*' : ''));
    const w = this.most ? this.worker() : null; if (w) { w.load++; this.inflight.set(id, { t, w }); w.postMessage({ id, z: t.z, x: t.x, y: t.y, src }); }
    else { const ctl = new AbortController(); this.inflight.set(id, { t, ctl }); import('./tilework.js').then(m => m.loadTile(t.z, t.x, t.y, src, ctl.signal)).then(tile => this.onTile(null, { id, tile }), e => this.onTile(null, ctl.signal.aborted ? { id, cancelled: true } : { id, error: String(e.message || e), status: e.status })); }
  }
  pump() { this.queue.sort((a, b) => a.pr - b.pr); while (this.queue.length && this.inflight.size < this.cap) this.send(this.queue.shift()); }
  onTile(w, m) {
    const r = this.inflight.get(m.id); if (!r) return; this.inflight.delete(m.id); if (w) w.load--; const t = r.t;
    if (m.cancelled) { t.state = 'idle'; this.stats.tilesCancelled++; }
    else if (m.error) { // back off: 0.8, 1.6, 3.2 s ... at most 30 s, with jitter so that many tiles do not return at once
      t.tries++; this.stats.tilesFailed++; t.state = 'idle'; t.failed = t.tries >= 3; const wait = Math.min(30000, 800 * 2 ** (t.tries - 1)) * (.8 + Math.random() * .4); t.retryAt = performance.now() + wait; setTimeout(() => this.need = true, wait + 20);
      if (!t.pre) this.emit('tileerror', { t, error: m.error, status: m.status }); }
    else { t.state = 'ready'; t.failed = false; t.tries = 0; t.data = m.tile; const d = m.tile, s = this.stats; s.tilesLoaded++; s.bytes += d.bytes; push(s.decodeMs, d.decodeMs); push(s.buildMs, d.buildMs); this.uploads.push(t); this.emit('tile', t); }
    this.need = true; this.pump(); if (!this.inflight.size) this.rest();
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
    t.base = d.base; g.water = d.water; if (!t.lab) { t.lab = d.lab; t.E = d.E; t.og = d.og; t.nums = d.nums; } if (!t.keep) t.data = null; /* the card has it now: no second copy in memory */ this.stats.gpuBytes += g.bytes; push(this.stats.uploadMs, performance.now() - t0);
  }
  /** forget back-off times, e.g. when the connection returns */
  retry() { for (const t of this.tiles.values()) if (t.state === 'idle') { t.retryAt = 0; t.tries = 0; } for (const r of this.regions) r.retryAt = 0; this.need = true; }
  free(t) { const gl = this.gl, g = t.gpu; if (g) { for (const b of g.bufs) gl.deleteBuffer(b); for (const v of g.vaos) gl.deleteVertexArray(v); this.stats.gpuBytes -= g.bytes; } this.tiles.delete(t.k); }
  /** quadtree walk over one source: coarser tiles far away when pitched. Covers every copy of the world in view. */
  ideal(src, clip) {
    const c = this.cam, out = [], quad = c.footprint(8), lo = Math.max(src.minz, 0), zf = clamp(Math.floor(c.zoom + 1e-6), lo, src.maxz), E = quad.map((p, i) => { const q = quad[(i + 1) % 4]; return [p[1] - q[1], q[0] - p[0]]; });
    let a = Infinity, b = -Infinity, d = Infinity, e = -Infinity; for (const p of quad) { a = Math.min(a, p[0]); b = Math.max(b, p[0]); d = Math.min(d, p[1]); e = Math.max(e, p[1]); }
    const over = (x0, y0, x1, y1) => {
      if (x1 < a || x0 > b || y1 < d || y0 > e) return false;
      for (const n of E) { let m0 = Infinity, m1 = -Infinity, k0 = Infinity, k1 = -Infinity; for (const p of quad) { const v = p[0] * n[0] + p[1] * n[1]; m0 = Math.min(m0, v); m1 = Math.max(m1, v); } for (const p of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) { const v = p[0] * n[0] + p[1] * n[1]; k0 = Math.min(k0, v); k1 = Math.max(k1, v); } if (k1 < m0 || k0 > m1) return false; }
      return true;
    };
    const cx = c.unproject(c.ox, c.oy);
    const walk = (z, x, y, k) => {
      const s = 1 / 2 ** z, X = x * s + k; if (clip && (x * s >= clip[2] || x * s + s <= clip[0] || y * s >= clip[3] || y * s + s <= clip[1])) return; if (z >= lo && !src.has(z, x, y)) return; if (!over(X, y * s, X + s, y * s + s)) return;
      if (z >= lo) {
        const nx = clamp(c.x, X, X + s), ny = clamp(c.y, y * s, y * s + s), dx = (nx - c.x) * c.ws, dy = (ny - c.y) * c.ws, dist = Math.max(c.D * .5, c.D - (-c.sb * dx + c.cb * dy) * c.sp);
        const want = c.pitch < 20 ? zf : Math.min(zf, Math.floor(c.zoom - Math.log2(Math.max(1, dist / c.D / 1.7)) + 1e-6));
        if (z >= Math.max(lo, want)) { out.push({ z, x, y, k, pr: Math.hypot(nx - cx[0], ny - cx[1]) * c.ws }); return; }
        let any = false; for (let i = 0; i < 4; i++) any ||= src.has(z + 1, 2 * x + (i & 1), 2 * y + (i >> 1)); if (!any) { out.push({ z, x, y, k, pr: 0 }); return; }
      }
      for (let i = 0; i < 4; i++) walk(z + 1, 2 * x + (i & 1), 2 * y + (i >> 1), k);
    };
    for (let k = Math.max(-3, Math.floor(a)); k <= Math.min(3, Math.floor(b)); k++) walk(0, 0, 0, k);
    return out;
  }
  schedule(now) {
    const c = this.cam, want = new Set(), out = { base: { under: [], main: [] }, reg: [] }; this.pending = 0; this.holes = [];
    const ask = (id, src, z, x, y, pr, pre) => { const t = this.tile(id, src, z, x, y); if (!t) return null; t.used = this.frameNo; want.add(t.k); if (!pre) t.pre = false; if (t.state === 'idle' && !(t.retryAt > now)) { t.pr = pr; if (!t.queued) { t.queued = true; t.pre = !!pre; this.queue.push(t); } } return t; };
    const top = src => clamp(Math.floor(c.zoom + 1e-6), src.minz, src.maxz), rushing = src => this.opt.skip !== false && (this.goal != null ? top(src) !== clamp(Math.floor(this.goal + 1e-6), src.minz, src.maxz) : this.zv > 1.2);
    const collect = (id, src, list, set, clipTo, passive) => {
      let whole = true; const rush = rushing(src);
      for (const q of list) {
        // zooming fast: the levels we only pass through are not asked for, just a coarse parent where nothing can stand in
        const have = this.tiles.get(key(id, q.z, q.x, q.y)), skip = !passive && rush && q.z > src.minz && (!have || have.state === 'idle'); if (skip) this.need = true;
        const t = passive || skip ? have : ask(id, src, q.z, q.x, q.y, q.pr), ready = t && t.gpu; if (!ready) { whole = false; if (!passive && !(t?.failed)) this.pending++; }
        const n = 1 / 2 ** q.z, own = [q.x * n, q.y * n, (q.x + 1) * n, (q.y + 1) * n], cut = r => clipTo ? [Math.max(r[0], clipTo[0]), Math.max(r[1], clipTo[1]), Math.min(r[2], clipTo[2]), Math.min(r[3], clipTo[3])] : r, inner = !clipTo || own[0] >= clipTo[0] && own[1] >= clipTo[1] && own[2] <= clipTo[2] && own[3] <= clipTo[3];
        let f = 0; if (ready) { t.used = this.frameNo; if (t.last !== this.frameNo && t.last !== this.frameNo - 1) t.t0 = now; t.last = this.frameNo; t.shown ||= now; f = this.opt.fade ? ease((now - t.t0) / this.opt.fade) : 1; if (f < 1) this.need = true; set.main.push({ t, f, k: q.k, clip: inner ? null : cut(own) }); }
        if (f < 1) {
          whole = false; const clip = cut(own); let found = false;
          for (let z = q.z - 1; z >= src.minz; z--) { const p = this.tiles.get(key(id, z, q.x >> (q.z - z), q.y >> (q.z - z))); if (p?.gpu) { p.used = this.frameNo; set.under.push({ t: p, f: 1, clip, k: q.k }); found = true; break; } }
          const kids = (z, x, y, d) => { for (let i = 0; i < 4; i++) { const a = 2 * x + (i & 1), b = 2 * y + (i >> 1), p = this.tiles.get(key(id, z + 1, a, b)); if (p?.gpu) { p.used = this.frameNo; const m = 1 / 2 ** (z + 1); set.under.push({ t: p, f: 1, kid: true, k: q.k, clip: clipTo ? cut([a * m, b * m, a * m + m, b * m + m]) : null }); } else if (d > 1 && z + 2 <= src.maxz) kids(z + 1, a, b, d - 1); } }; if (q.z < src.maxz) kids(q.z, q.x, q.y, 2);
          if (!found && !ready && !passive && q.z > src.minz) { const u = Math.min(q.z - src.minz, src.kind === 'live' ? 3 : 2); ask(id, src, q.z - u, q.x >> u, q.y >> u, q.pr * .3 - 100); } // nothing to stand in: a coarse parent first
        }
      }
      return whole;
    };
    // regions with their own tiles
    let covered = 0; const fp = c.footprint(0), X = fp.map(p => p[0]), Y = fp.map(p => p[1]);
    for (const r of this.regions) {
      const off = Math.round(c.x - (r.wb[0] + r.wb[2]) / 2), x0 = Math.min(...X) - off, x1 = Math.max(...X) - off, y0 = Math.min(...Y), y1 = Math.max(...Y); r.on = false;
      if (c.zoom < r.from || x1 < r.wb[0] || x0 > r.wb[2] || y1 < r.wb[1] || y0 > r.wb[3]) continue; if (r.state !== 'ready') { this.open(r); continue; }
      r.on = true; const set = { under: [], main: [], r }, list = this.ideal(r.src, r.wb), whole = collect(r.id, r.src, list, set, r.wb); out.reg.push(set); if (whole) this.holes.push(r.wb);
      if (list.length && x0 >= r.wb[0] && x1 <= r.wb[2] && y0 >= r.wb[1] && y1 <= r.wb[3] && !list.some(q => this.tiles.get(key(r.id, q.z, q.x, q.y))?.failed)) covered = whole ? 2 : 1;
    }
    // the base: not even asked for while one region fills the view
    if (covered !== 2) collect('base', this.base, this.ideal(this.base), out.base, null, covered === 1);
    // when the view is complete, look ahead: one ring on the side we are moving to, and the zoom level above
    if (!this.pending && !this.queue.length && this.opt.prefetch !== false && !navigator.connection?.saveData) this.lookahead(out, ask);
    // cancel: queued tiles nobody wants any more, and loading ones that left the view
    this.queue = this.queue.filter(t => { if ((want.has(t.k) || t.keep) && t.state === 'idle') return true; t.queued = false; if (t.state === 'idle') this.stats.tilesCancelled++; return false; });
    for (const [id, r] of this.inflight) if (!want.has(r.t.k) && !r.cancel && !r.t.keep) { r.cancel = true; r.w ? r.w.postMessage({ cancel: id }) : r.ctl?.abort(); }
    this.pump(); for (const r of this.inflight.values()) r.t.queued = false;
    if (this.stats.gpuBytes > this.opt.cacheBytes) { const old = [...this.tiles.values()].filter(t => t.gpu && !t.keep && t.used < this.frameNo && t.z > 2).sort((a, b) => a.used - b.used); for (const t of old) { if (this.stats.gpuBytes < this.opt.cacheBytes * .85) break; this.free(t); } }
    return out;
  }
  lookahead(out, ask) {
    const set = out.base.main.length ? { main: out.base.main, src: this.base, id: 'base' } : out.reg[0] && { main: out.reg[0].main, src: out.reg[0].r.src, id: out.reg[0].r.id }; if (!set?.main.length) return;
    const z = Math.max(...set.main.map(q => q.t.z)), M = set.main.filter(q => q.t.z === z), n = 2 ** z, xs = M.map(q => q.t.x + q.k * n), ys = M.map(q => q.t.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), src = set.src, get = (z, x, y) => { const n = 2 ** z; if (y >= 0 && y < n) ask(set.id, src, z, ((x % n) + n) % n, y, 1e5, true); };
    if (z - 1 >= src.minz) for (let x = x0 >> 1; x <= x1 >> 1; x++) for (let y = y0 >> 1; y <= y1 >> 1; y++) get(z - 1, x, y);
    if (z - 4 >= src.minz) get(z - 4, (x0 + x1) >> 5, (y0 + y1) >> 5);
    const [mx, my] = this.mv; if (x1 - x0 < 9 && y1 - y0 < 9 && z > 2) { if (mx > .3) for (let y = y0; y <= y1; y++) get(z, x1 + 1, y); if (mx < -.3) for (let y = y0; y <= y1; y++) get(z, x0 - 1, y); if (my > .3) for (let x = x0; x <= x1; x++) get(z, x, y1 + 1); if (my < -.3) for (let x = x0; x <= x1; x++) get(z, x, y0 - 1); }
  }
  /** Save area offline: keep the tiles of the current view, every level above and as many below as fit, in memory. The public planet
   *  allows downloads a person starts, at most 3,000 tiles, 50 MB and 4 at a time; ours stops far earlier. */
  async preload(onp, max = 400) {
    const list = [], c = this.cam, reg = this.regions.find(r => r.on && r.src), src = reg?.src || this.base, id = reg ? reg.id : 'base';
    if (reg) for (const k of src.list) list.push(k.split('/').map(Number)); const below = []; // and the overview that shows around and under a region's edge
    if (reg) { for (let z = this.base.minz; z <= Math.min(this.base.maxz, 9); z++) { const n = 2 ** z; for (let x = Math.floor(reg.wb[0] * n) - 1; x <= Math.floor(reg.wb[2] * n) + 1; x++) for (let y = Math.max(0, Math.floor(reg.wb[1] * n) - 1); y <= Math.min(n - 1, Math.floor(reg.wb[3] * n) + 1); y++) below.push(this.tile('base', this.base, z, ((x % n) + n) % n, y)); } }
    else { const f = c.footprint(0), bx = [Math.min(...f.map(p => p[0])), Math.min(...f.map(p => p[1])), Math.max(...f.map(p => p[0])), Math.max(...f.map(p => p[1]))]; const at = z => { const n = 2 ** z, o = []; for (let x = Math.floor(bx[0] * n); x <= Math.floor(bx[2] * n); x++) for (let y = Math.max(0, Math.floor(bx[1] * n)); y <= Math.min(n - 1, Math.floor(bx[3] * n)); y++) o.push([z, ((x % n) + n) % n, y]); return o; };
      for (let z = src.minz; z <= src.maxz; z++) { const l = at(z); if (list.length + l.length > max) break; list.push(...l); this.savedZ = z; } }
    const T = [...new Set([...below, ...list.map(([z, x, y]) => this.tile(id, src, z, x, y))].filter(Boolean))]; for (const t of T) t.keep = true; this.opt.cacheBytes = Math.max(this.opt.cacheBytes, 600e6); let done = 0;
    while (done < T.length) { for (const t of T) if (t.state === 'idle' && !t.queued && !(t.retryAt > performance.now()) && !t.failed && this.inflight.size < 4) this.send(t); await new Promise(r => setTimeout(r, 40)); done = T.filter(t => t.state === 'ready' || t.failed).length; onp?.(done, T.length); this.need = true; }
    return T.filter(t => t.failed).length;
  }
  // ---------- GL
  initGL() {
    const gl = this.gl; this.prog = {};
    for (const k of ['FILL', 'LINE', 'WALL', 'ROOF', 'TREE', 'TEXT']) { const p = gl.createProgram(); SH[k].forEach((s, i) => { const o = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(k + (i ? ' fs ' : ' vs ') + gl.getShaderInfoLog(o)); gl.attachShader(p, o); }); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(k + gl.getProgramInfoLog(p)); const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[a] = gl.getUniformLocation(p, a); } this.prog[k] = { p, u }; }
    const tex = (f) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); f(); return t; };
    this.glyphs ||= new Glyphs(); this.sprites ||= new Sprites(this.dpr); this.labels ||= new Labels(this.glyphs, this.sprites);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); this.texG = tex(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, this.glyphs.W, this.glyphs.H, 0, gl.RED, gl.UNSIGNED_BYTE, this.glyphs.data)); this.texS = tex(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.sprites.W, this.sprites.H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)); this.sprites.dirty = true;
    const dyn = () => { const v = gl.createVertexArray(), b = gl.createBuffer(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); [[4, 0], [4, 16], [4, 32], [3, 48]].forEach(([n, o], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 60, o); gl.vertexAttribDivisor(i, 1); }); gl.bindVertexArray(null); return { v, b }; }; this.dynT = dyn(); this.dynI = dyn();
    // one unit square, reused as the ground of every tile and for the space beyond the poles
    { const v = this.quad = gl.createVertexArray(), b = gl.createBuffer(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0); gl.bindVertexArray(null); }
    const old = this.overlays; this.overlays = new Map(); for (const [id, o] of old) this.setLine(id, o.data, o); this.sorted ||= [];
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); for (const t of this.tiles.values()) if (t.data && !t.gpu) this.uploads.push(t); this.lw = new Float32Array(256);
  }
  /** overlay lines. data: 8 floats per segment (x0,y0,x1,y1 in overlay units, style, width dm, distance, flags) */
  setLine(id, data, opt = {}) {
    const gl = this.gl; let o = this.overlays.get(id); if (o) { gl.deleteBuffer(o.b); gl.deleteVertexArray(o.v); } const sort = () => { this.sorted = [...this.overlays.values()].sort((a, b) => a.order - b.order); this.need = true; }; if (!data || !data.length) { this.overlays.delete(id); sort(); return; }
    o = { ox: OVX, oy: OVY, order: 1, off: 0, alpha: 1, progress: 0, ghost: false, visible: true, ...opt, data, n: data.length / 8, v: gl.createVertexArray(), b: gl.createBuffer() }; gl.bindVertexArray(o.v); gl.bindBuffer(gl.ARRAY_BUFFER, o.b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); gl.vertexAttribDivisor(i, 1); } gl.bindVertexArray(null); this.overlays.set(id, o); sort(); return o;
  }
  setTheme(t) { this.theme = t; this.need = true; this.placeNow = true; this.emit('theme', t); }
  resize() {
    const c = this.canvas, w = c.clientWidth || 800, h = c.clientHeight || 600, dpr = Math.min(this.opt.maxDpr || 2, [2, 1.5, 1, .75][this.level], window.devicePixelRatio || 1); if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); } this.dpr = dpr; this.cam.w = w; this.cam.h = h;
    if (this.sprites && this.sprites.dpr !== Math.max(1, dpr)) { this.sprites = new Sprites(dpr); this.labels.s = this.sprites; this.sprites.dirty = true; }
    this.minZoom = Math.max(0, Math.log2(h / 512) + .001); this.clampCam(); this.cam.update(); this.need = this.placeNow = true;
  }
  clampCam() { const c = this.cam; c.zoom = clamp(c.zoom, this.minZoom, this.maxZoom); c.pitch = clamp(c.pitch, 0, 70); c.x -= Math.floor(c.x); const hh = Math.min(.5, c.h / 2 / 512 / 2 ** c.zoom); c.y = clamp(c.y, hh, 1 - hh); c.bearing = ((c.bearing % 360) + 540) % 360 - 180; }
  loop(now) {
    this.raf = 0; if (this.lost) return; const raw = this.prevT ? now - this.prevT : 0; if (raw > 0 && raw < 11.5) return this.wake(); // 120 Hz screens: every second one is enough
    const dt = Math.min(100, raw); this.prevT = now; const busyBefore = this.animators.size; for (const f of [...this.animators]) if (f(now, dt) === false) this.animators.delete(f);
    if (this._need || busyBefore || this.uploads.length) { if (raw) this.govern(raw, now); this._need = false; const t0 = performance.now(); this.render(now, dt); const ms = performance.now() - t0; push(this.stats.frameCpuMs, ms, 2000); this.stats.frames++; if (raw) push(this.fps, dt, 60); this.emit('frame', ms); }
    if (this._need || this.animators.size || this.uploads.length) this.wake(); else { this.prevT = 0; this.gaps.length = 0; } // nothing moves: stop until something does
  }
  /** A machine that cannot keep up gets a cheaper picture: fewer pixels first, then no shadows, outlines and trees, at last flat buildings.
   *  One frame of more than a second counts as a freeze and goes down two steps at once. raw: ms since the frame before, both drawn while moving. */
  govern(raw, now) {
    if (!this.opt.govern || !this.firstPaint) return; if (this.fresh || document.hidden) { this.fresh = false; this.gaps.length = 0; return; }
    if (raw > 1000) return this.setLevel(this.level + 2, now); if (now < (this.calm || 0)) return; const g = this.gaps; g.push(raw); if (raw > 250 && g.filter(v => v > 250).length >= 3) return this.setLevel(this.level + 1, now); if (g.length < 30) return;
    const mid = [...g].sort((a, b) => a - b)[15]; g.length = 0; if (mid > 34) { this.good = 0; this.setLevel(this.level + 1, now); } else if (mid < 18 && this.level && !this.tried && ++this.good >= 8 && now - this.dropAt > 60000) { this.tried = true; this.good = 0; this.setLevel(this.level - 1, now); }
  }
  setLevel(l, now = performance.now()) { l = clamp(l, 0, 3); this.gaps.length = 0; this.calm = now + 1200; if (l === this.level) return; if (l > this.level) this.dropAt = now; this.level = l; this.resize(); this.emit('level', l); }
  animate(f) { this.animators.add(f); this.need = true; return () => this.animators.delete(f); }
  /** smoothed direction of travel in screen px per frame, for the look-ahead */
  track(now) { const c = this.cam, p = this.lastC; const dz = Math.abs(c.zoom - (this.lastZ ?? c.zoom)), dt = Math.max(1, now - (this.lastZt ?? now)); this.lastZ = c.zoom; this.lastZt = now; this.zv = dt > 1500 ? 0 : Math.max(dz / dt * 1000, (this.zv || 0) * .5 ** (dt / 60)); if (p) { let dx = c.x - p[0]; dx -= Math.round(dx); const vx = dx * c.ws, vy = (c.y - p[1]) * c.ws; if (Math.hypot(vx, vy) > .05) { this.mv = [this.mv[0] * .8 + vx * .2, this.mv[1] * .8 + vy * .2]; this.mvT = now; } else if (now - (this.mvT || 0) > 4000) this.mv = [0, 0]; } this.lastC = [c.x, c.y]; }
  sun(t) { if (this.sunAz === null) return t.sun; const h = this.sunAz, a = (h - 12) / 6.4 * Math.PI / 2, el = Math.max(.16, Math.cos(a)); return [Math.sin(a) * -1, .45, el * 1.1].map((v, i) => i === 1 ? .45 : v); }
  render(now, dt) {
    const gl = this.gl, c = this.cam, S = this.stats, th = THEMES[this.theme], pal = palette(this.theme, c.zoom), dpr = this.dpr; this.frameNo++; this.clampCam(); c.update(); this.track(now); S.drawCalls = 0; S.triangles = 0;
    let up = 0; const u0 = performance.now(); while (this.uploads.length && (up++ < 1 || performance.now() - u0 < 3)) { const t = this.uploads.shift(); if (this.tiles.get(t.k) === t && !t.gpu) this.upload(t); } if (this.uploads.length) this.need = true;
    const sets = this.base ? this.schedule(now) : { base: { under: [], main: [] }, reg: [] }, all = [sets.base, ...sets.reg], under = all.flatMap(s => s.under), main = all.flatMap(s => s.main); this.visible = main; const sky = hex(th.sky), fk = c.pitch > 35 ? lin(c.pitch, 35, 55) : 0, fogD = c.D * 1.9, zoom = c.zoom;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height); const bg = c.pitch > 50 ? sky : hex(th.fill.paper); gl.clearColor(bg[0], bg[1], bg[2], 1); gl.stencilMask(255); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT); gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST); gl.depthMask(false);
    const M = this._m ||= new Float32Array(16), ALL = [-1e9, -1e9, 1e9, 1e9]; let cur;
    const use = k => { cur = this.prog[k]; gl.useProgram(cur.p); const u = cur.u; if (u.uFog) { gl.uniform4f(u.uFog, sky[0], sky[1], sky[2], fogD); gl.uniform1f(u.uFogK, fk); } if (u.uFade) gl.uniform1f(u.uFade, 1); if (u.uClip) gl.uniform4fv(u.uClip, ALL); return u; };
    const count = tri => { S.drawCalls++; S.triangles += tri; };
    const setTile = (u, q) => { const t = q.t, un = 1 / 2 ** t.z / t.E; gl.uniformMatrix4fv(u.uM, false, c.matrix(t.x / 2 ** t.z + q.k, t.y / 2 ** t.z, un, M)); const e = (c.pitch ? 1 + c.pitch * .06 : .3) / (un * c.ws); let cl = [t.x ? -e : 0, -e, t.x + 1 < 2 ** t.z ? t.E + e : t.E, t.E + e]; /* nothing to overlap with at the date line */ if (q.clip) { const f = 2 ** t.z * t.E, ox = t.x * t.E, oy = t.y * t.E; cl = [q.clip[0] * f - ox - e, q.clip[1] * f - oy - e, q.clip[2] * f - ox + e, q.clip[3] * f - oy + e]; } gl.uniform4fv(u.uClip, cl); gl.uniform1f(u.uFade, q.f); return un * c.ws; };
    lineParams(zoom, this.lw); const ovPx = 1 / (OVU * c.ws); const ovM = (u, o) => gl.uniformMatrix4fv(u.uM, false, c.matrix(o.ox + Math.round(c.x - o.ox), o.oy, OVU, M));
    const lineU = u => { gl.uniform4fv(u.uC, pal.line); gl.uniform4fv(u.uW, this.lw); gl.uniform1f(u.uDm, .1 * c.ppm); gl.uniform1f(u.uOff, 0); gl.uniform1f(u.uAlpha, 1); gl.uniform2f(u.uProg, 0, 0); gl.uniform1f(u.uDpr, dpr); };
    let u = use('FILL'); gl.uniform4fv(u.uC, pal.fill); const ground = (st, x, y, s, cl) => { gl.vertexAttrib1f(1, st); gl.uniformMatrix4fv(u.uM, false, c.matrix(x, y, s, M)); gl.uniform4fv(u.uClip, cl); gl.bindVertexArray(this.quad); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); count(2); };
    if (c.zoom < 8) { ground(F.water, c.x - 2, -4, 4, ALL); ground(F.ice, c.x - 2, 1, 4, ALL); } // north of the last tile row: sea; south: Antarctic ice
    const eT = c.pitch ? .6 + c.pitch * .03 : .2;
    for (const set of all.flatMap(s => [s.under, s.main])) {
      if (!set.length) continue; let first = true; const lines = (vk, nk, only) => { for (const q of set) { const g = q.t.gpu; if (!g[vk] || only && !only(g)) continue; if (first) { u = use('LINE'); lineU(u); first = false; } const s = setTile(u, q); gl.uniform1f(u.uPx, 1 / s); gl.uniform1f(u.uZf, zoom - q.t.z + (q.t.z === 14 && q.t.E === 4096 || q.t.z < 9 ? 1 : 0)); gl.bindVertexArray(g[vk]); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, g[nk]); count(g[nk] * 2); } first = true; };
      u = use('FILL'); gl.uniform4fv(u.uC, pal.fill); for (const q of set) { const s = 1 / 2 ** q.t.z, e = eT / (s * c.ws), cl = q.clip ? [q.clip[0] / s - q.t.x - e, q.clip[1] / s - q.t.y - e, q.clip[2] / s - q.t.x + e, q.clip[3] / s - q.t.y + e] : [q.t.x ? -e : 0, -e, q.t.x + 1 < 1 / s ? 1 + e : 1, 1 + e]; gl.uniform1f(u.uFade, q.f); ground(q.t.base, q.t.x * s + q.k, q.t.y * s, s, cl); }
      const dry = g => !g.water, wet = g => !!g.water; lines('coast', 'cn', dry);
      u = use('FILL'); gl.uniform4fv(u.uC, pal.fill); for (const q of set) { const g = q.t.gpu; if (!g.fill) continue; setTile(u, q); gl.bindVertexArray(g.fill); gl.drawElements(gl.TRIANGLES, g.fn, g.ft, 0); count(g.fn / 3); }
      if (set.some(q => q.t.gpu.water)) { // shore glow of streamed tiles: only where that water is
        gl.enable(gl.STENCIL_TEST); gl.clear(gl.STENCIL_BUFFER_BIT); gl.stencilFunc(gl.ALWAYS, 1, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE); gl.colorMask(false, false, false, false);
        for (const q of set) { const g = q.t.gpu; if (!g.water) continue; setTile(u, q); gl.bindVertexArray(g.fill); gl.drawElements(gl.TRIANGLES, g.water[1], g.ft, g.water[0] * (g.ft === gl.UNSIGNED_SHORT ? 2 : 4)); count(g.water[1] / 3); }
        gl.colorMask(true, true, true, true); gl.stencilFunc(gl.EQUAL, 1, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP); lines('coast', 'cn', wet); gl.disable(gl.STENCIL_TEST); gl.clear(gl.STENCIL_BUFFER_BIT);
      }
      lines('line', 'ln');
    }
    // ---- buildings
    const rise = this.level > 2 ? 0 : ease(lin(zoom, 14, 15.2)), rich = this.level < 2, doB = this.opt.buildings && zoom > 13; const bset = doB ? main : [], sun = this.sun(th);
    const bUni = (u, q) => { const t = q.t, un = 1 / 2 ** t.z / t.E, X = t.x / 2 ** t.z + q.k; t.b0 ??= now; const r = ease((now - t.b0) / 600); if (r < 1) this.need = true; gl.uniformMatrix4fv(u.uM, false, c.matrix(X, t.y / 2 ** t.z, un, M)); gl.uniform1f(u.uRise, rise * r); if (u.uM2) gl.uniform1f(u.uM2, un * c.ws / c.ppm); gl.uniform1f(u.uFade, q.f); return un; };
    const bCom = (u, col) => { gl.uniform3fv(u.uSun, sun); gl.uniform1f(u.uCap, c.D * c.cp / c.ppm * .32); gl.uniform1f(u.uAmb, th.ambient); gl.uniform3fv(u.uWarm, hex(th.warm || '#ffffff').slice(0, 3)); gl.uniform3fv(u.uCool, hex(th.cool || '#5a5570').slice(0, 3)); gl.uniform3fv(u.uCol, hex(col).slice(0, 3)); gl.uniform4f(u.uShadow, 0, 0, 0, 0); gl.uniform4f(u.uShade, 0, 0, 0, 0); };
    if (bset.length && th.shadow && rise > .01 && (this.level < 1 || rich && dpr > 1)) {
      gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR); const sh = hex(th.shadow), hl = Math.hypot(sun[0], sun[1]), len = Math.min(3.2, hl / sun[2]);
      for (const k of ['WALL', 'ROOF']) { u = use(k); bCom(u, th.wall); gl.uniform4f(u.uShade, sh[0], sh[1], sh[2], .3 * rise); if (k === 'WALL') { gl.uniform1f(u.uEdge, 0); gl.uniform4f(u.uEdgeC, 0, 0, 0, 0); } for (const q of bset) { const g = q.t.gpu; if (!g.wall) continue; const un = bUni(u, q); gl.uniform4f(u.uShadow, 0, 0, 1, len * c.ppm / c.ws / un); gl.bindVertexArray(k === 'WALL' ? g.wall : g.roof); if (k === 'WALL') { gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, g.wn); count(g.wn * 2); } else { gl.drawElements(gl.TRIANGLES, g.rn, g.rt, 0); count(g.rn / 3); } } }
      gl.disable(gl.STENCIL_TEST);
    }
    const overlay = (o, ghost) => { u = use('LINE'); lineU(u); ovM(u, o); gl.uniform1f(u.uPx, ovPx); gl.uniform1f(u.uZf, zoom - 14); gl.uniform1f(u.uOff, o.off * this.lw[L.tr1 * 4]); gl.uniform1f(u.uAlpha, o.alpha * (ghost ? .32 : 1)); gl.uniform2f(u.uProg, o.progress, 0); const d = hex(this.theme === 'dark' ? '#4a5672' : '#a5abc2'); gl.uniform4fv(u.uDone, d); gl.bindVertexArray(o.v); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, o.n); count(o.n * 2); };
    for (const o of this.sorted || []) if (o.visible) overlay(o, false);
    if (bset.length) {
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LEQUAL); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1);
      u = use('WALL'); bCom(u, th.wall); gl.uniform1f(u.uAO, th.ao); gl.uniform1f(u.uWin, th.win); gl.uniform1f(u.uEdge, 0); gl.uniform4f(u.uEdgeC, 0, 0, 0, 0); if (rise > .01) for (const q of bset) { const g = q.t.gpu; if (!g.wall) continue; bUni(u, q); gl.bindVertexArray(g.wall); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, g.wn); count(g.wn * 2); }
      u = use('ROOF'); bCom(u, th.roof); for (const q of bset) { const g = q.t.gpu; if (!g.roof) continue; bUni(u, q); gl.bindVertexArray(g.roof); gl.drawElements(gl.TRIANGLES, g.rn, g.rt, 0); count(g.rn / 3); }
      gl.disable(gl.POLYGON_OFFSET_FILL); const ea = lin(zoom, 14, 15.5) * .8; if (ea > .01 && rich) { u = use('WALL'); bCom(u, th.wall); gl.uniform1f(u.uEdge, 1); const e = hex(th.edge); gl.uniform4f(u.uEdgeC, e[0], e[1], e[2], ea); for (const q of bset) { const g = q.t.gpu; if (!g.wall) continue; bUni(u, q); gl.bindVertexArray(g.wall); gl.drawArraysInstanced(gl.LINES, 0, 2, g.wn); count(0); } }
      const ta = lin(zoom, 15.2, 16.2); if (ta > 0 && rich) { u = use('TREE'); gl.uniform3fv(u.uA, hex(th.tree[0]).slice(0, 3)); gl.uniform3fv(u.uB, hex(th.tree[1]).slice(0, 3)); gl.uniform1f(u.uAlpha, ta); gl.uniform1f(u.uR, clamp(2.6 * c.ppm, 1.5, 60)); gl.uniform2f(u.uView, c.w, c.h); gl.uniform1f(u.uD, c.D); for (const q of bset) { const g = q.t.gpu; if (!g.tree) continue; bUni(u, q); gl.uniform1f(u.uRise, rise * ta); gl.bindVertexArray(g.tree); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, g.tn); count(g.tn * 2); } }
      gl.depthMask(false); gl.depthFunc(gl.GREATER); for (const o of this.sorted || []) if (o.visible && o.ghost && rise > 0) overlay(o, true); gl.depthFunc(gl.LEQUAL); gl.disable(gl.DEPTH_TEST);
    }
    if (this.opt.labels) this.drawLabels(now, dt, under, main);
    gl.bindVertexArray(null); if ((main.length || under.length) && !this.firstPaint) { this.firstPaint = now; this.emit('first'); } if (!this.pending && !this.need) this.emit('settled');
  }
  drawLabels(now, dt, under, main) {
    const gl = this.gl, c = this.cam, S = this.stats, lb = this.labels; c.still = !this.animators.size && c.pitch === 0 && c.bearing === 0; const sig = [c.x, c.y, c.zoom, c.bearing, c.pitch, main.length, this.theme, c.w, c.h].join(), due = !this.job && this.placeNow || !this.job && now - this.lastPlace > 180 && (sig !== this.sig || this.labDirty);
    const nTiles = main.reduce((s, q) => s + q.t.x * 31 + q.t.y * 17 + q.t.z + q.k * 7, main.length); if (nTiles !== this.nT) { this.nT = nTiles; this.labDirty = true; }
    if (due) {
      this.placeNow = this.labDirty = false; this.lastPlace = now; this.sig = sig; const T = []; const inst = q => Object.assign(Object.create(q.t), { clip: q.clip, k: q.k, base: q.t.id === 'base' }); lb.holes = this.holes; for (const q of main) { if (!q.t.prepared) lb.prepare(q.t); T.push(inst(q)); }
      const have = new Set(main.map(q => q.t.k)); for (const q of under) if (!have.has(q.t.k)) { if (!q.kid && !main.some(m => m.t.id === q.t.id && m.t.z >= q.t.z && m.f >= 0 && inside(q.clip, m.t))) { if (!q.t.prepared) lb.prepare(q.t); T.push(inst(q)); } }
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
  get settled() { return !!this.base && !this.need && !this.pending && ![...this.inflight.values()].some(r => !r.t.pre) && !this.uploads.length && !this.animators.size && !this.job; }
}
const inside = (c, t) => { const s = 1 / 2 ** t.z, x = (t.x + .5) * s, y = (t.y + .5) * s; return x > c[0] && x < c[2] && y > c[1] && y < c[3]; };
function push(a, v, max = 1000) { a.push(v); if (a.length > max) a.splice(0, a.length - max); }
export { push };
