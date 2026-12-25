"""Shared by 05_world.py and 06_region.py: lon/lat geometry -> clipped integer tile features in the OpenMapTiles layer schema (NDJSON for 05_encode.mjs).
Our own small tiler: simplify the whole shape once per zoom (so neighbouring tiles agree on their common edge), then cut it down a quadtree."""
import json, math
from collections import defaultdict
import numpy as np, shapely
E=4096; BUF=64; MAXLAT=85.0511287798066
def world(a):
    s=np.sin(np.radians(np.clip(a[:,1],-MAXLAT,MAXLAT))); return np.column_stack([a[:,0]/360+.5,.5-np.log((1+s)/(1-s))/(4*math.pi)])
def proj(g): return shapely.transform(g,world)
def parts(g,t): 
    if g.geom_type==t: return [g]
    return [p for q in shapely.get_parts(g) for p in parts(q,t)] if g.geom_type in("MultiPolygon","MultiLineString","GeometryCollection") else []
def dedupe(c):
    k=np.ones(len(c),bool); k[1:]=np.any(c[1:]!=c[:-1],axis=1); return c[k]
def area2(c): return float(np.dot(c[:-1,0],c[1:,1])-np.dot(c[1:,0],c[:-1,1]))
def rings(p,min_area=.5):
    res=[]
    for i,r in enumerate([p.exterior,*p.interiors]):
        c=dedupe(np.rint(np.asarray(r.coords)[:,:2]).astype(np.int64))
        if len(c)<4 or abs(a:=area2(c))<=min_area*2:
            if i==0: return []
            continue
        if (a>0)!=(i==0): c=c[::-1]
        res.append(c[:-1].ravel().tolist())
    return res
class Tiler:
    def __init__(s,path,bbox=None): s.out=open(path,"w"); s.n=defaultdict(int); s.range={}; s.bbox=bbox
    def lim(s,z):
        if z not in s.range:
            n=2**z
            if s.bbox is None: s.range[z]=(0,0,n-1,n-1)
            else: w,b,e,t=s.bbox; a=world(np.array([[w,t],[e,b]]))*n; s.range[z]=tuple(int(v) for v in(*a[0],*a[1]))
        return s.range[z]
    def emit(s,z,x,y,layer,t,props,geom,fid=None):
        if not geom: return
        s.n[(z,layer)]+=1
        s.out.write(json.dumps([z,x,y,layer,t,fid,{k:v for k,v in props.items() if v is not None and v!=""},geom],separators=(",",":"),ensure_ascii=False)+"\n")
    def walk(s,z,gs,leaf):
        """gs: geometries in tile units of zoom z; calls leaf(x,y,indices,clipped)"""
        r=s.lim(z); idx=np.arange(len(gs)); st=[(0,0,0,idx,gs)]
        while st:
            l,x,y,ix,g=st.pop(); k=2**(z-l)
            if x*k>r[2] or (x+1)*k-1<r[0] or y*k>r[3] or (y+1)*k-1<r[1]: continue
            x0,y0,x1,y1=x*k*E-BUF,y*k*E-BUF,(x+1)*k*E+BUF,(y+1)*k*E+BUF
            b=shapely.bounds(g); hit=(b[:,0]<=x1)&(b[:,2]>=x0)&(b[:,1]<=y1)&(b[:,3]>=y0)
            if not hit.any(): continue
            ix,g,b=ix[hit],g[hit],b[hit]; cut=(b[:,0]<x0)|(b[:,2]>x1)|(b[:,1]<y0)|(b[:,3]>y1)
            if cut.any():
                g=g.copy(); B=shapely.box(x0,y0,x1,y1)
                try: g[cut]=shapely.intersection(g[cut],B)
                except shapely.GEOSException: g[cut]=shapely.intersection(shapely.make_valid(g[cut]),B)
                ok=~shapely.is_empty(g); ix,g=ix[ok],g[ok]
                if not len(g): continue
            if l==z: leaf(x,y,ix,g)
            else: st+= [(l+1,2*x+i,2*y+j,ix,g) for i in(0,1) for j in(0,1)]
    def polys(s,layer,feats,z,tol=4,minpx=4):
        """feats [(props, projected polygon)], order kept; minpx: smallest area in pixels (512 px tiles)"""
        if not feats: return
        g=shapely.transform(np.array([f[1] for f in feats],dtype=object),lambda a:a*(2**z*E)); keep=np.flatnonzero(shapely.area(g)>=minpx*64)
        if not len(keep): return
        g=g[keep]; g=shapely.make_valid(shapely.simplify(g,tol,preserve_topology=True)) if tol else g
        def leaf(x,y,ix,c):
            c=shapely.set_precision(shapely.transform(c,lambda a:a-[x*E,y*E]),1)
            for i,q in zip(ix,c): s.emit(z,x,y,layer,3,feats[keep[i]][0],[r for p in parts(q,"Polygon") for r in rings(p)])
        s.walk(z,g,leaf)
    def lines(s,layer,feats,z,tol=4,merge=True,minlen=0,group=False):
        """merge: same props -> one multi-line feature, chains joined (direction kept). merge=False keeps every vertex chain as it is; group: chains with equal props share one feature, still as separate lines"""
        if merge:
            G=defaultdict(list)
            for p,g in feats: G[json.dumps(p,sort_keys=True,ensure_ascii=False)]+=parts(g,"LineString")
            feats=[(json.loads(k),shapely.line_merge(shapely.multilinestrings(v),directed=True)) for k,v in G.items() if v]
        if not feats: return
        g=shapely.transform(np.array([f[1] for f in feats],dtype=object),lambda a:a*(2**z*E))
        if tol: g=shapely.simplify(g,tol)
        def leaf(x,y,ix,c):
            off=np.array([x*E,y*E]); G={}
            for i,q in zip(ix,c):
                if merge and q.geom_type!="LineString":
                    ls=parts(q,"LineString")
                    if not ls: continue
                    q=shapely.line_merge(shapely.multilinestrings(ls),directed=True)
                geom=[]
                for l in parts(q,"LineString"):
                    if l.length<minlen: continue
                    a=dedupe(np.rint(np.asarray(l.coords)[:,:2]-off).astype(np.int64))
                    if len(a)>=2: geom.append(a.ravel().tolist())
                if group: G.setdefault(json.dumps(feats[i][0],sort_keys=True),(feats[i][0],[]))[1].extend(geom)
                else: s.emit(z,x,y,layer,2,feats[i][0],geom)
            for p,v in G.values(): s.emit(z,x,y,layer,2,p,v)
        s.walk(z,g,leaf)
    def points(s,layer,feats,z):
        """feats [(props, lon, lat[, id])]"""
        if not feats: return
        w=world(np.array([[f[1],f[2]] for f in feats],float))*2**z; r=s.lim(z)
        for f,(a,b) in zip(feats,w):
            x,y=min(int(a),2**z-1),min(int(b),2**z-1)
            if r[0]<=x<=r[2] and r[1]<=y<=r[3]: s.emit(z,x,y,layer,1,f[0],[[int((a-x)*E),int((b-y)*E)]],f[3] if len(f)>3 else None)
