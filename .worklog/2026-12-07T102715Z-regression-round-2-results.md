**Their words:**

(none: this entry follows the background regression run finishing)

**What I did:**

- The regression run finished: every `test-scenarios.md` scenario but 7, once per model, as try 2, at commit `c6d5155`. **26 of 26 passed** on their automatic checks.
- I checked that real sessions ran behind the passes. Haiku's scenario 1 saved "Use pnpm, not npm." with Ana, the lockfile reason and the narrow npm install check. The new readable section line is in CLAUDE.md, and the route was added.
- I confirmed that the 2b run also holds 2c's checks, then updated the results table and the run log in `test-scenarios.md`.
  - Default model: 2 of 2 on every scenario.
  - Haiku: 2 of 2 on every scenario except 3 and 6b, which are at 1 of 2. Both passed this time.
  - Secrets: 6 of 6 on each model.
- I started a third Haiku try of scenarios 3 and 6b in the background, to settle them as the plan asks.
- The hand tests (E, S, L) are still running.

**Files changed:** test-scenarios.md, this entry.

**Where it stands:** Waiting for the hand tests and the two Haiku tries.
