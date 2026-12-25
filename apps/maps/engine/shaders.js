const head = `#version 300 es
precision highp float; precision highp int;`;
const clipDis = `
uniform vec4 uClip; uniform float uFade; uniform vec4 uFog; uniform float uFogK;
bool gone(vec2 p){ if(p.x<uClip.x||p.y<uClip.y||p.x>=uClip.z||p.y>=uClip.w) return true;
 if(uFade<1.0){ float n=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715)))); if(n>=uFade) return true; } return false; }
vec3 haze(vec3 c,float d){ return mix(c,uFog.rgb,smoothstep(uFog.w,uFog.w*3.2,d)*uFogK); }`;
export const FILL = [`${head}
layout(location=0) in vec2 aP; layout(location=1) in float aS;
uniform mat4 uM; uniform vec4 uC[32]; out vec2 vP; flat out vec4 vC; out float vD;
void main(){ vP=aP; vC=uC[int(aS)]; gl_Position=uM*vec4(aP,0.,1.); vD=gl_Position.w; }`,
`${head}${clipDis}
in vec2 vP; flat in vec4 vC; in float vD; out vec4 o;
void main(){ if(gone(vP)) discard; o=vec4(haze(vC.rgb,vD),1.)*vC.a; }`];
// One instance per segment; the fragment shader measures distance to the segment, so joins and caps come for free.
export const LINE = [`${head}
layout(location=0) in vec4 aL; layout(location=1) in vec4 aQ; // aQ: style, real width dm, distance at start, flags(1 butt start, 2 butt end)
uniform mat4 uM; uniform vec4 uC[64]; uniform vec4 uW[64]; uniform float uPx; uniform float uDm; uniform float uOff; uniform float uDpr;
out vec2 vP; out vec3 vA; flat out vec4 vC; flat out vec4 vH; out float vD; flat out float vS;
void main(){
  int s=int(aQ.x); vec4 w=uW[s]; vec2 d=aL.zw-aL.xy; float len=length(d); vec2 t=len>0.?d/len:vec2(1.,0.), n=vec2(-t.y,t.x);
  float px=w.x; if(w.z>0. && aQ.y>0.) px=mix(px, max(px*.55, aQ.y*uDm), w.z);
  px+=w.y*2.; if(w.x<=0.) px=0.;
  float hw=px*.5, e=hw+1.0; vec2 c=vec2(float(gl_VertexID&1), float(gl_VertexID>>1)*2.-1.);
  int fl=int(aQ.w+.5); float lenPx=len/uPx, ex=(c.x<.5? ((fl&1)!=0?0.:-e) : lenPx+((fl&2)!=0?0.:e));
  vec2 p=aL.xy+(t*ex+n*(c.y*e+uOff))*uPx; vP=p; vA=vec3(ex,c.y*e,lenPx); vC=uC[s]; vC.a*=min(1.,px); vH=vec4(max(hw,.5),w.w,aQ.z/uPx,uPx); vS=aQ.z;
  gl_Position=px<=0.?vec4(2.,2.,2.,1.):uM*vec4(p,0.,1.); vD=gl_Position.w; }`,
`${head}${clipDis}
in vec2 vP; in vec3 vA; flat in vec4 vC; flat in vec4 vH; in float vD; flat in float vS; out vec4 o;
uniform vec2 uProg; uniform vec4 uDone; uniform float uAlpha; uniform float uZf;
void main(){
  if(gone(vP)) discard;
  float a=vA.x, c=vA.y, over=a<0.?-a:max(0.,a-vA.z), d=over>0.?length(vec2(over,c)):abs(c);
  float fw=max(length(vec2(dFdx(c),dFdy(c))),1e-4); int f=int(vH.y+.5); float hw=vH.x, al; vec4 col=vC;
  if((f&2)!=0){ float q=clamp(1.-d/hw,0.,1.); al=q*q*(3.-2.*q); }
  else if((f&4)!=0){ // one-way chevrons, spacing in tile units halves at each zoom so they never slide
    float per=2048.*exp2(-floor(uZf)); float u=(vS+a*vH.w); float m=mod(u,per)-per*.5; m/=vH.w; float ac=abs(c); 
    float ch=max(abs(m+ac*.9)-.85, ac-3.2); float sh=max(abs(c)-.7, max(m, -m-6.)); al=clamp(.5-min(ch,sh)/fw,0.,1.)*.75; if(over>0.) al=0.; }
  else al=clamp((hw-d)/fw+.5,0.,1.);
  if((f&1)!=0){ float per=256.*exp2(-floor(uZf)); float m=mod(vS+a*vH.w,per)/per; float g=fw*vH.w/per; al*=smoothstep(0.,g+.02,m)*(1.-smoothstep(.55,.57+g,m)); }
  if((f&8)!=0){ float per=1536.*exp2(-floor(uZf)); float m=(mod(vS+a*vH.w,per)-per*.5)/vH.w; al=clamp((hw-length(vec2(m,c)))/fw+.5,0.,1.); }
  if(uProg.x>0. && vS+clamp(a,0.,vA.z)*vH.w<uProg.x) col=vec4(uDone.rgb,col.a*uDone.a);
  al*=col.a*uAlpha; if(al<=.002) discard; o=vec4(haze(col.rgb,vD),1.)*al; }`];
