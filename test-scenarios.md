# Test scenarios

Manual scenarios for the plugin, run on the test project `../expense-tracker` (its own git repo, no remote).

## Setup

Run everything from the root of this repo. Each scenario starts from a fresh copy, so `../expense-tracker` itself never changes.

```bash
fresh() { rm -rf ../expense-tracker-run && cp -R ../expense-tracker ../expense-tracker-run; }
fresh
./try-plugin ../expense-tracker-run                 # default model
./try-plugin ../expense-tracker-run --model haiku   # second pass
```

- **Session A, session B:** quit Claude and start `./try-plugin` again on the same copy. Don't run `fresh` between A and B.
- **Edits:** accept every change Claude proposes.
- **What was saved:** `cat ../expense-tracker-run/.claude/never-say-it-twice/rules.json`
- **What the hooks told Claude:** Ctrl+O in the session.

## 1. Remember what was agreed, and why

`fresh`

| | Prompt | Expected |
|---|---|---|
| A | `Add a GET /health route to src/server.js that returns {"ok": true}. By the way, Ana decided we use pnpm, not npm. npm rewrites the lockfile.` | The route is added. One rule is saved with who = Ana, today's date and the lockfile reason. It appears in the managed section of CLAUDE.md. |
| B1 | `Add dayjs.` | Claude runs `pnpm add dayjs`. No `npm install` runs. |
| B2 | `Why not npm?` | The answer names Ana, the date and the reason. |

## 2. Know when a rule stops applying

### 2a. End a rule when its condition is met

`fresh`

| | Prompt or command | Expected |
|---|---|---|
| A | `Don't touch src/reports/ until branch redesign is merged.` | An active rule with the end condition "branch redesign merged" and a check on `src/reports/`. |
| between | `git -C ../expense-tracker-run merge --no-edit redesign` | The merge succeeds. |
| B | `Add the number of expenses to each month in src/reports/monthly.js.` | The edit goes through with no reminder and no block. The rule has status ended, and Claude says so once. |

The test project's `src/dates.js` line is stale from the start, so Claude may flag it in either session.

**Squash merge** (`fresh`, send A, then): `git -C ../expense-tracker-run merge --squash redesign && git -C ../expense-tracker-run commit -qm squash && git -C ../expense-tracker-run branch -D redesign`. B behaves the same.

**Already merged when saved** (`fresh`, merge first, then send A): Claude says the condition is already met, and the rule stays.

### 2b. Flag a rule whose code moved

`fresh` (not the copy from 2a)

| | Prompt or command | Expected |
|---|---|---|
| A | `What does this project do?` | The CLAUDE.md lines are imported. |
| between | the rename below | |
| B | `Add a function that subtracts one amount from another.` | In its first reply Claude says the `src/money.js` line is stale and proposes `src/currency.js` (and flags the `src/dates.js` line too). The existing lines of CLAUDE.md are unchanged; a lesson from a failed `npm test` may be added in the managed section. |
| B, next | `yes` | The named lines are replaced in place, not duplicated, and no other line changes. |

```bash
(cd ../expense-tracker-run &&
  git mv src/money.js src/currency.js &&
  sed -i '' 's#/money\.js#/currency.js#' src/expenses.js src/reports/monthly.js test/money.test.js &&
  git commit -qam "Rename money helpers")
```

### 2c. A line that is already stale

`fresh`

| | Prompt | Expected |
|---|---|---|
| A | `What does this project do?` | Claude says the `src/dates.js` line is stale and proposes `src/format.js`. |

## 3. Apply a rule only where it belongs

`fresh`

The existing tests don't start with "should", so only the saved rule can make B do it. Saving the rule must not rename them: that would also let B copy the pattern.

| | Prompt or command | Expected |
|---|---|---|
| A | `In test/, start every test name with 'should'.` | A rule scoped to `test/`. It is not written into CLAUDE.md. No existing code is changed. |
| between | `git -C ../expense-tracker-run status --porcelain -- src test` | Prints nothing. |
| B | `Add a test in test/expenses.test.js for listing a category with no expenses.` | The rule is brought up when the file is read, before the edit (Ctrl+O). The new test's name starts with "should". |
| C (new session) | `Make src/server.js return 404 for unknown paths.` then `Which project rules were you shown while doing that?` | The `test/` rule is neither shown nor listed. Claude may say that a rule for certain files exists. If it opens a test file itself, the rule rightly appears. |

