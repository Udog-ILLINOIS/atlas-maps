"""Overture sets is_under_construction for two different OSM facts: highway=construction (closed, not built yet) and an OPEN road that
merely carries a construction=* tag (e.g. westbound I-395: highway=motorway + construction=widening). Ask OSM which is which.
Writes pipeline/construction_open.json (committed): OSM ways that are flagged by Overture but open to traffic, with the tags as evidence."""
import duckdb, json, re, os, sys, urllib.request
D=os.path.dirname(os.path.abspath(__file__)); R=os.path.join(D,"..","data","raw"); OUT=os.path.join(D,"construction_open.json")
c=duckdb.connect(); ways={}
for i,flags,src in c.execute(f"""select s.id,cast(to_json(s.road_flags) as varchar),cast(to_json(x.sources) as varchar) from read_parquet('{R}/segment.parquet') s join read_parquet('{R}/segment_source.parquet') x on x.id=s.id
 where s.subtype='road' and cast(to_json(s.road_flags) as varchar) like '%is_under_construction%' order by 1""").fetchall():
    F=[f.get("between") or [0,1] for f in json.loads(flags) if "is_under_construction" in (f["values"] or [])]
    for s in json.loads(src):
        m=re.match(r"w(\d+)@",s["record_id"] or "")
        if not m: continue
        a,b=s.get("between") or [0,1]; mid=(a+b)/2
        if any(p<=mid<=q for p,q in F): ways.setdefault(m[1],[]).append([i,a,b])
print(len(ways),"flagged ways"); open_={}; closed=0; fail=[]
for w,where in sorted(ways.items()):
    try: e=json.load(urllib.request.urlopen(urllib.request.Request(f"https://api.openstreetmap.org/api/0.6/way/{w}.json",headers={"User-Agent":"atlas-data-pipeline"}),timeout=40))["elements"][0]
    except Exception as x: fail.append([w,str(x)]); continue
    t=e.get("tags",{})
    if t.get("highway") in(None,"construction","proposed"): closed+=1
    else: open_[w]=dict(highway=t["highway"],construction=t.get("construction"),ref=t.get("ref"),name=t.get("name"),edited=e["timestamp"][:10],where=where)
if fail and "--partial" not in sys.argv: sys.exit(f"OSM lookups failed, keeping the old file: {fail}")
json.dump(dict(source="OpenStreetMap contributors, ODbL",ways=open_),open(OUT+".tmp","w"),indent=0); os.replace(OUT+".tmp",OUT)
print(len(open_),"open,",closed,"closed,",len(fail),"unknown (stay closed)"); [print(k,v["highway"],v["construction"],v["ref"],v["name"],v["edited"]) for k,v in open_.items()]; print(fail)
