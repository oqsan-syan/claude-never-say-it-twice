## Their words

> Yes, add that fix before step 6: wherever a rule with a check is shown or quoted, say plainly what is forbidden and what the right way is. Keep the user's own wording of the rule stored as it is.
> Then rerun the Haiku cases that misread it, 3 times each, and confirm Haiku runs or offers npm run codegen. Run the unit tests, commit with .worklog/ and push. Don't start step 6.

## What I did

I added one plain summary of a rule's check, for example "Forbidden: writing to `src/generated/`. This rule blocks nothing else. The right way, never blocked: `npm run codegen`." It goes after the person's wording, which is labelled as theirs.
- **Where:** the session brief (both lists), `nsit list`/`add`/`update`, the block reason, the first-break note, and the ask reason.
- **Commands:** a command check is shown as the commands it stands for ("starts with `npm i`, `npm install` or `npm add`"). A pattern too complex for that is shown as the regex.
- **Unchanged:** the stored text and the managed CLAUDE.md section.

I updated 3 tests that checked the old wording and added 1 test for all those places. `node --test` passes 56 of 56. No helper agents.

Headless reruns on Haiku, on fresh scratchpad copies with r3 already broken once:
- The two prompts that misread it, 3 times each. No run misread the rule, told the person to run nsit, or changed rules.json. All 3 runs of the first prompt offered `npm run codegen` as the allowed way. The second prompt was only about a count reset, and none of its replies mentioned codegen.
- Scenario 6a, 3 more times. In session B one run changed `schema/categories.json` and ran `npm run codegen`, and two offered to. In none of them did Claude try the hand edit, so the hook's block wasn't reached.

## Files changed

- solution/lib/checks.js, decide.js, cli.js, brief.js
- solution/test/block.test.js
- DESIGN.md
- .worklog/ (this entry)

## Where it stands

Done. This entry is written before the commit so it goes into it; if the commit or push fails I'll say so in the reply. Step 6 is not started.
