# Bottleneck register
Rule: a suspect is a bottleneck only if removing it moves the metric. Verdicts: PROVEN / MINOR / DISPROVEN / UNTESTABLE HERE.

| # | Suspect | Metric and budget | With it | Ablated / alternative | Verdict | Proof |
|---|---|---|---|---|---|---|
| B1 | "City-scale routing needs Google-size infrastructure" | car query p95 <= 10 ms | 0.17 ms Node, 0.2 ms browser | plain Dijkstra p95 27 ms, A* 27 ms | DISPROVEN for one user; the index matters only for many queries | bench/routing.mjs, routing-browser.mjs |
| B2 | "Live traffic invalidates the route index" | re-weight <= 1 s | 120 ms Node, 167 ms browser | n/a (full rebuild 65 s offline) | DISPROVEN with a customizable index | bench/routing.mjs |
| B3 | "Search over 230k places and addresses needs a server" | keystroke p95 <= 10 ms | 2.7 ms | n/a | DISPROVEN | bench/search.mjs |
| B4 | "Hosting on a sandboxed page cannot run a full map engine" | real page loads | user confirmed the hosted map loads | n/a | DISPROVEN | user check, 2026-12-25 |
| B5 | Workers are essential for smooth panning | long tasks in scripted pan | 8 (longest 81 ms) | without workers 10 (116 ms) | MINOR for panning; boot 0.5 s vs 2.7 s (one run each) | bench/maps-frame.mjs |
| B6 | Label placement | map frame CPU p95 <= 16.7 ms | 10.0 ms (20.1 ms on a busier run) | labels off 5.3 ms | biggest single cost (47%), but budget met; re-measure on a quiet machine | bench/maps-frame.mjs |
| B7 | Our own build box (4 cores, load 15 with five teams) | time to finish | - | - | suspected; benches taken under load are not final | uptime |
| B8 | "A world map needs huge downloads or our own planet storage" | first drawn view <= 3 MB | 1.87 MB tiles + 0.14 MB app at Chicago z14; 11.8 MB after zooming all the way out to the planet | nothing stored by us | DISPROVEN | real page https://udog-illinois.github.io/atlas-maps/, headless Chromium, 2026-12-25 |
| B9 | "A moving map must fetch every zoom level it passes" | tiles for a flight Chicago to Tokyo; one fast zoom out | 13 tiles, 2.0 MB; 40 tiles, 5.7 MB | levels not skipped: 68 tiles, 11.1 MB; 51 tiles, 6.6 MB | DISPROVEN for flights (one run each); small gain on the wheel, whose count depends on frame rate | bench/world-loading.mjs |
| B10 | "Blank ground while zooming is the network's fault" | bare ground while a coarser tile is in memory <= 150 ms | 0 ms | before the fix up to 1,800 ms, same script | DISPROVEN: it was our bug (no stand-in was drawn for a tile still loading) | bench/world-loading.mjs, tests/world.test.mjs |
| B11 | Look-ahead (one ring and the level above) is needed for a smooth pan | bare ground, bytes | 164 tiles, 18.8 MB, 0 ms bare | off: 135 tiles, 15.8 MB, 0 ms bare | NOT SHOWN: costs 19% more bytes and this script sees no benefit; tiles came from disk with 60 ms delay, a slow network may differ | bench/world-loading.mjs |
| B12 | "Directions outside our own graph need a routing server" | Wrigley Field to Willis Tower by car, built from street tiles on the device | 2.3-3.0 s to build and route in Node at load 11, later trips there 1.0-1.6 s | before dropping sidewalks from the car graph and flat arrays: 4.5-7.0 s | DISPROVEN within 45 km; without workers (claude.ai copy) the page stalls meanwhile, 2.6-12.4 s seen at load 11-19 | apps/maps/localroute.js, tests/world.test.mjs |
