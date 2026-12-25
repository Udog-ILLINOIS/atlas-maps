"""One city at street level (z10-14) in the OpenMapTiles layer schema from Overture Maps (ODbL) -> data/regions/<id>/tiles + places.json.
Run: ATLAS_REGION=chicago python3 pipeline/01_extract.py && ATLAS_REGION=chicago python3 pipeline/01b_extract_extra.py && ATLAS_REGION=chicago python3 pipeline/06_region.py
z14 is made for routing as well as drawing: road lines are not merged or simplified, every Overture connector (junction) is a vertex of each line through it."""
import duckdb, os, re, json, math, subprocess, time, heapq
from collections import defaultdict, Counter
import numpy as np, shapely
from region import W,S,E as EAST,N,RAW,OUT,ROOT,REG,LAT0
from omt_tiler import *
from common import category, hid, norm, LABEL, BASE
T0=time.time(); log=lambda *a:print(f"{time.time()-T0:6.1f}s",*a,flush=True)
if os.environ.get("REGION_BBOX"): W,S,EAST,N=map(float,os.environ["REGION_BBOX"].split(","))   # cut a smaller area out of the same extract
con=duckdb.connect(); con.execute("load spatial;set enable_progress_bar=false")
KY=111195.08; KX=KY*math.cos(math.radians(LAT0))
def rows(sql):
    r=con.execute(re.sub(r"\{(\w+)\}",lambda m:f"'{RAW}/{m[1]}.parquet'",sql)); k=[d[0] for d in r.description]
    while b:=r.fetchmany(20000): yield from (dict(zip(k,x)) for x in b)
geo=lambda r:shapely.from_wkb(bytes(r["wkb"])); AREA=shapely.box(W,S,EAST,N); PAD=shapely.box(W-.004,S-.003,EAST+.004,N+.003)   # a little beyond the edge for the tile buffer
def poly(g): return [proj(p) for p in parts(shapely.intersection(shapely.make_valid(g),PAD),"Polygon")]
def line(g): return [proj(p) for p in parts(shapely.intersection(g,PAD),"LineString")]
TMP=RAW+"/omt.ndjson"; t=Tiler(TMP,(W,S,EAST-1e-9,N)); Z=range(10,15); TOL=lambda z:4 if z<14 else 1

# ---------- water
wat=[];ww=[]; WC={"river":"river","canal":"river","lake":"lake","ocean":"ocean","swimming_pool":"swimming_pool","pond":"pond","lagoon":"lake","reservoir":"lake","basin":"pond","water":"pond","reflecting_pool":"pond","fishpond":"pond","wastewater":None}
lakes=[]
for r in rows("select name,class,wkb from {water}"):
    g=geo(r); c=r["class"]
    if c in("fairway","strait","bay","cape","shoal","waterfall","spring"): continue
    if g.geom_type.endswith("LineString"):
        ww+=[({"class":"river" if c=="river" else "canal" if c=="canal" else "stream","name":r["name"]},l) for l in line(g)]; continue
    c=WC.get(c,"pond")
    if c and not g.geom_type.endswith("Point"):
        P=poly(g); wat+=[({"class":c},p) for p in P]
        if r["name"] and c in("lake","ocean","river") and P: lakes.append((r["name"],max(P,key=lambda p:p.area)))
for z in Z:
    t.polys("water",[f for f in wat if z>13 or f[0]["class"]!="swimming_pool"],z,TOL(z),4 if z<14 else .5)
    t.lines("waterway",[f for f in ww if z>12 or f[0]["class"]!="stream"],z,TOL(z))

# ---------- land cover and use
COVER={"grass":("grass","grass"),"meadow":("grass","meadow"),"greenfield":("grass","grass"),"park":("grass","park"),"dog_park":("grass","park"),"garden":("grass","garden"),"flowerbed":("grass","flowerbed"),"recreation_ground":("grass","recreation_ground"),"allotments":("grass","allotments"),"plant_nursery":("grass","garden"),"golf_course":("grass","golf_course"),"driving_range":("grass","golf_course"),"nature_reserve":("grass","park"),"farmland":("farmland","farmland"),"bunker":("sand","sand"),
 "wood":("wood","wood"),"forest":("wood","forest"),"scrub":("grass","scrub"),"heath":("grass","heath"),"grassland":("grass","grassland"),"sand":("sand","sand"),"beach":("sand","beach"),"dune":("sand","dune"),"wetland":("wetland","wetland"),"bare_rock":("rock","bare_rock"),"scree":("rock","scree")}
