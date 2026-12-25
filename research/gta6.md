# GTA 6: public-information research for a clean-room systems clone

Compiled 2026-12-25. The game launched 2026-11-19 on PS5 and Xbox Series X|S.

**Clean-room rule.** Public pages only: no leaked source, 2022 leak material, ripped assets, or binary/DRM work. Search results that were about leaks were not opened. Some opened articles mention leaks in passing; nothing here relies on those passages.

**How to read this**
- `CONFIRMED` = stated by Rockstar/Take-Two (official page, named staff, or patent), or measured. The note says which, and says when it reached us through an outlet.
- `REPORTED` = credible outlet, reviewer or guide; not confirmed by Rockstar.
- `INFERRED` = our deduction.
- `[pre]` = published before launch from previews. `[post]` = launch-window review, or later.
- For analogous-technique rows (A), the label describes the cited paper or document, not GTA 6.
- Pages were read with a fetch tool that returns a summary, not raw text. Re-check exact wording before quoting anything publicly.
- **digitalfoundry.net blocks our fetcher.** All Digital Foundry (DF) figures below are second-hand.

## 1. Claims

### 1.1 World structure, map, streaming, LOD
| ID | Claim | Confidence | Source URL | Implication for our build |
|---|---|---|---|---|
| W01 | Leonida has six regions: Vice City, Leonida Keys, Grassrivers, Port Gellhorn, Ambrosia, Mount Kalaga [post] | CONFIRMED (official PlayStation post) | https://blog.playstation.com/2026/11/18/grand-theft-auto-vi-launches-tomorrow-november-19/ | Copy the *structure* (dense city + contrasting biomes), with original names and layout |
| W02 | Map is about 2x GTA 5 and 3x RDR2; landmass is about GTA 4 + GTA 5 + RDR2 combined [pre] | CONFIRMED ratios (Rockstar via NYT/Edge, relayed) | https://beebom.com/gta-6-map-size-compared-with-gta-5-rdr-2/ and https://www.ibtimes.co.uk/gta-6-update-rockstar-confirms-map-twice-size-gta-5-1829061 | Do not chase size |
| W03 | Vice City is about 2x Los Santos; city + suburbs about 11x the Los Santos equivalent [pre] | CONFIRMED ratios (Nelson/Garbut, relayed) | https://beebom.com/gta-6-map-size-compared-with-gta-5-rdr-2/ | The city is the product; spend budget there |
| W04 | One launch-day estimate is about 33 sq mi (about 85 km2) playable and about 35 min to cross. Method unexplained; 85 km2 sits poorly with "2x GTA 5" | REPORTED, weak | https://www.slashgear.com/2319631/grand-theft-auto-6-map-huge-bigger-than-originally-thought/ | Never quote an official km2 figure; none was found |
| W05 | More than 1,000 enterable buildings and 100+ bars/clubs [post] | CONFIRMED (Nelson to Washington Post, relayed) | https://www.gtaboom.com/rob-nelson-puts-a-number-on-gta-6-npcs-and-enterable-buildings-for-the-first-time-aba6 | We need about 5-10 enterable interiors, reusing templates |
| W06 | No visible loading screens in the Extended Look; elevators and transitions appear to cover interior streaming [pre] | REPORTED | https://allthings.how/gta-6-extended-look-every-new-gameplay-mechanic-confirmed/ | Chunk streaming with no loading screen; doors/lifts mask loads |
| W07 | On Series S a critic saw limited draw distance, occasional pop-in and texture flicker [post] | REPORTED | https://vgtimes.com/articles/176528-why-gta-6-is-far-from-perfect.html | Some pop-in is tolerable; hide it with fog and dithered fades |
| W08 | Streaming cell size, LOD ring distances and memory budgets are not public | n/a (gap) | none | All our streaming numbers are our own design |

