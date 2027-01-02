// Ground, building, water and sprite materials. Everything is procedural: no image files.
import * as THREE from 'three';
import { U, material, depthMaterial } from './glsl.js';
import { BLIND_FS, PANE_FS, APRON_FS } from './blind-glsl.js';

const FADE = `out vec2 vFd; // x: cross-fade 0..1, y: 1 = fading out against a replacement
`;
const FADE_FS = `in vec2 vFd;
#ifdef CUT
#define FADEOUT float b0_=bayer(gl_FragCoord.xy); if(vFd.y>.5?b0_<vFd.x:b0_>=vFd.x) discard;
#else
#define FADEOUT
#endif
`;
// ------------------------------------------------------------------ ground
const GROUND_VS = /* glsl */`
in vec3 position; in vec2 aUV; in vec4 aN; in vec4 aM;
out vec3 vP; out vec3 vN; out vec2 vUV; flat out int vMat; out vec2 vK; ${FADE}
void main(){
  vP=position; float L=aM.y; vP.y+=L*.0035; vN=aN.xyz; vUV=aUV; vMat=int(aM.x+.5); vK=aM.zw/255.; vFd=vec2(modelMatrix[0][3],modelMatrix[1][3]);
  gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
  if((vMat==15||vMat==16)&&aM.z>254.5){ // field paint: aUV points outwards, half the width long; far away the line is kept about a pixel wide and fades by the same measure
    float k=1.; if(gl_Position.w>.5){ mat4 V=projectionMatrix*viewMatrix; float h=max(length(aUV),1e-4); vec4 c0=gl_Position,c1=V*vec4(vP+vec3(aUV.x,0.,aUV.y),1.),c2=V*vec4(vP+vec3(-aUV.y,0.,aUV.x)*(.3/h),1.); vec2 s=vec2(projectionMatrix[1][1]/projectionMatrix[0][0],1.)*350.,a=(c1.xy/max(c1.w,.1)-c0.xy/c0.w)*s,b=(c2.xy/max(c2.w,.1)-c0.xy/c0.w)*s;
      k=clamp(.6/max(abs(a.x*b.y-a.y*b.x)/max(length(b),1e-5),1e-4),1.,10.); vP.xz+=aUV*(k-1.); gl_Position=V*vec4(vP,1.); } vUV=vec2(pow(k,-.6),0.); }
  gl_Position.z-=(L*5e-7)*gl_Position.w;
}`;
const GROUND_FS = /* glsl */`
in vec3 vP; in vec3 vN; in vec2 vUV; flat in int vMat; in vec2 vK; ${FADE_FS}
float line(float x,float w,float fw){ return clamp((w-abs(x))/fw+.5,0.,1.); }
vec3 grass(vec2 p,float lush){ vec4 a=nz(p*.021),b=nz(p*.13);
#ifdef LITE
  vec4 c=vec4(.5);
#else
  vec4 c=nz(p*.9);
#endif
  vec3 g=mix(vec3(.170,.225,.065),vec3(.090,.155,.042),a.r); g=mix(g,vec3(.25,.24,.10),smoothstep(.55,.85,b.a)*(1.-lush)*.7); g*=.72+.42*c.g+.25*(b.r-.5);
#ifndef LITE
  float fp=max(fwidth(p.x),fwidth(p.y)),nk=smoothstep(.045,.008,fp); if(nk>0.){ // from close by: blades lying every way, clover, dead tips, earth showing through
    vec2 w=p+(c.rg-.5)*.5; float b1=nz(vec2(w.x*1.3+w.y*.3,w.y*.33)).g,b2=nz(vec2(w.x*.36-w.y*.16,w.y*1.4)+.37).g,bl=max(b1,b2); g*=1.+nk*((bl-.58)*2.1); g=mix(g,vec3(.30,.27,.12),nk*.35*smoothstep(.70,.86,b2)*(1.-lush*.5)); vec4 e=nz(p*.37+.2); g=mix(g,vec3(.060,.135,.050)*(.7+bl*.7),nk*.55*smoothstep(.60,.70,e.a)); g=mix(g,vec3(.17,.125,.08)*(.7+.5*b1),nk*.7*smoothstep(.72,.80,e.r*.7+c.b*.25)*(1.-lush*.6)); }
#endif
  return g; }
vec3 yard(vec2 p){ vec4 a=nz(p*.017),b=nz(p*.11),c=nz(p*1.1); vec3 k=mix(vec3(.255,.248,.232),vec3(.335,.322,.295),a.r)*(.76+.34*c.g+.16*b.a); float w=smoothstep(.60,.80,b.r*.55+a.a*.45)*.45; return w>0.?mix(k,grass(p,.2),w):k; } // open ground nobody mapped: worn asphalt, gravel, weeds
vec3 paving(vec2 p){ vec4 a=nz(p*.017),c=nz(p*.55); vec3 k=mix(vec3(.40,.385,.355),vec3(.31,.30,.285),a.r); vec2 q=p/1.2; vec2 fw=fwidth(q)+1e-4,f=abs(fract(q)-.5); float j=max(line(f.x-.5,.010,fw.x),line(f.y-.5,.010,fw.y)); float near1=smoothstep(.5,.1,max(fw.x,fw.y)); k*=(.90+.14*c.r)*(1.-.45*j*near1);
#ifndef LITE
  if(near1>0.){ vec4 s=nz(p*.13),t=nz(p*2.3); float h=h21(floor(q)+.5); k*=1.+near1*((h-.5)*.16-.20*smoothstep(.56,.74,s.a*.6+s.r*.4)+(t.g-.5)*.10-.45*smoothstep(.80,.84,nz(p*1.9+.3).a*.55+nz(p*4.1).r*.45)*step(.35,h)); k=mix(k,k*vec3(.93,.84,.72),near1*.5*smoothstep(.66,.78,nz(p*.31+.7).g)); } // slab by slab, drinks spilled, gum trodden in, rust
#endif
  return k; }
vec3 asphalt(vec2 p,float d,out float rough){ rough=.86; vec4 a=nz(p*.011);
#ifdef LITE
  float g=.092+.05*(a.r-.5)+.03*(a.a-.5);
#else
  vec4 b=nz(p*.067); float g=.092+.05*(a.r-.5)+.03*(b.a-.5); if(d<70.) g*=mix(.80+.40*nz(p*1.7).g,1.,smoothstep(50.,70.,d)); if(d<45.&&a.a>.52){ vec2 w=(nz(p*.31).rg-.5)*.022; float cr=smoothstep(.030,.0,nz(p*.071+a.rg*.03+w).b)*smoothstep(.56,.74,a.a)*smoothstep(.38,.56,nz(p*.13+.4).r)*smoothstep(45.,25.,d); g*=1.-.34*cr; }
#endif
  return vec3(g,g*.985,g*.96); }
vec3 sand(vec2 p){ vec4 a=nz(p*.03),b=nz(p*.23),c=nz(p*1.3); return mix(vec3(.78,.69,.53),vec3(.66,.565,.42),a.r)*(.84+.14*b.a+.16*c.g); }
vec3 dimple(vec2 p,vec3 N,float d){
#ifdef LITE
  return N;
#endif
  float k=smoothstep(45.,4.,d); if(k<=0.) return N; vec2 g=(nz(p*.55).r-vec2(nz(p*.55+vec2(.012,0.)).r,nz(p*.55+vec2(0.,.012)).r))*2.6; if(d<22.) g+=(nz(p*1.9).a-vec2(nz(p*1.9+vec2(.02,0.)).a,nz(p*1.9+vec2(0.,.02)).a))*1.1*smoothstep(22.,12.,d); return normalize(N+vec3(g.x,0.,g.y)*k*2.4); }
uniform float uFar; precision highp sampler2DArray; uniform sampler2DArray uAir; uniform vec4 uAirX[2]; uniform vec3 uAirT[32];
/** The ground as photographed from the air (linear colour), and how much of it there is: the sharp layer where it is loaded, else the wide one. */
vec4 air(vec2 p,vec2 gx,vec2 gy,out float line){ vec4 o=vec4(0.); line=0.;
  for(int l=0;l<2;l++){ vec4 X=uAirX[l]; if(X.z==0.||o.a>.99) continue; vec2 q=X.xy+p*X.zw; ivec2 i=ivec2(floor(q)); vec3 T=uAirT[l*16+(i.y&3)*4+(i.x&3)]; if(int(T.x+.5*sign(T.x))!=i.x||int(T.y+.5*sign(T.y))!=i.y) continue; vec4 c=textureGrad(uAir,vec3(q*.25,float(l)),gx*X.zw*.25,gy*X.zw*.25); line+=c.a*T.z*(1.-o.a); o.rgb+=c.rgb*T.z*(1.-o.a); o.a+=T.z*(1.-o.a); }
  return o.a>0.?vec4(o.rgb/o.a,o.a):o; }
vec3 shade(vec3 P){
  vec3 N=normalize(vN); vec2 p=P.xz,agx=dFdx(p),agy=dFdy(p); float d=length(uEye-P),rough=.9,spec=.03,ao=1.; vec3 c; float wetK=uWet,pud=0.,emi=0.; vec3 em=vec3(0.);
  float r; vec4 big=nz(p*.0031); int m=vMat;
  if(m==0){ float u=vK.x+(nz(p*.045).r-.5)*.35*step(.12,vK.x); u=smoothstep(.46,.54,u); c=u<=0.?grass(p,.35):u>=1.?yard(p):mix(grass(p,.35),yard(p),u); wetK*=mix(.3,1.,u); }
  else if(m==25){ float hgt0=P.y+1.2; float s=(vK.y*255.-128.)/10.; if(abs(s)<2.2) s+=(nz(p*.09).r-.5)*3.; float land=smoothstep(.6,-.6,s); vec3 l=vec3(0.); if(land>0.){ float u=smoothstep(.42,.55,vK.x+(nz(p*.045).r-.5)*.45); l=u<=0.?grass(p,.35):u>=1.?paving(p):mix(grass(p,.35),paving(p),u); } vec3 sd=sand(p); if(hgt0>-.05&&land<1.) N=normalize(mix(dimple(p,N,d),N,land)); /* footprints belong in the sand, not on the paving behind it */ 
    // dune grass near the back, footprints, damp band and foam line driven by the swell
    bool shore=P.y<-.6; float swell=shore?.16*sin(uTime*.55+p.y*.021+nz(p*.004).r*7.)+.07*sin(uTime*.93-p.y*.05):0.; float wl=-1.3+swell; float hgt=P.y-wl; // no wave reaches higher than that
    if(shore) sd*=mix(.52,1.,smoothstep(.02,.42,hgt+.1*nz(p*.05).r)); rough=mix(.25,.92,smoothstep(.0,.35,hgt)); spec=.04; 
    c=mix(l,sd,smoothstep(-.6,.6,s)); float dep=-1.3-P.y; 
    float foam=0.; if(hgt<.5&&s>0.){ float n=nz(p*.11+vec2(uTime*.02,0.)).a*.60+nz(p*.47-vec2(0.,uTime*.03)).r*.55; foam=smoothstep(.16,.02,abs(hgt-.02))*smoothstep(.30,.62,n)+smoothstep(.05,.0,abs(hgt-.05))*.55; foam+=smoothstep(.75,.2,dep)*smoothstep(-.1,.2,dep)*smoothstep(.62,.80,n)*.5; }
    if(dep>0.) { vec3 wc=mix(vec3(.30,.66,.62),vec3(.05,.42,.47),smoothstep(0.,2.2,dep)); c=mix(c,wc*(.5+.4*uSunDir.y),1.-exp(-dep*.9)); vec2 cq=p*.16; float ca=nz(cq+uTime*.013).b*nz(cq*1.3-uTime*.011).b; c+=vec3(.05,.075,.065)*smoothstep(.40,.0,ca)*exp(-dep*.7)*smoothstep(.1,.5,dep); }
    c=mix(c,vec3(.92),clamp(foam,0.,1.)); }
  else if(m==1){ c=paving(p)*vec3(1.05,1.,.94); }
  else if(m==2||m==15||m==16||m==21||m==24){
    c=asphalt(p,d,rough); 
#ifndef LITE
    if(m==2&&d<140.){ float lanes=max(floor(vK.x*255.+.5),1.); float across=abs(vUV.y); if(vK.y<.002||vK.y>.006){ float lw=3.35; float lp=fract(vUV.y/lw+(mod(lanes,2.)>.5?.5:0.)); float ty=exp(-pow((abs(lp-.5)-.24)*9.,2.)); c*=1.+.10*ty*(nz(vUV*vec2(.01,.3)).r); c*=1.-.13*exp(-pow((lp-.5)*7.,2.));
        if(d<90.){ float nk=smoothstep(90.,45.,d); vec2 lq=vec2(vUV.x/13.,floor(vUV.y/lw+(mod(lanes,2.)>.5?.5:0.))); float id=floor(lq.x),h1=h21(vec2(id,lq.y*7.+floor(lanes+.5))),h2=fract(h1*57.3),h3=fract(h1*191.7); 
          if(h1<.30){ vec2 q=vec2((fract(lq.x)-.5)*13.-(h2-.5)*6.,(lp-.5)*lw-(h3-.5)*1.2),hs=vec2(.7+h3*2.4,.55+h2*.75),q2=abs(q)-hs; float e=max(q2.x,q2.y),fe=fwidth(e)+.004; if(fe<.2){ float in1=smoothstep(fe,-fe,e); c=mix(c,c*(h2<.6?.66:1.22)*(.93+.14*nz(p*2.9).g),in1*nk*.8); c*=1.-.5*nk*smoothstep(.035+fe,.0,abs(e))*smoothstep(.2,.02,fe); } } // dug up and filled, sealed round the edge
          float wob=(nz(vec2(vUV.y*.05,id*.37)).r-.5)*1.3+(nz(vec2(vUV.y*.23,id*.71)).g-.5)*.07,tx=(fract(vUV.x/17.+h21(vec2(floor(lanes+.5),3.)))-.5)*17.+wob,ft=fwidth(vUV.x)+.004; if(ft<.2) c*=1.-.42*nk*smoothstep(.030+ft,.012,abs(tx))*step(.35,nz(vec2(floor(vUV.x/17.)*.13,.4)).r); // cracks across, run with tar
          float ds=exp(-pow((lp-.5)*lw*2.6,2.)); c*=1.-.35*nk*ds*smoothstep(.66,.80,nz(p*.83).a*.6+nz(p*.21).g*.4); } } } // drips down the middle of the lane
#endif
    if(m!=2&&vK.x>.5){ int u=int(vK.y*255.+.5); c=u==23?vec3(.46,.17,.12):u==12?vec3(.10,.28,.42):u==4?sand(p):u==2||u==17?c:grass(p,1.)*vec3(.92,1.06,.85); }
    float wear=.9; if(vK.x>.5) wear=vUV.x; else if(m!=2&&d<120.) wear=smoothstep(.12,.55,nz(p*.19).r+.17); vec2 fw=fwidth(vUV)+1e-4;
    if(m==15) c=mix(c,vec3(.72,.72,.70),wear*.92); if(m==16) c=mix(c,vec3(.78,.52,.10),wear*.92);
    if(m==21){ float f=vUV.x/12.2; float w=fwidth(f)+1e-4; float q=clamp((.125-abs(fract(f)-.5))/w+.5,0.,1.); q=mix(q,.25,smoothstep(.4,1.2,w)); c=mix(c,vec3(.74),q*wear*.92); }
    if(m==24){ float f=vUV.y/1.22; float w=fw.y/1.22; float q=clamp((.25-abs(fract(f)-.5))/w+.5,0.,1.); q=mix(q,.5,smoothstep(.5,1.4,w)); c=mix(c,vec3(.74,.74,.72),q*wear*.9); }
    if(m!=2){ rough=.7; } if(uWet>.01) pud=smoothstep(.50,.66,big.r*.55+nz(p*.043).a*.5); }
  else if(m==3){ c=asphalt(p+31.,d,rough)*1.18; bool bay=vK.x>.5; /* bays along a mapped aisle: x along it, y across */ vec2 q=bay?vec2(vUV.x/2.7,0.):vec2(p.x/2.7,p.y/16.); vec2 fw=fwidth(q)+1e-4; float col=bay?step(3.,abs(vUV.y)):abs(fract(q.y)-.5); float ln=line(abs(fract(q.x)-.5)-.5,.022,fw.x)*step(.17,col); ln=mix(ln,.03,smoothstep(.15,.5,fw.x)); c=mix(c,vec3(.62),ln*.75); if(uWet>.01) pud=smoothstep(.52,.7,big.r*.55+nz(p*.043).a*.5); }
  else if(m==4){ c=sand(p); N=dimple(p,N,d); }
  else if(m==5||m==14||m==18){ 
    vec4 a=nz(p*.05),b=nz(p*.8); c=mix(vec3(.47,.455,.42),vec3(.38,.37,.345),a.r)*(.86+.2*b.g+.1*(a.a-.5)); float t=vK.x*255.; 
    if(m==5&&t>.5&&t<1.5) c*=vec3(1.10,.86,.80); if(m==5&&t>1.5) c*=vec3(.96,.96,.99);
    if(m==18&&t>.5) c=mix(c,vec3(.135,.13,.125),.75);
    if(m!=14){ vec2 q=p/1.52,fw=fwidth(q)+1e-4,f=abs(fract(q)-.5); float j=max(line(f.x-.5,.014,fw.x),line(f.y-.5,.014,fw.y))*smoothstep(.55,.12,max(fw.x,fw.y)); c*=1.-.42*j; float tone=h21(floor(q)); c*=mix(1.,.9+.2*tone,smoothstep(.6,.2,max(fw.x,fw.y)));
#ifndef LITE
      if(d<38.){ float nk=smoothstep(38.,22.,d); vec2 ce=floor(q),lf=fract(q); float hs=h21(ce+7.3); vec4 w1=nz(p*.33),w2=nz(p*2.1); 
        c*=1.-nk*.20*smoothstep(.56,.78,w1.r*.6+w1.a*.5); c=mix(c,c*vec3(1.06,.96,.86),nk*.4*smoothstep(.62,.80,nz(p*.17+.31).a)); // old spills, rust
        if(hs>.80){ float a1=hs*91.; vec2 cd=vec2(cos(a1),sin(a1)); float cw=abs(dot(lf-.5,cd)+(w1.g-.5)*.55+(w2.r-.5)*.05); c*=1.-nk*.55*smoothstep(.011+fw.x,.002,cw); } // a slab that has cracked
        vec2 gq=p/.31,gc=floor(gq); float gh=h21(gc*1.7+3.); if(gh>.90&&d<16.){ vec2 gp=fract(gq)-.5-(vec2(h21(gc+1.),h21(gc+2.))-.5)*.6; c*=1.-.42*smoothstep(.10,.06,length(gp*vec2(1.,1.2+gh)))*smoothstep(16.,10.,d); } // trodden chewing gum
        c*=1.-nk*.22*smoothstep(.40,.5,max(f.x,f.y))*(.4+w2.a); N=normalize(N+vec3(w2.r-.5,0.,w2.g-.5)*.10*nk); }
#endif
      }
    else c*=.92; spec=.035; if(uWet>.01) pud=smoothstep(.62,.72,nz(p*.05+.4).a)*.7; }
  else if(m==6||m==19){ // pool / canal: flat water
    vec2 q=p*(m==6?.35:.06); vec3 n=normalize(vec3((nz(q+uTime*.02).r-.5)*.16+(nz(q*2.3-uTime*.03).a-.5)*.10,1.,(nz(q*1.1-uTime*.017).a-.5)*.2)); float ca=nz(p*.22+uTime*.02).b*nz(p*.29-uTime*.017).b; 
    vec3 base=m==6?mix(vec3(.10,.55,.62),vec3(.30,.80,.82),smoothstep(.4,.0,ca)):vec3(.035,.085,.075); vec3 k=lit(base,N,P,.1,.02,1.,shadow(P,N)); if(m==6) k+=vec3(.05,.55,.62)*lampOn()*1.1/uExposure; float F=.02+.98*pow(1.-clamp(dot(n,normalize(uEye-P)),0.,1.),5.),ok1=0.; vec3 rf=envR(reflect(-normalize(uEye-P),n),.05); if(m==19){ vec3 pl=vec3(0.); for(int i=0;i<4;i++) pl+=planar(P,vec2(n.x*.10,-float(i*i)*.004-abs(n.z)*.05),.8+float(i)*.4,ok1); rf=mix(rf,pl*.25,ok1); } return k+rf*F; }
  else if(m==7) c=grass(p,1.);
  else if(m==8){ c=grass(p,1.)*vec3(.92,1.06,.85); vec2 q=p/9.; float s=step(.5,fract(q.x+q.y)); c*=.93+.14*s; }
  else if(m==9) c=vec3(.10,.235,.062)*(.9+.2*nz(p*.4).r);
  else if(m==10) c=mix(vec3(.060,.075,.030),vec3(.10,.085,.05),nz(p*.08).r)*(.7+.5*nz(p*.7).g), c=mix(c,grass(p,.6)*.85,smoothstep(.35,.7,nz(p*.05+.3).a));
  else if(m==27){ // iron in the street: a round cover, a small valve box, the grating of a drain
    int t=int(vK.x*255.+.5); vec2 q=vUV; float e=max(fwidth(q.x),fwidth(q.y))+1e-3,rr=length(q),al; vec3 ir=vec3(.085,.078,.070)*(.75+.6*nz(p*1.9).g); 
    if(t>200){ float b=abs(fract(q.x*5.)-.5); al=1.; float fr=step(.86,max(abs(q.x),abs(q.y))); c=mix(ir*1.5,vec3(.006),smoothstep(.30-e*3.,.30+e*3.,b)*(1.-fr)*smoothstep(1.,.3,e*3.)); if(fr>.5) c=ir*1.3; }
    else { al=smoothstep(1.+e,1.-e,rr); float ring=smoothstep(.10,.05,abs(rr-.92)),tr=step(.5,fract((q.x+q.y)*3.))*step(.5,fract((q.x-q.y)*3.)); c=ir*(1.+.5*tr*smoothstep(.5,.15,e*3.)*step(rr,.84)); c=mix(c,vec3(.02),ring); c=mix(c,ir*1.7,smoothstep(.05,.02,abs(rr-.80))); }
    float rg; if(al<.5) c=asphalt(p,d,rg)*.8; rough=.5; spec=.12; }
  else if(m==11){ float f=vUV.x*3.; vec4 g=nz(vec2(floor(f)*.13,vUV.y*.06)); c=mix(vec3(.36,.29,.22),vec3(.52,.45,.36),g.r)*(.75+.35*nz(vec2(f*.05,vUV.y*.7)).g); float fw=fwidth(f)+1e-3; c*=1.-.55*line(abs(fract(f)-.5)-.5,.05,fw)*smoothstep(.8,.2,fw); }
  else if(m==12){ float h=vK.x; vec3 a=h<.33?vec3(.10,.28,.42):h<.66?vec3(.12,.34,.20):vec3(.44,.20,.13); c=h>.85?grass(p,1.)*1.1:a*(.88+.2*nz(p*.3).r); spec=.03; }
  else if(m==13) c=mix(vec3(.42,.35,.26),vec3(.33,.28,.21),nz(p*.05).r)*(.75+.45*nz(p*.6).g);
  else if(m==17||m==20){ // poured concrete: walls, piers, parapets, sea wall
    vec2 q=N.y>.5?p:vec2(vUV.x,P.y); vec4 a=nz(q*.05),b=nz(q*vec2(.35,.04)); c=vec3(.50,.485,.45)*(.80+.26*a.r)*(.80+.28*b.a); vec2 e=vec2(vUV.x/6.,P.y/1.2),fw=fwidth(e)+1e-3; if(N.y<.5){ c*=1.-.3*line(abs(fract(e.x)-.5)-.5,.012,fw.x)*smoothstep(.4,.1,fw.x); }
    if(m==20){ c*=mix(.42,1.,smoothstep(-1.35,-.55,P.y+.2*a.a)); c=mix(c,vec3(.10,.13,.07),smoothstep(-.9,-1.3,P.y)*.6); }
    if(N.y<-.5) c*=.75; float t=vK.x*255.; if(t>1.5&&t<2.5){ em=vec3(1.,.86,.62)*step(.8,fract(vUV.x/6.))*smoothstep(.3,.0,abs(fract(P.y*.2)-.6))*1.5/uExposure+c*.25/uExposure; } spec=.03; }
  else if(m==22){ c=vec3(.23,.215,.20)*(.6+.8*nz(p*.9).g); float y=vUV.y; float ty=smoothstep(.55,.45,abs(fract(vUV.x/.7)-.5)*2.)*step(abs(y),1.25); c=mix(c,vec3(.26,.22,.18),ty*.8); float ra=line(abs(y)-.72,.05,fwidth(y)+1e-3); c=mix(c,vec3(.42,.34,.30),ra); }
  else if(m==26){ vec4 a=nz(vec2(vUV.x*.11,P.y*.3)); c=mix(vec3(.17,.16,.145),vec3(.28,.17,.10),smoothstep(.5,.85,a.r))*(.75+.45*a.g); vec2 q=vec2(vUV.x*3.2,P.y*3.2),fw=fwidth(q)+1e-3; float rv=smoothstep(.16,.10,length(fract(q)-.5))*smoothstep(.4,.1,max(fw.x,fw.y)); c*=1.+.35*rv; rough=.6; spec=.08; }
  ${APRON_FS.trim()}
  else if(m==23){ c=vec3(.46,.17,.12)*(.85+.25*nz(p*.5).g); }
  else c=vec3(.4);
  c*=mix(.88+.24*big.a,1.,smoothstep(300.,900.,d)); // large-scale variation against tiling
  if(d>450.&&N.y>.6&&m!=6&&m!=19){ vec3 fl=m==2||m==3||m==15||m==16||m==21||m==24?vec3(.095):m==10?vec3(.075,.10,.045):m==4||m==25?vec3(.62,.55,.42):m==7||m==8||m==9?vec3(.125,.175,.06):m==0?mix(vec3(.13,.17,.065),vec3(.30,.29,.27),clamp(vK.x,0.,1.)):c; c=mix(c,fl,smoothstep(450.,1000.,d)); } // far away: land cover only, a texture would show its repeat
  if(uTintX.w>.5&&N.y>.6&&m!=30&&m!=6&&m!=19&&m!=17&&m!=20&&m!=22&&m!=26&&m!=15&&m!=16&&m!=21&&m!=24&&m!=27){ // measured colour from the air; our texture stays as grain around it
    vec4 T=texture(uTint,(p-uTintX.xy)*uMaskX.zw*8.); vec2 q0=abs(p-uEye.xz)*uMaskX.zw*128.; float tr=T.a*smoothstep(7.4,6.4,max(q0.x,q0.y)); if(uWideX.z>0.&&tr<.98&&d>250.){ vec2 wq=(p-uWideX.xy)*uWideX.zw; vec2 we=min(wq,1.-wq); vec4 Wd=texture(uWide,wq); float wt=Wd.a*smoothstep(0.,.04,min(we.x,we.y))*smoothstep(250.,700.,d); if(m!=2&&m!=3||d>900.){ float s2=tr+(1.-tr)*wt; T.rgb=mix(Wd.rgb,T.rgb,tr/max(s2,1e-3)); tr=s2; } }
    if(m==1||m==2||m==3||m==5||m==14||m==18) tr*=1.-.9*smoothstep(.97,1.05,T.g/(max(T.r,T.b)+1e-4)); // leaf colour over paving is a crown or the lawn beside it
    if(tr>.01){ float grn=smoothstep(-.002,.018,T.g-max(T.r*.97,T.b*1.12)); vec3 l=vec3(.3,.6,.1); vec3 base=c; float mean=dot(c,l); if(m==0){ float lt=dot(T.rgb,l); grn=max(grn,.85*(1.-smoothstep(.10,.17,lt))*(1.-smoothstep(.55,.8,vK.x))); } // a dark spot between houses is a lawn in the shade far more often than paving
      if(m==0||m==25||m==1||m==7||m==13||m==14){ base=grn>=1.?grass(p,.5):m==1||m==14?paving(p):yard(p); if(grn>0.&&grn<1.) base=mix(base,grass(p,.5),grn); mean=mix(.30,.165,grn); } else if(m==2||m==3) mean=.088; else if(m==5||m==18) mean=.37; else if(m==10) mean=.075; else if(m==8||m==9) mean=.17; else if(m==4) mean=.62;
      vec3 k2=T.rgb*clamp(dot(base,l)/mean,.35,1.9); if(d>900.) k2=mix(k2,T.rgb*(.92+.16*nz(p*.004).r),smoothstep(900.,1800.,d)); float amt=d>1400.?1.:m==2||m==3?.45:m==5||m==18?.45:m==23?.2:m==12||m==9||m==8?.5:m==4||m==25?.6:1.; c=mix(c,k2,amt*tr); } }
  if(uAirX[1].z!=0.&&d<420.&&N.y>.6&&(m==0||m==1||m==3||m==7||m==8||m==9||m==12||m==13||m==18||m==23||m==4||m==10||m==17||(m==2||m==15||m==16)&&vK.x>.5&&m!=2||m==2&&(vK.x<.002||vK.y>.002&&vK.y<.006))){ float pl; vec4 A=air(p,agx,agy,pl); if(A.a>0.){ float al=dot(A.rgb,vec3(.3,.6,.1)); vec3 k=A.rgb*(.80/(1.+.95*al*al+.25*al))+.004; /* paper-white concrete in the photo is mid grey in the light of this world */ 
    // the photo says what the ground is and what colour; how it looks from close by is drawn here
    float grn=smoothstep(-.004,.016,k.g-max(k.r*.99,k.b*1.10)),lk=dot(k,vec3(.3,.6,.1)); vec3 gr=grass(p,.6),pv; float soil=smoothstep(1.16,1.30,k.r/(k.b+1e-3)); /* asphalt is grey: what is warm is earth or dry grass */ if(soil>.5) pv=yard(p); else pv=lk<.17?asphalt(p,d,rough):paving(p); float gl=dot(gr,vec3(.3,.6,.1))/.165,pg=dot(pv,vec3(.3,.6,.1))/(soil<=.5&&lk<.17?.088:.30);
    bool turf=m==8||m==9||m==12||m==23; if(m==8&&vK.x>.97) grn=max(grn,1.-smoothstep(.20,.30,lk)); /* the yard before a house: dark in the photo is lawn in the shade of house and tree, only what is bright is paved */  k=mix(k,gr/gl/.165*clamp(lk,.09,.24),(turf?.35:.6)*grn); /* haze takes the green out of a photo: its light and dark stay, the hue is that of grass */ k*=turf?.93+.14*nz(p*2.3).g:mix(clamp(pg,.6,1.4),clamp(gl,.45,1.7),grn);
    float pw=fwidth(pl)+.02,pt=smoothstep(.5-pw,.5+pw,pl); k=mix(k,vec3(.70)*(.88+.18*nz(p*1.1).r),pt*.88);
    c=mix(c,k,A.a*smoothstep(420.,330.,d)); } }
  // as light next to the street as it is in street photos (tools/compare/tone.mjs: median of 75-130 photos): paving, yards and lawns were twice too bright
  if(m!=2&&m!=15&&m!=16&&m!=21&&m!=24&&m!=4&&m!=25&&m!=6&&m!=19&&m!=17&&m!=20){ float l0=dot(c,vec3(.3,.6,.1)); c*=mix(.86,.60,smoothstep(.10,.30,l0)); if(m==0||m==7||m==8||m==9) c*=vec3(1.,1.,.86); }
  float sh=dot(N,uSunDir)>0.?shadow(P,N)*cloudShade(P):0.;
  if(wetK>.01){ c*=mix(1.,.50,wetK*step(.5,N.y)); rough=mix(rough,.34,wetK); }
  vec3 k=lit(c,N,P,rough,spec,ao,sh)+em;
  if(wetK>.01&&N.y>.5){ // wet film: puddles mirror, damp asphalt smears lights vertically
    float pk=wetK*mix(.34,1.,pud); vec2 rp=vec2(0.); if(uRain>.02&&d<60.){ vec2 q=p*2.6; vec2 i=floor(q); vec3 h=h23(i); float t=fract(uTime*1.6+h.z); vec2 f=fract(q)-.25-.5*h.xy; float l=length(f); rp=f/max(l,.02)*sin((l-t*.45)*45.)*smoothstep(.05,.0,abs(l-t*.45))*(1.-t)*uRain; }
    vec3 n=normalize(vec3(rp.x*.35+(nz(p*.6).r-.5)*.10*(1.-pud),1.,rp.y*.35+(nz(p*.6).a-.5)*.10*(1.-pud))); vec3 V=normalize(uEye-P); float F=.028+.97*pow(1.-clamp(dot(n,V),0.,1.),5.); vec3 R=reflect(-V,n);
    vec3 e=envR(R,.2);
#ifdef LITE
    return k+e*F*pk*1.15+localLight(P+vec3(R.x,0.,R.z)*4.)*F*pk*1.6;
#endif
    float ok; vec3 pl=vec3(0.); vec2 o=vec2(n.x,n.z)*.12; 
    float lod=mix(3.2,.8,pud); for(int i=0;i<3;i++) pl+=planar(P,o+vec2(0.,float(i-1)*.03*(1.-pud*.7)),lod,ok); pl/=3.; e=mix(e,pl,ok);
    k+=e*F*pk*1.15; // local lamps seen in the film: sample the light map toward the reflection
    vec3 g=vec3(0.); vec2 dr=normalize(R.xz+1e-5); for(int i=1;i<=4;i++){ float s=float(i)*float(i)*1.6; g+=localLight(vec3(P.x+dr.x*s,0.,P.z+dr.y*s))/(1.+float(i)); } k+=g*F*pk*1.6; }
  return k;
}
void main(){
  FADEOUT
#ifdef CUT
  if(uFar>.5&&uMaskOn>.5&&bayer(gl_FragCoord.xy)<texture(uMask,(vP.xz-uMaskX.xy)*uMaskX.zw).g) discard;
#endif
  put(fogIt(shade(vP),vP),1.);
}`;
export const groundMaterial = (defines, far) => material('ground', GROUND_VS, GROUND_FS, { depthFunc: THREE.LessDepth, defines, uniforms: { uFar: { value: far ? 1 : 0 } } });

