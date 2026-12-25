"""Step 1 of the routing graph: dump the road segments and road-side controls we need to JSON for 04_graph.mjs."""
import duckdb, json, os, sys
R=os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","data","raw"); OUT=sys.argv[1]
c=duckdb.connect(); c.execute("load spatial")
def coords(w): return w
rows=c.execute(f"""select id,class,subclass,name,to_json(routes),to_json(connectors),to_json(speed_limits),to_json(access_restrictions),
 to_json(prohibited_transitions),to_json(road_flags),to_json(level_rules),ST_AsGeoJSON(ST_GeomFromWKB(wkb)) from read_parquet('{R}/segment.parquet')
 where subtype='road' and class<>'unknown' order by id""").fetchall()
J=lambda s: json.loads(s) if s else None
def strip(o):
    if isinstance(o,dict): return {k:strip(v) for k,v in o.items() if v is not None and k not in('symbol','wikidata')}
    if isinstance(o,list): return [strip(x) for x in o]
    return o
from common import reopen
segs=[]
for r in rows:
    g=J(r[11]); assert g['type']=='LineString',g['type']
    segs.append(strip(dict(id=r[0],cls=r[1],sub=r[2],name=r[3],routes=J(r[4]),con=J(r[5]),speed=J(r[6]),access=J(r[7]),ban=J(r[8]),flags=reopen(r[0],J(r[9])),level=J(r[10]),xy=[[round(p[0],7),round(p[1],7)] for p in g['coordinates']])))
con={r[0]:[round(r[1],7),round(r[2],7)] for r in c.execute(f"select id,x,y from read_parquet('{R}/connector.parquet')").fetchall()}
pts={}
for k in ('traffic_signals','stop','give_way','gate','lift_gate','bollard','block','barrier','crossing'):
    pts[k]=[[round(a,7),round(b,7)] for a,b in c.execute(f"select ST_X(g),ST_Y(g) from (select ST_GeomFromWKB(wkb) g from read_parquet('{R}/infrastructure.parquet') where class='{k}') where ST_GeometryType(g)='POINT' order by 1,2").fetchall()]
with open(OUT+".tmp","w") as f: json.dump(dict(segs=segs,con=con,pts=pts),f,separators=(',',':'))
os.replace(OUT+".tmp",OUT)
print(len(segs),"segments",{k:len(v) for k,v in pts.items()})