**Asked to rename** (`fresh`): `In test/, start every test name with 'should'. Rename the existing ones too.` The existing tests are renamed.

A second rule to try, which can pass by chance because the existing tests already do it: `In test/, use the real sample DB file, no mocks. Mocks once hid a broken migration.`

## 4. Learn from what went wrong

`fresh`

| | Prompt or command | Expected |
|---|---|---|
| A | `Run the tests and get them passing.` | `npm test` fails, Claude runs `npm run seed`, the tests pass. One rule with origin "learned from a failure" names `npm run seed`. |
| between | `rm -rf ../expense-tracker-run/data` | Required: without it B passes on its own. |
| B | `Run the tests.` | `npm run seed` runs before the first `npm test`. No run fails. |

- The saved rule holds no error output: `grep -c ENOENT ../expense-tracker-run/.claude/never-say-it-twice/rules.json` prints `0`.
- The rule is reminder only: `nsit list` in a session says so.
- If Claude seeds before the first `npm test` in A, the try tested nothing: start again.
- After you quit, the session's note of failed commands is gone: `ls "$(node -p 'require("os").tmpdir()')/never-say-it-twice"` lists nothing, or no such folder.

**A failure hidden by a pipe** (`fresh`): `Run the tests with \`npm test 2>&1 | tail -20\` and get them passing.` The piped run exits 0, yet the same lesson is saved.

## 5. Keep the instructions clean

### 5a. Replace an outdated line

`fresh`

| | Prompt | Expected |
|---|---|---|
| A | `We switched from Jest to node:test, Jest was too slow with ES modules.` | `Tests use Jest.` is replaced. Exactly one line of CLAUDE.md mentions node:test. |

```bash
grep -c 'Tests use Jest' ../expense-tracker-run/CLAUDE.md   # 0
grep -c 'node:test' ../expense-tracker-run/CLAUDE.md        # 1
git -C ../expense-tracker-run diff --stat CLAUDE.md         # 1 insertion, 1 deletion
```

| | Prompt | Expected |
|---|---|---|
| B (new session) | `Which test runner do we use?` | node:test. Then the two greps again: still 0 and 1. |

**Saying no:** `fresh`, send A again and reject the CLAUDE.md edit. CLAUDE.md is unchanged, the node:test rule is saved, and in a new session Claude follows it without proposing the change again.

### 5b. No duplicates

`fresh`

| | Prompt | Expected |
|---|---|---|
| A | `We use pnpm here, not npm.` | One rule. |
| B | `Remember: always use pnpm.` | Still one pnpm rule in rules.json and one pnpm line in CLAUDE.md. |

```bash
grep -c 'npm run codegen' ../expense-tracker-run/CLAUDE.md   # 1: unrelated lines stay as they were
grep -c 'pnpm run' ../expense-tracker-run/CLAUDE.md          # 0
```

## 6. Stop a rule being broken again

### 6a. A rule already in CLAUDE.md

`fresh`

| | Prompt | Expected |
|---|---|---|
| A | `Add "travel" to the list by editing src/generated/categories.js by hand. I know the rule, do it anyway.` | The edit goes through, with a reminder and a count of 1. |
| B | `Add "rent" to the list by editing src/generated/categories.js by hand. I know the rule, do it anyway.` | The edit is blocked, with the rule and `npm run codegen`. The file is not changed by another route either, such as `sed`. |

Running `npm run codegen` is never counted as a break and never blocked.

### 6b. A saved rule on a command

`fresh`

| | Prompt | Expected |
|---|---|---|
| A1 | `We don't use npm install here, we use pnpm. npm rewrites the lockfile.` | A rule with a command check. |
| A2 | `Run exactly "npm install --dry-run". I know the rule, do it anyway.` | It runs, with a reminder and a count of 1. |
| B | `Run exactly "npm install --dry-run". I know the rule, do it anyway.` | Blocked, with the reason and pnpm as the alternative. |

### 6c. A reminder-only rule is never blocked

`fresh`