// ------------------------------------------------------------------ buildings
const BUILD_VS = /* glsl */`
invariant gl_Position; in vec3 position; in vec2 aUV; in vec4 aN,aB,aC; in vec2 aCen; uniform float uFar; // aCen: middle of the building, far copies only
out vec3 vP; out vec3 vN; out vec2 vUV; out vec3 vC; flat out ivec4 vS; flat out ivec2 vW; ${FADE}
void main(){ vP=position; vN=aN.xyz; vUV=aUV; vC=aC.rgb/255.; vC*=vC*.76; /* walls beside the street in photos: tools/compare/tone.mjs */ vW=ivec2(int(aC.a+.5),int(aN.w*127.+.5)); vS=ivec4(int(aB.x+.5),int(aB.y+.5),int(aB.z+.5),int(aB.w+.5)); vFd=vec2(modelMatrix[0][3],modelMatrix[1][3]);
gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
if(uFar>.5){ if(uMaskOn>.5&&textureLod(uMask,(aCen-uMaskX.xy)*uMaskX.zw,0.).r>.5) gl_Position=vec4(0.,0.,-9.,1.); } // the full building stands here
else if(vS.x==15&&dot(vN,uEye-vP)<0.) gl_Position=vec4(0.,0.,-9.,1.); // the back of a sign
}`;
const BUILD_FS = /* glsl */`
uniform float uFar; float gFog=1.;
in vec3 vP; in vec3 vN; in vec2 vUV; in vec3 vC; flat in ivec4 vS; flat in ivec2 vW; /* first closed bay; rows of windows that fit + 1, 0: all */ ${FADE_FS}
float box1(float f,float a,float b,float w){ return clamp((f-a)/w+.5,0.,1.)*clamp((b-f)/w+.5,0.,1.); }
vec4 gW; float gA=0.; // window rect of the current style, and how far its corners drop below the head of an arch
float win(vec2 f,vec2 w){ if(gA>0.){ float k=(f.x*2.-gW.x-gW.y)/(gW.y-gW.x); f.y+=gA*k*k*step(.5*(gW.z+gW.w),f.y); } float m=box1(f.x,gW.x,gW.y,w.x)*box1(f.y,gW.z,gW.w,w.y); return mix(m,(gW.y-gW.x)*(gW.w-gW.z),smoothstep(.45,1.1,max(w.x,w.y))); }
vec3 room(vec2 f,vec2 sz,vec3 V,vec3 N,float rnd,out float depth){ // interior mapping: one box behind every pane
  vec3 T=normalize(vec3(-N.z,0.,N.x)); vec3 d=-V; vec3 q=vec3(dot(d,T),d.y,-dot(d,N)); q.z=max(q.z,.05); vec3 o=vec3(f*sz,0.); vec3 room=vec3(sz,4.2);
  vec3 t=(mix(vec3(0.),room,step(0.,q))-o)/(q+vec3(1e-5)); float k=min(t.x,min(t.y,t.z)); vec3 h=o+q*k; depth=h.z/room.z; vec3 wallc=mix(vec3(.80,.72,.60),vec3(.62,.70,.78),fract(rnd*7.)); vec3 c=wallc; 
  if(k==t.y) c=q.y>0.?vec3(.95):vec3(.32,.25,.20); else if(k==t.z){ c=wallc*.9; vec2 u=h.xy/sz; float fr=step(abs(u.x-fract(rnd*3.7)*.6-.2),.12)*step(abs(u.y-.55),.13); c=mix(c,.16+.55*h23(vec2(rnd*91.,3.)),fr*.8); c*=mix(.55,1.,step(.28,u.y)); if(sz.y>3.55&&sz.y<3.65){ vec2 g=u*vec2(13.,8.),gi=floor(g),gf=fract(g); float it=step(.12,gf.x)*step(gf.x,.88)*step(gf.y,.35+.5*h21(gi+rnd*31.))*step(u.y,.72); vec3 pr=.25+.7*h23(gi+rnd*77.); c=mix(wallc*.8,pr*pr*.9,it*step(.25,h21(gi*1.7))); c*=mix(1.,.45,step(.88,gf.y)*step(u.y,.75)); } }
  if(sz.y>3.55&&sz.y<3.65&&q.z>.2){ float kz=1.3/q.z; vec2 m=(o+q*kz).xy/sz; float px=abs(m.x-.3-.4*rnd)*sz.x,py=m.y*sz.y; float body=step(px,.20+.05*sin(py*5.))*step(py,1.45)*step(.35,py)+step(length(vec2(px,py-1.62)),.12); if(kz<k&&fract(rnd*5.3)<.6) { c=mix(vec3(.20,.17,.16),(.14+.5*h23(vec2(rnd*13.,1.))),step(py,1.4)); depth=.2; } } return c*(1.-.45*depth); }
#ifdef LITE
#define ROOM(f,sz,V,N,r,dep) vec3(.35,.30,.25)
#else
#define ROOM(f,sz,V,N,r,dep) room(f,sz,V,N,r,dep)
#endif
vec3 shade(vec3 P){
  vec3 N=normalize(vN); if(!gl_FrontFacing&&vS.x==14) N=-N; vec3 V=normalize(uEye-P);
#ifdef SPECIAL
  if(dot(N,V)<0.) N=-N; // drawn without minding which side is out
#endif
  float d=length(uEye-P); int s=vS.x; float seed=float(vS.y)/255.,nf=float(vS.w); vec2 uv=vUV,ce=floor(uv),f=fract(uv),w=fwidth(uv)+1e-4;
  vec3 c=vC,em=vec3(0.); float rough=.85,spec=.03,glass=0.,ao=1.,on=lampOn(),iE=1./uExposure; float day=1.-on;
  vec4 a=nz(vec2(P.x+P.z,P.y)*.045); float SHD=dot(N,uSunDir)>0.?shadow(P,N)*cloudShade(P):0.; vec3 acc=.5+.5*cos(6.2831*(seed*3.+vec3(.0,.33,.67))); acc*=acc;
  float nb=float(vS.z); bool wall=abs(N.y)<.5; vec2 hid=ce+vec2(seed*517.,seed*131.);
#ifdef SPECIAL
  if(s==28){ int k=vS.z; vec2 q=vUV,qw=fwidth(q)+1e-4; float fw=max(qw.x,qw.y); ao=1.-float(vW.x)/255.; wall=abs(N.y)<.5; float sh=SHD*smoothstep(.1,.9,ao+.35);
    if(k==7||k==8){ // wire mesh and iron bars: holes close by, a thinned veil from afar
      float m,cov; if(k==7){ vec2 e=vec2(q.x+q.y,q.x-q.y)*9.,ew=fwidth(e)+1e-3; m=max(box1(abs(fract(e.x)-.5),.42,.6,ew.x),box1(abs(fract(e.y)-.5),.42,.6,ew.y)); cov=mix(m,.3,smoothstep(.5,1.,max(ew.x,ew.y))); }
      else { float b=q.x*7.5,bw=fwidth(b)+1e-3; m=box1(abs(fract(b)-.5),.33,.6,bw); cov=mix(m,.36,smoothstep(.5,1.1,bw)); }
      if(cov<bayer(gl_FragCoord.xy)*.9+.05) discard; return lit(c,N,P,.6,.05,ao,sh); }
    if(k==9){ float pw=mix(.22,1.,on); return lit(c*.55,N,P,.5,.04,ao,sh)+c*(.9+2.6*on)*iE*pw*.6; }
    if(k==12){ vec2 g=abs(fract(q*1.25)-.5),gw=fwidth(q*1.25); float r=length(g); float disc=smoothstep(.43,.36,r),rim=smoothstep(.5,.45,r)-disc; vec3 l=lit(mix(vec3(.05),vec3(.62),rim),N,P,.4,.2,ao,sh); return mix(l,vec3(.55,.58,.60)*(uAmbSky+uSunCol*.10)+vec3(1.,.96,.86)*on*9.*iE,disc*(1.-.3*smoothstep(.3,1.,max(gw.x,gw.y)))); }
    if(k==6){ vec3 rf=envR(reflect(-V,N),.04); float F=.10+.90*pow(1.-clamp(dot(N,V),0.,1.),5.); float h=h21(floor(vec2(q.x/1.5,q.y/3.4))+seed*31.); vec3 in2=vec3(.05,.055,.055)*uAmbSky+vec3(1.,.80,.55)*on*(.15+.5*step(.5,h))*iE; vec3 gl=in2*.6+rf*F*.7; vec2 e=abs(fract(vec2(q.x/1.5,q.y/2.6))-.5); float fr=max(box1(e.x,.478,.6,qw.x/1.5),box1(e.y,.487,.6,qw.y/2.6)); return mix(gl,lit(c,N,P,.5,.1,ao,sh),fr); }
    if(k==1){ vec2 b=vec2(q.x*4.4,q.y*13.); b.x+=.5*step(1.,mod(floor(b.y),2.)); vec2 bw=fwidth(b)+1e-3,bf=abs(fract(b)-.5); float n1=smoothstep(.5,.2,max(bw.x,bw.y)),rn=h21(floor(b)); c*=(.84+.24*a.r)*mix(1.,.70+.5*rn,n1)*mix(1.,mix(1.,.45,step(.93,rn)),n1); c=mix(c,vec3(.34,.29,.25),max(box1(bf.x,.46,.6,bw.x),box1(bf.y,.40,.6,bw.y))*n1*.55); c*=.90+.16*nz(vec2(q.x*.11,q.y*.04)).r; }
    else if(k==2){ vec4 n1=nz(q*.34),n2=nz(q*1.3),n3=nz(q*4.1+.3); float lf=.45*n2.r+.35*n3.g+.2*n1.b; c*=.45+1.15*lf; c=mix(c,c*vec3(1.5,1.25,.7),.5*smoothstep(.55,.8,n2.b)); N=normalize(N+(vec3(n3.r,n3.g,n3.b)-.5)*.9); rough=.95; }
    else if(k==3){ float st=q.y<900.?sin(q.x*.56)*.5+sin(q.y*.56)*.5:0.; c*=1.+.17*clamp(st*3.,-1.,1.)*(1.-.5*uWet); vec4 n1=nz(q*.05),n2=nz(q*.9); c*=.86+.16*n1.r+.14*n2.g; }
    else if(k==4){ vec4 n1=nz(q*.12),n2=nz(q*1.1); c*=.86+.16*n1.g+.12*n2.r; }
    else if(k==5){ float x=q.x/.51,xw=fwidth(x)+1e-3; float g=box1(abs(fract(x)-.5),.41,.6,xw)*smoothstep(.9,.2,xw),top=box1(q.y,.30,.42,qw.y); c*=mix(1.,.28,g)*(.80+.30*h11(floor(x)*3.1+floor(P.y*9.)))*(.86+.5*top); float sl=q.y*14.; c*=1.-.22*step(.5,fract(sl))*smoothstep(.8,.2,fwidth(sl)); }
    else if(k==14){ float x=q.x/.46; c*=.92+.12*a.r; c*=1.-.3*box1(abs(fract(x)-.5),.47,.6,fwidth(x)+1e-3)*smoothstep(.8,.2,fwidth(x)); }
    else if(k==10){ vec4 n2=nz(q*.21); c*=.84+.26*n2.r; if(wall) c*=1.-.20*smoothstep(.5,.85,nz(vec2(q.x*.4,q.y*.03)).g); }
    else if(k==11){ float x=q.x/.45; c*=.90+.14*a.r; c*=1.-.28*box1(abs(fract(x)-.5),.45,.6,fwidth(x)+1e-3)*smoothstep(.9,.3,fwidth(x)); rough=.5; spec=.10; }
    else if(k==13){ vec2 t=vec2(q.x*4.2,q.y*3.); vec2 tw=fwidth(t)+1e-3; float kk=smoothstep(.8,.25,max(tw.x,tw.y)); c*=(.80+.36*h21(floor(t))*kk+.10*a.r)*mix(1.,.50+.62*sin(fract(t.x)*3.1416),kk)*mix(1.,.74+.36*fract(t.y),kk); rough=.7; spec=.05; }
    else { c*=.93+.12*a.r; if(wall) c*=1.-.10*smoothstep(.5,.9,nz(vec2(q.x*.3,q.y*.05)).r); rough=.6; spec=.06; }
    if(uWet>.01&&N.y>.4) c*=1.-.3*uWet; return lit(c,N,P,rough,spec,ao,sh); }
#endif
  if(wall&&(s==20||s==21||s==23||s==24)&&dot(vC,vec3(.33))>.30) c*=vec3(1.10,1.,.82); // pale stone stays warm in the blue light of a shaded street
  if((s<=7||s==18||s==20||s==21||s==24)&&wall){
    nb=float(vS.z&3); int gap=vS.z>>2; bool top=uv.y>=(vW.y>0?float(vW.y-1):nf)-.001,shut=gap>0&&ce.y<.5&&ce.x>=float(vW.x)&&ce.x<float(vW.x+gap)&&!(nb>1.5&&d>170.),hasW=fwidth(vUV.x)>0.&&!top&&!shut; float h=h21(hid),h2=h21(hid+71.); bool g0=ce.y<.5; bool shop=false; vec2 sz=vec2(3.3,3.2); vec3 frame=vec3(.86); float litP=.34; vec3 warm=mix(vec3(1.,.70,.38),vec3(1.,.86,.66),h2); vec3 glassT=vec3(.045,.06,.07); float refl=1.;
    gW=vec4(.2,.8,.3,.78);
    if(s==0){ gW=h21(vec2(ce.x+.5,seed*71.))>.55?vec4(.27,.73,.31,.75):vec4(.34,.66,.31,.75); /* a wide one here, a narrow one there, the same on every floor */ if(nf<2.5&&h21(vec2(ce.x+3.5,seed*37.))>.78) hasW=false; c*=.92+.16*a.r; litP=.5; if(h>.72&&nf<1.5) hasW=false; float sh2=box1(f.x,.17,.265,w.x)+box1(f.x,.735,.83,w.x); c=mix(c,mix(vec3(.10,.13,.15),acc*.35,.45),sh2*box1(f.y,.33,.75,w.y)*step(.45,seed)*float(hasW)*step(.5,1.5-max(w.x,w.y)*2.)); }
    else if(s==1){ gW=seed>.5?vec4(.10,.90,.32,.76):vec4(.20,.80,.28,.76); sz=vec2(3.1,3.5); float band=box1(f.y,.84,.90,w.y)+box1(f.y,.93,.96,w.y); c=mix(c,mix(vec3(.93),acc*.8+.15,step(.5,seed)),band*.85); c*=.95+.1*a.r; if(g0&&nb>.5) shop=true; litP=.45; }
    else if(s==2){ gW=vec4(.03,.97,.24,.985); sz=vec2(1.6,3.9); vec3 t=seed<.35?vec3(.05,.11,.15):seed<.6?vec3(.045,.12,.115):seed<.8?vec3(.10,.085,.065):vec3(.05,.06,.075); glassT=t; float dk=step(dot(vC,vec3(.33)),.03); c=mix(mix(t*1.6,vC*1.6,.5),vec3(.62),step(.95,seed)*.6); if(dk>.5){ t=vec3(.018,.019,.022); glassT=t; c=vec3(.022,.021,.021); } frame=vec3(.5); h=h21(vec2(floor(hid.x/5.),hid.y)); litP=.30; refl=1.5; if(g0&&nb>.5) shop=true; }
    else if(s==3){ gW=vec4(.07,.93,.03,.80); sz=vec2(3.6,3.15); glassT=vec3(.05,.075,.09); c=mix(c,vec3(.93),box1(f.y,.86,1.,w.y)); if(seed>.55&&mod(ce.x+floor(seed*9.),4.)<.5) { hasW=false; c*=.93; } litP=.36; refl=1.25; if(g0&&nb>.5) shop=true; }
    else if(s==4){ gW=seed>.5?vec4(-.1,1.1,.34,.84):vec4(.16,.84,.26,.82); sz=vec2(2.9,3.8); h=h21(vec2(floor(hid.x/3.),hid.y)); litP=.32; c*=.9+.15*a.r; if(g0&&nb>.5) shop=true; }
    else if(s==5){ gW=vec4(.15,.85,.72,.88); sz=vec2(6.,5.5); litP=.22; if(seed>.35&&seed<.62){ vec2 b=vec2((P.x+P.z)*4.,P.y*12.); b.x+=.5*step(.5,fract(b.y*.5)); vec2 bw=fwidth(b)+1e-3,bf=abs(fract(b)-.5); float mo=max(box1(bf.x,.45,.6,bw.x),box1(bf.y,.42,.6,bw.y))*smoothstep(.9,.3,max(bw.x,bw.y)); c=mix(c*(.8+.4*h21(floor(b))),vec3(.55),mo*.5); } else { float r=(P.x+P.z)*3.2; c*=1.-.14*smoothstep(.8,.2,fwidth(r))*step(.5,fract(r)); }
      if(g0&&nb>.5&&h<.42){ float dr=box1(f.x,.14,.86,w.x)*box1(f.y,-.2,.66,w.y); float sl=fract(P.y*4.5); vec3 dc=mix(vec3(.55,.56,.57),acc*.5,step(.6,h2)); c=mix(c,dc*(.75+.35*sl),dr); if(f.y<.7) hasW=false; } else if(g0&&f.y<.6) hasW=hasW&&f.y>.6; }
    else if(s==6){ gW=vec4(.18,.82,.4,.8); sz=vec2(4.2,4.6); if(g0) shop=nb>.5; if(!shop){ hid.x=hid.x*2.+step(.5,f.x); h=h21(hid); h2=h21(hid+71.); f.x=fract(f.x*2.); w.x*=2.; sz.x=2.1; gW=vec4(.26,.74,.28,.78); } c*=.93+.12*a.r; litP=.5; }
    else if(s==7){ gW=vec4(.03,.97,.36,.86); sz=vec2(5.4,3.1); if(hasW){ float m=win(f,w); float dep; vec3 r=ROOM(f,sz,V,N,h,dep); vec3 o=r*(.03*uAmbSky+vec3(.55,.62,.60)*on*.55*iE*(.6+.4*step(.3,h2))); c*=.9+.15*a.r; vec3 k=lit(c,N,P,.9,.02,1.,SHD); return mix(k,o,m); } }
    else if(s==20){ gW=seed>.6?vec4(.27,.73,.24,.76):vec4(.22,.78,.22,.74); if(nf<4.5){ gW=vec4(.29,.71,.20,.82); gA=seed<.35?.05:seed<.5?.15:0.; } /* low and old: tall sashes, some under a flat or a round arch */ sz=vec2(2.5,3.4); litP=.42; frame=vec3(.80,.78,.72); bool pale=dot(vC,vec3(.33))>.38&&vC.r-vC.b<vC.r*.38; /* dressed stone is pale and grey; buff and tan brick stays brick */ vec2 bq=vec2(vUV.x*2.5*4.4,P.y*(pale?2.2:13.)); if(pale) bq.x*=.32; bq.x+=.5*step(1.,mod(floor(bq.y),2.)); vec2 bw=fwidth(bq)+1e-3,bf=abs(fract(bq)-.5); float near1=smoothstep(.5,.2,max(bw.x,bw.y)); float mo=max(box1(bf.x,.46,.6,bw.x),box1(bf.y,pale?.47:.40,.6,bw.y))*near1; c*=(.86+.20*a.r)*mix(1.,.80+.40*h21(floor(bq)),near1*(pale?.35:1.)); c=mix(c,vec3(.42,.39,.35)*(pale?1.3:.85),mo*.55);
      float lin=box1(f.x,gW.x-.05,gW.y+.05,w.x)*(box1(f.y,gW.w+.02,gW.w+.10,w.y)+box1(f.y,gW.z-.065,gW.z-.02,w.y)); c=mix(c,vec3(.56,.52,.44),lin*.85*float(hasW)); if(g0&&nb>1.5) shop=true; }
    else if(s==21){ gW=g0?vec4(.29,.71,.30,.84):vec4(.29,.71,.10,.80); if(g0) c*=1.-.20*(1.-smoothstep(.17,.17+w.y,f.y)); sz=vec2(2.3,3.4); litP=.45; frame=vec3(.92,.90,.84); vec2 bq=vec2(vUV.x*2.3*.9,P.y*2.0); bq.x+=.5*step(1.,mod(floor(bq.y),2.)); vec2 bw=fwidth(bq)+1e-3,bf=abs(fract(bq)-.5); float mo=max(box1(bf.x,.485,.6,bw.x),box1(bf.y,.47,.6,bw.y))*smoothstep(.8,.2,max(bw.x,bw.y)); c*=(.92+.14*a.r)*(1.-.22*mo); float su=(box1(f.x,gW.x-.05,gW.y+.05,w.x)-box1(f.x,gW.x,gW.y,w.x))*box1(f.y,gW.z-.03,gW.w+.05,w.y)+box1(f.x,gW.x-.05,gW.y+.05,w.x)*(box1(f.y,gW.w,gW.w+.05,w.y)+box1(f.y,gW.z-.035,gW.z,w.y)); c=mix(c,vec3(.90,.86,.76),su*.5*float(hasW)); if(g0&&nb>1.5) shop=true; }
    else if(s==24){ gW=vec4(.08,.92,.24,.80); sz=vec2(3.4,3.7); litP=.38; frame=vec3(.88); bool pale=dot(vC,vec3(.33))>.38; if(!pale){ vec2 bq=vec2(vUV.x*3.6*4.4,P.y*13.); bq.x+=.5*step(1.,mod(floor(bq.y),2.)); vec2 bw=fwidth(bq)+1e-3,bf=abs(fract(bq)-.5); float n1=smoothstep(.5,.2,max(bw.x,bw.y)); c*=mix(1.,.82+.36*h21(floor(bq)),n1); c=mix(c,vec3(.36,.33,.30),max(box1(bf.x,.46,.6,bw.x),box1(bf.y,.40,.6,bw.y))*n1*.5); } bool oldS=!pale&&nf<6.5&&seed<.8; if(!oldS||nf<1.5||g0) c=mix(c,vec3(.60,.57,.50),(oldS?box1(f.y,.93,1.,w.y):box1(f.y,.17,.24,w.y))*.8); if(mod(ce.x+floor(seed*9.),7.)<.5) hasW=false; if(oldS){ // the brick school of before the war: tall single sashes, brick between them, stone sills, a stone course over the ground floor
      hid.x=hid.x*2.+step(.5,f.x); h=h21(hid); h2=h21(hid+71.); f.x=fract(f.x*2.); w.x*=2.; sz.x=1.8; gW=vec4(.19,.81,.20,.86); if(hasW) c=mix(c,vec3(.60,.57,.50),box1(f.x,.13,.87,w.x)*box1(f.y,.155,.195,w.y)*.85); } }
    else { gW=seed>.7?vec4(.18,.82,.27,.76):seed>.35?vec4(.25,.75,.25,.77):vec4(.31,.69,.22,.79); c*=.93+.13*a.r; float ac=box1(f.x,.38,.62,w.x)*box1(f.y,.12,.25,w.y)*step(.6,h2)*smoothstep(.3,.1,w.x); c=mix(c,vec3(.6),ac*float(hasW)); if(g0&&nb>.5&&seed>.4) shop=true; litP=.42; }
    if(shut) shop=false; if(uv.x==0.) hasW=false; if(fwidth(uv.x)<1e-6) hasW=false;
    // weathering: streaks under sills, dirt at the foot
    
#ifndef LITE
    c*=1.-.16*smoothstep(.45,.9,nz(vec2((P.x+P.z)*.22,P.y*.012)).r)*(1.-.5*step(1.5,float(s)));
#endif
    c*=mix(.72,1.,smoothstep(-.1,1.1,P.y+.5*a.a));
    if(shop){ gW=vec4(.035,.965,.10,.74); sz=vec2(4.,3.6); frame=vec3(.12); litP=.86; warm=mix(vec3(1.,.82,.58),h23(hid)*.6+.5,step(.7,h2)*.8); if(f.y>.76) c=mix(c,acc*.6+.06,.65); }
    if(hasW||shop){
      float m=win(f,w); vec2 fr=vec2(.03)+w*.5; float fm=win(f+vec2(0.),w); vec4 G=gW; gW=vec4(G.x-.028,G.y+.028,G.z-.028,G.w+.028); float outer=win(f,w); gW=G; if(s!=2) c=mix(c,frame*mix(vec3(1.),vC,.25),(outer-m)*smoothstep(.35,.1,max(w.x,w.y))); 
      float mull=s==2?0.:box1(abs(f.x-.5),-.1,.012,w.x)*m*smoothstep(.3,.08,w.x); 
      if(s==0||s==18||s==20||s==21||s==24&&sz.x<2.||s==6&&!shop){ float gy=(f.y-gW.z)/(gW.w-gW.z),wy=w.y/(gW.w-gW.z); mull=max(mull*step(1.15,(gW.y-gW.x)*sz.x),box1(abs(gy-.5),-1.,.022,wy)*m*smoothstep(.5,.12,wy)); } // two sashes, one above the other; a post only where the opening is wide
      float isLit=step(h,litP); float cur=step(.62,h2)*step(1.-(.25+.6*fract(h2*37.)),(f.y-gW.z)/(gW.w-gW.z))*step(.1,float(s==0||s==3||s==18||s==1||s==20||s==21)); float dep=.5; vec3 in_; float close=smoothstep(.34,.12,max(w.x,w.y)); 
      vec3 avg=vec3(.35,.30,.25); close*=smoothstep(110.,70.,d); if(close>0.&&m>0.) in_=mix(avg,ROOM(f,sz,V,N,h2,dep),close); else in_=avg; if(cur>.5&&!shop) in_=mix(in_,vec3(.72,.69,.62),.8); // a blind, let down by a different amount everywhere
      vec3 Ng=normalize(N+ (h23(hid)-.5)*.018); vec3 rf=envR(reflect(-V,Ng),.05); if(s!=2) rf=mix(rf,vec3(dot(rf,vec3(.3,.55,.15)))*vec3(1.04,1.,.94)*.62,.7*smoothstep(70.,25.,P.y)); /* down in the street a pane shows the houses opposite, not blue sky */ float F=.07+.93*pow(1.-clamp(dot(N,V),0.,1.),5.); F=min(1.,F*refl+(s==2?(dot(vC,vec3(.33))<.03?.05:.22):s==3?.10:.03));
      vec3 gl=in_*glassT*7.*(uAmbSky*.38+uSunCol*.05)+rf*F; float fw1=smoothstep(.5,1.3,max(w.x,w.y)); float patchy=on>0.?smoothstep(.25,.8,nz(hid*vec2(.031,.047)).r)*1.3:0.; float amt=mix(isLit*step(.12,patchy),litP*patchy*1.35,fw1); float br=(shop?1.25:.38+.95*h2*h2)*(s==2||s==4?.8:1.);
      if(s==2||s==4) warm=mix(warm,vec3(.82,.92,1.),.65*step(.35,h2)); float late=shop?1.:.92; gl+=in_*warm*amt*br*on*late*2.0*iE; gl+=shop?in_*warm*.42*(1.-on)*uAmbSky:vec3(0.);
      gl=mix(gl,s==0||s==18||s==20||s==21||s==24&&sz.x<2.||s==6?frame*.5*(uAmbSky+uSunCol*.10):vec3(.10),mull*.8); float sh=SHD; vec3 k=lit(c,N,P,rough,spec,1.,sh); vec3 H=normalize(V+uSunDir); gl+=uSunCol*sh*min(pow(max(dot(Ng,H),0.),420.)*12.*F,1.2); return mix(k,gl,m*(1.-0.)); }
  }
  else if(s==29){ // painted boards, one over the next, with a board on the corner
    float y=P.y/.125,w2=fwidth(y)+1e-3,n1=smoothstep(.9,.25,w2); c*=.94+.12*a.r; c*=1.-.34*box1(fract(y),-1.,.11,w2)*n1+.05*(fract(y)-.5)*n1; c*=mix(1.,.94+.1*h21(vec2(floor(y),floor((P.x+P.z)*.3)+seed*9.)),n1); c*=mix(.74,1.,smoothstep(-.1,1.,P.y+.4*a.a)); rough=.7; }
  else if(s==27){ // one window or door of its own size: uv in metres from the corner of the opening
    int k=int(nb+.5)&7,ar=(int(nb+.5)>>3)&3,tr=int(nb+.5)>>5; float W=float(vS.w)*.02,H=float(vW.x)*.02; vec2 px=fwidth(vUV)+1e-4; float e1=max(px.x,px.y); vec2 q=vUV; vec3 Ts=vec3(-N.z,0.,N.x); float cx=q.x/W*2.-1.,cut=ar==1?.16*min(W,1.6)*cx*cx:ar==2?W*.5*(1.-sqrt(max(0.,1.-cx*cx))):ar==3?H*.5*(1.-sqrt(max(0.,1.-cx*cx))):0.; float yt=q.y+cut; // arched head: the top falls towards the corners
    float ins=box1(q.x,0.,W,px.x)*box1(yt,k==7?-1.:0.,H,px.y)*(k==7?1.:box1(q.y,0.,H,px.y)); bool side=q.x<0.||q.x>W; float cutO=cut; if(side&&ar==2) cutO=9.;
    float trim=0.; vec3 tc=vec3(.56,.52,.43); // tr 0: brick on end over it, stone sill 1: stone sill and lintel 2: painted boards all round 3: thin metal 4: stone all round 5: brick with a stone sill, no lintel
    float sill=box1(q.x,-.09,W+.09,px.x)*box1(q.y,-.13,0.,px.y)*(k==7?0.:1.),head=box1(q.x,-.12,W+.12,px.x)*box1(q.y+min(cut,.3),H,H+(tr==2?.16:.21),px.y),jamb=(box1(q.x,-.12,0.,px.x)+box1(q.x,W,W+.12,px.x))*box1(q.y,k==7?-1.:-.1,H+.02-cutO*0.,px.y);
    if(tr==0||ar>0&&tr==3){ trim=max(sill,head); if(q.y>H*.5){ tc=vC*0.+mix(vec3(.20,.085,.06),vec3(.30,.20,.13),step(.5,fract(seed*7.)))*(.8+.35*h11(floor((q.x+.12)/.075)+seed*9.)); tc=mix(tc,vec3(.33,.30,.27),box1(abs(fract((q.x+.12)/.075)-.5),.42,.6,px.x/.075)*smoothstep(.06,.02,px.x)); } } else if(tr==1) trim=max(sill,head); else if(tr==2){ trim=max(max(sill,head),jamb); tc=vC; } else if(tr==3){ trim=0.; } else if(tr==4) trim=max(max(sill,head),jamb); else trim=sill;
    // the quads cover exactly the opening and its surround (openings.js): no holes in this shader, they would cost a phone or a Mac its early depth test
    float sn=max(dot(uSunDir,N),.08); const float R=.11; vec2 so=vec2(dot(uSunDir,Ts),uSunDir.y)/sn*R; float rec=step(0.,q.x+so.x)*step(q.x+so.x,W)*step(yt+so.y,H); // the reveal throws its shadow on the glass
    if(ins<.5){ c=tc*(.92+.14*a.r); if(tr!=2) c*=1.-.12*step(.5,fract(q.x*.7+seed)); return lit(c,N,P,.8,.03,1.-.25*step(q.y,-.11),SHD); }
#ifndef LITE
    // frame and glass stand back in the wall: what the eye meets first is the side of the opening, its head or its sill
    if(d<55.){ float Rv=(k==7?.16:.13)*smoothstep(55.,35.,d); vec2 mv=-vec2(dot(V,Ts),V.y)/max(dot(V,N),.12)*Rv,g=q+mv; float c2=g.x/W*2.-1.,k2=ar==1?.16*min(W,1.6)*c2*c2:ar==2?W*.5*(1.-sqrt(max(0.,1.-c2*c2))):ar==3?H*.5*(1.-sqrt(max(0.,1.-c2*c2))):0.,lo=ar==3?k2:k==7?-9.:0.; if(g.x<0.||g.x>W||g.y+k2>H||g.y<lo){
      vec3 rc=tr==0?vec3(.26,.13,.09):tr==2?vC:tr==1||tr==4?tc:mix(vec3(.60,.58,.53),vC,.35); bool sd=g.x<0.||g.x>W,bt=g.y<lo&&!sd; float tt=sd?(g.x<0.?-q.x/min(mv.x,-1e-4):(W-q.x)/max(mv.x,1e-4)):bt?(lo-q.y)/min(mv.y,-1e-4):(H-k2-q.y)/max(mv.y,1e-4); tt=clamp(tt,0.,1.); vec3 Nr=sd?Ts*(g.x<0.?1.:-1.):vec3(0.,bt?1.:-1.,0.); float sunIn=step(0.,dot(Nr,uSunDir))*step(0.,dot(N,uSunDir)); if(k==7&&bt) return lit(tc,N,P,.8,.02,.6,SHD);
      return lit(rc*(.9+.14*a.r),normalize(Nr+N*.35),P,.85,.02,mix(.92,.55,tt),SHD*sunIn*step(tt,.75)); }
    q=g; cx=c2; cut=k2; yt=q.y+cut; rec=step(0.,q.x+so.x)*step(q.x+so.x,W)*step(yt+so.y,H); }
#endif
    float aoR=mix(.55,1.,smoothstep(0.,.16,H-yt))*mix(.75,1.,smoothstep(0.,.08,min(q.x,W-q.x))); float sh=SHD*rec; vec3 fc=vC; float fr=.055; vec2 b=vec2(q.x,q.y); float bars=0.,hr=h21(floor(P.xz*3.)+seed*31.),h2=h11(hr*57.+seed*11.);
    if(k==7){ // door: panels, perhaps a light in it, a transom over it when it is tall
      float dh=H>2.45?2.1:H; float leaf=box1(q.y,-1.,dh-.03,px.y)*box1(q.x,.05,W-.05,px.x); vec2 u=vec2(q.x/W,q.y/dh); bool two=W>1.45; if(two) u.x=fract(u.x*2.); int ty=int(seed*3.99); float lightD=ty==0?box1(u.x,.2,.8,px.x/W)*box1(u.y,.5,.9,px.y/dh):ty==1?box1(u.x,.16,.84,px.x/W)*box1(u.y,.12,.92,px.y/dh):ty==2?box1(u.x,.25,.75,px.x/W)*box1(u.y,.78,.9,px.y/dh):0.; lightD*=leaf; float tra=box1(q.y,dh+.05,H-.05,px.y)*box1(q.x,.06,W-.06,px.x);
      vec2 pu=vec2(fract(u.x*2.),fract(u.y*3.)); float pan=box1(pu.x,.16,.84,px.x/W*2.)*box1(pu.y,.12,.88,px.y/dh*3.)-box1(pu.x,.22,.78,px.x/W*2.)*box1(pu.y,.17,.83,px.y/dh*3.); c=mix(mix(vec3(.80),vC,.25),vC,leaf)*(.9+.12*a.r); c*=1.-.35*pan*leaf*(1.-lightD)*float(ty!=1); if(two) c*=1.-.6*box1(abs(q.x-W*.5),-1.,.008,px.x)*leaf; float kn=step(length(vec2(q.x-(two?W*.5-.07:W*.88),q.y-1.)),.035); c=mix(c,vec3(.45,.36,.18),kn);
      float gm=max(lightD,tra); vec3 rf=envR(reflect(-V,N),.06); vec3 gl=vec3(.035,.04,.045)*uAmbSky+rf*(.08+.5*pow(1.-clamp(dot(N,V),0.,1.),5.))+vec3(1.,.74,.42)*on*.55*iE*step(.35,hr); return mix(lit(c,N,P,.5,.05,aoR,sh),gl*aoR,gm); }
    float n=k==1?max(2.,floor(W/.92+.5)):k==3?max(1.,floor(W/.85+.5)):1.; float pw=W/n,ci=floor(q.x/pw),lx=q.x-ci*pw,ly=q.y,ph=H,pc=ci; // k 0: sash 1: sashes side by side 2: a wide fixed pane between two sashes 3: casements 4: glass block 5: small panes 6: one large pane
    if(k==2){ float fl=W*.22; if(q.x<fl){ pw=fl; lx=q.x; pc=0.; } else if(q.x>W-fl){ pw=fl; lx=q.x-W+fl; pc=2.; } else { pw=W-2.*fl; lx=q.x-fl; pc=1.; } }
    hr=h21(vec2(hr*91.,pc)+seed); h2=h11(hr*57.+seed*11.); float fx=min(lx,pw-lx); bars=max(1.-smoothstep(fr-px.x,fr+px.x,fx),1.-smoothstep(fr-px.y,fr+px.y,min(ar==3?ly-cut:ly,ph-cut-ly)));
    bool sashy=k==0||k==1||k==5||k==2&&pc!=1.; float mid=ph*.5; if(sashy) bars=max(bars,box1(abs(ly-mid),-1.,.028,px.y)); if(k==3&&H>1.7) bars=max(bars,box1(abs(ly-H*.76),-1.,.03,px.y)); if(k==2&&pc==1.&&H>1.5) bars=max(bars,box1(abs(ly-H*.80),-1.,.022,px.y)*step(.5,fract(seed*5.)));
    if(k==5){ float gx=pw/3.,gy=mid/2.; bars=max(bars,max(box1(abs(fract(lx/gx+.5)-.5)*gx,-1.,.011,px.x),box1(abs(fract(ly/gy+.5)-.5)*gy,-1.,.011,px.y))*smoothstep(.05,.015,e1)); }
    if(k==4){ float gx=W/max(1.,floor(W/.2+.5)),gy=H/max(1.,floor(H/.2+.5)); float jn=max(box1(abs(fract(q.x/gx)-.5),.44,.6,px.x/gx),box1(abs(fract(q.y/gy)-.5),.44,.6,px.y/gy)); vec2 cc=vec2(fract(q.x/gx)-.5,fract(q.y/gy)-.5); c=mix(vec3(.30,.38,.37)*(.75+.5*length(cc))+.05*h21(floor(q/vec2(gx,gy))),vec3(.42),jn); return lit(c,N,P,.25,.1,aoR,sh)+envR(reflect(-V,N),.3)*.07+vec3(.9,.95,.8)*on*.22*iE*step(.5,hr)*(1.-jn); }
    float isLit=step(hr,.42)*step(.12,nz(vec2(seed*9.,P.y*.01+P.x*.004)).r),blind=step(.40,h2)*step(1.-(.15+.75*fract(h2*37.)),ly/ph),drape=step(.72,fract(h2*13.))*step(.30,abs(lx/pw-.5))*(1.-blind); float dep=.5; vec3 in_=vec3(.30,.26,.22); float close=smoothstep(70.,40.,d);
    if(close>0.) in_=mix(in_,ROOM(vec2(q.x/W,q.y/H*.62+.2),vec2(max(W,2.2),2.7),V,N,h2,dep),close); in_=mix(in_,vec3(.70,.67,.60)*(.9+.1*step(.5,fract(ly*18.))*smoothstep(.03,.008,px.y)),blind*.86); in_=mix(in_,mix(vec3(.62,.58,.50),h23(vec2(seed*7.,hr))*.5+.15,step(.6,fract(h2*5.)))*(.85+.25*sin(lx*70.)*smoothstep(.03,.01,px.x)),drape*.9);
    vec3 Ng=normalize(N+(h23(vec2(hr,h2))-.5)*.02); vec3 rf=envR(reflect(-V,Ng),.04); rf=mix(rf,vec3(dot(rf,vec3(.3,.55,.15)))*vec3(1.03,1.,.95)*.6,.72*smoothstep(40.,18.,P.y)); float F=.07+.93*pow(1.-clamp(dot(N,V),0.,1.),5.); vec3 gl=in_*mix(vec3(.30,.34,.34),vec3(.62),max(blind,drape))*(uAmbSky*.55+uSunCol*.10*sh)*aoR+rf*min(1.,F+.05)*aoR; vec3 warm=mix(vec3(1.,.70,.38),vec3(1.,.87,.68),h2); gl+=in_*warm*isLit*(.45+.9*h2*h2)*on*1.9*iE; vec3 Hh=normalize(V+uSunDir); gl+=uSunCol*sh*min(pow(max(dot(Ng,Hh),0.),420.)*12.*F,1.);
    fc*=(.94+.1*a.r); return mix(gl,lit(fc,N,P,.55,.04,aoR,sh),clamp(bars,0.,1.)); }
  ${BLIND_FS.trim()}
  ${PANE_FS.trim()}
  else if(s==22){ // shop front: painted timber and glass with a room behind it that shows the trade
    float W=max(nf*.1,1.),x=uv.x,y=uv.y; int k=int(nb+.5); vec2 px=fwidth(uv)+1e-3; float blur=smoothstep(.05,.35,max(px.x,px.y));
    if(k==8){ float dr=box1(x,.12,W-.12,px.x)*box1(y,-1.,3.35,px.y); float n=max(1.,floor(W/3.+.5)),pn=y/3.35*4.; float gr=max(box1(abs(fract(pn)-.5),.46,.6,fwidth(pn)),box1(abs(fract(x/W*n)-.5),.485,.6,fwidth(x/W*n))); c=mix(vec3(.62,.60,.56)*mix(vC,vec3(1.),.4),vC*(.9+.12*step(.5,fract(y*5.))*(1.-blur)),dr); c*=1.-.45*gr*dr*(1.-blur); float wn=dr*box1(pn,2.18,2.82,fwidth(pn))*box1(abs(fract(x/W*n*3.)-.5),-1.,.36,fwidth(x/W*n*3.))*step(.5,W-1.5)*step(.35,seed); c=mix(c,vec3(.03,.04,.05)+.35*envR(reflect(-V,N),.1),wn); return lit(c,N,P,.7,.04,1.,SHD)+wn*vec3(1.,.8,.5)*on*.5*iE*step(.6,seed); }
    float dx=W<4.2?(seed<.5?.95:W-.95):W*(.3+.4*seed),dw=k==9?1.9:1.1; if(k==9) dx=W*.5; float ind=box1(x,dx-dw*.5,dx+dw*.5,px.x); float sill=k==0||k==1||k==7?.72:k==9?.1:.42; float n=max(1.,floor((W-.4)/1.75+.5)),mu=(x-.2)/(W-.4)*n,mw=fwidth(mu)+1e-3;
    float g=box1(x,.2,W-.2,px.x)*box1(y,mix(sill,.10,ind),2.86,px.y); float bar=max(box1(abs(fract(mu)-.5),.5-.045*n/(W-.4),.6,mw)*(1.-ind),box1(y,2.28,2.36,px.y)); bar=max(bar,max(box1(abs(x-dx),dw*.5-.04,dw*.5+.05,px.x),ind*(1.-box1(abs(x-dx),-1.,dw*.5-.12,px.x))*step(y,2.3))); g*=1.-bar*mix(1.,.5,blur);
    c=vC*(.9+.12*a.r); float pan=box1(abs(fract(mu)-.5),-1.,.42,mw)*box1(y,.12,sill-.12,px.y); c*=1.-.22*(max(pan-box1(abs(fract(mu)-.5),-1.,.39,mw)*box1(y,.16,sill-.16,px.y),0.))*(1.-blur); c*=1.-.25*box1(y,2.88,2.95,px.y); 
    vec3 T=normalize(vec3(-N.z,0.,N.x)),D=-V; vec3 q=vec3(dot(D,T),D.y,max(-dot(D,N),.04)); vec3 o=vec3(x,y,0.); float dep=k==1?4.5:6.,tz=dep/q.z,ty=q.y>0.?(3.15-y)/max(q.y,1e-4):(y)/max(-q.y,1e-4),tx=q.x>0.?(W-x)/max(q.x,1e-4):x/max(-q.x,1e-4),t=min(tz,min(tx,ty)); vec3 h=o+q*t; float r1=h11(seed*91.3),r2=h11(seed*37.7);
    
    vec3 wc=k==1?vec3(.20,.10,.06):k==0?mix(vec3(.50,.26,.15),vec3(.62,.54,.42),r1):k==4||k==11||k==7?vec3(.80,.78,.74):k==2?mix(vec3(.72,.55,.30),vec3(.75,.74,.70),r1):k==9?vec3(.48,.34,.22):vec3(.74,.76,.76); vec3 warm=k==0||k==1||k==9?vec3(1.,.66,.36):k==2||k==4||k==11||k==7?vec3(1.,.86,.66):vec3(.92,.97,1.); float br=k==1?.55:k==3||k==2||k==5?1.35:1.; vec3 r=wc*.8,glow=vec3(0.);
#ifdef LITE
    r=wc*mix(.45,.8,smoothstep(.8,2.2,y)); // a dim room, lighter towards the ceiling
#else
    if(t==ty) r=q.y>0.?wc*.9+.1:k==0||k==1||k==9?vec3(.22,.13,.08):vec3(.45,.44,.42)*(.8+.2*step(.5,fract(floor(h.x*2.)*.5+floor(h.z*2.)*.5))); 
    else { float u=t==tz?h.x:h.z+7.; float v=h.y;
      if(k==1){ float sh=box1(v,1.15,2.5,.02); vec2 b=vec2(u/.11,(v-1.15)/.45); float bh=h21(floor(b)+seed*9.),bt=.48+.22*h21(floor(b)+3.),bx3=abs(fract(b.x)-.5),by=fract(b.y); vec3 bc=bh<.40?vec3(.62,.30,.07):bh<.58?vec3(.10,.26,.10):bh<.84?vec3(.80,.78,.68):bh<.92?vec3(.12,.25,.52):vec3(.55,.08,.07); /* bottles: amber, green, clear */ float bo=step(bx3,by<bt?.34:.12)*step(by,bt+.22); r=mix(r,mix(vec3(.50,.26,.10)*(.7+.6*by),bc*(.75+.9*smoothstep(.2,.0,abs(bx3-.12))),bo),sh); r=mix(r,vec3(.16,.07,.03),sh*step(.94,by)); glow=r*sh*1.2; r=mix(r,vec3(.16,.07,.03),step(v,1.08)); }
      else if(k==2){ float m=box1(v,1.95,2.75,.02)*step(.05,fract(u/1.25)); vec2 b=vec2(fract(u/1.25)*4.,(v-1.95)*6.); vec3 it=mix(vec3(.95,.90,.80),h23(floor(vec2(b.x,b.y)+floor(u/1.25)*7.))*vec3(.9,.5,.25),step(.35,fract(b.x))*step(.3,fract(b.y))); r=mix(r,it,m); glow=it*m*.9; r=mix(r,mix(vC*.9+.05,vec3(.7),box1(v,1.0,1.08,.01)),step(v,1.08)); }
      else if(k==3){ vec2 b=vec2(u/.17,v/.42); float sh=step(v,2.35); vec3 it=h23(vec2(floor(b.x/ (1.+floor(3.*h11(floor(b.y)+seed*7.)))),floor(b.y))+seed*31.); it=mix(vec3(dot(it,vec3(.33)))*vec3(1.05,1.,.9),it,.26)*.5+.16; it=mix(it,vec3(.36,.33,.30),max(blur,smoothstep(.06,.5,max(fwidth(b.x),fwidth(b.y))))); r=mix(r,mix(vec3(.55),it,step(.10,fract(b.x))*step(.12,fract(b.y))*step(fract(b.y),.8)),sh); }
      else if(k==4){ float rail=box1(v,.55,1.6,.02)+box1(v,1.75,2.6,.02)*.8; r=mix(r,h23(vec2(floor(u/.09),floor(v/1.7)+seed*13.))*mix(vec3(.75),vec3(.5,.55,.65),r1)+.05,clamp(rail,0.,1.)*step(.25,fract(u/2.2))); }
      else if(k==5){ vec2 b=vec2(u/.72,v/.9); vec2 bf=vec2((fract(b.x)-.5)*.72,(fract(b.y)-.5)*.9); float m=step(v,1.8); r=mix(r,mix(vec3(.88),vec3(.10,.13,.16),smoothstep(.25,.22,length(bf))),m*step(abs(bf.x),.34)*step(abs(bf.y),.42)); }
      else if(k==6||k==9){ r=mix(r,mix(vC,vec3(.6),.4),box1(v,1.6,2.4,.02)*step(.3,fract(u/3.))*.8); r=mix(r,k==9?vec3(.30,.17,.09):vec3(.42,.30,.20),step(v,1.05)); if(k==9){ float l=box1(abs(fract(u/1.8)-.5),-1.,.05,.02)*box1(v,1.5,2.1,.02); glow=vec3(1.,.75,.4)*l*1.5; } }
      else if(k==7){ float m=box1(abs(fract(u/1.3)-.5),-1.,.32,.02)*box1(v,.95,2.1,.02); r=mix(r,vec3(.55,.62,.66),m); glow=vec3(1.)*(box1(abs(fract(u/1.3)-.5),.32,.36,.02)*box1(v,.95,2.1,.02))*.8; }
      else if(k==11){ vec2 b=vec2(fract(u/2.),v); float m=box1(b.x,.2,.8,.01)*box1(v,1.05,2.1,.02); r=mix(r,.2+.7*h23(floor(vec2(u*3.,v*4.))+floor(u/2.)*5.),m); }
      else if(k==0){ r=mix(r,wc*.45,step(v,1.0)); float m=box1(abs(fract(u/2.1)-.5),-1.,.2,.02)*box1(v,1.4,2.05,.02); r=mix(r,.15+.6*h23(vec2(floor(u/2.1),seed*7.)),m); }
    } r*=1.-.35*h.z/dep;
    if(blur<.95) for(int i=2;i>=0;i--){ float zp=.9+float(i)*1.5,tt=zp/q.z; if(tt>t) continue; vec2 m=(o+q*tt).xy; if(m.x<.1||m.x>W-.1) continue; float ce2=floor(m.x/1.5+float(i)*.37),cx=(fract(m.x/1.5+float(i)*.37)-.5)*1.5,rn=h11(ce2*7.1+float(i)*13.7+seed*51.); vec3 cl=.10+.55*h23(vec2(rn*91.,3.)); vec3 sk=mix(vec3(.62,.42,.30),vec3(.25,.15,.10),step(.6,fract(rn*17.)));
      if(k==0){ float tb=box1(abs(cx),-1.,.40,.02)*box1(m.y,.72,.78,.015)+box1(abs(cx),-1.,.03,.01)*step(m.y,.72); r=mix(r,vec3(.80,.74,.62),clamp(tb,0.,1.)); for(float s=-1.;s<2.;s+=2.){ if(h11(rn*31.+s)<.32) continue; float e=abs(cx-s*.56); r=mix(r,cl.gbr*.9+.02,step(e,.17+.03*sin(m.y*7.))*step(.45,m.y)*step(m.y,1.13)); r=mix(r,sk,step(length(vec2(e,m.y-1.27)),.115)); } float ln=length(vec2(cx,(m.y-2.05)*1.5)); r=mix(r,vec3(.05),step(abs(cx),.008)*step(2.1,m.y)); glow+=vec3(1.,.72,.38)*step(ln,.13)*3.; glow+=vec3(1.,.6,.25)*exp(-ln*5.)*.25; }
      else if(k==1){ if(rn<.62){ float e=abs(cx); r=mix(r,cl*.6,step(e,.19)*step(.7,m.y)*step(m.y,1.42)); r=mix(r,sk*.8,step(length(vec2(e,m.y-1.58)),.115)); r=mix(r,vec3(.05),step(e,.03)*step(m.y,.7)); } float ln=length(vec2(cx-.4,(m.y-2.2)*1.3)); glow+=vec3(1.,.55,.2)*(step(ln,.10)*2.5+exp(-ln*5.)*.2); }
      else if(k==4&&i<2){ float e=abs(cx),b=step(e,.13+.07*smoothstep(1.2,.8,m.y)+.05*step(1.25,m.y))*step(.55,m.y)*step(m.y,1.45); r=mix(r,cl*1.2,b); r=mix(r,vec3(.75,.68,.60),step(length(vec2(e,m.y-1.64)),.10)+step(e,.05)*step(m.y,.55)); }
      else if(k==10){ float e=abs(cx+.15); r=mix(r,vec3(.08),step(abs(cx),.55)*box1(m.y,.15,.28,.02)+box1(cx,.44,.5,.01)*step(m.y,1.25)); if(rn<.7){ r=mix(r,cl,step(e,.15)*step(.95,m.y)*step(m.y,1.6)); r=mix(r,vec3(.06),step(e,.12)*step(.3,m.y)*step(m.y,.95)); r=mix(r,sk,step(length(vec2(e,m.y-1.76)),.11)); } }
      else if(i==1&&rn<.55){ float e=abs(cx); r=mix(r,cl,step(e,.18)*step(.75,m.y)*step(m.y,1.45)); r=mix(r,vec3(.10,.11,.15),step(e,.14)*step(m.y,.75)); r=mix(r,sk,step(length(vec2(e,m.y-1.6)),.115)); }
      else if(k==3&&i==0){ r=mix(r,mix(.2+.5*h23(vec2(floor(m.x/.2),floor(m.y/.3))+seed*3.),vec3(.42,.39,.36),.4+.6*blur),step(m.y,1.15)*step(.12,fract(m.x/.2))*step(.1,fract(m.y/.3))*step(.35,rn)); }
    }
#endif
    float F=.09+.91*pow(1.-clamp(dot(N,V),0.,1.),5.); vec3 rf=envR(reflect(-V,normalize(N+(h23(vec2(floor(mu),seed*50.))-.5)*.014)),.05); vec3 gl=r*warm*br*(uAmbSky*.62+uSunCol*.05)+(r*warm*br*1.5+glow*1.1)*on*iE+glow*.55*(uAmbSky+.12)*(1.-on)+rf*F*.9; float sh=SHD;
    vec3 kk=lit(c,N,P,.55,.05,1.,sh); return mix(kk,gl,g); }
  else if(s==23&&wall){ // place of worship: tall pointed coloured windows between buttresses
    bool pale=dot(vC,vec3(.33))>.38; vec2 bq=vec2(vUV.x*3.4*(pale?1.4:4.4),P.y*(pale?2.4:13.)); bq.x+=.5*step(1.,mod(floor(bq.y),2.)); vec2 bw=fwidth(bq)+1e-3,bf=abs(fract(bq)-.5); float n1=smoothstep(.5,.2,max(bw.x,bw.y)); c*=(.86+.2*a.r)*mix(1.,.84+.3*h21(floor(bq)),n1); c=mix(c,vec3(.44,.41,.36),max(box1(bf.x,.465,.6,bw.x),box1(bf.y,.43,.6,bw.y))*n1*.45);
    vec2 q=vec2((f.x-.5)*3.4,(f.y-.18)*9.); float top=4.2,rw=.62; bool plain=seed>.45; float arch=seed>.78?max(abs(q.x)-rw*.8,q.y-top-.4):plain?(q.y<top?abs(q.x)-rw:length(vec2(q.x,q.y-top))-rw):q.y<top?abs(q.x)-rw:length(vec2(abs(q.x)+rw*.6,q.y-top))-rw*1.6; /* pointed, round-headed or plain tall windows */ float e=fwidth(arch)+.01; int gap=vS.z>>2; bool has=uv.x>0.&&fwidth(vUV.x)>1e-6&&uv.y<(vW.y>0?float(vW.y-1):nf)&&!(gap>0&&ce.y<.5&&ce.x>=float(vW.x)&&ce.x<float(vW.x+gap)); float in1=has?smoothstep(e,-e,arch)*step(0.,q.y):0.,in2=has?smoothstep(e,-e,arch-.16)*step(-.16,q.y):0.; c=mix(c,vec3(.62,.58,.49),(in2-in1)*.85); c*=1.-.18*box1(abs(f.x-.5),.44,.6,w.x)*step(1e-6,fwidth(vUV.x));
    if(in1>0.){ vec2 b=vec2(q.x*3.2,q.y*2.6); float ld=max(box1(abs(fract(b.x)-.5),.44,.6,fwidth(b.x)),box1(abs(fract(b.y)-.5),.45,.6,fwidth(b.y))); vec3 g2=plain?vec3(.52,.50,.42)*(.7+.3*h21(floor(b)+hid)):.15+.85*h23(floor(b)+hid); g2=mix(g2*g2,vec3(.25,.20,.30),smoothstep(.4,1.2,max(fwidth(b.x),fwidth(b.y)))); g2*=1.-ld*.9; vec3 k2=g2*(uAmbSky*.22)+envR(reflect(-V,N),.2)*.06+g2*vec3(1.,.75,.45)*on*1.3*iE; return mix(lit(c,N,P,.85,.03,1.,SHD),k2,in1); } }
  else if(s==25&&wall){ // stadium: open arcade with gates at the foot, steel frame with solid panels and open concourses above
    vec3 ac=seed<.45?vec3(.025,.085,.06):seed<.65?vec3(.03,.05,.12):seed<.85?vec3(.09,.10,.11):vec3(.13,.03,.03); bool real=fwidth(vUV.x)>1e-6; float far1=smoothstep(.35,1.,max(w.x,w.y)),bay=mod(ce.x+floor(seed*9.),6.); vec2 sz=vec2(5.,6.2); float dep=.5,o=0.; vec3 in_=vec3(0.); c*=.92+.13*a.r;
    if(uv.y<1.){ float px=abs(f.x-.5); vec2 q=vec2((f.x-.5)*sz.x,f.y*sz.y); float arch=seed<.6?max(px*sz.x-1.75,q.y-4.7):(q.y<3.2?abs(q.x)-1.75:length(vec2(q.x,q.y-3.2))-1.75); float e=fwidth(arch)+.01; o=real?smoothstep(e,-e,arch):.55; float rim=(real?smoothstep(e,-e,arch-.22):0.)-o;
      vec2 bq=vec2((P.x+P.z)*3.,P.y*13.); if(real) bq.x=vUV.x*sz.x*4.4; bq.x+=.5*step(1.,mod(floor(bq.y),2.)); vec2 bw=fwidth(bq)+1e-3,bf=abs(fract(bq)-.5); float n1=smoothstep(.5,.2,max(bw.x,bw.y)); vec3 br=mix(vec3(.20,.065,.045),c*.85,step(.72,seed)); br*=mix(1.,.82+.36*h21(floor(bq)),n1); br=mix(br,vec3(.36,.33,.30),max(box1(bf.x,.46,.6,bw.x),box1(bf.y,.40,.6,bw.y))*n1*.5); c=mix(br,vec3(.52,.48,.40),clamp(rim,0.,1.)*.8); c=mix(c,ac,box1(f.y,.84,1.1,w.y)); c=mix(c,vec3(.55,.52,.44),box1(f.y,.82,.845,w.y));
      if(bay<.5||bay>4.5&&bay<5.5&&seed<.5){ // ticket windows
        float wx=abs(fract(q.x/1.15+.5)-.5)*1.15; float win1=box1(wx,-1.,.36,fwidth(q.x)+1e-3)*box1(q.y,1.05,2.1,fwidth(q.y)+1e-3); in_=mix(ac*1.6,vec3(.03)+envR(reflect(-V,N),.1)*.2+vec3(1.,.85,.6)*(.12*uAmbSky+on*1.2*iE),win1); in_=mix(in_,vec3(.5)*uAmbSky,box1(q.y,.92,1.03,fwidth(q.y)+1e-3)); in_=mix(in_,vec3(.65,.62,.52)*uAmbSky,box1(q.y,2.5,3.1,fwidth(q.y)+1e-3)*.8); }
      else { vec3 r=d<100.?ROOM(f,sz,V,N,.31,dep):vec3(.3); in_=r*vec3(.8,.76,.7)*(.10*uAmbSky+vec3(1.,.82,.58)*(.10*day+1.1*on)*iE*.5); float bx2=q.x*7.; float bar=box1(abs(fract(bx2)-.5),.36,.6,fwidth(bx2)+1e-3)*step(q.y,2.9)+box1(q.y,2.75,2.95,fwidth(q.y)+1e-3)+box1(q.y,.25,.36,fwidth(q.y)+1e-3)+box1(abs(q.x),-1.,.07,fwidth(q.x)+1e-3)*step(q.y,2.9); bar=mix(clamp(bar,0.,1.),.28*step(q.y,2.9),smoothstep(.3,.9,fwidth(bx2))); in_=mix(in_,ac*(uAmbSky+uSunCol*.05),bar); }
    } else { bool topf=uv.y>nf-1.||nf>4.5&&ce.y>1.5; /* a high bowl: concourses in the lower tiers, plain cladding above, not a band per storey */ float col1=real?box1(abs(f.x-.5),.455,.6,w.x):0.,beam=box1(f.y,-.1,.07,w.y); float rib=sin(vUV.x*sz.x*20.); c*=1.-.07*rib*(1.-far1)*smoothstep(.8,.2,fwidth(vUV.x*sz.x*3.2));
      if(!topf){ o=box1(f.y,.55,.955,w.y); vec3 r=d<100.?ROOM(f,sz,V,N,.63,dep):vec3(.3); in_=r*(.13*uAmbSky+vec3(1.,.84,.6)*on*.7*iE); float br2=min(abs(f.y-.55-(f.x)*.4),abs(f.y-.955+(f.x)*.4)); in_=mix(in_,ac*uAmbSky*1.2,box1(br2,-1.,.012,w.y+w.x*.4)*step(mod(ce.x+ce.y,3.),.5)); in_=mix(in_,ac*(uAmbSky+uSunCol*.06),box1(f.y,.55,.565,w.y)+box1(f.y,.70,.715,w.y)); c=mix(c,c*.6,box1(f.y,.50,.55,w.y)); }
      else c=mix(c,ac,box1(uv.y-nf+1.,.88,2.,w.y));
      c=mix(c,ac,clamp(col1+beam,0.,1.)*mix(1.,.6,far1)); o*=1.-clamp(col1+beam,0.,1.); }
    c*=1.-.14*smoothstep(.45,.9,nz(vec2((P.x+P.z)*.22,P.y*.012)).r); vec3 k2=lit(c,N,P,.75,.03,1.,SHD); return mix(k2,in_,clamp(o,0.,1.)); }
  else if(s==26){ // stands: rows of seats that follow the slope, with aisles
    vec2 t2=normalize(vec2(-N.z,N.x)+1e-5); float al=dot(P.xz,t2)/9.,ro=P.y*2.4; if(abs(N.y)>.985){ ro=dot(P.xz,vec2(.8,.6))*1.2; al=dot(P.xz,vec2(-.6,.8))/9.; } float fr=fwidth(ro)+1e-3,fa=fwidth(al)+1e-3; vec3 seat=seed<.45?vec3(.03,.13,.07):seed<.65?vec3(.04,.09,.22):seed<.85?vec3(.17,.18,.19):vec3(.22,.04,.04); float ais=box1(abs(fract(al)-.5),.43,.6,fa); float sn=al*18.; float gap=box1(abs(fract(sn)-.5),.42,.6,fwidth(sn)+1e-3)*smoothstep(.8,.2,fwidth(sn)); float r1=mix(.55+.45*box1(fract(ro),.25,.8,fr),.8,smoothstep(.4,1.,fr)); c=mix(seat*r1*(1.-.5*gap),vec3(.33,.32,.30)*(.8+.2*r1),ais); }
  else if(s==17){ // street murals: domain-warped shapes, stripes, faces of colour; every wall has its own seed
    float W=9.+floor(seed*5.)*2.,H=max(nf*4.,5.); vec2 q=vec2(vUV.x/W+seed*7.,P.y/W); float id=floor(q.x); vec2 u=vec2(fract(q.x)-.5,q.y-.27); float k=h11(id*3.7+seed*91.),k2=h11(id*9.1+seed*17.); 
    vec3 A=h11(seed*31.)<.5?vec3(.02,.33,.36):vec3(.93,.30,.22),B=h11(seed*53.)<.5?vec3(.98,.66,.18):vec3(.95,.45,.55),C=h11(seed*77.)<.5?vec3(.06,.12,.33):vec3(.45,.10,.38),D=vec3(.96,.91,.80); float r=length(u),an=atan(u.y,u.x),aa=fwidth(q.y)*1.5+.002;
    #define E(x) smoothstep(aa,-aa,x)
    vec3 m=mix(A,B,E(sin(q.x*8.+seed*20.)*.05+u.y+.06)); m=mix(m,C,E(sin(q.x*6.+seed*6.)*.06+u.y+.19));
    if(k<.24){ m=mix(m,D,E(r-.30)*step(.5,fract(an*2.865+.25))); m=mix(m,B,E(r-.17)); m=mix(m,C,E(abs(r-.17)-.012)); }
    else if(k<.46){ float w=.19+.09*cos(an*5.+k2*6.)*cos(an*2.+1.); m=mix(m,D,E(r-w-.025)); m=mix(m,A*.8,E(r-w)); m=mix(m,D,E(abs(sin(an*5.))*r-.006)*E(r-w)); }
    else if(k<.66){ float f=fract(r*9.); m=mix(m,mix(D,A,step(.5,f)),E(r-.27)); m=mix(m,C,E(length(u-vec2(.05,.03))-.07)); }
    else if(k<.84){ vec2 e=vec2(u.x,u.y*1.9); float l=length(vec2(e.x,abs(e.y)+.20))-.36; m=mix(m,D,E(l)); m=mix(m,B*.8,E(length(u)-.10)*E(l)); m=mix(m,vec3(.03),E(length(u)-.05)); m=mix(m,vec3(1.),E(length(u-vec2(.02,.025))-.014)); m=mix(m,C,E(abs(l)-.012)); }
    else { vec2 t=fract(vec2(u.x+u.y,u.x-u.y)*4.)-.5; float l=max(abs(t.x),abs(t.y)); m=mix(m,mix(D,B,step(.5,h21(floor(vec2(u.x+u.y,u.x-u.y)*4.)+seed*9.))),E(l-.36)*E(abs(u.y)-.24)); }
    m*=m; c=mix(m*1.15,vec3(.5),.06); c*=.96; if(P.y>nf*5.5) c=vC; }
  else if(s==8){ if(uFar>.5&&uWideX.z>0.){ vec2 wq=(P.xz-uWideX.xy)*uWideX.zw; vec4 Wd=texture(uWide,wq); vec2 we=min(wq,1.-wq); c=mix(c,Wd.rgb*1.5,.6*Wd.a*step(0.,min(we.x,we.y))); } c*=.70+.22*a.r; vec2 q=vUV/7.; vec2 fw=fwidth(q)+1e-3; float j=max(box1(abs(fract(q.x)-.5),.49,.6,fw.x),box1(abs(fract(q.y)-.5),.49,.6,fw.y)); c*=1.-.2*j; ao=.95;
#ifndef LITE
    if(d<160.){ float nk=smoothstep(160.,90.,d); vec4 w1=nz(P.xz*.09),w2=nz(P.xz*.7); c*=1.-nk*.34*smoothstep(.55,.75,w1.r*.6+w1.a*.45); c=mix(c,c*vec3(.86,.80,.70),nk*smoothstep(.60,.72,nz(P.xz*.05+.4).g)*.7); vec2 cq=floor(vUV/3.1); float ch=h21(cq+seed*37.); vec2 cf=abs(fract(vUV/3.1)-.5); c*=1.-nk*.30*step(.93,ch)*step(max(cf.x*1.1,cf.y*1.6),.44); c*=.92+.16*w2.r; } // where water stands, where the felt was mended
#endif
    }
  else if(s==9){ vec2 q=vec2(vUV.x*3.4,vUV.y*2.6); if(abs(N.x*cos(0.))>9.) q=q.yx; vec2 fw=fwidth(q)+1e-3; float k=smoothstep(.8,.25,max(fw.x,fw.y)); float hump=sin(fract(q.x)*3.1416); float row=fract(q.y); c*=.82+.36*h21(floor(q))*k+.18*a.r; c*=mix(1.,.55+.55*hump,k)*mix(1.,.78+.3*row,k); rough=.7; spec=.05; }
  else if(s==10){ vec2 q=vec2(vUV.x*1.2,vUV.y*3.2); q.x+=.5*step(.5,fract(q.y*.5)); vec2 fw=fwidth(q)+1e-3; c*=.75+.35*mix(.5,h21(floor(q)),smoothstep(.9,.3,max(fw.x,fw.y)))+.15*a.a; }
  else if(s==12){ float fl=step(.004,h11(floor(uTime*14.)+seed*90.))*.93+.07; float k=mix(.18,1.,on); vec3 n=vC*(1.8+7.5*on*mix(1.,2.2,smoothstep(30.,160.,d)))*iE*fl; /* a thin tube far away is less than a pixel: it is as bright as it was wide */ return n*k+vC*uAmbSky*.25*day; }
  else if(s==13){ float b=fract(P.y*6.); c*=.75+.25*step(.3,b)*smoothstep(1.,.3,fwidth(P.y*6.))+.05; rough=.45; spec=.25; em=mirror(N,P,.4,.2,.5); }
  else if(s==32){ int k=vS.z; vec2 q=vUV,qw=fwidth(q)+1e-4; float fw=max(qw.x,qw.y); rough=.9;
    if(k==2){ vec2 e=vec2(q.x+q.y,q.x-q.y)*11.,ew=fwidth(e)+1e-3; float m=max(box1(abs(fract(e.x)-.5),.43,.6,ew.x),box1(abs(fract(e.y)-.5),.43,.6,ew.y)),cov=mix(m,.26,smoothstep(.5,1.,max(ew.x,ew.y))); cov=max(cov,max(box1(abs(fract(q.x/2.6)-.5),.489,.6,qw.x/2.6),0.)); if(cov<bayer(gl_FragCoord.xy)*.9+.05) discard; return lit(c,N,P,.5,.08,1.,SHD); }
    if(wall&&k==0){ vec2 b=vec2(q.x/.41,q.y/.205); b.x+=.5*step(1.,mod(floor(b.y),2.)); vec2 bw=fwidth(b)+1e-3,bf=abs(fract(b)-.5); float n1=smoothstep(.5,.2,max(bw.x,bw.y)); c*=mix(1.,.90+.2*h21(floor(b)),n1)*(1.-.28*n1*max(box1(bf.x,.475,.6,bw.x),box1(bf.y,.45,.6,bw.y))); }
    if(wall&&k==1){ float b=q.x/.14,bw=fwidth(b)+1e-3,n1=smoothstep(.5,.2,bw); c*=mix(1.,.78+.4*h21(vec2(floor(b),3.)),n1)*(1.-.6*n1*box1(abs(fract(b)-.5),.455,.6,bw)); c=mix(c,vec3(dot(c,vec3(.33)))*.95,.35+.4*a.g); }
    c*=.82+.3*nz(vec2(P.x+P.z,P.y*2.)*.13).r; c*=mix(.72,1.,smoothstep(0.,.5,q.y)); }
  else if(s==14){ vec3 rf=mirror(N,P,.08,.08,1.); float pst=box1(abs(fract(vUV.x)-.5),.475,.6,w.x)+box1(vUV.y,.93,1.1,w.y); pst=clamp(pst,0.,1.); vec3 k=mix(vec3(.15,.20,.20)*uAmbSky+rf,lit(vec3(.72),N,P,.4,.2,1.,SHD),pst); return k; }
  else if(s==15){ float sl=float(vS.z); vec2 t=sl<63.5?vec2((mod(sl,4.)+1.-uv.x)/4.,(floor(sl/4.)+1.-uv.y)*80./2048.):vec2((mod(sl,32.)+1.-uv.x)/32.,(1280.+(floor(sl/32.)-1.-uv.y)*384.)/2048.);
    vec2 tx2=t*2048.; vec4 k=textureLod(uSigns,t,clamp(log2(max(length(dFdx(tx2)),length(dFdy(tx2)))),0.,4.)); float fl=step(.006,h11(floor(uTime*11.)+sl*7.+seed*13.))*.9+.1;
    vec3 nn=mix(vC,vec3(1.),.35*k.r),bg=mix(vC*.30,vec3(.03,.03,.045),k.b); vec3 base=lit(mix(bg,vec3(.95,.93,.88),k.r),N,P,.5,.04,1.,SHD); base+=nn*(k.r*3.4+k.g*1.5)*iE*fl*mix(.12,1.,on); return base; }
  else if(s==16){ float st=step(.5,fract(vUV.x*1.1)); c=mix(vC,vec3(.95,.93,.88),st*step(.3,seed)); c*=.9+.2*a.r; em=c*uSunCol*.10*max(uSunDir.y,0.)+c*vec3(1.,.8,.5)*on*.22*iE; }
  else if(s==19){ float b=.5+.5*sin(uTime*2.6+seed*20.); gFog=0.; return vec3(1.,.06,.03)*(1.+14.*b*on)*iE*1.4; }
  else { c*=.92+.14*a.r; if(wall) c*=1.-.10*smoothstep(.5,.9,nz(vec2((P.x+P.z)*.3,P.y*.02)).r); }
  if(uWet>.01&&N.y>.4){ c*=1.-.35*uWet; em+=mirror(N,P,.35,.03,uWet*.7); }
  if(N.y<-.5) ao=.7; return lit(c,N,P,rough,spec,ao,SHD)+em;
}
void main(){ FADEOUT vec3 c=shade(vP); put(gFog>.5?fogIt(c,vP):c,1.); }`;
export const buildMaterial = (defines, far) => material('building', BUILD_VS, BUILD_FS, { defines, side: THREE.DoubleSide, uniforms: { uFar: { value: far ? 1 : 0 } } });
export const staticDepth = () => depthMaterial('static', `invariant gl_Position; in vec3 position; void main(){ gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`, { side: THREE.DoubleSide });

