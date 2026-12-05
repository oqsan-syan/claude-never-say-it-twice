## Their words

> OK to all four, with one change: leave "approval from" out of the safety net, since it means that person did decide. Add a test that "approval from Ana" keeps her name. Use your 8 sessions, not a full rerun of scenario 7. Move scenario 1 to the front of batch 3, one try per model. After the 8 runs, stop and report.

## What I did

I did this myself, with no helper agents.
- Fixed "who": new wording in the session instructions and nsit help, and a safety net in nsit add that drops a name only used after "ask", "tell", "check with" and the like. "Approval from" is not in it. Added tests, including "approval from Ana" keeping her name.
- node --test 135 of 135 on Node 25.4, 20.18.3 and 20.19.0. plugin validate passed with warnings. ./check has one FAIL, the README (step 11).
- Committed and pushed the fix (cdc5910).
- Ran the 8 sessions (16 turns): scenario 7 on the default model with memory on, 3 tries, and one Haiku try with memory off. All passed, no rerun. The default memory-on sessions did have memory on. No "who" was given, so the safety net was not exercised by a model.
- Recorded the results and the new batch order in test-scenarios.md. After writing this entry I commit and push test-scenarios.md and .worklog/.

## Files changed

- solution/lib/brief.js, solution/lib/cli.js, solution/test/remember.test.js, DESIGN.md (committed in cdc5910)
- test-scenarios.md
- .worklog/ (this entry; the plan entry went into cdc5910)
- outside the repo: ../nsit-step10/ (run script, ledger, raw outputs), ../expense-tracker-run (test copies)

## Where it stands

Done: scenario 7 is 3/3 on both models. Batch 3 not started; waiting for them.
