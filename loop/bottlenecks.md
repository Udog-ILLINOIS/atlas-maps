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
