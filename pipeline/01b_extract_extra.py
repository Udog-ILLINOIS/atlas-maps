"""Extra raw inputs: building parts and segment->OSM way ids (Overture), OSM lanes/width tags (ODbL, public Overpass mirror).
Skips files that exist. The rest of the pipeline works without osm_lanes.csv (falls back to class defaults)."""
import duckdb, os, urllib.request, urllib.parse
REL=os.environ.get("OVERTURE_RELEASE","2026-12-16.0"); W,S,E,N=-80.290,25.700,-80.110,25.870
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","data","raw")
for k in ('AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY','AWS_SESSION_TOKEN'): os.environ.pop(k,None)
c=duckdb.connect(); c.execute("install httpfs;load httpfs;install spatial;load spatial;set s3_region='us-west-2'")
src=lambda th,ty:f"read_parquet('s3://overturemaps-us-west-2/release/{REL}/theme={th}/type={ty}/*',hive_partitioning=1) where bbox.xmin<{E} and bbox.xmax>{W} and bbox.ymin<{N} and bbox.ymax>{S}"
for f,sel in {"building_part":"select id,building_id,names.primary AS name,height,num_floors,min_height,min_floor,roof_shape,ST_AsWKB(geometry) AS wkb from "+src("buildings","building_part"),
              "segment_source":"select id,sources from "+src("transportation","segment")}.items():
    p=f"{OUT}/{f}.parquet"
    if os.path.exists(p): print("have",f); continue
    c.execute(f"copy ({sel}) to '{p}.tmp' (format parquet)"); os.rename(p+".tmp",p); print("got",f)
p=f"{OUT}/osm_lanes.csv"
if os.path.exists(p): print("have osm_lanes")
else:
    q=f'[out:csv(::id,highway,lanes,"lanes:forward","lanes:backward",width,"turn:lanes",oneway;true;"|")][timeout:150][bbox:{S},{W},{N},{E}];way[highway][lanes];out;'
    try:
        r=urllib.request.Request("https://overpass.kumi.systems/api/interpreter",urllib.parse.urlencode({"data":q}).encode(),{"User-Agent":"atlas-data-pipeline"})
        b=urllib.request.urlopen(r,timeout=200).read(); assert b.count(b"\n")>1000,b[:200]; open(p,"wb").write(b); print("got osm_lanes",b.count(b"\n"))
    except Exception as e: print("osm_lanes unavailable, class defaults will be used:",e)
