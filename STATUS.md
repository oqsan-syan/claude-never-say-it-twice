# Status and what to do next

Written 2026-12-07 (Monday). **Deadline: Wed 9 Dec, 09:00 CET.** Read this first when continuing; then `DESIGN.md` (the design), `manual-test-plan.md` (results table, and Part 13), `.worklog/` (the last entries).

## 1. Done

- All 11 build steps of `DESIGN.md` §3, except the demo video.
- **Today:**
  - Each rule in `rules.json` has a plain-words `summary` (why, from, applies to, enforced, status); CLAUDE.md lines take who and when from `git blame`.
  - Fixes, each with a unit test: copies out of a blocked folder; `dir/**` same as `dir/`; reason written twice; end conditions said plainly; webhook URLs and `?token=` values hidden; end conditions checked with each message; bare paths recorded for stale checks; kept paths named in the brief.
  - Runs: secrets 6 of 6 per model, Part 7 (X1 to X7); round 2 of the scenarios (every one at least 2 of 3 on both models); hand tests E1 to E9, S1 to S5, L1 to L4 headless.
  - README: extensions ("Beyond the six jobs"), results, known limits.
- `node --test`: 170 of 170 on Node 25.4, 20.18.3 and 20.19.0.

## 2. Left, in order

1. **Part 13 of `manual-test-plan.md`** (by the person, interactive, about 45 min): the install as a judge does it, and every permission prompt and on-screen message. Then fill the results row and update README's "Not checked by hand" line.
2. **Last regression run** after any fix from Part 13: `../nsit-step10/regress-run.sh` (change the try number in it to 3 or 4 first; the ledger skips tries already done).
3. **Demo video** (Tuesday), up to 3 minutes, screen only, on the test project, no client code. A script for it is still to be written. Answer or keep the stale `src/dates.js` line in the demo copy beforehand, or it comes up in every new session.
4. **Hand-in:** `./check`, push, submit in the hackathons app. The form asks whether `./check` passes (yes) and whether the plugin calls a model or the network (no).

## 3. Known and left as they are

- Haiku sometimes changes existing code when only told a rule.
- A write made inside a subagent has never been seen: Claude refuses to try it.
- Reopening an ended rule drops its end condition.
- Claude sometimes saves a one-off instruction as a rule (L3).
- L5 was not run (needs `curl` and a background server).
- Node on the judges' machine is not confirmed. Without it the plugin is off and says so.

## 4. How to run things

- Plugin on a project: `./try-plugin ../expense-tracker-run` (default model) or `--model haiku`. Fresh copy: `rm -rf ../expense-tracker-run && cp -R ../expense-tracker ../expense-tracker-run`.
- Unit tests: `cd solution && node --test`. Other Node versions: `PATH=$HOME/.nvm/versions/node/v20.18.3/bin:$PATH node --test`.
- Headless tooling (outside the repo): `../nsit-step10/` (`regress-run.sh`, `secrets-run.sh`, `x7.mjs`) and `../nsit-step10/headless/` (`hand.mjs`, `hand-run.sh`, `drive.mjs`; see its README.txt).
- Rules for the log: one new `.worklog/` entry at the end of every reply (see `CLAUDE.md`). Commit and push only when asked.
