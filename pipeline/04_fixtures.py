"""Ground truth for the tests, sampled straight from the raw parquet with plain SQL (shares no code with 02/03)."""
import duckdb, json, os, random
R=os.path.join(os.path.dirname(os.path.abspath(__file__)),".."); random.seed(20261225)
c=duckdb.connect(); c.execute("load spatial"); c.execute("set threads=1")
q=lambda s:c.execute(s.replace("{",f"'{R}/data/raw/").replace("}",".parquet'")).fetchall()
IN="x between -80.29 and -80.11 and y between 25.70 and 25.87"
F={}
F["addresses"]=q(f"select number,street,unit,postcode,x,y from {{address}} where number is not null and street is not null and {IN} order by md5(id||'s1') limit 600")
F["pois"]=q(f"select name,x,y from (select *,count(*) over(partition by lower(name)) k from {{place}}) where confidence>=.93 and k=1 and {IN} and length(name) between 5 and 40 and regexp_full_match(name,'[A-Za-z0-9 &''.,-]+') order by md5(id||'s2') limit 400")
F["roads"]=q("""with s as (select id,class,name,st_geomfromwkb(wkb) g,row_number() over(partition by class order by md5(id||'s3')) k from {segment} where subtype='road' and class in('motorway','trunk','primary','secondary','tertiary','residential') and road_flags is null)
 select class,name,round(st_x(p),7),round(st_y(p),7) from (select *,st_lineinterpolatepoint(g,.4) p from s where k<=120) where st_x(p) between -80.29 and -80.11 and st_y(p) between 25.70 and 25.87""")
F["buildings"]=q("select id,round(st_x(p),7),round(st_y(p),7),height,round(a) from (select id,height,has_parts,st_centroid(st_geomfromwkb(wkb)) p,st_area(st_geomfromwkb(wkb))*100130*111195 a from {building}) where not has_parts and a>30 and height>2.5 and height<18 and st_x(p) between -80.29 and -80.11 and st_y(p) between 25.70 and 25.87 order by md5(id||'s4') limit 500")
pts=[(round(random.uniform(-80.289,-80.111),6),round(random.uniform(25.701,25.869),6)) for _ in range(4000)]
c.execute("create table pt(i int,x double,y double)"); c.executemany("insert into pt values(?,?,?)",[(i,*p) for i,p in enumerate(pts)])
wet={r[0] for r in q("select distinct i from pt,(select st_makevalid(st_geomfromwkb(wkb)) g from {water} where class<>'swimming_pool' and st_dimension(st_geomfromwkb(wkb))=2) w where st_contains(w.g,st_point(pt.x,pt.y))")}
F["water"]=[[x,y,int(i in wet)] for i,(x,y) in enumerate(pts)]
F["crossings"]=q(f"""with s as (select id,name,class,unnest(connectors).connector_id k from {{segment}} where subtype='road' and class in('primary','secondary','tertiary','residential','trunk') and name is not null and not coalesce(list_contains(flatten([f."values" for f in road_flags]),'is_link'),false))
 select a.name,b.name,c.x,c.y from s a join s b on a.k=b.k and a.name<b.name join {{connector}} c on c.id=a.k where {IN} order by md5(a.k||a.name||b.name) limit 200""")
os.makedirs(f"{R}/tests/fixtures",exist_ok=True); json.dump(F,open(f"{R}/tests/fixtures/tiles-search.json","w"),separators=(",",":")); print({k:len(v) for k,v in F.items()},sum(w[2] for w in F["water"]))
# Second, independent source for the geocoder: the address a business states about itself, against where the business is pinned (never read by the address index).
A=q(f"select a[1].freeform,left(a[1].postcode,5),x,y from (select addresses a,x,y,confidence c,id from {{place}}) where c>=.9 and {IN} and regexp_full_match(a[1].freeform,'[0-9][0-9]+ [A-Za-z0-9 ]+') and a[1].region='FL' and a[1].postcode like '331%' order by md5(id||'s9') limit 500")
json.dump(A,open(f"{R}/tests/fixtures/place-addresses.json","w"),separators=(",",":")); print("place addresses",len(A))
