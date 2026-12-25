# World API (for the sim and ui owners)

## Headless: `worlddata.js` (Node-usable, no three.js)
`const w = await loadWorldData({x,z,r})` -> `{colliders, water, ground, ensure(x,z,r)}`. x east, z south, y up. Heading = compass radians, nose -z.
- `ground.height(x,z,level)` per contract. For free movement pass the current y too: `ground.height(x,z,0,y)` = highest surface <= y+1.3 (bridges, ramps, kerbs +0.13, beach slope, piers). NPC cars on a graph edge pass `edgeLevel`.
- `ground.surface(x,z,y)` -> road|walk|bridge|sand|water|pier|land; `ground.ready(x,z)` = cell loaded.
- `water.isWater(x,z,y?)`; with y above -0.4 it is false (you are on a bridge). Water level is `WATER_Y` = -1.3.
- `colliders.query(x,z,r)` -> `[{poly,h,mh,kind:'building'|'parapet'}]`, absolute heights: skip if `mh > yourTop` or `h < yourY+0.3`. Parapets keep cars on bridges.

## Browser: `world.js`
`const world = await createWorld({renderer,scene,camera,quality:'low'|'med'|'high'|'ultra'})`
- per frame: `world.update(dt,{x,z,vx,vz},sim.state)` then **`world.render()` instead of `renderer.render(scene,camera)`** (shadows, HDR, bloom, tone map, dynamic resolution).
- `world.ready` promise: ground around the first focus is in. `world.setQuality(q)`, `world.setSize(w,h,dpr)`, `world.setTimeOfDay(s)`, `world.setWeather('clear'|'cloudy'|'rain'|'storm'|'fog')`. update() calls `entities.sync(state)`.
- Create the renderer with `{antialias:false,powerPreference:'high-performance'}`; leave tone mapping/output colour space alone; near/far are set here.
- Read from state when present: `signals` (function(x,z,heading)->'g'|'y'|'r', or array `[{x,z,heading,state}]`), `vehicles[].{type,color,steer,wheelSpin,lights,brake,indicator,siren,health,pitch,roll}`, `peds[].{anim,speed,look,aimPitch}`, `player`, `protagonists` ([0] Marisol, [1] Dex).
  vehicle types: compact sedan suv pickup sports super van taxi bus police moto boat. anims: idle walk run aim fall dead cower crouch drive sit punch phone film swim jump ride vault dodge hit; unknown ones stand idle.

## Any place on earth (live tiles)
- `createWorld({ ..., live: { origin:[lon,lat], tpl, minz, maxz } })`. `tpl` is an OpenMapTiles z14 template (`openLive()` in core/source.js). Origin rounded to 0.01 degree; the main thread and every worker call `setOrigin` with it.
- At most 6 tile requests at once (2 per worker), 4 tries each. If the first tiles fail, createWorld rejects with `code: 'TILES'`; later failures show in `stats.tileError` and the cells are asked for again.
- Headless: `liveWorldData({ origin, tpl, get: async url => ArrayBuffer })` from `live/tiles.js` -> `{ ensure, ground, water, colliders }`.
- Estimated, because the tiles do not say it: missing building heights (from six similar neighbours), street widths (`live/roadstyle.js`), trees, lamps, signals (junctions of two main streets), shop fronts, wall materials (by region). The ground follows `hooks.terrain` where heights load, else it is flat.
- An outline the map hides because it "has parts" (`hide_3d`) is kept when its parts leave more than 40 % of it open. Fountains and ponds under 9000 m2 lie level in the ground; `class: roof` is a slab on posts.
- Demo: `world/demo.html?at=lon,lat,heading`.

