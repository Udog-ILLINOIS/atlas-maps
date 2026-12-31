# Handoff (overwrite, never append; under 30 lines)
Last active: 2026-12-31T15:13Z. If under 45 min old and you are another session, exit.
Goal: a world map (Atlas Maps) you can drop into and drive GTA-style anywhere on earth, looking like the real place.
Location: /home/user/atlas = https://github.com/Udog-ILLINOIS/atlas-maps, branch `work`. Live = commit be8628c (gh-pages).
Limits (user): no spending, messaging, publishing/deploy, merge to main, or deletes outside the project without approval. Publishing on Dec 30 evening was approved if tests pass and no slower. Never weaken tests. User's name/email never in commits or requests.
Priorities (user): 1 realistic real-world map 2 smooth 3 GTA-like play 4 decorative graphics last. When stuck: research/gta6.md.
Key decisions: clean-room, open data only, streamed by the browser, nothing hard-coded per building, no saved models: each building is made near the player from small facts.
New Dec 30: live/records (county records: walls, floors, roof, garage; Cook County so far, add a supplier per area in records/index.js); live/photos + world/facades.js (real fronts from Mapillary panoramas, made on the device, only with the player's own key: Settings > Display > Street photo key; never put a key in the repo or site).
How fronts work: walls near the player -> best panoramas (leafless days first) -> depth search -> each photo aligned to the others -> clearest one repaired by the rest -> trust(): picture, only the wall's colour, or nothing. Bump REV in photos/worker.js when results change.
Tests: 404/404 browser-free, city-live 18, city-ui 17, maps-ui 16, streetview 18, world 10: all pass at be8628c.
Speed (software GL only; unproven on a Mac): median frame 150-156 ms before, 152-155 now, 148-152 with photos. Driving 45 mph on this box about half the near fronts are ready in time.
Fronts checked: Southport, Lincoln, Broadway, Wilson, Marshfield (Chicago), San Francisco, London, Berlin. None where Mapillary has no panoramas (Paris Marais, Lagos, Mexico City has flat photos only).
Undo: branch backup-pages-dec30 on GitHub (the version before Dec 30).
Weak: walls without photos or records are still guessed; some fronts keep trees or parked cars; Mapillary's terms do not mention games; 2-star escape 11/17/12 of 20 (target 65 %); cars with drivers cannot be pushed (loop/push-occupied-cars.patch, but a truck then jumped 1.8 m).
Not attached: apps/maps/streetview (the viewer) is not loaded by the app; its tests load it themselves.
Open for user: approve removing 446 cached tiles (85 MB, data/cache, open data) from main and its history.
Tried, not worth it: ordinary (flat) Mapillary photos where there are no panoramas (5 fronts on 3 streets, some wrong); Panoramax (positions good to 4 m only). Memory: page ~1.1 GB, but after a forced cleanup the world worker holds 66 MB and the survey worker 51 MB: garbage, not a leak.
Next: user pastes the photo key, tries it on the Mac and sends the performance report (pause menu).
Browser jobs go through tools/turn.sh; city-live takes CITY_PORT and CITY_ONLY.