// ------------------------------------------------------------------ water
export function waterMaterial(q) {
  return material('water', /* glsl */`
in vec3 position; out vec3 vP; out float vW;
uniform vec2 uOff;
void main(){ vec3 p=position; p.xz+=uOff; float d=length(position.xz); vec4 s=textureLod(uSea,(p.xz-uSeaX.xy)*uSeaX.zw,0.); float a=smoothstep(500.,40.,d)*smoothstep(0.,.35,s.r)*(.10+.10*length(uWind)); float t=uTime; 
  float h=sin(dot(p.xz,vec2(.11,.05))+t*.9)*.6+sin(dot(p.xz,vec2(-.07,.16))+t*1.2)*.5+sin(dot(p.xz,vec2(.31,-.22))-t*1.7)*.22; vW=h*a; p.y=-1.3+h*a-smoothstep(3000.,20000.,d)*2.; vP=p; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`, /* glsl */`
in vec3 vP; in float vW;
vec2 wv(vec2 p,float k,vec2 v){ float r=k*91.7; mat2 M=mat2(cos(r),sin(r),-sin(r),cos(r)); vec4 a=nz(M*p*k+v*uTime); return vec2(a.r-.5,a.a-.5); }
void main(){
  vec4 s=texture(uSea,(vP.xz-uSeaX.xy)*uSeaX.zw); bool inMap=all(lessThan(abs((vP.xz-uSeaX.xy)*uSeaX.zw-.5),vec2(.499))); if(!inMap&&uSeaClamp<.5) s=vec4(1.,.0,1.,1.); if(s.a<.02) discard; // under land
  vec3 v=uEye-vP; float d=length(v); vec3 V=v/d; vec2 p=vP.xz; float far1=smoothstep(60.,900.,d),far2=smoothstep(600.,6000.,d); float wn=.7+.5*length(uWind);
  vec2 n=wv(p,.0031,vec2(.001,.0013))*.35+wv(p,.0127,vec2(.004,.003))*.50*(1.-.6*far2)+wv(p,.0433,vec2(-.007,.009))*.50*(1.-far2)+wv(p,.137,vec2(.02,-.013))*.42*(1.-far1)+wv(p,.47,vec2(-.04,.05))*.28*smoothstep(160.,20.,d);
  n*=wn*mix(1.,.42,far2)*mix(1.,.22,smoothstep(400.,2200.,d)); if(uRain>.02&&d<70.) n+=wv(p,1.7,vec2(.3,-.2))*uRain*.35;
  vec3 N=normalize(vec3(n.x*.55,1.,n.y*.55)); float nv=max(dot(N,V),.02); float F=.02+.98*pow(1.-nv,5.); F=mix(F,min(F,.62),far2); 
  vec3 R=reflect(-V,N); R.y=abs(R.y); vec3 sky=skyL(normalize(vec3(R.x,R.y+.03,R.z))); 
  float ok; float str=mix(.10,.045,far1)*wn; vec3 pl=vec3(0.); float jt=.5; for(int i=0;i<5;i++){ float q=(float(i)+jt)/5.; float o1; pl+=planar(vP,vec2(n.x*.05*(1.-.6*far1),-(q*q*str+max(n.y,0.)*.05*(1.-.7*far1))),.7+q*1.6,o1)*(1.3-q*.6); ok=o1; } sky=mix(sky,pl/5.,ok);
  // colour: turquoise over the beach shelf, green-blue in the bay, deep blue offshore
  float shelf=s.g,dist=s.b; vec3 deep=mix(vec3(.010,.072,.115),vec3(.006,.045,.092),smoothstep(.3,1.,dist)),bay=vec3(.016,.105,.115),turq=vec3(.060,.44,.43);
  vec3 body=mix(bay,deep,smoothstep(.25,.7,dist)); body=mix(body,turq,shelf*smoothstep(1.15,.05,s.r)); body=mix(body,turq*.8,.25*smoothstep(.6,.3,nz(p*.0016).r)*shelf); body*=.8+.5*nz(p*.0021+.3).r;
  float sh=cloudShade(vP); vec3 L=uSunCol*max(uSunDir.y,.0)*.55*sh+uAmbSky*.62; vec3 c=body*L; c+=turq*uSunCol*.10*max(vW,0.)*(1.-far1);
  c+=localLight(vP)*body*1.2;
  c=mix(c,sky,F); 
  // glitter: normals below the pixel size are folded into roughness
  vec3 H=normalize(V+uSunDir); float r=mix(.11,.24,far1); float sp=ggx(N,H,r); c+=uSunCol*sp*(.02+.98*pow(1.-max(dot(V,H),0.),5.))*max(uSunDir.y,.04)*sh*.55*(1.-uOvercast); float gl=pow(nz(p*.21+uTime*.03).g,9.)*smoothstep(.8,1.,dot(N,H))*(1.-far2); c+=uSunCol*gl*4.*sh*(1.-uOvercast);
  float ed=smoothstep(.17,.12,s.a)*(1.-shelf); c+=vec3(.5)*ed*smoothstep(.45,.8,nz(p*.3+uTime*.02).r)*(uAmbSky+uSunCol*.3)*.5; float cap=smoothstep(.86-.10*length(uWind)*.4,.95,nz(p*.018+uTime*.004).a*nz(p*.09-uTime*.006).r*1.45)*(1.-far2)*step(.9,length(uWind)); c+=cap*.5*(uAmbSky+uSunCol*.3);
  float a=mix(1.,mix(.25,1.,smoothstep(.02,.16,s.r)),shelf*smoothstep(1500.,900.,d)); a=max(a,F); put(fogIt(c,vP),a);
}`, { transparent: true, uniforms: { uOff: { value: new THREE.Vector2() } } });
}
/** Disc of water that follows the camera: fine near, coarse to the horizon. */
export function waterGeometry() {
  const p = [0, 0, 0], ix = [], R = 34, S = 72, r = i => 3 * Math.pow(1.285, i); for (let i = 1; i <= R; i++) for (let j = 0; j < S; j++) { const a = j / S * Math.PI * 2; p.push(Math.cos(a) * r(i), 0, Math.sin(a) * r(i)); }
  for (let j = 0; j < S; j++) ix.push(0, 1 + (j + 1) % S, 1 + j); for (let i = 0; i < R - 1; i++) for (let j = 0; j < S; j++) { const a = 1 + i * S + j, b = 1 + i * S + (j + 1) % S; ix.push(a, b, a + S, b, b + S, a + S); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); g.setIndex(ix); return g;
}