USE={"residential":"residential","retail":"retail","commercial":"commercial","industrial":"industrial","brownfield":"industrial","railway":"railway","construction":"industrial","school":"school","kindergarten":"kindergarten","university":"university","college":"college","hospital":"hospital","cemetery":"cemetery","grave_yard":"cemetery","pitch":"pitch","track":"track","playground":"playground","stadium":"stadium","military":"military","zoo":"zoo","works":"industrial"}
cov=[];use=[];named=[]
for tb in("land_use","land"):
    for r in rows(f"select name,class,wkb from {{{tb}}}"):
        c=r["class"]
        if c not in COVER and c not in USE: continue
        g=geo(r)
        if not g.geom_type.endswith("Polygon"): continue
        for p in poly(g):
            if c in COVER: a,b=COVER[c]; cov.append(({"class":a,"subclass":b},p))
            else: use.append(({"class":USE[c]},p))
        if r["name"] and c in("park","golf_course","beach","cemetery","zoo","university","nature_reserve","garden"): named.append((r["name"],c,g))
big=lambda f:-f[1].area; cov.sort(key=big); use.sort(key=big); aero=[]; signals=[]; piers=[]
for r in rows("select name,class,wkb from {infrastructure} where class in('traffic_signals','pier','breakwater','runway','taxiway','apron','helipad','international_airport','regional_airport','airport')"):
    g=geo(r); c=r["class"]
    if c=="traffic_signals": 
        if g.geom_type=="Point": signals.append(({},g.x,g.y))
    elif c in("pier","breakwater"): 
        if g.geom_type.endswith("LineString"): k=2/KY; g=shapely.transform(shapely.buffer(shapely.transform(g,lambda a:a*[KX/KY,1]),k,cap_style="flat"),lambda a:a/[KX/KY,1])
        piers+=[({"class":"pier"},p) for p in poly(g)] if g.geom_type.endswith("Polygon") else []
    elif c in("runway","taxiway","apron","helipad"): aero.append((c,g))
for z in Z:
    t.polys("landcover",[f for f in cov if z>12 or f[0]["subclass"] in("park","golf_course","wood","forest","beach","wetland")],z,TOL(z),{10:16,11:12,12:10,13:6,14:.5}[z])
    t.polys("landuse",[f for f in use if z>12 or f[0]["class"] in("residential","industrial","cemetery","railway","university","hospital")],z,TOL(z),{10:16,11:12,12:10,13:6,14:.5}[z])
    if z>11: t.polys("transportation",piers,z,TOL(z),2 if z>13 else 6)
    for c,g in aero:
        if g.geom_type.endswith("LineString"): t.lines("aeroway",[({"class":c},l) for l in line(g)],z,TOL(z))
        else: t.polys("aeroway",[({"class":c},p) for p in poly(g)],z,TOL(z))
log("land",len(cov),len(use),"signals",len(signals)); t.points("traffic_signals",signals,14)