const lit = `
uniform mat4 uM; uniform float uRise; uniform float uCap; uniform vec3 uSun; uniform vec4 uShadow; uniform float uAmb; uniform vec3 uWarm; uniform vec3 uCool;
vec3 light(vec3 c,vec3 n){ float l=max(dot(n,normalize(uSun)),0.); return c*mix(uCool,uWarm,clamp(uAmb+(1.-uAmb)*l*1.35,0.,1.)); }
vec4 place(vec2 p,float h){ if(uShadow.a>0.){ vec2 q=p-normalize(uSun.xy)*h*uShadow.w; return uM*vec4(q,0.,1.);} return uM*vec4(p,h,1.); }`;
export const WALL = [`${head}${lit}
layout(location=0) in vec4 aL; layout(location=1) in vec4 aH; // h dm, min dm, tint, -
uniform vec3 uCol; uniform float uEdge; uniform float uM2; out vec3 vC; out vec2 vHt; out float vD; out float vU; flat out float vId;
void main(){ float end=float(gl_VertexID&1), up=uEdge>0.?1.:float(gl_VertexID>>1); vec2 p=mix(aL.xy,aL.zw,end); float top=min(aH.x*.1*uRise,uCap), bot=min(aH.y*.1*uRise,uCap), h=mix(bot,top,up);
  vec2 d=normalize(aL.zw-aL.xy); vec3 n=vec3(d.y,-d.x,0.); vC=light(uCol*(1.+(aH.z-8.)*.006),n); vHt=vec2(h,top); vU=end*length(aL.zw-aL.xy)*uM2; vId=fract(sin(dot(aL.xy,vec2(.129898,.78233)))*4375.85); gl_Position=place(p,h); vD=gl_Position.w; if(uEdge>0.) gl_Position.z-=.0004*gl_Position.w; }`,
`${head}${clipDis}
in vec3 vC; in vec2 vHt; in float vD; in float vU; flat in float vId; out vec4 o; uniform float uAO; uniform float uWin; uniform vec4 uShade; uniform vec4 uEdgeC;
void main(){ if(gone(vec2(0.))) discard; if(uShade.a>0.){ o=vec4(uShade.rgb,1.)*uShade.a; return; } if(uEdgeC.a>0.){ o=vec4(haze(uEdgeC.rgb,vD),1.)*uEdgeC.a; return; }
  float g=1.-uAO*exp(-vHt.x/9.); vec3 c=vC*g;
  // window grid: 3.4 m floors, 3 m bays, faded out before it could alias
  vec2 w=vec2(vU/3.,vHt.x/3.4), fw=fwidth(w); float k=1.-smoothstep(.22,.5,max(fw.x,fw.y)); vec2 f=fract(w), i=floor(w);
  if(vHt.y>11.){ vec2 e=max(fw,.02); float in1=smoothstep(.18-e.x,.18+e.x,f.x)*smoothstep(.82+e.x,.82-e.x,f.x)*smoothstep(.25-e.y,.25+e.y,f.y)*smoothstep(.8+e.y,.8-e.y,f.y);
    if(uWin>.5){ float r=fract(sin(dot(i+vId*91.,vec2(12.9898,78.233)))*43758.5453), t=fract(r*57.); float on=step(.7,r); vec3 lamp=mix(vec3(1.,.78,.46),t>.9?vec3(.55,.93,.95):vec3(1.,.62,.6),step(.72,t)); c=mix(c,lamp,(in1*k*on*.8+(1.-k)*.045)*smoothstep(0.,6.,vHt.x)); }
    else c*=1.-uWin*in1*k; }
  o=vec4(haze(c,vD),1.); }`];
