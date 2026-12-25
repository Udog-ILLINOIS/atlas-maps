# Handoff (overwrite, never append; under 30 lines)
Last active: 2026-12-25T14:06Z. If under 45 min old and you are another session, exit.
Goal: one product: a world map (Atlas Maps) you can drop into and drive GTA-style anywhere on earth, with places recognisable.
Location: /home/user/atlas = https://github.com/Udog-ILLINOIS/atlas-maps ; work is saved on branch `work`.
Deadline: 2026-12-25 13:00 Central (19:00Z). Then: leave it working, brief honest report.
Limits (user): no spending, messaging people, publishing (no gh-pages deploy, no artifact update), no merge to main, no deletes outside the project, tests never weakened. User's name/email must never appear in commits or requests.
Priorities (user): 1 the most realistic real-world map possible: measured building shapes (nothing hard-coded), real ground/roof colours, trees, terrain, streets, buildings that look like what they are 2 smooth frame rate 3 GTA-like play in free roam anywhere (audit list given to sim and UI agents) 4 travel anywhere in-game 5 decorative graphics last.
When stuck: go back to research/gta6.md (G01-G30) and the clean-room-loop skill: public evidence -> behaviour -> test. No leaks, binaries, Rockstar assets or names.
Key decisions: clean-room, open data only. Live tiles = OpenFreeMap; buildings = Overture PMTiles; roofs = USGS laser scans (EPT), ground/roof colour = USGS aerial photos, terrain = AWS terrarium, all streamed by the browser. Street photos dropped. Google 3D tiles rejected (terms, billing).
Works: live map + search + directions worldwide; Play here drives in Chicago (user ran it: "a little laggy", Wrigley was a box).
Failed/limits: this box has no GPU (2-3 fps), so real smoothness must be inferred from budgets (draws, triangles, JS tasks).
Done since: measured shapes (Wrigley, Willis, Mart right), roof/ground colour from photos, real trees, hills, street widths, places by type with real names; police arrive, crashes hurt, locked cars, weather, garage, cover in the sim (UI hookup under way). Map suites pass (maps-ui 16, world 9, engine 82).
Open for user at the end: approve deploy (dist/site-live needs shapes hosts in CSP + worker/wasm files) ; main's public history holds 446 cached map-tile files (85 MB, data/cache, open data, now untracked on work).
Next: F-to-exit sometimes ignored after closing the map (tests/city-live.test.mjs:42, UI agent); outside critic's list = generic faces at eye level (monuments/signs/identity: ground agent; ground/windows/colours/L: world agent; round towers, stadium stands: shapes agent; terrain vs bullets, stuck cars: sim agent). Then full suites on final code + packaged site check. Browser jobs via tools/turn.sh. New features stop 15:00Z. Last all-world-tests-green commit is tag good-1202 (local).