### 1.2 Traffic, pedestrians, crowds
| ID | Claim | Confidence | Source URL | Implication for our build |
|---|---|---|---|---|
| T01 | US 11,684,855 B2 (Take-Two; Parr, Hynd; granted 2023-06-27): compress the road graph to forks, search the coarse graph, expand back to low-level nodes. Coarse search is described as "orders of magnitude faster" | CONFIRMED (patent). Use in GTA 6 is unproven | https://patents.google.com/patent/US11684855B2/en | Hierarchical road routing is right in principle. The patent is **active**; see Legal note |
| T02 | Same patent: density is stored **per road link**, main streets higher than side streets, and spacing is checked **along the road path** rather than by radius. Worked example: density 4 = one vehicle per 20 m | CONFIRMED (patent) | https://patents.google.com/patent/US11684855B2/en | Per-road density targets; parallel roads must not suppress each other |
| T03 | Same patent: per-vehicle curves for acceleration, braking distance and cornering speed, varying with surface and weather | CONFIRMED (patent) | https://patents.google.com/patent/US11684855B2/en | NPC cars need class-based braking and corner speeds, slower in rain |
| T04 | Older GTAs (III/VC/SA): cars spawn about 70 m ahead in view or 15 m out of view, despawn at about 90 m / 25 m, full physics only within about 20 m; GTA 4 used the same scheme with larger distances | REPORTED (ex-Rockstar dev Vermeij, relayed) | https://mein-mmo.de/en/there-are-so-many-cars-in-gta-that-rockstar-needs-a-trick-to-manage-the-traffic,1191346 | Best public evidence for a **population bubble**. Use bubble + physics LOD, with larger distances |
| T05 | More than 33,000 unique NPCs who can engage the player. Rockstar has not defined "unique"; this is **not** a simultaneous count [post] | CONFIRMED (Nelson, relayed) | https://www.gtaboom.com/rob-nelson-puts-a-number-on-gta-6-npcs-and-enterable-buildings-for-the-first-time-aba6 | Use combinatorial NPC variety, not hand-made characters |
| T06 | 600,000+ animations, vs 300,000 in RDR2 and 55,000 in GTA 5 [pre] | CONFIRMED (Rockstar, relayed) | https://techradar.com/gaming/rockstar-reveals-it-built-a-gta-6-team-that-focused-solely-on-creating-more-realistic-npcs-with-over-600-000-animations-twice-as-many-as-red-dead-redemption-2-had | Impossible to match; budget about 15-30 clips plus procedural blending |
| T07 | Reviewer on PS5 Pro saw hundreds of NPCs and dozens of nearby vehicles with no drops [post] | REPORTED | https://www.shacknews.com/article/151380/gta-6-review-score | Sets scale: about 100-200 peds and 40-60 cars reads as "busy" |
| T08 | NPCs react to minor car damage by shouting or chasing; road rage occurs between NPCs; police stop NPC drivers [post] | REPORTED | https://wccftech.com/review/grand-theft-auto-vi-review/ | NPC-to-NPC events give a high "alive" return for little code |
| T09 | Contextual greet / antagonize / question wheel can defuse situations [pre] | REPORTED | https://allthings.how/gta-6-extended-look-every-new-gameplay-mechanic-confirmed/ | Two-verb version: greet, antagonize |

### 1.3 Wanted / police, as shipped
Main source: Push Square's guide of 2026-12-18. It supersedes pre-launch explainers, whose star icons differ.

