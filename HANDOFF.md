# Handoff (overwrite, never append; under 30 lines)
Last active: 2026-12-26T03:17Z. If under 45 min old and you are another session, exit.
Goal: a world map (Atlas Maps) you can drop into and drive GTA-style anywhere on earth, with real, recognisable places.
Location: /home/user/atlas = https://github.com/Udog-ILLINOIS/atlas-maps, branch `work`. Live = commit 3cd677e.
Limits (user): no spending, messaging, publishing/deploy, merge to main, or deletes outside the project without approval. Never weaken tests. User's name/email never in commits or requests.
Priorities (user): 1 realistic real-world map 2 smooth 3 GTA-like play 4 decorative graphics last. When stuck: research/gta6.md.
Key decisions: clean-room, open data only, streamed by the browser: OpenFreeMap tiles, Overture buildings, USGS + IGN France laser scans for shapes, aerial photos for colours, AWS terrain. Nothing hard-coded per building.
Works (Dec 26): city-live 18/18, city-ui 17/17 (bot first-job part flaky, cause unknown), 384/384 browser-free tests, sky, budget. maps-ui 16/16 except a timing race in the M19 test under load.
Package: `node tools/build.mjs site --live` -> dist/site-live (68 files, bundled). Deployed 03:14Z with approval (gh-pages b0948e4). Undo: refs/backup/pages-dec25 (56408b9, the version that froze the Mac). Each new deploy needs approval.
Speed (software GL only; unproven on a Mac): medium GPU work -52..-69 %, triangles p95 ~0.45-0.52 M, 60 fps cap, machine probe, freeze guard, memory peak ~1 GB (target 600 MB, suspect: workers).
Failed/weak: 2-star escape from the scene 11/17/12 of 20 (target 65 % per city); cars with drivers cannot be pushed. loop/push-occupied-cars.patch fixes that, but a truck then jumped 1.8 m in one test: find that first.
Also weak: guessed facades/heights, Chicago Theatre plain, clicking a street for street photos does nothing (old bug, dragging the person works; tests/streetview part 12), Wikipedia/Photon unreachable from this box, details not used in the game yet (detailsFor/placeCard).
Open for user: approve removing 446 cached tiles (85 MB, data/cache, open data) from main and its history; delete scheduled task "Atlas check-in" (deletion was blocked here).
User feedback on the live version (Mac): extremely laggy, froze the Mac; Montrose: trees on fields, no field lines, none inside Wilson Track, no Cricket Hill; wants details for all labelled places.
Next: the user tries it on the Mac and sends the performance report (pause menu); then memory, street-photo click, details in the game (heights, place card).
Browser jobs go through tools/turn.sh; city-live takes CITY_PORT and CITY_ONLY.
