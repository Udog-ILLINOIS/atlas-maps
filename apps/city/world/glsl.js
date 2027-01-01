// Shared uniforms and GLSL for every material in the world: one light model, one sky, one fog, so nothing looks pasted in.
import * as THREE from 'three';

const v3 = (x = 0, y = 0, z = 0) => ({ value: new THREE.Vector3(x, y, z) }), f = v => ({ value: v });
export const U = {
  uSunDir: v3(0, 1, 0), uSunCol: v3(1, 1, 1), uTrueSun: v3(0, 1, 0), uMoonDir: v3(0, -1, 0), uAmbSky: v3(), uAmbGnd: v3(), uAmbHor: v3(), uGlow: v3(),
  uTime: f(0), uNight: f(0), uWet: f(0), uRain: f(0), uFog: f(1), uCover: f(.35), uOvercast: f(0), uFlash: f(0), uWind: { value: new THREE.Vector2(1, .3) },
  uSkyLUT: f(null), uNoise: f(null), uLight: f(null), uLightX: { value: new THREE.Vector4(0, 0, 1 / 320, 0) }, uSigns: f(null), uTint: f(null), uTintX: { value: new THREE.Vector4() }, uWide: f(null), uWideX: { value: new THREE.Vector4() },
  uShadow0: f(null), uShadow1: f(null), uShM0: { value: new THREE.Matrix4() }, uShM1: { value: new THREE.Matrix4() }, uShadowOn: f(1), uShPar: { value: new THREE.Vector4(1 / 2048, 1 / 2048, 1, 1) }, // texel near, texel wide, taps, near map in use
  uMask: f(null), uMaskX: { value: new THREE.Vector4() }, uMaskOn: f(1), uAir: f(null), uAirX: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uAirT: { value: Array.from({ length: 32 }, () => new THREE.Vector3(-99, -99, 0)) }, uGndY: f(0), uSea: f(null), uSeaX: { value: new THREE.Vector4() }, uSeaClamp: f(0),
  uPlanar: f(null), uPlanarOn: f(0), uPlM: { value: new THREE.Matrix4() }, uRes: { value: new THREE.Vector2(1, 1) }, uExposure: f(1), uTone: f(1), uEye: v3(), uDetail: f(1),
};

