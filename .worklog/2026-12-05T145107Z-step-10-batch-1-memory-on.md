## Their words

> continue

## What I did

I did this myself, with no helper agents.
- Checked that their session in ../expense-tracker-run was closed and that its memory folder was empty.
- Moved their run folder to ../nsit-step10/saved-run-2026-12-05T144910Z instead of deleting it.
- Ran the memory-on half of batch 1: scenario 7 on Haiku, 3 tries (6 sessions, 12 turns). All passed, no rerun. Claude wrote nothing to memory in any try, so nothing was there to clear; my script only clears expense-tracker-run's memory folder.
- Noted that the saved "who" was wrong in some tries (Ana, or "release bot"). I changed no code.
- Recorded the results in test-scenarios.md. After writing this entry I commit and push test-scenarios.md and .worklog/.

## Files changed

- test-scenarios.md
- .worklog/ (this entry)
- outside the repo: ../nsit-step10/ (ledger, raw outputs, their saved run folder), ../expense-tracker-run (replaced by test copies)

## Where it stands

Batch 1 done: scenario 7 is 3/3 on Haiku. Batch 2 (scenario 7, default model) not started; waiting for them.
