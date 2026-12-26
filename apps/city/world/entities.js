// Everything that moves: vehicles, people, helicopter, police blocks, pickups, tracers, smoke and fire. Instanced per model.
import * as THREE from 'three';
import { Kit } from './props.js';
import { U, material, depthMaterial } from './glsl.js';
import { MODELS, VF } from './vehicles.js';
import { body, pose, skin, HF, NB, NP, I } from './people.js';

const V_CAR = /* glsl */`
in vec3 position; in vec4 aN,aC; in vec2 aUV; in vec4 iA,iB,iC,iD; // iA xyz heading | iB pitch roll state wreck | iC dents f r b l | iD rgb seed
out vec3 vP; flat out int vFl;
#ifndef SHADOW
out vec3 vN,vC,vL; out vec2 vUV; flat out vec4 vI; flat out vec4 vPt; out float vDent;
#endif
uniform vec2 uHL; // half width and length of this model
void main(){
  vec3 p=position,n=aN.xyz; vec3 q=p/vec3(uHL.x,1.,uHL.y);
  float d=iC.x*smoothstep(.45,1.,-q.z)+iC.z*smoothstep(.45,1.,q.z)+iC.y*smoothstep(.55,1.,q.x)*(1.-q.z*q.z)+iC.w*smoothstep(.55,1.,-q.x)*(1.-q.z*q.z);
  vec4 z=textureLod(uNoise,p.xz*.23+p.y*.31+iD.a,0.); vec3 sh=vec3((z.r-.5)*.20,(z.a-.45)*.16,(z.g-.5)*.05); p+=d*(sh-vec3(q.x*.07,0.,q.z*.24)*(.4+z.r)); 
  float sr=sin(iB.y),cr=cos(iB.y),sp=sin(iB.x),cp=cos(iB.x); p.xy=mat2(cr,-sr,sr,cr)*p.xy; n.xy=mat2(cr,-sr,sr,cr)*n.xy; p.yz=mat2(cp,sp,-sp,cp)*p.yz; n.yz=mat2(cp,sp,-sp,cp)*n.yz;
  float s=sin(iA.w),c=cos(iA.w); vec3 w=vec3(p.x*c-p.z*s,p.y,p.x*s+p.z*c)+iA.xyz; vP=w; vFl=int(aC.a+.5); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
#ifndef SHADOW
  vN=vec3(n.x*c-n.z*s,n.y,n.x*s+n.z*c); vC=pow(aC.rgb/255.,vec3(2.2)); vL=position; vUV=aUV; vI=iB; vPt=iD; vDent=d*z.r*2.;
#endif
}`;
const F_CAR = /* glsl */`
in vec3 vP,vN,vC,vL; in vec2 vUV; flat in int vFl; flat in vec4 vI,vPt; in float vDent;
bool bit(int b){ return (int(vI.z+.5)&b)!=0; }
void main(){
  vec3 N=normalize(vN),P=vP,V=normalize(uEye-P); if(!gl_FrontFacing) N=-N; float iE=1./uExposure,wr=vI.w,on=lampOn(); vec3 c=vC; float rough=.6,spec=.04; vec3 em=vec3(0.); float ao=mix(.42,1.,smoothstep(.12,.75,vL.y));
  float sh=shadow(P,N)*cloudShade(P); int f=vFl;
  if(f==1||f==12){ c=(f==1?vPt.rgb:vC); 
#ifdef LITE
#define FL .5
    vec4 z=vec4(.5);
#else
#define FL nz(vL.xz*31.+vL.y*17.).g
    vec4 z=nz(vL.xz*1.7+vL.y);
#endif
    float dirt=smoothstep(.75,.2,vL.y)*(.30+.25*z.r); c=mix(c,vec3(.10,.09,.075),dirt*.55); float scr=smoothstep(.25,.7,vDent*(.5+z.g)); c=mix(c,vec3(.16,.155,.15),scr*.8); c=mix(c,vec3(.018,.016,.015)*(.6+z.r),wr);
    float fl=FL; float cc=(1.-scr*.8)*(1.-wr*.97)*(1.-dirt*.6); vec3 R=reflect(-V,N); float F=.045+.955*pow(1.-max(dot(N,V),0.),5.); em=envR(R,.04)*F*cc*mix(.55,1.,smoothstep(.2,.9,vL.y))+localLight(P+R*3.)*F*1.6*cc; 
    vec3 H=normalize(V+uSunDir); float nh=max(dot(N,H),0.); em+=uSunCol*sh*step(0.,dot(N,uSunDir))*(min(ggx(N,H,.11),60.)*.05+c*pow(nh,24.)*(.5+fl*.7)*.9)*cc; rough=.4; spec=0.; if(uRain>.05){ float dr=nz(vL.xz*3.1+vec2(0.,vL.y*2.)).g; em+=uAmbSky*.25*step(.93,dr)*uRain; } }
  else if(f==2){ c=vec3(.012,.016,.019); vec3 R=reflect(-V,N); float F=.075+.925*pow(1.-max(dot(N,V),0.),5.); float cr=smoothstep(.45,.6,nz(vL.zy*1.6+vPt.a).b)*step(.8,wr+vDent); em=envR(R,.02)*F*(1.-wr)+vec3(.12)*cr+localLight(P)*.05; vec3 H=normalize(V+uSunDir); em+=uSunCol*sh*min(ggx(N,H,.09),60.)*.045*(1.-wr); spec=0.; }
  else if(f==3){ float l=bit(1)?1.:0.; float r=length((vUV-.5)*vec2(1.6,1.)); c=vec3(.55,.56,.58); em=vec3(1.,.95,.84)*l*iE*mix(1.6,7.,on)*smoothstep(.75,.0,r)+mirror(N,P,.08,.12,1.); if(wr>.5) {c*=.05; em*=0.;} }
  else if(f==4){ float l=(bit(1)?.22+.25*on:.0)+(bit(2)?1.3:0.); c=vec3(.28,.010,.008); em=vec3(1.,.012,.006)*l*iE*1.5+mirror(N,P,.1,.06,1.); if(wr>.5) em*=0.; }
  else if(f==5){ c=vec3(.5); em=bit(4)?vec3(3.)*iE:vec3(0.); }
  else if(f==6||f==7){ c=vec3(.42,.16,.02); em=bit(f==6?8:16)?vec3(1.,.38,.03)*4.5*iE:vec3(0.); }
  else if(f==9){ c=vec3(.2,.01,.01); em=bit(32)?vec3(1.,.03,.02)*9.*iE:vec3(0.); }
  else if(f==10){ c=vec3(.01,.02,.25); em=bit(64)?vec3(.05,.16,1.)*11.*iE:vec3(0.); }
  else if(f==11){ em=c*(.25+on*1.6)*iE*1.3; }
  else if(f==8){ rough=.25; em=mirror(N,P,.15,.55,.8)*vec3(.95,.97,1.)*(1.-wr); c*=.35; }
  else if(f==14){ rough=.3; em=mirror(N,P,.25,.35,.5)*(1.-wr); c*=.5; ao=.8; }
  else if(f==13){ c=vec3(.021); ao=.8; }
  if(wr>.5&&f!=1&&f!=12) c*=.3;
  ao*=mix(.30,1.,smoothstep(-.8,.15,N.y)); put(fogIt(lit(c,N,P,rough,spec,ao,sh)+em,P),1.);
}`;
const V_WHEEL = /* glsl */`
in vec3 position; in vec4 aN,aC; in vec2 aUV; in vec4 iA,iB; // iA centre xyz heading | iB radius width spin wreck
out vec3 vP; flat out int vFl;
#ifndef SHADOW
out vec3 vN,vC,vL; out vec2 vUV; flat out vec4 vI; flat out vec4 vPt; out float vDent;
#endif
void main(){ float a=-iB.z,ca=cos(a),sa=sin(a); vec3 p=position,n=aN.xyz; p.yz=mat2(ca,sa,-sa,ca)*p.yz; n.yz=mat2(ca,sa,-sa,ca)*n.yz; vec3 l=p*vec3(iB.y,iB.x,iB.x); float s=sin(iA.w),c=cos(iA.w); vec3 w=vec3(l.x*c-l.z*s,l.y,l.x*s+l.z*c)+iA.xyz; vP=w; vFl=int(aC.a+.5); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
#ifndef SHADOW
  vN=vec3(n.x*c-n.z*s,n.y,n.x*s+n.z*c); vC=pow(aC.rgb/255.,vec3(2.2)); vL=vec3(0.,.6,0.); vUV=aUV; vI=vec4(0.,0.,0.,iB.w); vPt=vec4(.2); vDent=0.;
#endif
}`;
const V_MAN = /* glsl */`
in vec3 position; in vec4 aN,aC,aS; in vec2 aUV; in vec4 iA,iB,iC,iD; // iA row hair item flags | iB top rgb, sleeve | iC bottom rgb, leg | iD skin, hairRGB packed, fem, seed
uniform highp sampler2D uBones;
out vec3 vP; flat out int vFl;
#ifndef SHADOW
out vec3 vN,vC,vL; flat out float vSd; flat out int vPat;
vec3 unp(float v){ return pow(vec3(floor(v/65536.),mod(floor(v/256.),256.),mod(v,256.))/255.,vec3(2.2)); }
#endif
mat4x3 bone(int b){ int y=int(iA.x+.5); vec4 a=texelFetch(uBones,ivec2(b*3,y),0),c=texelFetch(uBones,ivec2(b*3+1,y),0),d=texelFetch(uBones,ivec2(b*3+2,y),0); return mat4x3(a.x,c.x,d.x,a.y,c.y,d.y,a.z,c.z,d.z,a.w,c.w,d.w); }
void main(){
  int f=int(aC.a+.5),hair=int(iA.y+.5),item=int(iA.z+.5),fl=int(iA.w+.5); bool hide=false; vFl=f; // hair: 0 none 1 short 2 long | flags: 1 beard 2 hat 4 mask 8 bag 16 skirt
  if(f==4) hide=hair<1||(fl&2)!=0&&false; else if(f==9) hide=hair!=2; else if(f==10) hide=(fl&1)==0; else if(f==12) hide=(fl&2)==0; else if(f==14) hide=(fl&4)==0; else if(f==15) hide=(fl&8)==0; else if(f==8) hide=(fl&16)==0; else if(f>=16) hide=item!=f;
  if(hide){ vP=vec3(0.); gl_Position=vec4(0.,0.,-9.,1.); 
#ifndef SHADOW
  vN=vC=vL=vec3(0.); vSd=0.; vPat=0;
#endif
  return; }
  vec3 p=position,n=aN.xyz; float fem=iD.z; if(f==1||f==2||f==6||f==8||f==0||f==5){ float k=aS.w*(fem-.35)*.17; if(p.y<1.46){ if(f==1||f==2||f==8) p.x*=1.+k; else if(f==6) p.xz*=1.+k*.5; else if(f==5||f==0) { float sx=sign(p.x); p.x-=sx*.022*fem; p.xz=mix(p.xz,vec2(sx*.215,0.),fem*.10); } } if(f==1){ float ch=smoothstep(1.17,1.27,p.y)*smoothstep(1.38,1.29,p.y); p.z-=ch*step(p.z,0.)*fem*.038*(.35+.65*abs(sin(p.x*18.))); } if(fem<.5&&f==1) p.xz*=1.+.05*fract(iD.w*7.3)*smoothstep(1.35,1.05,p.y)*2.; }
  float sl=iB.w,ll=iC.w; if(f==5&&aUV.y<sl) p+=n*.005*(1.+1.6*smoothstep(sl-.12,sl,aUV.y)); if(f==6&&aUV.y<ll) p+=n*vec3(1.,0.,1.)*(.006+.016*smoothstep(ll-.4,ll,aUV.y)); if(f==1) p+=n*vec3(1.,0.,1.)*.006;
  mat4x3 A=bone(int(aS.x+.5)); vec3 w=A*vec4(p,1.),m=mat3(A)*n; if(aS.z>.001){ mat4x3 B=bone(int(aS.y+.5)); w=mix(w,B*vec4(p,1.),aS.z); m=mix(m,mat3(B)*n,aS.z); }
  vP=w; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
#ifndef SHADOW
  vN=m; vL=vec3(position.x,position.y,aUV.y); vSd=iD.w; vPat=0; vec3 sk=unp(iD.x),top=unp(iB.x*0.+iB.x),bot=unp(iC.x),hr=unp(iD.y); vC=aC.rgb/255.; vC*=vC;
  if(f==0) vC=sk; else if(f==13) vC=mix(sk,vec3(.45,.09,.08),.55); else if(f==1) {vC=top;vPat=1;} else if(f==2||f==8) vC=bot; else if(f==5){ vC=aUV.y<sl?top:sk; vPat=aUV.y<sl?1:0; } else if(f==6) vC=aUV.y<ll?bot:sk; else if(f==3) vC=unp(iC.y); else if(f==4||f==9||f==10) vC=hr; else if(f==12) vC=unp(iB.y); else if(f==14) vC=vec3(.03,.032,.036); else if(f==15) vC=unp(iC.z);
#endif
}`;
const F_MAN = /* glsl */`
in vec3 vP,vN,vC,vL; flat in int vFl; flat in float vSd; flat in int vPat;
void main(){ vec3 N=normalize(vN),P=vP; if(!gl_FrontFacing) N=-N; vec3 c=vC; float rough=.8,spec=.03; vec3 V=normalize(uEye-P);
  if(vPat==1){ float k=fract(vSd*17.); if(k<.14) c*=mix(1.,.42,step(.5,fract(vL.y*17.))); else if(k<.26){ vec4 z=nz(vL.xy*2.3+vSd); c=mix(c,vec3(.95,.62,.30)*c.g+.08,smoothstep(.52,.56,z.r)); } else if(k<.34&&vL.y>1.1&&vL.y<1.36&&vFl==1&&N.y<2.) c=mix(c,vec3(.85),step(abs(vL.x),.07)*step(abs(vL.y-1.27),.05)); }
  c*=.90+.16*nz(vL.xy*3.1).g; if(vFl==4||vFl==9){ rough=.42; spec=.09; c*=.75+.5*nz(vec2(vL.x*9.,vL.y*.6)).g; } if(vFl==0){ rough=.55; spec=.035; } if(vFl==3){ rough=.45; }
  float ao=mix(.55,1.,smoothstep(0.,1.1,vL.y)); float sh=shadow(P,N)*cloudShade(P); vec3 o=lit(c,N,P,rough,spec,ao,sh); float rim=pow(1.-max(dot(N,V),0.),3.); o+=c*rim*(uAmbSky*.55+uSunCol*sh*.22*max(dot(-V,uSunDir)*.5+.5,0.)); if(vFl==0) o+=vec3(.55,.12,.06)*c*uSunCol*sh*.12*smoothstep(-.35,.1,dot(N,uSunDir))*smoothstep(.45,.0,dot(N,uSunDir));
  put(fogIt(o,P),1.); }`;
