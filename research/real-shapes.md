# Real building shapes: where they come from, and what is open elsewhere

Checked 2026-12-25 with single small requests (HTTP status, CORS header, byte ranges). "Works" means the game reads it in the browser today, without a key.

## In the game

| Source | Area | What we take | Licence | Credit to show |
|---|---|---|---|---|
| Overture Maps buildings, PMTiles, release 2026-12-16.0 (the newest listed release is looked up when that one expires, about 60 days) | world | footprints, parts, heights, storeys, class, name, roof shape and colours where mapped | ODbL | © OpenStreetMap contributors, Overture Maps Foundation |
| USGS 3DEP laser scans, EPT on AWS (`usgs-lidar-public`) | United States, 2,287 surveys, outlines in `usgs.json` | roof planes, steps, towers, stands, open fields, trees | public domain | USGS 3D Elevation Program |
| IGN LiDAR HD, COPC on data.geopf.fr | mainland France, 1 km files in about 230 blocks (`ign.json`) | the same | Licence Ouverte 2.0 (Etalab) | IGN LiDAR HD |

Elsewhere: Overture footprint, mapped height or storeys x 3.3 m, otherwise a height borrowed from neighbours of similar size. Share of buildings with a mapped height or storeys in one 2.4 km tile: São Paulo 91 %, Berlin 79 %, London 73 %, Sydney 71 %, Rome 30 %, Tokyo 26 %, Mumbai 8 %, small town on the Rhône 8 %, Cairo 3 %, Lagos 0 %. There, heights are guesses.

## Reachable, not built in

| Source | Result of the check | Why not yet |
|---|---|---|
| Netherlands, 3DBAG 3D Tiles (`data.3dbag.nl`), CC BY 4.0 | CORS open, glTF with meshopt | one tile in Amsterdam is 9.2 MB (4,084 buildings): over the 6 MB start budget; needs a meshopt decoder |
| Netherlands, 3DBAG API (`api.3dbag.nl`), CC BY 4.0 | CORS open, CityJSON per box | 1.1 MB for 100 buildings, sent uncompressed. The best next step: roof planes are ready made |
| Switzerland, swissBUILDINGS3D (`3d.geo.admin.ch`), open with credit "© swisstopo" | CORS open, b3dm with Draco | the index alone is 6 to 9 MB a level; needs a Draco decoder |
| Japan, PLATEAU (`api.plateauview.mlit.go.jp`), CC BY 4.0 / PDL 1.0 | catalogue answers with CORS open | the tiles themselves were not opened |

## Not checked by request

From general knowledge only, to be verified before use: Netherlands AHN point clouds (the tested index address answered 403), England Environment Agency LiDAR, Spain PNOA, Germany's state LoD2 models, Denmark, Poland, Estonia, New York's own 3D model (New York is covered by USGS here).

## Limits

- Parts narrower than about 2.5 m (poles, signs, wires, thin parapets) are taken off on purpose; so are thin spires. Checked on 1,462 measured buildings around Clark and Addison: 61 thin leftovers in 30 buildings, mostly tips of about 1 m²; it was 199 in 127 before.
- A scan with a crane over the building, or with much of the footprint far below the mapped storeys, is not used for that building.
- A scan is as old as its flight (Chicago: 2017). A building site, or a scan that contradicts the map strongly, is dropped and the map's footprint and height are used.
- Scans look down: undersides (arches, canopies) are closed, facades are not in the data, thin spires are cut short unless the whole thing tapers. Things that taper (Eiffel Tower, Washington Monument, Transamerica Pyramid, 875 N Michigan, the domes of the Capitol and Sacré-Coeur) are drawn as stacked measured cross-sections; where the scan stops short, the mapped height gives the top. Other buildings that the map describes in parts with their own heights are drawn from those parts.
- Round towers of 45 m or more keep the map's outline (at least 32 sides, scallops included). Decks below a tower whose mapped body starts higher up are drawn open only where the scan has echoes at the full width there. Ring balconies are inferred from a scalloped outline, not measured. A glass roof that sends back no echoes leaves the map's height in place (Renaissance Center, Detroit).
- Stands mapped in pieces find their field as the middle of all parts of that stadium. Where seats reach the outline, the outer face is drawn as a frame with walkways: assumed, since scans from the air do not show it.
- The Chicago scan does not tell trees from roofs, so on small buildings anything well above the mapped height or storeys is taken for a tree and removed. Where the map's storeys are wrong, a real tower on a small house is lost.
- Overture has no building year (property names read in one tile each of Chicago and Paris). The scans have intensity but no colour that we use.
- Sources in feet are not converted; the surveys listed are in metres in the EPT copies tried here.
