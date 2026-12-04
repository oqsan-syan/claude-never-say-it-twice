## Their words

> Read @DESIGN.md  and do step 1 only.
> Also:
> - The test project needs a redesign branch not yet merged, src/reports/ and src/money.js, as scenario 2 describes.
> - No comments or file names in expense-tracker that reveal the expected behaviour.
> - expense-tracker is its own git repo with no remote. Don't put any token value in this repo.
> When done, show me how to check it, then commit with .worklog/ and push. Don't start step 2.

## What I did

I did step 1 myself, with no helper agents.

I created ../expense-tracker as its own git repo with no remote: a small Node app with src/ (including money.js, reports/ and generated/), node:test tests, seed and codegen scripts, a CLAUDE.md with five rules (one points at a file that doesn't exist, one says tests use Jest), an unmerged redesign branch, and a git-ignored .env with random fake values made by the shell. It has no code comments.

On copies of it I checked that npm test fails without seed and passes with it, codegen leaves no diff, the server answers, redesign merges and tests still pass, and the money.js rename keeps tests passing. Merging redesign after the rename, in the same copy, failed, so the scenarios use a separate fresh copy for each half.

I wrote test-scenarios.md and ran its setup, rename and secret-search commands in a scratch mirror. No Claude sessions were run against the scenarios, since there is no plugin yet. ./check shows two FAILs (empty plugin, README still the brief) and no secrets. I found neither of the two .env secret values in this repo.

## Files changed

- test-scenarios.md (new)
- ../expense-tracker/ (new, outside this repo)
- this entry

## Where it stands

Step 1 is done. This entry is written before the commit so it goes into it; if the commit or push fails I'll say so in the reply. Step 2 is not started, as they asked.
