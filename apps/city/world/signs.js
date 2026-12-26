// Real place names on the buildings near the player. One instanced draw; names are lettered on demand into one shared texture, nearest first.
import * as THREE from 'three';
import { material } from './glsl.js';

const SW = 512, SH = 64, COLS = 4;
const VS = /* glsl */`
in vec3 position; in vec4 iA,iB,iC,iD; // iA x y z heading; iB w h textW textH (metres); iC slot flags seed aspect(0..1 of slot); iD board rgb (or -1), ink packed
out vec2 vU; out vec3 vP,vN; flat out vec4 vB,vC2,vD; 
void main(){ int fl=int(iC.y+.5); vec2 q=position.xy; vU=q; vec2 m=q*iB.xy*.5; if((fl&2)!=0) m=vec2(-m.y,m.x); float c=cos(iA.w),s=sin(iA.w); vec3 n=vec3(s,0.,-c),r=vec3(-c,0.,-s); vP=iA.xyz+r*m.x+vec3(0.,m.y,0.); vN=n; vB=iB; vC2=iC; vD=iD; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); if((fl&4)==0&&dot(n,uEye-iA.xyz)<0.) gl_Position=vec4(0.,0.,-9.,1.); }`;
const FS = /* glsl */`
in vec2 vU; in vec3 vP,vN; flat in vec4 vB,vC2,vD; uniform sampler2D uText;
vec3 un(float v){ vec3 c=vec3(floor(v/65536.),mod(floor(v/256.),256.),mod(v,256.))/255.; return c*c; }
void main(){
  int fl=int(vC2.y+.5); vec2 u=vU; if(!gl_FrontFacing){ u=(fl&2)!=0?vec2(u.x,-u.y):vec2(-u.x,u.y); }
  vec2 t=u*vB.xy/vB.zw; float k=0.; vec2 dx=dFdx(t),dy=dFdy(t);
  if(vC2.x>=0.&&abs(t.x)<1.&&abs(t.y)<1.){ float col=mod(vC2.x,${COLS}.),row=floor(vC2.x/${COLS}.); vec2 px=vec2((col+.5+t.x*.5*vC2.w)*${SW}.,(row+.5-t.y*.5)*${SH}.); vec2 ts=vec2(textureSize(uText,0)); float l=log2(max(length(dx*vec2(vC2.w*${SW / 2}.,${SH / 2}.)),length(dy*vec2(vC2.w*${SW / 2}.,${SH / 2}.)))+1e-4); k=textureLod(uText,px/ts,clamp(l-.35,0.,3.)).r; }
  bool board=vD.x>=0.; if(!board){ if(k<.35) discard; k=1.; }
  vec3 N=gl_FrontFacing?vN:-vN; vec2 e=(1.-abs(vU))*vB.xy*.5; float rim=board?1.-smoothstep(.03,.05,min(e.x,e.y)):0.; vec3 b=un(max(vD.x,0.)),i=un(vD.y); vec3 c=mix(b*(1.-.0*rim),i,k); c=mix(c,mix(b,i,.55),rim*(1.-k));
  float on=lampOn(),iE=1./uExposure; vec3 o=lit(c,N,vP,.5,.04,1.,shadow(vP,N)*cloudShade(vP)); if((fl&1)!=0) o+=(i*k*2.6+(board?b*.55:vec3(0.)))*on*iE; put(fogIt(o,vP),1.);
}`;
const ICONS = { // our own plain pictograms on a 64 px square
  fork: x => { x.lineWidth = 5; for (const o of [-6, 0, 6]) L(x, 20 + o, 8, 20 + o, 24); x.beginPath(); x.moveTo(14, 24); x.quadraticCurveTo(20, 32, 26, 24); x.stroke(); L(x, 20, 26, 20, 56); x.beginPath(); x.ellipse(44, 18, 7, 11, 0, 0, 7); x.fill(); L(x, 44, 28, 44, 56); },
  cup: x => { x.beginPath(); x.roundRect(12, 26, 32, 24, [2, 2, 12, 12]); x.fill(); x.lineWidth = 5; x.beginPath(); x.arc(45, 35, 7, -1.5, 1.6); x.stroke(); L(x, 10, 56, 48, 56); x.lineWidth = 3; for (const o of [20, 28, 36]) L(x, o, 10, o, 20); }, bread: x => { x.beginPath(); x.roundRect(10, 24, 44, 28, 10); x.fill(); x.beginPath(); x.ellipse(32, 24, 24, 12, 0, 0, 7); x.fill(); }, cone: x => { x.beginPath(); x.arc(32, 20, 14, 0, 7); x.fill(); x.beginPath(); x.moveTo(19, 30); x.lineTo(45, 30); x.lineTo(32, 58); x.fill(); },
  burger: x => { x.beginPath(); x.roundRect(10, 10, 44, 18, [16, 16, 2, 2]); x.fill(); x.fillRect(8, 32, 48, 7); x.beginPath(); x.roundRect(10, 43, 44, 11, [2, 2, 8, 8]); x.fill(); }, beer: x => { x.fillRect(14, 20, 26, 36); x.beginPath(); for (const o of [18, 27, 36]) x.arc(o, 17, 8, 0, 7); x.fill(); x.lineWidth = 5; x.strokeRect(41, 28, 11, 18); }, basket: x => { x.beginPath(); x.moveTo(8, 28); x.lineTo(56, 28); x.lineTo(49, 54); x.lineTo(15, 54); x.fill(); x.lineWidth = 5; L(x, 18, 28, 28, 10); L(x, 46, 28, 36, 10); }, bag: x => { x.fillRect(12, 24, 40, 32); x.lineWidth = 5; x.beginPath(); x.arc(32, 23, 10, 3.14, 6.28); x.stroke(); },
  hanger: x => { x.lineWidth = 5; x.beginPath(); x.moveTo(32, 26); x.lineTo(56, 46); x.lineTo(8, 46); x.closePath(); x.stroke(); x.beginPath(); x.arc(32, 17, 6, 3, 7.6); x.stroke(); }, book: x => { x.fillRect(8, 14, 22, 36); x.fillRect(34, 14, 22, 36); }, scissors: x => { x.lineWidth = 6; L(x, 14, 8, 42, 44); L(x, 50, 8, 22, 44); x.beginPath(); x.arc(17, 50, 7, 0, 7); x.stroke(); x.beginPath(); x.arc(47, 50, 7, 0, 7); x.stroke(); }, wash: x => { x.lineWidth = 5; x.strokeRect(11, 8, 42, 48); x.beginPath(); x.arc(32, 36, 12, 0, 7); x.fill(); },
  cross: x => { x.fillRect(24, 8, 16, 48); x.fillRect(8, 24, 48, 16); }, coin: x => { x.beginPath(); x.moveTo(6, 24); x.lineTo(32, 8); x.lineTo(58, 24); x.fill(); for (const o of [12, 28, 44]) x.fillRect(o, 28, 8, 20); x.fillRect(6, 50, 52, 7); }, letter: x => { x.lineWidth = 5; x.strokeRect(8, 16, 48, 34); x.beginPath(); x.moveTo(8, 18); x.lineTo(32, 36); x.lineTo(56, 18); x.stroke(); }, gym: x => { x.fillRect(16, 28, 32, 8); for (const o of [8, 44]) x.fillRect(o, 16, 12, 32); }, wrench: x => { x.lineWidth = 9; L(x, 16, 50, 38, 26); x.lineWidth = 8; x.beginPath(); x.arc(43, 20, 10, .2, 4.6); x.stroke(); }, bed: x => { x.fillRect(6, 14, 6, 40); x.fillRect(6, 36, 52, 10); x.fillRect(52, 36, 6, 18); x.fillRect(28, 24, 28, 12); x.beginPath(); x.arc(20, 29, 6, 0, 7); x.fill(); },
  train: x => { x.lineWidth = 5; x.beginPath(); x.roundRect(14, 8, 36, 38, 8); x.stroke(); x.fillRect(18, 18, 28, 12); L(x, 20, 48, 12, 58); L(x, 44, 48, 52, 58); }, pump: x => { x.fillRect(12, 10, 26, 46); x.lineWidth = 5; x.beginPath(); x.moveTo(40, 30); x.lineTo(48, 30); x.lineTo(48, 46); x.lineTo(55, 46); x.lineTo(55, 22); x.lineTo(46, 14); x.stroke(); }, P: x => big(x, 'P'), H: x => big(x, 'H'),
};
/** One name on a 512 x 64 canvas -> its pixels at four sizes. Self-contained: it also runs in the lettering worker below. */
function letterPx(x, t, SW, SH, ICONS, FONTS) {
  x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#000'; x.fillRect(0, 0, SW, SH); x.fillStyle = x.strokeStyle = '#fff'; x.lineCap = 'butt'; x.textBaseline = 'middle'; let r = 1, f = SH / SW;
  if (t[0] === '\u0001') { x.translate(SW / 2 - 32, 0); ICONS[t.slice(1)]?.(x); } else { let h = 0; for (const c of t) h = h * 31 + c.charCodeAt(0) | 0; x.textAlign = 'center'; x.font = FONTS[(h >>> 0) % 5].replace('{}', 46); const w = x.measureText(t).width, k = Math.min(1, (SW - 12) / w); x.translate(SW / 2, SH / 2 + 2); x.scale(k, 1); x.fillText(t, 0, 0); r = (w + 6) / SH; f = (w * k + 6) / SW; }
  const px = x.getImageData(0, 0, SW, SH).data, out = []; let a = new Uint8Array(SW * SH); for (let i = 0; i < a.length; i++) a[i] = px[i * 4];
  for (let l = 0, w = SW, h = SH; l < 4; l++) { out.push(a); const b = new Uint8Array(w * h >> 2); for (let j = 0; j < h >> 1; j++) for (let i = 0; i < w >> 1; i++) b[j * (w >> 1) + i] = a[2 * j * w + 2 * i] + a[2 * j * w + 2 * i + 1] + a[(2 * j + 1) * w + 2 * i] + a[(2 * j + 1) * w + 2 * i + 1] + 2 >> 2; a = b; w >>= 1; h >>= 1; } return { r, f, out };
}
function letterWorker() { // drawing a name takes 20 to 70 ms the first time a font is used, too long for a frame. -> null where it cannot run
  try {
    const src = `const L=${L};const big=${big};const ICONS={${Object.entries(ICONS).map(([k, f]) => `${k}:${f}`).join(',')}};const FONTS=${JSON.stringify(FONTS)};const go=${letterPx};const x=new OffscreenCanvas(${SW},${SH}).getContext('2d',{willReadFrequently:true});onmessage=e=>{const q=go(x,e.data.t,${SW},${SH},ICONS,FONTS);postMessage({t:e.data.t,...q},q.out.map(a=>a.buffer));};`;
    if (typeof OffscreenCanvas === 'undefined') return null; const u = URL.createObjectURL(new Blob([src], { type: 'text/javascript' })), w = new Worker(u); setTimeout(() => URL.revokeObjectURL(u), 20000); return w;
  } catch { return null; }
}
const L = (x, a, b, c, d) => { x.beginPath(); x.moveTo(a, b); x.lineTo(c, d); x.stroke(); }, big = (x, s) => { x.font = '900 60px "Arial Black", Arial, sans-serif'; x.textAlign = 'center'; x.fillText(s, 32, 34); };
const FONTS = ['700 {}px "Trebuchet MS", "Gill Sans", "Noto Sans", sans-serif', '700 {}px Georgia, "Noto Serif", serif', '800 {}px "Futura", "Century Gothic", "Noto Sans", Arial, sans-serif', '700 {}px "Arial Narrow", "Noto Sans", Arial, sans-serif', 'italic 700 {}px Georgia, "Noto Serif", serif'];

