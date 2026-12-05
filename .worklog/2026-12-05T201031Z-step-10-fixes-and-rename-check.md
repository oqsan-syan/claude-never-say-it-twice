## Their words

> Build fixes 1 to 4. Leave 5, 6 and 7.
> Also: propose a stale-line fix once per session, not in every reply. If that is more than a small change, don't build it; tell me why.
> Run the unit tests, then commit and push without asking again. Then run session A of scenario 3 three times on Haiku, and stop and report. Don't start round 2 yet.

## What I did

I did this myself, with no helper agents.
- Built fixes 1 to 4: the "don't change existing code" sentence in the per-message reminder and last in nsit add output; the block message asks for the reason; the stale notice asks for the missing name; a rule not broken yet is described as not blocked yet.
- The once-per-session change was small (one sentence in the stale notice), so I built it.
- Added unit tests, and updated one that expected the old wording. node --test 140 of 140 on Node 25.4, 20.18.3 and 20.19.0. plugin validate passed with warnings. ./check has one FAIL, the README (step 11).
- Committed and pushed the code and DESIGN.md (9d5d0c5).
- Ran session A of scenario 3 three times on Haiku: 1 passed, 2 failed (the tests were renamed again). No rerun. Did not start round 2.
- Recorded the result in test-scenarios.md. After writing this entry I commit and push test-scenarios.md and .worklog/.

## Files changed

- solution/lib/brief.js, cli.js, decide.js, notices.js
- solution/test/remember.test.js, block.test.js, end.test.js
- DESIGN.md, test-scenarios.md
- .worklog/ (this entry)
- outside the repo: ../nsit-step10/ (runner, ledger, raw outputs, work copy)

## Where it stands

Fixes built and pushed. The renaming is not fixed. Waiting for them before any more changes or runs.
