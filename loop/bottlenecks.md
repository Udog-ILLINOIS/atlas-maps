# Bottleneck register
Rule: a suspect is a bottleneck only if removing it moves the metric. Verdicts: PROVEN / MINOR / DISPROVEN / UNTESTABLE HERE.

| # | Suspect | Metric and budget | With it | Ablated / alternative | Verdict | Proof |
|---|---|---|---|---|---|---|
| B1 | "City-scale routing needs Google-size infrastructure" | car query p95 <= 10 ms | 0.17 ms Node, 0.2 ms browser | plain Dijkstra p95 27 ms, A* 27 ms | DISPROVEN for one user; the index matters only for many queries | bench/routing.mjs, routing-browser.mjs |
| B2 | "Live traffic invalidates the route index" | re-weight <= 1 s | 120 ms Node, 167 ms browser | n/a (full rebuild 65 s offline) | DISPROVEN with a customizable index | bench/routing.mjs |
| B3 | "Search over 230k places and addresses needs a server" | keystroke p95 <= 10 ms | 2.7 ms | n/a | DISPROVEN | bench/search.mjs |
