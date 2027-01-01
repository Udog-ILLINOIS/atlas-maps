// The real ground seen from the air, laid on lawns, fields, courts, yards and plazas around the player. One texture with two layers, each a ring of 4 x 4 pieces that moves along: 11 cm a pixel near, 44 cm further out.
import * as THREE from 'three';
import { U } from './glsl.js';
import { fromLocal, toLocal, worldToLonLat, lonLatToWorld } from '../../../core/geo.js';
import { ring, airAt } from '../live/air/sources.js';
const N = 2048, P = 512, LEVELS = 7, ZOOM = [20, 18];
export class AerialField {
  /** onhoop({ x, z, ux, uz }): the photo shows the post of a hoop at the edge of a painted court */
  constructor(renderer, { worker, near = true, onhoop, blocks, onthings } = {}) {
    this.blocks = blocks; /* () -> [{ key, box, what }]: what the world has built, which the photo is read with */ this.onthings = onthings; this.told = new Map(); this.quarters = new Map();
    const gl = this.gl = renderer.getContext(), T = gl.TEXTURE_2D_ARRAY; this.renderer = renderer; this.onhoop = onhoop; this.hoops = []; this.stats = { drawn: 0, source: '', none: 0 };
    const tex = this.tex = new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1), h = this.handle = gl.createTexture(), old = gl.getParameter(gl.TEXTURE_BINDING_2D_ARRAY); gl.bindTexture(T, h); gl.texStorage3D(T, LEVELS, gl.SRGB8_ALPHA8, N, N, 2); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT]]) gl.texParameteri(T, k, v);
    const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(T, an.TEXTURE_MAX_ANISOTROPY_EXT, 4); gl.bindTexture(T, old); const p = renderer.properties.get(tex); p.__webglTexture = h; p.__webglInit = true; p.__version = tex.version; U.uAir.value = tex;
    this.lay = ZOOM.map((z, i) => ({ z, i, slot: new Array(16).fill(null), asked: new Map(), none: new Set(), base: null })); if (!near) this.lay[0].off = true; this.came = []; this.up = null; this.make = worker || (() => new Worker(new URL('../live/air/worker.js', import.meta.url), { type: 'module', name: 'air' })); this.next = 0;
  }
  /** Where the player is; sets what is wanted. z grows southwards. */
  update(x, z, vx = 0, vz = 0) {
    const now = performance.now(); this.load(); if (now > this.next && !this.dead) {
      this.next = now + 400; const v = Math.hypot(vx, vz), a = v > 2 ? Math.min(v * 1.2, 40) / v : 0, [lon, lat] = fromLocal(x + vx * a, -(z + vz * a)), w = lonLatToWorld(lon, lat), src = airAt(lon, lat), top = src[0]?.z || 0, want = []; this.tell(x, z);
      for (const L of [this.lay[1], this.lay[0]]) { if (L.off || !src.some(s => s.z >= L.z) || L.i === 0 && v > 32) continue; const k = 2 ** L.z, W = ring(w[0] * k, w[1] * k); L.keep = new Set(W.map(t => t[0] + '/' + t[1])); for (const [tx, ty] of W) { const q = tx + '/' + ty, s = L.slot[(ty & 3) * 4 + (tx & 3)]; if (s?.k === q && !s.old || L.none.has(q)) continue; const at = this.place(L.z, tx, ty); if (this.blocks && !this.known(at)) continue; /* the photo is read once the block below it stands */ want.push({ z: L.z, x: tx, y: ty, lon, lat, at: this.blocks ? at : null }); } }
      const Z = ZOOM[1] - 17, kw = 2 ** 17, far = t => Math.hypot((t.x >> Z) + .5 - w[0] * kw, (t.y >> Z) + .5 - w[1] * kw); /* block by block: a block is told what stands on it once all its pieces are read */
      const wide = want.filter(t => t.z === ZOOM[1]).map(t => [far(t), t]).sort((a, b) => a[0] - b[0]).map(e => e[1]), list = [...wide.slice(0, 8), ...want.filter(t => t.z === ZOOM[0]), ...wide.slice(8)].filter(t => !this.asked?.has(t.z + '/' + t.x + '/' + t.y)); if (list.length || this.waits) { this.waits = list.length; this.start(); const n = this.lay[0].keep, r = n && [...n].map(k => k.split('/').map(Number)); this.w?.postMessage({ want: list, ring: r?.length ? [Math.min(...r.map(t => t[0])), Math.min(...r.map(t => t[1])), lat] : null }); }
      const c = lonLatToWorld(...fromLocal(x, -z)), e = lonLatToWorld(...fromLocal(x + 100, -z)), s = lonLatToWorld(...fromLocal(x, -(z + 100))); for (const L of this.lay) { const k = 2 ** L.z, bx = Math.floor(c[0] * k) & ~3, by = Math.floor(c[1] * k) & ~3; L.base = [bx, by]; U.uAirX.value[L.i].set(c[0] * k - bx - x * (e[0] - c[0]) * k / 100, c[1] * k - by - z * (s[1] - c[1]) * k / 100, (e[0] - c[0]) * k / 100, (s[1] - c[1]) * k / 100); } this.fade(1); void top;
    }
    this.fade();
  }
  /** Corner of a piece in metres and its scale: [x, z, metres a pixel in x, in z] */
  place(z, x, y) { const k = 2 ** z, a = toLocal(...worldToLonLat(x / k, y / k)), b = toLocal(...worldToLonLat((x + 1) / k, (y + 1) / k)); return [a[0], -a[1], (b[0] - a[0]) / P, (a[1] - b[1]) / P]; }
  known([x, z, mx, mz]) { for (const [a, b] of [[.02, .02], [.98, .02], [.02, .98], [.98, .98]]) { let ok = false; const u = x + a * P * mx, v = z + b * P * mz; for (const t of this.told.values()) if (u >= t.box[0] && u < t.box[2] && v >= t.box[1] && v < t.box[3]) { ok = true; break; } if (!ok) return false; } return true; }
  /** Hands the worker what lies where in the blocks around; a piece read before its block changed (trees were measured since) is read again */
  tell(x, z) {
    if (!this.blocks) return; const out = [], seen = new Set(); for (const c of this.blocks()) { if (!c.what || Math.max(c.box[0] - x, x - c.box[2]) > 460 || Math.max(c.box[1] - z, z - c.box[3]) > 460) continue; seen.add(c.key); const t = this.told.get(c.key); if (t?.what === c.what) continue; if (t && t.what.length === c.what.length && t.what.every((v, i) => v === c.what[i])) { t.what = c.what; continue; } this.told.set(c.key, { box: c.box, what: c.what }); out.push([c.key, c.box, c.what]);
      if (t) for (const L of this.lay) for (const s of L.slot) if (s) { const p = this.place(L.z, s.x, s.y); if (p[0] < c.box[2] && p[0] + P * p[2] > c.box[0] && p[1] < c.box[3] && p[1] + P * p[3] > c.box[1]) s.old = true; } }
    for (const k of this.told.keys()) if (!seen.has(k)) { this.told.delete(k); out.push([k, null, null]); } if (out.length) { this.start(); this.w?.postMessage({ blocks: out }); }
  }
  /** Things standing on the ground come by quarters of a block; handed on once all four are there */
  gather(m) { const k = (m.x >> 1) + '/' + (m.y >> 1); let q = this.quarters.get(k); if (!q) this.quarters.set(k, q = []); q[(m.x & 1) + (m.y & 1) * 2] = m; if (this.quarters.size > 60) this.quarters.delete(this.quarters.keys().next().value); if (q[0] && q[1] && q[2] && q[3]) this.onthings?.(m.x >> 1, m.y >> 1, q.flatMap(t => t.things), q.some(t => t.stones) ? q.flatMap(t => t.stones || []) : null); }
  start() { if (this.w || this.dead) return; try { const w = this.w = this.make(); w.onmessage = ({ data: m }) => m.courts ? this.found(m.courts) : this.came.push(m); w.onerror = e => { e.preventDefault?.(); this.dead = true; w.terminate(); this.w = null; }; } catch { this.dead = true; } }
  found(L) { for (const c of L) { const [x, y] = toLocal(...worldToLonLat(c.x, c.y)), z = -y; if (this.hoops.some(h => Math.hypot(h.x - x, h.z - z) < 4)) continue; const h = { x, z, ux: c.ux, uz: c.uy }; this.hoops.push(h); this.onhoop?.(h, c.L); } }
  /** Hands over what has arrived, a quarter of a piece per frame */
  load() {
    if (!this.up) { const m = this.came.shift(); if (!m) return; if (m.things) this.gather(m); const L = this.lay.find(l => l.z === m.z), k = m.x + '/' + m.y; if (m.none) { L.none.add(k); this.stats.none++; if (L.none.size > 400) L.none.clear(); return; } if (L.keep && !L.keep.has(k)) return; const s = (m.y & 3) * 4 + (m.x & 3); if (L.slot[s]?.k !== k) { L.slot[s] = null; this.fade(1); } this.up = { m, L, s, k, n: 0 }; return; }
    const { m, L, s, k } = this.up, gl = this.gl, T = gl.TEXTURE_2D_ARRAY, ox = (m.x & 3) * P, oy = (m.y & 3) * P, st = this.renderer.state; st.activeTexture(gl.TEXTURE0); st.bindTexture(T, this.handle); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    if (this.up.n < 4) { const y = this.up.n++ * P / 4; gl.texSubImage3D(T, 0, ox, oy + y, L.i, P, P / 4, 1, gl.RGBA, gl.UNSIGNED_BYTE, m.m[0], y * P * 4); return; }
    for (let l = 1; l < LEVELS; l++) gl.texSubImage3D(T, l, ox >> l, oy >> l, L.i, P >> l, P >> l, 1, gl.RGBA, gl.UNSIGNED_BYTE, m.m[l]); L.slot[s] = { k, x: m.x, y: m.y, t: L.slot[s]?.k === k ? L.slot[s].t : performance.now() }; if (!this.stats.source.includes(m.id)) this.stats.source += (this.stats.source && ' ') + m.id; this.stats.drawn++; this.fading = true; this.up = null;
  }
  fade(force) { if (!force && !this.fading) return; this.fading = false; const t = performance.now(); for (const L of this.lay) if (L.base) for (let i = 0; i < 16; i++) { const s = L.slot[i], f = s ? Math.min(1, (t - s.t) / 600) : 0; if (s && f < 1) this.fading = true; U.uAirT.value[L.i * 16 + i].set(s ? s.x - L.base[0] : -99, s ? s.y - L.base[1] : -99, f); } }
  dispose() { this.dead = true; this.w?.terminate(); this.gl.deleteTexture(this.handle); if (U.uAir.value === this.tex) U.uAir.value = null; for (const v of U.uAirX.value) v.set(0, 0, 0, 0); for (const v of U.uAirT.value) v.set(-99, -99, 0); }
}