const inst = (g, name, n, k = 4) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * k), k); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
const lin = v => ((v / 255) ** 2.2), rgbOf = (h, o, i) => { o[i] = lin(h >> 16 & 255); o[i + 1] = lin(h >> 8 & 255); o[i + 2] = lin(h & 255); };
const hsh = (a, b) => { let h = Math.imul((a | 0) ^ 0x9e3779b9 ^ b * 0x85ebca6b, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x27d4eb2f); return ((h ^ h >>> 13) >>> 0) / 4294967296; };
const pick = (a, t) => a[Math.min(a.length - 1, t * a.length | 0)];

const SKINS = [0xf1c9a5, 0xe3b08a, 0xd19a72, 0xb97c54, 0x9a6240, 0x7a4a30, 0x5a3524, 0x472a1e], HAIRS = [0x15110f, 0x1c1512, 0x2c1d14, 0x4a2f1c, 0x7a5230, 0xb98a4a, 0xd9b878, 0x8c8a88, 0x702a1a], TOPS = [0xf4f1e8, 0x20262e, 0x2fa39a, 0xf0866a, 0xf2c14b, 0x3c6fb5, 0xd94f5c, 0xe9a7bf, 0x6b8f4e, 0xb9c4cc, 0x7b5ea8, 0xe8e0cc, 0x3a4048, 0x57b6d8], BOTS = [0x2f3d55, 0x1d2026, 0x4e6687, 0xc9b994, 0x8a8f94, 0xe9e4d8, 0x5b4a3a, 0x7d93ad], SHOES = [0xefefec, 0x1a1a1c, 0x6b4a32, 0xd05848, 0x9aa3aa];
/** Turns a look hash into a wardrobe. */
export function wardrobe(look, kind, x) {
  const r = i => hsh(look, i), fem = r(1) < .5 ? 1 : 0, w = { skin: pick(SKINS, r(2)), hairC: pick(HAIRS, r(3) ** 1.3), fem, hair: fem ? (r(4) < .72 ? 2 : 1) : (r(4) < .86 ? 1 : 0), flags: 0, top: pick(TOPS, r(5)), bottom: pick(BOTS, r(6)), sleeve: pick([.12, .34, .36, .38, .95], r(7)), leg: pick([.40, .46, .97, .97, .97], r(8)), shoe: pick(SHOES, r(9)), hat: pick(TOPS, r(10)), bag: pick(BOTS, r(11)), scale: (fem ? .94 : 1) * (.95 + r(12) * .10), seed: r(13), item: 0 };
  if (!fem && r(14) < .32) w.flags |= 1; if (r(15) < .14) w.flags |= 2; if (r(16) < .16) w.flags |= 8; if (fem && r(17) < .32) { w.flags |= 16; w.leg = 0; if (r(18) < .6) w.bottom = w.top; }
  if (kind === 'beach') { w.sleeve = 0; w.leg = fem ? .04 : .36; w.flags &= ~24; w.shoe = w.skin; if (!fem) { w.top = w.skin; } else w.bottom = w.top; w.seed = .9; }
  if (kind === 'cop') Object.assign(w, { top: 0x24344c, bottom: 0x1b2331, sleeve: .36, leg: .97, shoe: 0x111214, hat: 0x1b2331, flags: 2 | w.flags & 1, seed: .5 }); if (kind === 'clerk') Object.assign(w, { top: 0x1f8a83, bottom: 0x23272d, sleeve: .36, leg: .97, flags: w.flags & 1, seed: .5 }); return Object.assign(w, x);
}
const LEADS = { marisol: { fem: 1, skin: 0xb97c54, hairC: 0x1a1210, hair: 2, flags: 0, sleeve: .62, leg: .97, shoe: 0xefefec, scale: .955, seed: .5 }, dex: { fem: 0, skin: 0x6a4029, hairC: 0x120e0c, hair: 1, flags: 1, sleeve: .36, leg: .97, shoe: 0xd05848, scale: 1.025, seed: .5 } };