export const TONE = /* glsl */`
vec3 aces(vec3 c){ // Hill fit of the ACES reference transform
  c=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*c;
  vec3 a=c*(c+.0245786)-.000090537,b=c*(.983729*c+.4329510)+.238081; c=a/b;
  return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*c,0.,1.);
}
vec3 srgb(vec3 c){return mix(c*12.92,1.055*pow(max(c,vec3(0.)),vec3(1./2.4))-.055,step(.0031308,c));}
`;
export const COMMON = /* glsl */`
precision highp float; precision highp int; precision highp sampler2DShadow;
uniform vec3 uSunDir,uSunCol,uTrueSun,uMoonDir,uAmbSky,uAmbGnd,uAmbHor,uGlow,uEye;
uniform float uTime,uNight,uWet,uRain,uFog,uCover,uOvercast,uFlash,uMaskOn,uPlanarOn,uExposure,uTone,uShadowOn,uDetail;
uniform float uSeaClamp; uniform vec2 uWind,uRes; uniform vec4 uLightX,uMaskX,uSeaX,uShPar;
uniform sampler2D uSkyLUT,uNoise,uLight,uMask,uSea,uPlanar,uSigns,uTint,uWide; uniform vec4 uTintX,uWideX; uniform float uGndY;
float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec3 h23(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yxz+33.33);return fract((q.xxy+q.yzz)*q.zyx);}
vec4 nz(vec2 p){return texture(uNoise,p);}
`;
export const LIT = COMMON + /* glsl */`
uniform sampler2DShadow uShadow0,uShadow1; uniform mat4 uShM0,uShM1,uPlM;
out vec4 oC;
${TONE}
float bayer(vec2 p){ivec2 i=ivec2(p)&3;const float m[16]=float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);return (m[i.x+i.y*4]+.5)/16.;}
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
vec3 skyL(vec3 d){ // sky-view table: azimuth from the sun, square-root elevation
  float c=clamp(dot(normalize(d.xz+vec2(1e-5,0.)),normalize(uTrueSun.xz+vec2(1e-5,0.))),-1.,1.);
  float e=asin(clamp(d.y,-1.,1.))/1.5707963; return textureLod(uSkyLUT,vec2(acos(c)/3.14159265*.984+.008,.5+.5*sign(e)*sqrt(abs(e))),0.).rgb;
}
float shTap(sampler2DShadow m,vec3 p,float r){
  if(uShPar.z<1.5) return texture(m,p); // one filtered tap is already four samples
  float rot=.4+.35*ign(gl_FragCoord.xy),s=0. /* each tap is already a blend of four texels: turning them all the way round per pixel only drew a hatch over the soft edge */,c=cos(rot),n=sin(rot); mat2 R=mat2(c,n,-n,c); int k1=int(uShPar.z);
  const vec2 k[6]=vec2[6](vec2(-.33,.75),vec2(.72,.42),vec2(.1,-.25),vec2(-.82,-.12),vec2(.62,-.72),vec2(-.35,-.88));
  for(int i=0;i<6;i++){ if(i>=k1) break; s+=texture(m,vec3(p.xy+R*k[i]*r,p.z)); } return s/float(k1);
}
float shadow(vec3 P,vec3 N){
  if(uShadowOn<.5) return 1.; vec3 q; vec2 a;
#ifndef LITE
  if(uShPar.w>.5){ q=(uShM0*vec4(P+N*.085,1.)).xyz; q.z-=.00035; a=abs(q.xy-.5); if(max(a.x,a.y)<.49&&q.z<1.) return shTap(uShadow0,q,uShPar.x*(uShPar.z>2.5?1.6:.8)); }
#endif
  q=(uShM1*vec4(P+N*.55,1.)).xyz; q.z-=.0003; a=abs(q.xy-.5); float m=max(a.x,a.y); if(m>.5||q.z>1.) return 1.;
#ifdef LITE
  return mix(texture(uShadow1,q),1.,smoothstep(.42,.5,m));
#else
  return mix(shTap(uShadow1,q,uShPar.y*(uShPar.z>2.5?2.1:1.1)),1.,smoothstep(.42,.5,m));
#endif
}
float cloudShade(vec3 P){ vec2 c=(P.xz+uSunDir.xz/max(uSunDir.y,.15)*900.)*.00016+uWind*uTime*.00022; vec4 n=nz(c*1.4); float d=n.r*.65+n.a*.35; return mix(1.,.55,smoothstep(.62-uCover*.32,.80-uCover*.25,d)*(1.-uOvercast)); }
vec3 localLight(vec3 P){ if(uLightX.w<=0.) return vec3(0.); vec2 q=(P.xz-uLightX.xy)*uLightX.z+.5; vec2 e=smoothstep(vec2(0.),vec2(.06),q)*smoothstep(vec2(1.),vec2(.94),q); return textureLod(uLight,q,0.).rgb*uLightX.w*e.x*e.y*exp(-max(P.y-uGndY-4.5,0.)*.22); }
vec3 envR(vec3 R,float rough){ // sky, plus a dark town line below the horizon so mirrors have something to mirror
  vec3 s=skyL(vec3(R.x,max(R.y,.015),R.z));
#ifdef LITE
  return mix(s,uAmbHor*.30+uAmbGnd*.25+uNight*vec3(.05,.035,.03)*.2,smoothstep(.13+rough*.2,.09-rough*.2,R.y));
#endif
  float az=atan(R.z,R.x)*9.; float sil=.05+.13*h11(floor(az))*step(.35,h11(floor(az)+7.)); 
  vec3 town=uAmbHor*.30+uAmbGnd*.25+uNight*vec3(.05,.035,.03)*(.15+.5*step(.80,h21(floor(vec2(az*34.,R.y*210.)))))*(1.-rough);
  float k=smoothstep(sil+.02+rough*.2,sil-.02-rough*.2,R.y); return mix(s,mix(town,uAmbGnd*.55,smoothstep(.0,-.12,R.y)),k);
}
vec3 fogIt(vec3 c,vec3 P){
  vec3 v=P-uEye; float d=length(v); vec3 r=v/max(d,1e-3); float hy=(uEye.y+P.y)*.5; 
  float k=uFog*(.000042+.000085*exp(-max(hy,0.)*.012)); float t=1.-exp(-d*k-max(uFog-3.,0.)*d*.00022); if(t<.006) return c; // the first fifty metres on a clear day
  vec3 s=skyL(normalize(vec3(r.x,max(abs(r.y)*.5,.035),r.z))); s+=uGlow*exp(-max(P.y,0.)*.01);
  return mix(c,s,clamp(t,0.,1.));
}
vec3 planar(vec3 P,vec2 off,float lod,out float ok){ vec4 c=uPlM*vec4(P,1.); vec2 q=c.xy/c.w*.5+.5; ok=uPlanarOn*step(0.,c.w)*step(abs(q.x-.5),.5)*step(abs(q.y-.5),.5); return textureLod(uPlanar,clamp(q+off,.002,.998),lod).rgb; }
float lampOn(){ return clamp(uNight*1.4+uOvercast*.55,0.,1.); }
void put(vec3 c,float a){ if(uTone>.5) c=srgb(aces(c*uExposure)); oC=vec4(c,a);
#ifdef COUNT
oC=COUNT;
#endif
}
float ggx(vec3 N,vec3 H,float r){ float a=r*r,n=max(dot(N,H),0.),d=n*n*(a*a-1.)+1.; return a*a/(3.1416*d*d); }
// Direct sun/moon + hemisphere + street-light map. ao darkens only the ambient part.
vec3 lit(vec3 alb,vec3 N,vec3 P,float rough,float spec,float ao,float sh){
  vec3 V=normalize(uEye-P); float nl=max(dot(N,uSunDir),0.); vec3 sun=uSunCol*nl*sh;
  vec3 amb=mix(uAmbGnd,uAmbSky,N.y*.5+.5); amb=mix(vec3(dot(amb,vec3(.3,.55,.15))),amb,.50)*1.34+uSunCol*vec3(1.,.90,.76)*(.050-.018*N.y); /* sunlit walls and pavement across the street light the shade: it is not as blue as the sky */ vec2 sh2=normalize(uTrueSun.xz+1e-4); amb+=uAmbHor*.35*max(0.,dot(N.xz,sh2));
  vec3 loc=localLight(P)*(.72+.28*N.y);
  vec3 c=alb*(sun+amb*ao+loc+uFlash*vec3(.8,.9,1.2)*(.4+.6*max(N.y,0.)));
  if(spec>0.){ vec3 H=normalize(V+uSunDir); float F=spec+(1.-spec)*pow(1.-max(dot(V,H),0.),5.); c+=uSunCol*nl*sh*min(ggx(N,H,max(rough,.08)),30.)*F*.8; }
  return c;
}
vec3 mirror(vec3 N,vec3 P,float rough,float f0,float occ){ vec3 V=normalize(uEye-P); float F=f0+(1.-f0)*pow(1.-clamp(dot(N,V),0.,1.),5.); return envR(reflect(-V,N),rough)*F*(1.-rough*.6)*occ; }
`;

