"""Overture parquet -> integer tile features (NDJSON) -> pipeline/02_encode.mjs -> data/out/tiles/{z}/{x}/{y}.bin
Usage: python3 pipeline/02_tiles.py   (needs shapely, duckdb, numpy, node; 01b_extract_extra.py is optional but recommended)"""
import os, json, math, csv, subprocess, time, sys
from collections import defaultdict
import numpy as np, shapely
from shapely.strtree import STRtree
from shapely.ops import substring
from common import *
T0=time.time(); log=lambda *a:print(f"{time.time()-T0:6.1f}s",*a,flush=True)
KX=111195.08*math.cos(math.radians(25.785)); KY=111195.08
ZOOMS=range(10,15); EXT=lambda z:8192 if z==14 else 4096
TMP=os.path.join(RAW,"tiles.ndjson.tmp"); out=open(TMP,"w")

def world(a):
    """lon/lat -> world [0,1], y down"""
    s=np.sin(np.radians(a[:,1])); return np.column_stack([a[:,0]/360+.5,.5-np.log((1+s)/(1-s))/(4*math.pi)])
def proj(g): return shapely.transform(g,world)
metres=lambda g:shapely.transform(g,lambda a:np.column_stack([(a[:,0]+80.2)*KX,(a[:,1]-25.785)*KY]))
def tile_of(x,y,z): n=2**z; return int(x*n),int(y*n)
_a=world(np.array([[W,N],[E,S]]))
RANGE={z:(*tile_of(*_a[0],z),*tile_of(*_a[1],z)) for z in ZOOMS}
def tiles(z):
    x0,y0,x1,y1=RANGE[z]; return [(x,y) for x in range(x0,x1+1) for y in range(y0,y1+1)]
n14=2**14; r=RANGE[14]; COVER=shapely.box(r[0]/n14,r[1]/n14,(r[2]+1)/n14,(r[3]+1)/n14)  # z14-aligned cover of the study area
def polys(g): return [p for p in shapely.get_parts(g) if p.geom_type=="Polygon"] if g.geom_type in("MultiPolygon","GeometryCollection") else [g] if g.geom_type=="Polygon" else []
def lines(g): return [p for p in shapely.get_parts(g) if p.geom_type=="LineString"] if g.geom_type in("MultiLineString","GeometryCollection") else [g] if g.geom_type=="LineString" else []
def area2(c): return float(np.dot(c[:-1,0],c[1:,1])-np.dot(c[1:,0],c[:-1,1]))
def dedupe(c):
    k=np.ones(len(c),bool); k[1:]=np.any(c[1:]!=c[:-1],axis=1); return c[k]
def rings(p,min_area=0):
    """integer rings, outer positive area (y down), holes negative; [] if collapsed"""
    res=[]
    for i,r in enumerate([p.exterior,*p.interiors]):
        c=dedupe(np.rint(np.asarray(r.coords)[:,:2]).astype(np.int64))
        if len(c)<4 or abs(a:=area2(c))<=min_area*2:
            if i==0: return []
            continue
        if (a>0)!=(i==0): c=c[::-1]
        res.append(c[:-1].ravel().tolist())
    return res
cnt=defaultdict(int)
def emit(z,x,y,layer,t,props,geom,fid=None):
    if not geom: return
    cnt[(z,layer)]+=1
    out.write(json.dumps([z,x,y,layer,t,fid,{k:v for k,v in props.items() if v is not None and v!=""},geom],separators=(",",":"),ensure_ascii=False)+"\n")
def scaled(g,z):
    k=2**z*EXT(z); return shapely.transform(g,lambda a:a*k)
def tbox(x,y,z,buf=True):
    e=EXT(z); b=e/64 if buf else 0; return shapely.box(x*e-b,y*e-b,(x+1)*e+b,(y+1)*e+b)
TOL={10:4,11:4,12:4,13:4,14:1}      # tile units; one 512-px-tile pixel is 8 units below z14, 16 at z14 (M09: <= 1 px)

