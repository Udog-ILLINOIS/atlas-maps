"""Which region the pipeline works on: ATLAS_REGION=miami (default) | newyork | london | tokyo, defined in regions.json.
Miami keeps its original folders (data/raw, data/out); every other region gets data/raw/<id> and data/regions/<id>."""
import json, os
ROOT=os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)),"..")); RID=os.environ.get("ATLAS_REGION","miami")
REG=json.load(open(os.path.join(ROOT,"pipeline","regions.json")))[RID]; W,S,E,N=REG["bbox"]; LON0,LAT0=REG["lon0"],REG["lat0"]; MIAMI=RID=="miami"
RAW=os.path.join(ROOT,"data","raw") if MIAMI else os.path.join(ROOT,"data","raw",RID)
OUT=os.environ.get("ATLAS_OUT") or (os.path.join(ROOT,"data","out") if MIAMI else os.path.join(ROOT,"data","regions",RID))
os.makedirs(RAW,exist_ok=True); os.makedirs(OUT,exist_ok=True)
