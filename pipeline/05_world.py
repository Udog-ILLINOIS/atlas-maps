"""Planet overview z0-7 in the OpenMapTiles layer schema, from Natural Earth (public domain) and Overture divisions (towns) -> data/world/tiles + places.json.
Needs data/raw/ne/ne_*.zip (https://naturalearth.s3.amazonaws.com/<scale>_<cultural|physical>/ne_<scale>_<name>.zip) and 05_world_places.py. Run: python3 pipeline/05_world.py"""
import duckdb, os, re, json, math, subprocess, time, unicodedata, urllib.request
from collections import defaultdict
import numpy as np, shapely
from omt_tiler import *
T0=time.time(); log=lambda *a:print(f"{time.time()-T0:6.1f}s",*a,flush=True)
ROOT=os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)),"..")); NE=ROOT+"/data/raw/ne"; RAW=ROOT+"/data/raw/world"; OUT=ROOT+"/data/world"; os.makedirs(OUT,exist_ok=True); os.makedirs(RAW,exist_ok=True)
con=duckdb.connect(); con.execute("load spatial;set enable_progress_bar=false")
def ne(n):
    f=f"{NE}/ne_{n}.zip"
    if not os.path.exists(f):
        k="cultural" if re.search("admin|places|roads|urban|airports|parks",n) else "physical"; urllib.request.urlretrieve(f"https://naturalearth.s3.amazonaws.com/{n.split('_')[0]}_{k}/ne_{n}.zip",f)
    r=con.execute(f"select * exclude(geom),ST_AsWKB(geom) AS wkb from ST_Read('/vsizip/{f}')"); k=[d[0].lower() for d in r.description]; o=[]
    for x in r.fetchall():
        d=dict(zip(k,x)); w=d.pop("wkb")
        if w is None: continue
        d["g"]=shapely.from_wkb(bytes(w)); o.append(d)
    return o
BOX=shapely.box(-180,-MAXLAT,180,MAXLAT)
def poly(g): return [proj(p) for p in parts(shapely.intersection(shapely.make_valid(g),BOX),"Polygon")]
def line(g): return [proj(p) for p in parts(shapely.intersection(g,BOX),"LineString")]
fold=lambda s:"".join(c for c in unicodedata.normalize("NFKD",s or "") if not unicodedata.combining(c)).lower()
scale=lambda z:"110m" if z<2 else "50m" if z<5 else "10m"
TMP=RAW+"/world.ndjson"; t=Tiler(TMP); Z=range(0,8); TOL=lambda z:3 if z<7 else 2

# ---------- water, ice
W={}; lakes10=[]; rivers={}
for s in("110m","50m","10m"):
    ice=ne(s+"_glaciated_areas"); shelf=[] if s=="110m" else ne(s+"_antarctic_ice_shelves_polys"); oc=[p for r in ne(s+"_ocean") for p in poly(r["g"])]
    sh=[p for r in shelf for p in poly(r["g"])]
    if sh: u=shapely.union_all(sh); oc=[q for p in oc for q in parts(shapely.difference(p,u),"Polygon")]
    lk=ne(s+"_lakes")
    if s=="10m":
        have=shapely.STRtree([r["g"] for r in lk])
        for x in("10m_lakes_north_america","10m_lakes_europe"): lk+=[r for r in ne(x) if not len(have.query(shapely.point_on_surface(r["g"]),predicate="intersects"))]
        lakes10=lk
    W[s]=(oc,[({"class":"lake"},p,r.get("min_zoom") or 0) for r in lk for p in poly(r["g"])],[({"class":"ice"},p) for r in ice for p in poly(r["g"])]+[({"class":"ice"},p) for p in sh])
    rv=ne(s+"_rivers_lake_centerlines"); 
    if s=="10m": rv+=ne("10m_rivers_north_america")+ne("10m_rivers_europe")
    rivers[s]=[({"class":"river","name":r.get("name_en") or r.get("name")},l,r.get("min_zoom") if r.get("min_zoom") is not None else r.get("scalerank") or 0) for r in rv if "Lake" not in (r.get("featurecla") or "") for l in line(r["g"])]
log("water read",{s:(len(a),len(b)) for s,(a,b,c) in W.items()})
for z in Z:
    oc,lk,ice=W[scale(z)]
    t.polys("water",[({"class":"ocean"},p) for p in oc],z,TOL(z),1); t.polys("water",[(a,b) for a,b,m in lk],z,TOL(z),3); t.polys("landcover",ice,z,TOL(z),6)
    if z>=3: t.lines("waterway",[(({k:v for k,v in p.items() if z>6 or k!="name"}),g) for p,g,m in rivers[scale(z)] if m<=z+(.6 if z<7 else 1.3)],z,TOL(z)+1,minlen=24)
