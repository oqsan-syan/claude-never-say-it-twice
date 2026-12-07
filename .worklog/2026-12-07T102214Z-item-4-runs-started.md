**Their words:**

yes, commit and push, then go on with item 4

**What I did:**

- I committed the webhook fix, its test and the secrets results, and pushed main the normal way: commit `c6d5155`.
- Item 4, regression: the step 10 scripts (`run.mjs`, `b4`–`b8.mjs`, outside the repo) all used one work folder. I made the folder come from an environment variable so the two models can run side by side. I started every `test-scenarios.md` scenario except 7 (1, 2a, 2b with 2c, 3, 4, 5a, 5b, 6a, 6b, 6c, 6d, 8, 9) as try 2 on both models, in the background.
- Item 4, hand tests: I wrote `../nsit-step10/headless/hand.mjs`. It runs E1–E9, S1–S5 and L1–L4 from `manual-test-plan.md` headless. For each turn it records which rule text reached Claude, the tool calls, denials, replies, on-screen plugin messages and the saved rules. E4 merges the branch while its session is open, between two turns. L5 is left out: it needs `curl` and a background server. I started them in the background on the default model, plus E3, S1 and L1 on Haiku.
- For item 5 (theirs, this afternoon), I added Part 13 to `manual-test-plan.md`, with a results row. It is eight interactive checks of what only a person can see: the install from GitHub, the prompt on the CLAUDE.md edit and its absence on `nsit`, a first break and then a block, approving the end of a blocking rule, declining an edit of rules.json, the message when a rule ends during a session, and joining a hand-added CLAUDE.md line.
- Not committed: nothing in the plugin changed in this step, and the runs are still going.

**Files changed:** manual-test-plan.md, this entry. Outside the repo: `../nsit-step10/` scripts (`run.mjs`, `b4`–`b8.mjs` take `NSIT_WORK`; new `regress-run.sh`, `headless/hand.mjs`, `headless/hand-run.sh`).

**Where it stands:** Both batches running in the background. Next: read the results, fix real failures with a unit test, and record them.
