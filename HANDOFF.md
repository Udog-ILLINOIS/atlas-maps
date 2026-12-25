# Handoff (overwrite, never append; under 30 lines)
Last active: 2026-12-25T07:08Z. If under 45 min old and you are another session, exit.
Goal: one product: a world map (Atlas Maps) you can drop into and drive GTA-style anywhere on earth, with places recognisable.
Location: /home/user/atlas = https://github.com/Udog-ILLINOIS/atlas-maps ; work is saved on branch `work`.
Deadline: 2026-12-26 13:00 Central (19:00Z). Then: leave it working, brief honest report.
Limits (user): no spending, messaging people, publishing (no gh-pages deploy, no artifact update), no merge to main, no deletes outside the project, tests never weakened. User's name/email must never appear in commits or requests.
Priorities: 1 real building shapes (Wrigley must look like Wrigley, nothing hard-coded) 2 smooth frame rate on an ordinary laptop 3 buildings look like what they are 4 travel anywhere from inside the game 5 GTA play (police, theft, jobs).
Key decisions: clean-room, open data only. Live tiles = OpenFreeMap; buildings = Overture PMTiles; roofs = USGS laser scans (EPT), all streamed by the browser. Street photos dropped. Google 3D tiles rejected (terms, billing).
Works: live map + search + directions worldwide; Play here drives in Chicago (user ran it: "a little laggy", Wrigley was a box).
Failed/limits: this box has no GPU (2-3 fps), so real smoothness must be inferred from budgets (draws, triangles, JS tasks).
Next: get measured shapes into the game world, then performance, then fresh critique.