| ID | Claim | Confidence | Source URL | Implication for our build |
|---|---|---|---|---|
| P01 | Six stars. 1: a few officers; 2: more units; 3: armour, air support, road blocks, K9; 4: SWAT; 5: full barricades; 6: Heat zone covers the whole map [post] | REPORTED | https://www.pushsquare.com/guides/gta-6-wanted-level-and-heat-explained | Table-driven response tiers |
| P02 | Star *states* carry information: grey = responding, you are not known; hollow white = unknown suspect; solid white = identified and in sight; flashing = lost visual, searching; red = in Heat zone with your details held; hollow red = in Heat zone, current details not held [post] | REPORTED | https://www.pushsquare.com/guides/gta-6-wanted-level-and-heat-explained | Core state machine; build this first |
| P03 | Heat icons list what police know: face, outfit, vehicle, weapon, partner, CCTV (local = destroyable, cloud = not). Each has its own counter [post] | REPORTED | https://www.pushsquare.com/guides/gta-6-wanted-level-and-heat-explained | Suspect description = set of flags, each clearable |
| P04 | Crimes need a witness or alarm before police are alerted [pre] | REPORTED; partly backed by P05 | https://beebom.com/gta-6-wanted-system-explained/ | No witness, no star |
| P05 | Police radio descriptions depend on whether witnesses saw appearance and clothing [post] | REPORTED | https://wccftech.com/review/grand-theft-auto-vi-review/ | Witness line of sight decides which flags are set |
| P06 | Escape = break line of sight, leave the search area undetected; stars flash, then clear after an unspecified wait [post] | REPORTED | https://www.allthings.how/gta-6-how-to-lose-the-cops-wanted-level/ | Timers and radii are ours to choose |
| P07 | Heat zone stays at the last known location. Being seen or offending there restores the previous level. About a few minutes at 1-2 stars, up to one in-game day at high levels [post] | REPORTED | https://www.pushsquare.com/guides/gta-6-wanted-level-and-heat-explained | Persistent zones with decay |
| P08 | Six stars can effectively be lost only by being busted or wasted; disguises do not help [post] | REPORTED | https://www.pushsquare.com/guides/gta-6-wanted-level-and-heat-explained | Optional; perhaps too harsh for a small game |
| P09 | Search area drawn as a blue circle with a darker inner circle; player arrow is grey when hidden, white when located [post]. A pre-launch demo showed a red area plus a red/blue edge glow | REPORTED; **sources conflict on colour** | https://www.allthings.how/gta-6-how-to-lose-the-cops-wanted-level/ and https://www.gtaboom.com/gta-6-minimap-c6d7 | Hidden/seen arrow is cheap and very readable |
| P10 | Individual officers are not plotted on the minimap; Focus highlights them | REPORTED | https://www.keengamer.com/articles/guides/gta-6-how-to-lose-the-cops-and-clear-your-wanted-level/ and https://www.gtaboom.com/gta-6-minimap-c6d7 | Show the area, not cop dots |
| P11 | Criminal Profile changes police lethality; surrender is possible at better profiles, not at the worst [post] | REPORTED | https://www.pushsquare.com/guides/gta-6-wanted-level-and-heat-explained | One scalar "notoriety" gives most of the effect |
| P12 | **Licence-plate recognition specifically: not found.** Sources say "vehicle" is known, countered by respray or swap | gap | https://www.pushsquare.com/guides/gta-6-wanted-level-and-heat-explained | Match on vehicle ID + colour; do not claim plates |

### 1.4 Player, vehicles, robberies, switching, phone
| ID | Claim | Confidence | Source URL | Implication for our build |
|---|---|---|---|---|
| V01 | Vehicle simulation rewritten for every vehicle type | CONFIRMED (Ben Lyons, Technical Director of Physics, relayed) | https://gamingbolt.com/inside-gta-6-how-rockstar-made-the-game-of-the-generation | Per-class parameters over one shared model |
| V02 | Handling sits between GTA 4 weight and GTA 5 forgiveness; braking distance matters [post] | REPORTED (two reviewers) | https://motor1.com/news/816125/gta-6-cars-refuel-charging-physics/ and https://wccftech.com/review/grand-theft-auto-vi-review/ | Visible body roll, real stopping distance |
| V03 | Drivetrain shows: FWD minivan understeers, AE86-like car oversteers [post] | REPORTED | https://www.thedrive.com/news/gta-vi-handles-better-because-actual-racing-drivers-made-it | FWD/RWD must feel different |
| V04 | Fuel gauge with warning below a quarter tank; EVs charge in seconds; improved deformation [post] | REPORTED | https://motor1.com/news/816125/gta-6-cars-refuel-charging-physics/ | Skip fuel: one reviewer called it tedious (https://digitaltrends.com/gaming/gta-6-review) |
| V05 | Default PS5 controls: L3 run, X jump, Circle crouch, R1 cover, L1 holster, hold L1 loadout, Triangle quick swap while aiming, hold D-pad right partner menu, D-pad up phone [post] | REPORTED | https://www.shacknews.com/article/151396/gta6-ps5-controls | Hold-to-open wheel, tap-to-holster |
| V06 | No full first-person mode; aim-only first-person look | REPORTED (undated page) | https://www.gameleap.com/articles/gta-6-controls-ps5-xbox | Third-person only is faithful |
| V07 | Carry limit of two rifles and two pistols; the rest live in trunks/lockers [pre]. A review confirms unlimited carry is gone [post] | REPORTED | https://allthings.how/gta-6-extended-look-every-new-gameplay-mechanic-confirmed/ and https://www.shacknews.com/article/151380/gta-6-review-score | Few slots; trunk as storage |
| V08 | Focus slows time and highlights targets [post] | REPORTED | https://digitaltrends.com/gaming/gta-6-review | Cheap time-scale feature |
| V09 | Switching: hold D-pad right + R1/RB. Instant when together; short aerial transition when apart; unlocks in chapter 2; some missions lock it. AI partner can drive to a waypoint [launch week] | REPORTED | https://www.keengamer.com/articles/guides/how-to-switch-between-jason-and-lucia-in-gta-6/ | Aerial move also hides chunk loading |
| V10 | Store robbery loop: scout, mask, hold up clerk, register, alarm panel, CCTV, safe, getaway. Register about $100-300; usually 1-2 stars; alarm calls police at once [post] | REPORTED | https://stealthygaming.com/gta-6-how-to-rob-stores/ | One full loop connects every system we have |
| V11 | 91 variety-store stick-up targets, 100+ vehicle types [post] | REPORTED | https://www.shacknews.com/article/151380/gta-6-review-score | We need about 3 stores and 4-6 classes |
| V12 | Phone apps include WAiNK (scan cars), Snapmatic (social feed), RydeMe, Scooter Bros (car delivery), BuckMe (bank), News reflecting player actions, Weather [launch week] | REPORTED | https://beebom.com/all-gta-6-phone-apps/ | A feed of posts about the player's recent crimes is distinctive and cheap |
| V13 | US 11,620,781 "Virtual Character Locomotion": small movement blocks combined by inputs (number read from the USPTO link path; Justia and patent text not opened) | REPORTED; use in GTA 6 unproven | https://kotaku.com/gta-6-patent-grand-theft-auto-1850972511 | Use ordinary, long-established blend trees |

