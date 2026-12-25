# atlas-maps

Two original apps on one set of open map data. Work in progress.

- **Atlas Maps** (`apps/maps`): a web map engine written from scratch: WebGL2 renderer, vector tiles, search, directions, 3D buildings. Next: streaming the whole world on demand, starting on Chicago's North Side.
- **Biscayne** (`apps/city`): an open-world driving game set in the real street layout of Miami. It uses the map's tiles as its world and the map's router as its GPS.

Built clean-room from public documentation, papers and open data. Not affiliated with Google or Rockstar Games; no code, art, names or map data of theirs is used.

## Run it
Needs Node 22+. From this folder:

    npm run serve

then open http://localhost:8080/apps/maps/ or http://localhost:8080/apps/city/

## Where things are
| Folder | What |
|---|---|
| `core/` | tiles, search, routing, directions (browser and Node) |
| `apps/` | the two apps |
| `data/out/` | built Miami data |
| `pipeline/` | rebuilds the data from Overture Maps |
| `research/` | sources, confidence levels, 60 testable behaviours |
| `loop/` | bottleneck register, plans, reviews |
| `tests/`, `bench/` | `node --test tests/`, `node bench/<name>.mjs` |
| `tools/build.mjs` | `node tools/build.mjs maps` or `city` makes a static folder in `dist/` |
| `.claude/skills/` | how to continue the work with Claude Code |

## Data and licences
Map data © OpenStreetMap contributors (ODbL) and Overture Maps Foundation. three.js is MIT (`vendor/three.LICENSE`). Traffic is simulated.