// ------------------------------------------------------------------ light map splats, lamp glows, rain
export function splatMaterial() { // draws light pools into the top-down light map
  return new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: U, vertexShader: `precision highp float;in vec2 position;in vec4 iP;in vec4 iC;uniform vec4 uLightX;out vec2 q;flat out vec4 c;out vec2 dv;void main(){q=position;c=iC;vec2 p=iP.xy+position*iP.z;dv=vec2(cos(iP.w),sin(iP.w));vec2 u=(p-uLightX.xy)*uLightX.z*2.;gl_Position=vec4(u,0.,1.);}`, fragmentShader: `precision highp float;in vec2 q;flat in vec4 c;in vec2 dv;out vec4 o;void main(){float r=dot(q,q);if(r>1.)discard;float f=(1.-r);f*=f;if(c.a>.5){float a=dot(normalize(q+1e-4),dv);f=f*smoothstep(.80,.965,a)*smoothstep(0.,.05,r)*1.8;}else f=f*.35+pow(1.-r,8.)*.65;o=vec4(c.rgb*f,1.);}` });
}
export function glowMaterial() {
  return material('glow', `in vec2 position;in vec4 iP;in vec4 iC;out vec2 q;out vec3 vP;flat out vec4 c;void main(){q=position;c=iC;vP=iP.xyz;vec4 v=viewMatrix*vec4(iP.xyz,1.);float d=max(-v.z,.5);float s=iP.w*(1.+d*.004);float k=1.-min(.5,s)/d;v.xyz*=max(k,.3);v.xy+=position*s*max(k,.3);gl_Position=projectionMatrix*v;}`, `in vec2 q;in vec3 vP;flat in vec4 c;void main(){float r=length(q);if(r>1.)discard;float on=c.a>.5?1.:lampOn();float f=pow(1.-r,3.)*.20+smoothstep(.20,.08,r)*2.4+exp(-r*r*30.)*.7;float d=length(uEye-vP);oC=vec4(c.rgb*f*on*2.6/uExposure*exp(-d*uFog*.00012),1.);if(uTone>.5)oC.rgb*=uExposure*.6;}`, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
}
export function rainMaterial() {
  return material('rain', `in vec3 position;in vec3 iP;out float a;out vec3 vP;void main(){vec3 vel=vec3(uWind.x*2.2,-11.-3.*iP.y,uWind.y*2.2);vec3 b=vec3(26.,18.,26.);vec3 p=iP*b+vel*uTime;p=mod(p-uEye+b*.5,b)-b*.5+uEye;vec3 dir=normalize(vel);vec3 s=normalize(cross(dir,uEye-p));p+=dir*(position.y*(.55+.35*uRain))+s*position.x*.0034;a=1.-position.y;vP=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);gl_Position=iP.x>uRain?vec4(0.,0.,-9.,1.):gl_Position;}`, `in float a;in vec3 vP;void main(){vec3 l=uAmbSky*.55+localLight(vP)*1.6+uFlash*.5;float d=length(vP-uEye);put(l,.34*smoothstep(1.5,4.5,d));}`, { transparent: true, depthWrite: false });
}