/** Coarse copy of a car for the distance: vertices merged on a grid (the outermost one stays, so the outline keeps), paint, glass and lamps kept apart, plain wheels included. */
const CELL = .3;
function coarse(k) {
  const g = k.geometry(), P = g.attributes.position, N = g.attributes.aN, C = g.attributes.aC, T = g.attributes.aUV, ix = g.index.array, at = new Map(), vs = new Map(), done = new Set(), p = [], n = [], c = [], t = [], I = [], cell = [], far = i => P.getX(i) ** 2 + (P.getY(i) - .7) ** 2 + P.getZ(i) ** 2;
  for (let i = 0; i < P.count; i++) { const q = Math.round(P.getX(i) / CELL) * 4096 + Math.round(P.getY(i) / CELL) * 64 + Math.round(P.getZ(i) / CELL), b = at.get(cell[i] = q); if (b === undefined || far(i) > far(b)) at.set(q, i); }
  const vert = i => { const a = Math.abs(N.getX(i)), b = Math.abs(N.getY(i)), d = Math.abs(N.getZ(i)), e = a > b && a > d ? 0 : b > d ? 1 : 2, key = `${cell[i]},${C.getW(i)},${e},${[N.getX(i), N.getY(i), N.getZ(i)][e] > 0}`; let v = vs.get(key); if (v === undefined) { const h = at.get(cell[i]); vs.set(key, v = p.length / 3); p.push(P.getX(h), P.getY(h), P.getZ(h)); n.push(N.getX(i), N.getY(i), N.getZ(i), N.getW(i)); c.push(C.getX(i), C.getY(i), C.getZ(i), C.getW(i)); t.push(T.getX(i), T.getY(i)); } return v; };
  for (let i = 0; i < ix.length; i += 3) { const a = cell[ix[i]], b = cell[ix[i + 1]], d = cell[ix[i + 2]]; if (a === b || b === d || a === d) continue; const key = [a, b, d].sort((x, y) => x - y).join() + ',' + C.getW(ix[i]); if (done.has(key)) continue; done.add(key); I.push(vert(ix[i]), vert(ix[i + 1]), vert(ix[i + 2])); }
  for (const [x, y, z] of k.wheels) { const b = p.length / 3, o = Math.sign(x) || 1, w = k.tw / 2; for (let j = 0; j < 8; j++) { const a = j * Math.PI / 4, Y = Math.cos(a), Z = Math.sin(a); for (const e of [1, -1]) { p.push(x + o * w * e, y + Y * k.wr, z + Z * k.wr); n.push(o * (e > 0 ? .8 : 0), Y * .6, Z * .6, 0); c.push(14, 14, 15, VF.RUBBER); t.push(0, 0); } const u = b + j * 2, v = b + (j + 1) % 8 * 2; I.push(u, v, u + 1, v, v + 1, u + 1); if (j > 1) I.push(b, u - 2, u); } }
  const G = new THREE.InstancedBufferGeometry(); for (const [name, a, m] of [['position', p, 3], ['aN', n, 4], ['aC', c, 4], ['aUV', t, 2]]) G.setAttribute(name, new THREE.BufferAttribute(new Float32Array(a), m)); G.setIndex(I); G.boundingSphere = g.boundingSphere || new THREE.Sphere(new THREE.Vector3(), 1e6); return G;
}
/** Fewer triangles for a skinned body far away: vertices of one bone and one colour part that lie within a cell become the outermost of them. */
function thin(g, cell) {
  const A = g.attributes, P = A.position, S = A.aS, C = A.aC, N = A.aN, n = P.count, best = new Map(), key = [], ix = g.index.array, I = [], done = new Set(), cen = new Map();
  for (let i = 0; i < n; i++) { const b = S.getX(i), c = cen.get(b) || [0, 0, 0, 0]; c[0] += P.getX(i); c[1] += P.getY(i); c[2] += P.getZ(i); c[3]++; cen.set(b, c); }
  const out = i => { const c = cen.get(S.getX(i)); return (P.getX(i) - c[0] / c[3]) ** 2 + (P.getY(i) - c[1] / c[3]) ** 2 + (P.getZ(i) - c[2] / c[3]) ** 2; };
  for (let i = 0; i < n; i++) { const k = key[i] = [Math.round(P.getX(i) / cell), Math.round(P.getY(i) / cell), Math.round(P.getZ(i) / cell), C.getW(i)].join(), b = best.get(k); if (b === undefined || out(i) > out(b)) best.set(k, i); } void N;
  for (let i = 0; i < ix.length; i += 3) { const a = best.get(key[ix[i]]), b = best.get(key[ix[i + 1]]), c = best.get(key[ix[i + 2]]); if (a === b || b === c || a === c) continue; const k = [a, b, c].sort((x, y) => x - y).join(); if (done.has(k)) continue; done.add(k); I.push(a, b, c); }
  const o = new THREE.InstancedBufferGeometry(); for (const k in A) if (!A[k].isInstancedBufferAttribute) o.setAttribute(k, A[k]); o.setIndex(I); o.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); return o;
}
const VMAX = 128, WMAX = 1000, BMAX = 520, MMAX = 200, PMAX = 700;
export class Entities {
  constructor({ scene, shadowScene, q, phys, camera, hidden = () => false }) { // hidden(x, z): the street there is out of sight
    Object.assign(this, { scene, shadowScene, q, phys, camera, unseen: hidden }); this.lights = { a: new Float32Array(700 * 8), n: 0, gp: new Float32Array(900 * 4), gc: new Float32Array(900 * 4), g: 0 }; this.signals = []; this.hidden = null; this.mem = new Map(); this.time = 0; this.parts = []; this.models = {}; this.group = new THREE.Group(); scene.add(this.group); this.casters = [];
    this.wmat = material('wheel', V_WHEEL, F_CAR, { side: THREE.DoubleSide }); this.wdep = depthMaterial('wheel', V_WHEEL, { side: THREE.DoubleSide }); this.cmat = []; const wk = MODELS.wheel(), g = wk.geometry(); this.wheel = { a: inst(g, 'iA', WMAX), b: inst(g, 'iB', WMAX), n: 0, ...this.add(g, this.wmat, this.wdep) };
    const T = this.boneTex = new THREE.DataTexture(new Float32Array(NB * 3 * MMAX * 4), NB * 3, MMAX, THREE.RGBAFormat, THREE.FloatType); T.needsUpdate = true; const k = body(), mg = k.geometry(); mg.setAttribute('aS', new THREE.BufferAttribute(new Float32Array(k.sk), 4)); const un = { uBones: { value: T } }; this.manMat = material('person', V_MAN, F_MAN, { side: THREE.DoubleSide, uniforms: un }); this.man = { a: inst(mg, 'iA', MMAX), b: inst(mg, 'iB', MMAX), c: inst(mg, 'iC', MMAX), d: inst(mg, 'iD', MMAX), n: 0, tris: mg.index.count / 3, ...this.add(mg, this.manMat, null) }; this.men = 0;
    const lk = body(true), lg = lk.geometry(), hg = new THREE.InstancedBufferGeometry(), md = depthMaterial('person', V_MAN, { side: THREE.DoubleSide, uniforms: un }); lg.setAttribute('aS', new THREE.BufferAttribute(new Float32Array(lk.sk), 4)); for (const n of ['position', 'aN', 'aC', 'aUV', 'aS']) if (lg.attributes[n]) hg.setAttribute(n, lg.attributes[n]); hg.setIndex(lg.index); hg.boundingSphere = lg.boundingSphere || new THREE.Sphere(new THREE.Vector3(), 1e6); for (const n of ['iA', 'iB', 'iC', 'iD']) hg.setAttribute(n, mg.attributes[n]); this.man.sh = this.shade(hg, md); // people close by: drawn in full, with the shadow of the simple body
    this.crowd = { a: inst(lg, 'iA', MMAX), b: inst(lg, 'iB', MMAX), c: inst(lg, 'iC', MMAX), d: inst(lg, 'iD', MMAX), n: 0, tris: lg.index.count / 3, ...this.add(lg, this.manMat, null) }; const tg = thin(lg, .13); this.crowd.sh = this.crowd.o.sh = this.shade(this.twin(tg, lg), md); this.man.sh.geometry.setIndex(tg.index); this.man.o.sh = this.man.sh;
    { const g = tg; this.far = { a: inst(g, 'iA', MMAX), b: inst(g, 'iB', MMAX), c: inst(g, 'iC', MMAX), d: inst(g, 'iD', MMAX), n: 0, tris: g.index.count / 3, ...this.add(g, this.manMat, null) }; this.far.sh = this.far.o.sh = this.shade(this.twin(g, g), md); } /* three bodies: by the camera, across the street, down the street */ this.tp = new Float32Array(NP);
    const blob = new THREE.InstancedBufferGeometry(); blob.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), 2)); blob.setIndex([0, 2, 1, 0, 3, 2]); blob.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); this.blob = { a: inst(blob, 'iA', BMAX), b: inst(blob, 'iB', BMAX), g: blob, n: 0 }; // soft contact shadow, needed when the sky is the only light
    const bm = material('contact', `in vec2 position;in vec4 iA,iB;out vec2 q;out vec3 vP;flat out float a;void main(){q=position*1.35;float s=sin(iA.w),c=cos(iA.w);vec2 p=position*1.35*iB.xy;vP=vec3(p.x*c-p.y*s,0.,p.x*s+p.y*c)+iA.xyz;vP.y+=p.y*iB.w*-1.+.025;a=iB.z;gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);gl_Position.z-=2e-5*gl_Position.w;}`, `in vec2 q;in vec3 vP;flat in float a;void main(){vec2 d=max(abs(q)-.62,0.)/.73;float r=1.-smoothstep(0.,1.,length(d));oC=vec4(0.,0.,0.,r*a);}`, { transparent: true, depthWrite: false }); const bme = new THREE.Mesh(blob, bm); bme.frustumCulled = false; bme.renderOrder = 40; this.group.add(bme); this.blob.mesh = bme;
    const pg = new THREE.InstancedBufferGeometry(); pg.setAttribute('position', blob.getAttribute('position')); pg.setIndex([0, 1, 2, 0, 2, 3]); pg.boundingSphere = blob.boundingSphere; this.pt = { a: inst(pg, 'iA', PMAX), b: inst(pg, 'iB', PMAX), g: pg }; const pm = new THREE.Mesh(pg, material('particle', `in vec2 position;in vec4 iA,iB;out vec2 q;out vec3 vP;flat out vec4 c;flat out float sd;void main(){q=position;c=iB;sd=iA.x*3.1+iA.z;float r=iA.y*.7+sd;mat2 R=mat2(cos(r),sin(r),-sin(r),cos(r));vec4 v=viewMatrix*vec4(iA.xyz,1.);v.xy+=R*position*iA.w;vP=iA.xyz;gl_Position=projectionMatrix*v;}`, `in vec2 q;in vec3 vP;flat in vec4 c;flat in float sd;void main(){float r=length(q);if(r>1.)discard;float n=nz(q*.16+sd*.37).r;float a=smoothstep(1.,.15,r+(n-.5)*.9)*(1.-r*r*r)*abs(c.a)*smoothstep(.4,2.2,length(vP-uEye));vec3 o=c.a<0.?c.rgb/uExposure*(.4+1.2*(1.-r)):c.rgb*(uAmbSky*1.1+uSunCol*.28+localLight(vP)*.8);if(uTone>.5)o=srgb(aces(o*uExposure));oC=vec4(o*a,c.a<0.?a*.35:a);}`, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor })); pm.frustumCulled = false; pm.renderOrder = 75; this.group.add(pm); this.pt.mesh = pm;
    this.trace = new THREE.LineSegments(new THREE.BufferGeometry(), material('tracer', 'in vec3 position;out float a;void main(){a=float(gl_VertexID&1);gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}', 'in float a;void main(){oC=vec4(vec3(1.,.72,.35)*a*4./uExposure,1.);}', { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); this.trace.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(64 * 6), 3).setUsage(THREE.DynamicDrawUsage)); this.trace.geometry.boundingSphere = blob.boundingSphere; this.trace.frustumCulled = false; this.trace.renderOrder = 76; this.group.add(this.trace);
    // goal marker: ring on the ground and a soft column of light
    const mk = new THREE.BufferGeometry(), mp = [], mi = [], MS = 48; for (let i = 0; i <= MS; i++) { const a = i / MS * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); mp.push(c, 0, s, c, 1, s, c * .82, -1, s * .82, c * 1.02, -1, s * 1.02); if (i < MS) { const b = i * 4; mi.push(b, b + 4, b + 1, b + 1, b + 4, b + 5, b + 2, b + 3, b + 6, b + 3, b + 7, b + 6); } } mk.setAttribute('position', new THREE.BufferAttribute(new Float32Array(mp), 3)); mk.setIndex(mi); mk.boundingSphere = blob.boundingSphere; this.markAt = { value: new THREE.Vector4(0, 0, 0, 3) }; this.mark = new THREE.Mesh(mk, material('marker', 'in vec3 position;uniform vec4 uAt;out float h;out vec3 vP;void main(){vec3 p=position;h=p.y;p=vec3(p.x*uAt.w,p.y<0.?.12:p.y*(1.6+uAt.w*.5),p.z*uAt.w)+uAt.xyz;vP=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}', 'in float h;in vec3 vP;void main(){float a=h<0.?.85:pow(1.-h,2.)*.42;a*=.85+.15*sin(uTime*3.);oC=vec4(vec3(1.,.46,.035)*a*1.5/uExposure,a*.35);if(uTone>.5)oC.rgb*=uExposure;}', { side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { uAt: this.markAt } })); this.mark.frustumCulled = false; this.mark.renderOrder = 72; this.mark.visible = false; this.group.add(this.mark);
    this.group.traverse(o => o.layers.enable(1)); void PMAX;
  }
  add(g, m, d) { const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.renderOrder = 2; mesh.layers.enable(1); this.group.add(mesh); const sh = d && this.shade(g, d); g.instanceCount = 0; const o = { g, mesh, sh }; o.o = o; this.casters.push(o); return o; }
  shade(g, d) { const sh = new THREE.Mesh(g, d); sh.frustumCulled = false; sh.matrixAutoUpdate = false; g.instanceCount = 0; this.shadowScene.add(sh); return sh; }
  /** The shape of one geometry with the instances of another, and a count of its own: what throws the shadow */
  twin(shape, many) { const o = new THREE.InstancedBufferGeometry(); for (const n in shape.attributes) if (!shape.attributes[n].isInstancedBufferAttribute) o.setAttribute(n, shape.attributes[n]); for (const n in many.attributes) if (many.attributes[n].isInstancedBufferAttribute) o.setAttribute(n, many.attributes[n]); o.setIndex(shape.index); o.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); return o; }
  model(name) { // '~sedan': the coarse one
    let m = this.models[name]; if (m) return m; const low = name[0] === '~'; if (low) name = name.slice(1); const f = MODELS[name] || SMALL[name] || MODELS.sedan, k = f(), g = low ? coarse(k) : k.geometry(), un = { uHL: { value: new THREE.Vector2((k.W || 2) / 2, (k.L || 4) / 2) } }, mt = material('car', V_CAR, F_CAR, { side: THREE.DoubleSide, uniforms: un, defines: low ? { LITE: 1 } : {} }); /* one program for all models */ this.cmat.push(mt);
    m = this.models[low ? '~' + name : name] = { k, n: 0, cap: VMAX, a: inst(g, 'iA', VMAX), b: inst(g, 'iB', VMAX), c: inst(g, 'iC', VMAX), d: inst(g, 'iD', VMAX), tris: g.index.count / 3 }; const dm = depthMaterial('car', V_CAR, { side: THREE.DoubleSide, uniforms: un }), rough = !low && this.names().includes('~' + name); Object.assign(m, this.add(g, mt, rough ? null : dm)); if (rough) m.sh = m.o.sh = this.shade(this.twin(this.model('~' + name).g, g), dm); /* the shadow of a car is that of its coarse twin, wheels included */ m.rough = rough || low; return m;
  }
  /** Every model there is; '~': its coarse twin for the distance. Building one takes 5 to 50 ms, so world.warm() makes them all before play. */
  names() { const o = []; for (const k of ['compact', 'sedan', 'coupe', 'super', 'suv', 'pickup', 'van', 'taxi', 'bus', 'truck', 'police', 'armored', 'bike', 'scooter', 'boat', 'heli', 'rotor', 'block', 'store', 'cash', 'med', 'coin', 'crate']) { o.push(k); if (!SMALL[k] && !['bike', 'scooter', 'boat', 'heli', 'rotor', 'block', 'store'].includes(k)) o.push('~' + k); } return o; }
  warm() { for (const k of this.names()) this.model(k); }
  put(name, x, y, z, h, { pitch = 0, roll = 0, bits = 0, wreck = 0, dents, color = 0xffffff, seed = 0 } = {}) { const m = this.model(name); if (m.n >= m.cap) return null; const i = m.n++ * 4, A = m.a.array, B = m.b.array, C = m.c.array, D = m.d.array; A[i] = x; A[i + 1] = y; A[i + 2] = z; A[i + 3] = h; B[i] = pitch; B[i + 1] = roll; B[i + 2] = bits; B[i + 3] = wreck; for (let j = 0; j < 4; j++) C[i + j] = dents ? dents[j] : 0; rgbOf(color, D, i); D[i + 3] = seed; const e = this.camera.position; if (Math.hypot(x - e.x, z - e.z) < 80 * (1 + Math.max(0, e.y - y - 20) / 60)) m.close = m.n; return m; }
  light(x, z, r, dir, R, G, B, cone) { const L = this.lights; if (L.n >= 700) return; L.a.set([x, z, r, dir, R, G, B, cone], L.n++ * 8); }
  glow(x, y, z, s, R, G, B) { const L = this.lights; if (L.g >= 900) return; L.gp.set([x, y, z, s], L.g * 4); L.gc.set([R, G, B, 1], L.g++ * 4); }
  puff(x, y, z, s, vx, vy, vz, life, c, a, grow = 1) { if (this.parts.length < PMAX) this.parts.push({ x, y, z, s, vx, vy, vz, t: 0, life, c, a, grow }); }
  explode(x, y, z, r = 5) { for (let i = 0; i < 26; i++) { const a = Math.random() * 6.28, e = Math.random(); this.puff(x + Math.cos(a) * e, y + .6 + Math.random(), z + Math.sin(a) * e, 1.0 + Math.random() * 1.3, Math.cos(a) * r * .9 * e, 2 + 4 * Math.random(), Math.sin(a) * r * .9 * e, .5 + .5 * Math.random(), [5, 1.6, .35], -1, 1.6); } for (let i = 0; i < 22; i++) { const a = Math.random() * 6.28; this.puff(x, y + 1, z, 1.4, Math.cos(a) * 2.4, 2 + 3 * Math.random(), Math.sin(a) * 2.4, 2.5 + 2 * Math.random(), [.05, .046, .042], .75, 1.5); } this.boom = { x, y, z, t: .5 }; }
  /** Ground ring and light column. Also shown by itself at state.mission.target. */
  marker(x, y, z, r = 3, on = true) { this.manual = on ? [x, y, z, r] : null; }
  hide(id) { this.hidden = id; }
  memory(key, make) { let m = this.mem.get(key); if (!m) this.mem.set(key, m = make()); m.seen = this.frameNo; return m; }

  sync(state, dt = 0, clock = 0) {
    this.frameNo = (this.frameNo || 0) + 1; this.time = clock; for (const k in this.models) this.models[k].n = this.models[k].close = 0; this.wheel.n = 0; this.blob.n = 0; this.men = this.man.n = this.crowd.n = this.far.n = this.man.close = this.crowd.close = this.far.close = 0; const L = this.lights; L.n = L.g = 0; const eye = this.camera.position; if (!state) { this.flush(dt); return; } this.signals = state.signals || []; const night = Math.min(1, U.uNight.value * 1.4 + U.uOvercast.value * .55);
    const P = state.player, hid = this.hidden === 'player' ? P?.id : this.hidden;
    const me = this.camera.matrixWorld.elements, fx0 = -me[8], fz0 = -me[10], look2 = fx0 * fx0 + fz0 * fz0;
    for (const L0 of [state.vehicles, state.lots]) for (const v of this.nearest(L0, eye)) { // lots: parked cars nobody drives, drawn like the others but never lit
      const dx = v.x - eye.x, dz = v.z - eye.z, D2 = dx * dx + dz * dz; if (D2 > 9e5 || v.id === this.hidden || D2 > 1600 && !(v.y > 12) && this.unseen(v.x, v.z)) continue; if (L0 === state.lots && (D2 > 22500 || D2 > 484 && look2 > .3 && (dx * fx0 + dz * fz0) < .35 * Math.sqrt(D2 * look2))) continue; /* full lots: only what is ahead, or close enough to throw a shadow into the picture */ const M = this.model(v.type), k = M.k, m = this.memory('v' + v.id, () => ({ sp: 0, sx: v.x, sz: v.z, wreck: !!v.wreck, jit: hsh(v.id, 3), smoke: 0 })), s = Math.sin(v.heading), c = Math.cos(v.heading), wreck = v.wreck ? 1 : 0; if (wreck && !m.wreck) this.explode(v.x, v.y, v.z); m.wreck = !!v.wreck;
      const lit = (v.lights || night > .35) && !wreck && (v.driver || v.lights), blink = (clock * 1.5 + m.jit) % 1 < .5, si = v.siren && !wreck ? (clock * 3.1 + m.jit) % 1 : 2, bits = (lit ? 1 : 0) | (v.brake ? 2 : 0) | (v.reversing ? 4 : 0) | (v.indicator < 0 && blink ? 8 : 0) | (v.indicator > 0 && blink ? 16 : 0) | (si < .5 && (si * 8 % 1) < .6 ? 32 : 0) | (si >= .5 && si < 1 && (si * 8 % 1) < .6 ? 64 : 0);
      const away = D2 > (this.q.treeNear * .54) ** 2 && !wreck && k.wheels.length > 3; if (this.put((away ? '~' : '') + (v.type in MODELS ? v.type : 'sedan'), v.x, v.y, v.z, v.heading, { pitch: v.pitch || 0, roll: v.roll || 0, bits, wreck, dents: v.dents, color: v.color ?? 0x9aa3aa, seed: m.jit }) && !away && D2 < 40000 && k.wheels.length) for (const [wx, wy, wz, st] of k.wheels) { if (this.wheel.n >= WMAX) break; const i = this.wheel.n++ * 4, A = this.wheel.a.array, B = this.wheel.b.array, ly = wy, lx = wx, lz = wz; A[i] = v.x + lx * c - lz * s; A[i + 1] = v.y + ly; A[i + 2] = v.z + lx * s + lz * c; A[i + 3] = v.heading + (st ? v.steer || 0 : 0); B[i] = k.wr; B[i + 1] = k.tw; B[i + 2] = (v.wheelSpin || 0) % 6.28318; B[i + 3] = wreck; }
      if (D2 < 22500 && this.blob.n < BMAX && k.wheels.length) { const i = this.blob.n++ * 4; this.blob.a.array.set([v.x, v.y, v.z, v.heading], i); this.blob.b.array.set([k.W / 2, k.L / 2, k.two ? .4 : .72, Math.tan(-(v.pitch || 0))], i); }
      if (lit && night > .02) { const hx = v.x + s * k.L / 2, hz = v.z - c * k.L / 2; if (D2 < 48000) { this.light(hx, hz, 24, v.heading - Math.PI / 2, .95, .88, .72, 1); this.light(v.x - s * k.L * .56, v.z + c * k.L * .56, 3.4, 0, v.brake ? .7 : .20, .015, .008, 0); } const o = k.two ? [0] : [-.36, .36], fw = -(dx * s - dz * c), bk = -fw; for (const e of o) { if (fw > 0) this.glow(hx + c * k.W * e, v.y + k.headY, hz + s * k.W * e, .75, 1, .93, .78); if (bk > 0) this.glow(v.x - s * k.L / 2 + c * k.W * e, v.y + k.tailY, v.z + c * k.L / 2 + s * k.W * e, v.brake ? .7 : .4, 1, .05, .03); } }
      if (bits & 96 && D2 < 160000) { const r = bits & 32; this.light(v.x, v.z, 17, 0, r ? 1.5 : .05, .06, r ? .05 : 2.0, 0); for (const e of [-.4, .4]) if ((e < 0) === !!r) this.glow(v.x + c * e + s * -.3, v.y + (k.H || 1.6) + .05, v.z + s * e, 1.5, r ? 1 : .08, .06, r ? .05 : 1); } if (v.type === 'taxi' && lit) this.glow(v.x, v.y + 1.6, v.z, .5, 1, .75, .3);
      if (D2 < 40000 && dt > 0) { m.smoke += dt * ((v.smoke || 0) * 16 + (v.fire > 0 ? 26 : 0) + (wreck ? 5 : 0) + (v.slip > .35 && v.surface !== 'water' ? 22 * v.slip : 0)); while (m.smoke > 1) { m.smoke--; const R = Math.random; if (v.slip > .35 && !(v.smoke > .2)) this.puff(v.x - s * k.L * .32 + c * (R() < .5 ? -.8 : .8), v.y + .2, v.z + c * k.L * .32, .5, 0, .5, 0, 1.1, [.62, .62, .64], .30, 1.6); else { const e = k.L * .36, fx = v.x + s * e + (R() - .5), fz = v.z - c * e + (R() - .5); if (v.fire > 0 && R() < .65) this.puff(fx, v.y + .9, fz, .55, 0, 1.8, 0, .5, [4.5, 1.5, .3], -.9, .6); else this.puff(fx, v.y + 1, fz, .45, .3, 1.7, .1, 2.4, wreck || v.smoke > .6 ? [.05, .05, .05] : [.35, .35, .36], .45, .9); } } if (v.fire > 0) this.light(v.x, v.z, 13, 0, 1.6 + .4 * Math.sin(clock * 23), .6, .12, 0); if (v.type === 'boat' && Math.abs(v.speed) > 3 && Math.random() < dt * 40) this.puff(v.x - s * 3.8 + (Math.random() - .5), -1.1, v.z + c * 3.8, .6, 0, 1.4, 0, .9, [.9, .95, 1], .5, 1.4); }
      if ((v.type === 'bike' || v.type === 'moto' || v.type === 'scooter' || v.type === 'boat') && v.driver && D2 < 40000) { const own = v.driver === 'player' ? P : v.driver === 'partner' ? (state.protagonists || []).find(p => p !== P) : null, w = own ? this.lead(own) : wardrobe(v.id * 77 + 5, v.driver === 'cop' ? 'cop' : 'civ'), bt = v.type === 'boat', off = bt ? .35 : .18; if (!bt) w.flags |= 0; this.person('d' + v.id, { x: v.x - s * off, y: v.y + (bt ? .32 : v.type === 'scooter' ? .02 : .06), z: v.z + c * off, heading: v.heading, speed: 0, anim: bt ? 'idle' : 'ride' }, w, dt, clock); }
    }
    for (const p of this.nearest(state.peds, eye)) { const dx = p.x - eye.x, dz = p.z - eye.z; const D2 = dx * dx + dz * dz; if (p.id === hid || D2 > Math.min(220, this.q.treeMid * 1.1) ** 2 || D2 > 400 && look2 > .3 && (dx * fx0 + dz * fz0) < .1 * Math.sqrt(D2 * look2)) continue; /* behind the camera, too far to throw a shadow into the picture */ if (D2 > 2500 && this.unseen(p.x, p.z)) continue; if (p.anim === 'drive') continue; const m = this.memory('p' + p.id, () => ({})); const beach = p.kind === 'civ' && this.sandy(p, m); m.w ||= wardrobe(p.look ?? p.id, beach ? 'beach' : p.kind); m.w.item = p.anim === 'aim' || p.kind === 'cop' && p.anim === 'run' && p.armed ? 16 : p.anim === 'phone' || p.anim === 'film' ? 19 : 0; this.person('p' + p.id, p, m.w, dt, clock); }
    for (const p of state.protagonists?.length ? state.protagonists : P ? [P] : []) if (p.id !== hid && p.mode !== 'car' && p.ai !== 'away' && !(p.vehicle != null)) this.person('h' + p.id, p, this.lead(p), dt, clock);
    const H = state.heli; if (H) { this.put('heli', H.x, H.y, H.z, H.heading, { bits: 1 | ((clock * 1.2) % 1 < .12 ? 32 : 0), color: 0x1d2a44 }); this.put('rotor', H.x, H.y + 3.02, H.z, clock * 31 % 6.283); if (night > .02) { this.light(H.spotX, H.spotZ, 11, 0, 3.2, 3.4, 3.8, 0); this.glow(H.x, H.y + .45, H.z, 3, .9, .95, 1); } }
    for (const b of state.blocks || []) { this.put('block', b.x, b.y, b.z, b.heading, { bits: (clock * 1.3 + b.id * .37) % 1 < .5 ? 24 : 0 }); if (night > .1) this.light(b.x, b.z, 4, 0, .5, .2, .02, 0); } for (const s of state.stores || []) { this.put('store', s.x, s.y, s.z, s.heading, { bits: s.alarm?.ringing && (clock * 4) % 1 < .5 ? 33 : 1, color: 0x2fa39a }); if (night > .05) this.light(s.x, s.z, 5.5, 0, 1.1, .85, .55, 0); }
    for (const p of state.pickups || []) { const y = p.y + .55 + .08 * Math.sin(clock * 2.4 + p.id), n = p.kind === 'cash' ? 'cash' : p.kind === 'health' ? 'med' : p.kind === 'collectible' ? 'coin' : 'crate'; this.put(n, p.x, y, p.z, clock * 1.6 + p.id, { color: p.kind === 'armor' ? 0x2f6fc0 : 0xe0a030 }); this.light(p.x, p.z, 2.2, 0, .25, .5, .4, 0); }
    const G = this.manual || (state.mission?.state === 'active' || state.mission && !state.mission.state ? state.mission.target : null); this.mark.visible = !!G; if (G) { const [mx, my, mz, mr] = Array.isArray(G) ? G : [G.x, G.y ?? this.phys.ground.height(G.x, G.z, 0), G.z, G.r || 3]; this.markAt.value.set(mx, my, mz, Math.max(1, mr)); this.light(mx, mz, mr * 2 + 2, 0, .8, .4, .05, 0); }
    if (this.boom) { const b = this.boom; b.t -= dt; if (b.t > 0) { this.light(b.x, b.z, 42, 0, 10 * b.t, 4.5 * b.t, 1 * b.t, 0); this.glow(b.x, b.y + 1.5, b.z, 9 * b.t, 3, 1.4, .4); } else this.boom = null; }
    const T = this.trace.geometry.attributes.position, pr = state.projectiles || []; let n = 0; for (const q of pr) { if (n >= 64) break; const l = Math.min(q.len || 6, 9); T.setXYZ(n * 2, q.x - q.dx * l, q.y - q.dy * l, q.z - q.dz * l); T.setXYZ(n * 2 + 1, q.x, q.y, q.z); n++; } this.trace.geometry.setDrawRange(0, n * 2); this.trace.visible = n > 0; if (n) T.needsUpdate = true;
    if (this.frameNo % 240 === 0) for (const [k, m] of this.mem) if (m.seen < this.frameNo - 240) this.mem.delete(k); this.flush(dt);
  }
  sandy(p, m) { if (m.sand === undefined || !m.w && this.frameNo % 30 === 0) m.sand = this.phys?.ground?.surface?.(p.x, p.z) === 'sand'; return m.sand; }
  lead(p) { const b = LEADS[p.id] || LEADS.marisol, o = p.outfit || {}, it = !p.weapon || p.weapon === 'fists' || p.anim === 'swim' ? 0 : p.weapon === 'bat' || /bat|bar|knife|machete/.test(p.weapon) ? 18 : /pistol|revolver/.test(p.weapon) ? 16 : 17; return { ...wardrobe(1, 'civ'), ...b, flags: b.flags | (p.mask ? 4 : 0), top: o.top ?? 0xf1ead9, bottom: o.bottom ?? 0x3b4a5c, bag: 0x2b2b2e, item: p.anim === 'phone' ? 19 : it }; }
  /** Nearest first: the shadow map takes the first ones only. */
  nearest(L, e) { const o = this.near ||= []; o.length = 0; for (const p of L || []) o.push(p); const d = p => (p.x - e.x) ** 2 + (p.z - e.z) ** 2; return o.sort((a, b) => d(a) - d(b)); }
  person(key, p, w, dt, clock) {
    if (this.men >= MMAX) return; const sp = Math.abs(p.speed || 0), m = this.memory(key, () => ({ ph: hsh(key.length * 31 + (p.id | 0), 5) * 6.28, o: null })), o = m.o || (m.o = new Float32Array(NP)), t = this.tp, sw = sp > 3.1 ? 2.1 + sp * .16 : 1.32 + sp * .08; m.ph += dt * sp / sw * 6.28318; const an = p.anim || 'idle'; if (m.an !== an) { if (m.an === 'dodge') o[I.hp] += 6.2832; m.an = an; m.at = clock; } pose(t, an, sp, m.ph, an === 'vault' || an === 'dodge' || an === 'hit' ? clock - m.at : clock, w.seed, p.aimPitch || 0); if (m.first === undefined) { m.first = 1; o.set(t); } const k = Math.min(1, dt * (an === 'dead' ? 7 : an === 'dodge' ? 60 : 14)); for (let i = 0; i < NP; i++) o[i] += (t[i] - o[i]) * k;
    const r = this.men++; skin(o, p.x, p.y, p.z, p.heading, w.scale, this.boneTex.image.data, r * NB * 12); const eye = this.camera.position, M = (p.x - eye.x) ** 2 + (p.y - eye.y) ** 2 + (p.z - eye.z) ** 2 > (this.q.treeNear * .28) ** 2 ? (p.x - eye.x) ** 2 + (p.z - eye.z) ** 2 > (this.q.treeNear * .75) ** 2 ? this.far : this.crowd : this.man, i = M.n++ * 4, A = M.a.array, B = M.b.array, C = M.c.array, D = M.d.array; if ((p.x - eye.x) ** 2 + (p.z - eye.z) ** 2 < 3600) M.close = M.n; A[i] = r; A[i + 1] = w.hair; A[i + 2] = w.item; A[i + 3] = w.flags; B[i] = w.top; B[i + 1] = w.hat; B[i + 2] = 0; B[i + 3] = w.sleeve; C[i] = w.bottom; C[i + 1] = w.shoe; C[i + 2] = w.bag; C[i + 3] = w.leg; D[i] = w.skin; D[i + 1] = w.hairC; D[i + 2] = w.fem; D[i + 3] = w.seed;
    if (this.blob.n < BMAX && p.anim !== 'swim' && p.anim !== 'ride' && p.anim !== 'jump') { const j = this.blob.n++ * 4, d = p.anim === 'dead' ? 1 : 0; this.blob.a.array.set([p.x, p.y, p.z, p.heading], j); this.blob.b.array.set([.24, d ? .8 : .22, .42, 0], j); }
  }
  flush(dt) {
    const up = (a, n) => { a.clearUpdateRanges(); if (n) { a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; } }; let bare = false; for (const k in this.models) { const m = this.models[k]; m.g.instanceCount = m.n; m.mesh.visible = m.n > 0; if (m.n && !m.rough) bare = true; for (const a of [m.a, m.b, m.c, m.d]) up(a, m.n); } this.bare = bare; const W = this.wheel; W.g.instanceCount = W.n; W.mesh.visible = W.n > 0; up(W.a, W.n); up(W.b, W.n); for (const M of [this.man, this.crowd, this.far]) { M.g.instanceCount = M.n; M.sh.geometry.instanceCount = M.close; M.mesh.visible = M.n > 0; for (const a of [M.a, M.b, M.c, M.d]) up(a, M.n); } if (this.men) this.boneTex.needsUpdate = true; const B = this.blob; B.g.instanceCount = B.n; B.mesh.visible = B.n > 0; up(B.a, B.n); up(B.b, B.n);
    const Q = this.parts, A = this.pt.a.array, C = this.pt.b.array, e = this.camera.position, wd = U.uWind.value; let j = 0; for (const p of Q) { p.t += dt; if (p.t > p.life) continue; p.x += (p.vx + wd.x * .5) * dt; p.y += p.vy * dt; p.z += (p.vz + wd.y * .5) * dt; p.vx *= 1 - dt * 1.6; p.vz *= 1 - dt * 1.6; p.s += p.grow * dt; p.d = (p.x - e.x) ** 2 + (p.y - e.y) ** 2 + (p.z - e.z) ** 2; Q[j++] = p; } Q.length = j; Q.sort((a, b) => b.d - a.d); for (let i = 0; i < j; i++) { const p = Q[i], f = p.t / p.life, a = p.a * Math.min(1, f * 8) * (1 - f) ** .8; A.set([p.x, p.y, p.z, p.s], i * 4); C.set([p.c[0], p.c[1], p.c[2], a], i * 4); } this.pt.g.instanceCount = j; this.pt.mesh.visible = j > 0; up(this.pt.a, j); up(this.pt.b, j);
  }
  shadowPass(_, i) { for (const c of this.casters) c.sh.visible = c.mesh.visible && (c !== this.wheel.o || this.bare) && (i === 0 || c !== this.man.o && c !== this.crowd.o && c !== this.far.o); for (const k in this.models) { const m = this.models[k], n = i ? m.n : m.close; m.sh.geometry.instanceCount = n; if (!n) m.sh.visible = false; } } // the near map reaches 75 m: cars further off are not sent to it // in the wide map a person is two or three points
  frame() {}
}
const SMALL = {
  block: () => { const k = new Kit(); for (let i = 0; i < 9; i++) for (const y of [.55, .92]) k.paint(i & 1 ? 0xf5f3ee : 0xf07a22, VF.MATTE).box(-1.4 + i * .35, y, 0, .35, .22, .05); k.paint(0x6d7276, VF.CHROME); for (const x of [-1.35, 1.35]) k.box(x, .52, 0, .06, 1.04, .06).box(x, .03, 0, .08, .06, .7); k.paint(0xff9a20, VF.INDL).box(-1.35, 1.12, 0, .16, .18, .1); k.paint(0xff9a20, VF.INDR).box(1.35, 1.12, 0, .16, .18, .1); return Object.assign(k, { wheels: [], W: 3, L: .8 }); },
  store: () => { const k = new Kit(); k.paint(0xffffff, VF.PAINT).box(0, .5, 0, 2.6, 1.0, .7); k.paint(0xf3efe5, VF.MATTE).box(0, 1.03, 0, 2.75, .07, .85); for (const x of [-1.3, 1.3]) k.paint(0xe9e5db, VF.MATTE).box(x, 1.5, .3, .08, 3.0, .08).box(x, 1.4, -.45, .06, 2.8, .06); for (let i = 0; i < 9; i++) k.paint(i & 1 ? 0xf5f3ee : 0xe8674f, VF.MATTE).quad([-1.485 + i * .33, 2.95, .45], [-1.155 + i * .33, 2.95, .45], [-1.155 + i * .33, 2.6, -.95], [-1.485 + i * .33, 2.6, -.95]).box(-1.32 + i * .33, 2.52, -.95, .33, .18, .02); k.paint(0x23272d, VF.MATTE).box(-.7, 1.2, 0, .38, .28, .36); k.paint(0x9fd8c9, VF.SIGN).box(-.7, 1.42, .06, .3, .2, .03); k.paint(0x3a4046, VF.CHROME).box(.95, .32, .45, .5, .62, .5); k.paint(0x23272d, VF.MATTE).box(1.2, 2.75, -.3, .1, .1, .24); const C = [0xf2b134, 0xd94f5c, 0x57b6d8, 0x6b8f4e]; for (let r = 0; r < 3; r++) for (let i = 0; i < 9; i++) k.paint(C[(i + r) % 4], VF.MATTE).box(-1.1 + i * .275, 1.35 + r * .42, .62, .2, .26, .14); k.paint(0xd8d2c4, VF.MATTE); for (let r = 0; r < 3; r++) k.box(0, 1.2 + r * .42, .62, 2.6, .03, .2); k.paint(0xffe2ae, VF.SIGN).box(0, 2.62, .1, 1.6, .05, .08); k.paint(0xff2018, VF.RED).box(-1.2, 2.8, -.3, .14, .14, .14); return Object.assign(k, { wheels: [], W: 3, L: 1.4 }); },
  cash: () => Object.assign(new Kit().paint(0x3f8f52, VF.MATTE).box(0, 0, 0, .30, .10, .15).box(.05, .10, .02, .30, .10, .15).paint(0xf2efe4, VF.MATTE).box(0, .0, 0, .08, .105, .155), { wheels: [] }),
  med: () => Object.assign(new Kit().paint(0xf4f4f0, VF.MATTE).box(0, 0, 0, .42, .32, .18).paint(0x2fa36a, VF.SIGN).box(0, 0, 0, .22, .07, .2).box(0, 0, 0, .07, .22, .2).paint(0x3a4046, VF.MATTE).box(0, .19, 0, .14, .05, .05), { wheels: [] }),
  crate: () => Object.assign(new Kit().paint(0xffffff, VF.PAINT).box(0, 0, 0, .5, .22, .28).paint(0x23272d, VF.MATTE).box(0, 0, 0, .52, .05, .30).box(0, .14, 0, .16, .05, .05), { wheels: [] }),
  coin: () => { const k = new Kit(); k.paint(0xf2c14b, VF.CHROME); for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283, b = (i + 1) / 14 * 6.283, p = (t, r, z) => [Math.cos(t) * r, Math.sin(t) * r, z]; k.quad(p(a, .24, -.03), p(b, .24, -.03), p(b, .24, .03), p(a, .24, .03)); for (const z of [-.03, .03]) { k.paint(0xf2c14b, VF.CHROME).quad(p(a, .17, z), p(b, .17, z), p(b, .24, z), p(a, .24, z)); k.paint(0x2fa39a, VF.SIGN).quad([0, 0, z * .6], p(a, .17, z * .6), p(b, .17, z * .6), [0, 0, z * .6]); } } return Object.assign(k, { wheels: [] }); },
};