## Start, frame moves, options
- Start order: the first street is meshed from the plain map; then the building layer loads (player's tile first) and cells near the player are rebuilt, one at a time, nearest first. Later tiles wait at most 2.5 s for it and are upgraded when it arrives.
- `await world.warm()` before the first draw: compiles all programs without blocking where the browser can, uploads shared textures; returns `{ programs, ms, longest }`.
- `world.whenReady(x, z, r = 250, onProgress)` resolves when all cells within r are drawn and solid; they are built first. onProgress gets 0..1.
- `world.dispose()` frees all GPU objects and removes ours from the scene; then createWorld may be called again on the same renderer. Pending promises of the old world never settle.
- `world.options`: `cheap` (no reflection, shadows, or trees and props beyond 150 m), `budgetMs` (upload time per frame, 2.5), `sliceMs` (mesh building per frame without workers, 4), `farRadius`.
- `world.pool.mode`: 'worker', 'blob worker' (opaque iframes) or 'main thread'. `stats.latency`: last 100 cell build times in ms.
- `entities.hide(id | 'player' | null)` hides one person (first-person view); `entities.marker(x, y, z, r, on)` draws the mission ring.

## Real data (what live/shapes and live/ground may supply)
Local metres everywhere: x east, z SOUTH, y up. Cell = z17 tile, `tileBox(17, cx, cy)` in worlddata.js. A building is known by `q.id` (parse the same tile and you get the same id). Every supplier is optional, may be late, must never throw.

**In the mesh workers** (`live/hooks.js`; set by a module that jobs.js imports with `import { something } from`; relative imports only, no three.js):
- `hooks.buildings(x, y)`: async, features of a z14 tile, replaces the tile's buildings. `props.o = { class, subtype, name, ... }` arrives as `q.o`.
- `hooks.draw(q, b, d, k)`: walls and roof of a building with `q.shape`; shop fronts, signs, doors are added by the world.
- `hooks.terrain = { load(box): Promise, at(x, z) }`: metres above the local datum (big water near the start = 0 at its shore). Must give the same number in every worker. The world samples it on a fixed 8 x 8 grid per cell (about 28-38 m, two triangles per square, split from north-east to south-west) and uses that one surface for drawing, colliders and `ground.height`; buildings stand level on the lowest corner. Do not add terrain height to anything you supply: shapes, trees and colliders stay relative to the ground (y = 0).
- `hooks.streets(x, y)`: async, returns `road => metres between kerbs` (0 = unknown) for a z14 tile.

**On the main thread**, any time, also for cells not loaded yet: `world.setCell(cx, cy, patch) -> Promise<boolean>` merges `patch` into what is known for that cell. `null` removes a field. Rebuilding happens in a worker, one cell at a time; the old cell stays until the new one is uploaded.
- `patch.shapes`: `{ [q.id]: shape }`, shape may hold `outline`, `h`, `colliders: [{ ring, h, mh }]` and whatever `hooks.draw` needs. (`world.refresh(cx, cy, shapes)` is the same thing.)
- `patch.roofs`: `{ [q.id]: 0xrrggbb }` roof colour as seen from above, already corrected for light (plain daylight sRGB).
- `patch.types`: `{ [q.id]: { type, name } }` overrides the classifier (types: live/identity.js).
- `patch.trees`: Float32Array of `x, z, height, crown radius, kind` per tree (kind 0 broad-leaved, 1 conifer, 2 palm). Replaces all guessed trees of the cell.
- `patch.tint`: `{ n, data }`, n = 128, data = Uint8Array n*n*4, row 0 = north, column 0 = west. RGB = ground colour in plain daylight sRGB with cars, shade and roofs filled in; A = how far to trust it (0 keeps ours). Does not rebuild the cell: uploaded at once. Colours soil, grass, paving and yards; asphalt and paint keep their own material and take a part of it.

**What identity.js puts on a building** (`q.use`, `q.fac`), computed when first asked for (`tile.identify?.()`, null once done):
- `q.use = { type, name, source: 'data'|'guess', why, shops: [{ t, name, x, z }], att, main, above, land }`. `type` 'structure' = tower, monument, chimney, tank, canopy: no storeys, windows, signs.
- `q.fac = { id, H, bare, material, col, type }`: one facade for all parts of a building. `bare` = structure; metal ones over 40 m are drawn as open lattice. `q.lean = [x, z, scale]`: walls narrow towards the level above.
- A shape from live/shapes with `loft` gets no roof clutter, signs or ledges; `bare` lofts are drawn as lattice by the world, others by `hooks.draw`; `inner` without `loft` draws nothing.