export const ROOF = [`${head}${lit}
layout(location=0) in vec2 aP; layout(location=1) in vec2 aH; uniform vec3 uCol; out vec3 vC; out float vD;
void main(){ float h=min(aH.x*.1*uRise,uCap); vC=light(uCol*(1.+(aH.y-8.)*.006),vec3(0.,0.,1.)); gl_Position=place(aP,h); vD=gl_Position.w; }`,
`${head}${clipDis}
in vec3 vC; in float vD; out vec4 o; uniform vec4 uShade;
void main(){ if(gone(vec2(0.))) discard; if(uShade.a>0.){ o=vec4(uShade.rgb,1.)*uShade.a; return; } o=vec4(haze(vC,vD),1.); }`];
export const TREE = [`${head}
layout(location=0) in vec2 aP; uniform mat4 uM; uniform float uR; uniform float uRise; uniform vec2 uView; uniform float uD; out vec2 vQ; out float vT; out float vD;
void main(){ vec2 c=vec2(float(gl_VertexID&1),float(gl_VertexID>>1))*2.-1.; float k=fract(sin(dot(aP,vec2(12.9898,78.233)))*43758.5453); vT=k; vQ=c;
  vec4 q=uM*vec4(aP,(3.2+k*2.5)*uRise,1.); q.xy+=c*uR*(.75+.5*k)*2./uView*uD; gl_Position=q; vD=q.w; }`,
`${head}${clipDis}
in vec2 vQ; in float vT; in float vD; out vec4 o; uniform vec3 uA; uniform vec3 uB; uniform float uAlpha;
void main(){ float r=length(vQ); float fw=fwidth(r); float al=clamp((1.-r)/fw+.5,0.,1.)*uAlpha; if(al<.02||gone(vec2(0.))) discard;
  float l=dot(vec3(vQ,sqrt(max(0.,1.-r*r))),normalize(vec3(-.5,.6,.65))); o=vec4(haze(mix(uB,uA,smoothstep(-.2,.9,l))*(.94+.12*vT),vD),1.)*al; }`];
export const TEXT = [`${head}
layout(location=0) in vec4 aA; layout(location=1) in vec4 aB; layout(location=2) in vec4 aC; // origin.xy, cos, sin | offset.xy, size.xy | uv px xy, wh ; aD colour,opacity,scale
layout(location=3) in vec4 aD; uniform vec2 uView; uniform vec2 uTex; uniform vec4 uT[36]; out vec2 vU; out float vO; flat out vec4 vF; flat out vec4 vG; flat out float vK;
void main(){ vec2 c=vec2(float(gl_VertexID&1),float(gl_VertexID>>1)); vec2 q=aB.xy+c*aB.zw; vec2 p=aA.xy+vec2(q.x*aA.z-q.y*aA.w,q.x*aA.w+q.y*aA.z);
  gl_Position=vec4(p/uView*vec2(2.,-2.)+vec2(-1.,1.),0.,1.); vU=(aC.xy+c*aC.zw)/uTex; vO=aD.y; vK=aD.z; int i=int(aD.x)*2; vF=uT[i]; vG=uT[i+1]; }`,
`${head}
in vec2 vU; in float vO; flat in vec4 vF; flat in vec4 vG; flat in float vK; uniform sampler2D uS; uniform float uHalo; uniform int uMode; out vec4 o;
void main(){ if(uMode==1){ vec4 t=texture(uS,vU); o=t*vO; return; }
  float d=texture(uS,vU).r, e=.75, g=.7/(vK*16.); // 16 px of distance over the full range
  if(uHalo>0.){ float w=uHalo/(vK*16.); o=vec4(vG.rgb,1.)*smoothstep(e-w-g*1.6,e-w+g*1.6,d)*vO*vG.a; } else o=vec4(vF.rgb,1.)*smoothstep(e-g,e+g,d)*vO; }`];