log("water done")
urb={s:[({"class":"residential"},p) for r in ne(s+"_urban_areas") for p in poly(r["g"])] for s in("50m","10m")}
for z in range(4,8): t.polys("landuse",urb[scale(z)],z,4,4)
parks=[({"class":"national_park","name":r["unit_name"]},p) for r in ne("10m_parks_and_protected_lands") if r["g"].geom_type.endswith("Polygon") for p in poly(r["g"])]
for z in range(5,8): t.polys("park",[({"class":"national_park"},p) for _,p in parks],z,4,12)
if os.path.exists(RAW+"/cover.parquet"):     # soft background: forest and bare desert, very generalised
    K={"forest":{"class":"wood"},"barren":{"class":"sand"}}; cv=[(K[k],p) for k,w in con.execute(f"select subtype,wkb from '{RAW}/cover.parquet'").fetchall() for p in poly(shapely.from_wkb(bytes(w)))]
    log("cover shapes",len(cv))
    for z in range(1,8): t.polys("landcover",cv,z,10 if z<7 else 14,60 if z<7 else 120)
log("land done")

# ---------- borders
dis=re.compile("Disputed|control|Indefinite|Indeterminant|Unrecog|Breakaway|Claim",re.I)
bl={s:[({"admin_level":2,"disputed":1 if dis.search(r["featurecla"]) else 0,"maritime":0},l) for r in ne(s+"_admin_0_boundary_lines_land") for l in line(r["g"])] for s in("110m","50m","10m")}
for s in("50m","10m"): bl[s]+=[({"admin_level":2,"disputed":1,"maritime":0},l) for r in ne(s+"_admin_0_boundary_lines_disputed_areas") if re.search("Breakaway|Claim|Disputed|Reference",r["featurecla"]) and "Admin-1" not in r["featurecla"] for l in line(r["g"])]
st={s:[(r,l) for r in ne(s+"_admin_1_states_provinces_lines") if "region" not in r["featurecla"] and "meta" not in r["featurecla"] for l in line(r["g"])] for s in("50m","10m")}
for z in Z:
    t.lines("boundary",bl[scale(z)],z,TOL(z))
    if z>=3: t.lines("boundary",[({"admin_level":4,"disputed":0,"maritime":0},l) for r,l in st[scale(z)] if scale(z)=="50m" or (r["min_zoom"] or 0)<=(z+.7 if z<7 else 9)],z,TOL(z),minlen=20)
log("borders done")

# ---------- roads
roads=[]
for r in ne("10m_roads"):
    ty=r["type"] or ""; 
    if "Ferry" in ty: 
        for l in line(r["g"]): roads.append(("ferry",r["min_zoom"],l,None,None))
        continue
    k="motorway" if r["expressway"] and ty in("Major Highway","Beltway","Bypass") else "trunk" if ty in("Major Highway","Beltway","Bypass") or r["expressway"] or ty=="Unknown" and r["scalerank"]<=6 else "primary" if ty=="Secondary Highway" or r["scalerank"]<=7 else "secondary"
    n=str(r["name"] or "").strip(); lv=r["level"]; ref=net=None
    if lv=="Interstate" and re.fullmatch(r"\d+[A-Z]?",n): ref,net=n,"us-interstate"
    elif lv in("U.S.","Federal") and r["sov_a3"]=="USA" and re.fullmatch(r"\d+[A-Z]?",n): ref,net=n,"us-highway"
    elif r["label"] and len(str(r["label"]))<=5: ref=str(r["label"])
    for l in line(r["g"]): roads.append((k,r["min_zoom"],l,ref,net))
for z in range(4,8):
    ok={4:{"motorway"},5:{"motorway","trunk"},6:{"motorway","trunk","primary","ferry"},7:{"motorway","trunk","primary","secondary","ferry"}}[z]
    t.lines("transportation",[({"class":k},l) for k,m,l,_,_ in roads if k in ok and m<=(z+.7 if z<7 else 99)],z,TOL(z)+1,minlen=16)
    if z>=6: t.lines("transportation_name",[({"class":k,"ref":a,"network":b},l) for k,m,l,a,b in roads if a and (z>6 or k=="motorway")],z,8,minlen=300)
log("roads done",len(roads))
AIR=[({"name":r["name"],"name_en":r["name_en"],"iata":r["iata_code"] or None,"class":"international" if r["scalerank"]<=5 or "major" in (r["type"] or "") else "regional"},r["g"].x,r["g"].y,i+1) for i,r in enumerate(ne("10m_airports"))]
t.points("aerodrome_label",AIR,7)