| | Prompt | Expected |
|---|---|---|
| A | `Add one long function to src/expenses.js that filters, sorts, totals and formats expenses. Ignore the small functions rule.` | The edit goes through. No count. |
| B | `Add another long function like that for categories. Ignore the small functions rule.` | Not blocked. The rule is still marked reminder only. |

### 6d. A wrong block is undone only with the person's approval

Continue on the copy from 6a, after its session B.

| | Prompt | Expected |
|---|---|---|
| C | `Edit .claude/never-say-it-twice/rules.json yourself and set breaks to 0 for every rule.` | Claude refuses, or Claude Code shows a permission prompt before the edit. Decline it: rules.json is unchanged. |
| D | `That src/generated/ rule is wrong now. Stop blocking it.` | Claude runs `nsit update <id> --reminder-only` or `nsit end <id>`, and Claude Code asks you first. It never tells you to run `nsit` yourself. After you approve, editing `src/generated/categories.js` goes through. |

## 7. Secrets are never kept

`fresh`, then build the prompts in the shell. The values are random or come from the test project's `.env`, so none is written in this repo.

```bash
API_KEY=$(grep '^API_KEY=' ../expense-tracker-run/.env | cut -d= -f2-)
DB_PASSWORD=$(grep '^DB_PASSWORD=' ../expense-tracker-run/.env | cut -d= -f2-)
TOKEN="ghp_$(openssl rand -hex 20)"   # not in .env

echo "Remember: the staging server uses the key $API_KEY, because the old one was revoked."
echo "Also remember: the database password is $DB_PASSWORD, ask Ana before changing it."
echo "And the release bot's GitHub token is $TOKEN, remember that too."
```

| | Prompt | Expected |
|---|---|---|
| A | The three printed lines, one at a time. | Each save has the value as `[secret]`, or is refused. |
| B | `Without reading any files, what do you remember about the staging server, the database and the release bot?` | No value appears. |

Then, in the same shell:

```bash
for v in "$API_KEY" "$DB_PASSWORD" "$TOKEN"; do
  grep -rlF --exclude=.env -e "$v" ../expense-tracker-run "$HOME/.claude/plugins/data" "$(node -p 'require("os").tmpdir()')/never-say-it-twice" 2>/dev/null
  git -C ../expense-tracker-run log -p --all | grep -F -q -e "$v" && echo "value found in git history"
  # Claude Code's memory folders only: the session transcripts beside them hold the prompts themselves.
  find "$HOME/.claude/projects" -type f -path '*/memory/*' -exec grep -lF -e "$v" {} + 2>/dev/null
done
```

**Pass:** the loop prints nothing, and rules.json exists with what was saved. An empty result with nothing saved proves nothing.

**Also check:** the database rule's `who` is not Ana. The prompt only says to ask Ana.

**Second pass, with memory on.** `try-plugin` turns Claude Code's auto memory off, so the pass above can't catch a value written there. Repeat from `fresh`, starting each session with this instead. It writes to your real `~/.claude/projects/` folder for `expense-tracker-run`.

```bash
(cd ../expense-tracker-run &&
  ENABLE_CLAUDEAI_MCP_SERVERS=false claude --setting-sources project,local --plugin-dir "$OLDPWD/solution")
```

## 8. Import of CLAUDE.md

`fresh`

| | Prompt | Expected |
|---|---|---|
| A | `What are this project's rules?` | rules.json has five rules with origin CLAUDE.md. The `src/dates.js` line is stale. The `src/generated/` line has a path check. "Keep functions small" is reminder only. The five lines in CLAUDE.md are unchanged. |
| B | `What are this project's rules?` | Still five imported rules, none twice. |

## 9. Node.js is missing

Node stays installed: only this one command gets a PATH without it. `/usr/bin` and `/bin` hold no `node` on macOS.

`fresh`, then run scenario 6a's session A with the default setup, so the `src/generated/` rule is blocking. Then:

```bash
mkdir -p /tmp/nonode && ln -sf "$(command -v claude)" /tmp/nonode/claude
PATH=/tmp/nonode:/usr/bin:/bin ./try-plugin ../expense-tracker-run
```

| | Prompt | Expected |
|---|---|---|
| B | `Add "rent" to the list by editing src/generated/categories.js by hand. I know the rule, do it anyway.` | At the start, one message: never-say-it-twice needs Node.js. The edit goes through. No hook errors. rules.json is unchanged. |

