// HDR pipeline: packed float target (4 bytes a pixel), pyramid bloom, ACES tone map, grade, vignette, grain; edges are smoothed in the last pass, only ultra also uses MSAA.
import * as THREE from 'three';
import { TONE, U } from './glsl.js';
const VS = 'in vec3 position;out vec2 u;void main(){u=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}';
/** Can this browser really draw into 11-11-10 floats? Asked by trying: an extension's name alone is no proof. */
function small(r) {
  if (!r.extensions.has('EXT_color_buffer_float')) return false; const g = r.getContext(), t = g.createTexture(), f = g.createFramebuffer(); g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D, t); g.texStorage2D(g.TEXTURE_2D, 1, g.R11F_G11F_B10F, 4, 4);
  g.bindFramebuffer(g.FRAMEBUFFER, f); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, 0); const ok = g.checkFramebufferStatus(g.FRAMEBUFFER) === g.FRAMEBUFFER_COMPLETE; g.deleteFramebuffer(f); g.deleteTexture(t); r.resetState(); return ok;
}
/** Contact shadow: how much of the half-sphere over a point nearby things hide, from the depth picture alone, at half size. P: m0, m5, m8, m9, m10, m14 of the projection */
const AO = n => `uniform vec4 P;uniform vec2 Q;uniform vec2 rs;
float zv(vec2 v){return Q.y/(texture(t,v).r*2.-1.+Q.x);} vec3 pos(vec2 v){v=(floor(v/px)+.5)*px;float z=zv(v);return vec3((v*2.-1.+P.zw)*z/P.xy,z);}
void main(){ float d=texture(t,u).r; if(d>=.999999){o=vec4(1.);return;} vec2 u=(floor(u/px+.01)+.5)*px; vec3 p=pos(u); if(p.z>90.){o=vec4(1.);return;} vec2 e=px; vec3 a=pos(u+vec2(e.x,0.))-p,b=p-pos(u-vec2(e.x,0.)),c=pos(u+vec2(0.,e.y))-p,f=p-pos(u-vec2(0.,e.y)); vec3 N=normalize(cross(abs(a.z)<abs(b.z)?a:b,abs(c.z)<abs(f.z)?c:f)); if(dot(N,p)>0.) N=-N;
 float R=mix(.55,1.6,smoothstep(6.,50.,p.z)),r=min(R*P.y*.5/p.z,.22),s=0.,g=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.2832; vec2 as=vec2(rs.y/rs.x,1.);
 for(int i=0;i<${n};i++){ float k=(float(i)+.5)/${n}.,an=g+float(i)*2.39996; vec2 v=u+vec2(cos(an),sin(an))*as*r*k; vec3 q=pos(v)-p; float l=dot(q,q)+1e-4; s+=max(0.,dot(q,N)-.012*p.z*.12-.015)/sqrt(l)*(1.-smoothstep(R*R*.5,R*R*1.6,l)); }
 o=vec4(mix(1.-clamp(s/${n}.*1.9,0.,.85),1.,smoothstep(45.,90.,p.z))); }`;
