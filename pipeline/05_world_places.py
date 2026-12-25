"""Cities, towns and villages of the whole world from Overture divisions (ODbL / CC-BY sources) -> data/raw/world/places.parquet. Skips if present."""
import duckdb, os
REL=os.environ.get("OVERTURE_RELEASE","2026-12-16.0"); ROOT=os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)),"..")); D=ROOT+"/data/raw/world"; os.makedirs(D,exist_ok=True)
for k in ('AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY','AWS_SESSION_TOKEN'): os.environ.pop(k,None)
c=duckdb.connect(); c.execute("install httpfs;load httpfs;install spatial;load spatial;set s3_region='us-west-2';set threads=2")
f=D+"/places.parquet"
if not os.path.exists(f):
    c.execute(f"""copy (select id,names.primary AS name,names.common['en'] AS name_en,subtype,class,population,country,region,cartography.prominence AS prom,ST_X(geometry) AS x,ST_Y(geometry) AS y
      from read_parquet('s3://overturemaps-us-west-2/release/{REL}/theme=divisions/type=division/*') where subtype in('locality','region','country','dependency') and names.primary is not null) to '{f}.tmp' (format parquet)"""); os.rename(f+".tmp",f)
print(c.execute(f"select subtype,class,count(*),count(population),count(name_en),count(prom),min(prom),max(prom) from '{f}' group by all order by 3 desc").fetchall())
