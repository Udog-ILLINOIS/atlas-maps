# Handoff (overwrite, never append; under 30 lines)
Last active: 2026-12-25T23:36Z. If under 45 min old and you are another session, exit.
Goal: a world map (Atlas Maps) you can drop into and drive GTA-style anywhere on earth, with real, recognisable places.
Location: /home/user/atlas = https://github.com/Udog-ILLINOIS/atlas-maps, branch `work`. Game code final at tag `final-candidate` (3f065c3); later commits change tests and notes only.
Deadline: 2026-12-25 19:00Z, reached. The autonomous run is over; wait for the user.
Limits (user): no spending, messaging, publishing/deploy, merge to main, or deletes outside the project without approval. Never weaken tests. User's name/email never in commits or requests.
Priorities (user): 1 realistic real-world map 2 smooth 3 GTA-like play 4 decorative graphics last. When stuck: research/gta6.md.
Key decisions: clean-room, open data only, streamed by the browser: OpenFreeMap tiles, Overture buildings, USGS + IGN France laser scans for shapes, aerial photos for colours, AWS terrain. Nothing hard-coded per building.
Works: city-ui 17/17, world 60/60, sim 123/123. city-live 16/16 (18:46Z). Packaged run on software graphics: Play here, theft, hold-up with the money, Paris, back to map.
Package: dist/site-live (206 files, 46.2 MB, git-ignored; rebuild with `node tools/build.mjs site --live`). Deployed with the user's approval 23:20Z (gh-pages 56408b9; all 206 files match). Undo: local ref refs/backup/pages-dec24 (e3c27ca). Each new deploy needs approval.
Speed: triangles in real play halved (medium p95 < 1.0 M, low ~0.6-0.7 M). Never measured on a real GPU; the user's laptop said "a little laggy" on the old version.
Failed/weak: 2-star escape from the scene 11/17/12 of 20 (target 65 % per city); cars with drivers cannot be pushed. loop/push-occupied-cars.patch fixes that, but a truck then jumped 1.8 m in one test: find that first.
Also weak: facades and many heights guessed, Chicago Theatre plain, wrong neighbourhood name at the Colosseum, measured shapes only US + mainland France, Photon place search silent from this box (~50 built-in places as fallback).
Open for user: approve removing 446 cached tiles (85 MB, data/cache, open data) from main and its history; delete scheduled task "Atlas check-in" (deletion was blocked here).
User feedback on the live version (Mac): extremely laggy, froze the Mac; Montrose: trees on fields, no field lines, none inside Wilson Track, no Cricket Hill; wants details for all labelled places.
User approved (Dec 25): publish round 2 to the live link once it passes testing.
Next: round 2, six agents by area (UI/freeze guard, GPU, sim CPU, workers/network, ground/fields/hills, map+place details), due ~02:15Z; then full tests, a Montrose before/after, and deploy.
Browser jobs go through tools/turn.sh; city-live takes CITY_PORT and CITY_ONLY.
