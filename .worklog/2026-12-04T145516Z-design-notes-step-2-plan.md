## Their words

> Read @DESIGN.md , @test-scenarios.md  and the last entries in .worklog/.
> First add these to DESIGN.md under the steps they belong to:
> - Step 5: in "never edit X, run Y", only X is blocked, never Y.
> - Step 5: a blocked path must also not be writable through Bash (sed, redirects and similar).
> - Step 3: the secret filter must not hide harmless .env values such as PORT=3000.
> - Step 8: scenario 4 only counts if the first test run fails.
> Also note that scenarios run on a fresh copy, ../expense-tracker-run.
> Then explain your plan for step 2 in plain words and wait for my OK before building.

## What I did

I read DESIGN.md, test-scenarios.md and the last two work log entries. I added their four points under steps 3, 5 and 8, and a note about the fresh copy at the top of the steps. I also changed the try-plugin commands in steps 4 and 10 to use ../expense-tracker-run, so the document doesn't contradict the note.

I explained my plan for step 2 in the chat and proposed one change to the design: auto-allow only a single, safely quoted nsit command, not anything that starts with "nsit ". I used no helper agents and built nothing.

## Files changed

- DESIGN.md
- this entry

## Where it stands

Waiting for their OK on the step 2 plan. Nothing is committed or pushed.
