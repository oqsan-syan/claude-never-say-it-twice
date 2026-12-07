**Their words:**

yes, commit and push, then go on with item 6

**What I did:**

- They switched the model to Sonnet with `/model sonnet` before this message.
- I committed the E4/E7/E8 fixes, their tests, the results and the work log entries, and pushed main the normal way: commit `2e92ff4`.
- Item 6:
  - Before claiming it in the README, I checked in a scratch clone that committed rules reach a teammate. The clone's session brief had the rule, the already-broken command was denied, the `test/` rule came up on reading a test, and `rules.json` held no paths from the first machine.
  - README: a new "Beyond the six jobs" section; end conditions and moved-file flags described as they work now; webhook URLs in the secrets line; new test results (170 unit tests, scenarios and secrets per model, the first-round failures and hand accepts still said); three more known limits.
  - DESIGN.md: noted that a `dir/**` path rule is the same as `dir/`.
  - STATUS.md: rewritten for today's state, with what is left in order.
- `./check`: all good. `node --test`: 170 of 170.
- Not committed: I will ask them first.

**Files changed:** README.md, DESIGN.md, STATUS.md, this entry.

**Where it stands:** Item 6 done, not committed. Left: their Part 13 (item 5), the demo script (item 7).
