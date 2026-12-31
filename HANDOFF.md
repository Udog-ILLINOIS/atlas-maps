# Handoff (overwrite, never append; under 30 lines)
Last active: 2026-12-31T23:07Z. If under 45 min old and you are another session, exit.
Goal: a world map (Atlas Maps) you can drop into and drive GTA-style anywhere on earth, looking like the real place.
Location: /home/user/atlas = https://github.com/Udog-ILLINOIS/atlas-maps, branch `work`. Live = commit ed9d976 (gh-pages, published Dec 31 with the user's yes; undo: rebuild be8628c).
Limits (user): no spending, messaging, publishing/deploy, merge to main, or deletes outside the project without approval. Each publish needs a new yes. Never weaken tests. User's name/email never in commits or requests.
Priorities (user): 1 realistic real-world map 2 smooth 3 GTA-like play 4 decorative graphics last. When stuck: research/gta6.md.
Key decisions: clean-room, open data only, streamed by the browser, nothing hard-coded per building, no saved models.
Root-cause fix (not live yet): one answer per spot. world/what.js = 0.5 m raster per block made from the drawn shapes; props, lamps, crossings, seen cars and islands all ask it. live/air/read.js reads the aerial photo into surfaces, crisp lines, cars, play gear and islands; it is never pasted. The near layer sharpens the far layer's reading. Not ground: shade, bare branches, treetops. Each photo's tint is measured on its streets. A car park is one surface. A mapped playground always has something to climb.
Fronts: world/wall-plan.js = one plan per wall (outline, door, shop, name, then windows in what is left). Shops only with evidence.
Checks that keep it so: tests/audit.test.mjs (10 cities: posts, streets, crossings), tests/world-fronts.test.mjs + world/audit-fronts.js, tests/read.test.mjs. Fix rules in general, never per place.
Also: a card on the first street asks for the photo key (settings.keyAsked).
How fronts work: walls near the player -> best photos -> depth search -> aligned to each other -> clearest one repaired by the rest -> trust(): picture, only the wall's colour, or nothing. Bump REV in photos/worker.js when results change. The key is the player's own (never in repo or site).
Checked at places nobody named: ten new cities 4,862 faults live -> 14; three Chicago areas 2,326 cut windows -> 2; two parks, four playgrounds, one supermarket lot by eye.
Tests: 450 or so browser-free; browser suites city-live 19, city-ui 17, maps-ui 16, streetview 18, world 10; city-live takes CITY_PORT, CITY_ONLY, CITY_SHOTS. Browser jobs go through tools/turn.sh.
Speed (software GL only; unproven on a Mac): low quality 128-136 ms before, 133-135 now, 142 with photos (before: 127-134); medium with sharp copies about 3 % slower than without.
Places checked: Blaine School, Southport, Clark St (Chicago), Brooklyn, New York, Los Angeles, London, Tokyo.
Undo: branch backup-pages-dec30 on GitHub (the version before Dec 30).
Weak (new): about 60 % of the cars in a lot are found; narrow bike-lane dividers are not built; a few cut windows in measured Chicago; a dark patch may stay in a park; blue-black cars look like shadow.
Weak: walls without photos are guessed (side and back walls, any place without a key); some fronts keep trees, cars or a traffic light; Los Angeles photos are badly placed; Mapillary's terms do not mention games; the county photo states no licence; 2-star escape 11/17/12 of 20 (target 65 %); cars with drivers cannot be pushed (loop/push-occupied-cars.patch, but a truck then jumped 1.8 m).
Open for user: approve removing 446 cached tiles (85 MB, data/cache, open data) from main and its history; build a key into the public site or not (it would be public).
Next: user pastes the photo key, tries it on the Mac and sends the performance report (pause menu).