def put_polys(layer,feats,z,minpx=4,tol=None):
    """feats: [(props, world geometry)]; order is kept"""
    if not feats: return
    unit=EXT(z)/512; g=scaled(np.array([f[1] for f in feats],dtype=object),z); area=shapely.area(g)
    keep=np.flatnonzero(area>=minpx*unit*unit); 
    if not len(keep): return
    gs=shapely.make_valid(shapely.simplify(g[keep],TOL[z] if tol is None else tol,preserve_topology=True)); tr=STRtree(gs)
    for x,y in tiles(z):
        b=tbox(x,y,z); hit=np.sort(tr.query(b,predicate="intersects"))
        for h,c in zip(hit,shapely.intersection(gs[hit],b)):
            c=shapely.set_precision(shapely.transform(c,lambda a:a-[x*EXT(z),y*EXT(z)]),1)
            geom=[r for p in polys(c) for r in rings(p,.5)]
            emit(z,x,y,layer,3,feats[keep[h]][0],geom)
def put_lines(layer,feats,z,merge=True,minlen=0):
    """groups equal props, merges chains (direction kept), one feature per prop set and tile"""
    G=defaultdict(list)
    for p,g in feats: G[json.dumps(p,sort_keys=True,ensure_ascii=False)].append(g)
    P=[];L=[]
    for k,gs in G.items():
        m=shapely.line_merge(shapely.multilinestrings([l for g in gs for l in lines(g)]),directed=True) if merge else shapely.multilinestrings([l for g in gs for l in lines(g)])
        P.append(json.loads(k)); L.append(m)
    if not L: return
    gs=shapely.simplify(scaled(np.array(L,dtype=object),z),TOL[z]); tr=STRtree(gs)
    for x,y in tiles(z):
        b=tbox(x,y,z); off=np.array([x*EXT(z),y*EXT(z)])
        for h in np.sort(tr.query(b,predicate="intersects")):
            c=shapely.intersection(gs[h],b); c=shapely.line_merge(c,directed=True) if c.geom_type!="LineString" else c
            geom=[]
            for l in lines(c):
                a=dedupe(np.rint(np.asarray(l.coords)[:,:2]-off).astype(np.int64))
                if len(a)>=2 and (minlen==0 or l.length>=minlen): geom.append(a.ravel().tolist())
            emit(z,x,y,layer,2,P[h],geom)
def put_points(layer,feats,z,ids=False):
    """feats: [(props, lon, lat[, id])]"""
    if not feats: return
    w=world(np.array([[f[1],f[2]] for f in feats])); n=2**z; e=EXT(z); r=RANGE[z]
    for f,(wx,wy) in zip(feats,w):
        x,y=int(wx*n),int(wy*n)
        if r[0]<=x<=r[2] and r[1]<=y<=r[3]: emit(z,x,y,layer,1,f[0],[[int((wx*n-x)*e),int((wy*n-y)*e)]],f[3] if ids else None)
def geo(r): return shapely.make_valid(shapely.from_wkb(bytes(r["wkb"])))

# ---------- water & earth
wat=rows("select * from {water}"); water=[];wways=[];pools=[]
WIDE=proj(shapely.box(-81,25,-79,26))      # coast and earth continue past the study area so that z10-z13 do not end in a cut edge
clip=lambda fs:[(p,q) for p,g in fs for q in [shapely.intersection(g,COVER)] if not q.is_empty]
for r in wat:
    g=geo(r); t=r["class"]
    if t in("strait",): continue
    if r["subtype"]=="human_made": pools+= [({"kind":"pool"},proj(p)) for p in polys(g)]; continue
    if g.geom_type.endswith("LineString"): wways.append(({"kind":t,"name":r["name"]},proj(g))); continue
    for p in polys(g):
        q=proj(p)
        if t=="ocean": q=shapely.union(shapely.intersection(q,WIDE),proj(shapely.box(-80.0005,25,-79,26)))   # nothing but open sea east of 80 W here
        water+=[({"kind":t,"name":r["name"] if t!="ocean" else None},m) for m in polys(q)]
