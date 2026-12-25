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
  vehicle types: compact sedan suv pickup sports super van taxi bus police moto boat. anims: idle walk run aim fall dead cower drive sit punch phone.

## Any place on earth (live tiles)
- `createWorld({ ..., live: { origin:[lon,lat], tpl, minz, maxz } })`. `tpl` is an OpenMapTiles z14 template (`openLive()` in core/source.js). Origin rounded to 0.01 degree; the main thread and every worker call `setOrigin` with it.
- At most 6 tile requests at once (2 per worker), 4 tries each. If the first tiles fail, createWorld rejects with `code: 'TILES'`; later failures show in `stats.tileError` and the cells are asked for again.
- Headless: `liveWorldData({ origin, tpl, get: async url => ArrayBuffer })` from `live/tiles.js` -> `{ ensure, ground, water, colliders }`.
- Estimated, because the tiles do not say it: missing building heights (from six similar neighbours), street widths (`live/roadstyle.js`), trees, lamps, signals (junctions of two main streets), shop fronts, wall materials (by region). The ground is flat.
- Demo: `world/demo.html?at=lon,lat,heading`.

## Start, frame moves, options
- `await world.warm()` before the first draw: compiles all programs without blocking where the browser can, uploads shared textures; returns `{ programs, ms, longest }`.
- `world.whenReady(x, z, r = 250, onProgress)` resolves when all cells within r are drawn and solid; they are built first. onProgress gets 0..1.
- `world.dispose()` frees all GPU objects and removes ours from the scene; then createWorld may be called again on the same renderer. Pending promises of the old world never settle.
- `world.options`: `cheap` (no reflection, shadows, or trees and props beyond 150 m), `budgetMs` (upload time per frame, 2.5), `sliceMs` (mesh building per frame without workers, 4), `farRadius`.
- `world.pool.mode`: 'worker', 'blob worker' (opaque iframes) or 'main thread'. `stats.latency`: last 100 cell build times in ms.
- `entities.hide(id | 'player' | null)` hides one person (first-person view); `entities.marker(x, y, z, r, on)` draws the mission ring.
