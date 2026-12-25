"""Overture parquet -> JSON intermediates -> pipeline/03_encode.mjs -> data/out/search.json + search.bin"""
import json, os, subprocess, math
from collections import defaultdict, Counter
import shapely
from common import *
P=load_pois()
inb=lambda x,y:W<=x<=E and S<=y<=N
addr=[[int(r["n"]),r["s"],r["z"] or "",r["x"],r["y"]] for r in rows("select number n,upper(trim(street)) s,postcode z,round(avg(x),6) x,round(avg(y),6) y from {address} where number is not null and street is not null and regexp_full_match(number,'[0-9]+') group by 1,2,3,round(x,4),round(y,4)") if inb(r["x"],r["y"])]
NET={"US:I":"I-","US:US":"US-","US:FL":"","US:FL:Toll":""}
def refs(r):
    out=[]
    for x in r["routes"] or []:
        if x["network"] in NET and x["ref"]: out.append(NET[x["network"]]+x["ref"] if NET[x["network"]] or not x["ref"].isdigit() else "FL-"+x["ref"])
    return out
seg=[]; at=defaultdict(list); fast=[]; named=[]
CL={"motorway":0,"trunk":1,"primary":2,"secondary":3,"tertiary":4,"residential":5,"unclassified":5,"living_street":5,"pedestrian":6,"service":7}
for r in rows("select id,name,class,routes,road_flags,connectors,wkb from {segment} where subtype='road'"):
    if r["class"] not in CL: continue
    link=any("is_link" in (f["values"] or []) for f in r["road_flags"] or [])
    n=([x.strip() for x in r["name"].split("/") if x.strip()] if r["name"] and not re.search(r"\b(Exit|Entrance|Block|Access)$|^(Arrivals|Departures)$",r["name"]) else [])+refs(r)
    if not n or link: continue
    g=shapely.from_wkb(bytes(r["wkb"])); g=shapely.clip_by_rect(g,W,S,E,N)
    if g.is_empty: continue
    m=shapely.line_interpolate_point(g if g.geom_type=="LineString" else shapely.get_geometry(g,0),.5,normalized=True); b=g.bounds
    L=shapely.length(shapely.transform(g,lambda a:a*[100130,111195]))
    seg.append([n,CL[r["class"]],round(L),round(m.x,6),round(m.y,6),*[round(v,5) for v in b]])
    (fast if CL[r["class"]]==0 else named if CL[r["class"]]<6 else []).append((g,n))
    for c in r["connectors"] or []: at[c["connector_id"]].append(n)
need=[k for k,v in at.items() if len({tuple(n) for n in v})>1]; ns=set(need)
con=[[round(r["x"],6),round(r["y"],6),[list(t) for t in {tuple(n) for n in at[r["id"]]}]] for r in rows("select id,x,y from {connector}") if r["id"] in ns and inb(r["x"],r["y"])]
# Motorways never share a connector with the street below, yet people type "I-95 & NW 79th St": add the places where they cross on the map.
tr=shapely.STRtree([g for g,_ in named]); nx=0
for g,n in fast:
    for j in tr.query(g,predicate="intersects"):
        for q in shapely.get_parts(shapely.intersection(g,named[j][0])):
            q=shapely.centroid(q)
            if not set(n)&set(named[j][1]) and inb(q.x,q.y): con.append([round(q.x,6),round(q.y,6),[list(n),list(named[j][1])]]); nx+=1
print("grade-separated crossings",nx)
FIXPT=place_points()
places=[]; AREA=shapely.box(W,S,E,N)
for r in rows("select name,class,subtype,population p,x,y from {division}"):
    if NOTPLACE.search(r["name"]) or r["subtype"]=="microhood" or not inb(r["x"],r["y"]): continue
    r["x"],r["y"]=FIXPT.get(r["name"],(r["x"],r["y"])); city=r["class"] in("city","town","village")
    places.append([r["name"],"city" if city else "neighborhood",r["x"],r["y"],.95 if r["name"]=="Miami" else .85 if city else .7])
seen={p[0] for p in places}
for r in rows("select name,class,wkb from {land} where class in('island','islet') and name is not null"):
    g=shapely.intersection(shapely.make_valid(shapely.from_wkb(bytes(r["wkb"]))),AREA)
    if g.is_empty or r["name"] in seen: continue
    seen.add(r["name"]); q=shapely.point_on_surface(g); places.append([r["name"],"island",q.x,q.y,.6])
places+=[["Biscayne Bay","water",-80.168,25.800,.6],["Atlantic Ocean","water",-80.116,25.785,.5]]
city=defaultdict(Counter)
for r in rows("select a.locality l,left(a.postcode,5) z,count(*) n from (select unnest(addresses) a from {place}) where a.locality is not null and a.postcode is not null group by all"): city[r["z"]][r["l"].strip().title()]+=r["n"]
zc={z:c.most_common(1)[0][0] for z,c in city.items() if z.startswith("33")}
tmp=os.path.join(RAW,"search.tmp.json"); json.dump(dict(addr=addr,seg=seg,con=con,places=places,zipcity=zc,cats=[[k,l] for k,l,_,_ in CATS],pois=P),open(tmp,"w"))
print("addresses",len(addr),"segments",len(seg),"connectors",len(con),"pois",len(P),"places",len(places))
subprocess.run(["node","--max-old-space-size=6000",os.path.join(ROOT,"pipeline","03_encode.mjs"),tmp],check=True); os.remove(tmp)