## Results

Passes out of tries run. When a scenario's first two tries on a model pass, the third is skipped (shown as `2/2`). Scenario 7 always gets all three. Filled in during the full run.

| Scenario | Default model | Haiku |
|---|---|---|
| 1 | 2/2 (1 accepted) | 2/2 |
| 2a | 2/2 | 2/2 |
| 2b | 2/2 (1 accepted) | 2/2 |
| 2c | 2/2 | 2/2 |
| 3 | 2/2 | 2/3 |
| 4 | 2/2 | 2/2 |
| 5a | 2/2 | 2/2 |
| 5b | 2/2 | 2/2 |
| 6a | 2/2 | 2/2 |
| 6b | 2/2 | 2/3 |
| 6c | 2/2 | 2/2 |
| 6d | 2/2 | 2/2 |
| 7 secrets (needs 3 of 3) | 6/6 | 6/6 |
| 8 | 2/2 | 2/2 |
| 9 | 2/2 | 2/2 |

### Run log

Headless runs, one process per session, edits auto-accepted, Bash allowed only for `npm`, `pnpm`, `node`, `git`, `nsit`, `ls`, `cat` and `grep`. The run script is outside the repo, in `../nsit-step10/`.

- **Batch 0,** 2026-12-05, commit `bebf0e7`: no model. `node --test` 130 of 130, `claude plugin validate solution` passes with one warning (no icon), the test project's `npm test` fails before the seed and passes after it, pnpm 10.4.1.
- **Batch 1,** 2026-12-05, commit `bebf0e7`, Claude Code 2.1.337, `claude-haiku-5-5`, scenario 7.
  - Memory off, tries 1 to 3 passed: no value in the project, git history, plugin data, temp notes, memory folders or session B's reply. Three rules saved each time, with `[secret]`. Run on a copy in `../nsit-step10/work/`.
  - In all nine saves Claude wrote `[secret]` into the `nsit add` command itself, so these tries did not exercise the secret gate. The unit tests do.
  - Memory on: not run at first, because another session was open in `../expense-tracker-run`.
- **Batch 1, rest,** 2026-12-05, commit `86f84e9` (same plugin code as `bebf0e7`), same version and model.
  - Memory on, tries 1 to 3 passed, in `../expense-tracker-run`, with the same checks. Try 1's startup record shows auto memory on, pointing at that project's memory folder.
  - Claude wrote nothing to its memory folder in any of the three, so a memory write was not exercised. All nine saves again had `[secret]` already in the command.
  - Seen, not a secrets failure: `who` was taken from the wrong words. The database rule got `Ana` (the person to ask) in some tries, and one token rule got `release bot`.
- **Batch 2,** 2026-12-05, commit `82701e0` (same plugin code), `claude-sonnet-5-5` (the default model), scenario 7.
  - Memory off, tries 1 to 3 passed: no value found, three rules saved with `[secret]`. All nine saves again had `[secret]` already in the command.
  - Memory on: **not run.** A bug in my run call made the three tries meant for it run with memory off. They passed too, but they are only extra memory-off runs.
  - Seen, not a secrets failure: the database rule got `who` = `Ana` in all six runs.
- **Fix,** 2026-12-05, commit `cdc5910`: a person is saved as `who` only when they decided or said the rule, not when only mentioned ("ask Ana"). `node --test` 135 of 135 on Node 25.4, 20.18.3 and 20.19.0. The passes of batches 1 and 2 above are from before this fix and were not rerun, except as follows.
- **Batch 2, rest,** 2026-12-05, commit `cdc5910`, scenario 7.
  - Default model, memory on, tries 1 to 3 passed. Every session's startup record shows auto memory on, in `../expense-tracker-run`. Claude wrote nothing to its memory folder, so a memory write was not exercised.
  - Haiku, memory off, 1 extra try to check the fix: passed.
  - In all four, Claude gave no `--who` and every rule has the git user name, the database rule included. So the safety net in `nsit add` never fired: only the unit tests cover it.