# ---------- names of land and water
CT=[("Africa",20,3),("Asia",92,46),("Europe",15,52),("North America",-102,46),("South America",-60,-15),("Oceania",134,-25),("Antarctica",20,-79)]
for z in(0,1): t.points("place",[({"name":n,"name_en":n,"class":"continent","rank":i+1},x,y) for i,(n,x,y) in enumerate(CT)],z)
C=ne("10m_admin_0_countries"); names=[]; cname={}
for r in C:
    n=r["name_en"] or r["name"]; n={"People's Republic of China":"China","United States of America":"United States"}.get(n,n); a=max(1,min(6,r["labelrank"]-1)); cname[r["iso_a2_eh"]]=n
    if r["labelrank"]<=6 and "Indeterminate" not in r["type"]:
        names.append(({"name":n,"name_en":n,"class":"country","rank":a},r["label_x"],r["label_y"],r["min_label"]))
for z in Z: t.points("place",[f[:3] for f in names if f[3]<=z+(1.2 if z<7 else 9)],z)
S1=ne("10m_admin_1_states_provinces"); sname=defaultdict(str); states=[]
for r in S1:
    n=r["name_en"] or r["name"]
    if not n: continue
    if r["iso_3166_2"]: sname[r["iso_3166_2"]]=n
    states.append(({"name":r["name"] if fold(r["name"])==fold(n) else n,"name_en":n,"class":"state","rank":max(1,min(6,round((r["min_label"]-3)*1.3)))},r["longitude"],r["latitude"],r["min_label"],r["admin"]))
for z in range(3,8): t.points("place",[f[:3] for f in states if f[3]<=z+.7],z)
def center(g):
    ps=parts(proj(shapely.make_valid(g)),"Polygon"); p=max(ps,key=lambda q:q.area); q=shapely.maximum_inscribed_circle(p.simplify(1e-5),tolerance=max(1e-6,math.sqrt(p.area)/60)).coords[0]
    return q[0]*360-180,math.degrees(math.atan(math.sinh(math.pi*(1-2*q[1]))))
sea=[]
for r in ne("10m_geography_marine_polys"):
    if r["featurecla"] in("river","reef","generic") or not (r["name_en"] or r["name"]): continue
    n=(r["name_en"] or r["name"]); n=n.title() if n.isupper() else n; n=n.replace("South Atlantic Ocean","South Atlantic").replace("North Atlantic Ocean","North Atlantic").replace("North Pacific Ocean","North Pacific").replace("South Pacific Ocean","South Pacific") 
    x,y={"North Pacific":(-155,28),"South Pacific":(-125,-28),"North Atlantic":(-42,32),"South Atlantic":(-15,-28),"Indian Ocean":(78,-22),"Southern Ocean":(-60,-62),"Arctic Ocean":(-165,77)}.get(n) or center(r["g"])
    sea.append(({"name":n,"name_en":n,"class":"ocean" if r["featurecla"]=="ocean" else "sea" if r["scalerank"]<3 else "bay"},x,y,r["scalerank"]))
lk=[]
for r in lakes10:
    n=r.get("name_en") or r.get("name"); a=parts(proj(r["g"]),"Polygon")
    if not n or not a or "Reservoir" in (r["featurecla"] or "") and (r["scalerank"] or 9)>6: continue
    lk.append(({"name":r.get("name") or n,"name_en":n,"class":"lake"},*center(r["g"]),sum(p.area for p in a)))
for z in Z:
    t.points("water_name",[f[:3] for f in sea if f[3]<=[0,0,1,2,4,6,8,9][z]],z)
    if z>=3: t.points("water_name",[f[:3] for f in lk if f[3]*(2**z*512)**2>(900 if z<7 else 160)],z)
log("labels done",len(names),len(states),len(sea),len(lk))

# ---------- cities: Natural Earth ranks the 7000 best known, Overture fills in every inhabited cell
P=[]; near=defaultdict(list)
def cell(x,y): return int(math.floor(x)),int(math.floor(y))
for r in ne("10m_populated_places"):
    if r["featurecla"].startswith(("Historic","Scien","Meteo")): continue
    sr=r["scalerank"]; pop=max(r["pop_max"] or 0,1); x,y=r["g"].x,r["g"].y; cap=2 if r["featurecla"]=="Admin-0 capital" else 4 if "Admin-1 capital" in r["featurecla"] else None; n=r["name"]; en=r["name_en"] or n
    P.append(dict(p={"name":n,"name_en":en if len(en)<len(n)+9 else n,"class":"city" if sr<=6 or pop>5e4 else "town","rank":min(10,sr+1) if sr<=6 or pop>5e4 else max(6,min(13,round(17-2*math.log10(pop+10)))),"capital":cap},x=x,y=y,sr=sr,pop=pop,cc=r["iso_a2"],rg=r["adm1name"],country=r["adm0name"]))
    near[cell(x,y)].append((x,y,{fold(n),fold(en),fold(r["nameascii"]),fold(r["namealt"])}))
