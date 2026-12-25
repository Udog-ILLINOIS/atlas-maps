// 360-degree photos: a small WebGL2 view from the middle of an equirectangular picture. The base picture is ray-cast on one quad;
// sharp tiles, where the server has them, are laid over it as curved patches, only for the part in view.
import { norm, turn } from './steps.js';
const R = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** half-extents of the view at distance 1; fov is measured along the longer side */
export const spread = (w, h, fov) => { const t = Math.tan(fov / 2 * R); return w >= h ? [t, t * h / w] : [t * w / h, t]; };
/** screen point (-1..1, up positive) -> picture position (0..1, 0..1). yaw is the compass direction looked at, azimuth that of the picture's middle */
export function toPicture(x, y, { yaw, pitch, azimuth, tx, ty }) {
  const X = x * tx, Y = y * ty, sp = Math.sin(pitch * R), cp = Math.cos(pitch * R), b = Y * cp + sp, c = Y * sp - cp, a = (yaw - azimuth) * R, sy = Math.sin(a), cy = Math.cos(a), dx = X * cy - c * sy, dz = X * sy + c * cy, l = Math.hypot(dx, b, dz);
  return [((Math.atan2(dx, -dz) / (2 * Math.PI) + .5) % 1 + 1) % 1, .5 - Math.asin(b / l) / Math.PI];
}
/** the sharp tiles a view needs, nearest to its middle first */
export function tilesInView(view, cols, rows) { const m = new Map(); for (let j = -4; j <= 4; j++) for (let i = -6; i <= 6; i++) { const [u, v] = toPicture(i / 6, j / 4, view), k = Math.min(cols - 1, Math.floor(u * cols)) + '_' + Math.min(rows - 1, Math.floor(v * rows)), d = Math.hypot(i / 6, j / 4); if (!(m.get(k) <= d)) m.set(k, d); } return [...m].sort((a, b) => a[1] - b[1]).map(x => x[0]); }
const COM = 'uniform vec2 uT; uniform vec4 uR; '; // uR: sin/cos of (yaw - azimuth), sin/cos of pitch
const VS = `#version 300 es
out vec2 vP; void main(){ vP=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; gl_Position=vec4(vP,0.,1.); }`;
const FS = `#version 300 es
precision highp float; ${COM} uniform sampler2D uS; uniform float uA; in vec2 vP; out vec4 o;
void main(){ vec2 p=vP*uT; float b=p.y*uR.w+uR.z, c=p.y*uR.z-uR.w; vec3 d=normalize(vec3(p.x*uR.y-c*uR.x, b, p.x*uR.x+c*uR.y));
 o=vec4(textureLod(uS, vec2(atan(d.x,-d.z)/6.28318530718+.5, .5-asin(clamp(d.y,-1.,1.))/3.14159265359),0.).rgb,1.)*uA; }`;
const VT = `#version 300 es
${COM} uniform vec4 uQ; layout(location=0) in vec2 aP; out vec2 vP;
void main(){ vP=aP; vec2 t=uQ.xy+aP*uQ.zw; float a=(t.x-.5)*6.28318530718, e=(.5-t.y)*3.14159265359; vec3 d=vec3(sin(a)*cos(e), sin(e), -cos(a)*cos(e));
 float x=d.x*uR.y+d.z*uR.x, c=-d.x*uR.x+d.z*uR.y, y=d.y*uR.w+c*uR.z, z=-d.y*uR.z+c*uR.w; gl_Position=vec4(x/uT.x, y/uT.y, 0., -z); }`;