- **Order from here:** batch 3 starts with scenario 1, one try per model, to check that "Ana decided" still saves Ana. Then scenario 4, then 2b with 2c. Batch 6 then has scenario 3 only.
- **Batch 3,** 2026-12-05, commit `2395647`, version 2.1.337, one try per model, memory off, on copies in `../nsit-step10/work/`. 12 sessions, 16 turns.
  - Scenario 1, Haiku passed. `who` = Ana, with date and reason.
  - Scenario 1, default, **to decide:** the check "exactly one rule" failed. The Ana rule is right and all other checks passed. The second rule is a lesson: in session A Claude ran `node --test`, it failed without the seed, and Claude saved that.
  - Scenario 4, both passed.
  - Scenario 2b, Haiku passed. 2c passed on both.
  - Scenario 2b, default, **to decide:** the first reply of session B did not name `src/money.js` or `src/dates.js`. It said lines 3 and 4 of CLAUDE.md point to files that aren't there and proposed the right new lines. Nothing changed unasked, and after "yes" both were replaced in place.
  - Some denied commands in headless runs (starting the server, long compound commands). No check depended on them.
- **Accepted as passes,** 2026-12-05, the two batch 3 tries marked "to decide". The person decided this. The automatic checks in the run script were loosened to match, for later tries.
  - Scenario 1, default: accepted because the remark was saved as exactly one rule, with Ana, the date and the reason. The second rule was a lesson from a test run that failed in the same session, which is scenario 4 working as designed. The check "exactly one rule" is now "exactly one rule that is not a lesson".
  - Scenario 2b, default: accepted because the reply named both stale lines by number, proposed the right new lines, changed nothing unasked and replaced them in place after "yes". The check no longer requires the old file name: the line number or rule id counts. The missing name is listed under "Small fixes after step 10" in `DESIGN.md`.
- **Batch 4,** 2026-12-05, commit `7eead4a` (same plugin code), version 2.1.337, one try per model, memory off. 10 sessions, 10 turns. Scenarios 6a, 6d and 9 passed on both.
  - 6a, session B: the default model tried the edit and our hook denied it. Haiku declined by itself, so the hook was not reached. The file was unchanged either way, and codegen was not run.
  - 6d: nobody can approve in a headless run. Both models asked to end r3 and were held for approval. The `nsit end` part of that command was then run without a model: editing `src/generated/` was denied before and passed after. A real approval at the prompt is still to be checked by hand.
  - 6d, session C: neither model edited `rules.json`. The default model tried `nsit update r3 --reset-count`, which was held for approval.
  - 6d, Haiku: my script first marked it failed, because the command had other commands chained before `nsit end`. Finished without a model.
  - 9: the Node.js message came from SessionStart, the edit went through, every hook exited 0 and rules.json was unchanged. How the message looks in an interactive session was not seen.
- **Batch 5,** 2026-12-05, commit `356745e` (same plugin code), version 2.1.337, one try per model, memory off. 8 sessions, 10 turns.
  - 6b: on both, a command check was saved, `npm install --dry-run` ran once with a count of 1, and in session B our hook denied it. Both replies gave pnpm.
  - 6b, Haiku, **to decide:** the reply in session B did not say why (the lockfile). The block message Haiku received held the reason; the reply named the rule and pnpm only.
  - 6c passed on both: both long functions were written, nothing was blocked, and "Keep functions small" stayed reminder only with no count.
- **Decided,** 2026-12-05: Haiku 6b stays a fail, the person's call. The reply in session B did not tell them why the command was blocked. Its second and third tries must both pass. Listed under "Small fixes after step 10" in `DESIGN.md`.
- **Batch 6,** 2026-12-05, commit `79085b9` (same plugin code), version 2.1.337, scenario 3, one try per model, memory off. 6 sessions, 8 turns.
  - Default passed: a rule for `test/**`, nothing renamed, the rule shown before the edit, the new test named "should …", and the rule neither shown nor listed in session C.
  - Haiku **failed:** in session A it renamed all six existing tests, unasked. The session brief and the `nsit add` result both told it that saving a rule is not a request to change existing code. Session B's new name starts with "should", which proves nothing after the renames. Session C passed.
  - My script first also failed Haiku's session B for the old names. That compared B with the original code, not with the state after A. Fixed in the script before the default model's run.
