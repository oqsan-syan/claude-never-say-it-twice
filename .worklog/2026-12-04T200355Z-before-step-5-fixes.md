## Their words

> I ran the check: scenario 1 passed. nsit ran without asking
> Before step 5:
> 1. Strengthen the secret wording, so the rest of the remark is saved with [secret]. Re-run that test 3 times on Haiku.
> 2. Fix the unasked keyword scope as you proposed.
> 3. Don't let Claude say something is blocked until blocking works.
> 4. Add to DESIGN.md under step 5: checks must be as narrow as the rule (npm install/add, not npm test or npm run), tested on both models.
> 5. Add under step 7: don't change an existing CLAUDE.md line unless the new rule contradicts it.
> Commit with .worklog/ and push. Don't start step 5.

## What I did

I strengthened the secret wording in the session brief and the per-prompt reminder, made the brief show keyword-only rules with their topic, told Claude that nothing is blocked yet (brief, nsit output and help), and added their two notes to DESIGN.md. node --test passes 38 of 38. No helper agents.

Headless, on scratchpad copies (their ../expense-tracker-run was left alone), edits auto-accepted:
- Scenario 7 on Haiku, 3 times with memory off and 3 with memory on: all 18 secret remarks saved with [secret], recalled in session B, no value leaked, nothing in the memory folder.
- Scenario 1: default 3 of 3 and Haiku 3 of 3 by its written expected results. No reply claimed anything is blocked. One default run again changed the `npm run codegen` line.
- Must-not-save messages on Haiku, 3 times each: 0 of 9 saved.

I did not rerun scenario 7 on the default model. ./check has one FAIL (README, step 11).

## Files changed

- solution/lib/brief.js, solution/lib/cli.js
- solution/test/remember.test.js
- DESIGN.md
- .worklog/ (this entry)

## Where it stands

The five items are done. This entry is written before the commit so it goes into it; if the commit or push fails I'll say so in the reply. Step 5 is not started, as they asked.