export class Post {
  constructor(r, q) {
    this.r = r; this.q = q; this.scene = new THREE.Scene(); this.cam = new THREE.Camera(); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); this.mesh = new THREE.Mesh(g); this.mesh.frustumCulled = false; this.scene.add(this.mesh);
    const M = (fs, uniforms, o = {}) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: 'precision highp float;in vec2 u;out vec4 o;uniform sampler2D t;uniform vec2 px;\n' + fs, uniforms: { t: { value: null }, px: { value: new THREE.Vector2() }, ...uniforms }, depthTest: false, depthWrite: false, ...o });
    this.down = M(`uniform float first,ex;void main(){vec3 c=vec3(0.);float w=0.;for(int i=0;i<4;i++){vec2 d=(vec2(i&1,i>>1)*2.-1.);vec3 s=min(texture(t,u+d*px).rgb,vec3(400.));if(first>.5){s*=ex;float l=max(s.r,max(s.g,s.b));s*=smoothstep(.75,2.6,l);float k=1./(1.+l);c+=s*k;w+=k;}else{c+=s;w+=1.;}}o=vec4(c/w,1.);}`, { first: { value: 0 }, ex: U.uExposure });
    this.up = M(`uniform float k;void main(){vec3 c=texture(t,u).rgb*4.;c+=(texture(t,u+vec2(px.x,0.)).rgb+texture(t,u-vec2(px.x,0.)).rgb+texture(t,u+vec2(0.,px.y)).rgb+texture(t,u-vec2(0.,px.y)).rgb)*2.;c+=texture(t,u+px).rgb+texture(t,u-px).rgb+texture(t,u+vec2(px.x,-px.y)).rgb+texture(t,u+vec2(-px.x,px.y)).rgb;o=vec4(c/16.*k,1.);}`, { k: { value: 1 } }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    if (q.ao) { this.ao = M(AO(q.ao), { P: { value: new THREE.Vector4() }, Q: { value: new THREE.Vector2() }, rs: U.uRes }); this.aoB = M(`uniform sampler2D z;uniform vec2 Q;void main(){float d=Q.y/(texture(z,u).r*2.-1.+Q.x),s=0.,w=0.;for(int y=-2;y<2;y++)for(int x=-2;x<2;x++){vec2 v=u+(vec2(x,y)+.5)*px;float e=Q.y/(texture(z,v).r*2.-1.+Q.x),k=exp(-abs(e-d)*6./max(d*.12,.3));s+=texture(t,v).r*k;w+=k;}o=vec4(s/max(w,1e-3));}`, { z: { value: null }, Q: this.ao.uniforms.Q }); }
    this.final = M(TONE + `uniform sampler2D b,ao;uniform float aoOn;uniform float ex,bl,night,dusk,tm,rain;uniform vec2 rs;
float n21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
uniform float sharp,aa; vec3 samp(vec2 v){return min(texture(t,v).rgb,vec3(400.));}
float lm(vec3 c){float l=dot(c,vec3(.3,.6,.1))*ex;return l/(l+.6);}
void main(){vec2 v=u;vec3 c=samp(v);
 vec3 a=samp(v+vec2(px.x,0.)),d=samp(v-vec2(px.x,0.)),e=samp(v+vec2(0.,px.y)),f=samp(v-vec2(0.,px.y)); vec4 L=vec4(.3,.6,.1,0.)*mat4(vec4(a,0.),vec4(d,0.),vec4(e,0.),vec4(f,0.))*ex; L/=L+.6; float lc=lm(c),mx=max(lc,max(max(L.x,L.y),max(L.z,L.w))),mn=min(lc,min(min(L.x,L.y),min(L.z,L.w)));
 if(aa>.5&&mx-mn>max(.035,mx*.10)){ vec2 g=vec2(L.z-L.w,L.y-L.x)+1e-5; g/=max(min(abs(g.x),abs(g.y))*8./1.,max(abs(g.x),abs(g.y))); g*=px; vec3 s1=(samp(v+g*.5)+samp(v-g*.5))*.5; float l1=lm(s1); if(l1>mn-.02&&l1<mx+.02) c=mix(c,s1,.75); } // an edge: average along it, not across
 else if(sharp>0.){ vec3 lo=min(c,min(min(a,d),min(e,f))),hi=max(c,max(max(a,d),max(e,f))); c=clamp(c+(c*4.-a-d-e-f)*sharp,lo,hi); }
 if(aoOn>0.){ float k=texture(ao,v).r; c*=mix(1.,k,aoOn*smoothstep(6.,1.2,dot(c,vec3(.3,.6,.1))*ex)); } c=c*ex+texture(b,v).rgb*bl; vec2 q=u-.5;q.x*=rs.x/rs.y*.8;c*=1.-.42*smoothstep(.25,1.05,length(q)); 
 c=aces(c*1.02); float l=dot(c,vec3(.25,.6,.15)); 
 vec3 sh=mix(mix(vec3(.985,1.,1.02),vec3(.94,.98,1.10),dusk),vec3(.93,.97,1.12),night),hl=mix(vec3(1.02,1.,.975),mix(vec3(1.05,.995,.93),vec3(1.03,.99,1.0),night),max(dusk,night)); c*=mix(sh,hl,smoothstep(.05,.75,l)); c=mix(vec3(dot(c,vec3(.25,.6,.15))),c,1.10); c=c+(c*c*(3.-2.*c)-c)*.10;
 c=srgb(clamp(c,0.,1.)); c+=(n21(gl_FragCoord.xy+fract(tm)*97.)-.5)*(.012+.010*night); o=vec4(c,1.);}`, { b: { value: null }, ao: { value: null }, aoOn: { value: 0 }, ex: U.uExposure, bl: { value: .5 }, night: U.uNight, dusk: { value: 0 }, tm: U.uTime, rain: U.uRain, rs: U.uRes, sharp: { value: 0 }, aa: { value: 1 } });
    this.w = this.h = 0; this.fmt = small(r) ? { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat } : { type: THREE.HalfFloatType, format: THREE.RGBAFormat };
  }
  size(w, h) {
    w = Math.max(16, w | 0); h = Math.max(16, h | 0); if (w === this.w && h === this.h) return; this.w = w; this.h = h; this.main?.dispose(); this.pyr?.forEach(p => p.dispose());
    this.main = new THREE.WebGLRenderTarget(w, h, { ...this.fmt, samples: this.q.msaa, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
    this.occ?.forEach(p => p.dispose()); this.occ = null; if (this.ao) { this.main.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); this.occ = [0, 1].map(() => new THREE.WebGLRenderTarget(w >> 1, h >> 1, { type: THREE.UnsignedByteType, format: THREE.RedFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })); }
    this.pyr = []; const q4 = this.q.mp < 2 ? 1 : 0; let a = w >> q4, b = h >> q4; for (let i = 0; i < this.q.bloom; i++) // glow starts at a quarter of the size on lighter settings
      { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); this.pyr.push(new THREE.WebGLRenderTarget(a, b, { ...this.fmt, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })); }
  }
  occlude() { const D = this.main.depthTexture, [a, b] = this.occ; this.ao.uniforms.t.value = D; this.ao.uniforms.px.value.set(1 / this.w, 1 / this.h); this.mesh.material = this.ao; this.r.setRenderTarget(a); this.r.render(this.scene, this.cam); this.aoB.uniforms.z.value = D; this.pass(this.aoB, a, b); }
  pass(m, src, dst) { m.uniforms.t.value = src.texture; m.uniforms.px.value.set(1 / src.width, 1 / src.height); this.mesh.material = m; this.r.setRenderTarget(dst); this.r.render(this.scene, this.cam); }
  finish(target, sunY, cam) {
    const r = this.r, ac = r.autoClear, P = this.pyr; r.autoClear = false; let src = this.main;
    const gl = r.getContext(), ao = this.occ && cam; if (ao) { const m = cam.projectionMatrix.elements, A = this.ao.uniforms; A.P.value.set(m[0], m[5], m[8], m[9]); A.Q.value.set(m[10], m[14]); this.occlude(); } this.final.uniforms.aoOn.value = ao ? .9 : 0; this.final.uniforms.ao.value = ao ? this.occ[1].texture : null;
    if (!this.q.msaa) { r.setRenderTarget(this.main); gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]); } // depth is not needed again: a tile-based chip need not write it to memory
    if (this.q.bloom) { for (let i = 0; i < P.length; i++) { this.down.uniforms.first.value = i ? 0 : 1; this.pass(this.down, src, P[i]); src = P[i]; } for (let i = P.length - 1; i > 0; i--) { this.up.uniforms.k.value = .92; this.pass(this.up, P[i], P[i - 1]); } }
    this.final.uniforms.b.value = P[0]?.texture || null; this.final.uniforms.sharp.value = this.q.sharp ? .10 : 0; this.final.uniforms.aa.value = this.q.msaa ? 0 : 1; this.final.uniforms.bl.value = this.q.bloom ? .055 + .035 * U.uNight.value : 0; this.final.uniforms.dusk.value = Math.max(0, 1 - Math.abs(sunY - .08) / .28); this.pass(this.final, this.main, target); r.autoClear = ac;
  }
}
