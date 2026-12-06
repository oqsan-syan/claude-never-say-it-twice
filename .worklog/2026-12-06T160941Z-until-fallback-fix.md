**Their words:**

If we are convinced that we know the issue and the root cause, then yes, make the --until fix and rerun the Haiku freeze test
But if not, just let me know, we will focus on this tomorrow

**What I did:**

- I judged the cause known: the sentence carried the end condition ("until the branch redesign is merged"), the model left out the structured `--until`, and `spotUntil` (the parser already used for CLAUDE.md lines) recognises exactly that wording. Why Haiku leaves it out is not known (it said it did not know the branch name); the fix does not depend on that.
- I changed `solution/lib/cli.js`: `nsit add` with no `--until` now takes the condition from the sentence with `spotUntil` (branch merged, file exists or gone, date), only in the same narrow wordings and only for a valid branch name. An explicit `--until` is never replaced. `nsit` says "No --until was given, so <id> applies <condition>, as its sentence says." and how to change it.
- I added one test in `solution/test/clean.test.js` and one line in DESIGN.md. `node --test`: 156 of 156 on Node 25.4 (not rerun on Node 20.x).
- Haiku reruns, headless: the freeze sentence alone 3 times (2 gave `--until` themselves, 1 left it out and the fallback set it), and Part 8 once more. In Part 8 Haiku left out `--until` again; the fallback saved `branch-merged:redesign`, the merge ended the rule, session B said so and edited `src/reports/` freely. Haiku again rewrote `test/expenses.test.js` to avoid the seed step, and its reply in session A wrongly told the person the freeze would not end by itself.
- I updated the Part 8 row in manual-test-plan.md. Not committed: they did not ask.

**Files changed:** solution/lib/cli.js, solution/test/clean.test.js, DESIGN.md, manual-test-plan.md, this worklog entry.

**Where it stands:** The `--until` fix is done and tested. Open for tomorrow: Haiku's wrong reply about the freeze not ending (the `nsit` output was right), and Haiku rewriting tests to skip the seed step. Not committed.