# ---------- roads
KIND={"motorway":"motorway","trunk":"trunk","primary":"primary","secondary":"secondary","tertiary":"tertiary","residential":"minor","unclassified":"minor","living_street":"minor","service":"service","unknown":"service","track":"track","footway":"path","cycleway":"path","path":"path","steps":"path","pedestrian":"path"}
NET={"US:I":(0,"us-interstate"),"US:US":(1,"us-highway"),"US:"+REG.get("region","IL"):(2,"us-state")}
pt=duckdb.connect(); C={a:(b,c) for a,b,c in con.execute(f"select id,x,y from '{RAW}/connector.parquet'").fetchall()}
road=[];names=[];street=defaultdict(lambda:[0,None,None]); added=0; seg=Counter()
def covers(b,m): return b is None or b[0]<=m<=b[1]
for r in rows("select id,subtype,class,subclass,name,routes,connectors,speed_limits,access_restrictions,road_flags,level_rules,wkb from {segment}"):
    g=geo(r)
    if g.geom_type!="LineString" or not shapely.intersects(g,PAD): continue
    st=r["subtype"]
    if st=="water": road.append(({"class":"ferry"},proj(g))); continue
    if st=="rail":
        if r["class"] in(None,"unknown"): continue
        k="transit" if r["class"] in("subway","light_rail","monorail","tram") else "rail"; base={"class":k,"subclass":r["class"] if k=="transit" else "rail"}
    else:
        k=KIND.get(r["class"])
        if not k: continue
        base={"class":k}
        if k=="path": base["subclass"]=r["class"]
        if k=="service" and r["subclass"] in("alley","driveway","parking_aisle"): base["service"]=r["subclass"]
    acc=r["access_restrictions"] or []; one=0; deny=r["class"]=="unknown"
    for a in acc:
        w=a["when"] or {}
        if a["access_type"]!="denied" or w.get("during") or w.get("vehicle"): continue
        b=a["between"]; whole=b is None or b[1]-b[0]>.5
        if not whole: continue
        md=w.get("mode") or []
        if w.get("heading"):
            if not md and not w.get("using") or "vehicle" in md or "motor_vehicle" in md or "car" in md: one=1 if w["heading"]=="backward" else -1
        elif k!="path" and (not md and not w.get("recognized") and not w.get("using") or "motor_vehicle" in md or "vehicle" in md or "car" in md): deny=True
    if deny and k!="path": base["access"]="no"
    # vertices with their share of the length; connectors become vertices
    a=np.asarray(g.coords)[:,:2]; d=np.hypot(np.diff(a[:,0])*KX,np.diff(a[:,1])*KY); L=d.sum()
    if L<=0: continue
    f=np.concatenate([[0],np.cumsum(d)])/L; V=[(float(q),float(x),float(y)) for q,(x,y) in zip(f,a)]
    for c in r["connectors"] or []:
        p=C.get(c["connector_id"]); 
        if p is None: continue
        if min(abs(x-p[0])+abs(y-p[1]) for _,x,y in V)>2e-7: V.append((c["at"],*p)); added+=1
    V.sort(key=lambda v:v[0]); cuts={0.,1.}
    for q in (r["road_flags"] or [])+(r["level_rules"] or [])+[s for s in(r["speed_limits"] or []) if k!="path"]:
        if q["between"]: cuts|=set(q["between"])
    cuts=sorted(c for c in cuts if 0<=c<=1); cuts=[c for i,c in enumerate(cuts) if i==0 or c==1. or (c-cuts[i-1])*L>.5]
    def at(m):
        for (q0,x0,y0),(q1,x1,y1) in zip(V,V[1:]):
            if q0<=m<=q1: u=(m-q0)/(q1-q0) if q1>q0 else 0; return (x0+(x1-x0)*u,y0+(y1-y0)*u)
        return V[-1][1:]
    ref=sorted((NET[x["network"]],x["ref"]) for x in r["routes"] or [] if x["network"] in NET and x["ref"]); nm=r["name"]
    for a0,a1 in zip(cuts,cuts[1:]):
        m=(a0+a1)/2; fl=set(); lv=0; p=dict(base)
        for q in r["road_flags"] or []:
            if covers(q["between"],m): fl|=set(q["values"])
        if fl&{"is_abandoned","is_under_construction"} or "is_indoor" in fl and k=="path": continue
        for q in r["level_rules"] or []:
            if covers(q["between"],m): lv=q["value"]
        if "is_link" in fl or r["subclass"]=="link": p["ramp"]=1
        if "is_bridge" in fl or lv>0 and "is_tunnel" not in fl: p["brunnel"]="bridge"
        elif "is_tunnel" in fl or lv<0: p["brunnel"]="tunnel"
        if lv: p["layer"]=lv
        if one: p["oneway"]=1
        for s in r["speed_limits"] or []:
            w=s["when"] or {}
            if covers(s["between"],m) and s["max_speed"] and not w.get("during") and not w.get("mode") and not w.get("vehicle") and k!="path": p["maxspeed"]=round(s["max_speed"]["value"]*(1 if s["max_speed"]["unit"]=="mph" else .6214))
        xy=[at(a0)]+[v[1:] for v in V if a0<v[0]<a1]+[at(a1)]; xy=[q for i,q in enumerate(xy) if i==0 or q!=xy[i-1]]
        if len(xy)<2: continue
        if one==-1: xy=xy[::-1]
        l=proj(shapely.linestrings(xy)); road.append((p,l)); seg[k]+=1
        if st=="road" and (nm or ref) and not (k=="path" and r["subclass"] in("sidewalk","crosswalk")):
            n={"class":k,"name":nm,"ref":ref[0][1] if ref else None,"network":ref[0][0][1] if ref else None}
            if k=="path": n["subclass"]=r["class"]
            if not p.get("ramp"): names.append((n,l))
    if nm and st=="road" and k not in("path","service","track") and not re.search(r"\b(Exit|Entrance|Ramp)\b",nm):
        q=street[nm]; q[0]+=L
        if q[1] is None or L>q[1]: q[1]=L; q[2]=at(.5)