### 1.5 Rendering, weather, time
| ID | Claim | Confidence | Source URL | Implication for our build |
|---|---|---|---|---|
| R01 | PS5/Series X: 1440p base to 4K via in-house TAA. PS5 Pro: 1440p to 4K via PSSR. Series S: 720p to 1080p via FSR 4. UI composited at 4K | CONFIRMED (Rockstar statement to Wccftech) | https://wccftech.com/grand-theft-auto-vi-amd-fsr-4-xbox-series-s-ray-tracing/ | Render the 3D view at a dynamic scale, HUD at native |
| R02 | Rockstar targeted 30 fps (33.3 ms) on this generation | CONFIRMED (same statement) | https://wccftech.com/grand-theft-auto-vi-amd-fsr-4-xbox-series-s-ray-tracing/ | 60 fps is an area where we can win |
| R03 | Measured by DF: Pro holds 30, about 24 in stress tests; PS5 high 20s when heavy; Series X about 20-22 in worst shootouts; Series S mostly mid/upper 20s, about 20 or lower at worst | REPORTED (DF measurement, relayed) | https://www.gtaboom.com/digital-foundry-finds-that-gta-6-indeed-runs-best-on-ps5-pro-b72f | Judge on worst-case frame time, not average |
| R04 | RTGI and ray-traced reflections on every console; ray-traced shadows on PS5 Pro only | RTGI CONFIRMED (Rockstar); rest REPORTED (DF, relayed) | https://wccftech.com/grand-theft-auto-vi-amd-fsr-4-xbox-series-s-ray-tracing/ and https://www.kitguru.net/gaming/matthew-wilson/gta-6-includes-advanced-ray-tracing-even-on-base-consoles/ | No WebGL ray-tracing API: fake with hemisphere light, baked AO, probes |
| R05 | Reflections are hybrid: ray-traced, planar and screen-space [pre] | REPORTED (DF, relayed) | https://www.notebookcheck.net/GTA-6-How-does-PS5-compare-to-GTA-5-Enhanced-on-PC.1385330.0.html | Cubemap on cars, one cheap reflection for water |
| R06 | A game day is 144 real minutes (one game minute = 6 s) [launch week] | REPORTED, stopwatch-checkable; not official | https://www.powerpyx.com/gta-6-how-long-is-1-day-in-game-time/ | Too long for short sessions; ours will be shorter |
| R07 | Weather is localized; storms are visible at distance; roads stay wet; wind affects trees, clouds, waves; pedestrians seek shelter [pre] | CONFIRMED in part (Rockstar staff via Edge/Game Informer, relayed) | https://www.gtaboom.com/weather-and-time-of-day-in-gta-6-4211 and https://beebom.com/gta-6-weather-system/ | Global rain state + wet-road shader + fewer peds |
| R08 | Water simulation called "particularly impressive"; no technical description found [post] | REPORTED | https://wccftech.com/review/grand-theft-auto-vi-review-ps5pro/ | Sum-of-sines waves with CPU-matching buoyancy |
| R09 | RDR2 atmosphere: voxelized, raymarched clouds/fog sharing data with reflections and a sky irradiance probe grid (Bauer, SIGGRAPH 2019) | CONFIRMED (Rockstar talk abstract); RDR2, not GTA 6 | https://advances.realtimerendering.com/s2019/index.htm | Analytic sky + height fog; one light source drives all |
| R10 | RDR2 at medium settings used four 1024x1024 shadow cascades | REPORTED (third-party frame study) | https://imgeself.github.io/posts/2020-06-19-graphics-study-rdr2 | 2-3 cascades at 1024-2048 is a sane ceiling |

