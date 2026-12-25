---
name: atlas-verify
description: Run and read the Atlas acceptance suite (30 map + 30 game behaviours), benches and screenshots. Use before claiming anything in this repo works, and after every change.
---
# Verify
- `node tools/verify.mjs` runs every test, maps test titles beginning with an ID (M01, G07...) to the checklist, and writes `loop/scoreboard.md`. An ID without a test counts as MISSING, not as a pass.
- `node bench/<name>.mjs` prints numbers; run benches alone on the machine.
- Then look: take fresh screenshots and open them. A green suite with an ugly or confusing screen is a fail.
