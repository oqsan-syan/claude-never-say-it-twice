# Status and what to do next

Written 2026-12-07 (Monday), updated that evening. **Deadline: Wed 9 Dec, 09:00 CET.** Read this first when continuing; then `DESIGN.md` (the design), `manual-test-plan.md` (results table, and Part 13), `.worklog/` (the last entries).

## 1. Done

- All 11 build steps of `DESIGN.md` §3, except the demo video. **The plugin is frozen** (7 Dec, evening): no more fixes unless something breaks.
- **7 Dec:**
  - Each rule in `rules.json` has a plain-words `summary` (why, from, applies to, enforced, status); CLAUDE.md lines take who and when from `git blame`.
  - Fixes, each with a unit test: copies out of a blocked folder; `dir/**` same as `dir/`; reason written twice; end conditions said plainly; webhook URLs and `?token=` values hidden; end conditions checked with each message; bare paths recorded for stale checks; kept paths named in the brief.
  - Runs: secrets 6 of 6 per model, Part 7 (X1 to X7); round 2 of the scenarios (every one at least 2 of 3 on both models); hand tests E1 to E9, S1 to S5, L1 to L4 headless.
  - **Part 13 done by hand** by the person, interactive: all 8 steps passed.
  - **Found by the person afterwards, all fixed with unit tests, one commit each:** a check on pnpm or yarn refused for a rule against that tool ("not pnpm", "dont use yarn", "don’t", "never run"); a check on adding packages refused for "no new deps" (plain installs still never blocked); the loosening prompt made short and plain, with who, when and why; "r6 has ended" now quotes the rule; four secret shapes hidden (bracketed key note, `curl -u`, mysql `--password`/`-p`, "password X" with no "is").
  - Last small regression (default model only, `../nsit-step10/final-run.sh`): all 4 passed on commit `5bb58ea`. Secrets (X1 to X6 and session B): nothing kept in full. Scenario 6b: second `npm install` blocked with the reason. Scenario 2a: the freeze ended by the merge. c2 (back to npm): nsit accepted the `^pnpm …` check this time, the change was held for approval with the new short prompt, and with nobody to approve it the pnpm rule stayed; Claude told the person to approve the prompt.
  - README: results, Part 13, what the person found, known limits.
- `node --test`: 177 of 177 on Node 25.4, 20.18.3 and 20.19.0. `./check`: all PASS.

## 2. Left, in order

1. **Demo video** (Tue 8 Dec), up to 3 minutes, screen only, on the test project, no client code. A script for it is still to be written. Answer or keep the stale `src/dates.js` line in the demo copy beforehand, or it comes up in every new session.
2. **Hand-in:** `./check`, push, submit in the hackathons app. The form asks whether `./check` passes (yes) and whether the plugin calls a model or the network (no).

## 3. Known and left as they are

- Haiku sometimes changes existing code when only told a rule.
- A write made inside a subagent has never been seen: Claude refuses to try it.
- Reopening an ended rule drops its end condition.
- Claude sometimes saves a one-off instruction as a rule (L3).
- A broader block for a rule against a tool or new dependencies needs plain wording ("not pnpm", "no new deps").
- After "password" with no "is", a plain word is hidden only at the end of a clause; "Password: see the wiki" hides "see".
- The new loosening prompt and "has ended" wording are checked by unit tests, not yet seen by hand.
- L5 was not run (needs `curl` and a background server).
- Node on the judges' machine is not confirmed. Without it the plugin is off and says so.

## 4. How to run things

- Plugin on a project: `./try-plugin ../expense-tracker-run` (default model) or `--model haiku`. Fresh copy: `rm -rf ../expense-tracker-run && cp -R ../expense-tracker ../expense-tracker-run`.
- Unit tests: `cd solution && node --test`. Other Node versions: `PATH=$HOME/.nvm/versions/node/v20.18.3/bin:$PATH node --test`.
- Headless tooling (outside the repo): `../nsit-step10/` (`regress-run.sh`, `secrets-run.sh`, `x7.mjs`) and `../nsit-step10/headless/` (`hand.mjs`, `hand-run.sh`, `drive.mjs`; see its README.txt).
- Rules for the log: one new `.worklog/` entry at the end of every reply (see `CLAUDE.md`). Commit and push only when asked.
