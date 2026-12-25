---
name: prove-bottleneck
description: Decide with an experiment whether something is a bottleneck. Use before optimising, before giving up on a target, or whenever someone says "X is slow", "X is the limit" or "that is impossible".
---
# Prove the bottleneck
A suspect is only a bottleneck if removing it moves the number that matters.

1. Name the user-visible metric (frame CPU ms p95, time to interactive, query p95, MB downloaded) and its budget.
2. Measure the baseline: >= 3 runs, report the median and spread, write down machine and method.
3. Ablate: replace the suspect with a free version (no-op, precomputed, zero-size) and measure the SAME metric.
4. Verdict, in `loop/bottlenecks.md`:
   - **PROVEN**: ablation brings a missed budget within reach, or saves > 20% of the metric.
   - **DISPROVEN**: the budget is met with it in place, or ablation saves < 5%.
   - **MINOR**: in between.  **UNTESTABLE HERE**: say which hardware is needed. Never guess.
5. Only fix PROVEN ones. After the fix measure again and record before/after.

Traps: software GL (SwiftShader) says nothing about GPU speed; `performance.now()` is coarse in browsers; warm the JIT; a shared 4-core box adds noise, so re-run alone before accepting a number.