allw=shapely.union_all([g for _,g in water])
earth=[({},p) for p in polys(shapely.difference(WIDE,allw))]
wways=clip(wways)
log("earth parts",len(earth),"water",len(water))
for z in ZOOMS:
    put_polys("earth",earth,z,2); put_polys("water",water,z,4 if z<14 else .5); 
    put_lines("waterway",[f for f in wways if z>=13 or f[0]["name"]],z)

# ---------- landuse
LU={"grass":"grass","pitch":"pitch","bunker":"sand","residential":"residential","park":"park","garden":"garden","retail":"retail","playground":"playground","commercial":"retail","school":"school","construction":"construction","pedestrian":"pedestrian","recreation_ground":"park","brownfield":"construction","greenfield":"grass","track":"track","industrial":"industrial","religious":"religious","marina":"marina","flowerbed":"garden","dog_park":"park","hospital":"hospital","golf_course":"golf","military":"military","stadium":"stadium","grave_yard":"cemetery","cemetery":"cemetery","rough":"golf","college":"school","university":"school","plaza":"pedestrian","railway":"railway","quarry":"industrial","clinic":"hospital","plant_nursery":"garden","driving_range":"golf","resort":"retail","species_management_area":"park","theme_park":"park","nature_reserve":"park","aquaculture":"industrial","meadow":"grass"}
LAND={"wood":"wood","forest":"wood","grass":"grass","scrub":"scrub","heath":"scrub","beach":"beach","sand":"sand","wetland":"wetland","bare_rock":"rock","scree":"rock"}
lu=[]
def add(kind,g,name=None,sub=None):
    for p in polys(g): lu.append(({"kind":kind,"name":name,"sub":sub},proj(p)))
for r in rows("select * from {land_use}"):
    c=r["class"]; g=geo(r)
    if c=="track" and g.geom_type=="LineString": continue
    if c in("green","fairway","tee"): add("golf",g,None,c)
    elif c in LU: add(LU[c],g,r["name"])
for r in rows("select * from {land}"):
    if r["class"] in LAND: add(LAND[r["class"]],geo(r),r["name"])
def buf(g,m):   # metric buffer
    k=m/KY; s=shapely.transform(g,lambda a:a*[KX/KY,1]); return shapely.transform(shapely.buffer(s,k,cap_style="flat" if m>4 else "square",quad_segs=2),lambda a:a/[KX/KY,1])
infra=rows("select * from {infrastructure}"); piers=[]
for r in infra:
    c=r["class"]
    if c not in("pier","breakwater","parking","apron","runway","taxiway","taxilane","helipad","platform","boardwalk","stopway","international_airport","bus_station"): continue
    g=geo(r)
    if g.geom_type.endswith("Point"): continue
    line=g.geom_type.endswith("LineString")
    if c=="international_airport": add("airport",g,r["name"])
    elif c in("pier","boardwalk"): piers.append(buf(g,1.1) if line else g)
    elif c=="breakwater": add("rock",buf(g,2.5) if line else g)
    elif c=="platform": add("pedestrian",buf(g,1.5) if line else g)
    elif c in("runway","stopway"): add("runway",buf(g,27) if line else g)
    elif c in("taxiway","taxilane"): add("taxiway",buf(g,11.5 if c=="taxiway" else 9) if line else g)
    elif c in("parking","apron","helipad"): add(c,g)
add("pier",shapely.union_all(piers)); lu+=pools
TOP={"runway":3,"taxiway":2,"pool":4,"pier":4,"apron":1,"pitch":2,"helipad":3}
lu=clip(lu)
lu.sort(key=lambda f:(TOP.get(f[0]["kind"],0),-f[1].area))      # painter's order: large first, airfield, then pools and piers
log("landuse",len(lu))
for z in ZOOMS:
    big={"park","golf","beach","airport","wood","runway","cemetery","school","hospital","residential","industrial","retail","wetland","sand","military","marina","grass"}
    put_polys("landuse",[f for f in lu if z>=13 or f[0]["kind"] in big and not f[0]["sub"]],z,{10:16,11:12,12:10,13:6,14:.15}[z])