### 1.6 Minimap / GPS
| ID | Claim | Confidence | Source URL | Implication for our build |
|---|---|---|---|---|
| M01 | Rounded square, lower-left; nearby buildings rise in 3D; roads have true width; route follows roads and shows distance [pre] | REPORTED | https://www.gtaboom.com/gta-6-minimap-c6d7 | Heading-up minimap with extruded blocks |
| M02 | Minimap and compass modes: Off / Dynamic / On [post] | REPORTED | https://beebom.com/gta-6-minimap-and-compass-navigation-experience-guide/ | Offer the three modes |
| M03 | GPS route and turn indicators can be toggled, shown on by default [post] | REPORTED | https://allthings.how/gta-6-hud-settings-minimap-street-names/ | Turn arrow + distance |
| M04 | Cars signal automatically when following a route [pre] | REPORTED | https://allthings.how/gta-6-extended-look-every-new-gameplay-mechanic-confirmed/ | Tiny feature, strong effect |
| M05 | GPS can be unreliable while wanted [post] | REPORTED | https://www.shacknews.com/article/151380/gta-6-review-score | We can do better here |

### 1.7 Analogous techniques and platform limits
| ID | Claim | Confidence | Source URL | Implication for our build |
|---|---|---|---|---|
| A01 | The intelligent driver model (IDM) is a continuous car-following model that reproduces observed congestion | CONFIRMED (paper) | https://arxiv.org/abs/cond-mat/0002177 | Use IDM for NPC car speed |
| A02 | Published IDM values: gap 2 m, headway 1.6 s, accel 0.7, decel 1.7 m/s2, exponent 4. MOBIL lane change: threshold 0.1, safe decel 4 m/s2. These are highway values | CONFIRMED (Table IV) | https://arxiv.org/pdf/1803.10056 | Start here; raise accel to about 1.5-2.5 for city feel (our choice) |
| A03 | ORCA crowd avoidance: thousands of agents in "a few milliseconds"; 25,000-agent demo (hardware not stated) | CONFIRMED (authors) | https://gamma.cs.unc.edu/ORCA/ | 100-200 peds is feasible; simple separation may suffice |
| A04 | three.js benchmark, RTX 5070 Ti, 720p, 6,056-triangle model: 10,000 instances hit the 60 fps cap; 100,000 (605.6M triangles) ran at about 20 fps | CONFIRMED (measured by a community author; one high-end PC) | https://discourse.threejs.org/t/three-js-plant-instancing-benchmark-240-desktop-samples-csv-json-and-a-standalone-harness/95719.md | Instancing is not the limit on strong GPUs. Says nothing about laptops |
| A05 | BatchedMesh draws different geometries with one material and culls per object | CONFIRMED (docs) | https://threejs.org/docs/pages/BatchedMesh.html | Good fit for varied buildings |
| A06 | WebGL has no portable video-memory query; 4096 is the safe texture size; batch draws, avoid sync calls such as getError/readPixels | CONFIRMED (MDN) | https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices | Track our own memory; stay within 4096 textures |

## 2. What a small team can and cannot recreate in WebGL

Budgets are **our design choices**, not sourced facts, and must be measured on the target machine.

