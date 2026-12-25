"""Generalised land cover for the overview zooms (forest, bare ground) from Overture base/land_cover (ESA WorldCover, CC-BY 4.0) -> data/raw/world/cover.parquet. Skips if present."""
import duckdb, os
REL=os.environ.get("OVERTURE_RELEASE","2026-12-16.0"); f=os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","data","raw","world","cover.parquet"))
for k in ('AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY','AWS_SESSION_TOKEN'): os.environ.pop(k,None)
c=duckdb.connect(); c.execute("install httpfs;load httpfs;install spatial;load spatial;set s3_region='us-west-2';set threads=1;set memory_limit='1500MB';set preserve_insertion_order=false;set enable_progress_bar=false")
if not os.path.exists(f):
    c.execute(f"""copy (select subtype,ST_AsWKB(geometry) AS wkb from read_parquet('s3://overturemaps-us-west-2/release/{REL}/theme=base/type=land_cover/*') where cartography.min_zoom=0 and subtype in('forest','barren')) to '{f}.tmp' (format parquet)"""); os.rename(f+".tmp",f)
print(c.execute(f"select subtype,count(*),sum(octet_length(wkb)) from '{f}' group by all").fetchall())