# ---------- roads
lanes={}
if os.path.exists(f"{RAW}/osm_lanes.csv"):
    for r in csv.DictReader(open(f"{RAW}/osm_lanes.csv"),delimiter="|"):
        try: lanes[r["@id"]]=max(1,min(8,round(float(r["lanes"]))))
        except ValueError: pass
srcs=defaultdict(list)
if os.path.exists(f"{RAW}/segment_source.parquet"):
    for r in rows("select id,sources from {segment_source}"):
        for s in r["sources"] or []:
            if s["record_id"] and s["record_id"][0]=="w": srcs[r["id"]].append((s["record_id"][1:].split("@")[0],s.get("between")))
KIND={"motorway":"motorway","trunk":"trunk","primary":"primary","secondary":"secondary","tertiary":"tertiary","residential":"residential","unclassified":"residential","living_street":"residential","service":"service","unknown":"service","footway":"footway","cycleway":"cycleway","path":"path","track":"path","steps":"steps","pedestrian":"pedestrian"}
NET={"US:I":(0,"I "),"US:US":(1,"US "),"US:FL":(2,"FL "),"US:FL:Toll":(2,"FL ")}
DEF={"motorway":(4,3),"trunk":(4,3),"primary":(4,2),"secondary":(4,2),"tertiary":(2,2),"residential":(2,1),"service":(2,1)}   # (two-way, one-way)
def width(kind,sub,link,n,one):
    if kind=="motorway": return n*3.6+(3 if link else 4.5)
    if kind in("trunk","primary"): return n*3.35+(1.5 if link else 1)
    if kind in("secondary","tertiary"): return n*3.25+1
    if kind=="residential": return max(6.6 if not one else 5.2,n*3.1+.6)
    if kind=="service": return {"alley":3.6,"driveway":3.4,"parking_aisle":6.0,"private":4.2}.get(sub,4.0 if one else 5.6)
    return {"footway":3.0 if sub=="crosswalk" else 1.8,"cycleway":2.6,"pedestrian":6,"path":1.8,"steps":2.2}.get(kind,3)
