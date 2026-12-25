---
name: clean-room-loop
description: Rebuild the behaviour of a well-known product from public evidence only, as an original design, looping until a written checklist passes twice. Use when asked to "reverse engineer" or "clone" a product you have no source or licence for, or to continue the Atlas loop.
---
# Clean-room loop
Method adapted from Speedrun AI Labs' self-learning loop (MIT) and REA's evidence rules (MIT); rewritten for targets where we hold NO artifact.

1. **Gate.** Write down what we may look at. Public docs, papers, patents, reviews, measurements by others: yes. Binaries we have no right to analyse, leaks, private endpoints, ripped assets: no. If a tool needs an artifact we don't have (REA, Ghidra), say so and don't pretend it was used.
2. **Evidence.** `research/<target>.md`: claim, confidence (CONFIRMED / REPORTED / INFERRED), URL actually opened. Post-release evidence beats previews. Gaps are listed, never filled with guesses.
3. **Define done.** Turn evidence into numbered must/should behaviours with a threshold and a test. Mark which numbers come from a source and which are our choice.
4. **Contracts.** One file (`CONTRACTS.md`) fixes interfaces and file ownership before parallel work starts. One owner per path.
5. **Loop.** build → run `node tools/verify.mjs` → a reviewer who did not write the code tries to break it → gaps into `loop/` → fix worst first (blocks use > wrong result > cosmetic). A regression goes to the top.
6. **Stop** when every must passes in two consecutive full runs, or when the score has not moved in two rounds and the blocker is proven (see `prove-bottleneck`). "Not testable here" is its own state; never round it up to a pass.
7. **Learn.** Add each lesson as one imperative line to the skill it belongs to; fix wrong lines in place.
