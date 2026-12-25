// Ground colour measured from aerial photos: one 128 x 128 patch per cell in a wrapping 16 x 16 texture (about 3.5 km across), uploaded a patch at a time.
import * as THREE from 'three';
import { U } from './glsl.js';
export const TN = 128, GRID = 16;
export class TintField {
  constructor(renderer) {
    const gl = this.gl = renderer.getContext(), S = TN * GRID, t = this.tex = new THREE.DataTexture(new Uint8Array(4), 1, 1); t.needsUpdate = false; this.levels = 8;
    const h = this.handle = gl.createTexture(), old = gl.getParameter(gl.TEXTURE_BINDING_2D); gl.bindTexture(gl.TEXTURE_2D, h); gl.texStorage2D(gl.TEXTURE_2D, this.levels, gl.SRGB8_ALPHA8, S, S); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT]]) gl.texParameteri(gl.TEXTURE_2D, k, v); gl.bindTexture(gl.TEXTURE_2D, old); // storage starts as zero: nothing known
    const p = renderer.properties.get(t); p.__webglTexture = h; p.__webglInit = true; p.__version = t.version; U.uTint.value = t; this.known = new Map(); this.slot = new Map(); this.todo = []; this.x = null;
  }
  /** Remembers a cell's colours; they are sent when the cell is within reach. */
  set(i, j, tint) { const k = i + '/' + j; if (!tint) this.known.delete(k); else { const { n, data } = tint; if (n !== TN || data.length !== TN * TN * 4) throw new Error('tint must be 128 x 128 RGBA'); this.known.delete(k); this.known.set(k, { i, j, data }); if (this.known.size > 420) this.known.delete(this.known.keys().next().value); } this.queue(i, j); }
  queue(i, j) { const s = (i & GRID - 1) + (j & GRID - 1) * GRID; if (!this.todo.includes(s)) this.todo.push(s); }
  /** cx, cy: cell of the viewer, M0: cell where the texture frame starts; sends at most `max` patches. -> bytes sent */
  update(cx, cy, max = 1) {
    if (this.x !== cx || this.y !== cy) { this.x = cx; this.y = cy; const H = GRID / 2; for (let i = cx - H; i < cx + H; i++) for (let j = cy - H; j < cy + H; j++) { const s = (i & GRID - 1) + (j & GRID - 1) * GRID, k = i + '/' + j; if (this.slot.get(s) !== k && (this.known.has(k) || this.slot.get(s))) this.queue(i, j); } }
    if (!this.todo.length) return 0; const gl = this.gl, H = GRID / 2, get = p => gl.getParameter(p), old = get(gl.TEXTURE_BINDING_2D), al = get(gl.UNPACK_ALIGNMENT), fy = get(gl.UNPACK_FLIP_Y_WEBGL), pm = get(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL); let n = 0; gl.bindTexture(gl.TEXTURE_2D, this.handle); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    while (this.todo.length && n < max) { const s = this.todo.shift(), a = s % GRID, b = s / GRID | 0, i = cx - H + ((a - cx + H) & GRID - 1), j = cy - H + ((b - cy + H) & GRID - 1), k = i + '/' + j, q = this.known.get(k); if (!q && !this.slot.get(s)) continue; let px = q ? q.data : new Uint8Array(TN * TN * 4); if (q) this.slot.set(s, k); else this.slot.delete(s);
      for (let l = 0, w = TN; l < this.levels; l++) { gl.texSubImage2D(gl.TEXTURE_2D, l, a * w, b * w, w, w, gl.RGBA, gl.UNSIGNED_BYTE, px); if (w === 1) break; const h = w >> 1, o = new Uint8Array(h * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) { const c = (y * h + x) * 4, e = (2 * y * w + 2 * x) * 4, f = w * 4; let A = 0; for (const u of [e, e + 4, e + f, e + f + 4]) { const v = px[u + 3]; A += v; } if (A) for (let m = 0; m < 3; m++) o[c + m] = (px[e + m] * px[e + 3] + px[e + 4 + m] * px[e + 7] + px[e + f + m] * px[e + f + 3] + px[e + f + 4 + m] * px[e + f + 7]) / A; o[c + 3] = A / 4; } px = o; w = h; }
      n++; }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, al); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, fy); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, pm); gl.bindTexture(gl.TEXTURE_2D, old); return n * TN * TN * 4;
  }
  dispose() { this.gl.deleteTexture(this.handle); if (U.uTint.value === this.tex) U.uTint.value = null; this.known.clear(); }
}
