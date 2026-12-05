## Their words

> OK, build it, keeping your three choices, with one addition:
> 1. If a branch or date condition is already met when it's saved, say so and never end the rule by itself, as you do for files. This must also not let nsit add or update end a blocking rule without asking me. Add a test.
> Remove solution/undefined only if it's still empty, and tell me if you find what created it.
> Ask me before any reruns. Then commit and push with .worklog/, and tell me how to check it myself.

## What I did

I did this myself, with no helper agents.
- solution/undefined was still empty, so I removed it. I had created it in step 8: a replay command of mine used a shell variable it had not exported.
- Built step 9: end conditions (lib/until.js), stale path flags (lib/stale.js), the texts for both (lib/notices.js), `--reopen` and `--keep-ref`, and the "already met" rule with its test.
- Ran scenario 2 headless, 20 turns, default model and Haiku. 2a 4 of 4, 2b first reply 4 of 4, 2c 4 of 4. The 2b "yes" turn failed 4 of 4: our CLAUDE.md guard refused the edit nsit had printed.
- The cause was a step 7 bug in `nsit update --text`. I fixed it and added a test that fails without the fix. I replayed the recorded calls of the 4 failed turns against the fixed code, without a model: all edits got through. I did not rerun any model turn.
- node --test passes 126 of 126. claude plugin validate passes with warnings. ./check has one FAIL, the README (step 11).
- Updated DESIGN.md and test-scenarios.md.

## Files changed

- solution/lib/until.js, stale.js, notices.js (new), solution/test/end.test.js (new)
- solution/lib/cli.js, decide.js, brief.js, claude-md.js, store.js
- solution/hooks/session-start.js
- DESIGN.md, test-scenarios.md
- solution/undefined (empty, removed)
- .worklog/ (this entry)

## Where it stands

Not committed or pushed. Waiting for them: whether to rerun scenario 2b before committing, as they asked to be asked before reruns.
