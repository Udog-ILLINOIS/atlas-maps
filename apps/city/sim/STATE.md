# Sim state, input and events (read by ui and world)

```js
import { createSim } from './sim/index.js';
const sim = createSim({ graph: R.graph, colliders, water, ground, seed: 7, difficulty: 'normal', start: 'marisol' });
sim.step(1/60, input);            // fixed 60 Hz. For the weapon wheel call it less often (scale your accumulator).
const evs = sim.drainEvents();     // since the last call. (Or read sim.state.events and set .length = 0.) Capped at 256.
const save = sim.serialize();      // plain JSON object;  sim.restore(save) -> true|false
```
`router` is not needed; the sim has its own A* over `graph`. Until streamed ground is `ready` around the player, the sim keeps the player still.

Axes: x east, **z south**, y up, metres. **heading: compass radians, 0 = north (-z), clockwise**; forward = (sin h, -cos h). three.js: `rotation.y = -heading` for a model whose nose is -z.

## input (all optional)
`moveX` right / `moveY` forward, -1..1, relative to `aimYaw` · `aimYaw` compass, `aimPitch` up + (always send; also used as the camera direction for off-screen spawning; `camX, camZ` optional camera position, `fov` horizontal radians optional) · `throttle` `brake` 0..1 · `steer` -1 left..1 right · `handbrake` `sprint` `aim` `attack` `horn` held · edges (true for one step): `jump` `enter` `interact` `crouch` `reload` `weaponNext` `weaponPrev` `holster` (tap: hands free, tap again: last weapon back) `switchChar` `greet` `antagonize` `surrender` `mask` `radio` `cover` (toggle, on foot) `dodge` (on foot; with a direction or sideways) `respawn` (skip the busted/wasted wait) · `weaponSlot` index (one step) · `aimPoint {x,y,z}` optional; when absent shots leave from the shoulder along aimYaw/aimPitch with mild target snap · `phone` held (anim only) · `focus` ignored by the sim.
In a car: moveY/moveX are used when throttle/brake/steer are absent. In a boat the same. On foot `jump` goes over anything under 1.3 m in front (hood, fence); sprinting or walking away leaves cover; `aim` leans out.

## sim.state
- `time` s of day, `day`, `weather` 'clear'|'cloudy'|'rain'|'storm'|'fog', `wet` 0..1, `t` sim seconds, `difficulty`.
- `player` = the active protagonist: `{id:'marisol'|'dex', name, x,y,z, heading, speed, mode:'foot'|'car'|'swim'|'dead'|'busted', vehicle: vehicleId|null, seat, health, maxHealth, armor, stamina 0..1, money, anim, look, aimPitch, crouch, aiming, weapon: weaponId, slot, weapons:[{id,name,kind:'melee'|'pistol'|'smg'|'shotgun'|'rifle',ammo,mag,magSize}], reloading 0..1, outfit:{id,name,top,bottom}, mask:bool, hidden:bool, cover:null|{side:-1|0|1, low:bool}, notoriety 0..1}`
- `protagonists` `[Marisol, Dex]`, same shape; the other one also has `ai:'follow'|'idle'|'away'`.
- `vehicles[]` `{id,type,color,x,y,z,heading,pitch,roll,steer,wheelSpin,speed,health,maxHealth,brake,reversing,indicator -1|0|1,horn>0,siren,lights,smoke 0..1,fire>0 seconds left,wreck,dents:[front,right,rear,left] 0..1,driver:null|'npc'|'cop'|'player'|'partner',occupants,rpm 0..1,gear,slip 0..1 (tyre noise/marks),surface}`
  types: compact sedan suv pickup sports super van taxi bus police moto boat, plus `truck` (box truck), `scooter`, `armored`. Names and sizes: `import {TYPES} from './sim/vehicles.js'` (`TYPES[type].name/.length/.width/.height/.L`).