log("roads",dict(seg),"connector vertices added",added)
ORD=["path","track","ferry","rail","transit","service","minor","tertiary","secondary","primary","trunk","motorway"]; road.sort(key=lambda f:(f[0].get("layer",0),ORD.index(f[0]["class"])))
RZ={10:{"motorway","trunk","primary"},11:{"motorway","trunk","primary","secondary"},12:{"motorway","trunk","primary","secondary","tertiary","rail"},13:{"motorway","trunk","primary","secondary","tertiary","minor","rail","transit"}}
for z in range(10,14):
    keep={"class","subclass","ramp","brunnel"} if z>12 else {"class","ramp"}
    t.lines("transportation",[({k:v for k,v in p.items() if k in keep},l) for p,l in road if p["class"] in RZ[z] and not(p.get("ramp") and z<12)],z,TOL(z),minlen=12)
    t.lines("transportation_name",[(p,l) for p,l in names if p["class"] in RZ[z] and p["class"]!="minor" or z==13 and p["class"]=="minor"],z,8,minlen=120)
t.lines("transportation",road,14,0,merge=False,group=True); t.lines("transportation_name",names,14,2)
log("roads tiled")

# ---------- buildings
B=list(rows("select id,name,class,subtype,height,num_floors,min_height,has_parts,wkb from {building}")); bp=defaultdict(list)
if os.path.exists(RAW+"/building_part.parquet"):
    for r in rows("select building_id,height,num_floors,min_height,min_floor,id,wkb from {building_part}"): bp[r["building_id"]].append(r)
G=shapely.make_valid(shapely.from_wkb([bytes(b["wkb"]) for b in B])); CN=shapely.centroid(G); A=shapely.area(G)*KX*KY; bl=[]; FL=3.2; core=REG.get('core'); SMALL=70   # sheds and garages outside the core area are left out: they are 40 % of the shapes
inb=(shapely.get_x(CN)>=W)&(shapely.get_x(CN)<EAST)&(shapely.get_y(CN)>=S)&(shapely.get_y(CN)<N)
def H(b,a):
    h,f=b["height"],b["num_floors"]
    if h is not None and (h<2.2 or f and f>=3 and not 2<=h/f<=8): h=None
    return h or (f*FL+(1.5 if f>6 else .5) if f and f<130 else 3 if a<45 else 5.5 if a<250 else 6.5 if a<1200 else 8)