def cover(b,t): return b is None or b[0]<=t<=b[1]
roads=[];nl=[0,0]
for r in rows("select * from {segment}"):
    g=shapely.from_wkb(bytes(r["wkb"])); 
    if g.geom_type!="LineString": continue
    st=r["subtype"]
    if st=="water": wways.append(({"kind":"ferry","name":r["name"]},proj(g))); continue
    base={}
    if st=="rail":
        if r["class"] in("unknown",None): continue
        base=dict(kind="rail",sub={"standard_gauge":None}.get(r["class"],r["class"]),name=r["name"])
        kind="rail"
    else:
        kind=KIND.get(r["class"]); 
        if not kind: continue
        sub="private" if r["class"]=="unknown" else r["subclass"] if r["subclass"] in("sidewalk","crosswalk","parking_aisle","driveway","alley","cycle_crossing") else None
        refs=sorted((NET[x["network"]][0],NET[x["network"]][1]+x["ref"]) for x in r["routes"] or [] if x["network"] in NET and x["ref"])
        base=dict(kind=kind,sub=sub,name=r["name"],ref=refs[0][1] if refs else None)
    one=0
    for a in r["access_restrictions"] or []:
        w=a["when"] or {}
        if a["access_type"]=="denied" and w.get("heading") and not w.get("during") and not w.get("mode") and not w.get("using"):
            b=a["between"]
            if b is None or b[1]-b[0]>.5: one=1 if w["heading"]=="backward" else -1
    cuts={0.,1.}
    reopen(r["id"],r["road_flags"])   # construction=widening is not a closure; everything else flagged stays off the map, motorways included
    for f in (r["road_flags"] or [])+(r["level_rules"] or []):
        if f["between"]: cuts|=set(f["between"])
    src=srcs.get(r["id"],[])
    if kind in DEF:
        for w,b in src:
            if b: cuts|=set(b)
    cuts=sorted(cuts); m=metres(g); L=m.length
    if L<=0: continue
    cuts=[c for i,c in enumerate(cuts) if i==0 or c==1. or (c-cuts[i-1])*L>.5]
    for a,b in zip(cuts,cuts[1:]):
        if b-a<1e-9: continue
        t=(a+b)/2; fl=set(); lv=0; p=dict(base)
        for f in r["road_flags"] or []:
            if cover(f["between"],t): fl|=set(f["values"])
        if "is_abandoned" in fl or "is_under_construction" in fl or "is_indoor" in fl and kind in("footway","steps"): continue
        for f in r["level_rules"] or []:
            if cover(f["between"],t): lv=f["value"]
        if "is_link" in fl: p["link"]=True
        if "is_bridge" in fl or lv>0: p["bridge"]=max(1,lv)
        if "is_tunnel" in fl or lv<0: p["tunnel"]=True
        if one and kind!="rail": p["oneway"]=1
        if kind in DEF:
            n=next((lanes[w] for w,bb in src if w in lanes and cover(bb,t)),None); nl[n is not None]+=1 if kind!="service" else 0
            if n is None: n=1 if p.get("link") else DEF[kind][1 if one else 0]
            if kind=="service": n=1 if one or sub in("alley","driveway") else 2
            p["lanes"]=n
            p["w"]=round(width(kind,sub,p.get("link"),n,one),1)
        elif kind!="rail": p["w"]=width(kind,sub,False,1,one)
        geom=g if a==0 and b==1 else None
        if geom is None:   # cut in metric space so that fractions are true lengths
            s=substring(m,a*L,b*L); geom=shapely.transform(s,lambda q:np.column_stack([q[:,0]/KX-80.2,q[:,1]/KY+25.785]))
        if geom.geom_type!="LineString": continue
        if one==-1: geom=shapely.reverse(geom)
        roads.append((p,proj(geom)))
log("road pieces",len(roads),"lanes tagged/default",nl[1],nl[0])
RZ={10:{"motorway","trunk","primary"},11:{"motorway","trunk","primary","secondary"},12:{"motorway","trunk","primary","secondary","tertiary","rail"},13:{"motorway","trunk","primary","secondary","tertiary","residential","rail","pedestrian"}}
ORD=["steps","path","footway","cycleway","pedestrian","rail","service","residential","tertiary","secondary","primary","trunk","motorway"]
roads=clip(roads)
# kerb-to-kerb width from mapped crosswalks: they run sidewalk centre to sidewalk centre, 5 m more than the carriageway on roads
# whose lane count is tagged (measured on this data). Used to widen two-lane streets with parking, never to narrow anything.
KM=2*math.pi*6371008.8*math.cos(math.radians(25.785))
cw=shapely.get_parts(shapely.line_merge(shapely.multilinestrings([l for p,g in roads if p.get("sub")=="crosswalk" for l in lines(g)])))
adj=[i for i,(p,g) in enumerate(roads) if p["kind"] in("residential","tertiary","secondary") and p.get("name") and not p.get("link") and (p["kind"]=="residential" or not p.get("oneway")) and p["lanes"]<=2]
allr=[i for i,(p,g) in enumerate(roads) if p["kind"] in("motorway","trunk","primary","secondary","tertiary","residential")]
rt=STRtree([roads[i][1] for i in allr]); est=defaultdict(list); a,b=rt.query(cw,predicate="intersects"); hits=defaultdict(set)
for i,j in zip(a,b): hits[i].add(allr[j])
for i,js in hits.items():
    names={roads[j][0].get("name") for j in js}
    if len(names)==1 and None not in names and 9<(L:=cw[i].length*KM)<22: q=cw[i].centroid; est[names.pop()].append((q.x,q.y,L-5))
