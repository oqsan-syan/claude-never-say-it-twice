## Their words

> OK, build it this way, including the second scenario 7 run with memory on.
> Two additions to the headless runs:
> 1.Run scenario 1 three times each on the default model and Haiku, and report how many passed.
> 2.Also try messages that must NOT be saved (a plain task, a one-off, a question), and report any that were saved.
> If Haiku misses the remark, tell me before adding the stronger nudge.
> When done, tell me how to check it myself, then commit with .worklog/ and push. Don't start step 5.

## What I did

I built step 4: the SessionStart and UserPromptSubmit hooks, the session brief, the managed CLAUDE.md section printed by nsit, and tests (36 of 36 pass, claude plugin validate passes with one warning about bin/). I noted the step 4 choices in DESIGN.md and added the memory-on pass to scenario 7 in test-scenarios.md. I did one smoke run of the must-not-save messages on Haiku, then started the full headless runs in the background. No helper agents.

## Files changed

- solution/lib/section.js, solution/lib/brief.js (new)
- solution/hooks/session-start.js, solution/hooks/user-prompt-submit.js (new)
- solution/hooks/hooks.json, solution/lib/cli.js
- solution/test/remember.test.js (new)
- DESIGN.md, test-scenarios.md
- .worklog/ (this entry)

## Where it stands

Not finished: waiting for the headless runs, then scenario 7, then commit and push. Step 5 is not started.