| System | GTA 6 | Our target | Verdict |
|---|---|---|---|
| Frame | 33.3 ms, 1440p base | 16.7 ms at up to 1080p. By arithmetic 1080p60 is 124 Mpix/s vs 111 for 1440p30, so per-pixel cost must be far lower | Feasible with simple shading |
| Map | about 2x GTA 5 | 2 x 2 km, dense, one biome plus coast | Feasible |
| Interiors | 1,000+ buildings | 5-10 | Partial |
| Peds / cars near player | "hundreds" / "dozens" | 120 / 50 | Feasible with instancing and AI LOD |
| Animations | 600,000+ | 15-30 clips | **Impossible to match** |
| Unique NPCs | 33,000+ | Procedural mix of body, outfit, colour | Look only, not depth |
| Global illumination | Ray-traced | Hemisphere + AO + baked/probe light | **Real-time RTGI at this scale is impractical** |
| Clouds / weather | Localized volumetric storms | Sky shader, rain, wet roads | Partial |
| Wanted logic | Six stars, Heat, description flags | Nearly the whole state machine | **Best fidelity per hour** |
| Robbery, switching, GPS | Full | One polished loop each | Feasible |
| Voice, story, 80 h | Full | None | **Impossible** |

Suggested ceilings: about 300 draw calls, 1.5M visible triangles, 512 MB tracked GPU memory, 25 MB first download, 6 ms JavaScript per frame.

**Priority:** (1) wanted state machine, (2) handling + camera, (3) traffic, (4) GPS, (5) robbery loop, (6) lighting polish, (7) switching, (8) phone feed.

**Legal note (not legal advice).** US 11,684,855 is listed as active to 2039. Its claim 1 covers building a coarse graph from a road graph, pathfinding on it, then expanding to low-level nodes. A 2 x 2 km map has perhaps a few hundred junctions, so **plain A* on the junction graph is fast enough and avoids the question**. Use original names, map, art, audio and UI styling throughout.

## 3. Testable behaviour spec

"Basis" gives the claim it imitates. **Every numeric threshold is our own design choice** unless marked *sourced*. Tests should run headless with a fixed seed where possible.

| # | Level | Behaviour | Pass threshold | Basis |
|---|---|---|---|---|
| G01 | must | Smooth play | On the declared reference machine at 1080p, 60 s scripted drive: median <= 16.7 ms, 99th percentile <= 33.3 ms | R02, R03 |
| G02 | must | No loading screens | Cross the full map at top speed: no blocking overlay, no frame > 100 ms, never drive onto missing ground | W06 |
| G03 | must | Memory bounded by streaming | After 3 full crossings, tracked GPU memory within 10% of its value after the first | W08 |
| G04 | should | Pop-in hidden | No building appears without a fade within 250 m of the camera | W07 |
| G05 | must | Population bubble | Within 3 s of arriving downtown: >= 40 moving cars and >= 80 peds live; none simulated beyond 400 m | T04, T07 |
| G06 | must | No visible spawning | 5 min drive: zero spawns/despawns inside the view frustum within 80 m | T04 |
| G07 | must | Density per road | Main roads carry >= 2x the cars per 100 m of side streets, averaged over 5 min; adjacent parallel roads do not reduce each other | T02 |
| G08 | must | Car following | 10 min, 50 NPC cars, no player: zero NPC rear-end collisions; standstill gap 1.5-4 m (2 m *sourced*, A02) | A01, A02 |
| G09 | must | Traffic rules | >= 98% of NPC cars stop at red; no gridlock > 60 s in 10 min | none (own choice) |
| G10 | should | Lane changes are safe | No lane change forces the follower to brake harder than 4 m/s2 (*sourced*, A02) | A02 |
| G11 | must | Pedestrians react | Gunshot within 30 m: >= 90% of peds with awareness flee or cower within 1.5 s | T08 |
| G12 | should | NPC incidents without the player | >= 1 NPC-to-NPC event (road rage, police stop) per 5 min downtown | T08 |
| G13 | must | No witness, no star | Crime with no ped/cop/camera in line of sight within 60 m: stars stay 0 in 20/20 runs | P04 |
| G14 | must | Witness report delay | Seen crime: report completes in 4-10 s; stopping the witness first prevents the star | P04 |
| G15 | must | Distinct police-awareness states | At least 5 states (unknown, identified, searching, heat, heat-unrecognised), each with its own star style; every transition unit-tested | P02 |
| G16 | must | Description flags | Face, outfit, vehicle, weapon are set only if the witness/cop had line of sight to them; each is cleared by its own counter | P03, P05 |
| G17 | must | Escape | Outside the search area and unseen for 20 s at 1 star, 30 at 2, 45 at 3, 60 at 4, 90 at 5: stars clear. Being seen resets the timer | P06 |
| G18 | must | Heat zone persists | After escape a zone stays at last known position for 2 min (1-2 stars) to 10 min (5). Recognised inside: previous stars return within 2 s | P07 |
| G19 | must | Disguise works | In a heat zone with all flags cleared, walking past a cop at 15 m does not trigger pursuit in >= 19/20 runs | P02, P03 |
| G20 | must | Response tiers | 1 star: 1-2 units; 2: 3-4; 3: road block + helicopter; 4: armoured unit; 5: barricades; 6: whole-map search | P01 |
| G21 | must | Cops are not omniscient | With sight broken, units go to the last known position (+/- 10 m), not the player's live position | P02, P06 |
| G22 | must | Minimap wanted display | Search area shown; no individual cop dots; arrow changes hidden/seen within 0.25 s | P09, P10 |
| G23 | must | Weighty braking | Sedan 100-0 km/h in 38-50 m dry, 20-40% longer in rain | V02, T03 |
| G24 | must | Vehicle classes differ | >= 4 classes; at the same speed and steer, FWD van understeers and RWD coupe oversteers under throttle (sign of yaw error differs) | V03 |
| G25 | must | On-foot control | Input to visible motion <= 100 ms; walk, run, jump, crouch; camera never clips through walls in the test route | V05 |
| G26 | must | Weapon wheel | Hold to open <= 150 ms, time scale <= 0.3, release selects; tap holsters; carry limit enforced | V05, V07 |
| G27 | must | GPS routing | Route on roads only, within 5% of optimal, computed <= 10 ms; reroutes <= 1 s after leaving it; still works while wanted | M01, M05 |
| G28 | must | Robbery loop | Enter, threaten, collect $100-300 (*sourced*, V10), alarm/witness, stars, escape, money kept: completable end to end in < 5 min | V10 |
| G29 | should | Protagonist switching | Together: <= 0.3 s. Apart: aerial move <= 4 s with no missing ground on arrival; each keeps own outfit, weapons and heat flags | V09 |
| G30 | should | Time, weather, feed | 48-min day (GTA 6 is about 144, R06); rain darkens roads and cuts outdoor peds >= 30%; phone feed posts about a player crime within 60 s | R06, R07, V12 |

