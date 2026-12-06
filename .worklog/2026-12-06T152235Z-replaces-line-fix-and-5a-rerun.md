**Their words:**

yes, make the fix and rerun 5a three times

**What I did:**

- I changed `solution/lib/decide.js` so that `nsit update <id> --replaces-line <n>` on a rule that has a check of its own no longer asks the person. Before, any `update` with `--replaces-line` or `--same-as-line` on a checked rule asked, even when the CLAUDE.md line had no check.
- My first version also dropped `--same-as-line`. Two existing tests failed (the C3 test "a hand-added line like a saved rule is asked about once" and the "line behind a check" test), because joining a line onto a checked rule is meant to ask. I put `--same-as-line` back, so only `--replaces-line` changed.
- A line behind a check still asks, for both flags. A checked rule's own `--reminder-only`, `--reset-count`, `--deny-*`, `--until` and `end` still ask.
- I added one test in `solution/test/clean.test.js`: a rule with a check, `--replaces-line` onto a plain line allows, `--same-as-line` and `--reminder-only` still ask. `node --test`: 154 of 154 pass (on Node 25.4 only this time; I did not rerun on 20.x).
- I changed one sentence in `DESIGN.md` (the list of changes that ask) to match.
- I ran scenario 5a three more times, headless, default model, edits accepted. All 3 passed. In all 3 Claude added a `jest` command check to the rule, which is the case that failed before. No ask or denial, the Jest line was replaced, 1 insertion and 1 deletion.
- I added the result to the 5a row of the results table in `manual-test-plan.md`.
- Not committed: they did not ask for it.

**Files changed:** solution/lib/decide.js, solution/test/clean.test.js, DESIGN.md, manual-test-plan.md, this worklog entry.

**Where it stands:** Done and tested, not committed. Not checked by a person: the real permission prompts. Not run: Haiku, Node 20.x for the new test.
