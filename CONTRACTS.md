# Contracts: one world, two clients

Atlas is a clean-room build. `apps/maps` is a web map engine, `apps/city` an open-world driving game. Both read the SAME
data built from Overture/OSM: the map's vector tiles are the game's world, the map's router is the game's GPS and traffic brain.
Plain ES modules, no bundler, no TypeScript, no framework. Browser + Node 22 must both be able to import everything in `core/` and `apps/city/sim/`.

## Rules for every builder
- Clean room: public documentation, papers and open data only. No Google tiles/data/endpoints, no Rockstar assets, names, logos, characters, map layouts or leaked material. Names in our product are ours. Third-party business logos never drawn.
- Own only your files. Need a change elsewhere? Ask that owner (SendMessage) or note it in your report. Never edit CONTRACTS.md.
- Every claim of speed has a script in `bench/` which prints numbers. "Slow because X" needs an experiment that removes X.
- Tests in `tests/<area>.test.mjs` (node:test). Test against independent oracles (Dijkstra vs CCH, spec example strings), not against the code's own output.
- Never write "works" without having run it. Look at your own screenshots (Playwright, software GL: args --use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist). GPU timings under SwiftShader are NOT evidence of GPU speed; CPU ms, draw calls and triangle counts are.
- No git commits; the manager commits.
- Published pages run under a CSP: no network except our own relative files; no localStorage dependence (wrap in try/catch); audio/pointer-lock/fullscreen only inside a click handler; no alert/confirm/prompt/window.open; location.hash only plain #name. Must work with mouse+keyboard AND touch, down to 360px width.

## Study area
bbox W,S,E,N = -80.290,25.700,-80.110,25.870. World origin for metric coordinates: lon0=-80.200, lat0=25.785.

## Files at runtime (all under `data/out/`)
Loader `core/load.js`: `loadBin(path) -> Promise<ArrayBuffer>`, `loadJSON(path)`, `setBase(url)`. In dev fetches `path` (e.g. `tiles/14/4540/6980.bin`); in the published build a `<base>/manifest.json` with `{"format":"b64"}` makes it fetch `path + ".json"` = `["<base64>"]`. In Node reads from disk. OWNER: manager (exists).

### Tiles `tiles/{z}/{x}/{y}.bin` — standard Mapbox Vector Tile 2.1 protobuf, uncompressed. OWNER: tiles
Zooms 10..14 (z14 is max; clients overzoom). z14 extent 8192, others 4096. Buffer 64/4096 of a tile. `tiles/index.json` = {minzoom,maxzoom,bbox,tiles:["14/x/y",...],bytes}.
Layers and properties (omit null props):
- `earth` polygon (land; everything else is water) · `water` polygon {kind}, `waterway` line {kind,name}
- `landuse` polygon {kind: park|grass|golf|pitch|beach|sand|wood|school|hospital|retail|industrial|residential|airport|cemetery|parking|pier|pool|garden|...}
- `roads` line {kind: motorway|trunk|primary|secondary|tertiary|residential|service|footway|cycleway|path|steps|rail|..., link:bool, name, ref, bridge:int level, tunnel:bool, oneway: 0|1|-1, lanes:int estimate, w: carriageway width in metres}. Simplified and filtered at low zoom.
- `buildings` polygon (z13+, z13 only large) {h: metres, mh: min height, kind, name?, id: uint32 stable hash}. z14 buildings are clipped to NO tile: each building is emitted whole in exactly the tile holding its centroid (the renderer and game depend on it).
- `pois` point {name, cat, icon, rank 0..1000 (lower = more important), id} thinned by zoom
- `places` point {name, kind: city|neighborhood|..., rank}
- `trees` point (z14), `lamps` point (z14), `signals` point (z14)
- `housenumbers` point {n} (z14)
### Graph `graph.bin` + `graph.json` — OWNER: routing. Format private to `core/router.js`.
### Search `search.bin`/`search.json` — OWNER: tiles. Format private to `core/search.js`.

## core/geo.js — OWNER: tiles
`lonLatToWorld(lon,lat)->[x,y]` in [0,1] web mercator; `worldToLonLat`; `lonLatToTile(lon,lat,z)`; `tileBounds(z,x,y)`; `haversine(a,b)` metres, a=[lon,lat];
`toLocal(lon,lat)->[e,n]` metres east/north from the world origin (local equirectangular tangent, error <0.1% across area); `fromLocal(e,n)`.
## core/mvt.js — OWNER: tiles
`encodeTile(layers)->Uint8Array`, `decodeTile(buf)->{[layer]:{extent,features:[{type:1|2|3,props,geom:Int32Array[] /*rings/lines of x,y pairs*/}]}}` (polygon rings keep MVT winding: outer positive area).
## core/polyline.js — OWNER: routing: `encode(points[[lat,lon]],precision=5)`, `decode`.
## core/router.js — OWNER: routing
`const R = await Router.load()`; coordinates [lon,lat].
- `R.route(from,to,{mode:'car'|'walk'|'bike', alternatives:n, avoid:{motorway,toll}, vias:[] , depart:Date|null}) -> {routes:[{distance_m, duration_s, duration_typical_s, geometry:[[lon,lat]..], polyline, summary:'via X', legs, steps:[{type,modifier,name,ref,distance_m,duration_s,instruction,index /*into geometry*/,maneuver_lonlat}], congestion:[{from,to,level 0..3}]}], ms}` (throws RouteError with .code NO_ROUTE|OFF_NETWORK)
- `R.snap(lonlat,{mode,maxDist}) -> {edge, t, lonlat, dist, bearing, name}`
- `R.setTraffic(fn|Float32Array|null) ` multiplies edge times and re-customizes; returns ms. `R.trafficAt(date)` deterministic synthetic profile, labelled simulated in UI.
- `R.isochrone(from,seconds) -> edge reach list`
- `R.graph` raw read-only view for the game: `{nodeCount, nodeXY:Float32Array /*local metres e,n*/, edgeCount, edgeFrom, edgeTo:Uint32Array, edgeLen:Float32Array, edgeSpeed:Float32Array /*m/s free flow*/, edgeClass:Uint8Array, classNames[], edgeLanes:Uint8Array /*this direction*/, edgeReverse:Int32Array /*-1*/, edgeNameIdx, names[], edgeLevel:Int8Array, nodeSignal:Uint8Array, firstOut:Uint32Array, outEdges:Uint32Array, geom(edge)->Float32Array local e,n pairs, allowedNext(edge)->int[] legal following edges}`. Car edges only.
## core/search.js — OWNER: tiles
`const S = await Search.load(); S.search(q,{near:[lon,lat],limit}) -> [{kind:'poi'|'address'|'street'|'intersection'|'place',title,subtitle,cat,lonlat,score,id,details}]` prefix + typo tolerant, <10 ms p95 in Node; `S.reverse(lonlat)`; `S.nearby(cat,lonlat,limit)`; `S.categories`.