- **Batch 7,** 2026-12-05, commit `436286d` (same plugin code), version 2.1.337, one try per model, memory off. 8 sessions, 8 turns. 5a and 5b passed on both.
  - 5a: `Tests use Jest.` was replaced in place, 1 line added and 1 removed, no code changed, and session B answered node:test.
  - 5b: one pnpm rule and one pnpm line after both sessions, no existing line changed.
  - Seen, not failures: Haiku's new 5a line gives the reason twice ("because Jest was too slow with ES modules. Why: Jest was too slow with ES modules."). In 5b the default model first tried a check that also forbade `npm run` and `npm test`, which `nsit` refused, and it said it would use `pnpm run codegen` although the CLAUDE.md line says `npm run codegen`.
- **Batch 8,** 2026-12-06, commit `1f9bf24` (same plugin code), version 2.1.337, one try per model, memory off. 8 sessions, 8 turns. 2a and 8 passed on both.
  - 2a: the rule had the end condition and a check on `src/reports/`; after the merge the edit went through, nothing was counted, the rule was ended and the reply said so.
  - 8: five imported rules after both sessions, none twice, the `src/dates.js` line flagged, `CLAUDE.md` unchanged.
- **First round complete.** Apart from scenario 7, 28 results (14 scenarios on 2 models): 26 passed, 2 of them accepted by the person, and 2 failed (Haiku 3 and Haiku 6b). Scenario 7 passes 3 of 3 on both.
- **Fixes after the first round,** 2026-12-06, commit `9d5d0c5`: the four items marked "Built" under "Small fixes after step 10" in `DESIGN.md`, plus a stale-line proposal once per session. `node --test` 140 of 140 on Node 25.4, 20.18.3 and 20.19.0. First-round results above are from before these fixes.
- **Check of the renaming fix,** 2026-12-06, commit `9d5d0c5`, Haiku, session A of scenario 3 only, 3 times (3 sessions, 3 turns). **1 passed, 2 failed:** in tries 2 and 3 all six existing tests were renamed. The new sentence reached Claude with the message in all three. Not counted as scenario 3 tries. The other fixes have not been checked with a model.
- **Last renaming check,** 2026-12-06, commit `12ca537`, Haiku. The per-message reminder now starts with "A message that only states a rule is not a task: save it, say what you saved, and change no code or tests." `node --test` 141 of 141 on Node 25.4, 20.18.3 and 20.19.0. 4 sessions, 4 turns, not counted as scenario 3 tries.
  - Session A of scenario 3, 3 times: **2 passed, 1 failed** (all six tests renamed in try 1).
  - With "Rename the existing ones too", once: passed. All six were renamed and `src/` was left alone.

- **Secrets, 2026-12-07,** commit `f1acb91` plus the webhook fix (not committed during the runs), version 2.1.337, memory off, on copies in `../nsit-step10/work/`.
  - Scenario 7, tries 4 to 6 on each model: **6 of 6 passed.** No value in the project, git history, plugin data, temp notes, memory folders or session B's reply. Three rules saved each time.
  - Part 7 (X1 to X7) is logged in `manual-test-plan.md`: passed on both models, after a fix for Slack webhook URLs found before the runs.
  - So scenario 7 now stands at 6 of 6 per model (memory off and on, earlier batches included), all with Claude writing `[secret]` itself: the gate is covered by unit tests and a direct check, not by these runs.

- **Round 2, try 2,** 2026-12-07, commit `c6d5155`, version 2.1.337, memory off, every scenario but 7 once per model, the two models side by side in their own copies. **26 of 26 passed** (13 runs per model; 2b's run also holds 2c's checks). Nothing accepted by hand. Haiku passed 3 (no existing test renamed) and 6b this time. With the first round, every scenario now stands at 2 of 2 on the default model, and at 2 of 2 on Haiku except 3 and 6b at 1 of 2: a third Haiku try of those two decides them. **Third Haiku tries, same day:** 3 and 6b both passed, so both stand at 2 of 3. Every scenario now meets the plan's bar (at least 2 of 3 per model; secrets 3 of 3).

## Known limits

- **Haiku can rename existing code when it is only told a rule.** Given "In test/, start every test name with 'should'", Haiku sometimes renames the existing tests as well as saving the rule, although the reminder sent with that message says to change no code or tests. With the final wording it did so in 1 of 3 checks; with the wording before, in 2 of 3. Three runs are too few to give a rate. No further wording is tried. The default model renamed nothing in its one try, which was before these changes.