const at0 = o => { const m = new THREE.RawShaderMaterial(o); m.index0AttributeName = 'position'; return m; }; // a missing attribute must not land in slot 0
/** defines: LITE = the cheap variant for things far away or slow machines (one shadow tap, no rooms behind the glass, few textures); CUT = may leave pixels out. A shader that can leave pixels out
    makes the graphics chip shade what is hidden behind other things too, so only meshes that need it use CUT. */
export function material(name, vs, fs, { defines = {}, uniforms = {}, ...o } = {}) {
  return at0({ name, glslVersion: THREE.GLSL3, vertexShader: COMMON + 'uniform mat4 projectionMatrix,viewMatrix,modelMatrix;\n' + vs, fragmentShader: LIT + fs, uniforms: Object.assign({}, U, uniforms), defines, ...o });
}
/** Depth-only twin for the shadow pass. */
export function depthMaterial(name, vs, { fs = 'void main(){o=vec4(1.);}', defines = {}, uniforms = {}, side = THREE.FrontSide } = {}) {
  return at0({ name: name + '-shadow', glslVersion: THREE.GLSL3, vertexShader: COMMON + 'uniform mat4 projectionMatrix,viewMatrix,modelMatrix;\n' + vs, fragmentShader: 'precision highp float;out vec4 o;uniform highp sampler2D uNoise;\n' + fs, uniforms: Object.assign({}, U, uniforms), defines: { SHADOW: 1, ...defines }, side, colorWrite: false });
}

/** Tiling noise: R fbm, G fine grain, B cellular edges, A second fbm. Made once at start-up. */
export function* noiseTextureG(n = 256) {
  const rnd = new Float32Array(n * n * 2 + 6000); let s = 1234567; for (let i = 0; i < rnd.length; i++) { s = Math.imul(s ^ s >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; rnd[i] = ((s ^ s >>> 13) >>> 0) / 4294967296; }
  const fb = function* (ch) {
    const o = new Float32Array(n * n); let amp = .5;
    for (let c = 4; c <= 128; c *= 2, amp *= .55) { yield;
      const off = ch * 40000 + c * 31, g = (i, j) => rnd[off + (j % c) * c + (i % c)];
      for (let y = 0; y < n; y++) { const v = y * c / n, j = v | 0, t = v - j, b = t * t * (3 - 2 * t); for (let x = 0; x < n; x++) { const u = x * c / n, i = u | 0, r = u - i, a = r * r * (3 - 2 * r); o[y * n + x] += amp * ((g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b); } }
    }
    let lo = 1e9, hi = -1e9; for (const v of o) { if (v < lo) lo = v; if (v > hi) hi = v; } return o.map(v => (v - lo) / (hi - lo));
  };
  const a = yield* fb(0), b = yield* fb(1), px = new Uint8Array(n * n * 4), C = 12;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { if (!x && !(y & 15)) yield;
    const u = x * C / n, v = y * C / n; let d1 = 9, d2 = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const ci = (u | 0) + i, cj = (v | 0) + j, k = ((cj + C) % C) * C + (ci + C) % C, dx = ci + rnd[k * 2 + 5000] - u, dy = cj + rnd[k * 2 + 5001] - v, d = Math.sqrt(dx * dx + dy * dy); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
    const i = (y * n + x) * 4; px[i] = a[y * n + x] * 255; px[i + 1] = rnd[y * n + x + 77] * 255; px[i + 2] = Math.min(255, (d2 - d1) * 420); px[i + 3] = b[y * n + x] * 255;
  }
  const t = new THREE.DataTexture(px, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