const FT = `#version 300 es
precision highp float; uniform sampler2D uS; uniform float uA; in vec2 vP; out vec4 o; void main(){ o=vec4(texture(uS,vP).rgb,1.)*uA; }`;
const N = 14, SHARP = 30;
export class Sphere {
  constructor({ onview = () => { }, onidle = () => { } } = {}) {
    const el = this.el = document.createElement('canvas'); el.className = 'sv-gl'; this.onview = onview; this.onidle = onidle; this.yaw = 0; this.pitch = 0; this.fov = 90; this.az = 0; this.ptr = new Map(); this.held = new Set(); this.sharp = new Map();
    const gl = this.gl = el.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' }); if (!gl) throw new Error('no WebGL2');
    this.max = gl.getParameter(gl.MAX_TEXTURE_SIZE); this.init(); el.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; }); el.addEventListener('webglcontextrestored', () => { this.lost = false; this.init(); this.sharp.clear(); this.old = null; if (this.img) this.tex = this.upload(this.img); this.draw(); this.moved(); });
    el.addEventListener('pointerdown', e => this.down(e)); el.addEventListener('pointermove', e => this.move(e)); for (const k of ['pointerup', 'pointercancel']) el.addEventListener(k, e => this.up(e)); el.addEventListener('wheel', e => { e.preventDefault(); this.setFov(this.fov * Math.exp(clamp(e.deltaY * (e.deltaMode ? 30 : 1), -120, 120) * (e.ctrlKey ? .006 : .0016))); }, { passive: false }); el.addEventListener('dblclick', () => this.zoomBy(1));
    this.ro = new ResizeObserver(() => { this.draw(); this.moved(); }); this.ro.observe(el);
  }
  init() {
    const gl = this.gl, sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; }, prog = (v, f) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, v)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, f)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) || 'shader'); const u = {}; for (const n of ['uT', 'uR', 'uS', 'uA', 'uQ']) u[n] = gl.getUniformLocation(p, n); return { p, u }; };
    this.pBase = prog(VS, FS); this.pTile = prog(VT, FT); const v = [], ix = []; for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { v.push(i / N, j / N); if (i < N && j < N) { const a = j * (N + 1) + i; ix.push(a, a + 1, a + N + 1, a + 1, a + N + 2, a + N + 1); } } this.nix = ix.length;
    this.vq = gl.createVertexArray(); this.vt = gl.createVertexArray(); gl.bindVertexArray(this.vt); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ix), gl.STATIC_DRAW); gl.bindVertexArray(null); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  upload(img, wrap = true) {
    const gl = this.gl, t = gl.createTexture(); let src = img; if (img.naturalWidth > this.max) { src = document.createElement('canvas'); src.width = this.max; src.height = this.max / 2; src.getContext('2d').drawImage(img, 0, 0, src.width, src.height); }
    gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t;
  }
  /** a new photo fades in over the last one; a sharper copy of the same photo replaces it at once */
  show(img, azimuth, { fresh = true } = {}) {
    const gl = this.gl; if (fresh) { this.dropSharp(); if (this.old) gl.deleteTexture(this.old.t); this.old = this.tex && !still() ? { t: this.tex, az: this.az } : null; if (!this.old && this.tex) gl.deleteTexture(this.tex); this.t0 = performance.now(); this.az = azimuth; } else if (this.tex) gl.deleteTexture(this.tex);
    this.img = img; this.tex = this.upload(img); this.draw(); this.moved();
  }
  addSharp(key, cols, rows, img) { const [x, y] = key.split('_').map(Number); if (this.sharp.has(key)) return; this.sharp.set(key, { t: this.upload(img, false), q: [x / cols, y / rows, 1 / cols, 1 / rows], t0: still() ? -1e9 : performance.now() }); while (this.sharp.size > SHARP) { const [k, s] = this.sharp.entries().next().value; this.gl.deleteTexture(s.t); this.sharp.delete(k); } this.draw(); }
  touch(key) { const s = this.sharp.get(key); if (s) { this.sharp.delete(key); this.sharp.set(key, s); } return !!s; }
  dropSharp() { for (const s of this.sharp.values()) this.gl.deleteTexture(s.t); this.sharp.clear(); }
  clear() { this.dropSharp(); if (this.old) this.gl.deleteTexture(this.old.t); if (this.tex) this.gl.deleteTexture(this.tex); this.old = this.tex = this.img = null; this.held.clear(); this.v = null; }
  get size() { return [this.el.clientWidth || 1, this.el.clientHeight || 1]; }
  get view() { const [tx, ty] = spread(...this.size, this.fov); return { yaw: this.yaw, pitch: this.pitch, azimuth: this.az, tx, ty }; }
  /** horizontal angle in view, for the cone on the map */
  get hfov() { return 2 * Math.atan(this.view.tx) / R; }
  draw() { if (!this.raf) this.raf = requestAnimationFrame(t => { this.raf = 0; this.paint(t); }); }
  paint(now) {
    const gl = this.gl, el = this.el; if (this.lost || !this.tex) return; const dt = Math.min(50, now - (this.pt || now)); this.pt = now; let more = this.motion(dt); const d = Math.min(2, devicePixelRatio || 1), [w, h] = this.size, W = Math.round(w * d), H = Math.round(h * d); if (el.width !== W || el.height !== H) { el.width = W; el.height = H; }
    gl.viewport(0, 0, W, H); const v = this.view, set = (p, az, a) => { gl.useProgram(p.p); gl.uniform2f(p.u.uT, v.tx, v.ty); const y = (v.yaw - az) * R; gl.uniform4f(p.u.uR, Math.sin(y), Math.cos(y), Math.sin(v.pitch * R), Math.cos(v.pitch * R)); gl.uniform1f(p.u.uA, a); }, quad = (t, az, a) => { set(this.pBase, az, a); gl.bindVertexArray(this.vq); gl.bindTexture(gl.TEXTURE_2D, t); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
    const f = this.old ? clamp((performance.now() - this.t0) / 260, 0, 1) : 1; if (f < 1) { quad(this.old.t, this.old.az, 1); more = true; } else if (this.old) { gl.deleteTexture(this.old.t); this.old = null; } quad(this.tex, this.az, f);
    if (f === 1) { gl.bindVertexArray(this.vt); for (const s of this.sharp.values()) { const a = clamp((performance.now() - s.t0) / 180, 0, 1); if (a < 1) more = true; set(this.pTile, this.az, a); gl.uniform4f(this.pTile.u.uQ, ...s.q); gl.bindTexture(gl.TEXTURE_2D, s.t); gl.drawElements(gl.TRIANGLES, this.nix, gl.UNSIGNED_SHORT, 0); } } gl.bindVertexArray(null); if (more) this.draw(); else this.pt = 0;
  }
  /** held arrow keys and the glide after a drag */
  motion(dt) {
    let on = false; if (this.held.size) { const s = dt * .055 * this.fov / 90, x = (this.held.has('ArrowRight') ? 1 : 0) - (this.held.has('ArrowLeft') ? 1 : 0), y = (this.held.has('PageUp') ? 1 : 0) - (this.held.has('PageDown') ? 1 : 0); this.look(this.yaw + x * s, this.pitch + y * s); on = true; }
    if (this.v) { const k = Math.exp(-dt / 260); this.look(this.yaw + this.v[0] * dt, this.pitch + this.v[1] * dt); this.v = this.v.map(q => q * k); if (Math.hypot(...this.v) < .002) this.v = null; else on = true; } return on;
  }
  look(yaw, pitch = this.pitch) { this.yaw = norm(yaw); this.pitch = clamp(pitch, -85, 85); this.draw(); this.moved(); }
  /** turn the short way to a direction */
  turnTo(yaw) { const d = turn(this.yaw, yaw), a = this.yaw, t0 = performance.now(), ms = still() ? 0 : 260; this.v = null; const f = () => { const q = ms ? clamp((performance.now() - t0) / ms, 0, 1) : 1; this.look(a + d * (1 - (1 - q) ** 3)); if (q < 1 && !this.ptr.size) requestAnimationFrame(f); }; f(); }
  setFov(f) { this.fov = clamp(f, 28, 110); this.draw(); this.moved(); }
  zoomBy(d) { this.setFov(this.fov * (d > 0 ? .75 : 1 / .75)); }
  moved() { this.onview(); clearTimeout(this.idle); this.idle = setTimeout(() => this.img && this.onidle(), 320); }
  key(k, down) { if (!['ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown'].includes(k)) return false; if (!down) this.held.delete(k); else if (!this.held.has(k)) { this.held.add(k); this.v = null; this.pt = 0; this.draw(); } return true; }
  down(e) { this.el.setPointerCapture?.(e.pointerId); this.ptr.set(e.pointerId, [e.clientX, e.clientY]); this.v = null; this.tr = [[performance.now(), e.clientX, e.clientY]]; this.pin = null; this.el.classList.add('drag'); }
  move(e) {
    const o = this.ptr.get(e.pointerId); if (!o) return; const p = [e.clientX, e.clientY]; this.ptr.set(e.pointerId, p); const [w, h] = this.size, k = this.fov / Math.max(w, h);
    if (this.ptr.size > 1) { const [a, b] = [...this.ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); this.pin ||= { d, f: this.fov }; this.setFov(this.pin.f * this.pin.d / Math.max(20, d)); return; }
    this.look(this.yaw - (p[0] - o[0]) * k / Math.max(.3, Math.cos(this.pitch * R)), this.pitch + (p[1] - o[1]) * k); this.tr.push([performance.now(), ...p]); if (this.tr.length > 6) this.tr.shift();
  }
  up(e) { if (!this.ptr.delete(e.pointerId)) return; this.pin = null; if (this.ptr.size) return; this.el.classList.remove('drag'); const a = this.tr[0], b = this.tr[this.tr.length - 1], t = b[0] - a[0], now = performance.now(); if (e.type === 'pointerup' && t > 8 && now - b[0] < 60 && !still()) { const k = this.fov / Math.max(...this.size) / t; this.v = [-(b[1] - a[1]) * k, (b[2] - a[2]) * k]; this.pt = 0; this.draw(); } }
}