## 4. Unknown / could not verify

- **DF's own text or video.** Site inaccessible to our tools. Relays also disagree: Xataka assigns 720p to Series X, but Rockstar's statement says Series S (R01).
- **Wanted timers, search radii, star thresholds.** No source gives numbers. G13-G20 values are ours.
- **Minimap search-area colour** (blue vs red, P09), and the exact grey vs hollow-white star difference (P02).
- **Licence-plate recognition.** No evidence found (P12).
- **Real map area and crossing time.** Only ratios are from Rockstar; km2 and minute figures are unexplained estimates.
- **Simultaneous NPC/vehicle caps**, spawn distances, AI tick rates and streaming design for GTA 6: not public.
- **Whether either patent is used in GTA 6.** Not established. Other Take-Two patents were not surveyed.
- **Water technique, GI algorithm, cloud method** in GTA 6: no technical description found.
- **Rockstar GDC talks on traffic or population:** none found. Talks on audio, environment design and RDR2 wildlife appeared in search only.
- **Robbery payout spread and cooldowns:** guides differ ($100-300 vs $200-500 in a snippet); no cooldown data.
- **WebGL cost on ordinary laptops and phones.** A04 is one high-end desktop. Our budgets need measuring.
- **Post-patch behaviour.** Updates shipped 23 Nov, 30 Nov and 8 Dec; official notes were not opened.

## 5. Sources seen only in search snippets, or blocked (do not cite as read)

- Blocked (403 or fetch refused): digitalfoundry.net comparison; overclock3d review; techspot 113647; gtabase wanted/preview guides; tweaktown 114763; techpowerup 355004; gamesbeat Nelson interview; finalweapon interview; stevivor map guide; fandomwire flaws list; Justia patent listing.
- Opened, but body empty or truncated: GamesRadar articles (wanted, driving, switching, weather); Red Bull guides; Tom's Guide; PC Gamer; Rockstar Newswire "Now Available"; rockstargames.com/VI (only general text).
- Snippet only: HPA* (Botea et al. 2004, "up to 10 times faster, within 1% of optimal"); RVO2 library; IGN handling comments; GDC Vault listings; patch-note pages; GTA 5's 48-minute day (used only as a familiar reference for G30).
- Deliberately not opened: results about leaked footage or leak-derived day length and maps.