## apps/city — coordinates: three.js y up, x = east metres, z = -north metres.
### apps/city/sim/ (pure JS, no DOM, no three; runs in Node; fixed 60 Hz) — OWNER: sim
`createSim({graph, seed, colliders, water}) -> sim`; `sim.step(dt, input)`; `sim.state` plain objects: `{time /*s of day*/, player:{x,y,z,heading,speed,mode:'foot'|'car', health, armor, money, weapon, ammo, anim}, protagonists:[..2], vehicles:[{id,type,x,y,z,heading,pitch,roll,steer,wheelSpin,speed,health,color,siren,driver}], peds:[{id,x,y,z,heading,speed,anim,look}], projectiles, pickups, wanted:{stars 0..6?,heat,state:'clear'|'seen'|'search',searchArea:{x,z,r},knownVehicle,knownOutfit}, mission, events:[{type,...}] /*drained each frame*/, weather}`.
input = `{moveX,moveY,throttle,brake,steer,handbrake,sprint,jump,enter,attack,aim,aimYaw,aimPitch,interact,switchChar,horn,radio,weaponNext}` edge-triggered ones are true for one step.
`colliders.query(x,z,r) -> [{poly:Float32Array x,z pairs, h, mh}]` and `water.isWater(x,z)`, `ground.height(x,z,level)` are provided by world (Node test doubles in tests/).
### apps/city/world/ (three.js) — OWNER: world
`createWorld({renderer,scene,camera,quality}) -> {update(dt,focus:{x,z},state), colliders, water, ground, stats:{drawCalls,triangles,chunks,loadMs}, setTimeOfDay(s), setWeather(w), entities:{sync(state)}}`.
### apps/city/ui/ + index.html + main.js — OWNER: ui (HUD, minimap via core tiles + router GPS, phone, input, camera, audio, menus)

## vendor/
three r186 (MIT): `vendor/three.module.js` (+ `three.core.js`). Import map in the page: `"three": "../../vendor/three.module.js"`. Examples/addons source to read: /tmp/claude-0/s/849154421767/scratchpad/three/package/examples/jsm (copy one into vendor/ only if really needed).
## Edit note
The dev server is `PORT=<n> node tools/serve.mjs` from the repo root; use your own port and stop only your own process.

## Tile notes as built (tiles owner)
- Feature ids are in `props.id` for buildings/pois. Same-prop roads are merged into multi-line features; `oneway` is 0 or 1 only (reversed ones are flipped).
- `roads.sub`: sidewalk, crosswalk, parking_aisle, driveway, alley, private, cycle_crossing, subway, monorail, narrow_gauge. Extra road kind `pedestrian`.
- Extra landuse kinds: apron, runway, taxiway, helipad, scrub, wetland, rock, pedestrian, construction, religious, railway, stadium, playground, track, marina, military; golf has `sub` green|fairway|tee. `waterway` kind `ferry`; `places` kinds island, water.
- Search: `S.session()` drops stale keystrokes; `restrict`, `kinds` options; results carry `precision`, `highlights`; `core/search.worker.js` exists.
- Earth/ocean continue past the study area at z10-13: clamp pan.

## Play anywhere (one product: the map you can play)
Atlas Maps gains a **Play here** button: it drops the player into the 3D game at the map centre, anywhere on earth, and "Back to map" returns to the same spot. Entry: `apps/city/index.html?at=<lon>,<lat>,<heading>&from=map`; no `at` = Biscayne story in Miami.
- Frame: `setOrigin(lon,lat)` in core/geo.js, rounded to 0.01 degree, set once before anything is built and in each worker. Error grows with distance: past 12 km from the origin the game reloads its frame during a fade.
- Tiles: `core/source.js` live provider, OpenMapTiles schema, z14. Miami keeps its own richer tiles.
- `apps/city/live/tiles.js` (world owner): OMT z14 tile -> the same structure `parseTile` returns today. Missing data (lanes, widths, heights) is estimated by class; estimates must be deterministic from the feature so every client sees the same city.
- `apps/city/live/graph.js` (sim owner): `growGraph({lon,lat,radius}) -> R.graph` shape above, built from the same tiles by apps/maps/localroute.js functions; grows as the player moves without breaking running traffic (stable ids or a swap at a safe moment).
- `apps/city/live/session.js` (UI owner): start, streaming loop, free-roam rules (money, heat, garage spots, activities generated from nearby POIs), map/minimap, return link.
- Street photos are never used while driving. Fetch politely: only z14 tiles near the player, 6 at a time, cached.