- `peds[]` `{id,x,y,z,heading,speed,anim,look:int (hash for body/outfit),kind:'civ'|'cop'|'clerk'|'mission'|'partner',health,mood,talk:string|null,name?}`. anims: idle walk run aim fall dead cower drive sit punch phone film swim jump crouch handsup enter vault dodge hit. The active player is NOT in peds; the other protagonist is NOT either (draw `protagonists`).
- `projectiles[]` tracers `{x,y,z,dx,dy,dz,life,len}` · `pickups[]` `{id,kind:'cash'|'weapon'|'health'|'armor'|'collectible',x,y,z,amount,weapon?}`
- `heli` null or `{x,y,z,heading,spotX,spotZ,lock:bool}` · `blocks[]` police barricades `{id,x,y,z,heading,w}`
- `signals[]` near the player `{id,x,y,z,heading,state:'r'|'y'|'g',color 0|1|2,lanes}`; one per approach, `heading` = travel direction it governs.
- `wanted` `{stars 0..6, state, style:'none'|'grey'|'hollow'|'solid'|'flash'|'heat'|'heatHollow', heat 0..1 within the current star, searchArea:{x,z,r,inner}|null, timer, timerMax (escape countdown), hidden, seenBy, known:{face,outfit,vehicle,weapon,partner,cctv}, knownVehicle, knownOutfit, zones:[{x,z,r,stars,left,total,who}]}`
  states: `clear` no police · `grey` report in, officers coming, nobody knows it is you · `unknown` they chase a suspect they cannot name (hollow) · `identified` in sight and known (solid) · `search` lost you (flash) · `heat` you are in a heat zone and they hold your details · `heatHollow` in a zone, current looks not held.
- `prompt` null or `{key:'enter'|'interact'|'surrender'|'mask', text, hold?:0..1}`
- `mission` null or `{id,name,kind:'story'|'robbery'|'delivery'|'taxi'|'race'|'chase',giver,objective, target:{x,z,r,y}|null, targetId (ped/vehicle id)|null, timer|null, step, steps, checklist:[{text,done}], state:'active'|'passed'|'failed', reason, checkpoints?, position?}`
- `jobs[]` offered now `{id,kind,name,x,z,blip,desc,who?,locked}` · `blips[]` `{id,kind:'gun'|'clothes'|'respray'|'store'|'safehouse'|'hospital'|'police'|'mission'|'job'|'race'|'target'|'collectible'|'partner'|'event', name,x,z,r}`
- `stores[]` `{id,name,x,y,z,heading,clerk:pedId,till:{x,z,open},safe:{x,z,open},alarm:{x,z,ringing,cut},camera:{x,z,broken},cool}`: walk-up counters on the pavement, in front of a real facade.
- `shop` null or `{kind,name,items:[{id,name,price,owned}]}` when the player stands at a shop; buy with `sim.buy(itemId)` -> `{ok,reason}`.
- `encounter` null or `{kind:'snatch'|'lift'|'crew'|'own',text,x,z}` something happening near by (free roam); it also has a blip of kind 'event' · `garage` and `cars[]` the up to 4 cars kept in a safehouse garage.
- `feed[]` newest first `{id,t,app:'Pelican',who,text,likes}` · `stats` `{crimes,cash,distance,cars,shots,hits,kills,busted,wasted,missions,collectibles,collectiblesTotal,topSpeed,nearMisses,...}`
- `fade` 0..1 black fade wanted by the sim (respawn, switch) · `cam` null or `{type:'aerial',from:{x,z},to:{x,z},k 0..1}` during a protagonist switch · `flash` 0..1 damage.

## methods
`buy(id)`, `startJob(id)`, `abortMission()`, `switchTo(i)`, `callCar()` (delivers the current garage car, $250), `putCar({type,color,health,upgrades})`, `setWeather(w)`, `setTime(s)`, `setDifficulty(d)`, `teleport(x,z,heading)`, `routeTo(x,z) -> Float32Array|null` flat x,z lane points for the game GPS (own A*, <10 ms), `serialize()`, `restore(o)`, `drainEvents()`.