export class SignField {
  constructor(renderer, scene, { slots = 256, range = 170, max = 320 } = {}) {
    const gl = this.gl = renderer.getContext(); this.renderer = renderer; this.range = range; this.max = max; this.slots = slots; this.map = new Map(); this.free = Array.from({ length: slots }, (_, i) => slots - 1 - i); this.todo = []; this.key = ''; this.drawn = 0;
    const tex = this.tex = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RedFormat); tex.needsUpdate = false; tex.colorSpace = THREE.NoColorSpace; const H = this.H = slots / COLS * SH; // storage is allocated by hand: an empty texture this size must not be uploaded in one step
    const h = this.handle = gl.createTexture(), old = gl.getParameter(gl.TEXTURE_BINDING_2D); gl.bindTexture(gl.TEXTURE_2D, h); gl.texStorage2D(gl.TEXTURE_2D, 4, gl.R8, SW * COLS, H); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); gl.bindTexture(gl.TEXTURE_2D, old);
    const p = renderer.properties.get(tex); p.__webglTexture = h; p.__webglInit = true; p.__version = tex.version;
    const g = this.g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); this.at = ['iA', 'iB', 'iC', 'iD'].map(n => { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; }); g.instanceCount = 0;
    this.mat = material('signs', VS, FS, { side: THREE.DoubleSide, defines: { LITE: 1 }, uniforms: { uText: { value: tex } } }); this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = 7; this.mesh.visible = false; scene.add(this.mesh); this.cv = null; this.wait = new Map(); this.came = [];
    const w = this.worker = letterWorker(); if (w) { w.onmessage = e => { this.came.push(e.data); }; w.onerror = e => { e.preventDefault?.(); this.worker = null; for (const t of this.wait.keys()) this.todo.unshift(t); this.wait.clear(); w.terminate(); }; }
  }
  /** Chooses what to draw; call when the view has moved. cells: iterable of { signs, texts, box }. */
  pick(cells, eye) {
    const L = []; for (const c of cells) { const S = c.signs; if (!S) continue; for (let i = 0; i < S.length; i += 9) { const x = S[i] - eye.x, z = S[i + 2] - eye.z, d = Math.hypot(x, z) + Math.max(0, eye.y - 20); const big = Math.max(S[i + 4], S[i + 5]); if (d > this.range * Math.min(1.5, .6 + big * .1)) continue; const f = S[i + 8]; if (!(f & 4) && x * Math.sin(S[i + 3]) - z * Math.cos(S[i + 3]) > 0) continue; L.push([d - big * 2, c, i]); } }
    L.sort((a, b) => a[0] - b[0]); if (L.length > this.max) L.length = this.max; this.list = L; this.stamp = (this.stamp || 0) + 1; this.todo.length = 0; const seen = new Set();
    for (const [, c, i] of L) { const t = c.texts[i / 9], s = this.map.get(t); if (s) s.used = this.stamp; else if (!seen.has(t) && !this.wait.has(t)) { seen.add(t); this.todo.push(t); } } this.dirty = true;
  }
  /** Letters a few names per frame, then refreshes the instances. */
  update(ms = .8) {
    const t0 = performance.now(); let n = 0; if (this.worker) while (this.todo.length && this.wait.size < 4) { const t = this.todo.shift(); this.wait.set(t, 1); this.worker.postMessage({ t }); }
    while ((this.worker || this.came.length ? this.came.length : this.todo.length) && (n === 0 || performance.now() - t0 < ms)) { const q = this.came.shift(), t = q ? q.t : this.todo.shift(); this.wait.delete(t); if (this.map.has(t)) continue; let id = this.free.pop(); if (id === undefined) { let old = null; for (const [k, v] of this.map) if (v.used !== this.stamp && (!old || v.used < old[1].used)) old = [k, v]; if (!old) { this.todo.length = 0; break; } this.map.delete(old[0]); id = old[1].id; } this.map.set(t, { id, used: this.stamp, ...this.store(q || this.letter(t), id) }); this.dirty = true; n++; }
    if (!this.dirty || !this.list) return; this.dirty = false; const [A, B, C, D] = this.at.map(a => a.array); let k = 0;
    for (const [, c, i] of this.list) { const S = c.signs, s = this.map.get(c.texts[i / 9]), o = k * 4; if (!s && S[i + 6] < 0) continue; const w = S[i + 4], h = S[i + 5], r = s ? s.r : 1; let th = h * (S[i + 6] < 0 ? 1 : .74), tw = th * r; if (tw > w * .94) { tw = w * .94; th = tw / r; } A[o] = S[i]; A[o + 1] = S[i + 1]; A[o + 2] = S[i + 2]; A[o + 3] = S[i + 3]; B[o] = w; B[o + 1] = h; B[o + 2] = tw; B[o + 3] = th; C[o] = s ? s.id : -1; C[o + 1] = S[i + 8]; C[o + 2] = 0; C[o + 3] = s ? s.f : 1; D[o] = S[i + 6]; D[o + 1] = S[i + 7]; k++; }
    for (const a of this.at) { a.clearUpdateRanges(); a.addUpdateRange(0, k * 4); a.needsUpdate = true; } this.g.instanceCount = k; this.drawn = k; this.mesh.visible = k > 0;
  }
  letter(t) { if (!this.cv) { this.cv = document.createElement('canvas'); this.cv.width = SW; this.cv.height = SH; this.x = this.cv.getContext('2d', { willReadFrequently: true }); } return letterPx(this.x, t, SW, SH, ICONS, FONTS); }
  store({ r, f, out }, id) { // -> r: width / height of the lettering, f: share of the slot it fills
    const gl = this.gl, old = gl.getParameter(gl.TEXTURE_BINDING_2D), al = gl.getParameter(gl.UNPACK_ALIGNMENT), fy = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL), pm = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL); gl.bindTexture(gl.TEXTURE_2D, this.handle); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    out.forEach((a, l) => gl.texSubImage2D(gl.TEXTURE_2D, l, id % COLS * (SW >> l), (id / COLS | 0) * (SH >> l), SW >> l, SH >> l, gl.RED, gl.UNSIGNED_BYTE, a));
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, al); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, fy); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, pm); gl.bindTexture(gl.TEXTURE_2D, old); return { r, f };
  }
  dispose() { this.worker?.terminate(); this.worker = null; this.mesh.parent?.remove(this.mesh); this.g.dispose(); this.mat.dispose(); this.gl.deleteTexture(this.handle); this.renderer.properties.remove(this.tex); this.map.clear(); this.list = null; }
}
