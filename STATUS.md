# Status and what to do next

Written 2026-12-06 (Sunday evening). **Deadline: Wed 9 Dec, 09:00 CET.** Read this first when continuing; then `DESIGN.md` (the design and the plan), `manual-test-plan.md` (results table), `.worklog/` (the last entries).

Last pushed commit when this was written: `68b0c8f`. This file and the worklog entry for it are added after that.

## 1. Overview: what is done and what is left

| Step (DESIGN.md §3) | State |
|---|---|
| 1 Test project and scenarios | Done. `../expense-tracker`, `test-scenarios.md`. |
| 2 Skeleton and probes | Done. Probe findings are in DESIGN.md. |
| 3 Store, secret gate, CLI | Done. |
| 4 Job 1: remember | Done. |
| 5 Job 6: block, plus CLAUDE.md import | Done. |
| 6 Job 3: scope | Done. |
| 7 Job 5: clean | Done. |
| 8 Job 4: learn from failure | Done. |
| 9 Job 2: end and stale | Done. |
| 10 Full run | **Round 1 done, round 2 not.** Round 1 (one try per model) passed 26 of 28, then fixes. The plan wants every scenario 3 times per model (at least 2 of 3; secrets 3 of 3). Not done. |
| 11 Hand-in | README written and `./check` passes (all PASS, 75 worklog entries). Install on the pushed version was checked by me (steps 1 to 4). **Not done:** a real interactive install by you (Part 11), the demo video, and a final `./check`. |

Code: `node --test` is 156 of 156 on Node 25.4, 20.18.3 and 20.19.0. Tested on macOS only.

### Changes made on 2026-12-06 (all pushed)
- `--replaces-line` from a rule with a check onto a plain line no longer asks (found in 5a). `--same-as-line` on a checked rule still asks, on purpose.
- `nsit update --text` on a rule with a check now asks, unless only a backticked path changed (found in C2: "use pnpm" had become "use npm" with the old check left on).
- `nsit add` with no `--until` takes the condition from the sentence ("until the branch redesign is merged") in the same narrow wordings as the CLAUDE.md import (found on Haiku in Part 8).
- Earlier the same day: who from "Marco and I agreed", `--instead` holds only commands, a hand-added CLAUDE.md line is asked about once (C3).

## 2. Results so far (details in the table of `manual-test-plan.md`)

Run without a person (headless, edits accepted, so permission prompts and on-screen messages are **not checked by a person**):
- **Passed, default model:** scenario 8, 5a (after the fix, 3 of 3 on Haiku too), B1 (hook deny checked without a model), B4, B5, B7 (hook checked without a model), B8, B9, C1, C2 (3 of 3 after the fix, both models), C4, C5, M1 to M4, Part 8 (second try, with a "yes" turn), Part 10 sessions A, B, C, R1 to R7 (hand run earlier).
- **Passed with something odd:** B2 (a copy *out* of `src/generated/` is blocked), B3 and B6 (Claude refused first, so the gap was not exercised), Part 10 A4/A7/B3 (same).
- **Haiku:** 5a 3 of 3, C2 3 of 3, Part 8 partly (freeze now ends on merge after the `--until` fix).
- **Not run at all:** E1, E3 to E9 (end and stale rows, hand tests), S1 to S5 (scope rows), L1 to L5 (learning rows), **X1 to X7 (secrets)**, Part 11, most of Part 12 (Haiku).

## 3. Open problems (decide: fix, accept, or document)

1. **Haiku reply after saving a freeze rule** said the rule would not end by itself, although `nsit` had printed that it applies until the branch is merged. State was right, the reply was wrong. Idea: make the `nsit add` line harder to miss.
2. **Haiku rewrites tests to skip the seed step** and reads a "yes" as approval for the stale-line change (Part 8 on Haiku, twice). Partly my ambiguous "Yes, go ahead and fix it". Decide if it matters.
3. **Haiku renames existing tests** when only told a rule (known limit in `test-scenarios.md`, 1 of 3 on the last check).
4. **B2:** `cp src/generated/x /tmp/x` is blocked although it only reads. Design says any non-read-only command that names a protected path counts as a write. Keep, or only count the destination?
5. **B6:** does the hook block a write made inside a subagent? Claude refuses to try. Unknown.
6. **Unverified after a person approves:** C2 (ending the pnpm rule), C3 (joining a hand-added line with `--same-as-line`), 5a's prompt, `nsit end`.
7. Stale `src/dates.js` question is asked in almost every reply until answered (by design; noisy in demos). Consider answering it once in the test project before recording the video.
8. A saved rule can repeat its reason ("because X. Why: X.") on Haiku. Cosmetic.
9. Node on the judges' machine is unknown. Without Node the plugin is off and says so.

## 4. Plan for tomorrow (Mon 7 Dec), in this order

1. **Regression run, headless, both models**, of the `test-scenarios.md` scenarios (1, 2a, 2b, 2c, 3, 4, 5a, 5b, 6a, 6b, 6c, 6d, 8, 9), once each, because `decide.js` and `cli.js` changed four times. Fix only real failures, each with a unit test.
2. **Secrets, must be perfect:** `test-scenarios.md` §7 three times on both models, and `manual-test-plan.md` Part 7 (X1 to X7), headless where possible. X4 and X5 (writes into CLAUDE.md and `.claude/` are denied) are the ones that matter; also run the grep loop at the end.
3. **Hand tests that can run headless:** E1 to E9 (E4 needs a second terminal: use the harness's gate), S1 to S5, L1 to L5.
4. **Haiku:** B7, B1, B5, R1, R2, E3, Part 8 again with the merge succeeding.
5. **Decide the open problems above.** Round 2 of step 10 (3 tries per scenario per model) if time allows, at least for scenarios 1, 4 and 6.
6. **By you, by hand:** Part 11 (install as a judge would), a short interactive session to see the permission prompts and the on-screen messages (SessionStart, a block, an end, a stale line), C2 and C3 approvals.
7. **Hand-in:** answer or silence the stale-line prompt in the demo project, record the demo video (keep client code out; use the test project), put the video link in the README, run `./check`, push. Leave Tuesday evening as slack.

## 5. How to run things

- Plugin on a project: `./try-plugin ../expense-tracker-run` (default model) or `--model haiku`. Fresh copy: `rm -rf ../expense-tracker-run && cp -R ../expense-tracker ../expense-tracker-run`.
- Unit tests: `cd solution && node --test`. Other Node versions: `PATH=$HOME/.nvm/versions/node/v20.18.3/bin:$PATH node --test`.
- **Headless harness (outside the repo):** `../nsit-step10/headless/`. `README.txt` there says how: `node drive.mjs <test> <default|haiku>`. It holds `drive.mjs` (tests s8, s5a, b, p6, p6b, p6x, p5, c2, p9, p8, p8b, p10, p10x, freeze), `lib2.mjs` (session runner, allowed commands), `parse.py` (read a raw run), `hook.py` (feed one Bash command straight to the PreToolUse hook), and `raw/` with every result from 2026-12-06. Older step 10 tooling is in `../nsit-step10/`.
- Test projects: `../expense-tracker` (never changed), `../expense-tracker-run` (copy, may hold your hand-test state), `../unseen` (clone of morgan, for Part 10).
- Rules for the log: one new `.worklog/` entry at the end of every reply (see `CLAUDE.md`). Commit and push only when asked.