nw=0
for i in adj:
    p,g=roads[i]; q=g.centroid; E_=sorted(e for x,y,e in est.get(p["name"],()) if math.hypot(x-q.x,y-q.y)*KM<500)
    if E_:
        w=round(max(p["w"],min(E_[len(E_)//2],p["w"]+5)),1); nw+=w>p["w"]; p["w"]=w
log("widened from crosswalks",nw,"of",len(adj))
if os.environ.get("DUMP_ROADS"): import pickle; pickle.dump(roads,open(os.environ["DUMP_ROADS"],"wb"))
roads.sort(key=lambda f:(f[0].get("bridge",0)-bool(f[0].get("tunnel")),ORD.index(f[0]["kind"])))
for z in ZOOMS:
    fs=[]
    for p,g in roads:
        if z<14:
            if p["kind"] not in RZ[z] or p.get("link") and z<12: continue
            if z<13: p={k:v for k,v in p.items() if k not in("lanes","w","bridge","tunnel","sub")}
            elif "w" in p: p={k:v for k,v in p.items() if k!="lanes"}
        fs.append((p,g))
    put_lines("roads",fs,z)
    if z>=11: put_lines("waterway",clip([f for f in wways if f[0]["kind"]=="ferry"]),z)
log("roads done")

# ---------- buildings
BK={"house":"house","detached":"house","bungalow":"house","semidetached_house":"house","terrace":"house","static_caravan":"mobile_home","cabin":"house","hut":"shed","apartments":"apartments","residential":"apartments","dormitory":"apartments","retail":"retail","kiosk":"retail","commercial":"commercial","hotel":"hotel","office":"office","government":"civic","public":"civic","library":"civic","post_office":"civic","fire_station":"civic","school":"school","university":"school","college":"school","kindergarten":"school","hospital":"hospital","church":"church","cathedral":"church","chapel":"church","synagogue":"church","temple":"church","parking":"parking","garage":"garage","carport":"roof","roof":"roof","shelter":"roof","shed":"shed","greenhouse":"shed","farm_auxiliary":"shed","industrial":"industrial","warehouse":"industrial","hangar":"industrial","storage_tank":"tank","service":"service","train_station":"transit","stadium":"stadium","grandstand":"stadium","pavilion":"civic"}
SK={"commercial":"commercial","religious":"church","civic":"civic","medical":"hospital","education":"school","entertainment":"civic","residential":"apartments","industrial":"industrial","transportation":"transit"}
B=rows("select * from {building}")
parts=defaultdict(list)
if os.path.exists(f"{RAW}/building_part.parquet"):
    for r in rows("select * from {building_part}"): parts[r["building_id"]].append(r)
zones=[(LU.get(r["class"]),geo(r)) for r in rows("select class,wkb from {land_use} where class in ('retail','commercial','industrial','residential','school','hospital','university','college')")]
ztree=STRtree([g for _,g in zones])
G=shapely.make_valid(shapely.from_wkb([bytes(b["wkb"]) for b in B])); A=shapely.area(G)*KX*KY; CN=shapely.centroid(G)
zone=[None]*len(B)
bi,zi=ztree.query(CN,predicate="within")
for b,q in zip(bi,zi): zone[b]=zones[q][0] if zone[b] in(None,"residential") else zone[b]
FL=3.2; fixed=defaultdict(int)
def height(b,area,kind):
    h,f=b["height"],b["num_floors"]
    if f and not(1<=f<=90): f=None
    if h is not None and h<2.2: h=None; fixed["too_low"]+=1
    if h and f and f>=3 and not(2.0<=h/f<=8): h=None; fixed["floors_disagree"]+=1
    if h and f is None and h>18 and area<60 and not b["name"]: h=None; fixed["tall_sliver"]+=1
    if h: return round(h,1),False
    if f: fixed["from_floors"]+=1; return round(f*FL+(1.5 if f>6 else .5),1),True
    fixed["heuristic"]+=1
    d={"house":4.6,"mobile_home":3.4,"shed":2.6,"roof":3.4,"garage":3,"apartments":9.6 if area>300 else 6.4,"hotel":16,"office":14,"hospital":16,"parking":12,"school":7.5,"church":9,"industrial":8,"tank":9,"stadium":18}.get(kind)
    return (d or (2.8 if area<40 else 4.4 if area<250 else 5.5 if area<1200 else 7.5)),True
def infer(b,area,z):
    k=BK.get(b["class"]) or SK.get(b["subtype"])
    if k: return k
    h=b["height"] or (b["num_floors"] or 0)*FL or 4.5
    if z in("school","hospital"): return z
    if area<45 and h<4.5: return "shed"
    if z=="industrial": return "industrial"
    if z=="retail": return "office" if h>30 else "commercial"
    if h>=11: return "apartments"
    if area<450 and h<=8.5: return "house"
    return "commercial" if area>1400 else "apartments" if h>6.5 else "commercial" if area>700 else "house"
blds=[]
for b,g,a,c,z in zip(B,G,A,CN,zone):
    kind=infer(b,a,z); h,_=height(b,a,kind)
    ps=parts.get(b["id"]) if b["has_parts"] else None; done=False
    if ps:
        pg=[(q,geo(q)) for q in ps]; cov=shapely.area(shapely.intersection(shapely.union_all([x for _,x in pg]),g))/max(g.area,1e-15)
        if cov>.6:
            hs=[]
            for q,x in pg:
                ph=q["height"] or (q["num_floors"] and q["num_floors"]*FL) or h; mh=q["min_height"] or (q["min_floor"] and q["min_floor"]*FL) or 0
                if ph-mh<1: continue
                hs.append((round(ph,1),round(mh,1),x,q))
            if hs:
                done=True; top=max(hs,key=lambda t:t[2].area)   # the name goes to the largest part, not to a spire
                for t in hs: blds.append(dict(h=t[0],mh=t[1] or None,kind=kind,name=b["name"] if t is top else None,g=t[2],id=hid(t[3]["id"]),a=t[2].area*KX*KY))
                fixed["split_into_parts"]+=1
    if not done: blds.append(dict(h=h,mh=None,kind=kind,name=b["name"],g=g,id=hid(b["id"]),a=a))
seen=set()
for b in blds:
    while b["id"] in seen: b["id"]=b["id"]%0xffffffff+1
    seen.add(b["id"])
log("buildings",len(blds),dict(fixed))
bg=proj(np.array([b["g"] for b in blds],dtype=object)); drop=0
for z in (13,14):
    e=EXT(z); R=RANGE[z]; sg=scaled(bg,z); sg=shapely.simplify(sg,{13:3,14:.7}[z],preserve_topology=True); cs=shapely.centroid(scaled(bg,z))
    for b,g,c in zip(blds,sg,cs):
        if z==13 and not(b["a"]>700 or b["h"]>22): continue
        x,y=int(c.x//e),int(c.y//e)
        if not(R[0]<=x<=R[2] and R[1]<=y<=R[3]): drop+=z==14; continue
        geom=[r for p in polys(g) for r in rings(shapely.transform(p,lambda a:a-[x*e,y*e]),1)]
        if z==14 and not geom: drop+=1
        emit(z,x,y,"buildings",3,dict(h=b["h"],mh=b["mh"],kind=b["kind"],name=b["name"] if z==14 else None),geom,b["id"])
log("buildings done, dropped",drop)

# ---------- points
P=load_pois(); LOW={"office","realestate","finance","law","home","travel"}
for z in ZOOMS:
    if z==14: S=[p for p in P if p["cat"] not in LOW or p["rank"]<830]
    else:     # best per cell
        cell=512/{10:4,11:5,12:6,13:9}[z]; best={}
        for p in P:
            w=world(np.array([[p["x"],p["y"]]]))[0]*2**z*512; best.setdefault((int(w[0]//cell),int(w[1]//cell)),p)
        S=[p for p in best.values() if p["rank"]<{10:200,11:260,12:420,13:620}[z]]
    put_points("pois",[({"name":p["name"],"cat":p["cat"],"icon":p["cat"],"rank":p["rank"]},p["x"],p["y"],p["id"]) for p in S],z,True)
pl=[]; FIXPT=place_points()
for r in rows("select name,class,subtype,population p,x,y from {division}"):
    if NOTPLACE.search(r["name"]) or r["subtype"]=="microhood": continue
    r["x"],r["y"]=FIXPT.get(r["name"],(r["x"],r["y"]))
    c=r["class"]
    if c in("city","town","village"): k,rk="city",1 if r["name"]=="Miami" else 3 if (r["p"] or 0)>40000 else 8
    else:
        big=r["name"] in("Brickell","Wynwood","Little Havana","Coconut Grove","Downtown Miami","South Beach","Little Haiti","Design District","Liberty City","Overtown","Allapattah","Edgewater","Midtown")
        k,rk="neighborhood",20 if big else 60 if re.search("Village",r["name"]) else 40
    pl.append(({"name":r["name"],"kind":k,"rank":rk},r["x"],r["y"]))
isl={}; AREA=shapely.box(W,25.70,E,25.87)
for r in rows("select name,class,wkb from {land} where class in('island','islet') and name is not null"):
    g=geo(r); 
    if g.area>isl.get(r["name"],(None,-1))[1]: isl[r["name"]]=(g,g.area)
for n,(g,a) in isl.items():
    if n=="Venetian Islands" or not shapely.intersects(g,AREA): continue
    p=shapely.point_on_surface(shapely.intersection(g,AREA)) if a else g
    pl.append(({"name":n,"kind":"island","rank":30 if a*KX*KY>1e6 else 50},p.x,p.y))
pl+=[({"name":"Biscayne Bay","kind":"water","rank":5},-80.168,25.800),({"name":"Biscayne Bay","kind":"water","rank":6},-80.200,25.725),({"name":"Atlantic Ocean","kind":"water","rank":4},-80.116,25.785)]
for z in ZOOMS: put_points("places",[p for p in pl if z>=12 or p[0]["rank"]<=20],z)
pts=lambda cl:[({},g.x,g.y) for r in infra if r["class"]==cl for g in [shapely.from_wkb(bytes(r["wkb"]))] if g.geom_type=="Point"]
trees=[];tr_n=0
for r in rows("select class,wkb from {land} where class in('tree','tree_row','shrub')"):
    g=shapely.from_wkb(bytes(r["wkb"]))
    if g.geom_type=="Point": trees.append(({},g.x,g.y))
    elif g.geom_type=="LineString":
        m=metres(g)
        for d in np.arange(0,m.length+.1,8): q=m.interpolate(d); trees.append(({},q.x/KX-80.2,q.y/KY+25.785)); tr_n+=1
put_points("trees",trees,14); put_points("lamps",pts("street_lamp"),14); put_points("signals",pts("traffic_signals"),14)
hn=rows("select number n,avg(x) x,avg(y) y from (select * from {address} where number is not null and street is not null) group by number,street,round(x,3),round(y,3)")
put_points("housenumbers",[({"n":r["n"]},r["x"],r["y"]) for r in hn],14)
out.close(); log("features",sum(cnt.values()),{f"{l}@14":c for (z,l),c in sorted(cnt.items()) if z==14}, "trees from rows",tr_n)
subprocess.run(["node","--max-old-space-size=6000",os.path.join(ROOT,"pipeline","02_encode.mjs"),TMP],check=True)
os.remove(TMP); log("done")
