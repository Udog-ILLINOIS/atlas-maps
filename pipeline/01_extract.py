"""Pull the study area out of Overture Maps (open data) into local parquet. Re-run safe: skips files that exist."""
import duckdb, os, time, sys
REL=os.environ.get("OVERTURE_RELEASE","2026-12-16.0")
from region import W,S,E,N,RAW as OUT,MIAMI   # ATLAS_REGION picks the area; Miami: airport east edge -> ocean, Coral Gables -> North Beach
for k in ('AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY','AWS_SESSION_TOKEN'): os.environ.pop(k,None)  # public bucket: read anonymously
c=duckdb.connect(); c.execute("install httpfs;load httpfs;install spatial;load spatial;set s3_region='us-west-2'")
T={ "segment":("transportation","segment","id,subtype,class,subclass,names.primary AS name,routes,connectors,speed_limits,access_restrictions,prohibited_transitions,road_flags,level_rules,road_surface,ST_AsWKB(geometry) AS wkb"),
 "connector":("transportation","connector","id,ST_X(geometry) AS x,ST_Y(geometry) AS y"),
 "building":("buildings","building","id,names.primary AS name,class,subtype,height,num_floors,min_height,roof_shape,facade_color,has_parts,ST_AsWKB(geometry) AS wkb"),
 "water":("base","water","id,names.primary AS name,class,subtype,ST_AsWKB(geometry) AS wkb"),
 "land_use":("base","land_use","id,names.primary AS name,class,subtype,ST_AsWKB(geometry) AS wkb"),
 "land":("base","land","id,names.primary AS name,class,subtype,ST_AsWKB(geometry) AS wkb"),
 "infrastructure":("base","infrastructure","id,names.primary AS name,class,subtype,ST_AsWKB(geometry) AS wkb"),
 "place":("places","place","id,names.primary AS name,categories,taxonomy,basic_category,confidence,websites,phones,addresses,ST_X(geometry) AS x,ST_Y(geometry) AS y"),
 "address":("addresses","address","id,number,street,unit,postcode,postal_city,ST_X(geometry) AS x,ST_Y(geometry) AS y"),
 "division":("divisions","division","id,names.primary AS name,class,subtype,population,ST_X(geometry) AS x,ST_Y(geometry) AS y")}
if not MIAMI:   # other regions also keep local + English names (Tokyo)
    for k,(a,b,q) in list(T.items()): T[k]=(a,b,q.replace("names.primary AS name","names.primary AS name,names.common['en'] AS name_en"))
only=sys.argv[1:] or T
for k in only:
    th,ty,cols=T[k]; f=f"{OUT}/{k}.parquet"
    if os.path.exists(f): print("have",k); continue
    t=time.time(); src=f"read_parquet('s3://overturemaps-us-west-2/release/{REL}/theme={th}/type={ty}/*',hive_partitioning=1)"
    have=[r[0] for r in c.execute(f"describe select * from {src}").fetchall()]
    keep=[]; 
    depth=0; cur=""
    for ch in cols+",":
        if ch=="(":depth+=1
        if ch==")":depth-=1
        if ch=="," and depth==0: keep.append(cur.strip()); cur=""
        else: cur+=ch
    q=[x for x in keep if " AS " in x or x in have]; miss=[x for x in keep if x not in q]
    c.execute(f"copy (select {','.join(q)} from {src} where bbox.xmin<{E} and bbox.xmax>{W} and bbox.ymin<{N} and bbox.ymax>{S}) to '{f}.tmp' (format parquet)")
    os.rename(f+".tmp",f); print(k,c.execute(f"select count(*) from '{f}'").fetchone()[0],f"{time.time()-t:.0f}s","missing",miss,flush=True)
