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
