// Sky: single-scattering atmosphere baked to a small table each time the sun moves, slab-marched cumulus, stars, moon, weather.
import * as THREE from 'three';
import { U, COMMON, material } from './glsl.js';

const E0 = 17; // sun strength, tuned so that a white wall at noon is ~2.5
const BR = [5.8e-3, 13.5e-3, 33.1e-3], BM = 5.0e-3, OZ = [.65e-3, 1.88e-3, .085e-3], RG = 6371, RT = 6451;
const ATM = /* glsl */`
const vec3 BR=vec3(5.8e-3,13.5e-3,33.1e-3),OZ=vec3(.65e-3,1.88e-3,.085e-3); const float BM=5.0e-3,RG=6371.,RT=6451.;
float exitD(vec3 o,vec3 d,float r){float b=dot(o,d),c=(length(o)-r)*(length(o)+r),q=b*b-c;return q<0.?-1.:-b+sqrt(q);}
vec3 dens(float h){return vec3(exp(-h/8.),exp(-h/1.2),max(0.,1.-abs(h-25.)/15.));}
vec3 trans(vec3 o,vec3 s){ float b=dot(o,s),q=b*b-(length(o)-RG)*(length(o)+RG); if(b<0.&&q>0.) return vec3(0.); float L=exitD(o,s,RT); vec3 a=vec3(0.); for(int i=0;i<8;i++){float f0=float(i)/8.,f1=float(i+1)/8.;f0*=f0;f1*=f1;float m=(f0+f1)*.5*L;a+=dens(length(o+s*m)-RG)*(f1-f0)*L;} return exp(-(BR*a.x+BM*1.1*a.y+OZ*a.z)); }
vec3 scatter(vec3 d,vec3 s){
  vec3 o=vec3(0.,RG+.05,0.); float b=dot(o,d),q=b*b-(length(o)-RG)*(length(o)+RG),L=exitD(o,d,RT); if(b<0.&&q>0.) L=-b-sqrt(q);
  float mu=dot(d,s),pr=.0597*(1.+mu*mu),g=.76,pm=.1194*(1.-g*g)*(1.+mu*mu)/((2.+g*g)*pow(1.+g*g-2.*g*mu,1.5));
  vec3 a=vec3(0.),r=vec3(0.),ms=vec3(0.);
  for(int i=0;i<20;i++){float f0=float(i)/20.,f1=float(i+1)/20.;f0*=f0;f1*=f1;float m=(f0+f1)*.5*L,dt=(f1-f0)*L;vec3 p=o+d*m,n=dens(length(p)-RG)*dt;a+=n;vec3 T=exp(-(BR*a.x+BM*1.1*a.y+OZ*a.z));vec3 S=trans(p,s);r+=T*S*(BR*n.x*pr+BM*n.y*pm);ms+=T*(BR*n.x+BM*n.y)*(S*.9+trans(p,vec3(0.,1.,0.))*smoothstep(-.16,.1,s.y)*.25)*.030;}
  return r+ms;
}`;
// The same integral in JS for the few values the CPU needs (light colours).
const dens = h => [Math.exp(-h / 8), Math.exp(-h / 1.2), Math.max(0, 1 - Math.abs(h - 25) / 15)];
const exitD = (o, d, r) => { const b = o[0] * d[0] + o[1] * d[1] + o[2] * d[2], q = b * b - (o[0] ** 2 + o[1] ** 2 + o[2] ** 2) + r * r; return q < 0 ? -1 : -b + Math.sqrt(q); };
const at = (o, d, m) => [o[0] + d[0] * m, o[1] + d[1] * m, o[2] + d[2] * m], len = p => Math.hypot(p[0], p[1], p[2]);
const ext = a => [0, 1, 2].map(k => Math.exp(-(BR[k] * a[0] + BM * 1.1 * a[1] + OZ[k] * a[2])));
function trans(o, s) { const b = o[0] * s[0] + o[1] * s[1] + o[2] * s[2], q = b * b - len(o) ** 2 + RG * RG; if (b < 0 && q > 0) return [0, 0, 0]; const L = exitD(o, s, RT), a = [0, 0, 0]; for (let i = 0; i < 8; i++) { const f0 = (i / 8) ** 2, f1 = ((i + 1) / 8) ** 2, n = dens(len(at(o, s, (f0 + f1) / 2 * L)) - RG); for (let k = 0; k < 3; k++) a[k] += n[k] * (f1 - f0) * L; } return ext(a); }
function scatter(d, s) {
  const o = [0, RG + .05, 0], b = o[1] * d[1], q = b * b - o[1] ** 2 + RG * RG; let L = exitD(o, d, RT); if (b < 0 && q > 0) L = -b - Math.sqrt(q);
  const mu = d[0] * s[0] + d[1] * s[1] + d[2] * s[2], pr = .0597 * (1 + mu * mu), g = .76, pm = .1194 * (1 - g * g) * (1 + mu * mu) / ((2 + g * g) * (1 + g * g - 2 * g * mu) ** 1.5), a = [0, 0, 0], r = [0, 0, 0], w0 = Math.max(0, Math.min(1, (s[1] + .16) / .26)), w = w0 * w0 * (3 - 2 * w0) * .25;
  for (let i = 0; i < 20; i++) { const f0 = (i / 20) ** 2, f1 = ((i + 1) / 20) ** 2, m = (f0 + f1) / 2 * L, dt = (f1 - f0) * L, p = at(o, d, m), n = dens(len(p) - RG); for (let k = 0; k < 3; k++) a[k] += n[k] * dt; const S = trans(p, s), Z = trans(p, [0, 1, 0]), T = ext(a); for (let k = 0; k < 3; k++) r[k] += T[k] * dt * (S[k] * (BR[k] * n[0] * pr + BM * n[1] * pm) + (BR[k] * n[0] + BM * n[1]) * (S[k] * .9 + Z[k] * w) * .030); }
  return r;
}
const NIGHT = /* glsl */`
vec3 finish(vec3 c,vec3 d){ // moonlit night floor, city glow, overcast
  float h=max(d.y,0.); c*=${E0}.; float m=max(dot(d,uMoonDir),0.);
  c+=vec3(.0045,.0085,.021)*(.6+.4*h)*(1.+2.*pow(m,8.))+uNight*mix(vec3(.046,.027,.022),vec3(.0035,.0045,.011),pow(clamp(h*1.5,0.,1.),.42))*.75;
  float l=dot(c,vec3(.25,.55,.2)); vec3 g=vec3(.82,.92,1.04)*l*(.42+.35*h)*1.05; return mix(c,g,uOvercast*.92)*(1.-.35*uOvercast)+uFlash*vec3(.25,.3,.45);
}`;
export const WEATHER = {
  clear: { cover: .13, over: 0, rain: 0, wet: 0, fog: 1, wind: .6 }, cloudy: { cover: .72, over: .45, rain: 0, wet: 0, fog: 1.5, wind: 1 },
  rain: { cover: 1, over: .85, rain: .65, wet: 1, fog: 4.2, wind: 1.5 }, storm: { cover: 1, over: 1, rain: 1, wet: 1, fog: 6, wind: 3 }, fog: { cover: .8, over: .75, rain: 0, wet: .25, fog: 14, wind: .3 },
};
export class Sky {
  constructor(renderer, scene, q) {
    this.r = renderer; this.cur = { ...WEATHER.clear }; this.to = WEATHER.clear; this.name = 'clear'; this.time = 17.6 * 3600; this.lastSun = new THREE.Vector3(9, 9, 9); this.flashT = 0; this.lastOver = -1;
    this.rt = new THREE.WebGLRenderTarget(96, 64, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    U.uSkyLUT.value = this.rt.texture;
    const tri = this.tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.lutMat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms: { ...U, uSkyLUT: { value: null } }, vertexShader: 'in vec3 position;out vec2 vU;void main(){vU=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: COMMON + ATM + NIGHT + `in vec2 vU;out vec4 oC;void main(){float a=clamp((vU.x-.008)/.984,0.,1.)*3.14159265,e=vU.y*2.-1.;e=sign(e)*e*e*1.5707963;vec3 s=normalize(vec3(length(uTrueSun.xz),uTrueSun.y,0.));vec3 d=vec3(cos(e)*cos(a),max(sin(e),-.02),cos(e)*sin(a));float az=atan(uTrueSun.z,uTrueSun.x)+a;vec3 dw=vec3(cos(e)*cos(az),d.y,cos(e)*sin(az));oC=vec4(finish(scatter(normalize(d),s),dw),1.);}` });
    this.lutScene = new THREE.Scene(); const m = new THREE.Mesh(tri, this.lutMat); m.frustumCulled = false; this.lutScene.add(m); this.cam = new THREE.Camera();
    this.inv = { value: new THREE.Matrix4() };
    // clouds live in a hemispherical map that is redrawn a strip at a time and cross-faded, so the march can be long and the screen stays clean
    this.q = q; const CN = this.cn = q.clouds; this.cl = [0, 1, 2].map(() => new THREE.WebGLRenderTarget(CN, CN, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })); this.cl0 = { value: this.cl[0].texture }; this.cl1 = { value: this.cl[1].texture }; this.clk = { value: 1 }; this.strip = 0; this.stale = 3; this.steps = { value: q.march }; this.beat = 0; this.ct = { value: new THREE.Vector4() }; this.drift = [0, 0]; this.latch = () => this.ct.value.set(this.drift[0], this.drift[1], this.cur.cover, this.cur.over);
    this.cloudMat = material('clouds', 'in vec3 position;out vec2 vN;void main(){vN=position.xy;gl_Position=vec4(position.xy,0.,1.);}', /* glsl */`
in vec2 vN; uniform vec4 uCT; uniform float uSteps;
float cl(vec2 p){ float a=nz(p*.045).r,b=nz(p*.17+.37).a,e=nz(p*.61+.11).r; return a*.68+b*.24+e*.08; }
float cl2(vec2 p){ return nz(p*.045).r*.68+nz(p*.17+.37).a*.24+.04; }
void main(){ float r2=dot(vN,vN); if(r2>1.02){ oC=vec4(0.); return; } vec3 d=normalize(vec3(2.*vN.x,max(1.-r2,.004),2.*vN.y)); float sd=dot(d,uTrueSun); vec3 c=skyL(d); vec3 cc=vec3(0.); float T=1.;
    float inv=1./d.y; vec2 w0=uCT.xy; float jit=.25+.5*ign(gl_FragCoord.xy);
    float cov=.66-uCT.z*.42; vec2 sdir=normalize(uSunDir.xz+1e-4); float lowsun=1.-smoothstep(.0,.5,uSunDir.y);
    vec3 li=uSunCol*mix(.92,.12,uNight)+uNight*vec3(.004,.005,.008), am=(uAmbSky*.62+uAmbHor*.30)*mix(1.,.45,uNight)+uGlow*.35;
    float dt=28./uSteps; for(int i=0;i<28;i++){ if(float(i)>=uSteps) break;
      float h=(float(i)+jit)/uSteps; float t=(1.15+h*.75)*inv; if(t>30.) break; vec2 p=d.xz*t+w0;
      float dn=cl(p*1.1)-cov-h*h*.20-smoothstep(.12,.0,h)*.05;
      if(dn>0.){ float dd=clamp(dn*9.,0.,1.); dd*=.45+1.1*nz(p*.9+h*.4).a; float s2=clamp((cl2(p*1.1+sdir*.16)-cov-h*h*.2)*7.,0.,1.)*.6+clamp((cl2(p*1.1+sdir*.07)-cov-h*h*.2)*8.,0.,1.)*.4;
        float shade=exp(-s2*2.0-(1.-h)*1.1*(1.-lowsun)); float a=1.-exp(-dd*.95*dt);
        float ph=.62+1.7*pow(max(sd,0.),6.); vec3 col=li*(shade*ph+.12)+am*(.55+.45*h); col*=1.-.55*uCT.w; float fa=exp(-max(t-3.,0.)*.075); col=mix(c,col,fa); cc+=T*a*col; T*=1.-a; if(T<.02) break; }
    } oC=vec4(cc,1.-T); }`, { depthTest: false, depthWrite: false, uniforms: { uCT: this.ct, uSteps: this.steps } }); this.cloudScene = new THREE.Scene(); const cm = new THREE.Mesh(tri, this.cloudMat); cm.frustumCulled = false; this.cloudScene.add(cm);
    this.mat = material('sky', `in vec3 position;out vec2 vN;void main(){vN=position.xy;gl_Position=vec4(position.xy,1.,1.);}`, /* glsl */`
in vec2 vN; uniform mat4 uInv;
uniform sampler2D uCl0,uCl1; uniform float uClK;
void main(){
  vec4 w=uInv*vec4(vN,1.,1.); vec3 d=normalize(w.xyz/w.w-uEye); vec3 c=skyL(vec3(d.x,max(d.y,.002),d.z)); float day=1.-uNight;
  if(uNight>.02&&d.y>0.){ vec3 a=abs(d); vec2 q=a.y>max(a.x,a.z)?d.xz/d.y:a.x>a.z?d.yz/d.x:d.xy/d.z; q=q*70.+sign(d.x+d.z*2.)*31.; vec2 i=floor(q); vec3 h=h23(i); float tw=.7+.3*sin(uTime*(1.+h.x*4.)+h.y*30.); float s=smoothstep(.11,.0,length(fract(q)-.2-.6*h.xy))*pow(h.z,14.)*tw; c+=s*mix(vec3(.8,.9,1.2),vec3(1.2,.95,.8),h.x)*uNight*1.1*smoothstep(0.,.25,d.y)*(1.-uOvercast); }
  float md=dot(d,uMoonDir); if(md>.9995){ float r=sqrt(max(0.,1.-md))/sqrt(1.-.99988); float disc=smoothstep(1.,.94,r); c+=disc*vec3(.9,.92,.85)*(.55+.45*nz(d.xy*7.).r)*(uNight*.85+.12)*(1.-uOvercast); }
  c+=uNight*(1.-uOvercast)*vec3(.05,.06,.08)*pow(max(md,0.),350.);
  float sd=dot(d,uTrueSun); vec3 sc=uSunCol*day; float up=smoothstep(-.012,.004,d.y);
  float disc=smoothstep(.99990,.99996,sd)*up;
  vec3 cc=vec3(0.); float T=1.;
  if(d.y>.0){ vec2 q=d.xz/(1.+d.y)*.5+.5; vec4 k=mix(textureLod(uCl0,q,0.),textureLod(uCl1,q,0.),uClK); float hz=smoothstep(.012,.06,d.y); cc=k.rgb*hz; T=1.-k.a*hz;
    float inv=1./max(d.y,.01); vec2 w0=uWind*uTime*.012; vec3 li=uSunCol*1.15+uNight*vec3(.02,.022,.03), am=uAmbSky*.8+uAmbHor*.45+uGlow*.9;
    q=d.xz*inv*.05+w0*.02; float ci=nz(q*vec2(1.,2.6)).r*nz(q*3.1+.2).a; float a=smoothstep(.30,.75,ci)*.42*(1.-uOvercast)*smoothstep(.03,.22,d.y); c=mix(c,li*(.55+.8*pow(max(sd,0.),4.))+am*.6,a);
    if(uOvercast>.01){ float over=uOvercast*.9; vec3 deck=c*(.55+.75*nz(d.xz*inv*.05+w0*.03).r); c=mix(c,deck,over*.8); }
  }
  c+=disc*sc*26.*(1.-uOvercast); c=c*T+cc; c+=sc*(.05*pow(max(sd,0.),180.)+.10*pow(max(sd,0.),1800.))*up*(.3+.7*T)*(1.-uOvercast);
  if(d.y<0.){ c=mix(c,uAmbGnd*.6,smoothstep(0.,-.1,d.y)*.4); }
  c*=mix(vec3(1.),vec3(1.42,1.55,1.55),day*(1.-uOvercast)); // three times as light as the street, as a camera sees it (tools/compare/tone.mjs)
  put(c+(ign(gl_FragCoord.xy+7.)-.5)*.0015,1.);
}`, { depthWrite: false, uniforms: { uInv: this.inv, uCl0: this.cl0, uCl1: this.cl1, uClK: this.clk } });
    this.mesh = new THREE.Mesh(tri, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 50; scene.add(this.mesh);
  }
  setWeather(w) { this.name = WEATHER[w] ? w : 'clear'; this.to = WEATHER[this.name]; }
  snap() { this.cur = { ...this.to }; this.stale = 2; }
  /** The graphics context came back empty: bake both tables again at the next frame. */
  restored() { this.lastSun.set(9, 9, 9); this.stale = 2; }
  clouds() { // call once per frame with the light uniforms up to date. The wind moves the clouds slowly: a new map takes 64 strips, one every second or third frame, and is blended in meanwhile
    const r = this.r, N = 64, q = this.q; this.steps.value = q.march; if (q.clouds !== this.cn) { this.cn = q.clouds; for (const t of this.cl) t.setSize(this.cn, this.cn); this.stale = 1; } if (this.stale <= 0 && this.beat++ % q.cloudBeat) return; const old = r.getRenderTarget(), draw = (i, y, h) => { const t = this.cl[i]; t.scissorTest = true; t.scissor.set(0, y, this.cn, h); r.setRenderTarget(t); r.render(this.cloudScene, this.cam); };
    if (this.stale > 0) { this.stale = 0; this.latch(); draw(1, 0, this.cn); this.cl0.value = this.cl[1].texture; this.cl1.value = this.cl[1].texture; this.clk.value = 1; this.strip = 0; r.setRenderTarget(old); return; }
    if (this.strip === 0) this.latch(); const h = this.cn / N; if (this.strip < N) draw(2, this.strip * h, h); this.strip++; this.clk.value = Math.min(1, this.strip / N); if (this.strip >= N) { const [a, b, c] = this.cl; this.cl = [b, c, a]; this.cl0.value = this.cl[0].texture; this.cl1.value = this.cl[1].texture; this.clk.value = 0; this.strip = 0; } r.setRenderTarget(old);
  }
  /** Sun position for Miami in mid spring, solar noon 13:20 local. */
  static sun(sec, out) { const ha = (sec / 3600 - 13.33) * Math.PI / 12, dec = 14 * Math.PI / 180, lat = 25.785 * Math.PI / 180; const e = -Math.cos(dec) * Math.sin(ha), n = Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * Math.cos(ha), u = Math.sin(dec) * Math.sin(lat) + Math.cos(dec) * Math.cos(lat) * Math.cos(ha); return out.set(e, u, -n).normalize(); }
  update(dt) {
    const c = this.cur, k = 1 - Math.exp(-dt / 6), kd = 1 - Math.exp(-dt / 25); for (const n in c) c[n] += (this.to[n] - c[n]) * (n === 'wet' && this.to.wet < c.wet ? kd : k);
    U.uCover.value = c.cover; U.uOvercast.value = c.over; U.uRain.value = c.rain; U.uWet.value = c.wet; U.uFog.value = c.fog; U.uWind.value.set(.93, .37).multiplyScalar(c.wind); this.drift[0] += .93 * c.wind * dt * .012; this.drift[1] += .37 * c.wind * dt * .012; // the cloud map is drawn in strips over many frames: latch() keeps wind and cover the same for all of them
    this.flashT -= dt; this.strike = false; if (this.name === 'storm' && this.flashT < -3 - Math.random() * 9) { this.flashT = .5; this.strike = true; } U.uFlash.value = this.flashT > 0 ? Math.max(0, Math.sin(this.flashT * 38)) * this.flashT * 2.4 : 0;
    const s = Sky.sun(this.time, U.uTrueSun.value), m = U.uMoonDir.value.set(-s.x * .82 + .3, -s.y * .9 + .22, -s.z + .28).normalize(), night = U.uNight.value = 1 - THREE.MathUtils.smoothstep(s.y, -.09, .055);
    this.sunY = s.y; if (this.stT === undefined || Math.abs(this.time - this.stT) > 900) this.stale = 2; this.stT = this.time;
    if (this.lastSun.distanceTo(s) > .0012 || Math.abs(this.lastOver - c.over) > .01 || U.uFlash.value > 0 || this.wasFlash) {
      this.wasFlash = U.uFlash.value > 0; this.lastSun.copy(s); this.lastOver = c.over;
      const sv = [Math.hypot(s.x, s.z), s.y, 0], T = trans([0, RG + .05, 0], sv), fin = (v, h) => { const l = v.map(x => x * E0); l[0] += .0045 + night * .013; l[1] += .0085 + night * .012; l[2] += .019 + night * .013; const L = l[0] * .25 + l[1] * .55 + l[2] * .2, g = [.82, .92, 1.04].map(x => x * L * (.42 + .35 * h) * 1.05), o = c.over * .92; return l.map((x, i) => (x * (1 - o) + g[i] * o) * (1 - .35 * c.over)); };
      const n = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
      const Z = fin(scatter([0, 1, 0], sv), 1), S1 = fin(scatter(n([1, .35, 0]), sv), .3), S2 = fin(scatter(n([-1, .45, 0]), sv), .4), S3 = fin(scatter(n([.1, .5, 1]), sv), .4);
      const sky = [0, 1, 2].map(i => Z[i] * .36 + S1[i] * .2 + S2[i] * .18 + S3[i] * .26), k2 = Math.max(0, s.y);
      U.uAmbSky.value.set(...sky).multiplyScalar(1.12); U.uAmbHor.value.set(...S1).multiplyScalar(.7);
      const si = E0 * .165 * (1 - .93 * c.over) * THREE.MathUtils.smoothstep(s.y, -.035, .03), su = T.map(x => x * si), mo = night * (1 - c.over * .9) * THREE.MathUtils.smoothstep(m.y, .0, .2);
      if (s.y > -.03) { U.uSunDir.value.copy(s); if (U.uSunDir.value.y < .035) { U.uSunDir.value.y = .035; U.uSunDir.value.normalize(); } U.uSunCol.value.set(...su); } else { U.uSunDir.value.copy(m); U.uSunCol.value.set(.030, .040, .062).multiplyScalar(mo * .75); }
      U.uAmbGnd.value.set(sky[0] * .50 + su[0] * k2 * .24, sky[1] * .47 + su[1] * k2 * .215, sky[2] * .40 + su[2] * k2 * .17);
      U.uGlow.value.set(.026, .017, .013).multiplyScalar(night);
      const lum = v => v[0] * .25 + v[1] * .6 + v[2] * .15, key = this.key = lum(su) * Math.max(.18, Math.sqrt(k2)) + lum(sky) * 1.25;
      U.uExposure.value = Math.min(7.5, 1.58 * (.72 + .28 * THREE.MathUtils.smoothstep(Math.abs(s.y - .02), 0, .25)) / Math.pow(key + .012, .80));
      const old = this.r.getRenderTarget(); this.r.setRenderTarget(this.rt); this.r.render(this.lutScene, this.cam); this.r.setRenderTarget(old);
    }
  }
}