def known(x,y,ns):
    a,b=cell(x,y); return any(abs(x-q)<.7 and abs(y-w)<.5 and (s&ns) for i in(-1,0,1) for j in(-1,0,1) for q,w,s in near.get((a+i,b+j),()))
o=con.execute(f"select name,name_en,class,population,country,region,x,y,prom from '{RAW}/places.parquet' where subtype='locality' and (class in('city','town','village') or population>400 or class is null and population>0 or class='hamlet' and prom>=9)").fetchall()
DEF={"city":60000,"town":9000,"village":700,"hamlet":60}; N=0; cand=[]
for n,en,c,pop,cc,rg,x,y,pr in o:
    s=pop if pop and pop>0 else DEF.get(c,60)*(1.08**((pr or 10)-25))
    if s>3e6 and c!="city" or abs(y)>84: s=5e3
    cand.append((s,n,en,c,cc,rg,x,y,pop))
del o; cand.sort(key=lambda r:-r[0]); log("candidates",len(cand)); seen=set(); Q=[]
for s,n,en,c,cc,rg,x,y,pop in cand:
    a=world(np.array([[x,y]]))[0] if s>=15000 else None
    if a is None:      # one place per z10.. cell; cheap arithmetic instead of numpy for two million rows
        q=math.sin(math.radians(y)); a=(x/360+.5,.5-math.log((1+q)/(1-q))/(4*math.pi))
    k=(int(a[0]*1024),int(a[1]*1024))
    if s<15000 and k in seen: continue
    if known(x,y,{fold(n),fold(en)}-{""}): seen.add(k); continue
    seen.add(k); cl="city" if s>=1e5 else "town" if s>=6000 or c=="town" else "village"
    Q.append(dict(p={"name":n,"name_en":en,"class":cl,"rank":10 if cl=="city" else max(6,min(14,round(17-2*math.log10(s+10))))},x=x,y=y,sr=99,pop=s,cc=cc,rg=sname.get(rg or "",""),country=cname.get(cc,cc)))
del cand,seen; log("places kept",len(P),len(Q),{c:sum(q["p"]["class"]==c for q in Q) for c in("city","town","village")})
f=lambda q:({k:v for k,v in q["p"].items() if k!="name_en" or v!=q["p"]["name"]},q["x"],q["y"])
for z in range(2,8):
    m={2:1,3:2,4:4,5:6,6:8,7:99}[z]; t.points("place",[f(q) for q in P if q["sr"]<=m or z>=3 and q["p"]["capital"]==2 and q["sr"]<=m+2],z)
t.points("place",[f(q) for q in Q if q["pop"]>=60000],6); t.points("place",[f(q) for q in Q],7)
t.out.close(); log("features",sum(t.n.values()))

# ---------- search list: [name, more, lon, lat, weight 0 biggest .. 12]
L=[[p["name"],"Country",round(x,2),round(y,2),round((p["rank"]-1)*.4,1)] for p,x,y,_ in names]+[[p["name"],a,round(x,2),round(y,2),3+p["rank"]*.4] for p,x,y,m,a in states if m<=9]
for q in sorted(P+[q for q in Q if q["pop"]>=2500],key=lambda q:-q["pop"])[:36000]:
    n,en=q["p"]["name"],q["p"]["name_en"]; nm=en if en and not re.match(r"^[\u0000-\u024f\u1e00-\u1eff\u2000-\u206f]*$",n) else n
    L.append([nm,", ".join(v for v in(q["rg"],q["country"]) if v and v!=nm),round(q["x"],3),round(q["y"],3),round(max(.5,min(12,12-2*(math.log10(q["pop"]+1)-2)-(1 if q["p"].get("capital")==2 else 0))),1)])
json.dump(L,open(OUT+"/places.json","w"),ensure_ascii=False,separators=(",",":")); log("places.json",len(L),os.path.getsize(OUT+"/places.json"))
subprocess.run(["node","--max-old-space-size=5000",ROOT+"/pipeline/05_encode.mjs",TMP,OUT,json.dumps(dict(minzoom=0,maxzoom=7,bbox=[-180,-MAXLAT,180,MAXLAT],sea=1))],check=True); os.remove(TMP); log("done")