for b,g,a,i,c in zip(B,G,A,inb,CN):
    if not i or a<(12 if core is None or core[0]<=c.x<=core[2] and core[1]<=c.y<=core[3] else SMALL): continue
    h=H(b,a); ps=bp.get(b["id"]) if b["has_parts"] else None
    if ps:
        q=[(p,shapely.make_valid(geo(p))) for p in ps]
        if shapely.area(shapely.intersection(shapely.union_all([x for _,x in q]),g))>.6*g.area:
            for p,x in q:
                ph=p["height"] or p["num_floors"] and p["num_floors"]*FL or h; mh=p["min_height"] or p["min_floor"] and p["min_floor"]*FL or 0
                if ph-mh>=1: bl.append((round(ph),round(mh),hid(p["id"]),proj(x),x.area*KX*KY))
            continue
    bl.append((round(h),0,hid(b["id"]),proj(g),a))
del B,G; arr=np.array([b[3] for b in bl],dtype=object)
for z in(13,14):      # every building whole, in the tile that holds its centre
    k=2**z*E; sg=shapely.simplify(shapely.transform(arr,lambda a:a*k),3 if z==13 else 1.6,preserve_topology=True); c=shapely.get_coordinates(shapely.centroid(sg)); bb=shapely.bounds(arr); r=t.lim(z)
    grp=defaultdict(list)       # same height, same tint: one multi-polygon feature per tile (a third smaller, nothing lost)
    for (h,mh,i,_,a),g,(cx,cy) in zip(bl,sg,c):
        if z==13 and not(a>900 or h>24): continue
        x,y=int(cx//E),int(cy//E)
        if not(r[0]<=x<=r[2] and r[1]<=y<=r[3]): continue
        grp[(x,y,h,mh,(i&3)*32)]+=[q for p in parts(g,"Polygon") for q in rings(shapely.transform(p,lambda v:v-[x*E,y*E]))]
    for (x,y,h,mh,i),v in sorted(grp.items()): t.emit(z,x,y,"building",3,{"render_height":h,"render_min_height":mh or None},v,i or None)
log("buildings",len(bl))

# ---------- points
OSM={"airport":("aerodrome","airport"),"stadium":("stadium","stadium"),"hospital":("hospital","hospital"),"university":("college","university"),"museum":("museum","museum"),"beach":("beach","beach"),"marina":("harbor","marina"),"transit":("railway","station"),"theatre":("theatre","theatre"),"cinema":("cinema","cinema"),"gallery":("art_gallery","gallery"),"nightlife":("bar","nightclub"),"bar":("bar","bar"),"coffee":("cafe","cafe"),"dessert":("bakery","bakery"),"fastfood":("fast_food","fast_food"),"restaurant":("restaurant","restaurant"),"hotel":("lodging","hotel"),"mall":("shop","mall"),"pharmacy":("pharmacy","pharmacy"),"grocery":("grocery","supermarket"),"gas":("fuel","fuel"),"library":("library","library"),"school":("school","school"),"police":("police","police"),"fire":("fire_station","fire_station"),"post":("post","post_office"),"government":("town_hall","government"),"worship":("place_of_worship","place_of_worship"),"park":("park","park"),"gym":("sports_centre","gym"),"sports":("stadium","sports_centre"),"attraction":("attraction","attraction"),"bank":("bank","bank"),"clothing":("clothing_store","clothes"),"electronics":("shop","electronics"),"shop":("shop","shop"),"vet":("veterinary","veterinary"),"beauty":("hairdresser","beauty"),"laundry":("laundry","laundry"),"carrental":("car","car_rental"),"carcare":("car","car_repair")}
P=[]; stack=Counter()
for r in rows("select id,name,taxonomy.hierarchy h,basic_category b,confidence c,websites w,phones p,addresses a,x,y from {place} where name is not null and confidence>=0.55"):
    if not(W<=r["x"]<EAST and S<=r["y"]<N) or not norm(r["name"]): continue
    k=category(r["name"],r["h"],r["b"])
    if k not in OSM or len(r["name"])>48: continue
    sub=(r["h"] or [""])[-1] or ""
    if k in("attraction","sports","government","worship","university","hospital","transit","park","beach","museum","stadium","airport") and re.search(r"\b(llc|inc|dept|department|office|md|dr|condo|apartments?|realty|parking|gift shop|lot)\b",norm(r["name"])): continue
    if k=="airport" and sub!="airport": continue
    a=(r["a"] or [{}])[0] or {}; s=BASE[k]+.3*(r["c"]-.8)+(.05 if r["w"] else 0)+(.02 if r["p"] else 0); stack[(round(r["x"],4),round(r["y"],4))]+=1
    P.append([s,re.sub(r"\s+"," ",r["name"]).strip(),k,a.get("freeform") or "",r["x"],r["y"],hid(r["id"]),r["p"]])
for n,c,g in named:      # mapped parks, campuses, beaches: size decides
    q=shapely.intersection(shapely.make_valid(g),AREA)
    if q.is_empty: continue
    a=q.area*KX*KY; p=shapely.point_on_surface(q)
    if a>1500: P.append([.45+.09*max(0,math.log10(a)-3.5),n,{"park":"park","nature_reserve":"park","garden":"park","golf_course":"sports","beach":"beach","cemetery":"attraction","zoo":"attraction","university":"university"}[c],"",p.x,p.y,hid(n+c+str(round(p.x,4))),False])
# presence on the OpenStreetMap side is the best open sign that people know a place; landmark kinds without it are mostly offices, suites and jokes
known=defaultdict(list)
for tb in("building","land_use","infrastructure"):
    for r in rows(f"select name,wkb from {{{tb}}} where name is not null and coalesce(class,'') not in('bus_stop','stop_position','parking','substation','bridge','fence','apartments','residential','dormitory')"):
        q=shapely.centroid(geo(r)); known[norm(r["name"])].append((q.x,q.y))
MUST={"government","stadium","hospital","airport","museum","attraction","university","theatre","mall","park","beach","sports","marina"}; Q=[]
for p in P:
    n=norm(p[1]); hit=any(math.hypot((x-p[4])*KX,(y-p[5])*KY)<400 for x,y in known.get(n,()))
    if hit: p[0]+=.16
    elif p[2] in MUST and p[7] is not False:
        if p[2]=="hospital" and not re.search(r"hospital|medical center",n) or p[2] in("stadium","airport","beach","park"): continue
        p[0]-=.3
    if p[2]=="transit" or re.search(r"private location|superbowl|test\b",n): continue
    Q.append(p)
P=Q; sts={}
for r in rows("select name,class,wkb from {infrastructure} where class in('railway_station','subway_station') and name is not null"):
    q=shapely.centroid(geo(r)); near=[k for k,v in sts.items() if k[0]==r["name"] and math.hypot((v[0]-q.x)*KX,(v[1]-q.y)*KY)<300]
    if not near and W<=q.x<EAST and S<=q.y<N: sts[(r["name"],q.x)]=(q.x,q.y); P.append([.8,r["name"]+("" if "station" in r["name"].lower() else " Station"),"transit","",q.x,q.y,hid("st"+r["name"]+str(round(q.x,3))),None])
for p in P: p[0]-=.03*math.log2(max(1,stack[(round(p[4],4),round(p[5],4))]))
P.sort(key=lambda p:-p[0]); grid=defaultdict(list); keep=[]
for p in P:
    n=norm(p[1]); gx,gy=int(p[4]*400),int(p[5]*400); dup=False
    for i in(-1,0,1):
        for j in(-1,0,1):
            for m,x,y in grid[(gx+i,gy+j)]:
                if (n==m or min(len(n),len(m))>6 and (n.startswith(m) or m.startswith(n))) and math.hypot((x-p[4])*KX,(y-p[5])*KY)<180: dup=True
    if not dup: keep.append(p); grid[(gx,gy)].append((n,p[4],p[5]))
P=keep; perz=defaultdict(Counter); CAP={14:170,13:40,12:14}
for z in(12,13,14):
    F=[]
    for p in P:
        if z<14 and p[2] not in("airport","stadium","hospital","university","museum","beach","park","mall","attraction","theatre","marina"): continue
        w=world(np.array([[p[4],p[5]]]))[0]*2**z; c=(int(w[0]),int(w[1])); cell=(c,int(w[0]*5),int(w[1]*5)); perz[z][c]+=1
        if perz[z][c]>CAP[z]: continue
        a,b=OSM[p[2]]; F.append(({"name":p[1],"class":a,"subclass":b,"rank":perz[z][c]},p[4],p[5],p[6]))
    t.points("poi",F,z); log("poi",z,len(F))
D=[r for r in rows("select name,class,subtype,population p,x,y from {division} where name is not null")]; pl=[]; hoods=[]
for r in D:
    if r["subtype"] in("county","microhood") or not(W<=r["x"]<EAST and S<=r["y"]<N): continue
    if r["subtype"]=="locality" and not r["class"] or r["name"]=="Loop": continue      # historic townships (Jefferson, North Chicago); "The Loop" is listed too
    if r["subtype"]=="locality": k,rk=("city",2) if r["name"]==REG["name"] else ("town",8) if r["class"] in("city","town") else ("village",10)
    else: k,rk=("suburb",8 if r["subtype"]=="macrohood" else 12) 
    pl.append((r["name"],k,rk,r["x"],r["y"]))
one={}; 
for q in sorted(pl,key=lambda q:q[2]): one.setdefault(q[0],q)
pl=list(one.values())
for z in Z: t.points("place",[({"name":n,"class":k,"rank":rk},x,y) for n,k,rk,x,y in pl if k!="suburb" or z>11 or rk==8 and z>9],z)
for z in Z:
    F=[]
    for n,p in lakes:
        if p.area*(2**z*512)**2<400: continue
        q=shapely.maximum_inscribed_circle(p,tolerance=math.sqrt(p.area)/50).coords[0]; F.append(({"name":n,"class":"lake"},q[0]*360-180,math.degrees(math.atan(math.sinh(math.pi*(1-2*q[1]))))))
    t.points("water_name",F,z)
hn=con.execute(f"select number,avg(x),avg(y) from '{RAW}/address.parquet' where number is not null and street is not null and x between {W} and {EAST} and y between {S} and {N} group by number,street,round(x,3),round(y,3)").fetchall()
if not os.environ.get("NO_NUMBERS"):
    H=defaultdict(list); n14=2**14     # one multi-point feature per number and tile; outside the core area numbers are left out
    for n,x,y in hn:
        if core is None or core[0]<=x<=core[2] and core[1]<=y<=core[3]: a=world(np.array([[x,y]]))[0]*n14; H[(int(a[0]),int(a[1]),n)]+=[int(a[0]%1*E),int(a[1]%1*E)]
    for (x,y,n),v in H.items(): t.emit(14,x,y,"housenumber",1,{"housenumber":n},[v])
t.out.close(); log("places",len(pl),"numbers",len(hn))

# ---------- search list
CITY=REG["name"]; L=[[n,"Neighborhood" if k=="suburb" else REG.get("region",""),round(x,5),round(y,5),1 if n==CITY else 3 if k in("city","town","village") else 4] for n,k,rk,x,y in pl]
for n,(tot,_,p) in sorted(street.items(),key=lambda q:-q[1][0]):
    if p and W<=p[0]<EAST and S<=p[1]<N: L.append([n,CITY,round(p[0],5),round(p[1],5),round(max(4.5,min(10,13-2*math.log10(tot+1))),1),"street"])
ns=len(L)
for p in P[:int(os.environ.get("PLACES",22000))]: L.append([p[1],p[3] or LABEL[p[2]],round(p[4],5),round(p[5],5),round(max(4,min(12,12-9*p[0])),1),OSM[p[2]][1]])
json.dump(L,open(OUT+"/places.json","w"),ensure_ascii=False,separators=(",",":")); log("places.json",len(L),"streets",ns-len(pl),os.path.getsize(OUT+"/places.json"))
subprocess.run(["node","--max-old-space-size=6000",ROOT+"/pipeline/05_encode.mjs",TMP,OUT,json.dumps(dict(pack=380000,minzoom=10,maxzoom=14,bbox=[W,S,EAST,N],bands=[[10,12],[13,13],[14,14]]))],check=True); os.remove(TMP); log("done")
