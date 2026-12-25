---
name: atlas-data
description: Rebuild or move the Atlas world data (tiles, road graph, search index) from Overture Maps. Use to change the city, refresh the release or debug missing roads, buildings or places.
---
# World data
1. `python3 pipeline/01_extract.py` pulls the bbox from Overture's public S3 (anonymous; the script drops any AWS env keys). Set `OVERTURE_RELEASE`; only the newest two releases stay online.
2. Run `pipeline/02_*`, `03_*`, `04_*` in order (see each header). Outputs land in `data/out/`.
3. New city: change the bbox in `01_extract.py` and bbox/origin in `CONTRACTS.md` + `core/geo.js`.
4. `node --test tests/` then look at rendered tiles; tests do not catch an ugly coastline.
Licence: ODbL / CDLA. Keep "© OpenStreetMap contributors, Overture Maps Foundation" visible.