## events `{type, t, x?,y?,z?, ...}`
say{who,text,dur} · gunshot{weapon,by} · impact{kind:'wall'|'body'|'car'|'ground'} · melee · reload · dry · explosion{r} · crash{force 0..1,what,player} · horn{vehicle} · vehicleFire · enterCar{vehicle} · exitCar · carjack · roadRage · pedHit{force} · scream{ped,look} · splash · bark{ped,text} · witness{ped,left s} · witnessStopped · report · stars{from,to} · spotted · lost · wantedClear · recognised · arrestStart · busted{fee} · wasted{fee} · respawn · money{amount,why} · pickup{kind,name} · alarm{on} · safe{progress} · till{store} · mission{phase:'start'|'step'|'passed'|'failed',id,name,text,reward} · checkpoint{i,n} · switch{to,ms,apart} · respray · outfit · mask{on} · shopEnter{kind,name} · police{from,to} (search state changed) · roadblock{x,z} · officersOut{vehicle} · save (autosave now) · cut{x,z,name} (story jumps to a place: fade) · feed{who,text} · nearMiss · npcIncident{kind} · jump · land · radio · toast{text}
On foot and cars: vault{car} · dodge · dodged · combo · cover{low} · jolt and crash hurt the driver · ejected · smash (window) · carAlarm · owner (runs out) · armed{ped,clerk} · roadblock · officersOut · weather{from,to}
dispatch{text,why:'call'|'seen'|'lost',street,dir,car,color,stars}: police radio, free roam only, built from `wanted.known`; car and color are null until somebody has seen them.
encounter{kind,phase:'start'|'ride'|'done'|'kept'|'missed'|'failed',pay} · ownCarStolen{vehicle}
nearMiss{combo,pay} · stunt{secs,metres,pay} · copCarStolen{vehicle,stars,count}: the car has a tracker, a dispatch with why 'tracker' every 20 s until the player gets out.

## Free roam anywhere
```js
setOrigin(lon0, lat0);                                             // rounded to 0.01 degree; first of all, everywhere
const net = await growGraph({ lon, lat, radius: 1500, live: { tpl }, worker: () => Worker });   // live/graph.js; worker runs live/graph-worker.js; null = this thread
const sim = createSim({ graph: net.graph, colliders, water, ground, seed, story: false, live: true, at: { x, z, heading } });
net.follow(sim);                                                   // about once a second, no await needed; true when the roads changed
```
- Starts in a sedan on the nearest drivable street. No story, no switching. One brass fox (collectible, $150) per 700 m square of the real world, the same for everybody. Give `createSim` `lat` and `month` (0..11): the weather follows the climate there; `setWeather` overrides.
- Something happens every 1.5-4 minutes while cruising with no job and no stars: a bag thief, somebody who needs a lift, a crew that needs a driver; a car left alone can be stolen.
- Hills: vehicle `pitch` and `roll` already include the slope of the street (nose up and right side down are positive); climbing costs speed.
- About 3 % of the brave and one counter in three are armed. Parked cars are locked 7 times in 10. Everything else works as in Miami.
- `net.graph` has the shape of R.graph plus `edgeHalf`, `alive`, `leftHand`, `nodeSignal`, `pois`, `version`. Growing: roads that did not change keep their ids; `alive[e] === 0` marks dead ones. The heavy part runs in the worker; `graph.adopt()` and `sim.growRoads(patch)` belong in one turn. `net.log` has the times, `net.error` the last failure (tried again after 4 s).
- Traffic keeps left where the country does (`live/driving-side.js`, border accuracy about 5 km).
- Places are invented per 800 m square from its position alone: the same for everyone, never a real business name. `sim.setPlaces([{kind,name,x,z}])` replaces them; `sim.setPlaces(null)` tops them up (growing does that itself). Kinds: gun clothes respray safehouse store hospital police, and the jobs race delivery taxi chase.
- Lanes, widths (`live/roadstyle.js`), signals and most speeds are estimates from the class of road.

Miami only: after rebuilding the road graph run `node apps/city/sim/build-widths.mjs`; `tests/sim-loops.test.mjs` fails if the table is stale.

## Cars in parking lots
Set `sim.stalls = (x, z, r) => [x, z, heading, ...]` (marked bays, nose first; free roam only). `state.lots` then holds up to about 300 plain, motionless cars {id,type,x,y,z,heading,pitch,roll,color,dents}: draw them like vehicles. Those within 30 m move to `state.vehicles` with the same id, type and colour (at most 60 real parked cars, kerb included) and go back when left untouched. Bullets and other cars do not meet plain ones. 30-70 % of bays are taken, by hour and place.
